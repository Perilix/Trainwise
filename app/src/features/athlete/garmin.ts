// Liaison directe Garmin Connect : Trainwise dépose les séances planifiées dans le
// calendrier Garmin de l'athlète (sa montre les récupère à la synchronisation), et
// Garmin renvoie les sorties terminées. Le serveur renvoie tout seul ce qui change.
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';

import { useSessionQuery } from '@/features/auth/use-session-query';
import { api } from '@/lib/api';
import type { ApiGarminStatus } from '@/lib/api-types';

/** URL de retour après l'autorisation : `exp://…` dans Expo Go, `trainwise://` en build. */
const returnUrl = () => Linking.createURL('garmin');

const getStatus = () => api<ApiGarminStatus>('/api/garmin/status').catch(() => null);

/** « 3 séances envoyées · dernier envoi le 18 déc. à 21:40 » */
export const garminSummary = (link: ApiGarminStatus) => {
  if (!link.workouts) return 'L’envoi des séances n’est pas autorisé dans ton compte Garmin.';
  const count = link.sessions === 0 ? 'Aucune séance à venir' : link.sessions === 1 ? '1 séance envoyée' : `${link.sessions} séances envoyées`;
  if (!link.lastSyncAt) return count;
  const when = new Date(link.lastSyncAt).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  return `${count} · dernier envoi le ${when}`;
};

/** Ce que fait la liaison, selon les droits accordés chez Garmin et la présence de Strava. */
export const garminHow = (link: ApiGarminStatus) => {
  const sessions = link.workouts
    ? `Tes séances des ${link.windowDays} prochains jours partent dans ton calendrier Garmin Connect : synchronise ta montre pour les récupérer. Une séance modifiée ou supprimée par ton coach y est mise à jour toute seule.`
    : 'Pour recevoir tes séances sur ta montre, relie ton compte à nouveau en autorisant les entraînements.';
  const outings = !link.activities
    ? 'L’import de tes sorties n’est pas autorisé dans ton compte Garmin.'
    : link.stravaLinked
      ? 'Tes sorties terminées arrivent ici depuis ta montre, plus précise que Strava, qui ne reçoit plus que la description de ta séance.'
      : 'Tes sorties terminées arrivent ici dès que ta montre se synchronise.';
  return `${sessions} ${outings}`;
};

/**
 * État du lien et actions de l'écran Connecteurs. `link` reste `null` en mode démo ou
 * tant que le serveur n'annonce pas le connecteur disponible : Garmin reste dans « Bientôt ».
 */
export function useGarminLink() {
  const { data: link, refetch } = useSessionQuery<ApiGarminStatus | null>('garmin-status', getStatus, () => null);
  const refresh = async () => refetch();

  return {
    link: link?.available ? link : null,
    /** Ouvre l'autorisation Garmin. Renvoie `false` si l'athlète a abandonné. */
    async connect() {
      const returnTo = returnUrl();
      const { authUrl } = await api<{ authUrl: string }>('/api/garmin/auth-url', { query: { returnTo } });
      const result = await WebBrowser.openAuthSessionAsync(authUrl, returnTo);
      const linked = result.type === 'success' && result.url.includes('garmin=success');
      await refresh();
      if (result.type === 'success' && !linked) throw new Error('La liaison avec Garmin n’a pas abouti.');
      return linked;
    },
    /** Renvoie tout de suite les séances à venir. */
    async sync() {
      const result = await api<{ sent: number; removed: number; failed: number; total: number }>('/api/garmin/sync', { method: 'POST' });
      await refresh();
      return result;
    },
    /** Délie le compte : le serveur retire aussi les séances à venir du calendrier Garmin. */
    async disconnect() {
      await api('/api/garmin/disconnect', { method: 'DELETE' });
      await refresh();
    },
  };
}

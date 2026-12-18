// Lien Intervals.icu : la passerelle qui envoie les séances planifiées sur la montre
// (Garmin, COROS, Suunto…). Trainwise écrit dans le calendrier Intervals de l'athlète,
// Intervals pousse sur la montre. Le serveur renvoie tout seul ce qui change.
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';

import { useSessionQuery } from '@/features/auth/use-session-query';
import { api } from '@/lib/api';
import type { ApiIntervalsStatus } from '@/lib/api-types';

/** URL de retour après l'autorisation : `exp://…` dans Expo Go, `trainwise://` en build. */
const returnUrl = () => Linking.createURL('intervals');

const getStatus = () => api<ApiIntervalsStatus>('/api/intervals/status').catch(() => null);

/** « 3 séances envoyées · dernier envoi le 18 déc. à 21:40 » */
export const intervalsSummary = (link: ApiIntervalsStatus) => {
  const count = link.sessions === 0 ? 'Aucune séance à venir' : link.sessions === 1 ? '1 séance envoyée' : `${link.sessions} séances envoyées`;
  if (!link.lastSyncAt) return count;
  const when = new Date(link.lastSyncAt).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  return `${count} · dernier envoi le ${when}`;
};

/**
 * État du lien et actions de l'écran Connecteurs. `link` reste `null` en mode démo ou
 * tant que le serveur n'annonce pas le connecteur disponible : la carte ne s'affiche pas.
 */
export function useIntervalsLink() {
  const { data: link, refetch } = useSessionQuery<ApiIntervalsStatus | null>('intervals-status', getStatus, () => null);
  const refresh = async () => refetch();

  return {
    link: link?.available ? link : null,
    /** Ouvre l'autorisation Intervals.icu. Renvoie `false` si l'athlète a abandonné. */
    async connect() {
      const returnTo = returnUrl();
      const { authUrl } = await api<{ authUrl: string }>('/api/intervals/auth-url', { query: { returnTo } });
      const result = await WebBrowser.openAuthSessionAsync(authUrl, returnTo);
      const linked = result.type === 'success' && result.url.includes('intervals=success');
      await refresh();
      return linked;
    },
    /** Renvoie tout de suite les séances à venir. */
    async sync() {
      const result = await api<{ sent: number; removed: number; total: number }>('/api/intervals/sync', { method: 'POST' });
      await refresh();
      return result;
    },
    /** Délie le compte : le serveur retire aussi les séances à venir du calendrier Intervals. */
    async disconnect() {
      await api('/api/intervals/disconnect', { method: 'DELETE' });
      await refresh();
    },
  };
}

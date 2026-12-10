import { useSession } from '@/features/auth/session';
import { useSessionQuery } from '@/features/auth/use-session-query';
import { api, invalidateApiCache } from '@/lib/api';
import type { ApiPrepa, ApiPrepaPreview, ApiPrepaTemplate, ApiWeekType } from '@/lib/api-types';

/** Corps de création / modification d'une prépa : les séances y sont de simples identifiants. */
export type PrepaPayload = { name: string; description: string; color?: string; weeks: { type: ApiWeekType | null; sessions: { day: number; template: string }[] }[] };

const path = (id?: string, action?: string) => `/api/coach/prepas${id ? `/${encodeURIComponent(id)}` : ''}${action ? `/${action}` : ''}`;

/** `enabled` à faux : pas d'appel (compte sans la fonctionnalité, l'API répondrait 403). */
export function usePrepas(enabled = true) {
  return useSessionQuery<ApiPrepa[]>(`coach:prepas:${enabled}`, async () => (enabled ? api<ApiPrepa[]>(path()) : []), () => []);
}

/** Une prépa complète ; `null` quand on en crée une nouvelle. */
export function usePrepa(id?: string) {
  return useSessionQuery<ApiPrepa | null>(`coach:prepa:${id ?? 'nouvelle'}`, async () => (id ? api<ApiPrepa>(path(id)) : null), () => null);
}

export function usePrepaActions() {
  const { status } = useSession();
  const live = status === 'signedIn';

  // En mode démo rien n'est écrit : les écrans restent parcourables.
  const write = async <T>(request: () => Promise<T>, fallback: T) => {
    if (!live) return fallback;
    const result = await request();
    invalidateApiCache();
    return result;
  };

  return {
    savePrepa: (id: string | undefined, body: PrepaPayload) => write(() => api<ApiPrepa>(path(id), { method: id ? 'PATCH' : 'POST', body }), null),
    deletePrepa: (id: string) => write(() => api<unknown>(path(id), { method: 'DELETE' }), null),
    duplicatePrepa: (id: string) => write(() => api<ApiPrepa>(path(id, 'duplicate'), { method: 'POST', body: {} }), null),
    /** Avant de programmer : dates réelles et prépas déjà en cours sur la période. */
    previewPrepa: (id: string, body: { athleteIds: string[]; startDate: string }) =>
      live ? api<ApiPrepaPreview>(path(id, 'preview'), { method: 'POST', body }) : Promise.resolve(null),
    schedulePrepa: (id: string, body: { athleteIds: string[]; startDate: string; conflict: 'choice' | 'replace' }) =>
      write(() => api<{ created: number; athletes: number; missing: number; start: string }>(path(id, 'schedule'), { method: 'POST', body }), null),
  };
}

/** « 8 km », « 45 min », ou rien si la séance type ne dit ni l'un ni l'autre. */
export function templateMeta(template: Pick<ApiPrepaTemplate, 'targetDistance' | 'targetDuration'>): string {
  if (template.targetDistance) return `${String(template.targetDistance).replace('.', ',')} km`;
  if (template.targetDuration) {
    const hours = Math.floor(template.targetDuration / 60);
    const minutes = Math.round(template.targetDuration % 60);
    return hours ? `${hours} h${minutes ? ` ${String(minutes).padStart(2, '0')}` : ''}` : `${minutes} min`;
  }
  return '';
}

export const sessionCount = (prepa: ApiPrepa) => prepa.weeks.reduce((sum, week) => sum + week.sessions.length, 0);

export function prepaSummary(prepa: ApiPrepa): string {
  const weeks = prepa.weeks.length;
  const sessions = sessionCount(prepa);
  return `${weeks} semaine${weeks > 1 ? 's' : ''} · ${sessions} séance${sessions > 1 ? 's' : ''}`;
}

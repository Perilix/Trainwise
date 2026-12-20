// Accès aux données de l'espace coach. En mode démo, les données d'exemple remplacent l'API.
import { buildPlanning, mapPlanned, mapRunDetail } from '@/features/athlete/mappers';
import { samplePlannedDetails, samplePlanning } from '@/features/athlete/sample-data';
import { mapPlannedDetail } from '@/features/athlete/session-detail';
import type { NewPlannedSession, PlannedSession } from '@/features/athlete/types';
import { useSession } from '@/features/auth/session';
import { useSessionQuery } from '@/features/auth/use-session-query';
import { getConversations, mapConversationRows } from '@/features/chat/conversations';
import { useDirectChat } from '@/features/chat/use-direct-chat';
import { mapStrengthDone } from '@/features/sessions/strength-done';
import { api, cachedGet, invalidateApiCache } from '@/lib/api';
import { addDays } from '@/lib/dates';
import { parseDay, toIsoDay } from '@/lib/format';
import type {
  ApiAlertRules,
  ApiFeelingAlert,
  ApiAlertRulesState,
  ApiCalendarData,
  ApiCoachAthlete,
  ApiExercise,
  ApiExerciseInput,
  ApiCoachAthleteDetail,
  ApiCoachBilling,
  ApiCoachGroup,
  ApiCoachStats,
  ApiCompetition,
  ApiPackageType,
  ApiPendingInvitation,
  ApiPlannedRunDetail,
  ApiRun,
  ApiRunBlock,
  ApiStrengthPlan,
  ApiStrengthSessionDetail,
  ApiSubscriptionRequest,
  ApiUser,
  ApiUserSearchResult,
  ApiWeeklyStats,
  GroupColor,
} from '@/lib/api-types';

import { buildAthleteFiche, buildCoachHome, buildInviteOverview, mapAthleteList, mapGroups, mapSearchResults } from './mappers';
import {
  COACH_SAMPLE_NOW,
  sampleAthleteCompetitions,
  sampleAthleteDetail,
  sampleCoachAthletes,
  sampleCoachConversations,
  sampleCoachMessages,
  sampleCoachRun,
  sampleCoachStats,
  sampleAlertRules,
  sampleCoachBilling,
  sampleCoachGroups,
  sampleInviteCode,
  sampleWeeklyStats,
  samplePendingInvitations,
  sampleSearchResults,
  sampleStrengthDone,
  sampleSubscriptionRequests,
} from './sample-data';
import type { ApiAthleteForm, ApiFormSummary } from './form';
import { sampleAthleteForms, sampleFormSummaries } from './form-sample';
import { plannedToTemplatePayload, type TemplatePayload } from './templates';

const athletePath = (id: string) => `/api/coach/athletes/${encodeURIComponent(id)}`;

/** Midi heure locale : la date reste la même quel que soit le fuseau du serveur. */
const noonIso = (isoDay: string) => {
  const [year, month, day] = isoDay.split('-').map(Number);
  return new Date(year, month - 1, day, 12).toISOString();
};

export function useAthletePlanning(athleteId: string, year: number, monthIndex: number) {
  return useSessionQuery(
    `coach:planning:${athleteId}:${year}-${monthIndex}`,
    async () => buildPlanning(await api<ApiCalendarData>(`${athletePath(athleteId)}/calendar`, { query: { month: monthIndex + 1, year } }), new Date()),
    () => ({ ...samplePlanning, year, monthIndex }),
  );
}

/** Séance planifiée brute (pour l'éditeur) ; null quand on crée une nouvelle séance. */
export function useCoachPlannedRaw(athleteId: string, planId?: string) {
  return useSessionQuery<ApiPlannedRunDetail | null>(
    `coach:planned-raw:${athleteId}:${planId ?? 'nouvelle'}`,
    async () => (planId ? api<ApiPlannedRunDetail>(`${athletePath(athleteId)}/planning/${encodeURIComponent(planId)}`) : null),
    () => (planId ? (samplePlannedDetails[planId] ?? samplePlannedDetails['plan-2026-09-15']) : null),
  );
}

export function useCoachPlannedSession(athleteId: string, planId: string) {
  return useSessionQuery(
    `coach:planned:${athleteId}:${planId}`,
    async () => mapPlannedDetail(await api<ApiPlannedRunDetail>(`${athletePath(athleteId)}/planning/${encodeURIComponent(planId)}`)),
    () => mapPlannedDetail(samplePlannedDetails[planId] ?? samplePlannedDetails['plan-2026-09-13'], 17),
  );
}

/** Sortie réalisée par l'athlète, avec ce que le coach avait prévu. */
export function useCoachRunDetail(athleteId: string, runId: string) {
  return useSessionQuery(
    `coach:run:${athleteId}:${runId}`,
    async () => {
      const run = await api<ApiRun>(`${athletePath(athleteId)}/runs/${encodeURIComponent(runId)}`);
      return { run: mapRunDetail(run), snapshot: run.plannedSnapshot };
    },
    () => sampleCoachRun,
  );
}

/** Séance de musculation réalisée, par séance planifiée ou par identifiant de séance. */
export function useCoachStrengthDone(athleteId: string, id: string, from: 'planned' | 'session') {
  const path = from === 'planned' ? 'strength-session' : 'strength-session-by-id';
  return useSessionQuery(
    `coach:strength:${athleteId}:${from}:${id}`,
    async () => mapStrengthDone(await api<ApiStrengthSessionDetail>(`${athletePath(athleteId)}/${path}/${encodeURIComponent(id)}`)),
    () => mapStrengthDone(sampleStrengthDone),
  );
}

export function useCoachHome() {
  return useSessionQuery(
    'coach:home',
    async () => {
      const [stats, athletes, requests] = await Promise.all([
        api<ApiCoachStats>('/api/coach/stats'),
        api<ApiCoachAthlete[]>('/api/coach/athletes'),
        api<ApiSubscriptionRequest[]>('/api/coach/subscription-requests').catch((): ApiSubscriptionRequest[] => []),
      ]);
      return buildCoachHome(stats, athletes, requests);
    },
    () => buildCoachHome(sampleCoachStats, sampleCoachAthletes, sampleSubscriptionRequests),
  );
}

export function useAthleteFiche(id: string) {
  return useSessionQuery(
    `coach:athlete:${id}`,
    async () => {
      const [detail, competitions] = await Promise.all([
        api<ApiCoachAthleteDetail>(athletePath(id)),
        api<ApiCompetition[] | { competitions: ApiCompetition[] }>(`${athletePath(id)}/competitions`)
          .then((response) => (Array.isArray(response) ? response : (response.competitions ?? [])))
          .catch((): ApiCompetition[] => []),
      ]);
      return buildAthleteFiche(detail, competitions, new Date());
    },
    () => buildAthleteFiche({ ...sampleAthleteDetail, ...demoAthleteIdentity(id) }, sampleAthleteCompetitions, COACH_SAMPLE_NOW),
  );
}

// En démo, toutes les fiches reprennent le profil de Léa sous le nom de l'athlète choisi.
function demoAthleteIdentity(id: string) {
  const athlete = sampleCoachAthletes.find((item) => item._id === id);
  return athlete ? { _id: athlete._id, firstName: athlete.firstName, lastName: athlete.lastName, status: athlete.status } : {};
}

export function useCoachConversations() {
  return useSessionQuery(
    'coach:conversations',
    async () => mapConversationRows(await getConversations(), new Date()),
    () => mapConversationRows(sampleCoachConversations, COACH_SAMPLE_NOW),
  );
}

export function useAthleteConversation(peerId: string) {
  return useDirectChat({
    key: `chat:${peerId}`,
    loadPeer: async (conversations) => {
      const existing = conversations.find((conversation) => conversation.otherParticipant?._id === peerId)?.otherParticipant;
      if (existing) return existing;
      const athlete = await api<ApiCoachAthleteDetail>(athletePath(peerId)).catch(() => null);
      return athlete ? { _id: athlete._id, firstName: athlete.firstName, lastName: athlete.lastName } : null;
    },
    demo: () => {
      const conversation = sampleCoachConversations.find((item) => item.otherParticipant?._id === peerId)?.otherParticipant;
      const athlete = sampleCoachAthletes.find((item) => item._id === peerId);
      const person = conversation ?? athlete;
      return {
        peer: person
          ? {
              id: peerId,
              firstName: person.firstName,
              name: `${person.firstName} ${person.lastName}`,
              initials: `${person.firstName[0]}${person.lastName[0]}`.toUpperCase(),
              online: Boolean(conversation?.isOnline),
            }
          : null,
        messages: sampleCoachMessages(peerId),
      };
    },
  });
}

/** Athlètes du coach (nom, VMA) pour planifier une séance type. */
export function useCoachAthleteList() {
  return useSessionQuery('coach:athlete-list', async () => mapAthleteList(await cachedGet<ApiCoachAthlete[]>('/api/coach/athletes')), () => mapAthleteList(sampleCoachAthletes));
}

export function useInviteOverview() {
  return useSessionQuery(
    'coach:invite',
    async () => {
      const [code, pending] = await Promise.all([
        api<{ code: string | null }>('/api/coach/invite/code').then((response) => response.code),
        api<ApiPendingInvitation[]>('/api/coach/invitations/pending').catch((): ApiPendingInvitation[] => []),
      ]);
      return buildInviteOverview(code, pending);
    },
    () => buildInviteOverview(sampleInviteCode, samplePendingInvitations),
  );
}

/**
 * Abonnement du coach, en lecture seule.
 *
 * On n'affiche que l'état : l'abonnement se souscrit et se change sur le web,
 * par Stripe. Vendre un abonnement depuis une app iOS impose l'achat intégré
 * d'Apple et sa commission — ce n'est pas une décision technique.
 */
export function useCoachBilling() {
  return useSessionQuery('coach:billing', async () => api<ApiCoachBilling>('/api/coach/billing'), () => sampleCoachBilling);
}

/** Groupes d'athlètes : une étiquette, un athlète peut en porter plusieurs. */
export function useCoachGroups() {
  return useSessionQuery(
    'coach:groups',
    async () => mapGroups(await cachedGet<ApiCoachGroup[]>('/api/coach/groups'), new Date()),
    () => mapGroups(sampleCoachGroups, COACH_SAMPLE_NOW),
  );
}

/** Planifié et réalisé, semaine par semaine, pour l'écran Stats. */
export function useWeeklyStats(weeks: number) {
  return useSessionQuery(
    `coach:weekly:${weeks}`,
    async () => api<ApiWeeklyStats>('/api/coach/stats/weekly', { query: { weeks } }),
    () => sampleWeeklyStats,
  );
}

/** La forme de chaque athlète (charge 7 j / 28 j), pour trier la liste de l'écran Stats. */
export function useFormSummaries() {
  return useSessionQuery('coach:form', async () => api<ApiFormSummary[]>('/api/coach/form'), () => sampleFormSummaries);
}

/** Tout l'écran Stats d'un athlète : forme, charge, FC, ressenti, muscu, repères. */
export function useAthleteForm(athleteId: string | null, weeks: number) {
  return useSessionQuery(
    `coach:form:${athleteId ?? '-'}:${weeks}`,
    async () => (athleteId ? api<ApiAthleteForm>(`${athletePath(athleteId)}/form`, { query: { weeks } }) : null),
    () => (athleteId ? sampleAthleteForms[athleteId] ?? sampleAthleteForms['athlete-lea'] : null),
  );
}

/** Seuils d'alerte du coach : ils décident quand un athlète passe en orange, puis en rouge. */
export function useAlertRules() {
  return useSessionQuery('coach:alert-rules', async () => api<ApiAlertRulesState>('/api/coach/alert-rules'), () => sampleAlertRules);
}

/** Écritures de l'espace coach. En démo, elles n'appellent pas l'API. */
/** Réinitialisation du planning d'un groupe : l'aperçu donne `sessions`, la suppression `deleted`. */
export type GroupResetResult = { athletes: number; concerned?: number; sessions?: number; deleted?: number; kept: number };

export function useCoachActions() {
  const { status, user, updateUser } = useSession();
  const live = status === 'signedIn';

  const assignToAthletes = async (templateId: string, athleteIds: string[], isoDay: string) => {
    if (!live) return athleteIds.length;
    const response = await api<{ created: number }>(`/api/coach/session-templates/${encodeURIComponent(templateId)}/assign`, {
      method: 'POST',
      body: { assignments: athleteIds.map((athleteId) => ({ athleteId, date: noonIso(isoDay), paceOverrides: {} })) },
    });
    invalidateApiCache();
    return response.created;
  };

  return {
    async respondToRequest(id: string, accept: boolean) {
      if (!live) return;
      await api(`/api/coach/subscription-requests/${encodeURIComponent(id)}/respond`, { method: 'POST', body: { action: accept ? 'accept' : 'decline' } });
      invalidateApiCache();
    },
    /** Le serveur borne les valeurs et renvoie ce qu'il a retenu. */
    /** « Ressentis reçus » : enregistré à chaque changement, ouvert à tous les plans. */
    async saveFeelingAlert(alert: Partial<ApiFeelingAlert>) {
      if (!live) return null;
      const state = await api<{ feelingAlert: ApiFeelingAlert }>('/api/coach/feeling-alert', { method: 'PUT', body: alert });
      invalidateApiCache();
      return state.feelingAlert;
    },
    async saveAlertRules(rules: ApiAlertRules) {
      if (!live) return sampleAlertRules;
      const state = await api<ApiAlertRulesState>('/api/coach/alert-rules', { method: 'PUT', body: rules });
      invalidateApiCache();
      return state;
    },
    async createGroup(body: { name: string; color: GroupColor; athletes: string[]; raceName?: string; raceDate?: string }) {
      if (!live) return;
      await api('/api/coach/groups', { method: 'POST', body });
      invalidateApiCache();
    },
    async updateGroup(id: string, body: { name: string; color: GroupColor; athletes: string[]; raceName?: string | null; raceDate?: string | null }) {
      if (!live) return;
      await api(`/api/coach/groups/${encodeURIComponent(id)}`, { method: 'PATCH', body });
      invalidateApiCache();
    },
    /** Compte (preview) ou supprime les séances prévues du groupe entre deux jours ; les séances réalisées restent. */
    async resetGroupPlanning(id: string, body: { startDate: string; endDate: string; preview?: boolean }): Promise<GroupResetResult> {
      if (!live) return { athletes: 0, concerned: 0, sessions: 0, deleted: 0, kept: 0 };
      const result = await api<GroupResetResult>(`/api/coach/groups/${encodeURIComponent(id)}/planning/reset`, { method: 'POST', body });
      if (!body.preview) invalidateApiCache();
      return result;
    },
    /** Supprimer le groupe ne touche pas aux athlètes : ils restent suivis. */
    async deleteGroup(id: string) {
      if (!live) return;
      await api(`/api/coach/groups/${encodeURIComponent(id)}`, { method: 'DELETE' });
      invalidateApiCache();
    },
    /** Le code est-il libre ? Le serveur valide aussi la forme. */
    async checkInviteCode(code: string) {
      if (!live) return { code, available: true };
      return api<{ code: string; available: boolean; error?: string }>('/api/coach/invite/code/check', { query: { code } });
    },
    /** Le coach choisit son code : l'ancien cesse alors de fonctionner. */
    async setInviteCode(code: string) {
      if (!live) return code;
      const response = await api<{ code: string }>('/api/coach/invite/code', { method: 'PUT', body: { code } });
      invalidateApiCache();
      return response.code;
    },
    /** Le retour du coach sur une séance réalisée. Un texte vide l'efface. */
    async setSessionFeedback(athleteId: string, kind: 'run' | 'strength', sessionId: string, text: string) {
      if (!live) return { text: text || null, at: new Date().toISOString() };
      const response = await api<{ coachFeedback: { text: string | null; at: string | null } }>(
        `${athletePath(athleteId)}/feedback/${kind}/${encodeURIComponent(sessionId)}`,
        { method: 'PUT', body: { text } },
      );
      invalidateApiCache();
      return response.coachFeedback;
    },
    async generateInviteCode() {
      if (!live) return sampleInviteCode;
      return (await api<{ code: string }>('/api/coach/invite/code', { method: 'POST', body: {} })).code;
    },
    async searchAthletes(query: string) {
      if (!live) {
        const needle = query.trim().toLowerCase();
        return mapSearchResults(sampleSearchResults.filter((result) => `${result.firstName} ${result.lastName} ${result.email}`.toLowerCase().includes(needle)));
      }
      return mapSearchResults(await api<ApiUserSearchResult[]>('/api/coach/users/search', { query: { query: query.trim() } }));
    },
    async inviteAthlete(athleteId: string, packageType: ApiPackageType) {
      if (!live) return;
      await api('/api/coach/invite/direct', { method: 'POST', body: { athleteId, packageType } });
      invalidateApiCache();
    },
    async createAthleteSession(athleteId: string, payload: NewPlannedSession & { runBlocks?: ApiRunBlock[]; strengthPlan?: ApiStrengthPlan }) {
      if (!live) return;
      await api(`${athletePath(athleteId)}/planning`, { method: 'POST', body: { ...payload, date: noonIso(payload.date), status: 'planned' } });
      invalidateApiCache();
    },
    async updateAthleteSession(
      athleteId: string,
      planId: string,
      patch: {
        sessionType?: string;
        description?: string;
        expectedFeeling?: number | null;
        targetDuration?: number | null;
        runBlocks?: ApiRunBlock[];
        strengthPlan?: ApiStrengthPlan;
      },
    ) {
      if (!live) return;
      await api(`${athletePath(athleteId)}/planning/${encodeURIComponent(planId)}`, { method: 'PATCH', body: patch });
      invalidateApiCache();
    },
    async duplicateAthleteSession(athleteId: string, planId: string, isoDay: string) {
      if (!live) return;
      await api(`${athletePath(athleteId)}/planning/${encodeURIComponent(planId)}/duplicate`, { method: 'POST', body: { targetDate: noonIso(isoDay) } });
      invalidateApiCache();
    },
    async deleteAthleteSession(athleteId: string, planId: string) {
      if (!live) return;
      await api(`${athletePath(athleteId)}/planning/${encodeURIComponent(planId)}`, { method: 'DELETE' });
      invalidateApiCache();
    },
    /** Les séances supprimables à partir d'un jour, tous mois confondus (jamais une séance réalisée). */
    async removableSessionsFrom(athleteId: string, isoDay: string): Promise<PlannedSession[]> {
      const removable = (session: PlannedSession) => session.date >= isoDay && session.status !== 'done';
      if (!live) return Object.values(samplePlanning.sessionsByDay).flat().filter(removable);
      // La veille en borne basse : la date est ensuite comparée en jour local, comme dans le calendrier.
      const startDate = toIsoDay(addDays(parseDay(isoDay), -1));
      const rows = await api<ApiPlannedRunDetail[]>(`${athletePath(athleteId)}/planning`, { query: { startDate } });
      return rows.map((row) => mapPlanned(row)).filter(removable);
    },
    /** Supprime plusieurs séances en une requête ; renvoie le nombre réellement supprimé. */
    async deleteAthleteSessions(athleteId: string, ids: string[]) {
      if (!live) return ids.length;
      const { deleted } = await api<{ deleted: number }>(`${athletePath(athleteId)}/planning/delete-many`, { method: 'POST', body: { ids } });
      invalidateApiCache();
      return deleted;
    },
    /** Planifie une séance type : l'API calcule les allures à partir de la VMA de l'athlète. */
    async assignTemplate(templateId: string, athleteId: string, isoDay: string) {
      await assignToAthletes(templateId, [athleteId], isoDay);
    },
    assignTemplateToAthletes: assignToAthletes,
    /** Reprend une séance déjà planifiée dans la bibliothèque, allures remises en zones. */
    async saveSessionAsTemplate(athleteId: string, planId: string, name: string) {
      if (!live) return;
      const planned = await api<ApiPlannedRunDetail>(`${athletePath(athleteId)}/planning/${encodeURIComponent(planId)}`);
      await api('/api/coach/session-templates', { method: 'POST', body: plannedToTemplatePayload(planned, name) });
      invalidateApiCache();
    },
    async createTemplate(payload: TemplatePayload) {
      if (!live) return;
      await api('/api/coach/session-templates', { method: 'POST', body: payload });
      invalidateApiCache();
    },
    async updateTemplate(templateId: string, payload: TemplatePayload) {
      if (!live) return;
      await api(`/api/coach/session-templates/${encodeURIComponent(templateId)}`, { method: 'PATCH', body: payload });
      invalidateApiCache();
    },
    async deleteTemplate(templateId: string) {
      if (!live) return;
      await api(`/api/coach/session-templates/${encodeURIComponent(templateId)}`, { method: 'DELETE' });
      invalidateApiCache();
    },
    async removeAthlete(athleteId: string) {
      if (!live) return;
      await api(athletePath(athleteId), { method: 'DELETE' });
      invalidateApiCache();
    },
    /** FTP en watts, CSS en secondes / 100 m ; null efface la valeur. */
    async updateAthleteReferences(athleteId: string, body: { ftp?: number | null; css?: number | null }) {
      if (!live) return;
      await api(`${athletePath(athleteId)}/references`, { method: 'PATCH', body });
      invalidateApiCache();
    },
    async createExercise(body: ApiExerciseInput) {
      if (!live) return { _id: `demo-${Date.now()}`, name: body.name, primaryMuscle: body.primaryMuscle, equipment: body.equipment, createdBy: user?.id ?? null } as ApiExercise;
      const exercise = await api<ApiExercise>('/api/exercises', { method: 'POST', body });
      invalidateApiCache();
      return exercise;
    },
    async updateExercise(id: string, body: ApiExerciseInput) {
      if (!live) return;
      await api(`/api/exercises/${encodeURIComponent(id)}`, { method: 'PUT', body });
      invalidateApiCache();
    },
    async deleteExercise(id: string) {
      if (!live) return;
      await api(`/api/exercises/${encodeURIComponent(id)}`, { method: 'DELETE' });
      invalidateApiCache();
    },
    /** Les noms déjà présents chez le coach sont ignorés par le serveur. */
    async importExercises(exercises: ApiExerciseInput[]) {
      if (!live) return { created: exercises.length, skipped: 0 };
      const result = await api<{ created: number; skipped: number }>('/api/exercises/import', { method: 'POST', body: { exercises } });
      invalidateApiCache();
      return result;
    },
    async updateAthleteRaceIndexes(athleteId: string, indexes: { k5: number | null; k10: number | null; half: number | null; marathon: number | null }) {
      if (!live) return;
      await api(`${athletePath(athleteId)}/race-indexes`, { method: 'PATCH', body: indexes });
      invalidateApiCache();
    },
    async updateAthleteVma(athleteId: string, vma: number) {
      if (!live) return;
      await api(`${athletePath(athleteId)}/vma`, { method: 'PATCH', body: { vma } });
      invalidateApiCache();
    },
    async updateProfile(patch: Pick<ApiUser, 'disciplines' | 'diplomas' | 'experience' | 'bio'>) {
      if (!user) return;
      if (!live) {
        updateUser({ ...user, ...patch });
        return;
      }
      updateUser(await api<ApiUser>('/api/auth/profile', { method: 'PATCH', body: patch }));
    },
  };
}

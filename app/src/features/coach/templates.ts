// Bibliothèque de séances types du coach.
import { SESSION_TYPE_LABELS } from '@/features/athlete/mappers';
import { blocksToSegments } from '@/features/athlete/run-blocks';
import { mapPlannedDetail, mapStrengthPlan } from '@/features/athlete/session-detail';
import type { PlannedSessionDetail } from '@/features/athlete/types';
import { useSessionQuery } from '@/features/auth/use-session-query';
import { stepValueLabel, type EditableBlock, type EditableStep } from '@/features/sessions/run-blocks-model';
import { api } from '@/lib/api';
import type {
  ApiPaceConfig,
  ApiPaceSource,
  ApiPlanExercise,
  ApiPlannedRunDetail,
  ApiRunBlock,
  ApiRunBlockStep,
  ApiSessionTemplate,
  ApiSportReference,
  ApiTemplateRunBlock,
  ApiTemplateRunBlockStep,
} from '@/lib/api-types';
import { formatDecimal, formatHoursMinutes } from '@/lib/format';
import { PACE_ZONES } from '@/lib/pace-zones';
import { totals, type Segment } from '@/lib/sessions';
import { formatMeters, sportSegments, sportTotals } from '@/features/athlete/sport-blocks';

import { sampleTemplates } from './sample-data';

export type TemplateRow = {
  id: string;
  name: string;
  sport: ApiSessionTemplate['sport'];
  /** Sous-type (fractionné, tempo…) : pour distinguer deux séances d'un même sport. */
  sessionType?: string;
  meta: string;
  segments: Segment[];
};

export type TemplateGroup = { label: string; templates: TemplateRow[] };

/** Corps de création / modification d'une séance type. */
export type TemplatePayload = Pick<
  ApiSessionTemplate,
  'name' | 'description' | 'sport' | 'sessionType' | 'targetDistance' | 'targetDuration' | 'expectedFeeling' | 'runBlocks' | 'strengthPlan'
> &
  Partial<Pick<ApiSessionTemplate, 'sportBlocks' | 'pool'>>;

// Ordre d'affichage des familles de séances de course ; la muscu vient en dernier.
const RUNNING_ORDER = ['fractionne', 'tempo', 'sortie_longue', 'endurance', 'cotes', 'fartlek', 'recuperation'];

function pacePercent(pace?: ApiPaceConfig) {
  if (!pace) return undefined;
  if (pace.mode === 'vmaPercent' && pace.vmaPercent) return pace.vmaPercent;
  if (pace.mode === 'zone' && pace.zone) return pace.vmaPercent ?? PACE_ZONES[pace.zone]?.percent;
  return undefined;
}

function toPaceSource(pace?: ApiPaceConfig): ApiPaceSource | null {
  const percent = pacePercent(pace);
  return percent ? { mode: 'zone', zone: pace?.zone ?? null, vmaPercent: percent, index: pace?.index ?? null } : null;
}

// Une séance type exprime l'allure en zone ou % VMA : on la ramène au format des séances planifiées.
function toPlannedStep(step: ApiTemplateRunBlockStep): ApiRunBlockStep {
  return {
    ...step,
    pace: step.pace?.mode === 'absolute' ? (step.pace.absolute ?? null) : null,
    recoveryPace: step.recoveryPace?.mode === 'absolute' ? (step.recoveryPace.absolute ?? null) : null,
    paceSource: toPaceSource(step.pace),
    recoveryPaceSource: toPaceSource(step.recoveryPace),
  };
}

export const templateRunBlocks = (blocks: ApiSessionTemplate['runBlocks']): ApiRunBlock[] =>
  blocks.map((block) => ({ ...toPlannedStep(block), children: block.children?.map(toPlannedStep) }));

// Éditeur → séance type : on stocke la zone ou le %, jamais une allure calculée.
function toPaceConfig(pace: string | null | undefined, source: ApiPaceSource | null | undefined): NonNullable<ApiPaceConfig> {
  if (source?.mode === 'zone' || source?.mode === 'vmaPercent') return { mode: 'zone', zone: source.zone ?? null, vmaPercent: source.vmaPercent ?? null, absolute: null, index: source.index ?? null };
  return { mode: 'absolute', zone: null, vmaPercent: null, absolute: pace || null };
}

function toTemplateStep(step: EditableStep, order: number): ApiTemplateRunBlockStep {
  return {
    role: step.role,
    mode: step.mode,
    distance: step.distance ?? null,
    duration: step.duration ?? null,
    durationMax: step.mode === 'duration' ? (step.durationMax ?? null) : null,
    pace: toPaceConfig(step.pace, step.paceSource),
    repetitions: Math.max(1, step.repetitions ?? 1),
    description: step.description || '',
    recoveryMode: step.recoveryMode ?? null,
    recoveryDistance: step.recoveryDistance ?? null,
    recoveryDuration: step.recoveryDuration ?? null,
    recoveryPace: step.recoveryMode ? toPaceConfig(step.recoveryPace, step.recoveryPaceSource) : null,
    recoveryDescription: step.recoveryDescription || '',
    skipLastRecovery: Boolean(step.recoveryMode && step.skipLastRecovery),
    order,
  };
}

export const toTemplateBlocks = (blocks: EditableBlock[]): ApiTemplateRunBlock[] =>
  blocks.map((block, order) => ({ ...toTemplateStep(block, order), children: block.children?.length ? block.children.map(toTemplateStep) : undefined }));

/** Étape principale de référence (première en zone VMA), pour les allures individualisées. */
export function mainPercent(template: ApiSessionTemplate): { percent: number; label: string } | undefined {
  for (const block of template.runBlocks ?? []) {
    if (block.role !== 'main') continue;
    for (const step of block.children?.length ? block.children : [block]) {
      const percent = pacePercent(step.pace);
      if (percent) return { percent, label: `${stepValueLabel(toPlannedStep(step))} à ${percent} % VMA` };
    }
  }
  return undefined;
}

/** `reference` : FTP / CSS d'aperçu, pour chiffrer une séance de vélo ou de natation. */
export function templateToDetail(template: ApiSessionTemplate, reference?: ApiSportReference | null): PlannedSessionDetail {
  return mapPlannedDetail({
    _id: template._id,
    date: new Date().toISOString(),
    activityType: template.sport,
    sessionType: template.sessionType,
    title: template.name,
    description: template.description,
    targetDistance: template.targetDistance,
    targetDuration: template.targetDuration,
    targetPace: null,
    status: 'planned',
    feeling: null,
    generatedBy: 'coach',
    createdBy: null,
    runBlocks: templateRunBlocks(template.runBlocks ?? []),
    strengthPlan: template.strengthPlan ?? undefined,
    sportBlocks: template.sportBlocks ?? [],
    pool: template.pool ?? null,
    reference: reference ?? null,
  });
}

// Les exercices peuplés reviennent en objets : l'API attend leurs identifiants.
const withExerciseId = (item?: ApiPlanExercise): ApiPlanExercise | undefined =>
  item?.exercise ? { ...item, exercise: typeof item.exercise === 'string' ? item.exercise : item.exercise._id } : undefined;

/** Séance planifiée → séance type : l'allure repasse en zone ou % de VMA, sinon en allure fixe. */
function toTemplatePace(pace: string | null | undefined, source: ApiPaceSource | null | undefined): ApiPaceConfig {
  if (source?.zone) return { mode: 'zone', zone: source.zone, vmaPercent: source.vmaPercent ?? null, index: source.index ?? null };
  if (source?.vmaPercent) return { mode: 'vmaPercent', vmaPercent: source.vmaPercent, index: source.index ?? null };
  return pace ? { mode: 'absolute', absolute: pace } : null;
}

function toTemplateStepFromPlanned(step: ApiRunBlockStep): ApiTemplateRunBlockStep {
  const { pace, recoveryPace, paceSource, recoveryPaceSource, ...rest } = step;
  return { ...rest, pace: toTemplatePace(pace, paceSource), recoveryPace: toTemplatePace(recoveryPace, recoveryPaceSource) };
}

/**
 * Corps d'une séance type reprise d'une séance planifiée : les allures calculées pour
 * l'athlète redeviennent des zones, pour se recalculer chez le prochain.
 */
export function plannedToTemplatePayload(planned: ApiPlannedRunDetail, name: string): TemplatePayload {
  const running = planned.activityType === 'running';
  const plan = planned.strengthPlan;
  if (planned.activityType === 'bike' || planned.activityType === 'swim') {
    return {
      name,
      description: planned.description,
      sport: planned.activityType,
      sessionType: planned.activityType,
      targetDistance: planned.targetDistance,
      targetDuration: planned.targetDuration,
      runBlocks: [],
      strengthPlan: null,
      sportBlocks: planned.sportBlocks ?? [],
      pool: planned.pool ?? null,
    };
  }
  return {
    name,
    description: planned.description,
    sport: planned.activityType === 'strength' ? 'strength' : 'running',
    sessionType: planned.sessionType,
    targetDistance: planned.targetDistance,
    targetDuration: planned.targetDuration,
    runBlocks: running
      ? (planned.runBlocks ?? []).map((block) => ({ ...toTemplateStepFromPlanned(block), children: block.children?.map(toTemplateStepFromPlanned) }))
      : [],
    strengthPlan:
      running || !plan
        ? null
        : {
            ...plan,
            exercises: plan.exercises?.map(withExerciseId).filter((item): item is ApiPlanExercise => Boolean(item)),
            circuit: plan.circuit ? { ...plan.circuit, exercises: plan.circuit.exercises?.map(withExerciseId).filter((item): item is ApiPlanExercise => Boolean(item)) } : undefined,
            superset: plan.superset ? { ...plan.superset, pairs: plan.superset.pairs?.map((pair) => ({ a: withExerciseId(pair.a), b: withExerciseId(pair.b) })) } : undefined,
          },
  };
}

/** Copie d'une séance type, prête à être recréée. */
export function templateCopyPayload(template: ApiSessionTemplate): TemplatePayload {
  const plan = template.strengthPlan;
  return {
    name: `${template.name} (copie)`,
    description: template.description,
    sport: template.sport,
    sessionType: template.sessionType,
    targetDistance: template.targetDistance,
    targetDuration: template.targetDuration,
    runBlocks: template.runBlocks ?? [],
    sportBlocks: template.sportBlocks ?? [],
    pool: template.pool ?? null,
    expectedFeeling: template.expectedFeeling ?? null,
    strengthPlan: plan
      ? {
          ...plan,
          exercises: plan.exercises?.map(withExerciseId).filter((item): item is ApiPlanExercise => Boolean(item)),
          circuit: plan.circuit ? { ...plan.circuit, exercises: plan.circuit.exercises?.map(withExerciseId).filter((item): item is ApiPlanExercise => Boolean(item)) } : undefined,
          superset: plan.superset ? { ...plan.superset, pairs: plan.superset.pairs?.map((pair) => ({ a: withExerciseId(pair.a), b: withExerciseId(pair.b) })) } : undefined,
        }
      : null,
  };
}

function mapEnduranceRow(template: ApiSessionTemplate & { sport: 'bike' | 'swim' }): TemplateRow {
  const blocks = template.sportBlocks ?? [];
  const segments = sportSegments(blocks, template.sport);
  const estimate = sportTotals(blocks, template.sport);
  const minutes = template.targetDuration ?? (estimate.seconds ? estimate.seconds / 60 : undefined);
  const meters = template.sport === 'swim' ? estimate.meters || (template.targetDistance ? template.targetDistance * 1000 : 0) : 0;
  const parts = [meters ? formatMeters(meters) : null, minutes ? `≈ ${formatHoursMinutes(minutes * 60)}` : null];
  if (template.usageCount) parts.push(`${template.usageCount}× utilisée`);
  return { id: template._id, name: template.name, sport: template.sport, sessionType: template.sessionType, meta: parts.filter(Boolean).join(' · '), segments };
}

function mapTemplateRow(template: ApiSessionTemplate): TemplateRow {
  if (template.sport === 'bike' || template.sport === 'swim') return mapEnduranceRow(template as ApiSessionTemplate & { sport: 'bike' | 'swim' });
  const running = template.sport === 'running';
  const segments = running ? blocksToSegments(templateRunBlocks(template.runBlocks ?? [])) : [];
  const total = totals(segments);
  const plan = running ? undefined : mapStrengthPlan(template.strengthPlan ?? undefined);
  const exercises = plan
    ? plan.exercises.length + (plan.circuit?.exercises.length ?? 0) + (plan.superset?.pairs.reduce((count, pair) => count + (pair.a ? 1 : 0) + (pair.b ? 1 : 0), 0) ?? 0)
    : 0;
  const km = template.targetDistance ?? (total.dist ? total.dist / 1000 : undefined);
  const minutes = template.targetDuration ?? (total.sec ? total.sec / 60 : plan?.estimatedDuration);

  const parts = running
    ? [km ? `≈ ${formatDecimal(km)} km` : null, minutes ? `≈ ${formatHoursMinutes(minutes * 60)}` : null]
    : [exercises ? `${exercises} exercice${exercises > 1 ? 's' : ''}` : null, minutes ? `≈ ${formatHoursMinutes(minutes * 60)}` : null];
  if (template.usageCount) parts.push(`${template.usageCount}× utilisée`);

  return { id: template._id, name: template.name, sport: template.sport, sessionType: template.sessionType, meta: parts.filter(Boolean).join(' · '), segments };
}

const SPORT_GROUPS: Partial<Record<ApiSessionTemplate['sport'], string>> = { strength: 'Muscu', bike: 'Vélo', swim: 'Natation' };

export function groupTemplates(templates: ApiSessionTemplate[]): TemplateGroup[] {
  // Course par type, puis la muscu, le vélo et la natation.
  const tail = ['strength', 'bike', 'swim'];
  const rank = (template: ApiSessionTemplate) =>
    tail.includes(template.sport) ? RUNNING_ORDER.length + tail.indexOf(template.sport) : Math.max(0, RUNNING_ORDER.indexOf(template.sessionType));
  const groups = new Map<string, TemplateRow[]>();
  [...templates]
    .sort((a, b) => rank(a) - rank(b))
    .forEach((template) => {
      const label = SPORT_GROUPS[template.sport] ?? SESSION_TYPE_LABELS[template.sessionType] ?? 'Course';
      groups.set(label, [...(groups.get(label) ?? []), mapTemplateRow(template)]);
    });
  return [...groups].map(([label, rows]) => ({ label, templates: rows }));
}

export function useTemplates() {
  return useSessionQuery(
    'coach:templates',
    async () => groupTemplates(await api<ApiSessionTemplate[]>('/api/coach/session-templates')),
    () => groupTemplates(sampleTemplates),
  );
}

/** Séance type complète (exercices peuplés) ; null quand on en crée une nouvelle. */
export function useTemplate(id?: string) {
  return useSessionQuery<ApiSessionTemplate | null>(
    `coach:template:${id ?? 'nouvelle'}`,
    async () => (id ? api<ApiSessionTemplate>(`/api/coach/session-templates/${encodeURIComponent(id)}`) : null),
    () => (id ? (sampleTemplates.find((template) => template._id === id) ?? sampleTemplates[0]) : null),
  );
}

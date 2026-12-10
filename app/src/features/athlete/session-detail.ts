// Séance planifiée détaillée : blocs de course (profil d'intensité, déroulé) et plan de musculation.
import type { ApiPlanExercise, ApiPlannedRunDetail } from '@/lib/api-types';

import { mapPlanned } from './mappers';
import { mapOtherActivity } from './other-sports';
import { blocksToSegments, describeBlocks } from './run-blocks';
import { describeSportBlocks, sportSegments, type EnduranceSport } from './sport-blocks';
import type { ExerciseBlockRef, PlanExercise, PlannedSessionDetail, StrengthPlanView } from './types';

export const MUSCLE_LABELS: Record<string, string> = {
  chest: 'Pectoraux',
  back: 'Dos',
  shoulders: 'Épaules',
  biceps: 'Biceps',
  triceps: 'Triceps',
  forearms: 'Avant-bras',
  core: 'Sangle abdominale',
  quadriceps: 'Quadriceps',
  hamstrings: 'Ischio-jambiers',
  glutes: 'Fessiers',
  calves: 'Mollets',
  full_body: 'Corps complet',
};

function planExercise(item: ApiPlanExercise | undefined, key: string, block: ExerciseBlockRef): PlanExercise | null {
  if (!item?.exercise) return null;
  const ref = typeof item.exercise === 'string' ? { _id: item.exercise, name: 'Exercice', primaryMuscle: undefined } : item.exercise;
  return {
    key,
    exerciseId: ref._id,
    name: ref.name,
    muscle: ref.primaryMuscle ? MUSCLE_LABELS[ref.primaryMuscle] : undefined,
    sets: item.targetSets,
    reps: item.targetReps,
    weight: item.targetWeight,
    rest: item.targetRest,
    notes: item.notes?.trim() || undefined,
    block,
  };
}

const isPresent = <T,>(value: T | null): value is T => value !== null;

export function mapStrengthPlan(plan: ApiPlannedRunDetail['strengthPlan']): StrengthPlanView | undefined {
  if (!plan) return undefined;
  const single: ExerciseBlockRef = { kind: 'single', pairIndex: null, slot: null };
  const exercises = (plan.exercises ?? []).map((item, index) => planExercise(item, `single-${index}`, single)).filter(isPresent);

  const circuitExercises = (plan.circuit?.exercises ?? [])
    .map((item, index) => planExercise(item, `circuit-${index}`, { kind: 'circuit', pairIndex: null, slot: null }))
    .filter(isPresent);

  const pairs = (plan.superset?.pairs ?? [])
    .map((pair, pairIndex) => ({
      a: planExercise(pair.a, `superset-${pairIndex}-a`, { kind: 'superset', pairIndex, slot: 'a' }) ?? undefined,
      b: planExercise(pair.b, `superset-${pairIndex}-b`, { kind: 'superset', pairIndex, slot: 'b' }) ?? undefined,
    }))
    .filter((pair) => pair.a || pair.b);

  return {
    exercises,
    circuit: circuitExercises.length
      ? { name: plan.circuit?.name || undefined, rounds: plan.circuit?.rounds ?? 3, restBetweenRoundsSec: plan.circuit?.restBetweenRounds ?? 60, exercises: circuitExercises }
      : undefined,
    superset: pairs.length
      ? { name: plan.superset?.name || undefined, sets: plan.superset?.sets ?? 4, restBetweenSetsSec: plan.superset?.restBetweenSets ?? 90, pairs }
      : undefined,
    estimatedDuration: plan.estimatedDuration,
  };
}

/** Bloc principal dont l'allure vient de la VMA : c'est lui que la forme du jour décale. */
const isAdjustable = (step: NonNullable<ApiPlannedRunDetail['runBlocks']>[number]) =>
  step.role === 'main' && Boolean(step.paceSource?.resolvedFromVma) && Boolean(step.paceSource?.mode) && step.paceSource?.mode !== 'absolute' && !step.paceSource?.overridden;

export function mapPlannedDetail(raw: ApiPlannedRunDetail, vma?: number, coachName?: string): PlannedSessionDetail {
  // Les totaux manquants sont estimés depuis les blocs par `mapPlanned`.
  const base = mapPlanned(raw, coachName, vma);
  const running = raw.activityType === 'running';
  const endurance = (raw.activityType === 'bike' || raw.activityType === 'swim') && Boolean(raw.sportBlocks?.length);
  const sport = raw.activityType as EnduranceSport;
  const segments = running
    ? blocksToSegments(raw.runBlocks ?? [], vma)
    : endurance
      ? sportSegments(raw.sportBlocks ?? [], sport, raw.reference)
      : [];
  const linkedRunId = typeof raw.linkedRun === 'string' ? raw.linkedRun : (raw.linkedRun?._id ?? undefined);

  return {
    ...base,
    sessionType: raw.sessionType,
    blocks: running ? describeBlocks(raw.runBlocks ?? [], vma) : endurance ? describeSportBlocks(raw.sportBlocks ?? [], sport, raw.reference) : [],
    segments,
    textPlan: [
      { label: 'Échauffement', text: raw.warmup?.trim() ?? '' },
      { label: 'Corps de séance', text: raw.mainWorkout?.trim() ?? '' },
      { label: 'Retour au calme', text: raw.cooldown?.trim() ?? '' },
    ].filter((item) => item.text),
    strength: raw.activityType === 'strength' ? mapStrengthPlan(raw.strengthPlan) : undefined,
    linkedRunId,
    linkedOther: raw.linkedOtherActivity && typeof raw.linkedOtherActivity === 'object' ? mapOtherActivity(raw.linkedOtherActivity) : undefined,
    context: raw.context ? { fatigue: raw.context.fatigue ?? null, weekType: raw.context.weekType ?? null } : undefined,
    adjustable: running && (raw.runBlocks ?? []).some((block) => [block, ...(block.children ?? [])].some(isAdjustable)),
  };
}

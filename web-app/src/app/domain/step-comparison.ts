import type { ApiSessionPart, ApiStepComparison, ApiStepSide } from '../core/api-types';
import { formatDecimal, formatPace } from '../core/format';

// Prévu / réalisé, étape par étape : tout ce que les diagrammes ont à dessiner,
// calculé une fois ici pour que le web et le mobile affichent la même chose.

/** Écart toléré autour de l'allure cible d'une répétition (s/km). */
export const REP_TOLERANCE_SEC = 5;
/** Échauffement, retour au calme, footing : on ne court pas à 5 secondes près. */
export const CALM_TOLERANCE_SEC = 10;

export type StepKind = ApiStepComparison['kind'];
/** ok : dans la cible · off : hors cible · missed : pas courue · none : pas d'allure cible. */
export type StepStatus = 'ok' | 'off' | 'missed' | 'none';

export type StepView = {
  key: string;
  kind: StepKind;
  rep?: number;
  title: string;
  /** Libellé sous une barre étroite : « Éch. », « 3 », « Ret. ». */
  short: string;
  /** Allure calme (échauffement, récupération, retour au calme) : barre claire. */
  calm: boolean;
  seconds: number;
  plannedPace?: number;
  donePace?: number;
  /** Réalisé − prévu en s/km : positif = plus lent. */
  gap?: number;
  /** « +13 s », « −8 s ». */
  gapLabel?: string;
  /** « 13 s/km plus lent que prévu ». */
  gapSentence?: string;
  status: StepStatus;
  heartRate?: number;
  plannedLabel: string;
  doneLabel: string;
  /** Hauteurs de barre, de 0 à 1 (proportionnelles à la vitesse). */
  doneLevel: number;
  plannedLevel?: number;
};

export type PhaseRow = { label: string; planned: string; done: string; gap?: string; status: StepStatus };

export type StepChart = {
  /** Étapes courues, dans l'ordre : la frise du coach. */
  steps: StepView[];
  /** Étapes avec une allure cible, récupérations exclues : les paires de barres de l'athlète. */
  pairs: StepView[];
  /** Répétitions courues qui avaient une allure cible. */
  reps: StepView[];
  totalSeconds: number;
  grid: { level: number; label: string }[];
  phases: { label: string; seconds: number }[];
  ticks: { at: number; label: string }[];
  rows: PhaseRow[];
  verdict?: { label: string; ok: boolean };
  /** Étape mise en avant à l'ouverture : le premier écart, sinon la première répétition. */
  focusKey?: string;
  tolerance: number;
  /** Demi-hauteur du graphique des écarts, en s/km. */
  gapRange: number;
  /** Part de la durée totale entre deux répétitions : dit si les écarts chiffrés tiennent au-dessus des barres. */
  repShare: number;
};

const TITLES: Record<Exclude<StepKind, 'effort'>, string> = { warmup: 'Échauffement', recovery: 'Récupération', cooldown: 'Retour au calme' };
const SHORTS: Record<Exclude<StepKind, 'effort'>, string> = { warmup: 'Éch.', recovery: 'Récup', cooldown: 'Ret.' };

const durationText = (seconds: number) => {
  if (seconds < 60) return `${seconds} s`;
  const rest = seconds % 60;
  return rest ? `${Math.floor(seconds / 60)} min ${String(rest).padStart(2, '0')}` : `${seconds / 60} min`;
};

const distanceText = (meters: number) => {
  if (meters < 1000) return `${meters} m`;
  return `${formatDecimal(meters / 1000, meters % 1000 === 0 ? 0 : meters % 100 === 0 ? 1 : 2)} km`;
};

const speedOf = (paceSec?: number | null) => (paceSec && paceSec > 0 ? 3600 / paceSec : 0);

/** « 400 m · 3:45 /km » — le volume se lit dans l'unité choisie par le coach. */
function sideLabel(side: ApiStepSide, byDistance: boolean) {
  const volume = byDistance && side.distance ? distanceText(Math.round(side.distance / 10) * 10) : side.seconds ? durationText(side.seconds) : side.distance ? distanceText(side.distance) : '';
  const pace = side.paceSec ? `${formatPace(side.paceSec)} /km` : '';
  return [volume, pace].filter(Boolean).join(' · ') || '—';
}

const signed = (gap: number) => (gap === 0 ? '0 s' : `${gap > 0 ? '+' : '−'}${Math.abs(gap)} s`);
const sentence = (gap: number) => (gap === 0 ? 'Pile l’allure prévue' : `${Math.abs(gap)} s/km plus ${gap < 0 ? 'vite' : 'lent'} que prévu`);

export function buildStepChart(raw?: ApiStepComparison[] | null): StepChart | undefined {
  if (!raw?.length) return undefined;

  const efforts = raw.filter((step) => step.kind === 'effort').length;
  const tolerance = efforts > 1 ? REP_TOLERANCE_SEC : CALM_TOLERANCE_SEC;
  const speeds = raw.flatMap((step) => [speedOf(step.planned.paceSec), speedOf(step.done?.paceSec)]);
  const top = Math.max(8, ...speeds) * 1.12;

  const all: StepView[] = raw.map((step, index) => {
    const calm = step.kind !== 'effort';
    const plannedPace = step.planned.paceSec ?? undefined;
    const donePace = step.done?.paceSec ?? undefined;
    const gap = plannedPace && donePace ? Math.round(donePace - plannedPace) : undefined;
    const limit = calm ? CALM_TOLERANCE_SEC : tolerance;
    const status: StepStatus = !step.done ? 'missed' : gap === undefined ? 'none' : Math.abs(gap) <= limit ? 'ok' : 'off';
    const byDistance = Boolean(step.planned.distance);
    return {
      key: String(index),
      kind: step.kind,
      rep: step.rep,
      title: step.kind === 'effort' ? (efforts > 1 ? `Répétition ${step.rep}` : 'Corps de séance') : TITLES[step.kind],
      short: step.kind === 'effort' ? String(step.rep ?? '') : SHORTS[step.kind],
      calm,
      seconds: step.done?.seconds ?? 0,
      plannedPace,
      donePace,
      gap,
      gapLabel: gap === undefined ? undefined : signed(gap),
      gapSentence: gap === undefined ? undefined : sentence(gap),
      status,
      heartRate: step.done?.heartRate ?? undefined,
      plannedLabel: sideLabel(step.planned, byDistance),
      doneLabel: step.done ? sideLabel(step.done, byDistance) : 'Pas faite',
      doneLevel: speedOf(donePace) / top,
      plannedLevel: plannedPace ? speedOf(plannedPace) / top : undefined,
    };
  });

  const steps = all.filter((step) => step.status !== 'missed' && step.seconds > 0);
  if (!steps.length) return undefined;
  const totalSeconds = steps.reduce((sum, step) => sum + step.seconds, 0);
  const pairs = all.filter((step) => step.kind !== 'recovery' && step.plannedPace);
  const reps = steps.filter((step) => step.kind === 'effort' && step.gap !== undefined);

  // Graduations : des vitesses rondes, lues en allure.
  const stride = top <= 13 ? 3 : 4;
  const grid: StepChart['grid'] = [];
  for (let speed = stride; speed < top * 0.97; speed += stride) grid.push({ level: speed / top, label: formatPace(3600 / speed) });

  const phases: StepChart['phases'] = [];
  for (const step of steps) {
    const label = step.kind === 'warmup' ? 'Échauffement' : step.kind === 'cooldown' ? 'Retour au calme' : 'Corps de séance';
    const last = phases[phases.length - 1];
    if (last?.label === label) last.seconds += step.seconds;
    else phases.push({ label, seconds: step.seconds });
  }

  const minutes = totalSeconds / 60;
  const every = [5, 10, 15, 20, 30, 60].find((value) => minutes / value <= 6) ?? 60;
  const ticks: StepChart['ticks'] = [];
  for (let minute = 0; minute <= minutes; minute += every) ticks.push({ at: (minute * 60) / totalSeconds, label: minute ? `${minute} min` : '0' });

  const targeted = all.filter((step) => step.kind === 'effort' && step.plannedPace);
  const onTarget = targeted.filter((step) => step.status === 'ok').length;
  const verdict = !targeted.length
    ? undefined
    : targeted.length === 1
      ? { label: onTarget ? 'Dans la cible' : 'Hors cible', ok: onTarget === 1 }
      : { label: `${onTarget} répétition${onTarget > 1 ? 's' : ''} sur ${targeted.length} dans la cible`, ok: onTarget === targeted.length };

  const gaps = reps.map((step) => Math.abs(step.gap ?? 0));
  // D'un départ de répétition au suivant : la dernière n'a personne derrière elle, elle ne compte pas.
  const starts = steps.map((step, index) => ({ step, at: steps.slice(0, index).reduce((sum, before) => sum + before.seconds, 0) })).filter((entry) => entry.step.kind === 'effort');
  const spacing = starts.slice(1).map((entry, index) => entry.at - starts[index].at);

  return {
    steps,
    pairs,
    reps,
    totalSeconds,
    grid,
    phases,
    ticks,
    rows: phaseRows(raw, all, tolerance),
    verdict,
    focusKey: (steps.find((step) => step.status === 'off' && step.kind === 'effort') ?? steps.find((step) => step.kind === 'effort') ?? steps[0]).key,
    tolerance,
    gapRange: Math.max(15, ...gaps) * 1.25,
    repShare: Math.min(1, ...spacing.map((value) => value / totalSeconds)),
  };
}

// ── Séance courue en plusieurs sorties ──

export type SessionView = {
  parts: { id: string; label: string; detail: string; current: boolean }[];
  /** Vrai quand la sortie ouverte porte la séance prévue : c'est elle qui se compare au plan. */
  planned: boolean;
  /** Totaux de la séance entière, toutes sorties confondues. */
  distanceKm: number;
  durationSec: number;
  paceSecPerKm?: number;
};

const PART_LABELS = { warmup: 'Échauffement', main: 'Corps de séance', cooldown: 'Retour au calme' } as const;

export function buildSession(parts?: ApiSessionPart[] | null): SessionView | undefined {
  if (!parts || parts.length < 2) return undefined;
  const distanceKm = parts.reduce((sum, part) => sum + (part.distance ?? 0), 0);
  const durationSec = Math.round(parts.reduce((sum, part) => sum + (part.duration ?? 0), 0) * 60);
  return {
    parts: parts.map((part, index) => ({
      id: part._id,
      label: part.role ? PART_LABELS[part.role] : `Sortie ${index + 1}`,
      detail: [part.distance ? `${formatDecimal(part.distance, 2)} km` : '', part.duration ? durationText(Math.round(part.duration * 60)) : '', part.averagePace ? `${part.averagePace} /km` : '']
        .filter(Boolean)
        .join(' · '),
      current: part.current,
    })),
    planned: parts.some((part) => part.current && part.planned),
    distanceKm,
    durationSec,
    paceSecPerKm: distanceKm > 0 && durationSec > 0 ? Math.round(durationSec / distanceKm) : undefined,
  };
}

/** Le tableau du coach : une ligne par phase, le corps de séance résumé en une seule. */
function phaseRows(raw: ApiStepComparison[], views: StepView[], tolerance: number): PhaseRow[] {
  const rows: PhaseRow[] = [];
  const single = (kind: 'warmup' | 'cooldown') => {
    const view = views.find((step) => step.kind === kind);
    if (view) rows.push({ label: view.title, planned: view.plannedLabel, done: view.doneLabel, gap: view.gapLabel ? `${view.gapLabel}/km` : undefined, status: view.status });
  };

  single('warmup');

  const efforts = raw.filter((step) => step.kind === 'effort');
  if (efforts.length === 1) {
    const view = views.find((step) => step.kind === 'effort');
    if (view) rows.push({ label: view.title, planned: view.plannedLabel, done: view.doneLabel, gap: view.gapLabel ? `${view.gapLabel}/km` : undefined, status: view.status });
  } else if (efforts.length > 1) {
    const first = efforts[0].planned;
    const uniform = efforts.every((step) => step.planned.distance === first.distance && step.planned.seconds === first.seconds && step.planned.paceSec === first.paceSec);
    const ran = efforts.filter((step) => step.done);
    const mean = (values: number[]) => (values.length ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length) : undefined);
    const both = ran.filter((step) => step.planned.paceSec && step.done?.paceSec);
    const plannedPace = mean(both.map((step) => step.planned.paceSec ?? 0));
    const donePace = mean(both.map((step) => step.done?.paceSec ?? 0));
    const gap = plannedPace && donePace ? donePace - plannedPace : undefined;
    const offTarget = views.filter((step) => step.kind === 'effort' && (step.status === 'off' || step.status === 'missed')).length;
    const allPace = mean(ran.flatMap((step) => (step.done?.paceSec ? [step.done.paceSec] : [])));
    rows.push({
      label: 'Corps de séance',
      planned: uniform ? `${efforts.length} × ${sideLabel(first, Boolean(first.distance))}` : `${efforts.length} efforts`,
      done: ran.length ? `${ran.length} faite${ran.length > 1 ? 's' : ''}${allPace ? ` · ${formatPace(allPace)} /km en moyenne` : ''}` : 'Pas fait',
      // Une moyenne dans la cible peut cacher des répétitions ratées : ce sont elles qu'on annonce.
      gap: gap === undefined ? undefined : offTarget ? `${offTarget} hors cible` : `${signed(gap)}/km`,
      status: !ran.length ? 'missed' : gap === undefined ? 'none' : offTarget ? 'off' : 'ok',
    });
  }

  single('cooldown');
  return rows;
}

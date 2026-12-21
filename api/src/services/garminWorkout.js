// Traduit une séance planifiée Trainwise en séance Garmin Connect (Training API V2).
//
// Garmin décrit une séance en JSON : un segment par sport, des étapes (WorkoutStep)
// et des groupes répétés (WorkoutRepeatStep). Les allures de course s'expriment en
// vitesse (m/s), les distances en mètres, les durées en secondes.
// Garmin n'imbrique pas proprement deux niveaux de répétition : comme pour
// Intervals.icu, les répétitions des étapes d'un groupe sont dépliées.

const crypto = require('crypto');
const { parseRecoverySeconds, dayOf } = require('./intervalsWorkout');

// À incrémenter quand le format produit change : toutes les séances déjà envoyées
// sont alors mises à jour à la synchronisation suivante.
const FORMAT_VERSION = 2;

const PROVIDER = 'Trainwise';
const MAX_STEPS = 100;
// Tolérance autour de l'allure visée : la montre alerte en dehors de cette plage.
const PACE_MARGIN_SECONDS = 7;

const SPORTS = { running: 'RUNNING', bike: 'CYCLING', swim: 'LAP_SWIMMING', strength: 'STRENGTH_TRAINING' };
const DEFAULT_NAMES = { running: 'Course à pied', bike: 'Vélo', swim: 'Natation', strength: 'Renforcement' };
const ROLE_INTENSITY = { warmup: 'WARMUP', cooldown: 'COOLDOWN' };

const STROKES = { crawl: 'FREESTYLE', dos: 'BACKSTROKE', brasse: 'BREASTSTROKE', papillon: 'BUTTERFLY', '4n': 'IM', choix: 'CHOICE', educ: 'CHOICE', jambes: 'CHOICE', bras: 'CHOICE' };
const DRILLS = { jambes: 'KICK', bras: 'PULL' };
const STROKE_LABELS = { educ: 'Éducatifs', jambes: 'Jambes', bras: 'Bras' };
// Garmin n'accepte qu'un accessoire par étape : le premier de cette liste l'emporte.
const EQUIPMENT = [['pull', 'SWIM_PULL_BUOY'], ['plaquettes', 'SWIM_PADDLES'], ['palmes', 'SWIM_FINS'], ['planche', 'SWIM_KICKBOARD'], ['tuba', 'SWIM_SNORKEL']];
const EQUIPMENT_LABELS = { pull: 'pull-buoy', plaquettes: 'plaquettes', palmes: 'palmes', planche: 'planche', tuba: 'tuba' };

const clip = (text, max) => {
  const value = String(text || '').replace(/\s+\n/g, '\n').trim();
  return value.length > max ? value.slice(0, max - 1).trim() + '…' : value;
};

/** « 4:05 » → secondes par kilomètre, sinon null. */
const paceSeconds = (pace) => {
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(pace || '').trim());
  if (!match) return null;
  const seconds = Number(match[1]) * 60 + Number(match[2]);
  return seconds > 0 ? seconds : null;
};

const round = (value, digits = 4) => Math.round(value * 10 ** digits) / 10 ** digits;

/** Étape Garmin, avec tous les champs attendus (les absents restent à null). */
const baseStep = (fields) => ({
  type: 'WorkoutStep',
  stepOrder: 0,
  intensity: 'ACTIVE',
  description: null,
  durationType: 'OPEN',
  durationValue: null,
  durationValueType: null,
  targetType: 'OPEN',
  targetValue: null,
  targetValueLow: null,
  targetValueHigh: null,
  targetValueType: null,
  secondaryTargetType: null,
  secondaryTargetValue: null,
  secondaryTargetValueLow: null,
  secondaryTargetValueHigh: null,
  secondaryTargetValueType: null,
  strokeType: null,
  drillType: null,
  equipmentType: null,
  exerciseCategory: null,
  exerciseName: null,
  weightValue: null,
  weightDisplayUnit: null,
  ...fields
});

const timed = (seconds) => ({ durationType: 'TIME', durationValue: Math.round(seconds), durationValueType: null });
const measured = (meters) => ({ durationType: 'DISTANCE', durationValue: Math.round(meters), durationValueType: 'METER' });

const repeat = (count, steps) => ({ type: 'WorkoutRepeatStep', stepOrder: 0, repeatType: 'REPEAT_UNTIL_STEPS_CMPLT', repeatValue: count, steps });

// ──────────────── Course à pied ────────────────

const paceTarget = (pace) => {
  const seconds = paceSeconds(pace);
  if (!seconds) return { targetType: 'OPEN' };
  return {
    targetType: 'PACE',
    targetValueLow: round(1000 / (seconds + PACE_MARGIN_SECONDS)),
    targetValueHigh: round(1000 / Math.max(60, seconds - PACE_MARGIN_SECONDS))
  };
};

const runSize = (s) => {
  if (s.mode === 'duration' && s.duration > 0) return timed(s.duration * 60);
  if (s.distance > 0) return measured(s.distance * 1000);
  if (s.duration > 0) return timed(s.duration * 60);
  return null;
};

/** Une étape de course : l'effort, puis sa récupération. */
const runSteps = (s, role, repeated) => {
  const size = runSize(s);
  if (!size) return [];
  const steps = [baseStep({ intensity: ROLE_INTENSITY[role] || (repeated ? 'INTERVAL' : 'ACTIVE'), description: clip(s.description, 512) || null, ...size, ...paceTarget(s.pace) })];

  let recovery = null;
  if (s.recoveryMode === 'distance' && s.recoveryDistance > 0) recovery = measured(s.recoveryDistance * 1000);
  else if (s.recoveryMode === 'duration') {
    const seconds = parseRecoverySeconds(s.recoveryDuration);
    if (seconds > 0) recovery = timed(seconds);
  }
  if (recovery) steps.push(baseStep({ intensity: 'RECOVERY', description: clip(s.recoveryDescription, 512) || null, ...recovery, ...paceTarget(s.recoveryPace) }));
  return steps;
};

// ──────────────── Vélo ────────────────

/** Plage [bas, haut] ; une valeur seule est élargie de la marge donnée. */
const spread = (low, high, margin) => {
  const a = low ?? high;
  const b = high ?? low;
  if (a == null) return null;
  const [min, max] = [Math.min(a, b), Math.max(a, b)];
  return min === max ? [Math.round(min * (1 - margin)), Math.round(max * (1 + margin))] : [Math.round(min), Math.round(max)];
};

const bikeTarget = (s, reference) => {
  const { intensityMode: mode, intensityLow: low, intensityHigh: high } = s;
  const ftp = reference?.ftp;
  if (mode === 'watts' || (mode === 'ftp' && ftp)) {
    const scale = mode === 'ftp' ? ftp / 100 : 1;
    const range = spread(low != null ? low * scale : null, high != null ? high * scale : null, 0.05);
    return range ? { targetType: 'POWER', targetValueLow: range[0], targetValueHigh: range[1] } : { targetType: 'OPEN' };
  }
  // Sans FTP figée, le pourcentage s'applique à la FTP que l'athlète a renseignée chez Garmin.
  if (mode === 'ftp' || mode === 'hr') {
    const range = spread(low, high, 0.03);
    return range ? { targetType: mode === 'ftp' ? 'POWER' : 'HEART_RATE', targetValueLow: range[0], targetValueHigh: range[1], targetValueType: 'PERCENT' } : { targetType: 'OPEN' };
  }
  return { targetType: 'OPEN' }; // ressenti (RPE) : pas de cible chiffrée
};

const cadenceTarget = (value, primary) => {
  if (primary.targetType === 'OPEN') return {}; // une cible secondaire exige une cible principale
  const match = /^(\d{2,3})(?:-(\d{2,3}))?$/.exec(String(value || '').trim());
  if (!match) return {};
  const low = Number(match[1]);
  const high = match[2] ? Number(match[2]) : low;
  return { secondaryTargetType: 'CADENCE', secondaryTargetValueLow: low === high ? low - 5 : Math.min(low, high), secondaryTargetValueHigh: low === high ? high + 5 : Math.max(low, high) };
};

const bikeNote = (s) => [s.label || s.description, s.label && s.description, s.position === 'danseuse' ? 'En danseuse' : null, s.ramp ? 'Progressif' : null, s.intensityMode === 'rpe' && s.intensityLow ? 'Ressenti ' + [s.intensityLow, s.intensityHigh].filter(Boolean).join('-') + '/10' : null].filter(Boolean).join(' · ');

const bikeSteps = (s, role, repeated, reference) => {
  if (!(s.duration > 0)) return [];
  const target = bikeTarget(s, reference);
  const steps = [baseStep({ intensity: ROLE_INTENSITY[role] || (repeated ? 'INTERVAL' : 'ACTIVE'), description: clip(bikeNote(s), 512) || null, ...timed(s.duration), ...target, ...cadenceTarget(s.cadence, target) })];
  if (s.recoveryMode === 'duration' && s.recoverySeconds > 0) {
    const recovery = s.recoveryIntensity ? bikeTarget({ intensityMode: 'ftp', intensityLow: s.recoveryIntensity, intensityHigh: s.recoveryIntensity }, reference) : { targetType: 'OPEN' };
    steps.push(baseStep({ intensity: 'RECOVERY', description: clip(s.recoveryDescription, 512) || null, ...timed(s.recoverySeconds), ...recovery }));
  }
  return steps;
};

// ──────────────── Natation ────────────────

/** Allure visée, en cible secondaire (Garmin n'a pas de cible principale en natation). */
const swimTarget = (s, reference) => {
  const { intensityMode: mode, intensityLow: low, intensityHigh: high } = s;
  let seconds = [];
  if (mode === 'pace') seconds = [low, high].filter((v) => v > 0);
  // 100 % = l'allure seuil ; 95 % de la vitesse = une allure plus lente.
  else if (mode === 'css' && reference?.css) seconds = [low, high].filter((v) => v > 0).map((percent) => (reference.css * 100) / percent);
  if (!seconds.length) return {};
  const speeds = seconds.map((value) => round(100 / value)).sort((a, b) => a - b);
  return { secondaryTargetType: 'PACE_ZONE', secondaryTargetValueLow: speeds[0], secondaryTargetValueHigh: speeds[speeds.length - 1] };
};

const swimNote = (s) => {
  const extras = (s.equipment || []).filter((item) => item !== (EQUIPMENT.find(([key]) => (s.equipment || []).includes(key)) || [])[0]).map((item) => EQUIPMENT_LABELS[item]);
  return [s.label || STROKE_LABELS[s.stroke], s.description, extras.length ? 'Avec ' + extras.join(', ') : null, s.intensityMode === 'rpe' && s.intensityLow ? 'Ressenti ' + [s.intensityLow, s.intensityHigh].filter(Boolean).join('-') + '/10' : null].filter(Boolean).join(' · ');
};

const swimSteps = (s, role, repeated, reference) => {
  if (!(s.distance > 0)) return [];
  const equipment = EQUIPMENT.find(([key]) => (s.equipment || []).includes(key));
  const steps = [
    baseStep({
      intensity: ROLE_INTENSITY[role] || (repeated ? 'INTERVAL' : 'ACTIVE'),
      description: clip(swimNote(s), 512) || null,
      ...measured(s.distance),
      targetType: null,
      strokeType: STROKES[s.stroke] || null,
      drillType: DRILLS[s.stroke] || null,
      equipmentType: equipment ? equipment[1] : null,
      ...swimTarget(s, reference)
    })
  ];
  // Repos au mur, ou départ fixe (« toutes les 1'45 »).
  if (s.recoverySeconds > 0 && (s.recoveryMode === 'rest' || s.recoveryMode === 'sendoff')) {
    steps.push(baseStep({ intensity: 'REST', description: clip(s.recoveryDescription, 512) || null, durationType: s.recoveryMode === 'rest' ? 'FIXED_REST' : 'FIXED_REPETITION', durationValue: Math.round(s.recoverySeconds), targetType: null }));
  }
  return steps;
};

// ──────────────── Assemblage ────────────────

/** Met les blocs bout à bout ; un bloc répété devient un groupe Garmin. */
const assemble = (blocks, stepsOf) =>
  [...blocks]
    .sort((a, b) => (a.order || 0) - (b.order || 0))
    .flatMap((block) => {
      const role = block.role || 'main';
      const reps = Math.max(1, block.repetitions || 1);
      const inner = block.children?.length
        ? block.children.flatMap((child) => Array.from({ length: Math.max(1, child.repetitions || 1) }, () => stepsOf(child, role, reps > 1 || (child.repetitions || 1) > 1)).flat())
        : stepsOf(block, role, reps > 1);
      if (!inner.length) return [];
      return reps > 1 ? [repeat(reps, inner)] : inner;
    });

/** Numérote les étapes dans l'ordre de lecture, groupes compris, et les compte. */
const number = (steps) => {
  let order = 0;
  const visit = (list) =>
    list.forEach((item) => {
      order += 1;
      item.stepOrder = order;
      if (item.steps) visit(item.steps);
    });
  visit(steps);
  return order;
};

/** Les trois temps d'une séance décrite en texte libre (échauffement, corps, retour au calme). */
const textSections = (planned) =>
  [
    ['WARMUP', 'Échauffement', planned.warmup],
    ['ACTIVE', 'Corps de séance', planned.mainWorkout],
    ['COOLDOWN', 'Retour au calme', planned.cooldown]
  ].filter(([, , text]) => String(text || '').trim());

/**
 * Séance sans blocs chiffrés. Si le coach l'a décrite en texte, chaque temps devient une
 * étape que l'athlète fait défiler au bouton « tour », avec sa consigne à l'écran.
 * Sinon : une seule étape, à la distance ou à la durée prévue.
 */
const fallbackSteps = (planned, activityType) => {
  const sections = textSections(planned);
  if (sections.length > 1 || (sections.length === 1 && !(planned.targetDistance > 0) && !(planned.targetDuration > 0))) {
    return sections.map(([intensity, , text]) => baseStep({ intensity, description: clip(text, 512), targetType: activityType === 'swim' ? null : 'OPEN' }));
  }
  const note = sections.length ? { description: clip(sections[0][2], 512) } : {};
  return singleStep(planned, activityType).map((step) => ({ ...step, ...note }));
};

const singleStep = (planned, activityType) => {
  const minutes = planned.targetDuration || planned.strengthPlan?.estimatedDuration || 0;
  if (activityType === 'running') {
    const size = planned.targetDistance > 0 ? measured(planned.targetDistance * 1000) : minutes > 0 ? timed(minutes * 60) : {};
    return [baseStep({ ...size, ...paceTarget(planned.targetPace) })];
  }
  if (activityType === 'swim') {
    const size = planned.targetDistance > 0 ? measured(planned.targetDistance * 1000) : {};
    return [baseStep({ ...size, targetType: null })];
  }
  if (activityType === 'bike') {
    const size = minutes > 0 ? timed(minutes * 60) : planned.targetDistance > 0 ? measured(planned.targetDistance * 1000) : {};
    return [baseStep(size)];
  }
  return [baseStep({})]; // renforcement : une étape libre, les exercices sont dans la description
};

const exerciseLabel = (item) => {
  const name = item?.exercise?.name || item?.name;
  if (!name) return null;
  const volume = [item.targetSets, item.targetReps].filter(Boolean).join('×');
  return [name, volume, item.targetWeight ? item.targetWeight + ' kg' : null].filter(Boolean).join(' ');
};

/** Renforcement : la liste des exercices tient lieu de déroulé (noms disponibles si la séance est « peuplée »). */
const strengthLines = (plan) => {
  if (!plan) return [];
  const lines = (plan.exercises || []).map(exerciseLabel).filter(Boolean).map((line) => '• ' + line);
  if (plan.circuit?.exercises?.length) lines.push((plan.circuit.name || 'Circuit') + ' ×' + (plan.circuit.rounds || 1), ...plan.circuit.exercises.map(exerciseLabel).filter(Boolean).map((line) => '• ' + line));
  if (plan.superset?.pairs?.length) lines.push((plan.superset.name || 'Super-set') + ' ×' + (plan.superset.sets || 1), ...plan.superset.pairs.map((pair) => [exerciseLabel(pair.a), exerciseLabel(pair.b)].filter(Boolean).join(' + ')).filter(Boolean).map((line) => '• ' + line));
  return lines;
};

/** La séance Garmin d'une séance planifiée. */
function toWorkout(planned) {
  const activityType = SPORTS[planned.activityType] ? planned.activityType : 'running';
  const sport = SPORTS[activityType];

  let steps = [];
  if (activityType === 'running' && planned.runBlocks?.length) steps = assemble(planned.runBlocks, runSteps);
  else if (activityType === 'bike' && planned.sportBlocks?.length) steps = assemble(planned.sportBlocks, (s, role, repeated) => bikeSteps(s, role, repeated, planned.reference));
  else if (activityType === 'swim' && planned.sportBlocks?.length) steps = assemble(planned.sportBlocks, (s, role, repeated) => swimSteps(s, role, repeated, planned.reference));
  // Séance vide, ou trop longue pour une montre : on retombe sur une étape unique.
  if (!steps.length || number(steps) > MAX_STEPS) steps = fallbackSteps(planned, activityType);
  number(steps);

  const pool = activityType === 'swim' ? { poolLength: planned.pool === '25' ? 25 : planned.pool === '50' ? 50 : null, poolLengthUnit: 'METER' } : { poolLength: null, poolLengthUnit: null };
  // La description s'affiche dans Garmin Connect quand l'athlète ouvre la séance.
  const description = clip(
    [planned.description, ...textSections(planned).map(([, label, text]) => label + ' : ' + String(text).trim()), ...(activityType === 'strength' ? strengthLines(planned.strengthPlan) : [])].filter(Boolean).join('\n'),
    1024
  );

  return {
    workoutName: clip(planned.title || DEFAULT_NAMES[activityType], 80),
    description: description || null,
    sport,
    ...pool,
    workoutProvider: PROVIDER,
    workoutSourceId: PROVIDER,
    isSessionTransitionEnabled: false,
    segments: [{ segmentOrder: 1, sport, ...pool, steps }]
  };
}

/** Empreinte d'une séance : une séance inchangée n'est pas renvoyée. */
const hashWorkout = (workout) => crypto.createHash('sha1').update(FORMAT_VERSION + ':' + JSON.stringify(workout)).digest('hex');

module.exports = { toWorkout, hashWorkout, dayOf };

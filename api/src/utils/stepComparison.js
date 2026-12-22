// ============================================================================
// Prévu / réalisé, étape par étape.
//
// Les blocs réalisés (runBlocks) ne gardent que la répétition moyenne d'une
// série : « 8 × 400 m à 3:47 ». Pour dire à l'athlète laquelle des huit il a
// ratée, il faut revenir aux tours de la montre et les poser un à un sur les
// étapes prévues. C'est ce que fait ce fichier, avec la même lecture des tours
// que la reconstruction des blocs (stravaReconstruct.js).
//
// Rien n'est stocké : la liste se recalcule à la lecture d'une sortie.
// ============================================================================

const { mergeMicroLaps, mergeConsecutive, classifyLaps, reconstructBlocksFromLaps } = require('./stravaReconstruct');

const isGroup = (block) => Array.isArray(block.children) && block.children.length > 0;

/** "m:ss" → secondes par km. */
function paceToSeconds(pace) {
  const match = /^(\d+):(\d{1,2})$/.exec(String(pace || '').trim());
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

/** "1min30", "45s", "2min", "1'30" → secondes. */
function recoverySeconds(text) {
  if (!text) return null;
  const clean = String(text).toLowerCase().replace(/\s+/g, '');
  const match = /^(?:(\d+)(?:min|m|'|′))?(?:(\d+)(?:s|"|″)?)?$/.exec(clean);
  if (!match || (!match[1] && !match[2])) return null;
  const seconds = Number(match[1] || 0) * 60 + Number(match[2] || 0);
  return seconds > 0 ? seconds : null;
}

const timeOf = (lap) => lap.moving_time || lap.elapsed_time || 0;

/** Ce qui a été couru sur un ou plusieurs tours. */
function doneOf(laps) {
  const distance = laps.reduce((sum, lap) => sum + (lap.distance || 0), 0);
  const seconds = laps.reduce((sum, lap) => sum + timeOf(lap), 0);
  if (!(seconds > 0)) return null;
  const withHr = laps.filter((lap) => lap.average_heartrate > 0 && timeOf(lap) > 0);
  const hrTime = withHr.reduce((sum, lap) => sum + timeOf(lap), 0);
  return {
    distance: Math.round(distance),
    seconds: Math.round(seconds),
    paceSec: distance > 0 ? Math.round(seconds / (distance / 1000)) : null,
    heartRate: hrTime > 0 ? Math.round(withHr.reduce((sum, lap) => sum + lap.average_heartrate * timeOf(lap), 0) / hrTime) : null
  };
}

/** Ce que le coach avait demandé pour une étape. */
function plannedOf(step) {
  const byTime = step.mode === 'duration';
  return {
    distance: !byTime && step.distance ? Math.round(step.distance * 1000) : null,
    seconds: byTime && step.duration ? Math.round(step.duration * 60) : null,
    secondsMax: byTime && step.durationMax ? Math.round(step.durationMax * 60) : null,
    paceSec: paceToSeconds(step.pace)
  };
}

function plannedRecoveryOf(step) {
  return {
    distance: step.recoveryMode === 'distance' && step.recoveryDistance ? Math.round(step.recoveryDistance * 1000) : null,
    seconds: step.recoveryMode === 'duration' ? recoverySeconds(step.recoveryDuration) : null,
    secondsMax: null,
    paceSec: paceToSeconds(step.recoveryPace)
  };
}

/**
 * Pose les tours sur les étapes prévues.
 * @param {Array} rawLaps tours au format Strava (distance, moving_time, average_speed, average_heartrate)
 * @param {Array} plannedBlocks blocs prévus (plannedSnapshot.runBlocks)
 * @returns {Array} une entrée par étape, dans l'ordre de la séance :
 *   { kind: 'warmup' | 'effort' | 'recovery' | 'cooldown', rep, of, planned, done }
 *   rep / of numérotent les efforts de la séance (1 sur 8). done vaut null
 *   quand l'étape prévue n'a pas été courue.
 */
function compareSteps(rawLaps, plannedBlocks) {
  if (!Array.isArray(rawLaps) || !rawLaps.length || !Array.isArray(plannedBlocks) || !plannedBlocks.length) return [];

  const cleaned = mergeMicroLaps(rawLaps);
  const { laps, isEffort } = mergeConsecutive(cleaned, classifyLaps(cleaned).isEffort);
  const ordered = [...plannedBlocks].sort((a, b) => (a.order || 0) - (b.order || 0));

  // Footing sans fractionné : toute la sortie répond à l'unique étape prévue.
  if (!isEffort.some(Boolean)) {
    const main = ordered.filter((block) => block.role === 'main');
    if (ordered.length !== 1 || main.length !== 1 || isGroup(main[0]) || (main[0].repetitions || 1) > 1) return [];
    return [{ kind: 'effort', rep: 1, of: 1, planned: plannedOf(main[0]), done: doneOf(laps) }];
  }

  const count = laps.length;
  let cursor = 0;
  const takeEasyRun = () => {
    const start = cursor;
    while (cursor < count && !isEffort[cursor]) cursor++;
    return laps.slice(start, cursor);
  };
  const takeEffort = () => {
    while (cursor < count && !isEffort[cursor]) cursor++;
    return cursor < count ? laps[cursor++] : null;
  };
  const effortAhead = (from) => {
    for (let i = from; i < count; i++) if (isEffort[i]) return true;
    return false;
  };
  const takeRecovery = () => (cursor < count && !isEffort[cursor] && effortAhead(cursor + 1) ? laps[cursor++] : null);

  const steps = [];
  const pushEffort = (planStep, last) => {
    const lap = takeEffort();
    steps.push({ kind: 'effort', planned: plannedOf(planStep), done: lap ? doneOf([lap]) : null });
    if (!planStep.recoveryMode || (last && planStep.skipLastRecovery)) return;
    const recovery = lap ? takeRecovery() : null;
    // Après le dernier effort de la séance, le tour facile est le retour au calme :
    // pas de récupération à afficher s'il n'y en a pas eu.
    if (recovery) steps.push({ kind: 'recovery', planned: plannedRecoveryOf(planStep), done: doneOf([recovery]) });
  };

  for (const block of ordered) {
    if (block.role === 'warmup' || block.role === 'cooldown') {
      const easy = takeEasyRun();
      steps.push({ kind: block.role, planned: plannedOf(block), done: easy.length ? doneOf(easy) : null });
    } else if (isGroup(block)) {
      const rounds = Math.max(1, block.repetitions || 1);
      for (let round = 0; round < rounds; round++) {
        block.children.forEach((child, index) => {
          const times = Math.max(1, child.repetitions || 1);
          for (let t = 0; t < times; t++) {
            pushEffort(child, round === rounds - 1 && index === block.children.length - 1 && t === times - 1);
          }
        });
      }
    } else {
      const times = Math.max(1, block.repetitions || 1);
      for (let t = 0; t < times; t++) pushEffort(block, t === times - 1);
    }
  }

  const efforts = steps.filter((step) => step.kind === 'effort');
  efforts.forEach((step, index) => {
    step.rep = index + 1;
    step.of = efforts.length;
  });

  // Aucun tour posé sur une étape : la montre n'a pas découpé la séance, rien à comparer.
  return steps.some((step) => step.done) ? steps : [];
}

const plain = (value) => (value && typeof value.toObject === 'function' ? value.toObject() : value);

const hasSnapshot = (run) => {
  const snapshot = run.plannedSnapshot;
  return Boolean(snapshot && (snapshot.sessionType || snapshot.title || snapshot.runBlocks?.length));
};

/** Les tours d'une sortie ; sans tours, la sortie entière compte pour un seul. */
function lapsOf(run) {
  const stored = run.stravaData?.laps || [];
  if (stored.length) {
    return stored.map((lap) => ({
      distance: lap.distance,
      moving_time: lap.movingTime,
      elapsed_time: lap.elapsedTime,
      average_speed: lap.averageSpeed,
      average_heartrate: lap.averageHeartrate
    }));
  }
  const distance = (run.distance || 0) * 1000;
  const seconds = (run.duration || 0) * 60;
  if (!(distance > 0) || !(seconds > 0)) return [];
  return [{ distance, moving_time: seconds, elapsed_time: seconds, average_speed: distance / seconds, average_heartrate: run.averageHeartRate || null }];
}

/** La comparaison d'une séance : une sortie, ou plusieurs sorties enchaînées lues bout à bout. */
function stepComparisonOf(run, parts = [run]) {
  const planned = run.plannedSnapshot?.runBlocks;
  if (!planned?.length) return [];
  // Une sortie seule sans tours n'a rien à comparer étape par étape.
  if (parts.length === 1 && !run.stravaData?.laps?.length) return [];
  const laps = parts.flatMap(lapsOf);
  if (!laps.length) return [];
  try {
    return compareSteps(laps, planned.map(plain));
  } catch (error) {
    console.error('Comparaison prévu / réalisé impossible :', error.message);
    return [];
  }
}

// ── Séance courue en plusieurs sorties ──
// Certains athlètes arrêtent la montre entre l'échauffement, le corps de séance et
// le retour au calme : trois sorties pour une seule séance prévue. Lue seule, la
// sortie rattachée au plan n'a ni échauffement ni retour au calme, et la distance
// comme la durée sont loin du prévu. On relit donc ensemble les sorties qui
// s'enchaînent.

/** Pause tolérée entre deux sorties d'une même séance. */
const MAX_PAUSE_SEC = 45 * 60;
const SEARCH_WINDOW_MS = 8 * 3600 * 1000;

const startOf = (run) => new Date(run.date).getTime() / 1000;
const lengthOf = (run) => Math.max(run.stravaData?.elapsedTime || 0, run.stravaData?.movingTime || 0, (run.duration || 0) * 60);
const paceOf = (run) => (run.distance > 0 && run.duration > 0 ? (run.duration * 60) / run.distance : Infinity);

/**
 * Parmi les sorties du jour, celles qui forment une séance avec `run`.
 * @param {object} run la sortie ouverte
 * @param {Array} others les autres sorties de l'athlète autour de cette heure
 * @returns {{ parts: Array, anchor: object } | null} les sorties dans l'ordre, et celle qui porte la séance prévue
 */
function groupSession(run, others) {
  const sorted = [run, ...others].sort((a, b) => startOf(a) - startOf(b));
  const follows = (before, after) => {
    const pause = startOf(after) - (startOf(before) + lengthOf(before));
    // Deux sorties qui se chevauchent sont deux enregistrements, pas deux morceaux.
    return pause >= -60 && pause <= MAX_PAUSE_SEC;
  };

  let first = sorted.indexOf(run);
  let last = first;
  // Une autre sortie déjà rattachée à sa propre séance ferme la chaîne.
  const free = (candidate) => !(hasSnapshot(candidate) && hasSnapshot(run)) ;
  while (first > 0 && follows(sorted[first - 1], sorted[first]) && free(sorted[first - 1])) first--;
  while (last < sorted.length - 1 && follows(sorted[last], sorted[last + 1]) && free(sorted[last + 1])) last++;

  const parts = sorted.slice(first, last + 1);
  if (parts.length < 2) return null;
  const anchors = parts.filter(hasSnapshot);
  if (anchors.length !== 1) return null;
  return { parts, anchor: anchors[0] };
}

/** Rôle de chaque sortie quand la séance prévoit un échauffement ou un retour au calme. */
function rolesOf(parts, anchor) {
  const planned = anchor.plannedSnapshot?.runBlocks || [];
  if (!planned.some((block) => block.role === 'warmup' || block.role === 'cooldown')) return parts.map(() => null);
  // Le corps de séance est la sortie la plus rapide ; ce qui la précède l'échauffe.
  const main = parts.reduce((best, part, index) => (paceOf(part) < paceOf(parts[best]) ? index : best), 0);
  return parts.map((_, index) => (index < main ? 'warmup' : index > main ? 'cooldown' : 'main'));
}

/**
 * La sortie telle qu'elle part vers les écrans : sa comparaison étape par étape et,
 * quand la séance a été courue en plusieurs fois, les sorties qui la composent.
 */
async function withStepComparison(run) {
  const json = typeof run.toJSON === 'function' ? run.toJSON() : { ...run };
  let group = null;
  try {
    const Run = require('../models/run.model');
    const at = new Date(run.date).getTime();
    const others = await Run.find({ user: run.user, _id: { $ne: run._id }, date: { $gte: new Date(at - SEARCH_WINDOW_MS), $lte: new Date(at + SEARCH_WINDOW_MS) } })
      .select('date distance duration averagePace averageHeartRate plannedSnapshot stravaData.laps stravaData.elapsedTime stravaData.movingTime')
      .lean();
    group = others.length ? groupSession(run, others) : null;
  } catch (error) {
    console.error('Séance en plusieurs sorties, lecture impossible :', error.message);
  }

  if (!group) {
    json.stepComparison = stepComparisonOf(run);
    return json;
  }

  const { parts, anchor } = group;
  const isAnchor = String(anchor._id) === String(run._id);
  const roles = rolesOf(parts, anchor);
  json.stepComparison = isAnchor ? stepComparisonOf(run, parts) : [];
  // Le déroulé reconstruit sur la seule sortie rattachée prend le premier effort pour
  // un échauffement : tant que personne ne l'a corrigé à la main, on le relit sur la
  // séance entière.
  if (isAnchor && run.blocksAutoReconstructed) {
    try {
      const blocks = reconstructBlocksFromLaps(parts.flatMap(lapsOf), anchor.plannedSnapshot.runBlocks.map(plain));
      if (blocks.length) json.runBlocks = blocks;
    } catch (error) {
      console.error('Déroulé de la séance entière, reconstruction impossible :', error.message);
    }
  }
  json.sessionParts = parts.map((part, index) => ({
    _id: String(part._id),
    date: part.date,
    distance: part.distance ?? null,
    duration: part.duration ?? null,
    averagePace: part.averagePace ?? null,
    role: roles[index],
    current: String(part._id) === String(run._id),
    planned: String(part._id) === String(anchor._id)
  }));
  return json;
}

module.exports = { compareSteps, stepComparisonOf, withStepComparison, groupSession, rolesOf };

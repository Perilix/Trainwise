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

const { mergeMicroLaps, mergeConsecutive, classifyLaps } = require('./stravaReconstruct');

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

/** La comparaison d'une sortie enregistrée (document Run). */
function stepComparisonOf(run) {
  const planned = run.plannedSnapshot?.runBlocks;
  const stored = run.stravaData?.laps;
  if (!planned?.length || !stored?.length) return [];
  const laps = stored.map((lap) => ({
    distance: lap.distance,
    moving_time: lap.movingTime,
    elapsed_time: lap.elapsedTime,
    average_speed: lap.averageSpeed,
    average_heartrate: lap.averageHeartrate
  }));
  const blocks = planned.map((block) => (typeof block.toObject === 'function' ? block.toObject() : block));
  try {
    return compareSteps(laps, blocks);
  } catch (error) {
    console.error('Comparaison prévu / réalisé impossible :', error.message);
    return [];
  }
}

/** La sortie telle qu'elle part vers les écrans, avec sa comparaison étape par étape. */
function withStepComparison(run) {
  const json = typeof run.toJSON === 'function' ? run.toJSON() : { ...run };
  json.stepComparison = stepComparisonOf(run);
  return json;
}

module.exports = { compareSteps, stepComparisonOf, withStepComparison };

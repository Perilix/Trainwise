// Traduit une séance planifiée Trainwise en événement Intervals.icu.
//
// Intervals.icu décrit une séance en texte : une ligne « - » par étape, « 10x » sur la
// ligne qui précède un groupe répété, « Warmup » / « Cooldown » en titres de section.
// Pièges de leur syntaxe : « m » veut dire minutes (les mètres s'écrivent « mtr »), et
// tout texte placé avant la durée d'une étape devient son intitulé.
// Doc : https://forum.intervals.icu/t/workout-builder/1163

const crypto = require('crypto');

// À incrémenter quand le format produit change : toutes les séances déjà envoyées
// sont alors renvoyées à la synchronisation suivante.
const FORMAT_VERSION = 1;

const EVENT_TYPES = { running: 'Run', bike: 'Ride', swim: 'Swim', strength: 'WeightTraining' };

const SECTION_TITLES = { warmup: 'Warmup', cooldown: 'Cooldown' };

/** « 90 » → « 1m30 », « 45 » → « 45s », « 3600 » → « 1h ». */
const formatDuration = (totalSeconds) => {
  const seconds = Math.round(totalSeconds);
  if (!(seconds > 0)) return null;
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h) return `${h}h${m ? `${m}m` : ''}${s ? `${s}s` : ''}`;
  if (m) return s ? `${m}m${s}` : `${m}m`;
  return `${s}s`;
};

/** Distance en kilomètres : « 0.4km », « 10km ». */
const formatKm = (km) => {
  if (!(km > 0)) return null;
  return `${Math.round(km * 1000) / 1000}km`;
};

/** Distance en mètres (natation) : « 400mtr ». */
const formatMeters = (meters) => (meters > 0 ? `${Math.round(meters)}mtr` : null);

/** Allure « 4:05 » valide, sinon null. */
const cleanPace = (pace) => {
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(pace || '').trim());
  return match ? `${Number(match[1])}:${match[2]}` : null;
};

/** Secondes par 100 m → « 1:45 ». */
const secondsToPace = (seconds) => {
  const total = Math.round(seconds);
  if (!(total > 0)) return null;
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
};

/**
 * Récupération saisie en texte libre par le coach (« 1min30 », « 45s », « 2' », « 1'30 »,
 * « 90 ») → secondes. Un nombre seul est lu en secondes au-delà de 10, en minutes sinon.
 */
const parseRecoverySeconds = (text) => {
  const raw = String(text || '').trim().toLowerCase().replace(/,/g, '.');
  if (!raw) return null;
  const clock = /^(\d+)\s*(?:min|mn|m|'|:)\s*(\d{1,2})?\s*(?:s|sec|''|")?$/.exec(raw);
  if (clock) return Number(clock[1]) * 60 + Number(clock[2] || 0);
  const seconds = /^(\d+)\s*(?:s|sec|secondes?|''|")$/.exec(raw);
  if (seconds) return Number(seconds[1]);
  const bare = /^(\d+(?:\.\d+)?)$/.exec(raw);
  if (bare) return Number(bare[1]) > 10 ? Math.round(Number(bare[1])) : Math.round(Number(bare[1]) * 60);
  return null;
};

/**
 * Intitulé d'étape : placé avant la durée, il ne doit contenir ni chiffre ni signe
 * qu'Intervals lirait comme une durée, une cible ou une répétition.
 */
const safeLabel = (text) => {
  const label = String(text || '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/[0-9%@:/\-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return label.length > 40 ? `${label.slice(0, 40).trim()}…` : label;
};

const step = (label, size, target) => `- ${[safeLabel(label), size, target].filter(Boolean).join(' ')}`;

// ──────────────── Course à pied ────────────────

const runSize = (s) => {
  // Fourchette de durée : la montre reçoit le haut, pour ne pas couper l'athlète avant la fin.
  if (s.mode === 'duration' && s.duration) return formatDuration(Math.max(s.duration, s.durationMax || 0) * 60);
  if (s.distance) return formatKm(s.distance);
  if (s.duration) return formatDuration(s.duration * 60);
  return null;
};

const runTarget = (pace) => (cleanPace(pace) ? `${cleanPace(pace)}/km Pace` : null);

/** Les lignes d'une étape de course : l'effort, puis sa récupération (sauf `withRecovery: false`). */
const runStepLines = (s, { withRecovery = true } = {}) => {
  const size = runSize(s);
  if (!size) return [];
  const lines = [step(s.description, size, runTarget(s.pace))];
  if (!withRecovery) return lines;

  let recovery = null;
  if (s.recoveryMode === 'distance' && s.recoveryDistance) recovery = formatKm(s.recoveryDistance);
  else if (s.recoveryMode === 'duration') recovery = formatDuration(parseRecoverySeconds(s.recoveryDuration) || 0);
  if (recovery) lines.push(step('Récup', recovery, runTarget(s.recoveryPace)));

  return lines;
};

const runBlockLines = (block) => {
  const steps = block.children?.length ? block.children : [block];
  const reps = Math.max(1, block.repetitions || 1);
  // Un groupe « Répéter » répète ses enfants ; chaque enfant peut lui-même être répété,
  // mais Intervals n'imbrique pas deux niveaux : on déplie les répétitions des enfants.
  // `last` : dernier passage du bloc, où la récup finale saute si le coach l'a retirée.
  const pass = (last) =>
    block.children?.length
      ? steps.flatMap((child, index) => {
          const times = Math.max(1, child.repetitions || 1);
          const skip = last && index === steps.length - 1 && child.skipLastRecovery;
          return Array.from({ length: times }, (_, time) => runStepLines(child, { withRecovery: !(skip && time === times - 1) })).flat();
        })
      : runStepLines(block, { withRecovery: !(last && block.skipLastRecovery && reps > 1) });
  const inner = pass(false);
  if (!inner.length) return [];
  const lastStep = steps[steps.length - 1];
  const skipLast = Boolean(lastStep?.skipLastRecovery && lastStep?.recoveryMode) && (reps > 1 || block.children?.length);
  if (!skipLast) return reps > 1 ? [`${reps}x`, ...inner] : inner;
  // Sans la dernière récup : les premiers passages restent groupés, le dernier s'écrit à part.
  // La ligne vide referme le groupe « 7x » avant ce dernier passage.
  if (reps === 1) return pass(true);
  return [...(reps > 2 ? [`${reps - 1}x`, ...inner] : inner), '', ...pass(true)];
};

// ──────────────── Vélo et natation ────────────────

const range = (low, high, unit) => {
  if (low == null && high == null) return null;
  const a = Math.round(low ?? high);
  const b = Math.round(high ?? low);
  return a === b ? `${a}${unit}` : `${Math.min(a, b)}-${Math.max(a, b)}${unit}`;
};

const bikeTarget = (s, reference) => {
  const { intensityMode: mode, intensityLow: low, intensityHigh: high } = s;
  if (low == null && high == null) return null;
  if (mode === 'watts') return s.ramp ? `Ramp ${range(low, high, 'w')}` : range(low, high, 'w');
  if (mode === 'hr') return range(low, high, '% HR');
  if (mode === 'ftp') {
    // La FTP figée à l'assignation donne des watts exacts ; sans elle, le pourcentage
    // s'applique à la FTP que l'athlète a renseignée dans Intervals.
    const ftp = reference?.ftp;
    const text = ftp ? range(low != null ? (low * ftp) / 100 : null, high != null ? (high * ftp) / 100 : null, 'w') : range(low, high, '%');
    return s.ramp ? `Ramp ${text}` : text;
  }
  return null; // ressenti (RPE) : pas de cible chiffrée
};

const cadence = (value) => (/^\d{2,3}(-\d{2,3})?$/.test(String(value || '').trim()) ? `${String(value).trim()}rpm` : null);

const bikeStepLines = (s, reference) => {
  const size = formatDuration(s.duration || 0);
  if (!size) return [];
  const lines = [step(s.label || s.description, size, [bikeTarget(s, reference), cadence(s.cadence)].filter(Boolean).join(' ') || null)];
  if (s.recoveryMode === 'duration' && s.recoverySeconds) {
    const ftp = reference?.ftp;
    const target = s.recoveryIntensity ? (ftp ? `${Math.round((s.recoveryIntensity * ftp) / 100)}w` : `${Math.round(s.recoveryIntensity)}%`) : null;
    lines.push(step('Récup', formatDuration(s.recoverySeconds), target));
  }
  return lines;
};

const swimTarget = (s, reference) => {
  const { intensityMode: mode, intensityLow: low, intensityHigh: high } = s;
  if (low == null && high == null) return null;
  if (mode === 'pace') {
    const paces = [low, high].filter((v) => v != null).map(secondsToPace).filter(Boolean);
    // Intervals attend l'allure lente d'abord dans une plage.
    return paces.length ? `${[...new Set(paces)].sort().reverse().join('-')}/100m Pace` : null;
  }
  if (mode === 'css') {
    const css = reference?.css;
    if (!css) return range(low, high, '% Pace');
    // 100 % = l'allure seuil ; 95 % de la vitesse = une allure plus lente.
    const paces = [low, high].filter((v) => v > 0).map((percent) => secondsToPace((css * 100) / percent)).filter(Boolean);
    return paces.length ? `${[...new Set(paces)].sort().reverse().join('-')}/100m Pace` : null;
  }
  return null;
};

const swimStepLines = (s, reference) => {
  const size = formatMeters(s.distance || 0);
  if (!size) return [];
  const lines = [step(s.label || s.description, size, swimTarget(s, reference))];
  // Repos au mur : une étape à part. Un départ fixe n'a pas d'équivalent, il reste dans les consignes.
  if (s.recoveryMode === 'rest' && s.recoverySeconds) lines.push(step('Repos', formatDuration(s.recoverySeconds), null));
  return lines;
};

const sportBlockLines = (block, stepLines) => {
  const reps = Math.max(1, block.repetitions || 1);
  const inner = block.children?.length
    ? block.children.flatMap((child) => Array.from({ length: Math.max(1, child.repetitions || 1) }, () => stepLines(child)).flat())
    : stepLines(block);
  if (!inner.length) return [];
  return reps > 1 ? [`${reps}x`, ...inner] : inner;
};

// ──────────────── Assemblage ────────────────

/**
 * Met les blocs bout à bout, avec le titre de section à l'échauffement et au retour au
 * calme. Une ligne vide sépare chaque bloc : c'est elle qui referme un groupe « 10x ».
 */
const assemble = (blocks, blockLines) => {
  const out = [];
  let section = null;
  [...blocks]
    .sort((a, b) => (a.order || 0) - (b.order || 0))
    .forEach((block) => {
      const lines = blockLines(block);
      if (!lines.length) return;
      const role = block.role || 'main';
      if (out.length) out.push('');
      if (role !== section && SECTION_TITLES[role]) out.push(SECTION_TITLES[role]);
      out.push(...lines);
      section = role;
    });
  return out;
};

/**
 * Consignes libres du coach, placées en tête. Une ligne commençant par « - » serait lue
 * comme une étape, et une ligne finissant par « 3x » comme une répétition.
 */
const notes = (text) =>
  String(text || '')
    .split(/\r?\n/)
    .map((line) => line.trim().replace(/^-+\s*/, '• ').replace(/(\d+)\s*x$/i, '$1 fois'))
    .filter(Boolean);

const fallbackRunLines = (planned) => {
  const size = planned.targetDistance ? formatKm(planned.targetDistance) : formatDuration((planned.targetDuration || 0) * 60);
  return size ? [step('', size, runTarget(planned.targetPace))] : [];
};

const fallbackSimpleLines = (planned) => {
  const size = formatDuration((planned.targetDuration || 0) * 60) || (planned.activityType === 'swim' ? formatMeters((planned.targetDistance || 0) * 1000) : formatKm(planned.targetDistance));
  return size ? [step('', size, null)] : [];
};

const workoutLines = (planned) => {
  switch (planned.activityType || 'running') {
    case 'running':
      return planned.runBlocks?.length ? assemble(planned.runBlocks, runBlockLines) : fallbackRunLines(planned);
    case 'bike':
      return planned.sportBlocks?.length
        ? assemble(planned.sportBlocks, (block) => sportBlockLines(block, (s) => bikeStepLines(s, planned.reference)))
        : fallbackSimpleLines(planned);
    case 'swim':
      return planned.sportBlocks?.length
        ? assemble(planned.sportBlocks, (block) => sportBlockLines(block, (s) => swimStepLines(s, planned.reference)))
        : fallbackSimpleLines(planned);
    default:
      return []; // renforcement : pas d'étapes chiffrées, seulement les consignes
  }
};

const DEFAULT_NAMES = { running: 'Course à pied', bike: 'Vélo', swim: 'Natation', strength: 'Renforcement' };

/** Jour de la séance (les dates planifiées sont posées en UTC, voir planningAutoComplete.dayBounds). */
const dayOf = (date) => new Date(date).toISOString().slice(0, 10);

/**
 * L'événement Intervals.icu d'une séance planifiée. `external_id` est l'identifiant
 * Trainwise : Intervals s'en sert pour mettre à jour au lieu de dupliquer.
 */
function toEvent(planned) {
  const activityType = planned.activityType || 'running';
  const description = [...notes(planned.description), '', ...workoutLines(planned)].join('\n').trim();
  const event = {
    category: 'WORKOUT',
    start_date_local: `${dayOf(planned.date)}T00:00:00`,
    type: EVENT_TYPES[activityType] || 'Run',
    name: planned.title || DEFAULT_NAMES[activityType] || 'Séance',
    description,
    external_id: String(planned._id)
  };
  const minutes = activityType === 'strength' ? planned.strengthPlan?.estimatedDuration || planned.targetDuration : null;
  if (minutes) event.moving_time = Math.round(minutes * 60);
  return event;
}

/** Empreinte d'un événement : une séance inchangée n'est pas renvoyée. */
const hashEvent = (event) => crypto.createHash('sha1').update(`${FORMAT_VERSION}:${JSON.stringify(event)}`).digest('hex');

module.exports = { toEvent, hashEvent, dayOf, parseRecoverySeconds, formatDuration };

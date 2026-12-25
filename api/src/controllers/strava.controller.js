const axios = require('axios');
const jwt = require('jsonwebtoken');
const User = require('../models/user.model');
const Run = require('../models/run.model');
const StrengthSession = require('../models/strengthSession.model');
const OtherActivity = require('../models/otherActivity.model');
const PlannedRun = require('../models/plannedRun.model');
const { createNotification } = require('./notification.controller');
const { findPlannedMatches } = require('../services/planningAutoComplete');
const { athleteHasCoach } = require('../services/coachRelation.service');
const { getUpcomingCompetitionsForContext } = require('../utils/competitions');
const { reconstructBlocksFromLaps } = require('../utils/stravaReconstruct');
const { buildStravaData } = require('../utils/stravaMetrics');
const { notifyRecords } = require('../services/personalRecord.service');

const STRAVA_AUTH_URL = 'https://www.strava.com/oauth/authorize';
const STRAVA_TOKEN_URL = 'https://www.strava.com/oauth/token';
const STRAVA_API_URL = 'https://www.strava.com/api/v3';

// Helper: Analyser une course en arrière-plan
const analyzeRunInBackground = async (run, user) => {
  if (!process.env.N8N_WEBHOOK_URL) return;

  // Athlète coaché : pas d'analyse IA, c'est le coach qui assure le suivi
  if (await athleteHasCoach(user._id)) return;

  try {
    // L'import Strava est automatique (webhook) : l'analyse qui le suit ne consomme pas de TrainCoins
    const freshUser = await User.findById(user._id);
    if (!freshUser) return;

    // Récupérer les 5 dernières courses
    const recentRuns = await Run.find({
      user: user._id,
      _id: { $ne: run._id }
    }).sort({ date: -1 }).limit(5);

    // Stats 2 dernières semaines
    const twoWeeksAgo = new Date();
    twoWeeksAgo.setDate(twoWeeksAgo.getDate() - 14);
    const twoWeeksRuns = await Run.find({
      user: user._id,
      date: { $gte: twoWeeksAgo },
      _id: { $ne: run._id }
    });

    const totalDistance = twoWeeksRuns.reduce((sum, r) => sum + (r.distance || 0), 0);
    const totalDuration = twoWeeksRuns.reduce((sum, r) => sum + (r.duration || 0), 0);
    const upcomingCompetitions = await getUpcomingCompetitionsForContext(user._id);

    const enrichedContext = {
      runId: run._id,
      currentRun: {
        date: run.date,
        distance: run.distance,
        duration: run.duration,
        averagePace: run.averagePace,
        averageHeartRate: run.averageHeartRate,
        maxHeartRate: run.maxHeartRate,
        averageCadence: run.averageCadence,
        elevationGain: run.elevationGain,
        sessionType: run.sessionType,
        feeling: run.feeling ?? null,
        notes: run.notes || null
      },
      runner: {
        name: `${freshUser.firstName} ${freshUser.lastName}`,
        level: freshUser.runningLevel,
        weeklyFrequency: freshUser.weeklyFrequency,
        injuries: freshUser.injuries || null,
        height: freshUser.height || null,
        weight: freshUser.weight || null,
        vma: freshUser.vma || null,
        fcmax: freshUser.fcmax || null
      },
      upcomingCompetitions,
      recentRuns: recentRuns.map(r => ({
        date: r.date,
        distance: r.distance,
        duration: r.duration,
        averagePace: r.averagePace,
        sessionType: r.sessionType
      })),
      twoWeeksStats: {
        totalRuns: twoWeeksRuns.length,
        totalDistance: Math.round(totalDistance * 10) / 10,
        totalDuration: Math.round(totalDuration)
      }
    };

    const response = await axios.post(process.env.N8N_WEBHOOK_URL, enrichedContext);

    if (response.data?.analysis) {
      await Run.findByIdAndUpdate(run._id, {
        analysis: response.data.analysis,
        analyzedAt: new Date()
      });
    }
  } catch (e) {
    console.error(`Background analysis failed for run ${run._id}:`, e.message);
  }
};

// Helper: Convertir secondes en minutes
const secondsToMinutes = (seconds) => Math.round(seconds / 60 * 10) / 10;

// Helper: Convertir m/s en pace (min/km)
const speedToPace = (metersPerSecond) => {
  if (!metersPerSecond || metersPerSecond === 0) return null;
  const paceSeconds = 1000 / metersPerSecond;
  const minutes = Math.floor(paceSeconds / 60);
  const seconds = Math.round(paceSeconds % 60);
  return `${minutes}:${seconds.toString().padStart(2, '0')}`;
};

// Helper: Récupérer le type d'activité (sport_type en priorité, type en fallback)
const getActivityType = (activity) => activity.sport_type || activity.type || '';

// Helper: Mapper le type Strava vers nos types de session (course)
const mapStravaType = (stravaType) => {
  const typeMap = {
    'Run': 'endurance',
    'TrailRun': 'trail',
    'VirtualRun': 'endurance'
  };
  return typeMap[stravaType] || 'endurance';
};

// Types Strava considérés comme de la course à pied
const STRAVA_RUN_TYPES = ['Run', 'TrailRun', 'VirtualRun'];

// Types Strava considérés comme de la muscu / strength
const STRAVA_STRENGTH_TYPES = ['WeightTraining', 'Crossfit', 'Workout', 'Yoga', 'Pilates', 'Elliptical', 'StairStepper', 'Rowing', 'HighIntensityIntervalTraining', 'Hiit'];

// Tous les autres sports (vélo, natation, ski…) : simple miroir dans le planning
const isOtherSportType = (type) => Boolean(type) && !STRAVA_RUN_TYPES.includes(type) && !STRAVA_STRENGTH_TYPES.includes(type);

// Parmi les autres sports, ceux qu'un coach peut programmer : sport_type Strava → activityType.
const STRAVA_BIKE_TYPES = ['Ride', 'VirtualRide', 'MountainBikeRide', 'GravelRide', 'EBikeRide', 'EMountainBikeRide', 'Velomobile', 'Handcycle'];
const plannableSport = (type) => {
  if (STRAVA_BIKE_TYPES.includes(type)) return 'bike';
  if (type === 'Swim') return 'swim';
  return null;
};

// Helper: Mapper le type Strava vers nos types de séance muscu
const mapStravaStrengthType = (stravaType) => {
  const typeMap = {
    'WeightTraining': 'full_body',
    'Crossfit': 'hiit',
    'Workout': 'full_body',
    'Yoga': 'other',
    'Pilates': 'core',
    'Elliptical': 'other',
    'StairStepper': 'legs',
    'Rowing': 'full_body',
    'HighIntensityIntervalTraining': 'hiit',
    'Hiit': 'hiit'
  };
  return typeMap[stravaType] || 'other';
};

// Helper: Rafraîchir le token si expiré
const refreshTokenIfNeeded = async (user) => {
  const now = Math.floor(Date.now() / 1000);

  if (user.strava.expiresAt && user.strava.expiresAt > now + 300) {
    // Token valide pour au moins 5 minutes
    return user.strava.accessToken;
  }

  // Rafraîchir le token
  const response = await axios.post(STRAVA_TOKEN_URL, {
    client_id: process.env.STRAVA_CLIENT_ID,
    client_secret: process.env.STRAVA_CLIENT_SECRET,
    grant_type: 'refresh_token',
    refresh_token: user.strava.refreshToken
  });

  // Mettre à jour les tokens
  await User.findByIdAndUpdate(user._id, {
    'strava.accessToken': response.data.access_token,
    'strava.refreshToken': response.data.refresh_token,
    'strava.expiresAt': response.data.expires_at
  });

  return response.data.access_token;
};

// ── Écriture de la séance programmée dans la description de l'activité Strava ──
// Nécessite le scope `activity:write` : les utilisateurs connectés AVANT l'ajout
// de ce scope devront reconnecter leur Strava (sinon le PUT renvoie 401 → ignoré).

// Ligne promo ajoutée en pied de description (sert aussi de marqueur d'idempotence).
// Reste sobre : Strava interdit le contenu promotionnel intrusif dans son API Agreement.
const TRAINWISE_URL = 'https://www.trainwise-app.com';
const TRAINWISE_CTA = `Planifié avec Trainwise 🏃 ${TRAINWISE_URL}`;

const SESSION_TYPE_LABELS = {
  endurance: 'Endurance',
  fractionne: 'Fractionné',
  tempo: 'Tempo',
  recuperation: 'Récupération',
  sortie_longue: 'Sortie longue',
  cotes: 'Côtes',
  fartlek: 'Fartlek'
};

// Formate une distance en km → "400 m" (< 1 km) ou "6 km".
const formatDist = (km) => {
  if (km == null) return '';
  return km < 1 ? `${Math.round(km * 1000)} m` : `${km} km`;
};

// Formate une étape (bloc simple) : "8 × 400 m @ 4:10/km (récup 200 m)".
const formatStepInline = (s) => {
  if (!s) return '';
  const reps = s.repetitions > 1 ? `${s.repetitions} × ` : '';
  let core = '';
  if (s.mode === 'duration' && s.duration) core = s.durationMax > s.duration ? `${s.duration}–${s.durationMax} min` : `${s.duration} min`;
  else if (s.distance) core = formatDist(s.distance);
  else if (s.duration) core = `${s.duration} min`;
  const pace = s.pace ? ` @ ${s.pace}/km` : '';
  let rec = '';
  if (s.recoveryMode === 'distance' && s.recoveryDistance) rec = ` (récup ${formatDist(s.recoveryDistance)})`;
  else if (s.recoveryMode === 'duration' && s.recoveryDuration) rec = ` (récup ${s.recoveryDuration})`;
  return `${reps}${core}${pace}${rec}`.trim();
};

// Formate un bloc : groupe « Répéter » (children) → "3 × (400 m + 200 m)", sinon étape simple.
const formatBlock = (block) => {
  if (block?.children && block.children.length) {
    const inner = block.children.map(formatStepInline).filter(Boolean).join(' + ');
    const reps = block.repetitions > 1 ? `${block.repetitions} × ` : '';
    return inner ? `${reps}(${inner})` : '';
  }
  return formatStepInline(block);
};

/** Ce que le coach demandait sur un exercice : « 4 × 10 · 60 kg ». */
const formatExerciseTarget = (item) => {
  const parts = [];
  if (item.targetSets) parts.push(`${item.targetSets} séries`);
  // « 8 » devient « 8 reps », mais « 45 s » reste « 45 s ».
  if (item.targetReps) parts.push(/^[\d\s-]+$/.test(String(item.targetReps)) ? `${item.targetReps} reps` : String(item.targetReps));
  if (item.targetWeight) parts.push(`${item.targetWeight} kg`);
  return parts.join(' · ');
};

/** Le nom d'un exercice, qu'il soit peuplé ou réduit à son identifiant. */
const exerciseName = (item) => {
  const ref = item?.exercise;
  if (!ref) return null;
  return typeof ref === 'object' && ref.name ? ref.name : 'Exercice';
};

/** Les lignes d'un plan de renforcement : exercices, circuit et super-sets. */
const formatStrengthPlan = (plan) => {
  if (!plan) return [];
  const lines = [];

  const describe = (item) => {
    const name = exerciseName(item);
    if (!name) return null;
    const target = formatExerciseTarget(item);
    return target ? `${name} — ${target}` : name;
  };

  (plan.exercises || []).map(describe).filter(Boolean).forEach((line) => lines.push(`• ${line}`));

  const circuit = (plan.circuit?.exercises || []).map(describe).filter(Boolean);
  if (circuit.length) {
    lines.push(`• ${plan.circuit?.name || 'Circuit'} — ${plan.circuit?.rounds || 3} tours :`);
    circuit.forEach((line) => lines.push(`   – ${line}`));
  }

  const pairs = plan.superset?.pairs || [];
  if (pairs.length) {
    lines.push(`• ${plan.superset?.name || 'Super-set'} — ${plan.superset?.sets || 4} séries :`);
    pairs.forEach((pair) => {
      [pair.a, pair.b].map(describe).filter(Boolean).forEach((line) => lines.push(`   – ${line}`));
    });
  }

  return lines;
};

// Construit le texte à écrire dans la description Strava à partir d'une séance planifiée.
const buildPlannedStravaDescription = (planned) => {
  if (!planned) return null;
  const lines = [];
  const label = SESSION_TYPE_LABELS[planned.sessionType] || 'Séance';
  const strength = planned.activityType === 'strength';
  lines.push(`${strength ? '🏋️' : '🏃'} Séance Trainwise — ${planned.title || label}`);

  if (strength) {
    const plan = formatStrengthPlan(planned.strengthPlan);
    if (plan.length) { lines.push(''); lines.push(plan.join('\n')); }
    if (planned.description) { lines.push(''); lines.push(planned.description); }
  } else if (planned.runBlocks && planned.runBlocks.length) {
    const struct = planned.runBlocks
      .map((b) => formatBlock(b))
      .filter(Boolean)
      .map((l) => `• ${l}`)
      .join('\n');
    if (struct) { lines.push(''); lines.push(struct); }
  } else {
    const seg = [];
    if (planned.warmup) seg.push(`• Échauffement : ${planned.warmup}`);
    if (planned.mainWorkout) seg.push(`• Séance : ${planned.mainWorkout}`);
    if (planned.cooldown) seg.push(`• Retour au calme : ${planned.cooldown}`);
    if (seg.length) { lines.push(''); lines.push(seg.join('\n')); }
  }

  // Sans déroulé détaillé, les objectifs valent mieux qu'un titre seul : une
  // description réduite à son en-tête et à son lien n'apprend rien.
  if (lines.length === 1) {
    const targets = [
      planned.targetDistance ? `${planned.targetDistance} km` : null,
      planned.targetDuration ? `${planned.targetDuration} min` : null,
      planned.targetPace ? `${planned.targetPace} /km` : null
    ].filter(Boolean);
    if (targets.length) { lines.push(''); lines.push(`• ${targets.join(' · ')}`); }
    if (planned.description) { lines.push(''); lines.push(planned.description); }
  }

  lines.push('');
  lines.push(TRAINWISE_CTA);
  return lines.join('\n');
};

const STRENGTH_TYPE_LABELS = {
  upper_body: 'Haut du corps',
  lower_body: 'Bas du corps',
  full_body: 'Full body',
  push: 'Push',
  pull: 'Pull',
  legs: 'Jambes',
  core: 'Gainage',
  hiit: 'HIIT',
  other: 'Renforcement'
};

/** Les séries réalisées : « 4 × 10 reps @ 60 kg », « 10, 10, 8 reps @ 60 kg »… */
const formatDoneSets = (sets = []) => {
  if (!sets.length) return null;
  const weights = [...new Set(sets.map((set) => set.weight || 0))];

  // Une charge tenue d'un bout à l'autre ne se répète pas : elle se dit une fois.
  if (weights.length === 1) {
    const load = weights[0] ? ` @ ${weights[0]} kg` : '';
    const reps = [...new Set(sets.map((set) => set.reps))];
    const body = reps.length > 1 ? `${sets.map((set) => set.reps).join(', ')} reps` : sets.length > 1 ? `${sets.length} × ${reps[0]} reps` : `${reps[0]} reps`;
    return `${body}${load}`;
  }

  return sets.map((set) => `${set.reps}${set.weight ? ` @ ${set.weight} kg` : ''}`).join(' · ');
};

/** Le titre d'une séance de renforcement : celui du coach, repris dans les notes. */
const strengthSessionTitle = (session) => {
  const first = (session.notes || '').split('\n').map((line) => line.trim()).find(Boolean);
  if (first && first.length <= 80) return first;
  return STRENGTH_TYPE_LABELS[session.sessionType] || 'Renforcement';
};

/** Les lignes d'une séance de renforcement réalisée, bloc par bloc. */
const formatStrengthSession = (session) => {
  const entries = (session.exercises || [])
    .filter((entry) => entry.sets?.length)
    .slice()
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  if (!entries.length) return [];

  const describe = (entry) => {
    const name = exerciseName(entry);
    const done = formatDoneSets(entry.sets);
    return done ? `${name} — ${done}` : name;
  };
  const ofKind = (kind) => entries.filter((entry) => (entry.block?.kind || 'single') === kind);

  const lines = ofKind('single').map((entry) => `• ${describe(entry)}`);

  const plural = (count, word) => `${count} ${word}${count > 1 ? 's' : ''}`;

  const circuit = ofKind('circuit');
  if (circuit.length) {
    lines.push(`• ${session.circuit?.name || 'Circuit'} — ${plural(session.circuit?.rounds || circuit[0].sets.length, 'tour')} :`);
    circuit.forEach((entry) => lines.push(`   – ${describe(entry)}`));
  }

  const superset = ofKind('superset');
  if (superset.length) {
    lines.push(`• ${session.superset?.name || 'Super-set'} — ${plural(session.superset?.sets || superset[0].sets.length, 'série')} :`);
    superset.forEach((entry) => lines.push(`   – ${describe(entry)}`));
  }

  return lines;
};

const buildStrengthSessionDescription = (session) => {
  const lines = formatStrengthSession(session);
  if (!lines.length) return null;
  return [`🏋️ Séance Trainwise — ${strengthSessionTitle(session)}`, '', lines.join('\n'), '', `Planifié avec Trainwise 🏋️ ${TRAINWISE_URL}`].join('\n');
};

/**
 * Recharge une séance de renforcement avec le nom de ses exercices.
 *
 * Les séances candidates arrivent sans peuplement : sans cette relecture, la
 * description Strava annoncerait « Exercice » partout.
 */
const withExerciseNames = async (planned) => {
  if (!planned || planned.activityType !== 'strength') return planned;
  const populated = await PlannedRun.findById(planned._id)
    .populate('strengthPlan.exercises.exercise', 'name')
    .populate('strengthPlan.circuit.exercises.exercise', 'name')
    .populate('strengthPlan.superset.pairs.a.exercise', 'name')
    .populate('strengthPlan.superset.pairs.b.exercise', 'name')
    .lean();
  return populated || planned;
};

/**
 * Retire de la description le bloc écrit par Trainwise, s'il y en a un.
 *
 * Le bloc va de sa ligne d'en-tête (« … Séance Trainwise — … ») jusqu'au lien
 * qui le referme : ce qui vient de l'athlète, avant ou après, est préservé.
 */
const stripTrainwiseBlock = (description = '') => {
  const marker = description.indexOf('Séance Trainwise');
  if (marker === -1) return description.trim();
  const start = description.lastIndexOf('\n', marker) + 1;
  const link = description.indexOf(TRAINWISE_URL, marker);
  const rest = link === -1 ? '' : description.slice(link + TRAINWISE_URL.length);
  return `${description.slice(0, start)}${rest}`.replace(/\n{3,}/g, '\n\n').trim();
};

/**
 * Écrit un bloc Trainwise dans la description de l'activité Strava.
 *
 * `replace` réécrit un bloc déjà posé — c'est le cas d'une séance de
 * renforcement détaillée après coup, dont on ne connaissait pas encore les
 * charges au moment du rapprochement. Sinon on ne touche à rien : l'activité
 * est déjà annotée, et notre PUT redéclencherait un webhook.
 */
const writeBlockToStrava = async (activityId, accessToken, block, existingDescription = '', { replace = false } = {}) => {
  if (!block) return;

  const already = existingDescription && existingDescription.includes(TRAINWISE_URL);
  if (already && !replace) return;

  const kept = already ? stripTrainwiseBlock(existingDescription) : (existingDescription || '').trim();
  const description = (kept ? `${kept}\n\n${block}` : block).slice(0, 4000);
  if (description === (existingDescription || '').trim()) return;

  try {
    await axios.put(
      `${STRAVA_API_URL}/activities/${activityId}`,
      { description },
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
  } catch (e) {
    // 401/403 = l'utilisateur n'a pas (encore) accordé le scope activity:write → on ignore
    console.error(`[Strava] écriture description activité ${activityId} échouée:`, e.response?.status || e.message);
  }
};

// Écrit (une seule fois) la séance programmée dans la description de l'activité Strava.
// `existingDescription` = description actuelle côté Strava, pour ne pas l'écraser.
const writePlannedSessionToStrava = async (activityId, accessToken, planned, existingDescription = '') =>
  writeBlockToStrava(activityId, accessToken, buildPlannedStravaDescription(planned), existingDescription);

// ── Import d'une activité course (utilisé par la sync manuelle ET le webhook) ──
// `activity` peut être un summary (liste d'activités) ou un détail complet ;
// si `prefetchedDetail` n'est pas fourni, le détail est récupéré auprès de l'API.
// ── Garmin relié : il devient la source des sorties ──
// Les chiffres de la montre (distance, allure, tours) sont plus justes que ceux de
// Strava. Dès qu'un athlète a relié Garmin, ses nouvelles sorties viennent de là ;
// Strava ne sert plus qu'à l'historique d'avant la liaison, et à recevoir la
// description de la séance du coach.
const garminOwns = async (userId, activity) => {
  const user = await User.findById(userId).select('garmin.userId garmin.connectedAt garmin.permissions').lean();
  const link = user?.garmin;
  if (!link?.userId || !link.connectedAt) return false;
  if (link.permissions?.length && !link.permissions.includes('ACTIVITY_EXPORT')) return false;
  return new Date(activity.start_date).getTime() >= new Date(link.connectedAt).getTime();
};

const TWIN_WINDOW_MS = 10 * 60 * 1000;
const twinDates = (start) => ({ $gte: new Date(start.getTime() - TWIN_WINDOW_MS), $lte: new Date(start.getTime() + TWIN_WINDOW_MS) });

// La même sortie arrive aussi par Strava : on ne l'importe pas, mais on y écrit la
// séance prévue, et on retient son identifiant pour les annotations suivantes
// (rapprochement confirmé par l'athlète, séries de renforcement saisies).
const handleGarminTwin = async (user, detail, accessToken) => {
  const type = getActivityType(detail);
  const kind = STRAVA_RUN_TYPES.includes(type) ? 'running' : STRAVA_STRENGTH_TYPES.includes(type) ? 'strength' : null;
  if (!kind) return;
  const start = new Date(detail.start_date);
  const Model = kind === 'running' ? Run : StrengthSession;
  const twin = await Model.findOneAndUpdate({ user: user._id, garminActivityId: { $ne: null }, date: twinDates(start) }, { $set: { stravaTwinId: detail.id } });
  if (!twin) {
    // Garmin n'a pas encore envoyé la sortie : elle retrouvera son double à son arrivée.
    await User.updateOne({ _id: user._id }, { $push: { 'garmin.stravaTwins': { $each: [{ id: detail.id, kind, start }], $slice: -20 } } });
  }
  const candidates = await findPlannedMatches(user._id, start, kind);
  if (candidates[0]) await writePlannedSessionToStrava(detail.id, accessToken, await withExerciseNames(candidates[0]), detail.description || '');
};

const importRunActivity = async (userId, activity, accessToken, fullUser, prefetchedDetail = null) => {
  const existing = await Run.findOne({ user: userId, stravaActivityId: activity.id });
  if (existing) return { status: 'skipped', run: existing };
  if (await garminOwns(userId, activity)) return { status: 'skipped', garmin: true };

  let description = '';
  let polyline = activity.map?.summary_polyline || null;
  let startLatLng = activity.start_latlng || null;
  let endLatLng = activity.end_latlng || null;
  let stravaData = null;
  let detailLaps = null;

  let detail = prefetchedDetail;
  if (!detail) {
    try {
      const detailResponse = await axios.get(`${STRAVA_API_URL}/activities/${activity.id}`, {
        headers: { Authorization: `Bearer ${accessToken}` }
      });
      detail = detailResponse.data;
    } catch (e) {
      console.error(`Failed to fetch details for activity ${activity.id}`);
    }
  }

  if (detail) {
    // Métriques détaillées (laps, splits, zones, chaussures…)
    stravaData = buildStravaData(detail);
    detailLaps = detail.laps;
    description = detail.description || '';
    if (detail.map?.polyline) polyline = detail.map.polyline;
    if (detail.start_latlng) startLatLng = detail.start_latlng;
    if (detail.end_latlng) endLatLng = detail.end_latlng;
  }

  let notes = activity.name;
  if (description) {
    notes += `\n\n${description}`;
  }

  // Suggestion de match avec une séance planifiée (l'athlète confirmera via la popup UI)
  const plannedCandidates = await findPlannedMatches(userId, new Date(activity.start_date), 'running');

  // Reconstruction des blocs réalisés : si une séance coach matche ce jour-là, on
  // CALE les laps sur son squelette (10×500 prévu → rempli avec 10×550 réels) ;
  // sinon détection autonome de la structure.
  const reconstructedBlocks = reconstructBlocksFromLaps(detailLaps, plannedCandidates[0]?.runBlocks);

  const run = new Run({
    user: userId,
    stravaActivityId: activity.id,
    date: new Date(activity.start_date),
    distance: Math.round(activity.distance / 1000 * 100) / 100,
    duration: secondsToMinutes(activity.moving_time),
    averagePace: speedToPace(activity.average_speed),
    averageHeartRate: activity.average_heartrate || null,
    maxHeartRate: activity.max_heartrate || null,
    averageCadence: activity.average_cadence ? Math.round(activity.average_cadence * 2) : null,
    elevationGain: activity.total_elevation_gain || null,
    sessionType: mapStravaType(getActivityType(activity)),
    notes,
    polyline,
    startLatLng,
    endLatLng,
    pendingPlannedMatch: plannedCandidates[0]?._id || null,
    stravaData: stravaData || undefined,
    runBlocks: reconstructedBlocks.length ? reconstructedBlocks : undefined,
    blocksAutoReconstructed: reconstructedBlocks.length > 0
  });

  await run.save();
  analyzeRunInBackground(run, fullUser);

  if (run.maxHeartRate) {
    await User.updateOne(
      { _id: userId, $or: [{ fcmax: null }, { fcmax: { $lt: run.maxHeartRate } }] },
      { $set: { fcmax: run.maxHeartRate } }
    );
  }

  return { status: 'imported', run, plannedCandidate: plannedCandidates[0] || null };
};

// ── Import d'une activité muscu (sync manuelle + webhook) ──
const importStrengthActivity = async (userId, activity, accessToken, prefetchedDetail = null) => {
  const existing = await StrengthSession.findOne({ user: userId, stravaActivityId: activity.id });
  if (existing) return { status: 'skipped', session: existing };
  if (await garminOwns(userId, activity)) return { status: 'skipped', garmin: true };

  let description = prefetchedDetail?.description || '';
  if (!prefetchedDetail) {
    try {
      const detailResponse = await axios.get(`${STRAVA_API_URL}/activities/${activity.id}`, {
        headers: { Authorization: `Bearer ${accessToken}` }
      });
      description = detailResponse.data.description || '';
    } catch (e) {
      console.error(`Failed to fetch strength details for activity ${activity.id}`);
    }
  }

  let notes = activity.name;
  if (description) notes += `\n\n${description}`;

  const strengthCandidates = await findPlannedMatches(userId, new Date(activity.start_date), 'strength');

  const session = new StrengthSession({
    user: userId,
    stravaActivityId: activity.id,
    date: new Date(activity.start_date),
    // Une montre compte peu de « temps en mouvement » sur une séance de
    // renforcement — on ne se déplace pas. C'est le temps écoulé qui fait foi,
    // sans quoi une heure de muscu s'affiche en une minute.
    duration: secondsToMinutes(Math.max(activity.elapsed_time || 0, activity.moving_time || 0)),
    sessionType: mapStravaStrengthType(getActivityType(activity)),
    notes,
    exercises: [],
    pendingPlannedMatch: strengthCandidates[0]?._id || null
  });

  await session.save();

  return { status: 'imported', session, plannedCandidate: strengthCandidates[0] || null };
};

// ── Import / mise à jour d'une activité d'un autre sport (vélo, natation…) ──
// La description n'existe que dans le détail de l'activité : sans détail fourni,
// on le demande à Strava. Une limite de débit (429) remonte à l'appelant.
const upsertOtherActivity = async (userId, activity, accessToken, prefetchedDetail = null) => {
  const existing = await OtherActivity.exists({ user: userId, stravaActivityId: activity.id });
  if (existing && !prefetchedDetail) return { status: 'skipped' };
  if (!existing && (await garminOwns(userId, activity))) return { status: 'skipped', garmin: true };

  let detail = prefetchedDetail;
  if (!detail) {
    try {
      const detailResponse = await axios.get(`${STRAVA_API_URL}/activities/${activity.id}`, {
        headers: { Authorization: `Bearer ${accessToken}` }
      });
      detail = detailResponse.data;
    } catch (e) {
      if (e.response?.status === 429) throw e;
      console.error(`Failed to fetch details for activity ${activity.id}`);
      detail = activity;
    }
  }

  const activityDoc = await OtherActivity.findOneAndUpdate(
    { user: userId, stravaActivityId: activity.id },
    {
      sportType: getActivityType(detail),
      name: detail.name,
      description: detail.description || '',
      date: new Date(detail.start_date),
      startDateLocal: detail.start_date_local || null,
      movingTime: detail.moving_time ?? null,
      elapsedTime: detail.elapsed_time ?? null,
      distance: detail.distance ? Math.round(detail.distance / 1000 * 100) / 100 : null,
      elevationGain: detail.total_elevation_gain || null,
      averageSpeed: detail.average_speed || null,
      averageHeartRate: detail.average_heartrate || null,
      maxHeartRate: detail.max_heartrate || null,
      averageWatts: detail.average_watts || null,
      calories: detail.calories || null
    },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );

  await linkPlannedOtherSport(userId, activityDoc);
  return { status: existing ? 'updated' : 'imported', activity: activityDoc };
};

// Une sortie vélo ou natation réalise la séance du même sport prévue ce jour-là.
// Le jour se lit à l'heure locale de l'athlète, comme dans le calendrier.
const linkPlannedOtherSport = async (userId, activityDoc) => {
  const sport = plannableSport(activityDoc.sportType);
  if (!sport) return;
  if (await PlannedRun.exists({ user: userId, linkedOtherActivity: activityDoc._id })) return;

  const day = activityDoc.startDateLocal ? activityDoc.startDateLocal.slice(0, 10) : activityDoc.date.toISOString().slice(0, 10);
  const planned = await PlannedRun.findOne({
    user: userId,
    activityType: sport,
    date: { $gte: new Date(`${day}T00:00:00.000Z`), $lte: new Date(`${day}T23:59:59.999Z`) },
    linkedOtherActivity: null,
    $or: [{ status: 'planned' }, { status: 'skipped', autoSkipped: true }]
  }).sort({ date: 1 });
  if (!planned) return;

  planned.status = 'completed';
  planned.autoSkipped = false;
  planned.linkedOtherActivity = activityDoc._id;
  await planned.save();
};

// L'activité disparaît (supprimée sur Strava, ou sport corrigé) : la séance redevient à faire.
const unlinkPlannedOtherSport = (userId, activityId) =>
  PlannedRun.updateMany(
    { user: userId, linkedOtherActivity: activityId },
    { $set: { status: 'planned', linkedOtherActivity: null } }
  );

// ── Mise à jour d'un Run existant depuis le détail Strava (resync + webhook update) ──
const applyRunUpdateFromStrava = async (run, activity) => {
  let notes = activity.name;
  if (activity.description) {
    notes += `\n\n${activity.description}`;
  }

  const update = {
    notes,
    distance: Math.round(activity.distance / 1000 * 100) / 100,
    duration: secondsToMinutes(activity.moving_time),
    averagePace: speedToPace(activity.average_speed),
    averageHeartRate: activity.average_heartrate || null,
    maxHeartRate: activity.max_heartrate || null,
    averageCadence: activity.average_cadence ? Math.round(activity.average_cadence * 2) : null,
    elevationGain: activity.total_elevation_gain || null,
    polyline: activity.map?.polyline || activity.map?.summary_polyline || null,
    startLatLng: activity.start_latlng || null,
    endLatLng: activity.end_latlng || null,
    stravaData: buildStravaData(activity)
  };

  // Re-reconstruire les blocs UNIQUEMENT s'ils sont encore auto (athlète n'a rien édité)
  if (run.blocksAutoReconstructed) {
    // Si la course est liée à un plan coach figé, on reste aligné dessus
    const blocks = reconstructBlocksFromLaps(activity.laps, run.plannedSnapshot?.runBlocks);
    if (blocks.length) update.runBlocks = blocks;
  }

  await Run.findByIdAndUpdate(run._id, update);
};

// Générer l'URL d'autorisation Strava
// `state` transporte l'utilisateur et, pour l'app mobile, l'URL de retour.
// Elle varie selon l'environnement (`exp://…` dans Expo Go, `trainwise://` en build),
// d'où l'envoi par l'app — filtré ici pour ne pas rediriger n'importe où.
// Il est signé : sans cela, n'importe qui pourrait fabriquer un retour Strava au nom d'un
// autre compte et y relier son propre Strava.
const STATE_TTL = '10m';
const ALLOWED_RETURN_SCHEMES = ['trainwise://', 'exp://', 'exp+trainwise://'];

const safeReturnUrl = (url) =>
  typeof url === 'string' && ALLOWED_RETURN_SCHEMES.some((scheme) => url.startsWith(scheme)) ? url : null;

exports.getAuthUrl = async (req, res) => {
  try {
    const redirectUri = `${process.env.BACKEND_URL || 'http://localhost:3000'}/api/strava/callback`;
    const returnUrl = safeReturnUrl(req.query.returnTo);

    const params = new URLSearchParams({
      client_id: process.env.STRAVA_CLIENT_ID,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'read,activity:read_all,activity:write',
      state: jwt.sign({ uid: String(req.user._id), returnTo: returnUrl, use: 'strava-oauth' }, process.env.JWT_SECRET, { expiresIn: STATE_TTL })
    });

    const authUrl = `${STRAVA_AUTH_URL}?${params.toString()}`;

    res.json({ authUrl });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// ─────────────── Import initial à la connexion du compte Strava ───────────────
// Strava limite à 100 requêtes par quart d'heure et chaque course coûte un appel
// de détail : on parcourt l'historique page par page et on s'arrête proprement
// si la limite est atteinte (statut « partial »), le webhook prenant le relais
// pour les sorties suivantes.
const INITIAL_IMPORT_MAX_PAGES = 3;
const INITIAL_IMPORT_PAGE_SIZE = 50;
// Les autres sports coûtent un appel chacun (la description est dans le détail) :
// on ne rattrape que les dernières semaines pour ménager la limite Strava.
const OTHER_SPORTS_BACKFILL_DAYS = 42;

const setInitialImport = (userId, patch) =>
  User.findByIdAndUpdate(userId, Object.entries(patch).reduce((acc, [key, value]) => {
    acc[`strava.initialImport.${key}`] = value;
    return acc;
  }, {}));

const runInitialImport = async (userId) => {
  await setInitialImport(userId, { status: 'running', imported: 0, skipped: 0, startedAt: new Date(), finishedAt: null, error: null });

  let imported = 0;
  let skipped = 0;
  let rateLimited = false;

  try {
    const user = await User.findById(userId).select('+strava.accessToken +strava.refreshToken');
    const fullUser = await User.findById(userId);
    const accessToken = await refreshTokenIfNeeded(user);
    const otherSportsSince = Date.now() - OTHER_SPORTS_BACKFILL_DAYS * 86400000;

    for (let page = 1; page <= INITIAL_IMPORT_MAX_PAGES && !rateLimited; page++) {
      const { data } = await axios.get(`${STRAVA_API_URL}/athlete/activities`, {
        headers: { Authorization: `Bearer ${accessToken}` },
        params: { per_page: INITIAL_IMPORT_PAGE_SIZE, page }
      });

      if (!data.length) break;

      for (const activity of data) {
        const type = getActivityType(activity);
        const isRun = STRAVA_RUN_TYPES.includes(type);
        const isStrength = STRAVA_STRENGTH_TYPES.includes(type);

        if (isOtherSportType(type)) {
          if (new Date(activity.start_date).getTime() < otherSportsSince) continue;
          try {
            const result = await upsertOtherActivity(userId, activity, accessToken);
            if (result.status === 'skipped') skipped++;
            else imported++;
          } catch (e) {
            if (e.response?.status === 429) {
              rateLimited = true;
              break;
            }
            console.error(`[Strava] import initial, activité ${activity.id}:`, e.message);
          }
          continue;
        }
        if (!isRun && !isStrength) continue;

        try {
          const result = isRun
            ? await importRunActivity(userId, activity, accessToken, fullUser)
            : await importStrengthActivity(userId, activity, accessToken);
          if (result.status === 'skipped') skipped++;
          else imported++;

          // Une activité rattrapée à la main mérite la même annotation qu'une
          // activité arrivée par le webhook : la séance du coach part sur Strava.
          if (result.status === 'imported' && result.plannedCandidate) {
            await writePlannedSessionToStrava(
              activity.id,
              accessToken,
              await withExerciseNames(result.plannedCandidate),
              activity.description || ''
            );
          }
        } catch (e) {
          if (e.response?.status === 429) {
            rateLimited = true;
            break;
          }
          console.error(`[Strava] import initial, activité ${activity.id}:`, e.message);
        }
      }

      // Compteurs publiés au fil de l'eau pour que l'app suive la progression.
      await setInitialImport(userId, { imported, skipped });

      if (data.length < INITIAL_IMPORT_PAGE_SIZE) break;
    }

    await setInitialImport(userId, {
      status: rateLimited ? 'partial' : 'done',
      imported,
      skipped,
      finishedAt: new Date()
    });
  } catch (error) {
    console.error('[Strava] import initial:', error.response?.data || error.message);
    await setInitialImport(userId, { status: 'error', imported, skipped, finishedAt: new Date(), error: error.message });
  }
};

// Callback OAuth Strava
exports.handleCallback = async (req, res) => {
  const { code, state } = req.query;
  let payload = null;
  try {
    const decoded = jwt.verify(String(state || ''), process.env.JWT_SECRET);
    if (decoded?.use === 'strava-oauth' && decoded.uid) payload = decoded;
  } catch {
    payload = null;
  }
  const userId = payload?.uid;
  const returnUrl = safeReturnUrl(payload?.returnTo);
  const back = (query) =>
    returnUrl
      ? `${returnUrl}${returnUrl.includes('?') ? '&' : '?'}${query}`
      : `${process.env.FRONTEND_URL || 'http://localhost:4200'}/dashboard?${query}`;

  // Retour sans `state` valide (fabriqué, modifié ou vieux de plus de 10 minutes) : on ne relie rien.
  if (!userId) {
    return res.redirect(back('strava=error&message=state'));
  }

  try {
    if (!code) {
      return res.redirect(back('strava=error&message=no_code'));
    }

    // Échanger le code contre un token
    const tokenResponse = await axios.post(STRAVA_TOKEN_URL, {
      client_id: process.env.STRAVA_CLIENT_ID,
      client_secret: process.env.STRAVA_CLIENT_SECRET,
      code: code,
      grant_type: 'authorization_code'
    });

    const { access_token, refresh_token, expires_at, athlete } = tokenResponse.data;

    // Mettre à jour l'utilisateur avec les infos Strava
    await User.findByIdAndUpdate(userId, {
      'strava.athleteId': athlete.id,
      'strava.accessToken': access_token,
      'strava.refreshToken': refresh_token,
      'strava.expiresAt': expires_at,
      'strava.connectedAt': new Date()
    });

    // L'import de l'historique tourne en tâche de fond : la redirection ne l'attend pas.
    runInitialImport(userId).catch((e) => console.error('[Strava] import initial:', e.message));

    // Retour à l'app mobile ou au tableau de bord web, selon l'origine de la demande
    res.redirect(back('strava=success'));
  } catch (error) {
    console.error('Strava callback error:', error.message);
    res.redirect(back(`strava=error&message=${encodeURIComponent(error.message)}`));
  }
};

// Vérifier le statut de connexion Strava
exports.getStatus = async (req, res) => {
  try {
    const user = await User.findById(req.user._id).select('+strava.accessToken');

    const initial = user.strava?.initialImport;

    res.json({
      connected: !!user.strava?.athleteId,
      athleteId: user.strava?.athleteId || null,
      connectedAt: user.strava?.connectedAt || null,
      initialImport: initial?.status
        ? {
            status: initial.status,
            imported: initial.imported || 0,
            skipped: initial.skipped || 0,
            finishedAt: initial.finishedAt || null
          }
        : null
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// Synchroniser les activités depuis Strava
exports.syncActivities = async (req, res) => {
  try {
    // Récupérer l'user complet (avec profil coureur pour l'analyse)
    const user = await User.findById(req.user._id)
      .select('+strava.accessToken +strava.refreshToken');
    const fullUser = await User.findById(req.user._id);

    if (!user.strava?.athleteId) {
      return res.status(400).json({ error: 'Compte Strava non connecté' });
    }

    // Rafraîchir le token si nécessaire
    const accessToken = await refreshTokenIfNeeded(user);

    // Paramètres de synchronisation
    const { after, before, limit = 30 } = req.query;

    const params = {
      per_page: Math.min(limit, 100)
    };

    if (after) params.after = Math.floor(new Date(after).getTime() / 1000);
    if (before) params.before = Math.floor(new Date(before).getTime() / 1000);

    // Récupérer toutes les activités
    const response = await axios.get(`${STRAVA_API_URL}/athlete/activities`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      params
    });

    const runActivities = response.data.filter(a =>
      STRAVA_RUN_TYPES.includes(getActivityType(a))
    );
    const strengthActivities = response.data.filter(a =>
      STRAVA_STRENGTH_TYPES.includes(getActivityType(a))
    );
    const otherActivities = response.data.filter(a => isOtherSportType(getActivityType(a)));
    const unrecognized = response.data
      .filter(a => !getActivityType(a))
      .map(a => ({ id: a.id, name: a.name, type: getActivityType(a) }));

    // --- Importer les courses ---
    const imported = [];
    const skipped = [];
    const skippedStrength = [];

    for (const activity of runActivities) {
      const result = await importRunActivity(req.user._id, activity, accessToken, fullUser);

      if (result.status === 'skipped') {
        skipped.push(activity.id);
        continue;
      }

      imported.push({
        id: result.run._id,
        stravaId: activity.id,
        name: activity.name,
        date: result.run.date,
        distance: result.run.distance,
        duration: result.run.duration,
        sessionType: result.run.sessionType,
        pendingPlannedMatch: result.plannedCandidate
      });
    }

    // --- Importer les séances muscu ---
    const importedStrength = [];

    for (const activity of strengthActivities) {
      const result = await importStrengthActivity(req.user._id, activity, accessToken);

      if (result.status === 'skipped') {
        skippedStrength.push(activity.id);
        continue;
      }

      importedStrength.push({
        id: result.session._id,
        stravaId: activity.id,
        name: activity.name,
        date: result.session.date,
        duration: result.session.duration,
        sessionType: result.session.sessionType,
        pendingPlannedMatch: result.plannedCandidate
      });
    }

    // --- Importer les autres sports (vélo, natation…) ---
    const importedOther = [];
    let skippedOther = 0;

    for (const activity of otherActivities) {
      try {
        const result = await upsertOtherActivity(req.user._id, activity, accessToken);
        if (result.status === 'skipped') {
          skippedOther++;
          continue;
        }
        importedOther.push({
          id: result.activity._id,
          stravaId: activity.id,
          name: activity.name,
          sportType: result.activity.sportType,
          date: result.activity.date
        });
      } catch (e) {
        // Limite Strava atteinte : le reste attendra la prochaine synchro.
        if (e.response?.status === 429) break;
        console.error(`[Strava] sync, activité ${activity.id}:`, e.message);
      }
    }

    const totalSkipped = skipped.length + skippedStrength.length + skippedOther;
    res.json({
      message: `${imported.length} course(s), ${importedStrength.length} séance(s) muscu et ${importedOther.length} autre(s) activité(s) importée(s), ${totalSkipped} déjà présente(s). L'analyse IA est en cours...`,
      imported,
      importedStrength,
      importedOther,
      skipped,
      skippedStrength,
      unrecognized
    });
  } catch (error) {
    console.error('Strava sync error:', error.response?.data || error.message);
    res.status(500).json({ error: error.message });
  }
};

// Resynchroniser les activités existantes (mettre à jour les données)
exports.resyncActivities = async (req, res) => {
  try {
    const user = await User.findById(req.user._id)
      .select('+strava.accessToken +strava.refreshToken');

    if (!user.strava?.athleteId) {
      return res.status(400).json({ error: 'Compte Strava non connecté' });
    }

    const accessToken = await refreshTokenIfNeeded(user);

    // Récupérer toutes les courses avec un stravaActivityId
    const runsToUpdate = await Run.find({
      user: req.user._id,
      stravaActivityId: { $ne: null }
    });

    if (runsToUpdate.length === 0) {
      return res.json({ message: 'Aucune course Strava à mettre à jour', updated: 0 });
    }

    let updated = 0;
    let errors = 0;

    for (const run of runsToUpdate) {
      try {
        const detailResponse = await axios.get(`${STRAVA_API_URL}/activities/${run.stravaActivityId}`, {
          headers: { Authorization: `Bearer ${accessToken}` }
        });

        await applyRunUpdateFromStrava(run, detailResponse.data);

        updated++;
      } catch (e) {
        console.error(`Failed to resync activity ${run.stravaActivityId}:`, e.message);
        errors++;
      }
    }

    res.json({
      message: `${updated} course(s) mise(s) à jour${errors > 0 ? `, ${errors} erreur(s)` : ''}`,
      updated,
      errors
    });
  } catch (error) {
    console.error('Strava resync error:', error.response?.data || error.message);
    res.status(500).json({ error: error.message });
  }
};

// Rebalayer les activités Strava existantes pour leur attribuer une suggestion de match
// (rattrape les imports faits avant l'intro du bandeau, ou les planifiées créées après l'import).
exports.rematchExistingActivities = async (req, res) => {
  try {
    const userId = req.user._id;

    const runs = await Run.find({
      user: userId,
      stravaActivityId: { $ne: null },
      pendingPlannedMatch: null,
      matchDismissed: { $ne: true }
    });

    let runUpdates = 0;
    for (const run of runs) {
      const matches = await findPlannedMatches(userId, run.date, 'running');
      if (matches.length > 0) {
        run.pendingPlannedMatch = matches[0]._id;
        await run.save();
        runUpdates++;
      }
    }

    const sessions = await StrengthSession.find({
      user: userId,
      stravaActivityId: { $ne: null },
      pendingPlannedMatch: null,
      matchDismissed: { $ne: true },
      $or: [{ linkedPlannedSession: { $exists: false } }, { linkedPlannedSession: null }]
    });

    let strengthUpdates = 0;
    for (const session of sessions) {
      const matches = await findPlannedMatches(userId, session.date, 'strength');
      if (matches.length > 0) {
        session.pendingPlannedMatch = matches[0]._id;
        await session.save();
        strengthUpdates++;
      }
    }

    res.json({
      message: `${runUpdates} course(s) et ${strengthUpdates} séance(s) muscu re-mappées`,
      runUpdates,
      strengthUpdates,
      scanned: { runs: runs.length, strength: sessions.length }
    });
  } catch (error) {
    console.error('Strava rematch error:', error.message);
    res.status(500).json({ error: error.message });
  }
};

// Déconnecter le compte Strava
exports.disconnect = async (req, res) => {
  try {
    const user = await User.findById(req.user._id)
      .select('+strava.accessToken');

    if (user.strava?.accessToken) {
      // Révoquer l'accès côté Strava
      try {
        await axios.post('https://www.strava.com/oauth/deauthorize', null, {
          headers: { Authorization: `Bearer ${user.strava.accessToken}` }
        });
      } catch (e) {
        console.error('Strava deauthorize error:', e.message);
      }
    }

    // Supprimer les infos Strava de l'utilisateur
    await User.findByIdAndUpdate(req.user._id, {
      $unset: {
        'strava.athleteId': 1,
        'strava.accessToken': 1,
        'strava.refreshToken': 1,
        'strava.expiresAt': 1,
        'strava.connectedAt': 1,
        'strava.initialImport': 1
      }
    });

    res.json({ message: 'Compte Strava déconnecté' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// ═══════════════════════════ Webhook Strava ═══════════════════════════
// Doc : https://developers.strava.com/docs/webhooks/
// Strava pousse un événement à chaque création/modif/suppression d'activité,
// ce qui rend l'import automatique (plus besoin du bouton "Synchroniser").

// GET /api/strava/webhook — handshake de validation lors de la création de l'abonnement
exports.webhookVerify = (req, res) => {
  const mode = req.query['hub.mode'];
  const verifyToken = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  if (mode === 'subscribe' && verifyToken && verifyToken === process.env.STRAVA_WEBHOOK_VERIFY_TOKEN) {
    return res.json({ 'hub.challenge': challenge });
  }

  console.warn('[Strava webhook] handshake refusé (verify_token invalide)');
  res.status(403).json({ error: 'Verify token invalide' });
};

// POST /api/strava/webhook — réception des événements
// Strava exige une réponse 200 en moins de 2 secondes : on répond immédiatement
// et on traite l'événement en asynchrone.
exports.webhookEvent = (req, res) => {
  res.status(200).json({ received: true });

  processWebhookEvent(req.body).catch(e => {
    console.error('[Strava webhook] erreur de traitement:', e.message);
  });
};

const processWebhookEvent = async (event) => {
  const { object_type, object_id, aspect_type, owner_id, updates } = event || {};

  // L'athlète a révoqué l'accès depuis Strava → on nettoie ses tokens
  if (object_type === 'athlete') {
    if (updates?.authorized === 'false') {
      await User.updateOne(
        { 'strava.athleteId': owner_id },
        {
          $unset: {
            'strava.athleteId': 1,
            'strava.accessToken': 1,
            'strava.refreshToken': 1,
            'strava.expiresAt': 1,
            'strava.connectedAt': 1
          }
        }
      );
    }
    return;
  }

  if (object_type !== 'activity') return;

  const user = await User.findOne({ 'strava.athleteId': owner_id })
    .select('+strava.accessToken +strava.refreshToken');

  if (!user) {
    console.warn(`[Strava webhook] aucun utilisateur pour l'athlète Strava ${owner_id}`);
    return;
  }

  // Activité supprimée sur Strava → on supprime le miroir chez nous
  if (aspect_type === 'delete') {
    const run = await Run.findOneAndDelete({ user: user._id, stravaActivityId: object_id });
    if (!run) {
      const session = await StrengthSession.findOneAndDelete({ user: user._id, stravaActivityId: object_id });
      if (!session) {
        const other = await OtherActivity.findOneAndDelete({ user: user._id, stravaActivityId: object_id });
        if (other) await unlinkPlannedOtherSport(user._id, other._id);
      }
    }
    return;
  }

  // create / update → récupérer le détail de l'activité
  const accessToken = await refreshTokenIfNeeded(user);

  let detail;
  try {
    const detailResponse = await axios.get(`${STRAVA_API_URL}/activities/${object_id}`, {
      headers: { Authorization: `Bearer ${accessToken}` }
    });
    detail = detailResponse.data;
  } catch (e) {
    console.error(`[Strava webhook] impossible de récupérer l'activité ${object_id}:`, e.response?.status || e.message);
    return;
  }

  const activityType = getActivityType(detail);

  // Garmin relié : la sortie arrive de la montre, Strava n'en reçoit que la description.
  const known =
    (await Run.exists({ user: user._id, stravaActivityId: object_id })) ||
    (await StrengthSession.exists({ user: user._id, stravaActivityId: object_id })) ||
    (await OtherActivity.exists({ user: user._id, stravaActivityId: object_id }));
  if (!known && (await garminOwns(user._id, detail))) {
    if (aspect_type === 'create') await handleGarminTwin(user, detail, accessToken);
    return;
  }

  // Sport corrigé sur Strava (un vélo qui était en fait une course) : l'ancien miroir disparaît.
  if (!isOtherSportType(activityType)) {
    const other = await OtherActivity.findOneAndDelete({ user: user._id, stravaActivityId: object_id });
    if (other) await unlinkPlannedOtherSport(user._id, other._id);
  }

  if (STRAVA_RUN_TYPES.includes(activityType)) {
    const existing = await Run.findOne({ user: user._id, stravaActivityId: object_id });

    if (existing) {
      // Modif sur Strava (titre, description, correction de distance…) → on répercute
      if (aspect_type === 'update') {
        await applyRunUpdateFromStrava(existing, detail);
      }
      return;
    }

    const fullUser = await User.findById(user._id);
    const { run, plannedCandidate } = await importRunActivity(user._id, detail, accessToken, fullUser, detail);
    // À relire par l'athlète : la popup ressenti/match s'ouvrira au prochain
    // lancement du dashboard (GET /api/strava/pending-review)
    await Run.updateOne({ _id: run._id }, { $set: { needsReview: true } });

    // Annoter l'activité Strava avec la séance programmée du jour (si match trouvé).
    // Sans effet pour les comptes connectés avant le scope activity:write (PUT ignoré).
    if (plannedCandidate) {
      await writePlannedSessionToStrava(object_id, accessToken, plannedCandidate, detail.description || '');
    }

    await createNotification({
      recipient: user._id,
      sender: null,
      type: 'session',
      action: 'strava_auto_import',
      title: 'Activité Strava synchronisée 🏃',
      message: `${detail.name} (${run.distance} km) a été synchronisée — viens la détailler !`,
      actionUrl: `/run/${run._id}`
    });

    await notifyRecords(run);
  } else if (STRAVA_STRENGTH_TYPES.includes(activityType)) {
    const result = await importStrengthActivity(user._id, detail, accessToken, detail);
    if (result.status === 'imported') {
      await StrengthSession.updateOne({ _id: result.session._id }, { $set: { needsReview: true } });

      // Comme pour une course : la séance du coach part dans la description Strava.
      if (result.plannedCandidate) {
        await writePlannedSessionToStrava(object_id, accessToken, await withExerciseNames(result.plannedCandidate), detail.description || '');
      }

      await createNotification({
        recipient: user._id,
        sender: null,
        type: 'session',
        action: 'strava_auto_import',
        title: 'Activité Strava synchronisée 💪',
        message: `${detail.name} a été synchronisée — viens la détailler !`,
        actionUrl: '/dashboard'
      });
    }
  } else if (isOtherSportType(activityType)) {
    // Création comme modification : on recopie le détail (titre, description, chiffres).
    await upsertOtherActivity(user._id, detail, accessToken, detail);
  }
};

/**
 * POST /api/runs/:id/blocks/rebuild — recalcule le déroulé d'une sortie à partir
 * des tours Strava. Utile quand la détection s'est améliorée, ou quand l'athlète
 * a rattaché la sortie à une séance prévue après coup : on peut alors caler les
 * tours sur le squelette du coach.
 */
exports.rebuildRunBlocks = async (req, res) => {
  try {
    const run = await Run.findOne({ _id: req.params.id, user: req.user._id });
    if (!run) return res.status(404).json({ error: 'Course non trouvée' });
    // Sortie Garmin : ses tours sont déjà enregistrés avec elle, pas besoin de les redemander.
    if (run.garminActivityId && !run.stravaActivityId) {
      const laps = (run.stravaData?.laps || []).map((lap) => ({ distance: lap.distance, moving_time: lap.movingTime, elapsed_time: lap.elapsedTime, average_speed: lap.averageSpeed }));
      const blocks = reconstructBlocksFromLaps(laps, run.plannedSnapshot?.runBlocks);
      if (!blocks.length) return res.status(422).json({ error: 'Les tours de cette activité ne permettent pas de reconstruire le déroulé' });
      run.runBlocks = blocks;
      run.blocksAutoReconstructed = true;
      await run.save();
      return res.json(run);
    }
    if (!run.stravaActivityId) return res.status(400).json({ error: 'Cette sortie ne vient pas de Strava' });

    const user = await User.findById(req.user._id).select('+strava.accessToken +strava.refreshToken');
    if (!user?.strava?.athleteId) return res.status(400).json({ error: 'Compte Strava non connecté' });

    const accessToken = await refreshTokenIfNeeded(user);
    const { data: detail } = await axios.get(`${STRAVA_API_URL}/activities/${run.stravaActivityId}`, {
      headers: { Authorization: `Bearer ${accessToken}` }
    });

    const blocks = reconstructBlocksFromLaps(detail.laps, run.plannedSnapshot?.runBlocks);
    if (!blocks.length) return res.status(422).json({ error: 'Les tours de cette activité ne permettent pas de reconstruire le déroulé' });

    run.runBlocks = blocks;
    run.blocksAutoReconstructed = true;
    await run.save();
    res.json(run);
  } catch (error) {
    console.error('[Strava] recalcul du déroulé:', error.response?.status || error.message);
    res.status(500).json({ error: 'Recalcul impossible' });
  }
};

// Exporté pour les tests / déclenchement manuel
exports.processWebhookEvent = processWebhookEvent;
// Réutilisé par l'import direct Garmin (services/garminActivity.service.js).
exports.linkPlannedOtherSport = linkPlannedOtherSport;

/**
 * Écrit la séance du coach dans la description de l'activité Strava.
 *
 * Appelé aussi bien par l'import automatique que par un rapprochement fait à
 * la main : une séance rattachée après coup mérite la même annotation. Ne
 * lève jamais — l'échec d'une écriture sur Strava ne doit pas faire échouer
 * le rapprochement lui-même.
 */
/**
 * Écrit la séance de renforcement réalisée dans sa description Strava.
 *
 * C'est à l'enregistrement des séries que la séance existe vraiment : au
 * rapprochement, on ne connaît encore ni les charges ni les répétitions. Le
 * bloc posé alors est donc remplacé par celui-ci.
 */
exports.annotateStrengthSession = async (userId, session) => {
  // Sortie venue de Garmin : son double Strava reçoit la description.
  const stravaId = session?.stravaActivityId || session?.stravaTwinId;
  if (!stravaId) return;
  const block = buildStrengthSessionDescription(session);
  if (!block) return;
  try {
    const user = await User.findById(userId).select('+strava.accessToken +strava.refreshToken');
    if (!user?.strava?.accessToken) return;

    const accessToken = await refreshTokenIfNeeded(user);
    const detail = await axios.get(`${STRAVA_API_URL}/activities/${stravaId}`, {
      headers: { Authorization: `Bearer ${accessToken}` }
    });
    await writeBlockToStrava(stravaId, accessToken, block, detail.data.description || '', { replace: true });
  } catch (e) {
    console.error(`[Strava] annotation de la séance muscu ${session._id} impossible :`, e.response?.status || e.message);
  }
};

exports.annotateStravaActivity = async (userId, stravaActivityId, planned) => {
  if (!stravaActivityId || !planned) return;
  try {
    const user = await User.findById(userId).select('+strava.accessToken +strava.refreshToken');
    if (!user?.strava?.accessToken) return;

    const accessToken = await refreshTokenIfNeeded(user);
    const detail = await axios.get(`${STRAVA_API_URL}/activities/${stravaActivityId}`, {
      headers: { Authorization: `Bearer ${accessToken}` }
    });
    await writePlannedSessionToStrava(stravaActivityId, accessToken, await withExerciseNames(planned), detail.data.description || '');
  } catch (e) {
    console.error(`[Strava] annotation de l'activité ${stravaActivityId} impossible :`, e.response?.status || e.message);
  }
};

// Retire la séance Trainwise de la description d'une activité Strava : elle a été
// rattachée à la mauvaise sortie, puis déplacée.
exports.clearStravaAnnotation = async (userId, stravaActivityId) => {
  if (!stravaActivityId) return;
  try {
    const user = await User.findById(userId).select('+strava.accessToken +strava.refreshToken');
    if (!user?.strava?.accessToken) return;

    const accessToken = await refreshTokenIfNeeded(user);
    const detail = await axios.get(`${STRAVA_API_URL}/activities/${stravaActivityId}`, {
      headers: { Authorization: `Bearer ${accessToken}` }
    });
    const current = detail.data.description || '';
    if (!current.includes(TRAINWISE_URL)) return;
    await axios.put(
      `${STRAVA_API_URL}/activities/${stravaActivityId}`,
      { description: stripTrainwiseBlock(current) },
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
  } catch (e) {
    console.error(`[Strava] retrait de la séance sur l'activité ${stravaActivityId} impossible :`, e.response?.status || e.message);
  }
};

// Même forme allégée que le populate des Run/StrengthSession côté athlète
const PENDING_MATCH_FIELDS = 'date activityType sessionType targetDistance targetDuration targetPace description generatedBy';

// Activités importées par le webhook et pas encore relues par l'athlète.
// Le dashboard les récupère au chargement pour ouvrir la popup ressenti/match.
exports.getPendingReview = async (req, res) => {
  try {
    const [runs, sessions] = await Promise.all([
      Run.find({ user: req.user._id, needsReview: true })
        .sort({ date: -1 })
        .select('date distance duration sessionType pendingPlannedMatch')
        .populate('pendingPlannedMatch', PENDING_MATCH_FIELDS)
        .lean(),
      StrengthSession.find({ user: req.user._id, needsReview: true })
        .sort({ date: -1 })
        .select('date duration sessionType pendingPlannedMatch')
        .populate('pendingPlannedMatch', PENDING_MATCH_FIELDS)
        .lean()
    ]);

    res.json({
      runs: runs.map(r => ({
        id: r._id,
        date: r.date,
        distance: r.distance,
        duration: r.duration,
        sessionType: r.sessionType,
        pendingPlannedMatch: r.pendingPlannedMatch || null
      })),
      strength: sessions.map(s => ({
        id: s._id,
        date: s.date,
        duration: s.duration,
        sessionType: s.sessionType,
        pendingPlannedMatch: s.pendingPlannedMatch || null
      }))
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// Marquer les activités comme relues (appelé à la fermeture de la popup)
exports.clearPendingReview = async (req, res) => {
  try {
    const { runIds = [], strengthIds = [] } = req.body;

    await Promise.all([
      runIds.length
        ? Run.updateMany({ user: req.user._id, _id: { $in: runIds } }, { $set: { needsReview: false } })
        : Promise.resolve(),
      strengthIds.length
        ? StrengthSession.updateMany({ user: req.user._id, _id: { $in: strengthIds } }, { $set: { needsReview: false } })
        : Promise.resolve()
    ]);

    res.json({ message: 'Activités marquées comme relues' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// Sorties reçues de Garmin Connect (Activity API, mode « push »).
//
// Garmin envoie d'abord le résumé de l'activité (« activities »), puis son détail
// (« activityDetails » : un point par seconde, et le début de chaque tour). Les deux
// passent par ingest() : le résumé crée la sortie dans Trainwise, le détail y ajoute
// le tracé, les tours et le déroulé reconstruit.
//
// Deux règles :
//  - Garmin est la source des sorties dès qu'il est relié, même si Strava l'est aussi :
//    les chiffres de la montre sont plus justes. Strava n'importe alors plus les
//    nouvelles sorties (voir garminOwns dans strava.controller.js) ; seule une sortie
//    déjà importée de Strava n'est pas reprise ici ;
//  - les données Garmin ne partent pas dans l'analyse automatique par IA (le programme
//    Garmin l'interdit sans consentement explicite de l'athlète).

const User = require('../models/user.model');
const Run = require('../models/run.model');
const StrengthSession = require('../models/strengthSession.model');
const OtherActivity = require('../models/otherActivity.model');
const { findPlannedMatches } = require('./planningAutoComplete');
const { reconstructBlocksFromLaps, speedToPaceStr } = require('../utils/stravaReconstruct');
const { buildStravaData } = require('../utils/stravaMetrics');
const { notifyRecords } = require('./personalRecord.service');

const RUN_TYPES = ['RUNNING', 'TRAIL_RUNNING', 'TREADMILL_RUNNING', 'TRACK_RUNNING', 'INDOOR_RUNNING', 'STREET_RUNNING', 'VIRTUAL_RUN', 'ULTRA_RUN', 'OBSTACLE_RUN'];

// Type Garmin → type de séance de renforcement Trainwise.
const STRENGTH_TYPES = {
  STRENGTH_TRAINING: 'full_body',
  HIIT: 'hiit',
  CARDIO_TRAINING: 'full_body',
  INDOOR_CARDIO: 'full_body',
  FITNESS_EQUIPMENT: 'full_body',
  YOGA: 'other',
  PILATES: 'core',
  ELLIPTICAL: 'other',
  STAIR_CLIMBING: 'legs',
  INDOOR_ROWING: 'full_body'
};

// Les autres sports gardent les noms de Strava (Ride, Swim…) : c'est sous ces noms que
// le planning les affiche et les rapproche des séances de vélo et de natation prévues.
const OTHER_TYPES = {
  LAP_SWIMMING: 'Swim',
  OPEN_WATER_SWIMMING: 'Swim',
  SWIMMING: 'Swim',
  INDOOR_CYCLING: 'VirtualRide',
  VIRTUAL_RIDE: 'VirtualRide',
  MOUNTAIN_BIKING: 'MountainBikeRide',
  GRAVEL_CYCLING: 'GravelRide',
  E_BIKE_MOUNTAIN: 'EMountainBikeRide',
  E_BIKE_FITNESS: 'EBikeRide',
  WALKING: 'Walk',
  CASUAL_WALKING: 'Walk',
  SPEED_WALKING: 'Walk',
  HIKING: 'Hike',
  ROWING: 'Rowing',
  RESORT_SKIING_SNOWBOARDING_WS: 'AlpineSki',
  CROSS_COUNTRY_SKIING_WS: 'NordicSki',
  BACKCOUNTRY_SKIING: 'BackcountrySki'
};

const pascal = (type) => String(type || 'Workout').toLowerCase().split('_').map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join('');

const otherSportType = (type) => OTHER_TYPES[type] || (/CYCLING|BIKING|BIKE|RIDE/.test(type || '') ? 'Ride' : pascal(type));

const minutes = (seconds) => Math.round(((seconds || 0) / 60) * 10) / 10;
const km = (meters) => (meters ? Math.round((meters / 1000) * 100) / 100 : null);

/** Heure locale de l'athlète, écrite comme Strava (« 2026-10-28T07:45:00Z » à lire tel quel). */
const localIso = (summary) => new Date(((summary.startTimeInSeconds || 0) + (summary.startTimeOffsetInSeconds || 0)) * 1000).toISOString().replace('.000Z', 'Z');

const TWIN_WINDOW_MS = 10 * 60 * 1000;
const around = (summary) => ({ $gte: new Date(summary.startTimeInSeconds * 1000 - TWIN_WINDOW_MS), $lte: new Date(summary.startTimeInSeconds * 1000 + TWIN_WINDOW_MS) });

/** La même sortie est-elle déjà là, importée de Strava (avant la liaison Garmin) ? */
const fromStrava = (Model, user, summary) => Model.exists({ user: user._id, stravaActivityId: { $type: 'number' }, date: around(summary) });

/** Identifiant Strava de la même sortie, si Strava l'a signalée avant Garmin. */
const takeStravaTwin = async (user, summary, kind) => {
  const start = summary.startTimeInSeconds * 1000;
  const doc = await User.findById(user._id).select('+garmin.stravaTwins').lean();
  const twin = (doc?.garmin?.stravaTwins || []).find((item) => item.kind === kind && Math.abs(new Date(item.start).getTime() - start) <= TWIN_WINDOW_MS);
  if (!twin) return null;
  await User.updateOne({ _id: user._id }, { $pull: { 'garmin.stravaTwins': { id: twin.id } } });
  return twin.id;
};

const hasStartPoint = (summary) => typeof summary.startingLatitudeInDegree === 'number' && typeof summary.startingLongitudeInDegree === 'number';

// ──────────────── Détail : tracé, tours, kilomètres ────────────────

/** Tracé encodé (format polyline de Google, celui que Strava fournit et que les cartes lisent). */
const encodePolyline = (points) => {
  let previousLat = 0;
  let previousLng = 0;
  const chunk = (value) => {
    let shifted = value < 0 ? ~(value << 1) : value << 1;
    let out = '';
    while (shifted >= 0x20) {
      out += String.fromCharCode((0x20 | (shifted & 0x1f)) + 63);
      shifted >>= 5;
    }
    return out + String.fromCharCode(shifted + 63);
  };
  return points
    .map(([lat, lng]) => {
      const a = Math.round(lat * 1e5);
      const b = Math.round(lng * 1e5);
      const out = chunk(a - previousLat) + chunk(b - previousLng);
      previousLat = a;
      previousLng = b;
      return out;
    })
    .join('');
};

const MAX_TRACK_POINTS = 600;

const trackOf = (samples) => {
  const points = samples.filter((s) => typeof s.latitudeInDegree === 'number' && typeof s.longitudeInDegree === 'number').map((s) => [s.latitudeInDegree, s.longitudeInDegree]);
  if (points.length < 2) return null;
  const stride = Math.ceil(points.length / MAX_TRACK_POINTS);
  const kept = points.filter((_, index) => index % stride === 0);
  if (kept[kept.length - 1] !== points[points.length - 1]) kept.push(points[points.length - 1]);
  return { polyline: encodePolyline(kept), start: points[0], end: points[points.length - 1] };
};

const mean = (values) => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null);

/** Chiffres d'une tranche de points, au format des tours Strava (lu par la reconstruction des blocs). */
const sliceStats = (slice, before) => {
  const first = before || slice[0];
  const last = slice[slice.length - 1];
  const distance = Math.max(0, (last.totalDistanceInMeters || 0) - (first.totalDistanceInMeters || 0));
  const elapsed = Math.max(0, (last.startTimeInSeconds || 0) - (first.startTimeInSeconds || 0));
  const clock = (field) => (typeof last[field] === 'number' && typeof first[field] === 'number' ? Math.max(0, last[field] - first[field]) : null);
  const moving = clock('movingDurationInSeconds') ?? clock('timerDurationInSeconds') ?? elapsed;
  const heartRates = slice.map((s) => s.heartRate).filter((value) => value > 0);
  const speeds = slice.map((s) => s.speedMetersPerSecond).filter((value) => value > 0);
  const cadences = slice.map((s) => s.stepsPerMinute).filter((value) => value > 0);
  const elevations = slice.map((s) => s.elevationInMeters).filter((value) => typeof value === 'number');
  return {
    distance: Math.round(distance * 10) / 10,
    elapsed_time: Math.round(elapsed),
    moving_time: Math.round(moving || elapsed),
    average_speed: moving > 0 ? distance / moving : 0,
    max_speed: speeds.length ? Math.max(...speeds) : null,
    average_heartrate: heartRates.length ? Math.round(mean(heartRates) * 10) / 10 : null,
    // Strava compte la cadence sur un pied, Garmin sur les deux.
    average_cadence: cadences.length ? Math.round((mean(cadences) / 2) * 10) / 10 : null,
    elevation_difference: elevations.length > 1 ? Math.round((elevations[elevations.length - 1] - elevations[0]) * 10) / 10 : null
  };
};

/** Tours de la montre : Garmin ne donne que l'heure de début de chacun. */
const lapsOf = (samples, lapStarts) => {
  const starts = [...new Set((lapStarts || []).map((lap) => lap.startTimeInSeconds).filter((value) => typeof value === 'number'))].sort((a, b) => a - b);
  if (starts.length < 2) return [];
  const laps = [];
  let before = null;
  starts.forEach((start, index) => {
    const end = starts[index + 1] ?? Infinity;
    const slice = samples.filter((s) => s.startTimeInSeconds >= start && s.startTimeInSeconds < end);
    if (slice.length < 2) return;
    const stats = sliceStats(slice, before);
    before = slice[slice.length - 1];
    if (!(stats.distance > 0) && !(stats.moving_time > 0)) return;
    laps.push({ lap_index: laps.length + 1, name: 'Tour ' + (laps.length + 1), ...stats });
  });
  return laps;
};

/** Temps de passage au kilomètre. */
const splitsOf = (samples) => {
  const splits = [];
  let slice = [];
  let before = null;
  for (const sample of samples) {
    if (typeof sample.totalDistanceInMeters !== 'number') continue;
    slice.push(sample);
    if (sample.totalDistanceInMeters >= (splits.length + 1) * 1000) {
      splits.push({ split: splits.length + 1, ...sliceStats(slice, before) });
      before = sample;
      slice = [];
    }
  }
  if (slice.length > 1 && splits.length) {
    const rest = sliceStats(slice, before);
    if (rest.distance >= 50) splits.push({ split: splits.length + 1, ...rest });
  }
  return splits;
};

// ──────────────── Course à pied ────────────────

const runFields = (summary) => ({
  date: new Date(summary.startTimeInSeconds * 1000),
  distance: km(summary.distanceInMeters) || 0,
  duration: minutes(summary.durationInSeconds),
  averagePace: speedToPaceStr(summary.averageSpeedInMetersPerSecond || (summary.durationInSeconds > 0 ? (summary.distanceInMeters || 0) / summary.durationInSeconds : 0)),
  averageHeartRate: summary.averageHeartRateInBeatsPerMinute || null,
  maxHeartRate: summary.maxHeartRateInBeatsPerMinute || null,
  averageCadence: summary.averageRunCadenceInStepsPerMinute ? Math.round(summary.averageRunCadenceInStepsPerMinute) : null,
  elevationGain: summary.totalElevationGainInMeters ? Math.round(summary.totalElevationGainInMeters) : null
});

/** Le détail d'une course, présenté comme le détail Strava que l'app sait déjà afficher. */
const runDetailFields = (run, summary, detail, plannedBlocks) => {
  const samples = [...(detail.samples || [])].sort((a, b) => (a.startTimeInSeconds || 0) - (b.startTimeInSeconds || 0));
  if (samples.length < 2) return {};
  const laps = lapsOf(samples, detail.laps);
  const track = trackOf(samples);
  const elevations = samples.map((s) => s.elevationInMeters).filter((value) => typeof value === 'number');
  const data = buildStravaData({
    id: summary.activityId,
    name: summary.activityName,
    type: 'Run',
    sport_type: summary.activityType === 'TRAIL_RUNNING' ? 'TrailRun' : 'Run',
    start_date_local: localIso(summary),
    distance: summary.distanceInMeters,
    moving_time: summary.durationInSeconds,
    elapsed_time: summary.durationInSeconds,
    average_speed: summary.averageSpeedInMetersPerSecond,
    max_speed: summary.maxSpeedInMetersPerSecond,
    calories: summary.activeKilocalories,
    total_elevation_gain: summary.totalElevationGainInMeters,
    elev_high: elevations.length ? Math.max(...elevations) : null,
    elev_low: elevations.length ? Math.min(...elevations) : null,
    has_heartrate: Boolean(summary.averageHeartRateInBeatsPerMinute),
    average_heartrate: summary.averageHeartRateInBeatsPerMinute,
    max_heartrate: summary.maxHeartRateInBeatsPerMinute,
    average_cadence: summary.averageRunCadenceInStepsPerMinute ? summary.averageRunCadenceInStepsPerMinute / 2 : null,
    laps,
    splits_metric: splitsOf(samples)
  });
  const fields = { stravaData: { ...data, source: 'garmin', deviceName: summary.deviceName || null } };
  if (track) Object.assign(fields, { polyline: track.polyline, startLatLng: track.start, endLatLng: track.end });

  // Déroulé reconstruit depuis les tours, tant que l'athlète ne l'a pas saisi lui-même.
  if (!run.runBlocks?.length || run.blocksAutoReconstructed) {
    const blocks = reconstructBlocksFromLaps(laps, plannedBlocks);
    if (blocks.length) Object.assign(fields, { runBlocks: blocks, blocksAutoReconstructed: true });
  }
  return fields;
};

async function ingestRun(user, summary, detail, notify) {
  let run = await Run.findOne({ user: user._id, garminActivityId: summary.activityId });
  let created = false;

  if (!run) {
    if (await fromStrava(Run, user, summary)) return 'strava-twin';
    const candidates = await findPlannedMatches(user._id, new Date(localIso(summary)), 'running');
    run = await Run.create({
      user: user._id,
      garminActivityId: summary.activityId,
      stravaTwinId: await takeStravaTwin(user, summary, 'running'),
      ...runFields(summary),
      sessionType: summary.activityType === 'TRAIL_RUNNING' ? 'trail' : 'endurance',
      notes: summary.activityName || 'Course à pied',
      startLatLng: hasStartPoint(summary) ? [summary.startingLatitudeInDegree, summary.startingLongitudeInDegree] : null,
      pendingPlannedMatch: candidates[0]?._id || null,
      // À relire par l'athlète : la fenêtre ressenti / rapprochement s'ouvrira à son prochain passage.
      needsReview: true
    });
    created = true;
  } else if (summary.durationInSeconds) {
    // Activité corrigée dans Garmin Connect (distance, durée…) : on répercute les chiffres.
    await Run.updateOne({ _id: run._id }, { $set: runFields(summary) });
  }

  if (detail) {
    const planned = run.plannedSnapshot?.runBlocks?.length ? run.plannedSnapshot.runBlocks : run.pendingPlannedMatch ? (await findPlannedMatches(user._id, new Date(localIso(summary)), 'running'))[0]?.runBlocks : null;
    const fields = runDetailFields(run, summary, detail, planned);
    if (Object.keys(fields).length) await Run.updateOne({ _id: run._id }, { $set: fields });
  }

  if (created) {
    if (run.maxHeartRate) await User.updateOne({ _id: user._id, $or: [{ fcmax: null }, { fcmax: { $lt: run.maxHeartRate } }] }, { $set: { fcmax: run.maxHeartRate } });
    await notify({ title: 'Activité Garmin synchronisée 🏃', message: (summary.activityName || 'Ta sortie') + ' (' + run.distance + ' km) a été synchronisée — viens la détailler !', actionUrl: '/run/' + run._id });
    await notifyRecords(run).catch((error) => console.error('[Garmin] records:', error.message));
  }
  return created ? 'imported' : 'updated';
}

// ──────────────── Renforcement et autres sports ────────────────

async function ingestStrength(user, summary, notify) {
  if (await StrengthSession.exists({ user: user._id, garminActivityId: summary.activityId })) return 'skipped';
  if (await fromStrava(StrengthSession, user, summary)) return 'strava-twin';
  const candidates = await findPlannedMatches(user._id, new Date(localIso(summary)), 'strength');
  await StrengthSession.create({
    user: user._id,
    garminActivityId: summary.activityId,
    stravaTwinId: await takeStravaTwin(user, summary, 'strength'),
    date: new Date(summary.startTimeInSeconds * 1000),
    duration: minutes(summary.durationInSeconds),
    sessionType: STRENGTH_TYPES[summary.activityType] || 'other',
    notes: summary.activityName || 'Renforcement',
    exercises: [],
    pendingPlannedMatch: candidates[0]?._id || null,
    needsReview: true
  });
  await notify({ title: 'Activité Garmin synchronisée 💪', message: (summary.activityName || 'Ta séance') + ' a été synchronisée — viens la détailler !', actionUrl: '/dashboard' });
  return 'imported';
}

async function ingestOther(user, summary) {
  if (!(await OtherActivity.exists({ user: user._id, garminActivityId: summary.activityId })) && (await fromStrava(OtherActivity, user, summary))) return 'strava-twin';
  const seconds = summary.durationInSeconds ?? null;
  const activity = await OtherActivity.findOneAndUpdate(
    { user: user._id, garminActivityId: summary.activityId },
    {
      sportType: otherSportType(summary.activityType),
      name: summary.activityName || null,
      date: new Date(summary.startTimeInSeconds * 1000),
      startDateLocal: localIso(summary),
      movingTime: seconds,
      elapsedTime: seconds,
      distance: km(summary.distanceInMeters),
      elevationGain: summary.totalElevationGainInMeters || null,
      averageSpeed: summary.averageSpeedInMetersPerSecond || null,
      averageHeartRate: summary.averageHeartRateInBeatsPerMinute || null,
      maxHeartRate: summary.maxHeartRateInBeatsPerMinute || null,
      averageWatts: summary.averagePowerInWatts || null,
      calories: summary.activeKilocalories || null
    },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );
  // Une sortie vélo ou natation réalise la séance du même sport prévue ce jour-là.
  await require('../controllers/strava.controller').linkPlannedOtherSport(user._id, activity);
  return 'imported';
}

// ──────────────── Entrée ────────────────

/**
 * Enregistre une activité Garmin. 'summary' est le résumé poussé par Garmin, 'detail'
 * (optionnel) le détail avec ses points et ses tours.
 */
async function ingest(garminUserId, summary, detail = null) {
  if (!garminUserId || !summary?.activityId || !summary.startTimeInSeconds) return 'ignored';
  // Une activité multisport arrive en plusieurs morceaux : le parent n'est qu'une enveloppe.
  if (summary.isParent) return 'ignored';

  const user = await User.findOne({ 'garmin.userId': String(garminUserId) }).select('_id').lean();
  if (!user) return 'unknown-user';

  const { createNotification } = require('../controllers/notification.controller');
  const notify = (content) =>
    createNotification({ recipient: user._id, sender: null, type: 'session', action: 'garmin_auto_import', ...content }).catch((error) => console.error('[Garmin] notification:', error.message));

  const type = String(summary.activityType || '').toUpperCase();
  if (RUN_TYPES.includes(type)) return ingestRun(user, { ...summary, activityType: type }, detail, notify);
  // Le détail n'apporte rien de plus à ces activités : seul le résumé les crée.
  if (STRENGTH_TYPES[type]) return ingestStrength(user, { ...summary, activityType: type }, notify);
  return ingestOther(user, { ...summary, activityType: type });
}

/** Traite un envoi de Garmin (corps du webhook). Une activité en erreur n'arrête pas les autres. */
async function processPush(body) {
  const safely = async (label, task) => {
    try {
      await task();
    } catch (error) {
      console.error('[Garmin webhook] ' + label + ':', error.message);
    }
  };

  for (const item of body?.deregistrations || []) {
    await safely('déliaison', () => User.updateOne({ 'garmin.userId': String(item.userId) }, { $unset: { garmin: 1 } }));
  }
  for (const item of body?.userPermissionsChange || []) {
    await safely('droits', () => User.updateOne({ 'garmin.userId': String(item.userId) }, { $set: { 'garmin.permissions': item.permissions || [] } }));
  }
  for (const summary of [...(body?.activities || []), ...(body?.manuallyUpdatedActivities || [])]) {
    await safely('activité ' + summary?.activityId, () => ingest(summary?.userId, summary));
  }
  for (const detail of body?.activityDetails || []) {
    const summary = { ...(detail?.summary || {}), activityId: detail?.activityId ?? detail?.summary?.activityId };
    await safely('détail ' + summary.activityId, () => ingest(detail?.userId ?? summary.userId, summary, detail));
  }
}

module.exports = { ingest, processPush, encodePolyline, lapsOf, splitsOf };

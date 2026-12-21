// Liaison directe avec Garmin Connect (Garmin Connect Developer Program).
//
// Deux sens :
//  - Training API : Trainwise dépose les séances planifiées dans le calendrier Garmin
//    de l'athlète, sa montre les récupère à la synchronisation suivante ;
//  - Activity API : Garmin pousse les sorties terminées (voir garminActivity.service.js).
//
// L'envoi des séances suit le même principe que pour Intervals.icu : une réconciliation
// par athlète entre les séances à venir et ce qui a déjà été envoyé (user.garmin.pushed).
// Garmin n'a pas d'écriture groupée : chaque séance coûte un ou deux appels, et le
// programme « Starter » plafonne à 100 appels par minute pour toute l'application et
// 200 par athlète et par jour. D'où le débit bridé et la progression enregistrée au fil
// de l'eau.
//
// Le secret client ne sort jamais du serveur.

const axios = require('axios');
const mongoose = require('mongoose');
const User = require('../models/user.model');
require('../models/exercise.model'); // noms des exercices, lus pour décrire les séances de renforcement
const { toWorkout, hashWorkout, dayOf } = require('./garminWorkout');

const AUTHORIZE_URL = 'https://connect.garmin.com/oauth2Confirm';
const TOKEN_URL = 'https://diauth.garmin.com/di-oauth2-service/oauth/token';
const API = 'https://apis.garmin.com';

const WINDOW_DAYS = 21;
const DEBOUNCE_MS = 5000;
const TIMEZONE = 'Europe/Paris';
// Écart minimal entre deux appels : ~85 par minute, sous le plafond de l'application.
const CALL_SPACING_MS = 700;
// Marge prise sur la durée de vie du jeton d'accès (Garmin recommande au moins 600 s).
const EXPIRY_MARGIN_SECONDS = 900;

const PERMISSION_WORKOUTS = 'WORKOUT_IMPORT';
const PERMISSION_ACTIVITIES = 'ACTIVITY_EXPORT';

const isConfigured = () => Boolean(process.env.GARMIN_CLIENT_ID && process.env.GARMIN_CLIENT_SECRET);

const redirectUri = () => (process.env.BACKEND_URL || 'http://localhost:3000') + '/api/garmin/callback';

const nowSeconds = () => Math.floor(Date.now() / 1000);

// ──────────────── Débit ────────────────

let lane = Promise.resolve();
let lastCall = 0;

/** Fait passer les appels Garmin un par un, espacés. */
const throttled = (run) => {
  const result = lane.then(async () => {
    const wait = lastCall + spacing() - Date.now();
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    lastCall = Date.now();
    return run();
  });
  lane = result.catch(() => undefined);
  return result;
};

const spacing = () => Number(process.env.GARMIN_CALL_SPACING_MS ?? CALL_SPACING_MS);

const call = (accessToken, method, url, data) =>
  throttled(() =>
    axios({
      method,
      url: url.startsWith('http') ? url : API + url,
      data,
      timeout: 20000,
      headers: { Authorization: 'Bearer ' + accessToken, ...(data ? { 'Content-Type': 'application/json' } : {}) }
    })
  );

// ──────────────── Jetons ────────────────

const tokenRequest = (fields) =>
  throttled(() =>
    axios.post(TOKEN_URL, new URLSearchParams({ client_id: process.env.GARMIN_CLIENT_ID, client_secret: process.env.GARMIN_CLIENT_SECRET, ...fields }).toString(), {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      timeout: 20000
    })
  );

const tokenFields = (data) => ({
  'garmin.accessToken': data.access_token,
  'garmin.refreshToken': data.refresh_token,
  'garmin.expiresAt': nowSeconds() + (Number(data.expires_in) || 86400) - EXPIRY_MARGIN_SECONDS,
  'garmin.refreshExpiresAt': nowSeconds() + (Number(data.refresh_token_expires_in) || 7775998)
});

/** URL d'autorisation Garmin (OAuth 2 avec PKCE). */
const authorizeUrl = ({ state, codeChallenge }) =>
  AUTHORIZE_URL +
  '?' +
  new URLSearchParams({ response_type: 'code', client_id: process.env.GARMIN_CLIENT_ID, code_challenge: codeChallenge, code_challenge_method: 'S256', redirect_uri: redirectUri(), state }).toString();

/** Échange le code d'autorisation, puis lit l'identifiant Garmin et les droits accordés. */
async function exchangeCode({ code, codeVerifier }) {
  const { data } = await tokenRequest({ grant_type: 'authorization_code', code, code_verifier: codeVerifier, redirect_uri: redirectUri() });
  const [{ data: identity }, permissions] = await Promise.all([call(data.access_token, 'get', '/partner-gateway/rest/user/id'), fetchPermissions(data.access_token)]);
  return { fields: tokenFields(data), garminUserId: String(identity.userId), permissions };
}

async function fetchPermissions(accessToken) {
  try {
    const { data } = await call(accessToken, 'get', '/partner-gateway/rest/user/permissions');
    return Array.isArray(data) ? data : Array.isArray(data?.permissions) ? data.permissions : [];
  } catch (error) {
    console.error('[Garmin] droits:', error.response?.status || '', error.message);
    return [];
  }
}

const tokenLookups = new Map();

/**
 * Jeton d'accès valide de l'athlète, renouvelé au besoin. Garmin remplace le jeton de
 * renouvellement à chaque usage : une seule lecture à la fois par athlète, pour que deux
 * appels simultanés ne le consomment pas deux fois.
 * Renvoie null si l'athlète n'est pas relié ou doit relier son compte à nouveau.
 */
function accessTokenFor(userId) {
  const key = String(userId);
  if (!tokenLookups.has(key)) tokenLookups.set(key, readAccessToken(userId).finally(() => tokenLookups.delete(key)));
  return tokenLookups.get(key);
}

async function readAccessToken(userId) {
  const user = await User.findById(userId).select('+garmin.accessToken +garmin.refreshToken garmin.expiresAt garmin.needsReconnect').lean();
  const link = user?.garmin;
  if (!link?.accessToken || link.needsReconnect) return null;
  if (link.expiresAt && link.expiresAt > nowSeconds()) return link.accessToken;
  if (!link.refreshToken) return null;

  try {
    const { data } = await tokenRequest({ grant_type: 'refresh_token', refresh_token: link.refreshToken });
    await User.updateOne({ _id: userId }, { $set: tokenFields(data) });
    return data.access_token;
  } catch (error) {
    const status = error.response?.status;
    // Jeton de renouvellement refusé (expiré au bout de trois mois, ou accès retiré).
    const refused = status === 400 || status === 401 || status === 403;
    await User.updateOne({ _id: userId }, { $set: { 'garmin.lastError': ('jeton ' + (status || '') + ' ' + error.message).trim().slice(0, 300), ...(refused ? { 'garmin.needsReconnect': true } : {}) } });
    console.error('[Garmin] renouvellement ' + String(userId) + ':', status || '', error.message);
    return null;
  }
}

// ──────────────── Envoi des séances ────────────────

/** Aujourd'hui, en France, au format AAAA-MM-JJ. */
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: TIMEZONE }).format(new Date());

const addDays = (day, count) => {
  const date = new Date(day + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
};

const EXERCISE_PATHS = ['strengthPlan.exercises.exercise', 'strengthPlan.circuit.exercises.exercise', 'strengthPlan.superset.pairs.a.exercise', 'strengthPlan.superset.pairs.b.exercise'];

const idOf = (data, field) => {
  if (typeof data === 'number') return data;
  const value = data?.[field] ?? data?.id;
  return value != null && value !== '' ? Number(value) : Number(data) || null;
};

/** Erreurs qui arrêtent toute la réconciliation (les autres ne concernent qu'une séance). */
const blocking = (status) => status !== 400 && status !== 404;

const running = new Set();
const again = new Set();

/**
 * Réconcilie le calendrier Garmin d'un athlète avec ses séances à venir.
 * Renvoie { sent, removed, total, failed } ou null si rien n'a pu être fait.
 */
async function syncUser(userId) {
  const key = String(userId);
  if (running.has(key)) {
    again.add(key);
    return null;
  }
  running.add(key);
  try {
    const token = await accessTokenFor(userId);
    if (!token) return null;
    const user = await User.findById(userId).select('+garmin.pushed garmin.permissions garmin.ownerId').lean();
    // L'athlète a pu refuser l'envoi de séances en reliant son compte.
    if (user.garmin.permissions?.length && !user.garmin.permissions.includes(PERMISSION_WORKOUTS)) return null;

    const PlannedRun = mongoose.model('PlannedRun');
    const from = today();
    const to = addDays(from, WINDOW_DAYS);
    const planned = await PlannedRun.find({
      user: userId,
      status: 'planned',
      notChosen: { $ne: true },
      date: { $gte: new Date(from + 'T00:00:00.000Z'), $lte: new Date(to + 'T23:59:59.999Z') }
    })
      .populate(EXERCISE_PATHS.map((path) => ({ path, select: 'name' })))
      .lean();

    const entries = new Map((user.garmin.pushed || []).map((entry) => [entry.plannedId, { ...entry }]));
    const wanted = planned.map((session) => {
      const workout = toWorkout(session);
      return { plannedId: String(session._id), day: dayOf(session.date), hash: hashWorkout(workout), workout };
    });
    const wantedIds = new Set(wanted.map((entry) => entry.plannedId));

    let ownerId = user.garmin.ownerId || null;
    let sent = 0;
    let removed = 0;
    let failed = 0;
    let stopped = null;

    const fail = (error) => {
      const status = error.response?.status;
      if (blocking(status)) stopped = { status, message: error.message };
      return status;
    };

    for (const target of wanted) {
      if (stopped) break;
      const current = entries.get(target.plannedId);
      if (current && current.hash === target.hash && current.day === target.day && (current.scheduleId || current.failed)) continue;
      const entry = current || { plannedId: target.plannedId };
      entries.set(target.plannedId, entry);
      try {
        if (!entry.workoutId) {
          const { data } = await call(token, 'post', '/workoutportal/workout/v2', target.workout);
          entry.workoutId = idOf(data, 'workoutId');
          ownerId = data?.ownerId || ownerId;
        } else if (entry.hash !== target.hash) {
          await call(token, 'put', '/training-api/workout/v2/' + entry.workoutId, { ...target.workout, workoutId: entry.workoutId, ownerId });
        }
        entry.hash = target.hash;
        entry.failed = false;
        if (!entry.scheduleId) {
          const { data } = await call(token, 'post', '/training-api/schedule/', { workoutId: entry.workoutId, date: target.day });
          entry.scheduleId = idOf(data, 'scheduleId');
        } else if (entry.day !== target.day) {
          await call(token, 'put', '/training-api/schedule/' + entry.scheduleId, { scheduleId: entry.scheduleId, workoutId: entry.workoutId, date: target.day });
        }
        entry.day = target.day;
        sent += 1;
      } catch (error) {
        const status = fail(error);
        if (status === 404) {
          // La séance a été supprimée côté Garmin : elle sera recréée au prochain passage.
          entries.delete(target.plannedId);
        } else if (status === 400) {
          // Séance refusée par Garmin : inutile de la renvoyer tant qu'elle ne change pas.
          Object.assign(entry, { hash: target.hash, day: target.day, failed: true });
          failed += 1;
          console.error('[Garmin] séance refusée ' + target.plannedId + ':', JSON.stringify(error.response?.data || '').slice(0, 300));
        }
      }
    }

    // Une séance du jour ou passée qui a disparu de Trainwise a presque toujours été
    // faite : elle reste chez Garmin. Seules les séances à venir supprimées sont retirées.
    for (const entry of [...entries.values()]) {
      if (wantedIds.has(entry.plannedId)) continue;
      if (!(entry.day > from)) {
        entries.delete(entry.plannedId);
        continue;
      }
      if (stopped) continue;
      try {
        await removeEntry(token, entry);
        entries.delete(entry.plannedId);
        removed += 1;
      } catch (error) {
        if (!blocking(fail(error))) entries.delete(entry.plannedId);
      }
    }

    const revoked = stopped?.status === 401;
    await User.updateOne(
      { _id: userId },
      {
        $set: {
          'garmin.pushed': [...entries.values()].map(({ plannedId, day, hash, workoutId, scheduleId, failed: refused }) => ({ plannedId, day, hash, workoutId, scheduleId, failed: Boolean(refused) })),
          'garmin.ownerId': ownerId,
          'garmin.lastError': stopped ? ((stopped.status || '') + ' ' + stopped.message).trim().slice(0, 300) : null,
          ...(stopped ? {} : { 'garmin.lastSyncAt': new Date() }),
          ...(revoked ? { 'garmin.needsReconnect': true } : {})
        }
      }
    );
    if (stopped) {
      console.error('[Garmin] synchro ' + key + ':', stopped.status || '', stopped.message);
      // 412 : l'athlète a retiré le droit d'envoyer des séances depuis Garmin Connect.
      if (stopped.status === 412) await User.updateOne({ _id: userId }, { $set: { 'garmin.permissions': await fetchPermissions(token) } });
      return null;
    }
    return { sent, removed, failed, total: wanted.length };
  } finally {
    running.delete(key);
    if (again.delete(key)) schedule(key);
  }
}

/** Retire une séance du calendrier Garmin, puis de la bibliothèque de l'athlète. */
async function removeEntry(token, entry) {
  const ignoreMissing = (error) => {
    if (error.response?.status !== 404) throw error;
  };
  if (entry.scheduleId) await call(token, 'delete', '/training-api/schedule/' + entry.scheduleId).catch(ignoreMissing);
  if (entry.workoutId) await call(token, 'delete', '/training-api/workout/v2/' + entry.workoutId).catch(ignoreMissing);
}

const timers = new Map();

/** Programme une réconciliation, en regroupant les écritures rapprochées (une prépa = des dizaines de séances). */
function schedule(userId) {
  if (!isConfigured() || !userId) return;
  const key = String(userId);
  clearTimeout(timers.get(key));
  const timer = setTimeout(() => {
    timers.delete(key);
    syncUser(key).catch((error) => console.error('[Garmin] synchro ' + key + ':', error.message));
  }, DEBOUNCE_MS);
  timer.unref?.();
  timers.set(key, timer);
}

/** Tous les athlètes reliés : fait entrer la nouvelle journée dans la fenêtre. */
async function syncAll() {
  if (!isConfigured()) return;
  const users = await User.find({ 'garmin.userId': { $ne: null }, 'garmin.needsReconnect': { $ne: true } }).select('_id').lean();
  for (const user of users) {
    await syncUser(user._id).catch((error) => console.error('[Garmin] synchro ' + user._id + ':', error.message));
  }
}

/**
 * Délie le compte : retire les séances à venir du calendrier Garmin, puis signale la
 * déconnexion à Garmin (exigé par le programme), qui cesse alors d'envoyer les sorties.
 */
async function disconnect(userId) {
  const user = await User.findById(userId).select('+garmin.pushed').lean();
  const token = await accessTokenFor(userId).catch(() => null);
  if (token) {
    const from = today();
    try {
      for (const entry of (user?.garmin?.pushed || []).filter((item) => item.day >= from)) await removeEntry(token, entry);
    } catch (error) {
      console.error('[Garmin] retrait des séances:', error.response?.status || '', error.message);
    }
    try {
      await call(token, 'delete', '/partner-gateway/rest/user/registration');
    } catch (error) {
      console.error('[Garmin] déconnexion:', error.response?.status || '', error.message);
    }
  }
  await User.updateOne({ _id: userId }, { $unset: { garmin: 1 } });
}

module.exports = {
  isConfigured,
  authorizeUrl,
  exchangeCode,
  fetchPermissions,
  accessTokenFor,
  syncUser,
  syncAll,
  schedule,
  disconnect,
  WINDOW_DAYS,
  PERMISSION_WORKOUTS,
  PERMISSION_ACTIVITIES
};

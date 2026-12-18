// Envoie les séances planifiées d'un athlète dans son calendrier Intervals.icu, qui les
// pousse à son tour sur sa montre (Garmin, COROS, Suunto…).
//
// Principe : une réconciliation par athlète. On compare les séances à venir de Trainwise
// avec ce qui a déjà été envoyé (`user.intervals.pushed`), on crée ou met à jour ce qui a
// changé et on retire ce qui n'existe plus. Toute écriture sur PlannedRun déclenche cette
// réconciliation (voir les hooks de plannedRun.model.js), regroupée sur quelques secondes.
//
// API : https://intervals.icu/api/v1/docs — OAuth : https://forum.intervals.icu/t/2759

const axios = require('axios');
const mongoose = require('mongoose');
const User = require('../models/user.model');
const { toEvent, hashEvent, dayOf } = require('./intervalsWorkout');

const API = 'https://intervals.icu/api/v1';
// Les séances au-delà ne sont pas envoyées : le plan peut encore bouger, et le job
// quotidien fait entrer chaque jour une nouvelle journée dans la fenêtre.
const WINDOW_DAYS = 21;
const DEBOUNCE_MS = 5000;
const TIMEZONE = 'Europe/Paris';

const isConfigured = () => Boolean(process.env.INTERVALS_CLIENT_ID && process.env.INTERVALS_CLIENT_SECRET);

const client = (accessToken) =>
  axios.create({
    baseURL: API,
    timeout: 20000,
    headers: { Authorization: `Bearer ${accessToken}`, 'User-Agent': 'Trainwise/1.0 (+https://www.trainwise-app.com)' }
  });

/** Aujourd'hui, en France, au format AAAA-MM-JJ. */
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: TIMEZONE }).format(new Date());

const addDays = (day, count) => {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
};

const running = new Set();
const again = new Set();

/**
 * Réconcilie le calendrier Intervals d'un athlète avec ses séances à venir.
 * Renvoie { sent, removed } ou null si l'athlète n'a pas relié Intervals.
 */
async function syncUser(userId) {
  const key = String(userId);
  if (running.has(key)) {
    again.add(key);
    return null;
  }
  running.add(key);
  try {
    const user = await User.findById(userId).select('+intervals.accessToken +intervals.pushed');
    const token = user?.intervals?.accessToken;
    if (!token || user.intervals.needsReconnect) return null;

    const PlannedRun = mongoose.model('PlannedRun');
    const from = today();
    const to = addDays(from, WINDOW_DAYS);
    const planned = await PlannedRun.find({
      user: userId,
      status: 'planned',
      notChosen: { $ne: true },
      date: { $gte: new Date(`${from}T00:00:00.000Z`), $lte: new Date(`${to}T23:59:59.999Z`) }
    }).lean();

    const previous = new Map((user.intervals.pushed || []).map((entry) => [entry.plannedId, entry]));
    const wanted = planned.map((session) => {
      const event = toEvent(session);
      return { plannedId: String(session._id), day: dayOf(session.date), hash: hashEvent(event), event };
    });
    const wantedIds = new Set(wanted.map((entry) => entry.plannedId));

    const toSend = wanted.filter((entry) => previous.get(entry.plannedId)?.hash !== entry.hash);
    // Une séance du jour ou passée qui a disparu de Trainwise a presque toujours été
    // faite (elle est fusionnée avec la sortie) : elle reste dans Intervals, la retirer
    // casserait son appariement avec l'activité réalisée. Seules les séances à venir
    // supprimées ou terminées sont retirées.
    const toRemove = [...previous.values()].filter((entry) => !wantedIds.has(entry.plannedId) && entry.day > from);

    const http = client(token);
    try {
      if (toSend.length) {
        await http.post(`/athlete/0/events/bulk`, toSend.map((entry) => entry.event), {
          params: { upsert: true, upsertOnUid: false, updatePlanApplied: false }
        });
      }
      if (toRemove.length) {
        await http.put(`/athlete/0/events/bulk-delete`, toRemove.map((entry) => ({ external_id: entry.plannedId })));
      }
    } catch (error) {
      const status = error.response?.status;
      // Jeton révoqué ou expiré : Intervals n'a pas de jeton de renouvellement, l'athlète doit relier son compte.
      const revoked = status === 401 || status === 403;
      await User.updateOne(
        { _id: userId },
        { $set: { 'intervals.lastError': `${status || ''} ${error.message}`.trim().slice(0, 300), ...(revoked ? { 'intervals.needsReconnect': true } : {}) } }
      );
      console.error(`[Intervals] synchro ${key}:`, status || '', error.message);
      return null;
    }

    await User.updateOne(
      { _id: userId },
      {
        $set: {
          'intervals.pushed': wanted.map(({ plannedId, day, hash }) => ({ plannedId, day, hash })),
          'intervals.lastSyncAt': new Date(),
          'intervals.lastError': null
        }
      }
    );
    return { sent: toSend.length, removed: toRemove.length, total: wanted.length };
  } finally {
    running.delete(key);
    if (again.delete(key)) schedule(key);
  }
}

const timers = new Map();

/** Programme une réconciliation, en regroupant les écritures rapprochées (une prépa = des dizaines de séances). */
function schedule(userId) {
  if (!isConfigured() || !userId) return;
  const key = String(userId);
  clearTimeout(timers.get(key));
  const timer = setTimeout(() => {
    timers.delete(key);
    syncUser(key).catch((error) => console.error(`[Intervals] synchro ${key}:`, error.message));
  }, DEBOUNCE_MS);
  timer.unref?.();
  timers.set(key, timer);
}

/** Tous les athlètes reliés : fait entrer la nouvelle journée dans la fenêtre. */
async function syncAll() {
  if (!isConfigured()) return;
  const users = await User.find({ 'intervals.athleteId': { $ne: null }, 'intervals.needsReconnect': { $ne: true } }).select('_id').lean();
  for (const user of users) {
    await syncUser(user._id).catch((error) => console.error(`[Intervals] synchro ${user._id}:`, error.message));
  }
}

/** Retire d'Intervals les séances à venir envoyées par Trainwise, puis révoque l'accès. */
async function disconnect(userId) {
  const user = await User.findById(userId).select('+intervals.accessToken +intervals.pushed');
  const token = user?.intervals?.accessToken;
  if (token) {
    const http = client(token);
    const from = today();
    const upcoming = (user.intervals.pushed || []).filter((entry) => entry.day >= from);
    try {
      if (upcoming.length) await http.put(`/athlete/0/events/bulk-delete`, upcoming.map((entry) => ({ external_id: entry.plannedId })));
      await http.delete('/disconnect-app');
    } catch (error) {
      console.error('[Intervals] déconnexion:', error.response?.status || '', error.message);
    }
  }
  await User.updateOne({ _id: userId }, { $unset: { intervals: 1 } });
}

module.exports = { isConfigured, syncUser, syncAll, schedule, disconnect, WINDOW_DAYS };

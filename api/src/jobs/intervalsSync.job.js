const cron = require('node-cron');
const { syncAll } = require('../services/intervalsSync.service');
const garmin = require('../services/garmin.service');

const TIMEZONE = process.env.REENGAGEMENT_TZ || 'Europe/Paris';
// 4h : chaque nuit, une nouvelle journée entre dans la fenêtre envoyée à Intervals.icu,
// à temps pour que la montre la récupère à la synchronisation du matin.
const SCHEDULE = process.env.INTERVALS_SYNC_CRON || '0 4 * * *';

function start() {
  cron.schedule(SCHEDULE, async () => {
    try {
      await syncAll();
    } catch (e) {
      console.error('[Intervals] erreur run quotidien:', e);
    }
    // Même fenêtre glissante pour les athlètes reliés directement à Garmin.
    try {
      await garmin.syncAll();
    } catch (e) {
      console.error('[Garmin] erreur run quotidien:', e);
    }
  }, { timezone: TIMEZONE });
}

module.exports = { start };

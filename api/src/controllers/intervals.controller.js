const axios = require('axios');
const jwt = require('jsonwebtoken');
const User = require('../models/user.model');
const intervalsSync = require('../services/intervalsSync.service');

// Intervals.icu sert de passerelle vers les montres : Trainwise écrit les séances
// planifiées dans le calendrier Intervals de l'athlète, Intervals les envoie sur sa
// Garmin, sa COROS ou sa Suunto. Seul le droit d'écrire dans le calendrier est demandé.
const AUTHORIZE_URL = 'https://intervals.icu/oauth/authorize';
const TOKEN_URL = 'https://intervals.icu/api/oauth/token';
const SCOPE = 'CALENDAR:WRITE';

const MOBILE_SCHEMES = ['trainwise://', 'exp://', 'exp+trainwise://'];

const frontendUrl = () => (process.env.FRONTEND_URL || 'http://localhost:4200').replace(/\/$/, '');
const redirectUri = () => `${process.env.BACKEND_URL || 'http://localhost:3000'}/api/intervals/callback`;

/** Retour autorisé : l'app mobile (schéma connu) ou une page du site, jamais ailleurs. */
const safeReturnUrl = (url) => {
  if (typeof url !== 'string') return null;
  if (MOBILE_SCHEMES.some((scheme) => url.startsWith(scheme))) return url;
  return url === frontendUrl() || url.startsWith(`${frontendUrl()}/`) ? url : null;
};

const withQuery = (url, query) => `${url}${url.includes('?') ? '&' : '?'}${query}`;

// GET /api/intervals/auth-url
exports.getAuthUrl = (req, res) => {
  if (!intervalsSync.isConfigured()) return res.status(503).json({ error: "La liaison Intervals.icu n'est pas encore ouverte." });

  // `state` est signé : le retour d'Intervals ne peut relier le compte qu'à l'utilisateur
  // qui a lancé la demande, dans les dix minutes.
  const state = jwt.sign({ uid: String(req.user._id), returnTo: safeReturnUrl(req.query.returnTo) }, process.env.JWT_SECRET, { expiresIn: '10m' });
  const params = new URLSearchParams({ client_id: process.env.INTERVALS_CLIENT_ID, redirect_uri: redirectUri(), scope: SCOPE, state });
  res.json({ authUrl: `${AUTHORIZE_URL}?${params.toString()}` });
};

// GET /api/intervals/callback (public : appelé par le navigateur au retour d'Intervals)
exports.handleCallback = async (req, res) => {
  const { code, state, error } = req.query;

  let payload = null;
  try {
    payload = jwt.verify(String(state || ''), process.env.JWT_SECRET);
  } catch (e) {
    return res.redirect(withQuery(`${frontendUrl()}/connecteurs`, 'intervals=error&message=state'));
  }
  const back = (query) => withQuery(safeReturnUrl(payload.returnTo) || `${frontendUrl()}/connecteurs`, query);

  if (error || !code) return res.redirect(back(`intervals=error&message=${encodeURIComponent(error || 'no_code')}`));

  try {
    const body = new URLSearchParams({
      client_id: process.env.INTERVALS_CLIENT_ID,
      client_secret: process.env.INTERVALS_CLIENT_SECRET,
      code: String(code)
    });
    const { data } = await axios.post(TOKEN_URL, body.toString(), {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      timeout: 20000
    });

    await User.updateOne(
      { _id: payload.uid },
      {
        $set: {
          'intervals.athleteId': String(data.athlete?.id ?? ''),
          'intervals.athleteName': data.athlete?.name || null,
          'intervals.accessToken': data.access_token,
          'intervals.connectedAt': new Date(),
          'intervals.needsReconnect': false,
          'intervals.lastError': null
        }
      }
    );

    // Les séances déjà planifiées partent tout de suite, sans retenir la redirection.
    intervalsSync.syncUser(payload.uid).catch((e) => console.error('[Intervals] première synchro:', e.message));

    res.redirect(back('intervals=success'));
  } catch (e) {
    console.error('[Intervals] callback:', e.response?.status || '', e.message);
    res.redirect(back('intervals=error&message=token'));
  }
};

// GET /api/intervals/status
exports.getStatus = async (req, res) => {
  try {
    const user = await User.findById(req.user._id).select('intervals.athleteId intervals.athleteName intervals.connectedAt intervals.lastSyncAt intervals.needsReconnect intervals.pushed').lean();
    const link = user?.intervals;
    res.json({
      available: intervalsSync.isConfigured(),
      connected: Boolean(link?.athleteId),
      athleteName: link?.athleteName || null,
      connectedAt: link?.connectedAt || null,
      lastSyncAt: link?.lastSyncAt || null,
      needsReconnect: Boolean(link?.needsReconnect),
      sessions: link?.pushed?.length || 0,
      windowDays: intervalsSync.WINDOW_DAYS
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
};

// POST /api/intervals/sync : renvoi manuel, depuis l'écran des connecteurs
exports.sync = async (req, res) => {
  try {
    const result = await intervalsSync.syncUser(req.user._id);
    if (!result) return res.status(409).json({ error: "La synchronisation avec Intervals.icu n'a pas abouti. Relie ton compte à nouveau si le problème persiste." });
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
};

// DELETE /api/intervals/disconnect
exports.disconnect = async (req, res) => {
  try {
    await intervalsSync.disconnect(req.user._id);
    res.json({ message: 'Compte Intervals.icu délié' });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
};

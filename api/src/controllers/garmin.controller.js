const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const User = require('../models/user.model');
const garmin = require('../services/garmin.service');
const garminActivity = require('../services/garminActivity.service');

// Liaison directe avec Garmin Connect : les séances planifiées partent sur la montre,
// les sorties terminées reviennent dans Trainwise (voir services/garmin.service.js).

const MOBILE_SCHEMES = ['trainwise://', 'exp://', 'exp+trainwise://'];

const frontendUrl = () => (process.env.FRONTEND_URL || 'http://localhost:4200').replace(/\/$/, '');

/** Retour autorisé : l'app mobile (schéma connu) ou une page du site, jamais ailleurs. */
const safeReturnUrl = (url) => {
  if (typeof url !== 'string') return null;
  if (MOBILE_SCHEMES.some((scheme) => url.startsWith(scheme))) return url;
  return url === frontendUrl() || url.startsWith(frontendUrl() + '/') ? url : null;
};

const withQuery = (url, query) => url + (url.includes('?') ? '&' : '?') + query;

const base64Url = (buffer) => buffer.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

// GET /api/garmin/auth-url
exports.getAuthUrl = async (req, res) => {
  if (!garmin.isConfigured()) return res.status(503).json({ error: "La liaison Garmin n'est pas encore ouverte." });
  try {
    // PKCE : le vérificateur reste sur le serveur, Garmin n'en voit que l'empreinte.
    const codeVerifier = base64Url(crypto.randomBytes(48));
    const codeChallenge = base64Url(crypto.createHash('sha256').update(codeVerifier).digest());
    const nonce = base64Url(crypto.randomBytes(12));
    await User.updateOne({ _id: req.user._id }, { $set: { 'garmin.pending': { nonce, codeVerifier, createdAt: new Date() } } });

    // 'state' est signé : le retour de Garmin ne peut relier le compte qu'à l'utilisateur
    // qui a lancé la demande, dans les dix minutes.
    const state = jwt.sign({ uid: String(req.user._id), nonce, returnTo: safeReturnUrl(req.query.returnTo) }, process.env.JWT_SECRET, { expiresIn: '10m' });
    res.json({ authUrl: garmin.authorizeUrl({ state, codeChallenge }) });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
};

// GET /api/garmin/callback (public : appelé par le navigateur au retour de Garmin)
exports.handleCallback = async (req, res) => {
  const { code, state, error } = req.query;

  let payload = null;
  try {
    payload = jwt.verify(String(state || ''), process.env.JWT_SECRET);
  } catch (e) {
    return res.redirect(withQuery(frontendUrl() + '/connecteurs', 'garmin=error&message=state'));
  }
  const back = (query) => withQuery(safeReturnUrl(payload.returnTo) || frontendUrl() + '/connecteurs', query);

  if (error || !code) return res.redirect(back('garmin=error&message=' + encodeURIComponent(error || 'no_code')));

  try {
    const user = await User.findById(payload.uid).select('+garmin.pending').lean();
    const pending = user?.garmin?.pending;
    if (!pending?.codeVerifier || pending.nonce !== payload.nonce) return res.redirect(back('garmin=error&message=state'));

    const { fields, garminUserId, permissions } = await garmin.exchangeCode({ code: String(code), codeVerifier: pending.codeVerifier });

    // Un compte Garmin n'alimente qu'un seul compte Trainwise : le dernier relié l'emporte.
    await User.updateMany({ 'garmin.userId': garminUserId, _id: { $ne: payload.uid } }, { $unset: { garmin: 1 } });
    await User.updateOne(
      { _id: payload.uid },
      {
        $set: { ...fields, 'garmin.userId': garminUserId, 'garmin.permissions': permissions, 'garmin.connectedAt': new Date(), 'garmin.needsReconnect': false, 'garmin.lastError': null },
        $unset: { 'garmin.pending': 1 }
      }
    );

    // Les séances déjà planifiées partent tout de suite, sans retenir la redirection.
    garmin.syncUser(payload.uid).catch((e) => console.error('[Garmin] première synchro:', e.message));

    res.redirect(back('garmin=success'));
  } catch (e) {
    console.error('[Garmin] callback:', e.response?.status || '', e.message);
    res.redirect(back('garmin=error&message=token'));
  }
};

// GET /api/garmin/status
exports.getStatus = async (req, res) => {
  try {
    const user = await User.findById(req.user._id).select('garmin.userId garmin.connectedAt garmin.lastSyncAt garmin.needsReconnect garmin.permissions garmin.pushed strava.athleteId').lean();
    const link = user?.garmin;
    const connected = Boolean(link?.userId);
    // Tant que Garmin n'a pas dit quels droits sont accordés, on les suppose tous.
    const allowed = (permission) => connected && (!link.permissions?.length || link.permissions.includes(permission));
    res.json({
      available: garmin.isConfigured(),
      connected,
      connectedAt: link?.connectedAt || null,
      lastSyncAt: link?.lastSyncAt || null,
      needsReconnect: Boolean(link?.needsReconnect),
      sessions: (link?.pushed || []).filter((entry) => entry.scheduleId && !entry.failed).length,
      windowDays: garmin.WINDOW_DAYS,
      workouts: allowed(garmin.PERMISSION_WORKOUTS),
      activities: allowed(garmin.PERMISSION_ACTIVITIES),
      // Strava aussi relié : les sorties viennent de Garmin, Strava ne reçoit que la description de la séance.
      stravaLinked: Boolean(user?.strava?.athleteId)
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
};

// POST /api/garmin/sync : renvoi manuel, depuis l'écran des connecteurs
exports.sync = async (req, res) => {
  try {
    const result = await garmin.syncUser(req.user._id);
    if (!result) return res.status(409).json({ error: "L'envoi vers Garmin n'a pas abouti. Réessaie dans un moment, ou relie ton compte à nouveau si le problème persiste." });
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
};

// DELETE /api/garmin/disconnect
exports.disconnect = async (req, res) => {
  try {
    await garmin.disconnect(req.user._id);
    res.json({ message: 'Compte Garmin délié' });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
};

// Comparaison à temps constant, pour ne rien laisser deviner du jeton par la durée de réponse.
const sameToken = (given, expected) => {
  const a = Buffer.from(String(given || ''));
  const b = Buffer.from(String(expected));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

// POST /api/garmin/webhook/:token : envois de Garmin (sorties, déliaisons, droits).
// Garmin attend un 200 immédiat et réessaie sinon : on répond, puis on traite.
exports.webhook = (req, res) => {
  // Sans jeton configuré, on refuse tout : l'adresse seule ne doit jamais suffire à pousser des sorties.
  const expected = process.env.GARMIN_WEBHOOK_TOKEN;
  if (!expected || !sameToken(req.params.token, expected)) return res.status(404).end();
  const clientId = req.get('garmin-client-id');
  if (!garmin.isConfigured() || (clientId && clientId !== process.env.GARMIN_CLIENT_ID)) return res.status(404).end();

  res.status(200).json({ received: true });
  garminActivity.processPush(req.body).catch((e) => console.error('[Garmin webhook] erreur de traitement:', e.message));
};

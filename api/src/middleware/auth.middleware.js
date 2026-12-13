const jwt = require('jsonwebtoken');
const User = require('../models/user.model');

const UNVERIFIED_ALLOWED = new Set([
  'GET /api/auth/me',
  'POST /api/auth/verify-email',
  'POST /api/auth/resend-verification',
  'PATCH /api/auth/email',
  'DELETE /api/auth/account'
]);

// Protect routes - verify JWT token
exports.protect = async (req, res, next) => {
  try {
    let token;

    // Get token from Authorization header
    if (req.headers.authorization && req.headers.authorization.startsWith('Bearer')) {
      token = req.headers.authorization.split(' ')[1];
    }

    if (!token) {
      return res.status(401).json({ error: 'Non autorisé - Token manquant' });
    }

    // Verify token
    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    // Check if user still exists
    const user = await User.findById(decoded.id);
    if (!user) {
      return res.status(401).json({ error: 'Utilisateur non trouvé' });
    }

    // Add user to request
    req.user = user;

    // Adresse pas encore confirmée : seuls le profil, la saisie du code, la
    // correction de l'adresse et la suppression du compte restent ouverts.
    // Le blocage ne s'active qu'avec REQUIRE_EMAIL_VERIFICATION=true, une fois
    // les versions de l'app qui connaissent l'écran de saisie publiées.
    if (
      user.emailVerified === false &&
      process.env.REQUIRE_EMAIL_VERIFICATION === 'true' &&
      !UNVERIFIED_ALLOWED.has(`${req.method} ${req.baseUrl}${req.path}`.replace(/\/$/, ''))
    ) {
      return res.status(403).json({
        error: 'Adresse e-mail à confirmer avec le code reçu par mail.',
        code: 'EMAIL_NOT_VERIFIED'
      });
    }

    next();
  } catch (error) {
    return res.status(401).json({ error: 'Non autorisé - Token invalide' });
  }
};

// Admin only middleware
exports.adminOnly = (req, res, next) => {
  if (req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Accès réservé aux administrateurs' });
  }
  next();
};

// Coach only middleware
exports.coachOnly = (req, res, next) => {
  if (req.user.role !== 'coach') {
    return res.status(403).json({ error: 'Accès réservé aux coachs' });
  }
  next();
};

// Réserve une route aux comptes dont l'espace possède la fonctionnalité.
// À placer après `protect`. Masquer un bouton ne suffit pas : c'est ici que
// l'accès se décide.
exports.requireFeature = (feature) => async (req, res, next) => {
  try {
    const { hasFeature } = require('../services/space.service');
    if (await hasFeature(req.user, feature)) return next();
    return res.status(403).json({ error: 'Fonctionnalité non disponible sur ce compte' });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
};

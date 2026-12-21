const express = require('express');
const router = express.Router();
const garminController = require('../controllers/garmin.controller');
const { protect } = require('../middleware/auth.middleware');

// Retour d'autorisation : route publique, l'utilisateur est identifié par le `state` signé.
// (Le webhook, lui, est monté dans index.js, avant le lecteur JSON et le compteur de requêtes.)
router.get('/callback', garminController.handleCallback);

router.use(protect);

router.get('/auth-url', garminController.getAuthUrl);
router.get('/status', garminController.getStatus);
router.post('/sync', garminController.sync);
router.delete('/disconnect', garminController.disconnect);

module.exports = router;

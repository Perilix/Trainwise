const express = require('express');
const router = express.Router();
const intervalsController = require('../controllers/intervals.controller');
const { protect } = require('../middleware/auth.middleware');

// Retour d'autorisation : route publique, l'utilisateur est identifié par le `state` signé.
router.get('/callback', intervalsController.handleCallback);

router.use(protect);

router.get('/auth-url', intervalsController.getAuthUrl);
router.get('/status', intervalsController.getStatus);
router.post('/sync', intervalsController.sync);
router.delete('/disconnect', intervalsController.disconnect);

module.exports = router;

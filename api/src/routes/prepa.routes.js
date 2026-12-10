const express = require('express');
const router = express.Router();
const ctrl = require('../controllers/prepa.controller');
const { protect, coachOnly, requireFeature } = require('../middleware/auth.middleware');

// Bibliothèque de prépas : réservée pour l'instant aux espaces qui l'ont ouverte.
router.use(protect, coachOnly, requireFeature('prepas'));

router.get('/', ctrl.listPrepas);
router.post('/', ctrl.createPrepa);
router.get('/:id', ctrl.getPrepa);
router.patch('/:id', ctrl.updatePrepa);
router.delete('/:id', ctrl.deletePrepa);
router.post('/:id/duplicate', ctrl.duplicatePrepa);
router.post('/:id/preview', ctrl.previewSchedule);
router.post('/:id/schedule', ctrl.schedulePrepa);

module.exports = router;

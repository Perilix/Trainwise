const CoachAthlete = require('../models/coachAthlete.model');
const User = require('../models/user.model');
const { createNotification } = require('../controllers/notification.controller');

const DEFAULT_FEELING_ALERT = { enabled: false, threshold: 5 };

const settingsOf = (coach) => ({ ...DEFAULT_FEELING_ALERT, ...(coach?.coachFeelingAlert?.toObject?.() || coach?.coachFeelingAlert || {}) });

/**
 * Un athlète vient de donner un ressenti sur une séance : +1 au compteur de
 * chacun de ses coachs. Quand le compteur atteint le seuil choisi par le coach
 * (« Ressentis reçus » dans ses alertes), il est prévenu et le compteur repart
 * de zéro. Ne lève jamais : un souci ici ne doit pas faire échouer la saisie.
 */
async function recordFeeling(athleteId) {
  try {
    const relations = await CoachAthlete.find({ athlete: athleteId, status: 'accepted' }).select('coach').lean();
    if (!relations.length) return;

    const athlete = await User.findById(athleteId).select('firstName').lean();
    const name = athlete?.firstName || 'Un athlète';

    for (const relation of relations) {
      const updated = await CoachAthlete.findOneAndUpdate(
        { _id: relation._id },
        { $inc: { feelingsSinceAlert: 1 } },
        { new: true }
      ).select('feelingsSinceAlert').lean();
      const count = updated?.feelingsSinceAlert || 0;

      const coach = await User.findById(relation.coach).select('coachFeelingAlert').lean();
      const { enabled, threshold } = settingsOf(coach);
      if (!enabled || count < threshold) continue;

      // Remise à zéro conditionnelle : deux saisies simultanées ne préviennent qu'une fois.
      const reset = await CoachAthlete.updateOne(
        { _id: relation._id, feelingsSinceAlert: { $gte: threshold } },
        { $set: { feelingsSinceAlert: 0 } }
      );
      if (!reset.modifiedCount) continue;

      await createNotification({
        recipient: relation.coach,
        sender: athleteId,
        type: 'athlete_alert',
        action: 'feelings_received',
        title: 'Ressentis reçus',
        message: `${name} a laissé ${count} ressenti${count > 1 ? 's' : ''}`,
        actionUrl: `/coach/athletes/${athleteId}`
      });
    }
  } catch (error) {
    console.error('Erreur alerte ressentis:', error.message);
  }
}

/** À l'activation ou au changement de seuil : les compteurs du coach repartent de zéro. */
async function resetCoachCounters(coachId) {
  await CoachAthlete.updateMany({ coach: coachId }, { $set: { feelingsSinceAlert: 0 } });
}

module.exports = { recordFeeling, resetCoachCounters, settingsOf, DEFAULT_FEELING_ALERT };

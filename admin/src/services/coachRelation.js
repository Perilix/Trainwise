const mongoose = require('mongoose');
const CoachAthlete = require('../models/coachAthlete.model');
const CoachGroup = require('../models/coachGroup.model');
const User = require('../models/user.model');

/**
 * Fin d'un suivi décidée depuis le back-office. Même ménage que l'API
 * (api/src/services/coachRelation.service.js) : la relation disparaît et
 * l'athlète sort des groupes du coach et de leurs discussions. Ni le coach ni
 * l'athlète ne sont notifiés ; séances, sorties et discussion à deux restent.
 */
async function endRelation(relation) {
  const { coach, athlete } = relation;
  await CoachAthlete.deleteOne({ _id: relation._id });

  const groups = await CoachGroup.find({ coach, athletes: athlete }).select('conversation').lean();
  if (!groups.length) return;

  await CoachGroup.updateMany({ _id: { $in: groups.map((group) => group._id) } }, { $pull: { athletes: athlete } });
  const conversations = groups.map((group) => group.conversation).filter(Boolean);
  if (conversations.length) {
    // Le back-office n'a pas de modèle Conversation : on passe par la collection.
    await mongoose.connection.collection('conversations').updateMany(
      { _id: { $in: conversations } },
      { $pull: { participants: athlete }, $unset: { [`unreadCounts.${athlete}`]: '' } }
    );
  }
}

/**
 * Rattache un athlète à un coach, sans invitation. Renvoie un code d'erreur
 * (`unknown`, `coach`, `taken`, `same`) ou `null` quand c'est fait.
 */
async function attachAthlete(coach, email) {
  const athlete = await User.findOne({ email: String(email || '').trim().toLowerCase() }).select('_id role');
  if (!athlete) return 'unknown';
  if (athlete.role === 'coach') return 'coach';

  const current = await CoachAthlete.findOne({ athlete: athlete._id, status: 'accepted' });
  if (current) return String(current.coach) === String(coach._id) ? 'same' : 'taken';

  // Une invitation ou une demande déjà ouverte entre les deux devient le suivi.
  await CoachAthlete.findOneAndUpdate(
    { coach: coach._id, athlete: athlete._id },
    { status: 'accepted', respondedAt: new Date(), $setOnInsert: { inviteMethod: 'direct', invitedAt: new Date(), packageType: 'invited' } },
    { upsert: true }
  );
  // Les autres invitations en attente n'ont plus lieu d'être : un seul coach à la fois.
  await CoachAthlete.updateMany(
    { athlete: athlete._id, coach: { $ne: coach._id }, status: { $in: ['pending', 'requested'] } },
    { status: 'rejected', respondedAt: new Date() }
  );
  return null;
}

module.exports = { endRelation, attachAthlete };

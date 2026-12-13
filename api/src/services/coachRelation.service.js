const CoachAthlete = require('../models/coachAthlete.model');
const CoachGroup = require('../models/coachGroup.model');
const Conversation = require('../models/conversation.model');
const User = require('../models/user.model');
const { createNotification } = require('../controllers/notification.controller');

async function athleteHasCoach(userId) {
  if (!userId) return false;
  const relation = await CoachAthlete.findOne({ athlete: userId, status: 'accepted' }).lean();
  return !!relation;
}

const fullName = (user) => (user ? `${user.firstName || ''} ${user.lastName || ''}`.trim() : '');

/**
 * Fin d'un suivi coach / athlète, quel que soit celui qui la décide.
 *
 * La relation disparaît, l'athlète sort des groupes du coach et de leurs
 * discussions, et l'autre partie est prévenue. Rien d'autre n'est effacé : les
 * séances déjà programmées, les sorties et la discussion à deux restent chez
 * l'athlète.
 *
 * @param {object} relation document CoachAthlete à clore
 * @param {'athlete'|'coach'} by qui met fin au suivi
 */
async function endRelation(relation, by) {
  const { coach, athlete } = relation;
  const wasActive = relation.status === 'accepted';

  await CoachAthlete.deleteOne({ _id: relation._id });

  const groups = await CoachGroup.find({ coach, athletes: athlete }).select('conversation');
  if (groups.length) {
    await CoachGroup.updateMany({ _id: { $in: groups.map((group) => group._id) } }, { $pull: { athletes: athlete } });
    const conversations = groups.map((group) => group.conversation).filter(Boolean);
    if (conversations.length) {
      await Conversation.updateMany(
        { _id: { $in: conversations } },
        { $pull: { participants: athlete }, $unset: { [`unreadCounts.${athlete}`]: '' } }
      );
    }
  }

  // Une invitation jamais acceptée se retire sans bruit.
  if (!wasActive) return;

  try {
    const [coachUser, athleteUser] = await Promise.all([
      User.findById(coach).select('firstName lastName'),
      User.findById(athlete).select('firstName lastName')
    ]);
    if (by === 'athlete' && coachUser) {
      await createNotification({
        recipient: coach,
        sender: athlete,
        type: 'invitation_response',
        action: 'athlete_left',
        title: 'Un athlète a arrêté le suivi',
        message: `${fullName(athleteUser) || 'Un athlète'} ne fait plus partie de vos athlètes.`,
        actionUrl: '/coach'
      });
    }
    if (by === 'coach' && athleteUser) {
      await createNotification({
        recipient: athlete,
        sender: coach,
        type: 'invitation_response',
        action: 'coach_removed',
        title: 'Fin du suivi',
        message: `${fullName(coachUser) || 'Ton coach'} a mis fin à ton suivi. Tes séances et tes sorties restent dans ton compte.`,
        actionUrl: '/profile'
      });
    }
  } catch (error) {
    // La séparation est faite : une notification en échec ne doit pas la faire passer pour ratée.
    console.error('[coach] Notification de fin de suivi:', error.message);
  }
}

module.exports = { athleteHasCoach, endRelation };

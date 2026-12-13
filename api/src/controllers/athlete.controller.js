const User = require('../models/user.model');
const CoachAthlete = require('../models/coachAthlete.model');
const { createNotification } = require('./notification.controller');
const { endRelation } = require('../services/coachRelation.service');
const { sendPushNotification } = require('../services/pushNotification.service');
const { athleteRoom } = require('../services/coachPlan.service');

// Obtenir les invitations en attente pour l'athlète
exports.getPendingInvitations = async (req, res) => {
  try {
    const invitations = await CoachAthlete.find({
      athlete: req.user._id,
      status: 'pending'
    }).populate('coach', 'firstName lastName email profilePicture');

    res.json(invitations.filter(i => i.coach));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// Accepter une invitation
exports.acceptInvitation = async (req, res) => {
  try {
    const { invitationId } = req.params;

    // Vérifier que l'athlète n'a pas déjà un coach
    const existingCoach = await CoachAthlete.findOne({
      athlete: req.user._id,
      status: 'accepted'
    });

    if (existingCoach) {
      return res.status(400).json({ error: 'Vous avez déjà un coach. Quittez-le d\'abord pour en accepter un nouveau.' });
    }

    const invited = await CoachAthlete.findOne({ _id: invitationId, athlete: req.user._id, status: 'pending' });
    if (invited) {
      // Le plan du coach a pu se remplir depuis l'envoi de l'invitation.
      const room = await athleteRoom(invited.coach);
      if (!room.ok) {
        return res.status(402).json({ error: 'Ce coach a atteint le nombre d\'athlètes de son abonnement.' });
      }
    }

    const invitation = await CoachAthlete.findOneAndUpdate(
      {
        _id: invitationId,
        athlete: req.user._id,
        status: 'pending'
      },
      {
        status: 'accepted',
        respondedAt: new Date()
      },
      { new: true }
    ).populate('coach', 'firstName lastName email profilePicture');

    if (!invitation) {
      return res.status(404).json({ error: 'Invitation non trouvée ou déjà traitée' });
    }

    // Rejeter automatiquement les autres invitations en attente
    await CoachAthlete.updateMany(
      {
        athlete: req.user._id,
        status: 'pending',
        _id: { $ne: invitationId }
      },
      {
        status: 'rejected',
        respondedAt: new Date()
      }
    );

    // Notifier le coach
    await createNotification({
      recipient: invitation.coach._id,
      sender: req.user._id,
      type: 'invitation_response',
      action: 'invitation_accepted',
      title: 'Invitation acceptée',
      message: `${req.user.firstName} ${req.user.lastName} a accepté votre invitation`,
      actionUrl: '/coach'
    });

    res.json(invitation);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// Refuser une invitation
exports.rejectInvitation = async (req, res) => {
  try {
    const { invitationId } = req.params;

    const invitation = await CoachAthlete.findOneAndUpdate(
      {
        _id: invitationId,
        athlete: req.user._id,
        status: 'pending'
      },
      {
        status: 'rejected',
        respondedAt: new Date()
      },
      { new: true }
    ).populate('coach', '_id');

    if (!invitation) {
      return res.status(404).json({ error: 'Invitation non trouvée ou déjà traitée' });
    }

    // Notifier le coach
    await createNotification({
      recipient: invitation.coach._id,
      sender: req.user._id,
      type: 'invitation_response',
      action: 'invitation_rejected',
      title: 'Invitation refusée',
      message: `${req.user.firstName} ${req.user.lastName} a refusé votre invitation`,
      actionUrl: '/coach'
    });

    res.json({ message: 'Invitation refusée' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// Rejoindre un coach via code d'invitation
exports.joinViaCode = async (req, res) => {
  try {
    const { code } = req.params;

    // Vérifier que l'utilisateur n'est pas un coach
    if (req.user.role === 'coach') {
      return res.status(400).json({ error: 'Un coach ne peut pas rejoindre un autre coach' });
    }

    // Vérifier que l'athlète n'a pas déjà un coach
    const existingCoach = await CoachAthlete.findOne({
      athlete: req.user._id,
      status: 'accepted'
    });

    if (existingCoach) {
      return res.status(400).json({ error: 'Vous avez déjà un coach. Quittez-le d\'abord pour en rejoindre un nouveau.' });
    }

    // Trouver le coach avec ce code
    const coach = await User.findOne({
      coachInviteCode: code.toUpperCase(),
      role: 'coach'
    });

    if (!coach) {
      return res.status(404).json({ error: 'Code d\'invitation invalide' });
    }

    const room = await athleteRoom(coach._id);
    if (!room.ok) {
      return res.status(402).json({ error: 'Ce coach a atteint le nombre d\'athlètes de son abonnement.' });
    }

    // Vérifier s'il y a déjà une relation
    const existingRelation = await CoachAthlete.findOne({
      coach: coach._id,
      athlete: req.user._id
    });

    let relationship;

    if (existingRelation) {
      if (existingRelation.status === 'accepted') {
        return res.status(400).json({ error: 'Vous êtes déjà avec ce coach' });
      }
      if (existingRelation.status === 'pending') {
        return res.status(400).json({ error: 'Une invitation est déjà en attente avec ce coach' });
      }
      // Si rejected, on réutilise la relation et on la met à jour
      existingRelation.status = 'accepted';
      existingRelation.respondedAt = new Date();
      existingRelation.inviteMethod = 'code';
      existingRelation.packageType = 'invited';
      await existingRelation.save();
      relationship = existingRelation;
    } else {
      // Créer la relation directement acceptée (car c'est l'athlète qui rejoint)
      relationship = await CoachAthlete.create({
        coach: coach._id,
        athlete: req.user._id,
        status: 'accepted',
        respondedAt: new Date(),
        inviteMethod: 'code',
        packageType: 'invited'
      });
    }

    // Rejeter automatiquement les autres invitations en attente
    await CoachAthlete.updateMany(
      {
        athlete: req.user._id,
        status: 'pending'
      },
      {
        status: 'rejected',
        respondedAt: new Date()
      }
    );

    const populatedRelationship = await CoachAthlete.findById(relationship._id)
      .populate('coach', 'firstName lastName email profilePicture');

    // Notifier le coach qu'un athlète l'a rejoint via code
    await createNotification({
      recipient: coach._id,
      sender: req.user._id,
      type: 'invitation_response',
      action: 'invitation_accepted',
      title: 'Nouvel athlète',
      message: `${req.user.firstName} ${req.user.lastName} a rejoint votre équipe`,
      actionUrl: '/coach'
    });

    res.status(201).json({
      message: `Vous avez rejoint le coach ${coach.firstName} ${coach.lastName}`,
      relationship: populatedRelationship
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// Obtenir le coach actuel
exports.getCurrentCoach = async (req, res) => {
  try {
    const relationship = await CoachAthlete.findOne({
      athlete: req.user._id,
      status: 'accepted'
    }).populate('coach', 'firstName lastName email profilePicture');

    // Coach supprimé : la relation reste en base mais ne mène plus à personne.
    if (!relationship?.coach) {
      return res.json(null);
    }

    res.json({
      _id: relationship.coach._id,
      firstName: relationship.coach.firstName,
      lastName: relationship.coach.lastName,
      email: relationship.coach.email,
      profilePicture: relationship.coach.profilePicture,
      connectedSince: relationship.respondedAt
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// Quitter le coach actuel
exports.leaveCoach = async (req, res) => {
  try {
    const relation = await CoachAthlete.findOne({
      athlete: req.user._id,
      status: 'accepted'
    });

    if (!relation) {
      return res.status(404).json({ error: 'Vous n\'avez pas de coach actuellement' });
    }

    await endRelation(relation, 'athlete');

    res.json({ message: 'Vous avez quitté votre coach' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

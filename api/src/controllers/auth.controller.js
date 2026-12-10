const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const User = require('../models/user.model');
const { verifyGoogleToken, verifyAppleToken } = require('../services/socialAuth.service');
const { cloudinary } = require('../config/cloudinary');
const emailService = require('../services/email.service');
const { spaceFor } = require('../services/space.service');

// Generate JWT token
const publicUser = (user) => ({
  id: user._id,
  email: user.email,
  firstName: user.firstName,
  lastName: user.lastName,
  phone: user.phone,
  profilePicture: user.profilePicture,
  role: user.role,
  runningLevel: user.runningLevel,
  weeklyFrequency: user.weeklyFrequency,
  injuries: user.injuries,
  availableDays: user.availableDays,
  preferredTime: user.preferredTime,
  age: user.age,
  gender: user.gender,
  disciplines: user.disciplines,
  experience: user.experience,
  diplomas: user.diplomas,
  bio: user.bio,
  vma: user.vma,
      raceIndexes: user.raceIndexes,
  ftp: user.ftp,
  css: user.css,
  fcmax: user.fcmax,
  hasCompletedOnboarding: user.hasCompletedOnboarding,
  toursSeen: user.toursSeen,
  trainCoins: user.trainCoins,
  subscriptionStatus: user.subscriptionStatus,
  subscriptionExpiry: user.subscriptionExpiry,
});

const generateToken = (userId) => {
  return jwt.sign({ id: userId }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRE || '7d'
  });
};

// Register new user
exports.register = async (req, res) => {
  try {
    const { email, password, firstName, lastName, phone, role } = req.body;

    // Check if user already exists
    const existingUser = await User.findOne({ email });
    if (existingUser) {
      return res.status(400).json({ error: 'Cet email est déjà utilisé' });
    }

    // Create user. Choisir « Coach » ne donne pas le rôle : on note la demande
    // et on prévient l'équipe, qui active le compte depuis le back-office.
    const wantsCoach = role === 'coach';
    const user = await User.create({
      email, password, firstName, lastName, phone,
      coachRequestedAt: wantsCoach ? new Date() : null
    });

    if (wantsCoach) {
      emailService.sendCoachRequestEmail(user).catch((error) => {
        console.error('[auth] Mail demande coach:', error.message);
      });
    }

    // Generate token
    const token = generateToken(user._id);

    res.status(201).json({
      token,
      user: {
        id: user._id,
        space: await spaceFor(user),
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        phone: user.phone,
        profilePicture: user.profilePicture,
        role: user.role,
        runningLevel: user.runningLevel,
        weeklyFrequency: user.weeklyFrequency,
        injuries: user.injuries,
        availableDays: user.availableDays,
        preferredTime: user.preferredTime,
        age: user.age,
        gender: user.gender,
        disciplines: user.disciplines,
        experience: user.experience,
        diplomas: user.diplomas,
        bio: user.bio,
        vma: user.vma,
      raceIndexes: user.raceIndexes,
        ftp: user.ftp,
        css: user.css,
        fcmax: user.fcmax,
        hasCompletedOnboarding: user.hasCompletedOnboarding,
        toursSeen: user.toursSeen,
        trainCoins: user.trainCoins,
        subscriptionStatus: user.subscriptionStatus,
        subscriptionExpiry: user.subscriptionExpiry
      }
    });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
};

// Login user
exports.login = async (req, res) => {
  try {
    const { email, password } = req.body;

    // Check if email and password provided
    if (!email || !password) {
      return res.status(400).json({ error: 'Email et mot de passe requis' });
    }

    // Find user and include password
    const user = await User.findOne({ email }).select('+password');
    if (!user) {
      return res.status(401).json({ error: 'Email ou mot de passe incorrect' });
    }

    // Check password
    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      return res.status(401).json({ error: 'Email ou mot de passe incorrect' });
    }

    // Generate token
    const token = generateToken(user._id);

    res.json({
      token,
      user: {
        id: user._id,
        space: await spaceFor(user),
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        phone: user.phone,
        profilePicture: user.profilePicture,
        role: user.role,
        runningLevel: user.runningLevel,
        weeklyFrequency: user.weeklyFrequency,
        injuries: user.injuries,
        availableDays: user.availableDays,
        preferredTime: user.preferredTime,
        age: user.age,
        gender: user.gender,
        disciplines: user.disciplines,
        experience: user.experience,
        diplomas: user.diplomas,
        bio: user.bio,
        vma: user.vma,
      raceIndexes: user.raceIndexes,
        ftp: user.ftp,
        css: user.css,
        fcmax: user.fcmax,
        hasCompletedOnboarding: user.hasCompletedOnboarding,
        toursSeen: user.toursSeen,
        trainCoins: user.trainCoins,
        subscriptionStatus: user.subscriptionStatus,
        subscriptionExpiry: user.subscriptionExpiry
      }
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// Connexion via Google ou Apple : on vérifie le jeton d'identité, puis on relie
// le compte existant (même email) ou on en crée un.
const socialSignIn = async ({ res, provider, profile, fallbackName }) => {
  const idField = provider === 'google' ? 'googleId' : 'appleId';
  const email = (profile.email || '').toLowerCase();

  let user = await User.findOne({ [idField]: profile.providerId });

  if (!user && email) {
    user = await User.findOne({ email });
    // Compte créé par mot de passe : on y rattache le fournisseur.
    if (user) {
      user[idField] = profile.providerId;
      await user.save();
    }
  }

  if (!user) {
    if (!email) {
      return res.status(400).json({ error: 'Adresse email absente du compte ' + provider });
    }
    user = await User.create({
      email,
      [idField]: profile.providerId,
      firstName: profile.firstName || fallbackName.firstName || 'Athlète',
      lastName: profile.lastName || fallbackName.lastName || '',
      profilePicture: profile.picture || null
    });
  }

  res.json({ token: generateToken(user._id), user: { ...publicUser(user), space: await spaceFor(user) } });
};

// Connexion Google (jeton d'identité obtenu côté app)
exports.googleSignIn = async (req, res) => {
  try {
    const profile = await verifyGoogleToken(req.body.idToken);
    await socialSignIn({ res, provider: 'google', profile, fallbackName: {} });
  } catch (error) {
    console.error('[auth] Google:', error.message);
    res.status(401).json({ error: 'Connexion Google impossible' });
  }
};

// Connexion Apple. Apple ne transmet le nom qu'à la toute première autorisation :
// l'app le renvoie dans `fullName`, on ne s'en sert que pour créer le compte.
exports.appleSignIn = async (req, res) => {
  try {
    const profile = await verifyAppleToken(req.body.identityToken);
    const { givenName, familyName } = req.body.fullName || {};
    await socialSignIn({ res, provider: 'apple', profile, fallbackName: { firstName: givenName, lastName: familyName } });
  } catch (error) {
    console.error('[auth] Apple:', error.message);
    res.status(401).json({ error: 'Connexion Apple impossible' });
  }
};

// Get current user
exports.getMe = async (req, res) => {
  try {
    const user = await User.findById(req.user.id);
    res.json({
      id: user._id,
      space: await spaceFor(user),
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      phone: user.phone,
      profilePicture: user.profilePicture,
      role: user.role,
      runningLevel: user.runningLevel,
      weeklyFrequency: user.weeklyFrequency,
      injuries: user.injuries,
      availableDays: user.availableDays,
      preferredTime: user.preferredTime,
      age: user.age,
      gender: user.gender,
      disciplines: user.disciplines,
      experience: user.experience,
      diplomas: user.diplomas,
      bio: user.bio,
      strengthLevel: user.strengthLevel,
      strengthFrequency: user.strengthFrequency,
      strengthGoal: user.strengthGoal,
      strengthType: user.strengthType,
      vma: user.vma,
      raceIndexes: user.raceIndexes,
      ftp: user.ftp,
      css: user.css,
      fcmax: user.fcmax,
      hasCompletedOnboarding: user.hasCompletedOnboarding,
      toursSeen: user.toursSeen,
      trainCoins: user.trainCoins,
      subscriptionStatus: user.subscriptionStatus,
      subscriptionExpiry: user.subscriptionExpiry,
      createdAt: user.createdAt
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// Marquer une visite guidée (feature tour) comme vue
exports.markTourSeen = async (req, res) => {
  try {
    const { pageId } = req.body;
    if (!pageId || typeof pageId !== 'string') {
      return res.status(400).json({ error: 'pageId requis' });
    }
    const user = await User.findByIdAndUpdate(
      req.user.id,
      { $addToSet: { toursSeen: pageId } },
      { new: true }
    );
    res.json({ toursSeen: user.toursSeen });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// Réinitialiser toutes les visites guidées (pour les rejouer)
exports.resetToursSeen = async (req, res) => {
  try {
    const user = await User.findByIdAndUpdate(
      req.user.id,
      { toursSeen: [] },
      { new: true }
    );
    res.json({ toursSeen: user.toursSeen });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// Changer son mot de passe depuis l'app (l'ancien fait office de preuve d'identité)
exports.changePassword = async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;

    if (!currentPassword || !newPassword) {
      return res.status(400).json({ error: 'Mot de passe actuel et nouveau mot de passe requis' });
    }
    if (newPassword.length < 6) {
      return res.status(400).json({ error: 'Le nouveau mot de passe doit contenir au moins 6 caractères' });
    }

    const user = await User.findById(req.user._id).select('+password');

    // Compte créé via Google ou Apple : il n'y a pas encore de mot de passe à confirmer.
    if (user.password && !(await user.comparePassword(currentPassword))) {
      return res.status(401).json({ error: 'Mot de passe actuel incorrect' });
    }

    user.password = newPassword;
    await user.save();

    res.json({ message: 'Mot de passe modifié' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// Changer son adresse email, confirmée par le mot de passe
exports.changeEmail = async (req, res) => {
  try {
    const { email, password } = req.body;
    const normalized = (email || '').trim().toLowerCase();

    if (!/^\S+@\S+\.\S+$/.test(normalized)) {
      return res.status(400).json({ error: 'Email invalide' });
    }

    const user = await User.findById(req.user._id).select('+password');
    if (user.password && !(await user.comparePassword(password || ''))) {
      return res.status(401).json({ error: 'Mot de passe incorrect' });
    }
    if (normalized === user.email) {
      return res.json({ email: user.email });
    }

    const taken = await User.findOne({ email: normalized, _id: { $ne: user._id } });
    if (taken) {
      return res.status(400).json({ error: 'Cet email est déjà utilisé' });
    }

    user.email = normalized;
    await user.save();

    res.json({ email: user.email });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// Update user profile
exports.updateProfile = async (req, res) => {
  try {
    const allowedFields = [
      'firstName',
      'lastName',
      'phone',
      'runningLevel',
      'weeklyFrequency',
      'injuries',
      'availableDays',
      'preferredTime',
      'age',
      'gender',
      'disciplines',
      'experience',
      'diplomas',
      'bio',
      'strengthLevel',
      'strengthFrequency',
      'strengthGoal',
      'strengthType',
      'height',
      'weight',
      'vma',
      'ftp',
      'css',
      'fcmax',
      'hasCompletedOnboarding'
    ];

    const updates = {};
    allowedFields.forEach(field => {
      if (req.body[field] !== undefined) {
        updates[field] = req.body[field];
      }
    });

    const user = await User.findByIdAndUpdate(
      req.user.id,
      updates,
      { new: true, runValidators: true }
    );

    res.json({
      id: user._id,
      space: await spaceFor(user),
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      phone: user.phone,
      profilePicture: user.profilePicture,
      role: user.role,
      runningLevel: user.runningLevel,
      weeklyFrequency: user.weeklyFrequency,
      injuries: user.injuries,
      availableDays: user.availableDays,
      preferredTime: user.preferredTime,
      age: user.age,
      gender: user.gender,
      disciplines: user.disciplines,
      experience: user.experience,
      diplomas: user.diplomas,
      bio: user.bio,
      strengthLevel: user.strengthLevel,
      strengthFrequency: user.strengthFrequency,
      strengthGoal: user.strengthGoal,
      strengthType: user.strengthType,
      height: user.height,
      weight: user.weight,
      vma: user.vma,
      raceIndexes: user.raceIndexes,
      ftp: user.ftp,
      css: user.css,
      fcmax: user.fcmax,
      hasCompletedOnboarding: user.hasCompletedOnboarding,
      toursSeen: user.toursSeen,
      trainCoins: user.trainCoins,
      subscriptionStatus: user.subscriptionStatus,
      subscriptionExpiry: user.subscriptionExpiry,
      createdAt: user.createdAt
    });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
};

// Upload profile picture
exports.uploadAvatar = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'Aucune image fournie' });
    }

    const user = await User.findById(req.user.id);

    // Delete old avatar from Cloudinary if exists
    if (user.profilePicture) {
      // Extract public_id from URL
      const urlParts = user.profilePicture.split('/');
      const publicIdWithExt = urlParts.slice(-2).join('/');
      const publicId = publicIdWithExt.replace(/\.[^/.]+$/, '');
      try {
        await cloudinary.uploader.destroy(publicId);
      } catch (e) {
        console.error('Could not delete old avatar:', e.message);
      }
    }

    // Upload new avatar to Cloudinary
    const uploadResult = await new Promise((resolve, reject) => {
      const uploadStream = cloudinary.uploader.upload_stream(
        {
          folder: 'trainwise/avatars',
          resource_type: 'image',
          transformation: [
            { width: 400, height: 400, crop: 'fill', gravity: 'face' },
            { quality: 'auto' }
          ]
        },
        (error, result) => {
          if (error) reject(error);
          else resolve(result);
        }
      );
      uploadStream.end(req.file.buffer);
    });

    // Update user with new avatar URL
    user.profilePicture = uploadResult.secure_url;
    await user.save();

    res.json({
      id: user._id,
      space: await spaceFor(user),
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      phone: user.phone,
      profilePicture: user.profilePicture,
      role: user.role,
      runningLevel: user.runningLevel,
      weeklyFrequency: user.weeklyFrequency,
      injuries: user.injuries,
      availableDays: user.availableDays,
      preferredTime: user.preferredTime,
      age: user.age,
      gender: user.gender,
      disciplines: user.disciplines,
      experience: user.experience,
      diplomas: user.diplomas,
      bio: user.bio,
      createdAt: user.createdAt
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// Delete profile picture
exports.deleteAvatar = async (req, res) => {
  try {
    const user = await User.findById(req.user.id);

    if (user.profilePicture) {
      // Extract public_id from URL (format: runiq/avatars/filename)
      const urlParts = user.profilePicture.split('/');
      const publicIdWithExt = urlParts.slice(-2).join('/');
      const publicId = publicIdWithExt.replace(/\.[^/.]+$/, '');
      try {
        await cloudinary.uploader.destroy(publicId);
      } catch (e) {
        console.error('Could not delete avatar:', e.message);
      }
    }

    user.profilePicture = null;
    await user.save();

    res.json({
      id: user._id,
      space: await spaceFor(user),
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      phone: user.phone,
      profilePicture: user.profilePicture,
      role: user.role,
      runningLevel: user.runningLevel,
      weeklyFrequency: user.weeklyFrequency,
      injuries: user.injuries,
      availableDays: user.availableDays,
      preferredTime: user.preferredTime,
      age: user.age,
      gender: user.gender,
      disciplines: user.disciplines,
      experience: user.experience,
      diplomas: user.diplomas,
      bio: user.bio,
      createdAt: user.createdAt
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// Forgot password
exports.forgotPassword = async (req, res) => {
  try {
    const { email } = req.body;
    const user = await User.findOne({ email });

    if (!user) {
      return res.status(200).json({ message: 'Si cet email est enregistré, vous recevrez un lien de réinitialisation.' });
    }

    const token = crypto.randomBytes(32).toString('hex');
    const hashedToken = crypto.createHash('sha256').update(token).digest('hex');

    user.passwordResetToken = hashedToken;
    user.passwordResetExpires = Date.now() + 30 * 60 * 1000;
    await user.save({ validateBeforeSave: false });

    const resetUrl = `${process.env.FRONTEND_URL}/reset-password/${token}`;

    try {
      await emailService.sendPasswordResetEmail(user.email, resetUrl);
    } catch (emailError) {
      user.passwordResetToken = undefined;
      user.passwordResetExpires = undefined;
      await user.save({ validateBeforeSave: false });
      return res.status(500).json({ error: "Erreur lors de l'envoi de l'email. Veuillez réessayer." });
    }

    res.status(200).json({ message: 'Si cet email est enregistré, vous recevrez un lien de réinitialisation.' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// Delete account (RGPD — droit à l'effacement, Article 17)
exports.deleteAccount = async (req, res) => {
  try {
    const userId = req.user._id;

    // Supprimer l'avatar Cloudinary si présent
    const user = await User.findById(userId);
    if (user?.profilePicture) {
      try {
        const urlParts = user.profilePicture.split('/');
        const publicId = urlParts.slice(-2).join('/').replace(/\.[^/.]+$/, '');
        await cloudinary.uploader.destroy(publicId);
      } catch (e) { /* ignore */ }
    }

    // Supprimer toutes les données liées à cet utilisateur
    const Run            = require('../models/run.model');
    const PlannedRun     = require('../models/plannedRun.model');
    const StrengthSession = require('../models/strengthSession.model');
    const OtherActivity  = require('../models/otherActivity.model');
    const Conversation   = require('../models/conversation.model');
    const Message        = require('../models/message.model');
    const Notification   = require('../models/notification.model');
    const Friendship     = require('../models/friendship.model');
    const CoachAthlete   = require('../models/coachAthlete.model');
    const Competition    = require('../models/competition.model');
    const SessionTemplate = require('../models/sessionTemplate.model');
    const Exercise       = require('../models/exercise.model');
    const BetaFeedback   = require('../models/betaFeedback.model');
    const ReengagementLog = require('../models/reengagementLog.model');

    await Promise.all([
      Run.deleteMany({ user: userId }),
      PlannedRun.deleteMany({ user: userId }),
      StrengthSession.deleteMany({ user: userId }),
      OtherActivity.deleteMany({ user: userId }),
      Notification.deleteMany({ $or: [{ user: userId }, { sender: userId }] }),
      Friendship.deleteMany({ $or: [{ requester: userId }, { recipient: userId }] }),
      CoachAthlete.deleteMany({ $or: [{ coach: userId }, { athlete: userId }] }),
      Message.deleteMany({ sender: userId }),
      Conversation.updateMany(
        { participants: userId },
        { $pull: { participants: userId } }
      ),
      Competition.deleteMany({ user: userId }),
      SessionTemplate.deleteMany({ coach: userId }),
      Exercise.deleteMany({ createdBy: userId }),
      BetaFeedback.deleteMany({ user: userId }),
      ReengagementLog.deleteMany({ recipient: userId }),
    ]);

    await User.findByIdAndDelete(userId);

    res.json({ message: 'Compte et toutes les données associées supprimés.' });
  } catch (error) {
    res.status(500).json({ error: 'Erreur lors de la suppression du compte.' });
  }
};

// Reset password
exports.resetPassword = async (req, res) => {
  try {
    const { token } = req.params;
    const { password } = req.body;

    const hashedToken = crypto.createHash('sha256').update(token).digest('hex');

    const user = await User.findOne({
      passwordResetToken: hashedToken,
      passwordResetExpires: { $gt: Date.now() }
    }).select('+passwordResetToken +passwordResetExpires');

    if (!user) {
      return res.status(400).json({ error: 'Lien de réinitialisation invalide ou expiré.' });
    }

    user.password = password;
    user.passwordResetToken = undefined;
    user.passwordResetExpires = undefined;
    await user.save();

    res.status(200).json({ message: 'Mot de passe réinitialisé avec succès.' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

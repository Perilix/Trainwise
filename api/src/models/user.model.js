const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const userSchema = new mongoose.Schema({
  email: {
    type: String,
    required: [true, 'Email requis'],
    unique: true,
    lowercase: true,
    trim: true,
    match: [/^\S+@\S+\.\S+$/, 'Email invalide']
  },
  password: {
    type: String,
    // Facultatif pour les comptes créés via Google ou Apple (aucun mot de passe).
    required: [function () { return !this.googleId && !this.appleId; }, 'Mot de passe requis'],
    minlength: [6, 'Le mot de passe doit contenir au moins 6 caractères'],
    select: false
  },
  firstName: {
    type: String,
    required: [true, 'Prénom requis'],
    trim: true
  },
  lastName: {
    type: String,
    required: [true, 'Nom requis'],
    trim: true
  },
  phone: {
    type: String,
    trim: true
  },
  // Identifiants des fournisseurs de connexion sociale (`sub` du jeton d'identité).
  googleId: {
    type: String,
    default: undefined,
    index: { unique: true, sparse: true }
  },
  appleId: {
    type: String,
    default: undefined,
    index: { unique: true, sparse: true }
  },
  profilePicture: {
    type: String,
    default: null
  },
  role: {
    type: String,
    enum: ['user', 'admin', 'coach'],
    default: 'user'
  },
  // Espace (club, structure) auquel le compte est rattaché depuis le back-office.
  // Un athlète sans rattachement hérite de celui de son coach.
  space: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Space',
    default: null
  },
  // Demande de compte coach faite à l'inscription. Le rôle reste 'user' :
  // c'est un admin qui passe le compte en coach après vérification.
  coachRequestedAt: {
    type: Date,
    default: null
  },
  // Adresse confirmée par le code à 6 chiffres envoyé à l'inscription. Absent
  // sur les comptes d'avant cette vérification : ils sont tenus pour confirmés.
  // Seul `false` bloque.
  emailVerified: { type: Boolean },
  emailVerificationCode: { type: String, select: false },
  emailVerificationExpires: { type: Date, select: false },
  emailVerificationAttempts: { type: Number, default: 0, select: false },
  emailVerificationSentAt: { type: Date, select: false },
  // Origine de l'inscription (adresse IP, chaîne de relais, navigateur ou app),
  // visible dans le back-office uniquement : sert à comprendre un abus.
  signupIp: { type: String, default: null, select: false },
  signupIpChain: { type: String, default: null, select: false },
  signupUserAgent: { type: String, default: null, select: false },
  signupLanguage: { type: String, default: null, select: false },
  signupCountry: { type: String, default: null, select: false },
  // Dernière connexion par mot de passe, Google ou Apple.
  lastLoginAt: { type: Date, default: null, select: false },
  lastLoginIp: { type: String, default: null, select: false },
  // Code d'invitation pour les coachs
  coachInviteCode: {
    type: String,
    unique: true,
    sparse: true
    // pas de default: null — le champ doit être absent (undefined) pour que l'index sparse l'ignore
  },
  // Profil coureur
  runningLevel: {
    type: String,
    enum: ['debutant', 'intermediaire', 'confirme', 'expert'],
    default: null
  },
  weeklyFrequency: {
    type: Number,
    min: 1,
    max: 14,
    default: null
  },
  injuries: {
    type: String,
    trim: true
  },
  // Disponibilités d'entraînement
  availableDays: {
    type: [String],
    enum: ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'],
    default: []
  },
  preferredTime: {
    type: String,
    enum: ['matin', 'midi', 'soir', 'flexible'],
    default: 'flexible'
  },
  age: {
    type: Number,
    min: 1,
    max: 120,
    default: null
  },
  gender: {
    type: String,
    enum: ['homme', 'femme', 'autre'],
    default: null
  },
  // Profil coach
  disciplines: {
    type: [String],
    default: []
  },
  experience: {
    type: Number,
    default: null
  },
  diplomas: {
    type: [String],
    default: []
  },
  bio: {
    type: String,
    trim: true,
    default: ''
  },
  // Données physiques running
  height: {
    type: Number,
    min: 100,
    max: 250,
    default: null
  },
  weight: {
    type: Number,
    min: 30,
    max: 300,
    default: null
  },
  // Indices de course du calcul d'allure du club, de 0 à 6, posés par le coach.
  raceIndexes: {
    k5: { type: Number, min: 0, max: 6, default: null },
    k10: { type: Number, min: 0, max: 6, default: null },
    half: { type: Number, min: 0, max: 6, default: null },
    marathon: { type: Number, min: 0, max: 6, default: null }
  },
  vma: {
    type: Number,
    min: 8,
    max: 30,
    default: null
  },
  // Vélo : puissance seuil fonctionnelle, en watts
  ftp: {
    type: Number,
    min: 50,
    max: 600,
    default: null
  },
  // Natation : allure seuil (Critical Swim Speed), en secondes pour 100 m
  css: {
    type: Number,
    min: 50,
    max: 300,
    default: null
  },
  fcmax: {
    type: Number,
    min: 100,
    max: 220,
    default: null
  },
  // Onboarding
  hasCompletedOnboarding: {
    type: Boolean,
    default: false
  },
  // Visites guidées (feature tours) déjà vues, par pageId
  toursSeen: {
    type: [String],
    default: []
  },
  // TrainCoins & abonnement
  trainCoins: {
    type: Number,
    default: 10,
    min: 0
  },
  subscriptionStatus: {
    type: String,
    enum: ['free', 'pro'],
    default: 'free'
  },
  subscriptionExpiry: {
    type: Date,
    default: null
  },
  revenueCatUserId: {
    type: String,
    default: null
  },
  // Abonnement du coach à Trainwise (Stripe). C'est le webhook signé qui écrit
  // ces champs : l'application ne fait que les lire.
  coachBilling: {
    customerId: { type: String, default: null },
    subscriptionId: { type: String, default: null },
    planId: { type: String, default: 'decouverte' },
    cycle: { type: String, enum: ['monthly', 'yearly'], default: 'monthly' },
    status: {
      type: String,
      enum: ['active', 'trialing', 'past_due', 'canceled', 'incomplete'],
      default: 'active'
    },
    currentPeriodEnd: { type: Date, default: null },
    cancelAtPeriodEnd: { type: Boolean, default: false }
  },
  // Seuils d'alerte du coach : à partir de quand un athlète passe en orange
  // puis en rouge. Les valeurs par défaut sont celles du calcul historique.
  coachAlertRules: {
    inactivityOrange: { type: Number, default: 7, min: 1, max: 60 },
    inactivityRed: { type: Number, default: 14, min: 1, max: 90 },
    skippedOrange: { type: Number, default: 1, min: 1, max: 20 },
    skippedRed: { type: Number, default: 3, min: 1, max: 30 },
    feelingOrange: { type: Number, default: 7, min: 1, max: 10 },
    feelingRed: { type: Number, default: 4, min: 1, max: 10 },
    volumeDropEnabled: { type: Boolean, default: true },
    volumeDropPercent: { type: Number, default: 50, min: 10, max: 90 }
  },
  // Alerte « Ressentis reçus » : prévenir le coach quand un athlète a donné
  // `threshold` ressentis depuis la dernière alerte (compteur sur CoachAthlete).
  coachFeelingAlert: {
    enabled: { type: Boolean, default: false },
    threshold: { type: Number, default: 5, min: 1, max: 50 }
  },
  // Profil muscu
  strengthLevel: {
    type: String,
    enum: ['debutant', 'intermediaire', 'confirme'],
    default: null
  },
  strengthFrequency: {
    type: Number,
    min: 0,
    max: 14,
    default: null
  },
  strengthGoal: {
    type: String,
    enum: ['force', 'hypertrophie', 'endurance_musculaire', 'remise_en_forme', 'fonctionnel', 'calisthenie', 'renfo_sport'],
    default: null
  },
  strengthType: {
    type: String,
    enum: ['poids_libres', 'machines', 'bodyweight', 'crossfit', 'mixte'],
    default: null
  },
  // Vélo : terrains pratiqués et sorties par semaine (mise en route)
  cyclingTypes: {
    type: [{ type: String, enum: ['route', 'gravel', 'vtt', 'home_trainer'] }],
    default: []
  },
  cyclingFrequency: {
    type: Number,
    min: 0,
    max: 14,
    default: null
  },
  // Natation : où l'athlète nage et séances par semaine (mise en route)
  swimmingPlaces: {
    type: [{ type: String, enum: ['bassin_25', 'bassin_50', 'eau_libre'] }],
    default: []
  },
  swimmingFrequency: {
    type: Number,
    min: 0,
    max: 14,
    default: null
  },
  // Intégration Strava
  strava: {
    athleteId: {
      type: Number,
      default: null
    },
    accessToken: {
      type: String,
      select: false
    },
    refreshToken: {
      type: String,
      select: false
    },
    expiresAt: {
      type: Number,
      default: null
    },
    connectedAt: {
      type: Date,
      default: null
    },
    // Import initial déclenché à la connexion du compte Strava.
    initialImport: {
      status: {
        type: String,
        enum: ['running', 'done', 'partial', 'error'],
        default: null
      },
      imported: { type: Number, default: 0 },
      skipped: { type: Number, default: 0 },
      startedAt: { type: Date, default: null },
      finishedAt: { type: Date, default: null },
      error: { type: String, default: null }
    }
  },
  // Intégration Intervals.icu : Trainwise y envoie les séances planifiées, Intervals
  // les pousse sur la montre de l'athlète (voir services/intervalsSync.service.js).
  intervals: {
    athleteId: { type: String, default: null },
    athleteName: { type: String, default: null },
    accessToken: { type: String, select: false },
    connectedAt: { type: Date, default: null },
    lastSyncAt: { type: Date, default: null },
    lastError: { type: String, default: null },
    // Jeton refusé par Intervals (pas de renouvellement possible) : l'athlète doit relier son compte.
    needsReconnect: { type: Boolean, default: false },
    // Ce qui a déjà été envoyé, pour ne renvoyer que ce qui change et retirer ce qui disparaît.
    pushed: {
      type: [{ _id: false, plannedId: String, day: String, hash: String }],
      select: false,
      default: undefined
    }
  },
  // Liaison directe Garmin Connect : séances envoyées sur la montre, sorties reçues
  // (voir services/garmin.service.js et garminActivity.service.js).
  garmin: {
    userId: { type: String, default: null }, // identifiant Garmin de l'athlète
    accessToken: { type: String, select: false },
    refreshToken: { type: String, select: false },
    expiresAt: { type: Number, default: null }, // secondes Unix, marge déduite
    refreshExpiresAt: { type: Number, default: null },
    // Droits accordés par l'athlète : WORKOUT_IMPORT (séances), ACTIVITY_EXPORT (sorties).
    permissions: { type: [String], default: undefined },
    connectedAt: { type: Date, default: null },
    lastSyncAt: { type: Date, default: null },
    lastError: { type: String, default: null },
    needsReconnect: { type: Boolean, default: false },
    ownerId: { type: Number, default: null }, // propriétaire des séances côté Garmin, exigé pour les modifier
    // Sorties Strava vues avant leur double Garmin (voir handleGarminTwin, strava.controller.js).
    stravaTwins: { type: [{ _id: false, id: Number, kind: String, start: Date }], select: false, default: undefined },
    // Autorisation en cours (PKCE) : le vérificateur attend le retour de Garmin.
    pending: { type: mongoose.Schema.Types.Mixed, select: false, default: undefined },
    // Ce qui a déjà été envoyé, pour ne renvoyer que ce qui change et retirer ce qui disparaît.
    pushed: {
      type: [{ _id: false, plannedId: String, day: String, hash: String, workoutId: Number, scheduleId: Number, failed: Boolean }],
      select: false,
      default: undefined
    }
  },
  // Push notifications
  pushToken: {
    type: String,
    default: null
  },
  pushPlatform: {
    type: String,
    enum: ['ios', 'android', 'web'],
    default: null
  },
  // Dernière activité (run ou séance muscu) — mise à jour à chaque enregistrement
  lastActivityAt: {
    type: Date,
    default: null
  },
  // Préférences de relances automatiques (opt-out par type)
  notificationPreferences: {
    reengagement: { type: Boolean, default: true }, // inactif depuis X jours
    streak:       { type: Boolean, default: true }, // streak en danger
    weeklyRecap:  { type: Boolean, default: true }, // récap hebdo
    onboarding:   { type: Boolean, default: true }  // inscrit mais jamais de séance
  },
  // Suivi anti-spam des relances automatiques
  reengagement: {
    lastSentAt: { type: Date, default: null },   // dernière relance, tous types confondus
    lastType:   { type: String, default: null }  // 'inactive' | 'streak' | 'recap' | 'onboarding'
  },
  passwordResetToken: { type: String, select: false },
  passwordResetExpires: { type: Date, select: false },
  createdAt: {
    type: Date,
    default: Date.now
  }
});

// Hash password before saving
userSchema.pre('save', async function() {
  if (!this.isModified('password')) {
    return;
  }
  const salt = await bcrypt.genSalt(10);
  this.password = await bcrypt.hash(this.password, salt);
});

// Compare password method
userSchema.methods.comparePassword = async function(candidatePassword) {
  return await bcrypt.compare(candidatePassword, this.password);
};

// Index pour le ciblage des relances automatiques (cron de ré-engagement)
userSchema.index({ lastActivityAt: 1 });
userSchema.index({ 'garmin.userId': 1 }, { sparse: true });

module.exports = mongoose.model('User', userSchema);

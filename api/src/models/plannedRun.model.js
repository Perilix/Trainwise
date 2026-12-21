const mongoose = require('mongoose');
const { sportBlockSchema } = require('./sportBlock.schema');

// Champs d'une étape running (réutilisés pour les blocs de 1er niveau ET les
// enfants d'un bloc « Répéter » multi-étapes via `children`).
const runBlockStepFields = {
  role: { type: String, enum: ['warmup', 'main', 'cooldown'], default: 'main' },
  mode: { type: String, enum: ['distance', 'duration'], default: 'distance' },
  distance: { type: Number, default: null }, // km, si mode='distance'
  duration: { type: Number, default: null }, // minutes, si mode='duration'
  // Haut de la fourchette (« entre 1 h et 1 h 30 ») : `duration` est alors le bas. Null = durée fixe.
  durationMax: { type: Number, default: null },
  pace: { type: String, default: null }, // "mm:ss" /km — valeur finale affichée à l'athlète
  // Allure prévue par le coach, gardée quand la forme du jour a décalé `pace`.
  basePace: { type: String, default: null },
  repetitions: { type: Number, default: 1, min: 1 },
  description: { type: String, default: '' },
  recoveryMode: { type: String, enum: ['distance', 'duration', null], default: null },
  recoveryDistance: { type: Number, default: null }, // km
  recoveryDuration: { type: String, default: null }, // texte libre, ex: "1min30"
  recoveryPace: { type: String, default: null }, // "mm:ss" /km, optionnel
  recoveryDescription: { type: String, default: '' },
  // Pas de récup après la dernière répétition du bloc (« 8 × 400 m R1′ » : rien après le 8ᵉ).
  skipLastRecovery: { type: Boolean, default: false },
  order: { type: Number, default: 0 },
  paceSource: {
    mode: { type: String, enum: ['absolute', 'vmaPercent', 'zone', null], default: null },
    zone: { type: String, default: null },
    vmaPercent: { type: Number, default: null },
    index: { type: String, default: null },
    resolvedFromVma: { type: Number, default: null },
    overridden: { type: Boolean, default: false }
  },
  recoveryPaceSource: {
    mode: { type: String, enum: ['absolute', 'vmaPercent', 'zone', null], default: null },
    zone: { type: String, default: null },
    vmaPercent: { type: Number, default: null },
    resolvedFromVma: { type: Number, default: null },
    overridden: { type: Boolean, default: false }
  }
};

const plannedRunSchema = new mongoose.Schema({
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  date: {
    type: Date,
    required: true
  },
  // Type d'activité : running (défaut pour backward compat), strength, ou
  // bike / swim — programmés simplement (titre, consignes, distance, durée)
  // et rapprochés de l'activité Strava du jour (OtherActivity).
  activityType: {
    type: String,
    enum: ['running', 'strength', 'bike', 'swim'],
    default: 'running'
  },
  sessionType: {
    type: String,
    enum: [
      // Running types
      'endurance', 'fractionne', 'tempo', 'recuperation', 'sortie_longue', 'cotes', 'fartlek',
      // Strength types
      'upper_body', 'lower_body', 'full_body', 'push', 'pull', 'legs', 'core', 'hiit',
      // Vélo et natation : un seul type chacun pour l'instant
      'bike', 'swim'
    ],
    required: true
  },
  targetDistance: {
    type: Number, // en km
    default: null
  },
  targetDuration: {
    type: Number, // en minutes
    default: null
  },
  targetPace: {
    type: String, // format "5:30"
    default: null
  },
  // Titre court de la séance (ex: "Fractionné court 8×400m")
  title: {
    type: String,
    trim: true,
    default: null
  },
  description: {
    type: String, // conseils IA pour la séance
    trim: true
  },
  warmup: {
    type: String, // description échauffement
    trim: true
  },
  mainWorkout: {
    type: String, // description corps de séance
    trim: true
  },
  cooldown: {
    type: String, // description retour au calme
    trim: true
  },

  // Champs spécifiques musculation (pour séances planifiées)
  strengthPlan: {
    exercises: [{
      exercise: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Exercise'
      },
      targetSets: Number,
      targetReps: String, // "8-12" format
      targetWeight: Number, // kg (optionnel)
      targetRest: String,  // texte libre (ex: "60s", "1min30", "2 min")
      notes: String
    }],
    // Bloc Circuit — exos répétés en boucle (HIIT, condition physique)
    circuit: {
      name: String,
      rounds: { type: Number, default: 3 },
      restBetweenRounds: { type: Number, default: 60 }, // secondes
      exercises: [{
        exercise: { type: mongoose.Schema.Types.ObjectId, ref: 'Exercise' },
        targetSets: Number,
        targetReps: String,
        targetWeight: Number,
        targetRest: String,
        notes: String
      }]
    },
    // Bloc Super-set — paires d'exos enchaînés sans repos
    superset: {
      name: String,
      sets: { type: Number, default: 4 },
      restBetweenSets: { type: Number, default: 90 }, // secondes
      pairs: [{
        a: {
          exercise: { type: mongoose.Schema.Types.ObjectId, ref: 'Exercise' },
          targetSets: Number,
          targetReps: String,
          targetWeight: Number,
          targetRest: String,
          notes: String
        },
        b: {
          exercise: { type: mongoose.Schema.Types.ObjectId, ref: 'Exercise' },
          targetSets: Number,
          targetReps: String,
          targetWeight: Number,
          targetRest: String,
          notes: String
        }
      }]
    },
    estimatedDuration: Number // minutes
  },

  // Blocs running structurés (échauffement, corps de séance répétés, retour au calme).
  // Un bloc peut être un groupe « Répéter » multi-étapes via `children`.
  runBlocks: [{
    ...runBlockStepFields,
    // Étapes enfants d'un bloc « Répéter » (ex: 3×(400/500/600/500/400)).
    // Si non vide, le bloc est un groupe : ces étapes sont répétées `repetitions` fois.
    children: { type: [runBlockStepFields], default: undefined }
  }],

  // Vélo / natation : blocs structurés (intensité relative, voir sportBlock.schema.js)
  sportBlocks: { type: [sportBlockSchema], default: undefined },
  pool: { type: String, enum: ['25', '50', 'open', null], default: null },
  // Références de l'athlète figées à l'assignation : les watts et les allures affichés
  // ne bougent pas si sa FTP ou sa CSS change après coup.
  reference: {
    ftp: { type: Number, default: null }, // watts
    css: { type: Number, default: null }  // secondes / 100 m
  },

  // Référence vers le template d'origine (si la séance a été créée depuis la bibliothèque)
  templateRef: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'SessionTemplate',
    default: null
  },

  // Séance issue d'une prépa programmée par le coach. `assignment` est commun à
  // toutes les séances d'une même programmation ; `label` (A, B…) et `name`
  // permettent à l'athlète de distinguer deux prépas menées en parallèle.
  prepa: {
    ref: { type: mongoose.Schema.Types.ObjectId, ref: 'Prepa', default: null },
    assignment: { type: mongoose.Schema.Types.ObjectId, default: null },
    name: { type: String, default: null },
    label: { type: String, default: null },
    color: { type: String, default: null },
    week: { type: Number, default: null },
    weekType: { type: String, default: null }
  },

  status: {
    type: String,
    enum: ['planned', 'completed', 'skipped'],
    default: 'planned'
  },
  // true si la séance a été marquée sautée automatiquement par le job quotidien
  // (date passée sans activité). Un import tardif peut encore la matcher.
  autoSkipped: {
    type: Boolean,
    default: false
  },
  // Forme du jour, déclarée par l'athlète avant la séance : fatigue de −2 (très
  // fatigué) à +2 (très en forme) et type de semaine qu'il vit réellement.
  // Décale les allures des blocs principaux (services/clubPace.js).
  context: {
    fatigue: { type: Number, min: -2, max: 2, default: null },
    weekType: { type: String, default: null },
    updatedAt: { type: Date, default: null }
  },
  // Deux prépas proposaient une séance ce jour-là et l'athlète a fait l'autre :
  // celle-ci est classée sans compter comme une séance sautée.
  notChosen: {
    type: Boolean,
    default: false
  },
  linkedRun: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Run',
    default: null
  },
  linkedStrengthSession: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'StrengthSession',
    default: null
  },
  // Vélo / natation : l'activité Strava qui a réalisé la séance
  linkedOtherActivity: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'OtherActivity',
    default: null
  },
  weekNumber: {
    type: Number // numéro de semaine dans le plan
  },
  feeling: {
    type: Number,
    min: 1,
    max: 10,
    default: null
  },
  // Difficulté attendue, posé par le coach : l'athlète sait avant de partir
  // ce qu'il doit ressentir en rentrant, et la compare à son propre ressenti.
  expectedFeeling: {
    type: Number,
    min: 1,
    max: 10,
    default: null
  },
  generatedBy: {
    type: String,
    enum: ['ai', 'manual', 'coach'],
    default: 'ai'
  },
  // Qui a créé cette séance (null = l'athlète lui-même)
  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  }
}, {
  timestamps: true
});

// Index pour récupérer efficacement les séances d'un utilisateur
plannedRunSchema.index({ user: 1, date: 1 });
plannedRunSchema.index({ user: 1, status: 1 });
plannedRunSchema.index({ user: 1, 'prepa.assignment': 1 });

// ──────────────── Synchronisation des montres (Intervals.icu, Garmin) ────────────────
// Les séances sont écrites depuis une dizaine d'endroits (coach, prépas, modèles, IA,
// suppression groupée, fusion avec une sortie…). Plutôt que de prévenir Intervals à
// chacun, toute écriture signale ici l'athlète concerné ; le service regroupe les
// signaux et réconcilie son calendrier. Sans identifiants Intervals, rien ne se passe.
// La liaison directe Garmin reçoit les mêmes signaux (services/garmin.service.js).
const intervals = () => require('../services/intervalsSync.service');
const garmin = () => require('../services/garmin.service');
const notifyIntervals = (userIds) => {
  try {
    const services = [intervals(), garmin()];
    [].concat(userIds || []).forEach((id) => id && services.forEach((service) => service.schedule(id)));
  } catch (error) {
    console.error('[Montres] signal:', error.message);
  }
};

plannedRunSchema.post('save', (doc) => notifyIntervals(doc.user));
plannedRunSchema.post('insertMany', (docs) => notifyIntervals([...new Set((docs || []).map((doc) => String(doc.user)))]));
plannedRunSchema.post('deleteOne', { document: true, query: false }, (doc) => notifyIntervals(doc.user));

// Écritures par requête : les documents touchés ne sont pas connus après coup (ils
// peuvent avoir été supprimés), on relève donc leurs athlètes juste avant.
const QUERY_WRITES = ['updateOne', 'updateMany', 'findOneAndUpdate', 'findOneAndDelete', 'findOneAndReplace', 'replaceOne', 'deleteOne', 'deleteMany'];
plannedRunSchema.pre(QUERY_WRITES, { document: false, query: true }, async function () {
  try {
    if (!intervals().isConfigured() && !garmin().isConfigured()) return;
    this._intervalsUsers = await this.model.distinct('user', this.getFilter());
  } catch (error) {
    console.error('[Intervals] signal:', error.message);
  }
});
plannedRunSchema.post(QUERY_WRITES, { document: false, query: true }, function () {
  notifyIntervals(this._intervalsUsers);
});

module.exports = mongoose.model('PlannedRun', plannedRunSchema);

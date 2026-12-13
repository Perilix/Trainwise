const mongoose = require('mongoose');

const competitionSchema = new mongoose.Schema({
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  name: {
    type: String,
    required: true,
    trim: true
  },
  date: {
    type: Date,
    required: true
  },
  discipline: {
    type: String,
    enum: [
      // Course sur route
      '5km', '10km', 'semi_marathon', 'marathon',
      // Trail / montagne
      'trail', 'ultra',
      // Cross-training / fitness racing
      'hyrox', 'crossfit', 'obstacle_race',
      // Athlétisme
      'cross_country', 'piste',
      // Autres sports d'endurance
      'velo', 'natation', 'triathlon',
      // Fallback
      'autre'
    ],
    required: true
  },
  // Distance en km (utile pour trail/ultra/autre où la distance n'est pas implicite)
  distance: {
    type: Number,
    min: 0,
    default: null
  },
  // Dénivelé positif en m (utile trail/ultra)
  elevationGain: {
    type: Number,
    min: 0,
    default: null
  },
  // Temps cible "HH:MM:SS" ou "MM:SS"
  targetTime: {
    type: String,
    default: null,
    trim: true
  },
  // Priorité de l'objectif dans la saison
  priority: {
    type: String,
    enum: ['A', 'B', 'C'],
    default: 'B'
  },
  location: {
    type: String,
    trim: true,
    default: ''
  },
  notes: {
    type: String,
    trim: true,
    default: ''
  },
  status: {
    type: String,
    enum: ['upcoming', 'completed', 'cancelled'],
    default: 'upcoming'
  },
  // Résultat (rempli après la course)
  result: {
    finishTime: { type: String, default: null, trim: true },
    position: { type: Number, default: null, min: 1 },
    notes: { type: String, default: '', trim: true },
    linkedRun: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Run',
      default: null
    }
  }
}, {
  timestamps: true
});

competitionSchema.index({ user: 1, date: 1 });
competitionSchema.index({ user: 1, status: 1, date: 1 });

module.exports = mongoose.model('Competition', competitionSchema);

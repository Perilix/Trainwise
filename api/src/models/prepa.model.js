const mongoose = require('mongoose');
const { WEEK_TYPES, PREPA_COLORS } = require('../constants/weekTypes');

// Une séance posée dans la semaine : un jour (0 = lundi … 6 = dimanche) et la
// séance type à y programmer. La prépa garde une référence, pas une copie :
// corriger la séance dans la bibliothèque corrige toutes les prépas qui s'en servent.
const prepaSessionSchema = new mongoose.Schema({
  day: { type: Number, min: 0, max: 6, required: true },
  template: { type: mongoose.Schema.Types.ObjectId, ref: 'SessionTemplate', required: true }
}, { _id: false });

const prepaWeekSchema = new mongoose.Schema({
  type: { type: String, enum: [...WEEK_TYPES, null], default: null },
  sessions: { type: [prepaSessionSchema], default: [] }
}, { _id: false });

// Une prépa : un plan sur plusieurs semaines, que le coach programme d'un coup
// dans le planning d'un athlète à partir d'une date de début.
const prepaSchema = new mongoose.Schema({
  coach: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  name: { type: String, required: [true, 'Nom de la prépa requis'], trim: true, maxlength: 80 },
  description: { type: String, trim: true, default: '', maxlength: 500 },
  // Couleur des séances de cette prépa dans le planning de l'athlète.
  color: { type: String, enum: PREPA_COLORS, default: 'bleu' },
  weeks: {
    type: [prepaWeekSchema],
    default: [],
    validate: [(weeks) => weeks.length <= 52, 'Une prépa ne dépasse pas 52 semaines']
  },
  usageCount: { type: Number, default: 0 },
  lastUsedAt: { type: Date, default: null }
}, { timestamps: true });

module.exports = mongoose.model('Prepa', prepaSchema);

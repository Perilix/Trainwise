const mongoose = require('mongoose');

// Groupe d'athlètes d'un coach — le back-office les compte, et en retire un athlète à la fin d'un suivi.
const coachGroupSchema = new mongoose.Schema({
  coach: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  name: { type: String, trim: true },
  race: {
    name: { type: String, default: null },
    date: { type: Date, default: null }
  },
  color: { type: String, default: 'bleu' },
  athletes: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
  conversation: { type: mongoose.Schema.Types.ObjectId, default: null }
}, { timestamps: true });

module.exports = mongoose.model('CoachGroup', coachGroupSchema);

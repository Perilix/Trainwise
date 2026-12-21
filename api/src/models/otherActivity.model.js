const mongoose = require('mongoose');

// Activité (Strava ou Garmin) d'un sport que Trainwise ne programme pas (vélo, natation, ski…).
// Simple miroir pour que l'athlète et son coach la voient dans le planning :
// les chiffres clés et, surtout, la description saisie sur Strava.
// La course et la muscu ont leurs propres modèles (Run, StrengthSession).
const otherActivitySchema = new mongoose.Schema({
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  // Une activité vient de Strava ou directement de Garmin Connect : l'un des deux
  // identifiants est renseigné, jamais les deux.
  stravaActivityId: { type: Number },
  garminActivityId: { type: Number },
  sportType: { type: String, required: true }, // sport_type Strava : Ride, Swim, GravelRide…
  name: { type: String, trim: true },
  description: { type: String, trim: true, default: '' },

  date: { type: Date, required: true },
  // Heure locale de l'athlète (« 2026-10-28T07:45:00Z » à lire tel quel) :
  // c'est elle qui fixe le jour dans le calendrier, pas l'heure UTC.
  startDateLocal: { type: String, default: null },

  movingTime: { type: Number, default: null }, // secondes
  elapsedTime: { type: Number, default: null }, // secondes
  distance: { type: Number, default: null }, // km
  elevationGain: { type: Number, default: null }, // m
  averageSpeed: { type: Number, default: null }, // m/s
  averageHeartRate: { type: Number, default: null },
  maxHeartRate: { type: Number, default: null },
  averageWatts: { type: Number, default: null },
  calories: { type: Number, default: null }
}, {
  timestamps: true
});

// Unicité par source. Les index sont partiels (et nommés) : sans cela, deux activités
// Garmin sans identifiant Strava se marcheraient dessus. L'ancien index non partiel
// est retiré au démarrage (voir index.js).
otherActivitySchema.index({ user: 1, stravaActivityId: 1 }, { unique: true, name: 'user_strava_activity', partialFilterExpression: { stravaActivityId: { $type: 'number' } } });
otherActivitySchema.index({ user: 1, garminActivityId: 1 }, { unique: true, name: 'user_garmin_activity', partialFilterExpression: { garminActivityId: { $type: 'number' } } });
otherActivitySchema.index({ user: 1, date: -1 });

module.exports = mongoose.model('OtherActivity', otherActivitySchema);

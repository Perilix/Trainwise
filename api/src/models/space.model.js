const mongoose = require('mongoose');

// Un « espace » regroupe un club ou une structure : son identité (nom, couleur)
// et les fonctionnalités qu'on lui réserve. On y rattache des coachs depuis le
// back-office ; leurs athlètes en font partie sans rien faire (voir
// services/space.service.js). Un compte sans espace voit l'application standard.
const spaceSchema = new mongoose.Schema(
  {
    name: { type: String, required: [true, 'Nom requis'], trim: true, maxlength: 60 },
    // Identifiant stable, lisible dans une adresse : « bordeaux-athle ».
    slug: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      match: [/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Identifiant invalide']
    },
    // Couleur de l'espace, posée sur ses fonctionnalités réservées.
    color: {
      type: String,
      default: '#7B1E3A',
      match: [/^#[0-9a-fA-F]{6}$/, 'Couleur invalide (format #RRGGBB)']
    },
    // Clés des fonctionnalités ouvertes à l'espace : « prepas », « forme-du-jour »…
    features: { type: [String], default: [] },
    // Un espace coupé redevient invisible pour ses membres, sans rien perdre.
    active: { type: Boolean, default: true },
    // Mémo interne, jamais envoyé aux applications.
    notes: { type: String, default: '', maxlength: 2000 }
  },
  { timestamps: true }
);

module.exports = mongoose.model('Space', spaceSchema);

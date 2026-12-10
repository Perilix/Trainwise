// Fonctionnalités qu'on peut ouvrir à un espace. La clé est celle que lisent
// l'API et les applications ; elle ne change plus une fois en service.
// Une clé absente d'ici se saisit quand même à la main sur la fiche de l'espace.
const SPACE_FEATURES = [
  { key: 'prepas', label: 'Bibliothèque de prépas', hint: 'Plans sur plusieurs semaines, programmés d\'un coup.' },
  { key: 'forme-du-jour', label: 'Forme du jour', hint: 'L\'athlète indique sa forme, les allures s\'ajustent.' }
];

module.exports = { SPACE_FEATURES };

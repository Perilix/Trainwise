// Types de semaine d'une prépa, repris du tableur du coach de Bordeaux Athlé.
// La clé est stockée ; les libellés sont affichés par les applications.
const WEEK_TYPES = ['recuperation', 'reprise', 'montee_en_charge', 'intensive', 'cycle_vma', 'affutage'];

// Couleurs proposées pour une prépa dans le planning de l'athlète : les mêmes
// teintes pastel que pour un groupe (coachGroup.controller.js).
const PREPA_COLORS = ['rouge', 'bleu', 'vert', 'jaune', 'orange', 'violet', 'rose'];

module.exports = { WEEK_TYPES, PREPA_COLORS };

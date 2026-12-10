// Types de semaine d'une prépa, repris du tableur du coach de Bordeaux Athlé.
// La clé est stockée ; les libellés sont affichés par les applications.
const WEEK_TYPES = ['recuperation', 'reprise', 'montee_en_charge', 'intensive', 'cycle_vma', 'affutage'];

// Couleurs proposées pour une prépa dans le planning de l'athlète. Ni violet
// (= planifiée par le coach) ni vert (= réalisée) : ils ont déjà un sens.
const PREPA_COLORS = ['bleu', 'orange', 'rose', 'jaune', 'rouge'];

module.exports = { WEEK_TYPES, PREPA_COLORS };

// Calcul d'allure du coach de Bordeaux Athlé, repris de son tableur « Allures ».
// Vitesses en km/h, pourcentages en % de VMA.
//
// Deux « indices » corrigent le pourcentage selon le niveau du coureur :
//   - VMA    : correction de 0,005 × (VMA − 18)
//   - Course : correction de 0,005 × (VMA − 16), puis mélange entre la vitesse
//              du coureur et celle qu'il aurait avec 1 km/h de VMA en moins,
//              selon son indice (0 à 6) sur la distance visée.
// Sans indice, la vitesse est le simple pourcentage de la VMA.

const A = 0.005;
const B_VMA = -18 * A;
const B_RACE = -16 * A;

const INDEXES = ['vma', 'race'];

// Le pourcentage désigne la distance : > 85 → 5 km, > 80 → 10 km, > 75 → semi, sinon marathon.
const raceIndexFor = (percent, raceIndexes = {}) => {
  const key = percent > 85 ? 'k5' : percent > 80 ? 'k10' : percent > 75 ? 'half' : 'marathon';
  const value = Number(raceIndexes?.[key]);
  // Un indice non renseigné vaut 0, comme dans le tableur.
  return Number.isFinite(value) ? Math.min(6, Math.max(0, value)) : 0;
};

/** Vitesse de base (km/h) d'un bloc, avant fatigue et type de semaine. */
function baseSpeed({ percent, vma, index, raceIndexes }) {
  if (!percent || !vma) return null;
  const ratio = percent / 100;

  if (index === 'vma') return (ratio + A * vma + B_VMA) * vma;

  if (index === 'race') {
    const share = raceIndexFor(percent, raceIndexes) / 6;
    return share * (ratio + A * vma + B_RACE) * vma + (1 - share) * (ratio + A * (vma - 1) + B_RACE) * (vma - 1);
  }

  return ratio * vma;
}

// Fatigue déclarée par le coureur : −2 (très fatigué) à +2 (très en forme).
// Seule la fatigue ralentit ; être en forme ne change rien.
const FATIGUE_DELTA = { '-2': -0.04, '-1': -0.02 };

// Type de semaine : une semaine de récupération allège de 2 % de la VMA, une
// reprise de 4 %. Les autres types (Montée en charge, Intensive, Cycle VMA,
// Affûtage) laissent l'allure du coach telle quelle.
//
// C'est la semaine réellement vécue qui compte : celle que le coureur déclare,
// sinon celle prévue par le coach dans la prépa. Prévu « Reprise » et vécu
// « Intensive » : l'allègement disparaît. Les écarts entre deux types sont ceux
// du tableur (intensive → récupération −2 %, → reprise −4 %, récupération →
// intensive +2 %), exprimés par rapport à l'allure sans allègement.
const WEEK_DELTA = { recuperation: -0.02, reprise: -0.04 };

/** Ce que le contexte du coureur ajoute à la vitesse, en fraction de la VMA. */
function contextDelta({ fatigue, plannedWeekType, athleteWeekType } = {}) {
  const tired = FATIGUE_DELTA[String(fatigue)] || 0;
  const week = WEEK_DELTA[athleteWeekType || plannedWeekType] || 0;
  return tired + week;
}

module.exports = { INDEXES, baseSpeed, contextDelta, raceIndexFor };

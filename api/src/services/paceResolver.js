const { PACE_ZONES } = require('../constants/paceZones');
const { baseSpeed, contextDelta } = require('./clubPace');

function secondsToPaceString(seconds) {
  if (seconds == null || !isFinite(seconds) || seconds <= 0) return null;
  const total = Math.round(seconds);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function speedToPaceString(speedKmh) {
  if (!speedKmh || speedKmh <= 0) return null;
  const secondsPerKm = 3600 / speedKmh;
  return secondsToPaceString(secondsPerKm);
}

function resolvePaceFromVma(vmaPercent, vma) {
  if (!vma || !vmaPercent) return null;
  const speed = vma * (vmaPercent / 100);
  return speedToPaceString(speed);
}

/**
 * Allure « m:ss » d'un bloc pour un athlète.
 *
 * `athlete` : sa VMA seule (un nombre), ou `{ vma, raceIndexes }`. Quand le
 * bloc porte un indice (« vma » ou « race »), c'est le calcul du club qui
 * s'applique (services/clubPace.js) ; sinon le simple pourcentage de VMA.
 */
function resolveBlockPace(paceConfig, athlete) {
  if (!paceConfig || !paceConfig.mode) return null;

  if (paceConfig.mode === 'absolute') {
    return paceConfig.absolute || null;
  }

  const vma = typeof athlete === 'object' && athlete !== null ? athlete.vma : athlete;
  const raceIndexes = typeof athlete === 'object' && athlete !== null ? athlete.raceIndexes : null;

  let percent = null;
  if (paceConfig.mode === 'vmaPercent') {
    percent = paceConfig.vmaPercent;
  } else if (paceConfig.mode === 'zone') {
    percent = paceConfig.vmaPercent || PACE_ZONES[paceConfig.zone]?.defaultPercent;
  }

  if (!percent) return null;
  if (paceConfig.index) return speedToPaceString(baseSpeed({ percent, vma, index: paceConfig.index, raceIndexes }));
  return resolvePaceFromVma(percent, vma);
}

function paceStringToSeconds(pace) {
  const match = /^(\d+):(\d{1,2})$/.exec(String(pace || '').trim());
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

/** Décale une allure « m:ss » de `deltaKmh` km/h (négatif = plus lent). */
function shiftPace(pace, deltaKmh) {
  const seconds = paceStringToSeconds(pace);
  if (!seconds) return pace;
  if (!deltaKmh) return pace;
  return speedToPaceString(3600 / seconds + deltaKmh) || pace;
}

/**
 * Applique le contexte (fatigue, type de semaine) aux allures d'une séance planifiée.
 *
 * Seuls les blocs principaux dont l'allure vient de la VMA bougent. L'allure du
 * coach est gardée dans `basePace` : un contexte neutre la rétablit telle quelle.
 * Sert à la programmation d'une prépa (type de semaine prévu) comme à la forme
 * du jour de l'athlète. Modifie `planned.runBlocks` et `planned.targetPace`.
 */
function applyContext(planned, context) {
  const delta = contextDelta(context);
  const adjust = (block) => {
    const vma = block.paceSource?.resolvedFromVma;
    const adjustable = block.role === 'main' && vma && block.paceSource?.mode && block.paceSource.mode !== 'absolute' && !block.paceSource.overridden;
    if (adjustable && (block.basePace || block.pace)) {
      // Sans décalage et sans allure de référence déjà posée, rien à écrire.
      if (!block.basePace && !delta) return (block.children || []).forEach(adjust);
      if (!block.basePace) block.basePace = block.pace;
      block.pace = shiftPace(block.basePace, delta * vma);
    }
    (block.children || []).forEach(adjust);
  };
  (planned.runBlocks || []).forEach(adjust);

  const main = (planned.runBlocks || []).find((block) => block.role === 'main');
  if (main?.pace) planned.targetPace = main.pace;
  return delta;
}

module.exports = {
  applyContext,
  secondsToPaceString,
  speedToPaceString,
  resolvePaceFromVma,
  resolveBlockPace,
  paceStringToSeconds,
  shiftPace
};

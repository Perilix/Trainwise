// Recalcul des allures du planning quand la VMA (ou les indices de course) d'un
// athlète change.
//
// Une séance posée dans le planning garde l'allure calculée ce jour-là, en clair
// (« 4:22 »). Sans ce recalcul, monter la VMA de 17 à 17,5 laissait toutes les
// séances à venir sur l'ancienne VMA.
//
// Ce qui bouge : les blocs dont l'allure vient d'une zone ou d'un % de VMA, sur les
// séances de course encore à faire, à partir d'aujourd'hui. Ce qui ne bouge pas :
// les allures fixes, celles que le coach a corrigées à la main, et tout ce qui est
// passé, réalisé ou sauté.

const User = require('../models/user.model');
const PlannedRun = require('../models/plannedRun.model');
const { resolveBlockPace, applyContext } = require('./paceResolver');

const computed = (source) => Boolean(source?.mode) && source.mode !== 'absolute' && !source.overridden;

/** Recalcule les allures d'un bloc (et de ses enfants) pour l'athlète. */
function refreshBlock(block, athlete) {
  if (computed(block.paceSource)) {
    const pace = resolveBlockPace(block.paceSource, athlete);
    if (pace) {
      // Allure décalée par la forme du jour ou le type de semaine : c'est l'allure du
      // coach (basePace) qui suit la VMA, applyContext en redéduit l'allure affichée.
      if (block.basePace) block.basePace = pace;
      block.pace = pace;
      block.paceSource.resolvedFromVma = athlete.vma;
    }
  }
  if (computed(block.recoveryPaceSource)) {
    const pace = resolveBlockPace(block.recoveryPaceSource, athlete);
    if (pace) {
      block.recoveryPace = pace;
      block.recoveryPaceSource.resolvedFromVma = athlete.vma;
    }
  }
  (block.children || []).forEach((child) => refreshBlock(child, athlete));
}

/** Recalcule une séance planifiée ; rend true si quelque chose a changé. */
function refreshPlanned(planned, athlete) {
  const print = () => JSON.stringify([planned.targetPace, (planned.toObject ? planned.toObject() : planned).runBlocks]);
  const before = print();
  (planned.runBlocks || []).forEach((block) => refreshBlock(block, athlete));
  // Forme du jour et type de semaine : réappliqués sur les nouvelles allures.
  applyContext(planned, { fatigue: planned.context?.fatigue, plannedWeekType: planned.prepa?.weekType, athleteWeekType: planned.context?.weekType });
  return print() !== before;
}

/**
 * Recalcule les allures des séances à venir d'un athlète sur sa VMA et ses indices
 * actuels. Sans effet si rien ne change : peut être appelé à chaque enregistrement.
 * Chaque séance modifiée est enregistrée une à une, ce qui la renvoie vers les
 * montres reliées (voir plannedRun.model.js).
 *
 * @returns {Promise<number>} nombre de séances modifiées
 */
async function refreshAthletePaces(athleteId) {
  const athlete = await User.findById(athleteId).select('vma raceIndexes').lean();
  if (!athlete?.vma) return 0;

  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  const sessions = await PlannedRun.find({ user: athleteId, status: 'planned', activityType: { $in: ['running', null] }, date: { $gte: today }, 'runBlocks.0': { $exists: true } });

  let updated = 0;
  for (const planned of sessions) {
    if (!refreshPlanned(planned, athlete)) continue;
    await planned.save();
    updated += 1;
  }
  return updated;
}

module.exports = { refreshAthletePaces, refreshPlanned };

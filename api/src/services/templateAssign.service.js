const { resolveBlockPace } = require('./paceResolver');

/**
 * Ce qu'il faut créer dans le planning d'un athlète pour y poser une séance type.
 *
 * Les allures sont résolues ici, sur la VMA du jour de l'athlète. Sert à
 * l'assignation d'une séance seule comme à la programmation d'une prépa entière.
 *
 * `overrides` : surcharges d'allure par index de bloc de 1er niveau (les enfants
 * d'un groupe résolvent leur allure sans surcharge).
 * `extra` : champs ajoutés tels quels (repère de prépa, par exemple).
 */
const plannedRunPayload = (template, athlete, { date, coachId, overrides = {}, extra = {} }) => {
  const endurance = template.sport === 'bike' || template.sport === 'swim';

  const toPlannedBlock = (block, blockOverride) => {
    blockOverride = blockOverride || {};
    const resolved = resolveBlockPace(block.pace, athlete);
    const finalPace = blockOverride.pace !== undefined ? blockOverride.pace : resolved;
    const overriddenPace = blockOverride.pace !== undefined && blockOverride.pace !== resolved;

    const resolvedRecovery = block.recoveryPace
      ? resolveBlockPace(block.recoveryPace, athlete)
      : null;
    const finalRecoveryPace = blockOverride.recoveryPace !== undefined
      ? blockOverride.recoveryPace
      : resolvedRecovery;
    const overriddenRecovery = blockOverride.recoveryPace !== undefined
      && blockOverride.recoveryPace !== resolvedRecovery;

    const out = {
      role: block.role,
      mode: block.mode,
      distance: block.distance,
      duration: block.duration,
      durationMax: block.durationMax ?? null,
      pace: finalPace,
      repetitions: block.repetitions,
      description: block.description,
      recoveryMode: block.recoveryMode,
      recoveryDistance: block.recoveryDistance,
      recoveryDuration: block.recoveryDuration,
      recoveryPace: finalRecoveryPace,
      recoveryDescription: block.recoveryDescription,
      skipLastRecovery: Boolean(block.skipLastRecovery),
      order: block.order,
      paceSource: block.pace ? {
        mode: block.pace.mode,
        zone: block.pace.zone,
        vmaPercent: block.pace.vmaPercent,
        index: block.pace.index || null,
        resolvedFromVma: athlete.vma || null,
        overridden: overriddenPace
      } : undefined,
      recoveryPaceSource: block.recoveryPace ? {
        mode: block.recoveryPace.mode,
        zone: block.recoveryPace.zone,
        vmaPercent: block.recoveryPace.vmaPercent,
        resolvedFromVma: athlete.vma || null,
        overridden: overriddenRecovery
      } : undefined
    };
    if (block.children && block.children.length) {
      out.children = block.children.map(c => toPlannedBlock(c, {}));
    }
    return out;
  };

  const runBlocks = (template.runBlocks || []).map((block, index) => toPlannedBlock(block, overrides[index]));
  const mainBlock = runBlocks.find(b => b.role === 'main');

  return {
    user: athlete._id,
    date: new Date(date),
    activityType: template.sport,
    sessionType: template.sessionType,
    // Le nom donné par le coach prime sur le libellé du type (« Tempo »).
    title: template.name,
    targetDistance: template.targetDistance,
    targetDuration: template.targetDuration,
    targetPace: mainBlock ? mainBlock.pace : null,
    description: template.description,
    expectedFeeling: template.expectedFeeling,
    warmup: template.warmup,
    mainWorkout: template.mainWorkout,
    cooldown: template.cooldown,
    runBlocks: template.sport === 'running' ? runBlocks : [],
    strengthPlan: template.sport === 'strength' ? template.strengthPlan : undefined,
    // Vélo / natation : les blocs restent en % ; on fige la FTP ou la CSS du jour.
    ...(endurance ? {
      sportBlocks: template.sportBlocks || [],
      pool: template.sport === 'swim' ? template.pool : null,
      reference: { ftp: athlete.ftp || null, css: athlete.css || null }
    } : {}),
    templateRef: template._id,
    generatedBy: 'coach',
    createdBy: coachId,
    ...extra
  };
};

module.exports = { plannedRunPayload };

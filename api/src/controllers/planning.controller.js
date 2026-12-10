const axios = require('axios');
const { WEEK_TYPES } = require('../constants/weekTypes');
const { contextDelta } = require('../services/clubPace');
const { shiftPace } = require('../services/paceResolver');
const PlannedRun = require('../models/plannedRun.model');
const { recordFeeling } = require('../services/feelingAlert.service');
const Run = require('../models/run.model');
const User = require('../models/user.model');
const StrengthSession = require('../models/strengthSession.model');
const OtherActivity = require('../models/otherActivity.model');
const Competition = require('../models/competition.model');
const Exercise = require('../models/exercise.model');
const { getUpcomingCompetitionsForContext } = require('../utils/competitions');
const aiPlanning = require('../services/aiPlanning.service');
const { getIO, emitTrainCoinsUpdate } = require('../socket/index');
const { createNotification } = require('./notification.controller');

// Jobs de génération en cours (un par utilisateur, en mémoire)
const generationJobs = new Map();

const emitToUser = (userId, event, data) => {
  const io = getIO();
  if (io) io.to(`user:${userId}`).emit(event, data);
};

// Coût en coins d'une génération (doit rester aligné avec checkAIAccess(5) dans les routes)
const PLAN_GENERATION_COIN_COST = 5;

// Rembourse les coins si la génération échoue (uniquement si l'utilisateur n'est pas Pro)
const refundGenerationCoins = async (userId) => {
  try {
    const user = await User.findById(userId);
    if (!user) return;
    const isPro = user.subscriptionStatus === 'pro' &&
      user.subscriptionExpiry && new Date(user.subscriptionExpiry) > new Date();
    if (isPro) return;
    user.trainCoins += PLAN_GENERATION_COIN_COST;
    await user.save();
    emitTrainCoinsUpdate(user._id, { trainCoins: user.trainCoins });
  } catch (e) {
    console.error('Coin refund error:', e.message);
  }
};

// Récupérer toutes les séances planifiées de l'utilisateur
exports.getPlannedRuns = async (req, res) => {
  try {
    const { startDate, endDate, status } = req.query;

    const query = { user: req.user._id };

    if (startDate || endDate) {
      query.date = {};
      if (startDate) query.date.$gte = new Date(startDate);
      if (endDate) query.date.$lte = new Date(endDate);
    }

    if (status) {
      query.status = status;
    }

    const plannedRuns = await PlannedRun.find(query)
      .sort({ date: 1 })
      .populate('linkedRun');

    res.json(plannedRuns);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// Récupérer une séance planifiée par ID
exports.getPlannedRunById = async (req, res) => {
  try {
    const plannedRun = await PlannedRun.findOne({
      _id: req.params.id,
      user: req.user._id
    }).populate('linkedRun')
      .populate('linkedOtherActivity')
      .populate('strengthPlan.exercises.exercise', 'name slug imageUrl primaryMuscle')
      .populate('strengthPlan.circuit.exercises.exercise', 'name slug imageUrl primaryMuscle')
      .populate('strengthPlan.superset.pairs.a.exercise', 'name slug imageUrl primaryMuscle')
      .populate('strengthPlan.superset.pairs.b.exercise', 'name slug imageUrl primaryMuscle');

    if (!plannedRun) {
      return res.status(404).json({ error: 'Séance planifiée non trouvée' });
    }

    res.json(plannedRun);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// Créer une séance planifiée manuellement
exports.createPlannedRun = async (req, res) => {
  try {
    const data = { ...req.body };

    // Fixer le problème de timezone si date est une string
    if (data.date && typeof data.date === 'string' && data.date.match(/^\d{4}-\d{2}-\d{2}/)) {
      const dateStr = data.date.split('T')[0];
      data.date = parseDateUTC(dateStr);
    }

    const plannedRun = new PlannedRun({
      ...data,
      user: req.user._id,
      generatedBy: 'manual'
    });

    await plannedRun.save();
    res.status(201).json(plannedRun);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
};

// Mettre à jour une séance planifiée
exports.updatePlannedRun = async (req, res) => {
  try {
    const plannedRun = await PlannedRun.findOneAndUpdate(
      { _id: req.params.id, user: req.user._id },
      req.body,
      { new: true, runValidators: true }
    );

    if (!plannedRun) {
      return res.status(404).json({ error: 'Séance planifiée non trouvée' });
    }

    res.json(plannedRun);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
};

// Supprimer une séance planifiée
exports.deletePlannedRun = async (req, res) => {
  try {
    const plannedRun = await PlannedRun.findOneAndDelete({
      _id: req.params.id,
      user: req.user._id
    });

    if (!plannedRun) {
      return res.status(404).json({ error: 'Séance planifiée non trouvée' });
    }

    res.json({ message: 'Séance supprimée' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// Marquer une séance comme complétée ou skippée
exports.updateStatus = async (req, res) => {
  try {
    const { status, linkedRunId, feeling } = req.body;

    if (!['completed', 'skipped', 'planned'].includes(status)) {
      return res.status(400).json({ error: 'Statut invalide' });
    }

    const updateData = { status };
    if (linkedRunId) updateData.linkedRun = linkedRunId;
    if (feeling !== undefined && feeling !== null) updateData.feeling = feeling;

    const before = updateData.feeling !== undefined
      ? await PlannedRun.findOne({ _id: req.params.id, user: req.user._id }).select('feeling').lean()
      : null;

    const plannedRun = await PlannedRun.findOneAndUpdate(
      { _id: req.params.id, user: req.user._id },
      updateData,
      { new: true }
    ).populate('linkedRun');

    if (!plannedRun) {
      return res.status(404).json({ error: 'Séance planifiée non trouvée' });
    }

    // Premier ressenti sur cette séance : il compte pour l'alerte « Ressentis reçus » du coach.
    if (before && (before.feeling === undefined || before.feeling === null)) await recordFeeling(req.user._id);

    res.json(plannedRun);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
};

/**
 * Forme du jour : fatigue (−2 à +2) et type de semaine vécu par l'athlète.
 *
 * Les blocs principaux dont l'allure vient de la VMA sont décalés selon les
 * règles du club (services/clubPace.js). L'allure du coach est gardée dans
 * `basePace` : revenir à « Normal » la rétablit telle quelle.
 */
exports.updateContext = async (req, res) => {
  try {
    const plannedRun = await PlannedRun.findOne({ _id: req.params.id, user: req.user._id });
    if (!plannedRun) return res.status(404).json({ error: 'Séance planifiée non trouvée' });
    if (plannedRun.status !== 'planned') return res.status(400).json({ error: 'Cette séance n\'est plus à faire' });

    const rawFatigue = req.body.fatigue;
    const fatigue = rawFatigue === null || rawFatigue === undefined ? null : Number(rawFatigue);
    if (fatigue !== null && (!Number.isInteger(fatigue) || fatigue < -2 || fatigue > 2)) {
      return res.status(400).json({ error: 'Forme invalide' });
    }
    const weekType = WEEK_TYPES.includes(req.body.weekType) ? req.body.weekType : null;

    const delta = contextDelta({ fatigue, plannedWeekType: plannedRun.prepa?.weekType, athleteWeekType: weekType });

    const adjust = (block) => {
      const vma = block.paceSource?.resolvedFromVma;
      const adjustable = block.role === 'main' && vma && block.paceSource?.mode && block.paceSource.mode !== 'absolute' && !block.paceSource.overridden;
      if (adjustable && (block.basePace || block.pace)) {
        if (!block.basePace) block.basePace = block.pace;
        block.pace = shiftPace(block.basePace, delta * vma);
      }
      (block.children || []).forEach(adjust);
    };
    plannedRun.runBlocks.forEach(adjust);

    const main = plannedRun.runBlocks.find((block) => block.role === 'main');
    if (main?.pace) plannedRun.targetPace = main.pace;

    plannedRun.context = { fatigue, weekType, updatedAt: new Date() };
    await plannedRun.save();

    res.json(plannedRun);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
};

// Helper: Convertir jour français en index JS (0 = dimanche, 1 = lundi, ..., 6 = samedi)
const dayToJsIndex = {
  'dimanche': 0,
  'lundi': 1,
  'mardi': 2,
  'mercredi': 3,
  'jeudi': 4,
  'vendredi': 5,
  'samedi': 6
};

// Helper: Calculer les dates disponibles pour les séances (depuis noms français)
const calculateAvailableDates = (startDate, availableDays, weeks = 1) => {
  const dates = [];
  const start = new Date(startDate);
  start.setHours(0, 0, 0, 0);

  for (let week = 0; week < weeks; week++) {
    for (const day of availableDays) {
      const targetDayIndex = dayToJsIndex[day.toLowerCase()];
      if (targetDayIndex === undefined) continue;

      const weekStart = new Date(start);
      weekStart.setDate(start.getDate() + (week * 7));

      const currentDayIndex = weekStart.getDay();
      let daysToAdd = targetDayIndex - currentDayIndex;

      if (week === 0 && daysToAdd < 0) continue;

      const targetDate = new Date(weekStart);
      targetDate.setDate(weekStart.getDate() + daysToAdd);

      if (targetDate >= start) {
        dates.push(targetDate.toISOString().split('T')[0]);
      }
    }
  }

  return dates.sort();
};

// Helper: Calculer les dates depuis dayConfig du frontend
// dayIndex frontend: 0=Lundi, 1=Mardi, ..., 6=Dimanche
// JS getDay():       0=Dimanche, 1=Lundi, ..., 6=Samedi
const calculateDatesFromDayConfig = (startDate, dayConfig, weeks = 1) => {
  const runningDates = [];
  const strengthDates = [];
  const start = new Date(startDate);
  start.setHours(0, 0, 0, 0);

  for (let week = 0; week < weeks; week++) {
    for (const dc of dayConfig) {
      const jsDayIndex = (dc.dayIndex + 1) % 7; // Lundi(0) → JS 1, Dimanche(6) → JS 0

      const weekStart = new Date(start);
      weekStart.setDate(start.getDate() + (week * 7));

      const currentDayIndex = weekStart.getDay();
      let daysToAdd = jsDayIndex - currentDayIndex;

      if (daysToAdd < 0) {
        if (week === 0) daysToAdd += 7; // wrap to next occurrence (e.g. Sunday selected but start is Monday)
        else continue;
      }

      const targetDate = new Date(weekStart);
      targetDate.setDate(weekStart.getDate() + daysToAdd);

      if (targetDate >= start) {
        const dateStr = targetDate.toISOString().split('T')[0];
        if (dc.running) runningDates.push(dateStr);
        if (dc.strength) strengthDates.push(dateStr);
      }
    }
  }

  return {
    runningDates: [...new Set(runningDates)].sort(),
    strengthDates: [...new Set(strengthDates)].sort()
  };
};

// Générer un plan d'entraînement via IA (preview)
exports.generatePlan = async (req, res) => {
  try {
    const { weeks = 1, startDate, dayConfig, forceOverwrite = false } = req.body;

    // Récupérer le profil utilisateur
    const user = await User.findById(req.user._id);

    // Calculer les dates selon dayConfig (frontend) ou availableDays (profil)
    let runningDates, strengthDates, sessionDates;

    if (dayConfig && dayConfig.length > 0) {
      const result = calculateDatesFromDayConfig(
        startDate || new Date().toISOString().split('T')[0],
        dayConfig,
        weeks
      );
      runningDates = result.runningDates;
      strengthDates = result.strengthDates;
      sessionDates = [...new Set([...runningDates, ...strengthDates])].sort();
    } else if (user.availableDays && user.availableDays.length > 0) {
      sessionDates = calculateAvailableDates(
        startDate || new Date().toISOString().split('T')[0],
        user.availableDays,
        weeks
      );
      runningDates = sessionDates;
      strengthDates = [];
    } else {
      return res.status(400).json({
        error: 'Sélectionne au moins un jour pour générer un plan'
      });
    }

    // Récupérer l'historique récent
    const recentRuns = await Run.find({ user: req.user._id })
      .sort({ date: -1 })
      .limit(10);

    // Stats des 4 dernières semaines
    const fourWeeksAgo = new Date();
    fourWeeksAgo.setDate(fourWeeksAgo.getDate() - 28);

    const monthRuns = await Run.find({
      user: req.user._id,
      date: { $gte: fourWeeksAgo }
    });

    const totalDistance = monthRuns.reduce((sum, r) => sum + (r.distance || 0), 0);
    const weeklyAvgDistance = totalDistance / 4;

    // Dernière analyse IA
    const lastAnalyzedRun = await Run.findOne({
      user: req.user._id,
      analysis: { $exists: true, $ne: null }
    }).sort({ analyzedAt: -1 });

    // Séances déjà planifiées (pour éviter les doublons)
    const existingPlanned = await PlannedRun.find({
      user: req.user._id,
      status: 'planned',
      date: { $gte: new Date() }
    });

    const existingDates = existingPlanned.map(p => p.date.toISOString().split('T')[0]);
    const availableRunningDates = forceOverwrite ? runningDates : runningDates.filter(d => !existingDates.includes(d));
    const availableStrengthDates = forceOverwrite ? strengthDates : strengthDates.filter(d => !existingDates.includes(d));
    const availableSessionDates = [...new Set([...availableRunningDates, ...availableStrengthDates])].sort();

    // Pré-calculer les allures depuis VMA/FCmax
    const toMMSS = (minPerKm) => {
      const m = Math.floor(minPerKm);
      const s = Math.round((minPerKm - m) * 60);
      return `${m}:${String(s).padStart(2, '0')}`;
    };
    const vma = user.vma || null;
    const fcmax = user.fcmax || null;
    const paceTargets = {
      endurance: vma ? `${toMMSS(60 / (vma * 0.72))}/km` : null,
      tempo: vma ? `${toMMSS(60 / (vma * 0.86))}/km` : null,
      fractionne: vma ? `${toMMSS(60 / vma)}/km` : null,
      fcEndurance: fcmax ? `${Math.round(fcmax * 0.65)}–${Math.round(fcmax * 0.75)} bpm` : null,
      fcTempo: fcmax ? `${Math.round(fcmax * 0.80)}–${Math.round(fcmax * 0.87)} bpm` : null,
    };

    const upcomingCompetitions = await getUpcomingCompetitionsForContext(req.user._id);

    // Phase de préparation calculée côté serveur (l'IA ne la déduit pas elle-même).
    // Objectif de référence : la compétition priorité A la plus proche, sinon la plus proche.
    const mainRace = upcomingCompetitions.find(c => c.priority === 'A') || upcomingCompetitions[0] || null;
    let preparation = { phase: 'entretien', weeksToRace: null, mainRace: null };
    if (mainRace) {
      const weeksToRace = Math.max(0, Math.ceil((new Date(mainRace.date) - new Date()) / (7 * 24 * 3600 * 1000)));
      let phase = 'generale';
      if (weeksToRace < 4) phase = 'affutage';
      else if (weeksToRace <= 12) phase = 'specifique';
      preparation = { phase, weeksToRace, mainRace: { name: mainRace.name, date: mainRace.date, discipline: mainRace.discipline, distance: mainRace.distance, targetTime: mainRace.targetTime } };
    }

    // Séances des 4 dernières semaines (planifiées et réalisées) pour éviter les répétitions
    const fourWeeksAgoPlanned = new Date();
    fourWeeksAgoPlanned.setDate(fourWeeksAgoPlanned.getDate() - 28);
    const recentPlanned = await PlannedRun.find({
      user: req.user._id,
      date: { $gte: fourWeeksAgoPlanned }
    }).select('date sessionType title status').sort({ date: -1 }).limit(20);

    // Construire le contexte pour l'IA
    const planningContext = {
      runner: {
        name: `${user.firstName} ${user.lastName}`,
        level: user.runningLevel,
        weeklyFrequency: user.weeklyFrequency,
        injuries: user.injuries,
        availableDays: user.availableDays,
        preferredTime: user.preferredTime,
        vma: user.vma || null,
        fcmax: user.fcmax || null,
        strengthFrequency: user.strengthFrequency || null,
        strengthGoal: user.strengthGoal || null,
        strengthType: user.strengthType || null
      },
      upcomingCompetitions,
      preparation,
      recentSessions: recentPlanned.map(p => ({
        date: p.date.toISOString().split('T')[0],
        sessionType: p.sessionType,
        title: p.title || null,
        status: p.status
      })),
      paceTargets,
      // Dates séparées par type
      runningDates: availableRunningDates,
      strengthDates: availableStrengthDates,
      sessionDates: availableSessionDates,
      totalExpectedSessions: availableRunningDates.length + availableStrengthDates.length,
      history: {
        recentRuns: recentRuns.map(r => ({
          date: r.date,
          distance: r.distance,
          duration: r.duration,
          sessionType: r.sessionType,
          feeling: r.feeling
        })),
        weeklyAvgDistance: Math.round(weeklyAvgDistance * 10) / 10,
        totalRunsLast4Weeks: monthRuns.length
      },
      lastAnalysis: lastAnalyzedRun?.analysis || null,
      existingPlannedDates: existingDates,
      weeksToGenerate: weeks,
      today: new Date().toISOString().split('T')[0]
    };

    // Génération : API Claude en direct (prioritaire), fallback webhook n8n legacy
    if (aiPlanning.isConfigured()) {
      const userId = String(req.user._id);

      const existing = generationJobs.get(userId);
      if (existing && existing.status === 'running') {
        return res.status(409).json({ error: 'Une génération est déjà en cours' });
      }

      const job = {
        id: Date.now().toString(36),
        status: 'running',
        progress: 2,
        sessions: null,
        error: null,
        startedAt: new Date()
      };
      generationJobs.set(userId, job);

      // Réponse immédiate : la génération tourne en tâche de fond,
      // la progression et le résultat arrivent par socket (+ endpoint status)
      res.status(202).json({ jobId: job.id, message: 'Génération lancée' });

      (async () => {
        try {
          const exerciseCatalog = availableStrengthDates.length > 0
            ? await Exercise.find({}).select('name primaryMuscle equipment difficulty').limit(120)
            : [];

          const sessions = await aiPlanning.generateTrainingPlan(planningContext, exerciseCatalog, (percent) => {
            job.progress = percent;
            emitToUser(userId, 'planGeneration:progress', { jobId: job.id, percent });
          });

          if (!sessions.length) throw new Error('Aucune séance générée');

          job.status = 'done';
          job.progress = 100;
          job.sessions = sessions;
          emitToUser(userId, 'planGeneration:done', { jobId: job.id, sessions });

          await createNotification({
            recipient: req.user._id,
            sender: null,
            type: 'session',
            action: 'plan_generated',
            title: 'Tes séances sont planifiées ✅',
            message: `On a planifié ${sessions.length} séance${sessions.length > 1 ? 's' : ''} pour toi — viens les valider et les ajouter à ton planning.`,
            actionUrl: '/planning'
          });
        } catch (err) {
          console.error('Background plan generation error:', err.message);
          job.status = 'error';
          job.error = 'La génération a échoué. Tes TrainCoins ont été remboursés.';
          await refundGenerationCoins(req.user._id);
          emitToUser(userId, 'planGeneration:error', { jobId: job.id, error: job.error });
        }
      })();

      return;
    }

    if (!process.env.N8N_PLANNING_WEBHOOK_URL) {
      return res.status(500).json({
        error: 'Génération IA non configurée (ANTHROPIC_API_KEY manquante)'
      });
    }

    const response = await axios.post(process.env.N8N_PLANNING_WEBHOOK_URL, planningContext);

    if (!response.data || !response.data.sessions) {
      return res.status(500).json({ error: 'Erreur lors de la génération du plan' });
    }

    // Retourner les séances en preview (sans sauvegarder)
    res.json({
      message: 'Plan généré',
      sessions: response.data.sessions
    });
  } catch (error) {
    console.error('Planning generation error:', error.message);
    res.status(500).json({ error: error.message });
  }
};

// Helper: Parser une date sans problème de timezone (UTC midi)
const parseDateUTC = (dateStr) => {
  const [year, month, day] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
};

// Statut du job de génération en cours (pour reprendre l'affichage après un reload)
exports.getGenerationStatus = (req, res) => {
  const job = generationJobs.get(String(req.user._id)) || null;
  res.json({ job });
};

// Abandonner / nettoyer le job de génération courant
exports.dismissGeneration = (req, res) => {
  generationJobs.delete(String(req.user._id));
  res.json({ success: true });
};

// Confirmer et sauvegarder les séances générées
exports.confirmPlan = async (req, res) => {
  try {
    const { sessions } = req.body;

    if (!sessions || !Array.isArray(sessions) || sessions.length === 0) {
      return res.status(400).json({ error: 'Aucune séance à sauvegarder' });
    }

    const STRENGTH_TYPES = ['upper_body', 'lower_body', 'full_body', 'push', 'pull', 'legs', 'core', 'hiit'];

    const createdSessions = [];
    for (const session of sessions) {
      const isStrength = session.activityType === 'strength'
        || session.sessionType === 'strength'
        || STRENGTH_TYPES.includes(session.sessionType);

      const plannedRun = new PlannedRun({
        user: req.user._id,
        date: parseDateUTC(session.date),
        activityType: isStrength ? 'strength' : 'running',
        sessionType: isStrength
          ? (STRENGTH_TYPES.includes(session.sessionType) ? session.sessionType : 'full_body')
          : session.sessionType,
        title: session.title || null,
        targetDistance: session.targetDistance,
        targetDuration: session.targetDuration,
        targetPace: session.targetPace,
        description: session.description,
        warmup: session.warmup,
        mainWorkout: session.mainWorkout,
        cooldown: session.cooldown,
        weekNumber: session.weekNumber,
        generatedBy: 'ai'
      });

      // Blocs running structurés (générés par l'IA)
      if (!isStrength && Array.isArray(session.runBlocks) && session.runBlocks.length > 0) {
        plannedRun.runBlocks = session.runBlocks;
      }

      // Plan muscu structuré (exercices choisis par l'IA dans le catalogue)
      if (isStrength && Array.isArray(session.strengthExercises) && session.strengthExercises.length > 0) {
        plannedRun.strengthPlan = {
          exercises: session.strengthExercises.map(e => ({
            exercise: e.exerciseId || e.exercise,
            targetSets: e.targetSets,
            targetReps: e.targetReps,
            targetRest: e.targetRest,
            notes: e.notes || ''
          })),
          estimatedDuration: session.targetDuration || undefined
        };
      }

      await plannedRun.save();
      createdSessions.push(plannedRun);
    }

    // Le plan est confirmé : le job de génération n'a plus de raison d'exister
    generationJobs.delete(String(req.user._id));

    res.status(201).json({
      message: `${createdSessions.length} séances ajoutées au planning`,
      sessions: createdSessions
    });
  } catch (error) {
    console.error('Planning confirm error:', error.message);
    res.status(500).json({ error: error.message });
  }
};

// Récupérer les données du calendrier (runs + planned + strength)
exports.getCalendarData = async (req, res) => {
  try {
    const { month, year } = req.query;

    const startDate = new Date(year, month - 1, 1);
    const endDate = new Date(year, month, 0, 23, 59, 59);

    // Récupérer les courses effectuées
    const runs = await Run.find({
      user: req.user._id,
      date: { $gte: startDate, $lte: endDate }
    }).sort({ date: 1 });

    // Récupérer les séances planifiées (running + strength)
    const plannedRuns = await PlannedRun.find({
      user: req.user._id,
      date: { $gte: startDate, $lte: endDate }
    })
      .populate('strengthPlan.exercises.exercise', 'name slug imageUrl')
      .populate('strengthPlan.circuit.exercises.exercise', 'name slug imageUrl')
      .populate('strengthPlan.superset.pairs.a.exercise', 'name slug imageUrl')
      .populate('strengthPlan.superset.pairs.b.exercise', 'name slug imageUrl')
      .sort({ date: 1 });

    // Récupérer les séances de muscu effectuées
    const strengthSessions = await StrengthSession.find({
      user: req.user._id,
      date: { $gte: startDate, $lte: endDate }
    })
      .populate('exercises.exercise', 'name slug imageUrl primaryMuscle')
      .sort({ date: 1 });

    // Autres sports synchronisés depuis Strava (vélo, natation…)
    const otherActivities = await OtherActivity.find({
      user: req.user._id,
      date: { $gte: startDate, $lte: endDate }
    }).sort({ date: 1 });

    // Compétitions du mois (toutes statuts pour pouvoir afficher passées et à venir)
    const competitions = await Competition.find({
      user: req.user._id,
      date: { $gte: startDate, $lte: endDate }
    }).sort({ date: 1 });

    res.json({
      runs,
      plannedRuns,
      strengthSessions,
      otherActivities,
      competitions,
      month: parseInt(month),
      year: parseInt(year)
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

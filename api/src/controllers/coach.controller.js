const User = require('../models/user.model');
const { endRelation } = require('../services/coachRelation.service');
const CoachAthlete = require('../models/coachAthlete.model');
const PlannedRun = require('../models/plannedRun.model');
const Run = require('../models/run.model');
const StrengthSession = require('../models/strengthSession.model');
const OtherActivity = require('../models/otherActivity.model');
const Competition = require('../models/competition.model');
const crypto = require('crypto');
const { createNotification } = require('./notification.controller');
const { computeAthleteStatus, isWorse } = require('../services/athleteStatus.service');
const { athleteRoom } = require('../services/coachPlan.service');
const { computeAthleteForm, computeFormSummaries } = require('../services/athleteForm.service');
const { refreshAthletePaces } = require('../services/paceRefresh.service');
const { withStepComparison } = require('../utils/stepComparison');
const { searchTerm, userSearchConditions, withoutEmailUnlessSearched } = require('../utils/userSearch');

/** Après un changement de VMA ou d'indices : recalcule les allures à venir et prévient l'athlète. */
const refreshPacesFor = async (athleteId, coach) => {
  // La VMA est déjà enregistrée : un recalcul en échec ne doit pas faire échouer la réponse.
  const updated = await refreshAthletePaces(athleteId).catch((e) => {
    console.error('[Allures] recalcul:', e.message);
    return 0;
  });
  if (updated) {
    await createNotification({
      recipient: athleteId,
      sender: coach._id,
      type: 'session',
      action: 'paces_updated',
      title: 'Tes allures ont été mises à jour',
      message: `${coach.firstName} a mis à jour tes repères : les allures de ${updated === 1 ? 'ta prochaine séance ont été recalculées' : `tes ${updated} prochaines séances ont été recalculées`}.`,
      actionUrl: '/planning'
    });
  }
  return updated;
};

// Générer un code d'invitation unique
const generateUniqueCode = () => {
  return crypto.randomBytes(12).toString('hex').toUpperCase();
};

// Obtenir la liste des athlètes du coach
exports.getAthletes = async (req, res) => {
  try {
    // Un compte supprimé laisse une relation qui ne pointe plus sur personne : on l'ignore.
    const relationships = (await CoachAthlete.find({
      coach: req.user._id,
      status: 'accepted'
    }).populate('athlete', 'firstName lastName email profilePicture runningLevel vma ftp css raceIndexes'))
      .filter(rel => rel.athlete);

    // Récupérer la prochaine compétition de chaque athlète en une seule requête
    const athleteIds = relationships.map(rel => rel.athlete._id);
    const now = new Date();
    const upcomingCompetitions = await Competition.find({
      user: { $in: athleteIds },
      status: 'upcoming',
      date: { $gte: now }
    }).sort({ date: 1 }).lean();

    // Map athleteId → next competition (priorité A en priorité, sinon la plus proche)
    const nextCompetitionByAthlete = {};
    for (const c of upcomingCompetitions) {
      const key = c.user.toString();
      const current = nextCompetitionByAthlete[key];
      if (!current) {
        nextCompetitionByAthlete[key] = c;
      } else if (c.priority === 'A' && current.priority !== 'A') {
        nextCompetitionByAthlete[key] = c;
      }
    }

    const athletes = await Promise.all(relationships.map(async (rel) => {
      const statusData = await computeAthleteStatus(rel.athlete._id, now, req.user.coachAlertRules);

      return {
        _id: rel.athlete._id,
        firstName: rel.athlete.firstName,
        lastName: rel.athlete.lastName,
        email: rel.athlete.email,
        profilePicture: rel.athlete.profilePicture,
        runningLevel: rel.athlete.runningLevel,
        vma: rel.athlete.vma,
        raceIndexes: rel.athlete.raceIndexes,
        ftp: rel.athlete.ftp,
        css: rel.athlete.css,
        nextCompetition: nextCompetitionByAthlete[rel.athlete._id.toString()] || null,
        joinedAt: rel.respondedAt,
        packageType: rel.packageType,
        ...statusData
      };
    }));

    res.json(athletes);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// Obtenir les détails d'un athlète
exports.getAthleteById = async (req, res) => {
  try {
    const { athleteId } = req.params;

    // Vérifier que l'athlète appartient au coach
    const relationship = await CoachAthlete.findOne({
      coach: req.user._id,
      athlete: athleteId,
      status: 'accepted'
    });

    if (!relationship) {
      return res.status(403).json({ error: 'Cet athlète ne fait pas partie de vos athlètes' });
    }

    const athlete = await User.findById(athleteId).select('-password');

    // Calculer les stats récentes
    const today = new Date();
    const weekStart = new Date(today);
    weekStart.setDate(today.getDate() - today.getDay() + 1);
    weekStart.setHours(0, 0, 0, 0);

    const sevenDaysAgo = new Date(today);
    sevenDaysAgo.setDate(today.getDate() - 7);
    sevenDaysAgo.setHours(0, 0, 0, 0);

    const [weekRuns, weekStrengthSessions, recentRuns, sevenDayRuns, sevenDayStrength] = await Promise.all([
      Run.find({ user: athleteId, date: { $gte: weekStart } }),
      StrengthSession.countDocuments({ user: athleteId, date: { $gte: weekStart } }),
      Run.find({ user: athleteId }).sort({ date: -1 }).limit(30),
      Run.find({ user: athleteId, date: { $gte: sevenDaysAgo } })
        .sort({ date: -1 })
        .select('date distance duration averagePace type feeling notes')
        .lean(),
      StrengthSession.find({ user: athleteId, date: { $gte: sevenDaysAgo } })
        .sort({ date: -1 })
        .populate('exercises.exercise', 'name')
        .lean()
    ]);

    const weeklyDistance = weekRuns.reduce((sum, r) => sum + (r.distance || 0), 0);
    const weeklyRuns = weekRuns.length;

    // Calculer le streak (simplifié)
    let streak = 0;
    const runDates = new Set(recentRuns.map(r =>
      new Date(r.date).toISOString().split('T')[0]
    ));

    for (let i = 0; i < 30; i++) {
      const checkDate = new Date(today);
      checkDate.setDate(today.getDate() - i);
      const dateStr = checkDate.toISOString().split('T')[0];

      if (runDates.has(dateStr)) {
        streak++;
      } else if (i > 0) {
        break;
      }
    }

    // Combiner et trier les activités des 7 derniers jours
    const recentActivities = [
      ...sevenDayRuns.map(r => ({
        _id: r._id,
        type: 'run',
        date: r.date,
        distance: r.distance,
        duration: r.duration,
        averagePace: r.averagePace,
        feeling: r.feeling,
        notes: r.notes
      })),
      ...sevenDayStrength.map(s => ({
        _id: s._id,
        type: 'strength',
        date: s.date,
        sessionType: s.sessionType,
        duration: s.duration,
        feeling: s.feeling,
        notes: s.notes,
        exerciseCount: (s.exercises || []).length,
        exercises: (s.exercises || []).map(e => ({
          name: e.exercise?.name || 'Exercice',
          sets: e.sets?.length || 0
        }))
      }))
    ].sort((a, b) => new Date(b.date) - new Date(a.date));

    // Statut courant (calcul à la volée) + évolution (historique persisté par le job)
    const statusData = await computeAthleteStatus(athleteId, new Date(), req.user.coachAlertRules);
    const statusHistory = relationship.statusHistory || [];
    const lastChange = statusHistory[statusHistory.length - 1] || null;
    const previousEntry = statusHistory[statusHistory.length - 2] || null;
    const statusTrend = lastChange && previousEntry
      ? (isWorse(lastChange.status, previousEntry.status) ? 'declining'
        : isWorse(previousEntry.status, lastChange.status) ? 'improving'
        : 'stable')
      : 'stable';

    res.json({
      ...athlete.toObject(),
      ...statusData,
      statusTrend,
      statusChangedAt: lastChange ? lastChange.date : null,
      statusHistory,
      recentStats: {
        weeklyDistance: Math.round(weeklyDistance * 10) / 10,
        weeklyRuns,
        streak,
        weeklyStrengthSessions: weekStrengthSessions,
        recentActivities
      },
      joinedAt: relationship.respondedAt
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// Obtenir le calendrier d'un athlète
exports.getAthleteCalendar = async (req, res) => {
  try {
    const { athleteId } = req.params;
    const { month, year, startDate: from, endDate: to } = req.query;

    // Vérifier que l'athlète appartient au coach
    const relationship = await CoachAthlete.findOne({
      coach: req.user._id,
      athlete: athleteId,
      status: 'accepted'
    });

    if (!relationship) {
      return res.status(403).json({ error: 'Cet athlète ne fait pas partie de vos athlètes' });
    }

    const m = parseInt(month) || new Date().getMonth() + 1;
    const y = parseInt(year) || new Date().getFullYear();

    // Une plage explicite (AAAA-MM-JJ) prime sur le mois : une semaine peut
    // chevaucher deux mois. Sans rien, c'est le mois demandé, sinon le mois en cours.
    const day = /^\d{4}-\d{2}-\d{2}$/;
    const ranged = day.test(from || '') && day.test(to || '');
    const startDate = ranged ? new Date(`${from}T00:00:00`) : new Date(y, m - 1, 1);
    const endDate = ranged ? new Date(`${to}T23:59:59`) : new Date(y, m, 0, 23, 59, 59);

    const [runs, plannedRuns, strengthSessions, competitions, otherActivities] = await Promise.all([
      Run.find({
        user: athleteId,
        date: { $gte: startDate, $lte: endDate }
      }).sort({ date: 1 }),
      PlannedRun.find({
        user: athleteId,
        date: { $gte: startDate, $lte: endDate }
      })
        .populate('strengthPlan.exercises.exercise', 'name slug imageUrl')
        .populate('strengthPlan.circuit.exercises.exercise', 'name slug imageUrl')
        .populate('strengthPlan.superset.pairs.a.exercise', 'name slug imageUrl')
        .populate('strengthPlan.superset.pairs.b.exercise', 'name slug imageUrl')
        .sort({ date: 1 }),
      StrengthSession.find({
        user: athleteId,
        date: { $gte: startDate, $lte: endDate }
      })
        .populate('exercises.exercise', 'name slug imageUrl primaryMuscle')
        .sort({ date: 1 }),
      Competition.find({
        user: athleteId,
        date: { $gte: startDate, $lte: endDate }
      }).sort({ date: 1 }),
      OtherActivity.find({
        user: athleteId,
        date: { $gte: startDate, $lte: endDate }
      }).sort({ date: 1 })
    ]);

    res.json({
      runs,
      plannedRuns,
      strengthSessions,
      otherActivities,
      competitions,
      month: m,
      year: y
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// Obtenir les séances planifiées d'un athlète
exports.getAthletePlanning = async (req, res) => {
  try {
    const { athleteId } = req.params;
    const { startDate, endDate, status } = req.query;

    // Vérifier que l'athlète appartient au coach
    const relationship = await CoachAthlete.findOne({
      coach: req.user._id,
      athlete: athleteId,
      status: 'accepted'
    });

    if (!relationship) {
      return res.status(403).json({ error: 'Cet athlète ne fait pas partie de vos athlètes' });
    }

    const query = { user: athleteId };

    if (startDate) {
      query.date = { $gte: new Date(startDate) };
    }
    if (endDate) {
      query.date = { ...query.date, $lte: new Date(endDate) };
    }
    if (status) {
      query.status = status;
    }

    const plannedRuns = await PlannedRun.find(query)
      .populate('linkedRun')
      .sort({ date: 1 });

    res.json(plannedRuns);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// Créer une séance pour un athlète
exports.createAthleteSession = async (req, res) => {
  try {
    const { athleteId } = req.params;

    // Vérifier que l'athlète appartient au coach
    const relationship = await CoachAthlete.findOne({
      coach: req.user._id,
      athlete: athleteId,
      status: 'accepted'
    });

    if (!relationship) {
      return res.status(403).json({ error: 'Cet athlète ne fait pas partie de vos athlètes' });
    }

    const plannedRun = await PlannedRun.create({
      ...req.body,
      user: athleteId,
      generatedBy: 'coach',
      createdBy: req.user._id
    });

    // Créer notification pour l'athlète
    const sessionDate = new Date(req.body.date).toLocaleDateString('fr-FR', {
      weekday: 'long',
      day: 'numeric',
      month: 'long'
    });
    await createNotification({
      recipient: athleteId,
      sender: req.user._id,
      type: 'session',
      action: 'session_created',
      title: 'Nouvelle séance planifiée',
      message: `${req.user.firstName} ${req.user.lastName} a planifié une séance pour le ${sessionDate}`,
      actionUrl: '/planning'
    });

    res.status(201).json(plannedRun);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
};

// Récupérer une course d'un athlète par ID (pour le coach)
exports.getAthleteRun = async (req, res) => {
  try {
    const { athleteId, runId } = req.params;

    const relationship = await CoachAthlete.findOne({
      coach: req.user._id,
      athlete: athleteId,
      status: 'accepted'
    });
    if (!relationship) return res.status(403).json({ error: 'Accès refusé' });

    const run = await Run.findOne({ _id: runId, user: athleteId });
    if (!run) return res.status(404).json({ error: 'Course non trouvée' });

    res.json(await withStepComparison(run));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

/**
 * PUT /api/coach/athletes/:athleteId/feedback/:kind/:id
 *
 * Le retour du coach sur une séance réalisée — `kind` vaut `run` ou `strength`.
 * Un seul retour, celui du coach : il se modifie, il ne s'empile pas. Un texte
 * vide l'efface.
 */
exports.setSessionFeedback = async (req, res) => {
  try {
    const { athleteId, kind, id } = req.params;
    if (!['run', 'strength'].includes(kind)) return res.status(400).json({ error: 'Type de séance inconnu' });

    const relationship = await CoachAthlete.findOne({ coach: req.user._id, athlete: athleteId, status: 'accepted' });
    if (!relationship) return res.status(403).json({ error: 'Accès refusé' });

    const Model = kind === 'run' ? Run : StrengthSession;
    const session = await Model.findOne({ _id: id, user: athleteId });
    if (!session) return res.status(404).json({ error: 'Séance non trouvée' });

    const text = String(req.body.text || '').trim();
    const hadFeedback = Boolean(session.coachFeedback?.text);
    session.coachFeedback = text ? { text, coach: req.user._id, at: new Date() } : { text: null, coach: null, at: null };
    await session.save();

    // On prévient à la première écriture, pas à chaque correction de virgule.
    if (text && !hadFeedback) {
      await createNotification({
        recipient: athleteId,
        sender: req.user._id,
        type: 'session',
        action: 'session_feedback',
        title: `${req.user.firstName} a commenté ta séance`,
        message: text.length > 120 ? `${text.slice(0, 117)}…` : text,
        actionUrl: kind === 'run' ? `/sorties/${id}` : `/muscu-realisee/${id}`
      });
    }

    res.json({ coachFeedback: session.coachFeedback });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
};

// Récupérer une séance planifiée par ID (pour le coach)
exports.getAthletePlannedSession = async (req, res) => {
  try {
    const { athleteId, planId } = req.params;

    const relationship = await CoachAthlete.findOne({
      coach: req.user._id,
      athlete: athleteId,
      status: 'accepted'
    });
    if (!relationship) return res.status(403).json({ error: 'Accès refusé' });

    const plannedRun = await PlannedRun.findOne({ _id: planId, user: athleteId })
      .populate('linkedOtherActivity')
      .populate('strengthPlan.exercises.exercise', 'name primaryMuscle equipment')
      .populate('strengthPlan.circuit.exercises.exercise', 'name primaryMuscle equipment')
      .populate('strengthPlan.superset.pairs.a.exercise', 'name primaryMuscle equipment')
      .populate('strengthPlan.superset.pairs.b.exercise', 'name primaryMuscle equipment');

    if (!plannedRun) return res.status(404).json({ error: 'Séance non trouvée' });

    res.json(plannedRun);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// Récupérer la StrengthSession liée à une séance planifiée (pour le coach)
exports.getAthleteStrengthSession = async (req, res) => {
  try {
    const { athleteId, plannedId } = req.params;

    const relationship = await CoachAthlete.findOne({
      coach: req.user._id,
      athlete: athleteId,
      status: 'accepted'
    });
    if (!relationship) return res.status(403).json({ error: 'Accès refusé' });

    const session = await StrengthSession.findOne({
      user: athleteId,
      linkedPlannedSession: plannedId
    }).populate('exercises.exercise', 'name primaryMuscle equipment');

    if (!session) return res.status(404).json({ error: 'Séance non trouvée' });

    res.json(session);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

exports.getAthleteStrengthSessionById = async (req, res) => {
  try {
    const { athleteId, sessionId } = req.params;

    const relationship = await CoachAthlete.findOne({
      coach: req.user._id,
      athlete: athleteId,
      status: 'accepted'
    });
    if (!relationship) return res.status(403).json({ error: 'Accès refusé' });

    const session = await StrengthSession.findOne({
      _id: sessionId,
      user: athleteId
    }).populate('exercises.exercise', 'name primaryMuscle equipment');

    if (!session) return res.status(404).json({ error: 'Séance non trouvée' });

    res.json(session);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// Historique des séances muscu réalisées par l'athlète — alimente le
// comparateur de la fiche séance (le coach choisit sa séance de référence,
// le détail est ensuite chargé via getAthleteStrengthSessionById)
exports.getAthleteStrengthHistory = async (req, res) => {
  try {
    const { athleteId } = req.params;

    const relationship = await CoachAthlete.findOne({
      coach: req.user._id,
      athlete: athleteId,
      status: 'accepted'
    });
    if (!relationship) return res.status(403).json({ error: 'Accès refusé' });

    const limit = Math.min(parseInt(req.query.limit) || 20, 50);

    // Uniquement les séances avec des exercices loggés (les imports Strava
    // sans détail n'apportent rien au comparateur)
    const sessions = await StrengthSession.find({
      user: athleteId,
      'exercises.0': { $exists: true }
    })
      .sort({ date: -1 })
      .limit(limit)
      .select('date sessionType exercises.exercise')
      .populate('exercises.exercise', 'name')
      .lean();

    res.json(sessions.map(s => ({
      _id: s._id,
      date: s.date,
      sessionType: s.sessionType,
      exerciseCount: (s.exercises || []).length,
      exerciseIds: (s.exercises || []).map(e => e.exercise?._id?.toString()).filter(Boolean),
      exerciseNames: (s.exercises || []).map(e => e.exercise?.name).filter(Boolean)
    })));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// Dupliquer une séance d'un athlète à une autre date
exports.duplicateAthleteSession = async (req, res) => {
  try {
    const { athleteId, planId } = req.params;
    const { targetDate } = req.body;

    if (!targetDate) {
      return res.status(400).json({ error: 'Date cible requise' });
    }

    const relationship = await CoachAthlete.findOne({
      coach: req.user._id,
      athlete: athleteId,
      status: 'accepted'
    });

    if (!relationship) {
      return res.status(403).json({ error: 'Cet athlète ne fait pas partie de vos athlètes' });
    }

    const source = await PlannedRun.findOne({ _id: planId, user: athleteId }).lean();
    if (!source) {
      return res.status(404).json({ error: 'Séance source non trouvée' });
    }

    const { _id, createdAt, updatedAt, linkedRun, feeling, ...rest } = source;

    const duplicate = await PlannedRun.create({
      ...rest,
      date: new Date(targetDate),
      status: 'planned',
      linkedRun: null,
      feeling: null,
      generatedBy: 'coach',
      createdBy: req.user._id
    });

    const sessionDate = new Date(targetDate).toLocaleDateString('fr-FR', {
      weekday: 'long',
      day: 'numeric',
      month: 'long'
    });
    await createNotification({
      recipient: athleteId,
      sender: req.user._id,
      type: 'session',
      action: 'session_created',
      title: 'Nouvelle séance planifiée',
      message: `${req.user.firstName} ${req.user.lastName} a planifié une séance pour le ${sessionDate}`,
      actionUrl: '/planning'
    });

    res.status(201).json(duplicate);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
};

// Mettre à jour une séance d'un athlète
exports.updateAthleteSession = async (req, res) => {
  try {
    const { athleteId, planId } = req.params;

    // Vérifier que l'athlète appartient au coach
    const relationship = await CoachAthlete.findOne({
      coach: req.user._id,
      athlete: athleteId,
      status: 'accepted'
    });

    if (!relationship) {
      return res.status(403).json({ error: 'Cet athlète ne fait pas partie de vos athlètes' });
    }

    const plannedRun = await PlannedRun.findOneAndUpdate(
      { _id: planId, user: athleteId },
      req.body,
      { new: true, runValidators: true }
    );

    if (!plannedRun) {
      return res.status(404).json({ error: 'Séance non trouvée' });
    }

    // L'athlète a peut-être déjà lu l'ancienne version : il doit savoir qu'elle a changé.
    const sessionDate = new Date(plannedRun.date).toLocaleDateString('fr-FR', {
      weekday: 'long', day: 'numeric', month: 'long'
    });
    await createNotification({
      recipient: athleteId,
      sender: req.user._id,
      type: 'session',
      action: 'session_updated',
      title: 'Séance modifiée',
      message: `${req.user.firstName} ${req.user.lastName} a modifié ta séance du ${sessionDate}`,
      actionUrl: '/planning'
    });

    res.json(plannedRun);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
};

// Supprimer une séance d'un athlète
exports.deleteAthleteSession = async (req, res) => {
  try {
    const { athleteId, planId } = req.params;

    // Vérifier que l'athlète appartient au coach
    const relationship = await CoachAthlete.findOne({
      coach: req.user._id,
      athlete: athleteId,
      status: 'accepted'
    });

    if (!relationship) {
      return res.status(403).json({ error: 'Cet athlète ne fait pas partie de vos athlètes' });
    }

    const plannedRun = await PlannedRun.findOneAndDelete({
      _id: planId,
      user: athleteId
    });

    if (!plannedRun) {
      return res.status(404).json({ error: 'Séance non trouvée' });
    }

    res.json({ message: 'Séance supprimée' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// Supprimer plusieurs séances d'un athlète en une requête (mode sélection du planning).
// Une séance réalisée n'est jamais supprimée, même si son identifiant est envoyé.
const BULK_DELETE_MAX = 500;

exports.deleteAthleteSessions = async (req, res) => {
  try {
    const { athleteId } = req.params;
    const { ids } = req.body || {};

    if (!Array.isArray(ids) || !ids.length || ids.length > BULK_DELETE_MAX) {
      return res.status(400).json({ error: `Indiquez entre 1 et ${BULK_DELETE_MAX} séances à supprimer.` });
    }
    if (!ids.every((id) => typeof id === 'string' && /^[a-f\d]{24}$/i.test(id))) {
      return res.status(400).json({ error: 'Identifiant de séance invalide.' });
    }

    // Vérifier que l'athlète appartient au coach
    const relationship = await CoachAthlete.findOne({
      coach: req.user._id,
      athlete: athleteId,
      status: 'accepted'
    });

    if (!relationship) {
      return res.status(403).json({ error: 'Cet athlète ne fait pas partie de vos athlètes' });
    }

    const { deletedCount } = await PlannedRun.deleteMany({
      _id: { $in: ids },
      user: athleteId,
      status: { $ne: 'completed' }
    });

    res.json({ deleted: deletedCount });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// ── Code d'invitation choisi par le coach ──
//
// Le code est un identifiant public : l'athlète le tape à la main pour rejoindre
// son coach. Il est donc normalisé (majuscules, tirets) pour que « camille-2026 »
// et « CAMILLE-2026 » soient le même code, et vérifié avant d'être enregistré.
const INVITE_CODE_MIN = 4;
const INVITE_CODE_MAX = 16;
const INVITE_CODE_SHAPE = /^[A-Z0-9][A-Z0-9-]*[A-Z0-9]$/;

// Réservés : ce sont les codes qu'on taperait par erreur, ou qui laisseraient
// croire à un compte officiel.
const RESERVED_CODES = new Set([
  'TRAINWISE', 'ADMIN', 'SUPPORT', 'CONTACT', 'COACH', 'ATHLETE', 'TEST', 'DEMO', 'NULL', 'UNDEFINED'
]);

/** Accents retirés, majuscules, espaces et soulignés en tirets, tirets doublés réduits. */
const normalizeInviteCode = (raw) =>
  String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toUpperCase()
    .replace(/[\s_]+/g, '-')
    .replace(/-{2,}/g, '-');

/** Renvoie le motif du refus, ou null si le code est acceptable. */
const inviteCodeProblem = (code) => {
  if (code.length < INVITE_CODE_MIN) return `Le code doit faire au moins ${INVITE_CODE_MIN} caractères.`;
  if (code.length > INVITE_CODE_MAX) return `Le code ne peut pas dépasser ${INVITE_CODE_MAX} caractères.`;
  if (!INVITE_CODE_SHAPE.test(code)) return 'Lettres, chiffres et tirets uniquement, sans tiret au début ni à la fin.';
  if (RESERVED_CODES.has(code)) return 'Ce code est réservé.';
  return null;
};

/** Le code est-il libre ? Le sien ne compte pas comme pris. */
const inviteCodeTaken = async (code, userId) => {
  const holder = await User.findOne({ coachInviteCode: code }).select('_id');
  return Boolean(holder) && holder._id.toString() !== userId.toString();
};

// GET /api/coach/invite/code/check?code=… — disponibilité, pendant la frappe
exports.checkInviteCode = async (req, res) => {
  try {
    const code = normalizeInviteCode(req.query.code);
    const problem = inviteCodeProblem(code);
    if (problem) return res.json({ code, available: false, error: problem });

    const taken = await inviteCodeTaken(code, req.user._id);
    res.json({ code, available: !taken, error: taken ? 'Ce code est déjà pris.' : undefined });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// PUT /api/coach/invite/code — le coach choisit son code
exports.setInviteCode = async (req, res) => {
  try {
    const code = normalizeInviteCode(req.body.code);
    const problem = inviteCodeProblem(code);
    if (problem) return res.status(400).json({ error: problem });

    if (await inviteCodeTaken(code, req.user._id)) {
      return res.status(409).json({ error: 'Ce code est déjà pris.' });
    }

    await User.findByIdAndUpdate(req.user._id, { coachInviteCode: code });
    res.json({ code });
  } catch (error) {
    // Deux coachs qui enregistrent le même code en même temps : l'index unique tranche.
    if (error.code === 11000) return res.status(409).json({ error: 'Ce code vient d\'être pris.' });
    res.status(500).json({ error: error.message });
  }
};

// Générer/régénérer le code d'invitation
exports.generateInviteCode = async (req, res) => {
  try {
    let code = generateUniqueCode();

    // S'assurer que le code est unique
    let existingUser = await User.findOne({ coachInviteCode: code });
    while (existingUser) {
      code = generateUniqueCode();
      existingUser = await User.findOne({ coachInviteCode: code });
    }

    await User.findByIdAndUpdate(req.user._id, { coachInviteCode: code });

    res.json({ code });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// Obtenir le code d'invitation actuel
exports.getInviteCode = async (req, res) => {
  try {
    const user = await User.findById(req.user._id);
    res.json({ code: user.coachInviteCode });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// Envoyer une invitation directe
exports.sendDirectInvite = async (req, res) => {
  try {
    const { athleteId, packageType } = req.body;

    if (!athleteId) {
      return res.status(400).json({ error: 'ID de l\'athlète requis' });
    }

    // Inutile d'inviter si le plan n'a plus de place pour un athlète de plus.
    const room = await athleteRoom(req.user._id);
    if (!room.ok) {
      return res.status(402).json({
        error: `Le plan ${room.plan.name} couvre ${room.limit} athlètes. Changez de plan pour en inviter un de plus.`,
        plan: 'upgrade'
      });
    }

    // Vérifier que l'utilisateur existe et n'est pas un coach
    const athlete = await User.findById(athleteId);
    if (!athlete) {
      return res.status(404).json({ error: 'Utilisateur non trouvé' });
    }

    if (athlete.role === 'coach') {
      return res.status(400).json({ error: 'Un coach ne peut pas être invité comme athlète' });
    }

    // Vérifier si l'athlète a déjà un coach
    const existingCoach = await CoachAthlete.findOne({
      athlete: athleteId,
      status: 'accepted'
    });

    if (existingCoach) {
      return res.status(400).json({ error: 'Cet athlète a déjà un coach' });
    }

    // Vérifier s'il y a déjà une relation existante (peu importe le status)
    const existingRelation = await CoachAthlete.findOne({
      coach: req.user._id,
      athlete: athleteId
    });

    let invitation;

    if (existingRelation) {
      if (existingRelation.status === 'pending') {
        return res.status(400).json({ error: 'Une invitation est déjà en attente pour cet athlète' });
      }

      if (existingRelation.status === 'rejected') {
        // Réutiliser la relation rejetée et la remettre en pending
        existingRelation.status = 'pending';
        existingRelation.packageType = packageType || 'silver';
        existingRelation.invitedAt = new Date();
        existingRelation.respondedAt = null;
        await existingRelation.save();
        invitation = existingRelation;
      } else {
        // La relation est déjà acceptée (ne devrait pas arriver car vérifié plus haut)
        return res.status(400).json({ error: 'Cet athlète fait déjà partie de votre équipe' });
      }
    } else {
      // Créer une nouvelle invitation
      invitation = await CoachAthlete.create({
        coach: req.user._id,
        athlete: athleteId,
        inviteMethod: 'direct',
        packageType: packageType || 'silver'
      });
    }

    const populatedInvitation = await CoachAthlete.findById(invitation._id)
      .populate('athlete', 'firstName lastName email profilePicture');

    // Créer notification pour l'athlète (le push est géré dans createNotification)
    await createNotification({
      recipient: athleteId,
      sender: req.user._id,
      type: 'invitation',
      action: 'coach_invited',
      title: 'Nouvelle invitation coach',
      message: `${req.user.firstName} ${req.user.lastName} vous invite à rejoindre son équipe`,
      actionUrl: '/profile'
    });

    res.status(201).json(populatedInvitation);
  } catch (error) {
    if (error.code === 11000) {
      return res.status(400).json({ error: 'Une relation existe déjà avec cet athlète' });
    }
    res.status(500).json({ error: error.message });
  }
};

// Obtenir les invitations en attente envoyées par le coach
// ===== Demandes d'abonnement (athlète → coach) =====

const PACKAGE_LABELS = {
  bronze: { name: 'Suivi', price: '49,99€' },
  silver: { name: 'Perf', price: '79,99€' },
  gold: { name: 'Élite', price: '149,99€' }
};

// GET /api/coach/subscription-requests — demandes en attente de validation
exports.getSubscriptionRequests = async (req, res) => {
  try {
    const requests = await CoachAthlete.find({
      coach: req.user._id,
      status: 'requested'
    }).populate('athlete', 'firstName lastName email profilePicture runningLevel vma ftp css raceIndexes')
      .sort({ invitedAt: -1 });

    res.json(requests.filter(r => r.athlete));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// POST /api/coach/subscription-requests/:id/respond — accepter ou refuser une demande
exports.respondSubscriptionRequest = async (req, res) => {
  try {
    const { action } = req.body;
    if (!['accept', 'decline'].includes(action)) {
      return res.status(400).json({ error: 'Action invalide' });
    }

    const request = await CoachAthlete.findOne({
      _id: req.params.id,
      coach: req.user._id,
      status: 'requested'
    }).populate('athlete', 'firstName lastName');
    if (!request) {
      return res.status(404).json({ error: 'Demande introuvable' });
    }

    if (action === 'accept') {
      const room = await athleteRoom(req.user._id);
      if (!room.ok) {
        return res.status(402).json({
          error: `Le plan ${room.plan.name} couvre ${room.limit} athlètes. Changez de plan pour en accepter un de plus.`,
          plan: 'upgrade'
        });
      }
    }

    request.status = action === 'accept' ? 'accepted' : 'rejected';
    request.respondedAt = new Date();
    await request.save();

    // Notifie l'athlète du verdict, avec un lien vers le chat si accepté
    const coach = await User.findById(req.user._id).select('firstName lastName');
    const pkg = PACKAGE_LABELS[request.packageType] || { name: request.packageType };
    if (action === 'accept') {
      const Conversation = require('../models/conversation.model');
      const conversation = await Conversation.findOrCreateDirect(request.athlete._id, req.user._id);
      await createNotification({
        recipient: request.athlete._id,
        sender: req.user._id,
        type: 'subscription_request',
        action: 'subscription_accepted',
        title: 'Demande acceptée 🎉',
        message: `${coach.firstName} a accepté ta demande d'abonnement ${pkg.name}. Ouvre le chat pour finaliser ensemble !`,
        actionUrl: `/chat/${conversation._id}`
      });
    } else {
      await createNotification({
        recipient: request.athlete._id,
        sender: req.user._id,
        type: 'subscription_request',
        action: 'subscription_declined',
        title: 'Demande d\'abonnement',
        message: `${coach.firstName} ne peut pas donner suite à ta demande ${pkg.name} pour le moment.`,
        actionUrl: '/discover-coach'
      });
    }

    res.json({ success: true, status: request.status });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

exports.getPendingInvitations = async (req, res) => {
  try {
    const invitations = await CoachAthlete.find({
      coach: req.user._id,
      status: 'pending'
    }).populate('athlete', 'firstName lastName email profilePicture');

    res.json(invitations.filter(i => i.athlete));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// Obtenir les compétitions d'un athlète
exports.getAthleteCompetitions = async (req, res) => {
  try {
    const { athleteId } = req.params;
    const { status } = req.query;

    const relationship = await CoachAthlete.findOne({
      coach: req.user._id,
      athlete: athleteId,
      status: 'accepted'
    });
    if (!relationship) {
      return res.status(403).json({ error: 'Cet athlète ne fait pas partie de vos athlètes' });
    }

    const query = { user: athleteId };
    if (status) query.status = status;

    const competitions = await Competition.find(query).sort({ date: 1 });
    res.json(competitions);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// Modifier les références d'un athlète : FTP (vélo, watts) et CSS (natation, s / 100 m).
// null efface la valeur ; un champ absent n'est pas touché.
exports.updateAthleteReferences = async (req, res) => {
  try {
    const { athleteId } = req.params;

    const relationship = await CoachAthlete.findOne({
      coach: req.user._id,
      athlete: athleteId,
      status: 'accepted'
    });
    if (!relationship) return res.status(403).json({ error: 'Accès refusé' });

    const updates = {};
    const { ftp, css } = req.body;
    if (ftp !== undefined) {
      if (ftp !== null && (typeof ftp !== 'number' || ftp < 50 || ftp > 600)) {
        return res.status(400).json({ error: 'FTP invalide (50-600 W)' });
      }
      updates.ftp = ftp === null ? null : Math.round(ftp);
    }
    if (css !== undefined) {
      if (css !== null && (typeof css !== 'number' || css < 50 || css > 300)) {
        return res.status(400).json({ error: 'CSS invalide (0:50 à 5:00 / 100 m)' });
      }
      updates.css = css === null ? null : Math.round(css);
    }

    const athlete = await User.findByIdAndUpdate(athleteId, updates, { new: true, select: 'ftp css' });
    res.json({ ftp: athlete.ftp, css: athlete.css });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// Modifier la VMA d'un athlète
exports.updateAthleteVma = async (req, res) => {
  try {
    const { athleteId } = req.params;
    const { vma } = req.body;

    const relationship = await CoachAthlete.findOne({
      coach: req.user._id,
      athlete: athleteId,
      status: 'accepted'
    });
    if (!relationship) return res.status(403).json({ error: 'Accès refusé' });

    if (!vma || vma < 8 || vma > 30) {
      return res.status(400).json({ error: 'VMA invalide (8-30 km/h)' });
    }

    const athlete = await User.findByIdAndUpdate(
      athleteId,
      { vma },
      { new: true, select: 'vma' }
    );

    res.json({ vma: athlete.vma, updatedSessions: await refreshPacesFor(athleteId, req.user) });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// Indices de course d'un athlète (0 à 6), utilisés par le calcul d'allure du club
exports.updateAthleteRaceIndexes = async (req, res) => {
  try {
    const { athleteId } = req.params;
    const relationship = await CoachAthlete.findOne({ coach: req.user._id, athlete: athleteId, status: 'accepted' });
    if (!relationship) return res.status(403).json({ error: 'Accès refusé' });

    const raceIndexes = {};
    for (const key of ['k5', 'k10', 'half', 'marathon']) {
      const raw = req.body?.[key];
      if (raw === null || raw === undefined || raw === '') {
        raceIndexes[key] = null;
        continue;
      }
      const value = Number(raw);
      if (!Number.isInteger(value) || value < 0 || value > 6) {
        return res.status(400).json({ error: 'Un indice va de 0 à 6' });
      }
      raceIndexes[key] = value;
    }

    const athlete = await User.findByIdAndUpdate(athleteId, { raceIndexes }, { new: true, select: 'raceIndexes' });
    res.json({ raceIndexes: athlete.raceIndexes, updatedSessions: await refreshPacesFor(athleteId, req.user) });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// Retirer un athlète
exports.removeAthlete = async (req, res) => {
  try {
    const { athleteId } = req.params;

    const relation = await CoachAthlete.findOne({
      coach: req.user._id,
      athlete: athleteId
    });

    if (!relation) {
      return res.status(404).json({ error: 'Relation non trouvée' });
    }

    await endRelation(relation, 'coach');

    res.json({ message: 'Athlète retiré avec succès' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// Rechercher des utilisateurs pour invitation
exports.searchUsers = async (req, res) => {
  try {
    // Le site envoie `q`, l'app `query`.
    const term = searchTerm(req.query.query ?? req.query.q);

    if (!term) {
      return res.json([]);
    }

    const users = await User.find({
      $and: [
        { role: { $ne: 'coach' } }, // Exclure les coachs
        { _id: { $ne: req.user._id } }, // Exclure soi-même
        { $or: userSearchConditions(term) }
      ]
    })
    .select('firstName lastName email profilePicture')
    .limit(10);

    // Vérifier lesquels ont déjà une relation avec ce coach
    const athleteIds = users.map(u => u._id);
    const existingRelations = await CoachAthlete.find({
      coach: req.user._id,
      athlete: { $in: athleteIds }
    });

    const relationMap = {};
    existingRelations.forEach(rel => {
      relationMap[rel.athlete.toString()] = rel.status;
    });

    // Vérifier lesquels ont déjà un coach
    const existingCoaches = await CoachAthlete.find({
      athlete: { $in: athleteIds },
      status: 'accepted'
    });

    const hasCoachMap = {};
    existingCoaches.forEach(rel => {
      hasCoachMap[rel.athlete.toString()] = true;
    });

    const usersWithStatus = users.map(u => ({
      ...withoutEmailUnlessSearched(u.toObject(), term),
      relationStatus: relationMap[u._id.toString()] || null,
      hasCoach: hasCoachMap[u._id.toString()] || false
    }));

    res.json(usersWithStatus);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// Statistiques du coach
/**
 * GET /api/coach/stats/weekly?weeks=8
 *
 * Séances planifiées et faites, semaine par semaine, pour les athlètes suivis.
 * Les totaux d'un coach ne disent rien de sa semaine : c'est l'écart entre ce
 * qui était prévu et ce qui a été fait qui l'intéresse.
 */
exports.getWeeklyStats = async (req, res) => {
  try {
    const weeks = Math.min(26, Math.max(4, Number(req.query.weeks) || 8));

    // Lundi de la semaine en cours, puis on remonte de `weeks - 1` semaines.
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() - ((start.getDay() + 6) % 7) - (weeks - 1) * 7);

    const links = await CoachAthlete.find({ coach: req.user._id, status: 'accepted' }).select('athlete').lean();
    const athletes = links.map((link) => link.athlete);

    const rows = athletes.length
      ? await PlannedRun.aggregate([
          { $match: { user: { $in: athletes }, date: { $gte: start } } },
          {
            $group: {
              _id: { year: { $isoWeekYear: '$date' }, week: { $isoWeek: '$date' } },
              planned: { $sum: 1 },
              done: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] } }
            }
          }
        ])
      : [];

    const byKey = new Map(rows.map((row) => [`${row._id.year}-${row._id.week}`, row]));

    // Une entrée par semaine, même vide : un trou dans la courbe est une information.
    const series = Array.from({ length: weeks }, (_, index) => {
      const monday = new Date(start);
      monday.setDate(start.getDate() + index * 7);
      const thursday = new Date(monday);
      thursday.setDate(monday.getDate() + 3); // le jeudi tombe toujours dans la bonne semaine ISO
      const year = thursday.getUTCFullYear();
      const week = Math.ceil(((thursday - new Date(Date.UTC(year, 0, 1))) / 86400000 + 1) / 7);
      const row = byKey.get(`${year}-${week}`);
      return {
        start: monday.toISOString().slice(0, 10),
        label: `S${week}`,
        planned: row ? row.planned : 0,
        done: row ? row.done : 0
      };
    });

    const totals = series.reduce((sum, item) => ({ planned: sum.planned + item.planned, done: sum.done + item.done }), { planned: 0, done: 0 });

    res.json({
      weeks: series,
      totals,
      // La semaine en cours est incomplète : on l'exclut du taux, sinon il s'effondre chaque lundi.
      completionRate: (() => {
        const past = series.slice(0, -1).reduce((sum, item) => ({ planned: sum.planned + item.planned, done: sum.done + item.done }), { planned: 0, done: 0 });
        return past.planned ? Math.round((past.done / past.planned) * 100) : null;
      })()
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

/**
 * GET /api/coach/form
 *
 * La forme de chaque athlète suivi, pour trier la liste de l'écran Stats :
 * seulement la charge (7 jours face à 28), le détail vient à l'ouverture.
 */
exports.getFormSummaries = async (req, res) => {
  try {
    const links = await CoachAthlete.find({ coach: req.user._id, status: 'accepted' }).select('athlete').lean();
    res.json(await computeFormSummaries(links.map((link) => link.athlete)));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

/**
 * GET /api/coach/athletes/:athleteId/form?weeks=8
 *
 * Tout l'écran Stats d'un athlète : forme du moment, charge semaine par
 * semaine (et la semaine prochaine telle que planifiée), FC en endurance,
 * ressenti, km par intensité, progression en muscu, et les repères.
 */
exports.getAthleteForm = async (req, res) => {
  try {
    const { athleteId } = req.params;
    const relationship = await CoachAthlete.findOne({ coach: req.user._id, athlete: athleteId, status: 'accepted' }).select('_id').lean();
    if (!relationship) return res.status(403).json({ error: 'Accès refusé' });

    const weeks = Math.min(26, Math.max(4, Number(req.query.weeks) || 8));
    const form = await computeAthleteForm(athleteId, { weeks });
    if (!form) return res.status(404).json({ error: 'Athlète introuvable' });
    res.json(form);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

exports.getCoachStats = async (req, res) => {
  try {
    const [totalAthletes, pendingInvitations] = await Promise.all([
      CoachAthlete.countDocuments({ coach: req.user._id, status: 'accepted' }),
      CoachAthlete.countDocuments({ coach: req.user._id, status: 'pending' })
    ]);

    // Séances créées cette semaine
    const today = new Date();
    const weekStart = new Date(today);
    weekStart.setDate(today.getDate() - today.getDay() + 1);
    weekStart.setHours(0, 0, 0, 0);

    const sessionsThisWeek = await PlannedRun.countDocuments({
      createdBy: req.user._id,
      createdAt: { $gte: weekStart }
    });

    // Total de séances créées
    const totalSessions = await PlannedRun.countDocuments({
      createdBy: req.user._id
    });

    res.json({
      totalAthletes,
      pendingInvitations,
      sessionsCreatedThisWeek: sessionsThisWeek,
      sessionsCreatedTotal: totalSessions
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

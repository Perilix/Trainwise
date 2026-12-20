const mongoose = require('mongoose');
const Prepa = require('../models/prepa.model');
const SessionTemplate = require('../models/sessionTemplate.model');
const PlannedRun = require('../models/plannedRun.model');
const User = require('../models/user.model');
const CoachAthlete = require('../models/coachAthlete.model');
const { WEEK_TYPES, PREPA_COLORS } = require('../constants/weekTypes');
const { plannedRunPayload } = require('../services/templateAssign.service');
const { applyContext } = require('../services/paceResolver');
const { createNotification } = require('./notification.controller');

const DAY_MS = 24 * 60 * 60 * 1000;
const TEMPLATE_FIELDS = 'name sport sessionType targetDistance targetDuration';

const isId = (value) => mongoose.isValidObjectId(value);
const dayMonth = (date) => new Date(date).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', timeZone: 'UTC' });
const dayKey = (date) => new Date(date).toISOString().slice(0, 10);

// Le lundi (à midi UTC) de la semaine du jour donné « AAAA-MM-JJ ». Midi : à
// minuit, le fuseau du serveur peut faire basculer la séance d'un jour.
const mondayOf = (isoDay) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(isoDay || ''));
  if (!match) return null;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12));
  if (isNaN(date.getTime())) return null;
  const offset = (date.getUTCDay() + 6) % 7; // lundi = 0
  return new Date(date.getTime() - offset * DAY_MS);
};

// Ne garde que ce que le coach a le droit d'écrire, et les séances types qui lui appartiennent.
const cleanWeeks = async (weeks, coachId) => {
  if (!Array.isArray(weeks)) return [];
  const ids = [...new Set(weeks.flatMap((w) => (w.sessions || []).map((s) => String(s.template))).filter(isId))];
  const allowed = new Set(
    (await SessionTemplate.find({ _id: { $in: ids }, $or: [{ coach: coachId }, { isPublic: true }] }).select('_id').lean())
      .map((t) => String(t._id))
  );

  return weeks.slice(0, 52).map((week) => ({
    type: WEEK_TYPES.includes(week.type) ? week.type : null,
    sessions: (week.sessions || [])
      .map((s) => ({ day: Number(s.day), template: String(s.template) }))
      .filter((s) => Number.isInteger(s.day) && s.day >= 0 && s.day <= 6 && allowed.has(s.template))
      .sort((a, b) => a.day - b.day)
  }));
};

const findOwn = (id, coachId) => (isId(id) ? Prepa.findOne({ _id: id, coach: coachId }) : null);

exports.listPrepas = async (req, res) => {
  try {
    const prepas = await Prepa.find({ coach: req.user._id })
      .sort({ updatedAt: -1 })
      .populate('weeks.sessions.template', TEMPLATE_FIELDS);
    res.json(prepas);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

exports.getPrepa = async (req, res) => {
  try {
    const prepa = await findOwn(req.params.id, req.user._id);
    if (!prepa) return res.status(404).json({ error: 'Prépa non trouvée' });
    await prepa.populate('weeks.sessions.template', TEMPLATE_FIELDS);
    res.json(prepa);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

exports.createPrepa = async (req, res) => {
  try {
    const prepa = await Prepa.create({
      coach: req.user._id,
      name: req.body.name,
      description: req.body.description || '',
      color: PREPA_COLORS.includes(req.body.color) ? req.body.color : 'bleu',
      weeks: await cleanWeeks(req.body.weeks, req.user._id)
    });
    res.status(201).json(prepa);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
};

exports.updatePrepa = async (req, res) => {
  try {
    const prepa = await findOwn(req.params.id, req.user._id);
    if (!prepa) return res.status(404).json({ error: 'Prépa non trouvée' });

    if (req.body.name !== undefined) prepa.name = req.body.name;
    if (req.body.description !== undefined) prepa.description = req.body.description || '';
    if (PREPA_COLORS.includes(req.body.color)) prepa.color = req.body.color;
    if (req.body.weeks !== undefined) prepa.weeks = await cleanWeeks(req.body.weeks, req.user._id);
    await prepa.save();
    res.json(prepa);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
};

// Supprimer une prépa ne retire rien des plannings : les séances déjà programmées restent.
exports.deletePrepa = async (req, res) => {
  try {
    const prepa = await findOwn(req.params.id, req.user._id);
    if (!prepa) return res.status(404).json({ error: 'Prépa non trouvée' });
    await prepa.deleteOne();
    res.json({ message: 'Prépa supprimée' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

exports.duplicatePrepa = async (req, res) => {
  try {
    const prepa = await findOwn(req.params.id, req.user._id);
    if (!prepa) return res.status(404).json({ error: 'Prépa non trouvée' });
    const copy = await Prepa.create({
      coach: req.user._id,
      name: `${prepa.name} (copie)`.slice(0, 80),
      description: prepa.description,
      color: prepa.color,
      weeks: prepa.toObject().weeks
    });
    res.status(201).json(copy);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
};

// Les athlètes demandés que ce coach suit réellement.
const followedAthletes = async (coachId, athleteIds) => {
  const ids = [...new Set((Array.isArray(athleteIds) ? athleteIds : []).map(String).filter(isId))];
  if (!ids.length) return [];
  const relations = await CoachAthlete.find({ coach: coachId, athlete: { $in: ids }, status: 'accepted' }).select('athlete').lean();
  return User.find({ _id: { $in: relations.map((r) => r.athlete) } }).select('firstName lastName vma ftp css raceIndexes').lean();
};

// Les jours (AAAA-MM-JJ) où la prépa pose une séance, à partir du lundi de départ.
const scheduledDays = (prepa, monday) =>
  prepa.weeks.flatMap((week, weekIndex) =>
    week.sessions.map((session) => ({
      weekIndex,
      weekType: week.type,
      template: session.template,
      date: new Date(monday.getTime() + (weekIndex * 7 + session.day) * DAY_MS)
    }))
  );

// Séances d'autres prépas encore à faire sur la période, par athlète.
const otherPrepaSessions = (athleteIds, from, to) =>
  PlannedRun.find({
    user: { $in: athleteIds },
    status: 'planned',
    'prepa.assignment': { $ne: null },
    date: { $gte: new Date(from.getTime() - DAY_MS / 2), $lte: new Date(to.getTime() + DAY_MS / 2) }
  }).select('user date prepa').lean();

/**
 * Avant de programmer : pour chaque athlète, les prépas déjà en cours sur la
 * période et le nombre de jours où les deux portent une séance.
 */
exports.previewSchedule = async (req, res) => {
  try {
    const prepa = await findOwn(req.params.id, req.user._id);
    if (!prepa) return res.status(404).json({ error: 'Prépa non trouvée' });
    const monday = mondayOf(req.body.startDate);
    if (!monday) return res.status(400).json({ error: 'Date de début invalide' });

    const days = scheduledDays(prepa, monday);
    const end = new Date(monday.getTime() + (Math.max(prepa.weeks.length, 1) * 7 - 1) * DAY_MS);
    const athletes = await followedAthletes(req.user._id, req.body.athleteIds);
    const wanted = new Set(days.map((d) => dayKey(d.date)));
    const existing = athletes.length ? await otherPrepaSessions(athletes.map((a) => a._id), monday, end) : [];

    const conflicts = athletes.map((athlete) => {
      const mine = existing.filter((session) => String(session.user) === String(athlete._id));
      const byPrepa = new Map();
      for (const session of mine) {
        if (!wanted.has(dayKey(session.date))) continue;
        const key = String(session.prepa.assignment);
        const entry = byPrepa.get(key) || { name: session.prepa.name, label: session.prepa.label, days: new Set() };
        entry.days.add(dayKey(session.date));
        byPrepa.set(key, entry);
      }
      return {
        athleteId: athlete._id,
        firstName: athlete.firstName,
        prepas: [...byPrepa.values()].map((p) => ({ name: p.name, label: p.label, sharedDays: p.days.size }))
      };
    });

    res.json({
      start: dayKey(monday),
      end: dayKey(end),
      sessions: days.length,
      conflicts: conflicts.filter((c) => c.prepas.length)
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

const LABELS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/**
 * Programmer une prépa : toutes ses séances entrent dans le planning de chaque
 * athlète, à partir du lundi de la semaine de `startDate`.
 *
 * `conflict` : « choice » (défaut) laisse en place les séances des autres
 * prépas, l'athlète choisit ; « replace » retire celles qui tombent les mêmes
 * jours et ne sont pas encore faites.
 */
exports.schedulePrepa = async (req, res) => {
  try {
    const prepa = await findOwn(req.params.id, req.user._id);
    if (!prepa) return res.status(404).json({ error: 'Prépa non trouvée' });
    const monday = mondayOf(req.body.startDate);
    if (!monday) return res.status(400).json({ error: 'Date de début invalide' });

    const athletes = await followedAthletes(req.user._id, req.body.athleteIds);
    if (!athletes.length) return res.status(400).json({ error: 'Aucun athlète à programmer' });

    const days = scheduledDays(prepa, monday);
    if (!days.length) return res.status(400).json({ error: 'Cette prépa ne contient aucune séance' });

    const templates = await SessionTemplate.find({ _id: { $in: days.map((d) => d.template) } });
    const templateById = new Map(templates.map((t) => [String(t._id), t]));
    const end = new Date(monday.getTime() + (prepa.weeks.length * 7 - 1) * DAY_MS);
    const wanted = new Set(days.map((d) => dayKey(d.date)));
    const replace = req.body.conflict === 'replace';
    const coachName = `${req.user.firstName} ${req.user.lastName}`.trim();

    let created = 0;
    let removed = 0;
    for (const athlete of athletes) {
      const others = await otherPrepaSessions([athlete._id], monday, end);

      if (replace) {
        const ids = others.filter((session) => wanted.has(dayKey(session.date))).map((session) => session._id);
        if (ids.length) removed += (await PlannedRun.deleteMany({ _id: { $in: ids } })).deletedCount;
      }

      // Première lettre libre parmi les prépas de l'athlète sur la période, faites ou non :
      // une séance déjà réalisée garde sa lettre, la nouvelle prépa ne doit pas la reprendre.
      const running = await PlannedRun.distinct('prepa.label', {
        user: athlete._id,
        'prepa.assignment': { $ne: null },
        date: { $gte: new Date(Math.min(Date.now(), monday.getTime()) - DAY_MS) }
      });
      const label = [...LABELS].find((letter) => !running.includes(letter)) || 'A';
      const assignment = new mongoose.Types.ObjectId();

      const docs = days
        .filter((day) => templateById.has(String(day.template)))
        .map((day) => {
          const payload = plannedRunPayload(templateById.get(String(day.template)), athlete, {
            date: day.date,
            coachId: req.user._id,
            extra: {
              weekNumber: day.weekIndex + 1,
              prepa: {
                ref: prepa._id,
                assignment,
                name: prepa.name,
                label,
                color: prepa.color || 'bleu',
                week: day.weekIndex + 1,
                weekType: day.weekType
              }
            }
          });
          // Semaine de récupération ou de reprise : les allures arrivent déjà allégées.
          applyContext(payload, { plannedWeekType: day.weekType });
          return payload;
        });
      if (!docs.length) continue;

      await PlannedRun.insertMany(docs);
      created += docs.length;

      await createNotification({
        recipient: athlete._id,
        sender: req.user._id,
        type: 'session',
        action: 'week_published',
        title: 'Nouvelle prépa au planning',
        message: `${coachName} t'a programmé « ${prepa.name} » : ${docs.length} séances, du ${dayMonth(monday)} au ${dayMonth(end)}`,
        actionUrl: '/planning'
      });
    }

    prepa.usageCount = (prepa.usageCount || 0) + athletes.length;
    prepa.lastUsedAt = new Date();
    await prepa.save();

    res.status(201).json({
      created,
      removed,
      athletes: athletes.length,
      // Séances types supprimées depuis : elles ne peuvent plus être programmées.
      missing: days.filter((day) => !templateById.has(String(day.template))).length,
      start: dayKey(monday),
      end: dayKey(end)
    });
  } catch (error) {
    console.error('Error scheduling prepa:', error);
    res.status(400).json({ error: error.message });
  }
};

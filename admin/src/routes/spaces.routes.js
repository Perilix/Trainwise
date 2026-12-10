const express = require('express');
const mongoose = require('mongoose');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const Space = require('../models/space.model');
const User = require('../models/user.model');
const CoachAthlete = require('../models/coachAthlete.model');
const { SPACE_FEATURES } = require('../config/spaceFeatures');

const DEFAULT_COLOR = '#7B1E3A';

// « Bordeaux Athlé » → « bordeaux-athle ».
const slugify = (value) =>
  String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

const cleanColor = (value) => (/^#[0-9a-fA-F]{6}$/.test(value || '') ? value.toUpperCase() : DEFAULT_COLOR);

// Cases cochées + clés saisies à la main, sans doublon.
const cleanFeatures = (checked, extra) => {
  const fromBoxes = [].concat(checked || []);
  const fromText = String(extra || '').split(/[\s,;]+/);
  return [...new Set([...fromBoxes, ...fromText].map(slugify).filter(Boolean))];
};

const validId = (id) => mongoose.isValidObjectId(id);

router.get('/', requireAuth, async (req, res) => {
  const spaces = await Space.find().sort({ name: 1 }).lean();
  const counts = await User.aggregate([
    { $match: { space: { $in: spaces.map((s) => s._id) } } },
    { $group: { _id: '$space', count: { $sum: 1 } } }
  ]);
  const countById = Object.fromEntries(counts.map((c) => [String(c._id), c.count]));

  res.render('spaces', {
    spaces: spaces.map((s) => ({ ...s, members: countById[String(s._id)] || 0 })),
    defaultColor: DEFAULT_COLOR,
    error: req.query.error || null
  });
});

router.post('/', requireAuth, async (req, res) => {
  const name = String(req.body.name || '').trim();
  const slug = slugify(req.body.slug || name);
  if (!name || !slug) return res.redirect('/spaces?error=nom');
  if (await Space.exists({ slug })) return res.redirect('/spaces?error=existe');

  const space = await Space.create({ name, slug, color: cleanColor(req.body.color) });
  res.redirect(`/spaces/${space._id}`);
});

router.get('/:id', requireAuth, async (req, res) => {
  if (!validId(req.params.id)) return res.redirect('/spaces');
  const space = await Space.findById(req.params.id).lean();
  if (!space) return res.redirect('/spaces');

  const members = await User.find({ space: space._id }).sort({ role: 1, lastName: 1 }).select('firstName lastName email role').lean();

  // Les athlètes qui héritent de l'espace par leur coach, pour voir qui est concerné.
  const coachIds = members.filter((m) => m.role === 'coach').map((m) => m._id);
  const inherited = coachIds.length
    ? await CoachAthlete.countDocuments({ coach: { $in: coachIds }, status: 'accepted' })
    : 0;

  // Coachs qu'on peut encore rattacher (ceux d'un autre espace restent proposés, avec la mention).
  const coaches = await User.find({ role: 'coach', space: { $ne: space._id } })
    .sort({ lastName: 1, firstName: 1 })
    .select('firstName lastName email space')
    .lean();

  const known = SPACE_FEATURES.map((f) => f.key);
  res.render('space-detail', {
    space,
    members,
    inherited,
    coaches,
    knownFeatures: SPACE_FEATURES,
    extraFeatures: (space.features || []).filter((key) => !known.includes(key)),
    saved: req.query.saved === '1',
    error: req.query.error || null
  });
});

router.post('/:id', requireAuth, async (req, res) => {
  if (!validId(req.params.id)) return res.redirect('/spaces');
  const space = await Space.findById(req.params.id);
  if (!space) return res.redirect('/spaces');

  const name = String(req.body.name || '').trim();
  const slug = slugify(req.body.slug || name);
  if (!name || !slug) return res.redirect(`/spaces/${space._id}?error=nom`);
  if (await Space.exists({ slug, _id: { $ne: space._id } })) return res.redirect(`/spaces/${space._id}?error=existe`);

  space.name = name;
  space.slug = slug;
  space.color = cleanColor(req.body.color);
  space.features = cleanFeatures(req.body.features, req.body.extraFeatures);
  space.active = req.body.active === 'on';
  space.notes = String(req.body.notes || '').slice(0, 2000);
  await space.save();

  res.redirect(`/spaces/${space._id}?saved=1`);
});

// Rattacher un compte : un coach choisi dans la liste, ou n'importe quel compte par son e-mail.
router.post('/:id/members', requireAuth, async (req, res) => {
  if (!validId(req.params.id) || !(await Space.exists({ _id: req.params.id }))) return res.redirect('/spaces');

  const email = String(req.body.email || '').trim().toLowerCase();
  const user = email
    ? await User.findOne({ email })
    : validId(req.body.userId)
      ? await User.findById(req.body.userId)
      : null;
  if (!user) return res.redirect(`/spaces/${req.params.id}?error=compte`);

  await User.updateOne({ _id: user._id }, { space: req.params.id });
  res.redirect(`/spaces/${req.params.id}?saved=1`);
});

router.post('/:id/members/:userId/remove', requireAuth, async (req, res) => {
  if (validId(req.params.id) && validId(req.params.userId)) {
    await User.updateOne({ _id: req.params.userId, space: req.params.id }, { space: null });
  }
  res.redirect(`/spaces/${req.params.id}?saved=1`);
});

// Supprimer un espace détache d'abord ses membres : aucun compte n'est touché autrement.
router.post('/:id/delete', requireAuth, async (req, res) => {
  if (validId(req.params.id)) {
    await User.updateMany({ space: req.params.id }, { space: null });
    await Space.deleteOne({ _id: req.params.id });
  }
  res.redirect('/spaces');
});

module.exports = router;

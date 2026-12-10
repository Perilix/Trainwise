const Space = require('../models/space.model');
const User = require('../models/user.model');
const CoachAthlete = require('../models/coachAthlete.model');

// Ce que les applications reçoivent d'un espace : jamais les notes internes.
const publicSpace = (space) => ({
  id: space._id,
  name: space.name,
  slug: space.slug,
  color: space.color,
  features: space.features
});

/**
 * L'espace dont relève un compte, ou `null`.
 *
 * Un compte rattaché à la main l'emporte. Sinon un athlète hérite de l'espace
 * d'un de ses coachs : dès qu'un coach accepté en a un, l'athlète en fait
 * partie. Avec plusieurs coachs dans des espaces différents, c'est la relation
 * la plus ancienne qui décide, pour que la réponse ne change pas d'un appel à
 * l'autre.
 */
const spaceDocFor = async (user) => {
  if (!user) return null;

  if (user.space) {
    const own = await Space.findOne({ _id: user.space, active: true });
    if (own) return own;
  }

  const relations = await CoachAthlete.find({ athlete: user._id, status: 'accepted' })
    .sort({ invitedAt: 1 })
    .select('coach');
  if (!relations.length) return null;

  const coaches = await User.find({ _id: { $in: relations.map((r) => r.coach) }, space: { $ne: null } }).select('space');
  if (!coaches.length) return null;

  const spaceByCoach = new Map(coaches.map((c) => [String(c._id), c.space]));
  const spaces = await Space.find({ _id: { $in: coaches.map((c) => c.space) }, active: true });
  const byId = new Map(spaces.map((s) => [String(s._id), s]));

  for (const relation of relations) {
    const space = byId.get(String(spaceByCoach.get(String(relation.coach))));
    if (space) return space;
  }
  return null;
};

const spaceFor = async (user) => {
  const space = await spaceDocFor(user);
  return space ? publicSpace(space) : null;
};

const hasFeature = async (user, feature) => {
  const space = await spaceDocFor(user);
  return Boolean(space && space.features.includes(feature));
};

module.exports = { spaceFor, hasFeature, publicSpace };

// Recherche d'utilisateurs par nom ou par adresse e-mail.
//
// Deux garde-fous :
//  - le terme saisi est échappé avant d'entrer dans une expression régulière, pour qu'un motif
//    coûteux (« (a+)+$ ») ne bloque pas la base ;
//  - l'adresse e-mail ne répond qu'à une saisie complète et exacte. Une recherche partielle
//    (« @gmail », « dup ») permettrait de dresser la liste des adresses de tous les comptes.

const MAX_TERM_LENGTH = 80;
const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Terme de recherche nettoyé, ou `null` s'il est inutilisable (absent, trop court, pas une chaîne). */
const searchTerm = (raw) => {
  if (typeof raw !== 'string') return null;
  const term = raw.trim().slice(0, MAX_TERM_LENGTH);
  return term.length >= 2 ? term : null;
};

const isFullEmail = (term) => EMAIL_SHAPE.test(term);

/** Conditions `$or` Mongo pour un terme déjà passé par `searchTerm`. */
const userSearchConditions = (term) => {
  if (isFullEmail(term)) {
    return [{ email: { $regex: `^${escapeRegex(term)}$`, $options: 'i' } }];
  }
  const pattern = escapeRegex(term);
  return [
    { firstName: { $regex: pattern, $options: 'i' } },
    { lastName: { $regex: pattern, $options: 'i' } }
  ];
};

/**
 * Retire l'adresse e-mail d'un résultat, sauf si la recherche portait sur cette adresse exacte :
 * celui qui la connaît déjà peut la revoir, les autres n'apprennent rien.
 */
const withoutEmailUnlessSearched = (user, term) => {
  const { email, ...rest } = user;
  return isFullEmail(term) && typeof email === 'string' && email.toLowerCase() === term.toLowerCase()
    ? { ...rest, email }
    : rest;
};

module.exports = { escapeRegex, searchTerm, isFullEmail, userSearchConditions, withoutEmailUnlessSearched };

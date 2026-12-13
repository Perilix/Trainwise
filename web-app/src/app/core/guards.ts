import { inject } from '@angular/core';
import { CanActivateFn, Router, UrlTree } from '@angular/router';

import { AuthService } from './auth.service';

/**
 * Barrière commune à l'application connectée : sans session, la connexion ; avec une adresse
 * à confirmer, l'écran du code. Renvoie `null` quand le compte peut entrer.
 */
function entryRedirect(auth: AuthService, router: Router): UrlTree | null {
  if (!auth.user()) return router.createUrlTree(['/connexion']);
  if (auth.needsEmailVerification()) return router.createUrlTree(['/verification-email']);
  return null;
}

export const authGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  return entryRedirect(auth, router) ?? true;
};

/** L'espace coach est réservé au rôle coach ; un athlète y est renvoyé vers son accueil. */
export const coachGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  const redirect = entryRedirect(auth, router);
  if (redirect) return redirect;
  return auth.isCoach() ? true : router.createUrlTree(['/accueil']);
};

export const athleteGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  const redirect = entryRedirect(auth, router);
  if (redirect) return redirect;
  return auth.isCoach() ? router.createUrlTree(['/coach']) : true;
};

/** Écrans de connexion : un utilisateur déjà connecté est renvoyé chez lui, ou vers la confirmation de son adresse. */
export const guestGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  if (!auth.user()) return true;
  return router.createUrlTree([auth.homeUrl()]);
};

/** Écran du code de confirmation : réservé aux comptes connectés dont l'adresse reste à confirmer. */
export const verifyEmailGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  if (!auth.user()) return router.createUrlTree(['/connexion']);
  return auth.needsEmailVerification() ? true : router.createUrlTree([auth.homeUrl()]);
};

/** Réserve un écran aux comptes dont l'espace possède la fonctionnalité. */
export const featureGuard =
  (feature: string, fallback: string): CanActivateFn =>
  () => {
    const auth = inject(AuthService);
    const router = inject(Router);
    const redirect = entryRedirect(auth, router);
    if (redirect) return redirect;
    return auth.hasFeature(feature) ? true : router.createUrlTree([fallback]);
  };

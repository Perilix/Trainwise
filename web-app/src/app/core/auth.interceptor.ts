import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, throwError } from 'rxjs';

import { AuthService } from './auth.service';

/** Ajoute le jeton sur chaque appel API, déconnecte proprement sur un 401 et renvoie à la confirmation d'adresse sur un 403 `EMAIL_NOT_VERIFIED`. */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const auth = inject(AuthService);
  const token = auth.token;
  const request = token ? req.clone({ setHeaders: { Authorization: `Bearer ${token}` } }) : req;

  return next(request).pipe(
    catchError((error: unknown) => {
      if (error instanceof HttpErrorResponse && error.status === 401 && !req.url.includes('/api/auth/login')) {
        auth.onUnauthorized();
      }
      if (
        error instanceof HttpErrorResponse &&
        error.status === 403 &&
        (error.error as { code?: string } | null)?.code === 'EMAIL_NOT_VERIFIED'
      ) {
        auth.onEmailNotVerified();
      }
      return throwError(() => error);
    }),
  );
};

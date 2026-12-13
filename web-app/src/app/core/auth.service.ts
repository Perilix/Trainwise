import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Observable, tap } from 'rxjs';

import type { ApiUser, AuthResponse } from './api-types';
import { ApiService } from './api.service';

const TOKEN_KEY = 'trainwise.token';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);

  private readonly _user = signal<ApiUser | null>(null);
  private readonly _ready = signal(false);

  readonly user = this._user.asReadonly();
  /** Vrai une fois la session restaurée (ou constatée absente) : évite de rediriger trop tôt. */
  readonly ready = this._ready.asReadonly();
  readonly isCoach = computed(() => this._user()?.role === 'coach');
  readonly initials = computed(() => {
    const user = this._user();
    if (!user) return '';
    return `${user.firstName?.[0] ?? ''}${user.lastName?.[0] ?? ''}`.toUpperCase();
  });
  readonly fullName = computed(() => {
    const user = this._user();
    return user ? `${user.firstName} ${user.lastName}`.trim() : '';
  });
  /** Espace (club, structure) du compte, ou `null` : l'application standard. */
  readonly space = computed(() => this._user()?.space ?? null);
  /** Compte connecté dont l'adresse reste à confirmer. Absent ou `true` : rien à faire (anciens comptes, Google, Apple). */
  readonly needsEmailVerification = computed(() => this._user()?.emailVerified === false);
  /** Écran d'arrivée du compte : la confirmation d'adresse tant qu'elle est due, sinon l'accueil de son rôle. */
  readonly homeUrl = computed(() => {
    if (this.needsEmailVerification()) return '/verification-email';
    return this.isCoach() ? '/coach' : '/accueil';
  });

  /** Heure du dernier envoi de code connu de cette page, pour le compte à rebours du renvoi. */
  private codeSentAt = 0;

  constructor() {
    // La couleur de l'espace teinte ses fonctionnalités réservées (`--space` dans styles.scss).
    effect(() => {
      const color = this.space()?.color;
      const root = document.documentElement.style;
      if (color && /^#[0-9a-f]{6}$/i.test(color)) root.setProperty('--space', color);
      else root.removeProperty('--space');
    });
  }

  /** Vrai si l'espace du compte possède la fonctionnalité. L'API refait le contrôle de son côté. */
  hasFeature(feature: string): boolean {
    return !!this.space()?.features.includes(feature);
  }

  get token(): string | null {
    try {
      return localStorage.getItem(TOKEN_KEY);
    } catch {
      return null;
    }
  }

  /** Restaure la session au démarrage de l'app. */
  restore(): Promise<void> {
    if (!this.token) {
      this._ready.set(true);
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      this.api.get<ApiUser | { user: ApiUser }>('/api/auth/me').subscribe({
        next: (payload) => {
          this._user.set('user' in payload ? payload.user : payload);
          this._ready.set(true);
          resolve();
        },
        error: () => {
          this.clearToken();
          this._ready.set(true);
          resolve();
        },
      });
    });
  }

  /** Jeton émis par le back-office : remplace la session courante. Renvoie faux si le jeton est refusé. */
  async impersonate(token: string): Promise<boolean> {
    try {
      localStorage.setItem(TOKEN_KEY, token);
    } catch {
      return false;
    }
    this._user.set(null);
    this.api.invalidate();
    await this.restore();
    return !!this._user();
  }

  login(email: string, password: string): Observable<AuthResponse> {
    return this.api.post<AuthResponse>('/api/auth/login', { email, password }).pipe(tap((res) => this.accept(res)));
  }

  /** Connexion ou inscription avec Google : le jeton vient de Google Identity Services. */
  googleSignIn(idToken: string) {
    return this.api.post<AuthResponse>('/api/auth/google', { idToken }).pipe(tap((res) => this.accept(res)));
  }

  register(body: { email: string; password: string; firstName: string; lastName: string; role: 'athlete' | 'coach' }) {
    return this.api.post<AuthResponse>('/api/auth/register', body).pipe(
      tap((res) => {
        this.accept(res);
        // L'inscription vient d'envoyer le premier code.
        if (res.user.emailVerified === false) this.codeSentAt = Date.now();
      }),
    );
  }

  /** Confirme l'adresse avec le code à 6 chiffres reçu par mail. */
  verifyEmail(code: string) {
    return this.api.post<{ emailVerified: boolean }>('/api/auth/verify-email', { code }).pipe(
      tap(() => {
        const user = this._user();
        if (user) this._user.set({ ...user, emailVerified: true });
        this.api.invalidate();
      }),
    );
  }

  /** Renvoie un code. L'API refuse (429 `RESEND_TOO_SOON`) moins de 60 s après le dernier envoi. */
  resendVerification() {
    return this.api
      .post<{ sent: boolean; email: string }>('/api/auth/resend-verification')
      .pipe(tap(() => (this.codeSentAt = Date.now())));
  }

  /** Secondes à attendre avant de pouvoir redemander un code, d'après le dernier envoi connu. */
  resendWait(): number {
    return Math.max(0, 60 - Math.floor((Date.now() - this.codeSentAt) / 1000));
  }

  forgotPassword(email: string) {
    return this.api.post<{ message?: string }>('/api/auth/forgot-password', { email });
  }

  resetPassword(token: string, password: string) {
    return this.api.post<{ message?: string }>(`/api/auth/reset-password/${encodeURIComponent(token)}`, { password });
  }

  updateProfile(patch: Partial<ApiUser>) {
    return this.api.patch<ApiUser | { user: ApiUser }>('/api/auth/profile', patch).pipe(
      tap((payload) => {
        const user = payload && 'user' in payload ? payload.user : (payload as ApiUser);
        if (user) this._user.set(user);
        this.api.invalidate();
      }),
    );
  }

  /** Changement d'adresse : le mot de passe actuel confirme que c'est bien le titulaire. */
  changeEmail(email: string, password: string) {
    return this.api.patch<{ email: string }>('/api/auth/email', { email, password }).pipe(
      tap(({ email: saved }) => {
        const user = this._user();
        if (user) this._user.set({ ...user, email: saved ?? email });
        // Compte non confirmé : l'API vient d'envoyer un nouveau code à la nouvelle adresse.
        if (user?.emailVerified === false) this.codeSentAt = Date.now();
      }),
    );
  }

  changePassword(currentPassword: string, newPassword: string) {
    return this.api.patch('/api/auth/password', { currentPassword, newPassword });
  }

  /** Suppression définitive du compte (exigée par les stores). */
  deleteAccount() {
    return this.api.delete('/api/auth/account');
  }

  logout() {
    this.codeSentAt = 0;
    this.clearToken();
    this._user.set(null);
    this.api.invalidate();
    void this.router.navigate(['/connexion']);
  }

  /** Session invalidée côté serveur : on repart proprement sur l'écran de connexion. */
  onUnauthorized() {
    if (!this.token) return;
    this.clearToken();
    this._user.set(null);
    void this.router.navigate(['/connexion']);
  }

  /** L'API refuse l'accès tant que l'adresse n'est pas confirmée (403 `EMAIL_NOT_VERIFIED`). */
  onEmailNotVerified() {
    const user = this._user();
    if (!user) return;
    if (user.emailVerified !== false) this._user.set({ ...user, emailVerified: false });
    void this.router.navigate(['/verification-email']);
  }

  private accept(res: AuthResponse) {
    try {
      localStorage.setItem(TOKEN_KEY, res.token);
    } catch {
      /* navigation privée : la session ne survivra pas au rechargement */
    }
    this._user.set(res.user);
    this.api.invalidate();
  }

  private clearToken() {
    try {
      localStorage.removeItem(TOKEN_KEY);
    } catch {
      /* rien à nettoyer */
    }
  }
}

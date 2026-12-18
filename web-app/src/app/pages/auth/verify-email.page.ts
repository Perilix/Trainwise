import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';

import { ApiError } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { ToastService } from '../../core/toast.service';
import { AuthLayoutComponent } from './auth-layout.component';

/**
 * Après une inscription par mot de passe : le compte existe, mais l'adresse reste à confirmer
 * avec le code à 6 chiffres reçu par mail (valable 10 minutes, 5 essais par code).
 */
@Component({
  selector: 'tw-verify-email',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AuthLayoutComponent, FormsModule],
  template: `
    <tw-auth-layout>
      <div class="titles">
        <h1>Confirme ton adresse email</h1>
        <p class="body muted">
          On a envoyé un code à 6 chiffres à <strong class="address">{{ auth.user()?.email }}</strong
          >. Il est valable 10 minutes.
        </p>
      </div>

      @if (editing()) {
        <form (ngSubmit)="saveEmail()">
          <div class="field">
            <label for="newEmail">Nouvelle adresse</label>
            <input
              id="newEmail"
              name="newEmail"
              type="email"
              class="input"
              autocomplete="email"
              placeholder="ton@email.com"
              [(ngModel)]="newEmail"
              required
            />
          </div>
          <div class="field">
            <label for="password">Mot de passe</label>
            <input
              id="password"
              name="password"
              type="password"
              class="input"
              autocomplete="current-password"
              placeholder="Ton mot de passe"
              [(ngModel)]="password"
              required
            />
          </div>

          @if (error()) {
            <p class="error small">{{ error() }}</p>
          }

          <button class="btn btn-primary btn-block" type="submit" [disabled]="busy() || !newEmail.trim() || !password">
            {{ busy() ? 'Envoi…' : 'Changer et renvoyer le code' }}
          </button>
        </form>

        <p class="foot body">
          <button type="button" class="link" (click)="closeEdit()">Revenir au code</button>
        </p>
      } @else {
        <form (ngSubmit)="submit()">
          <div class="field">
            <label for="code">Code de confirmation</label>
            <input
              id="code"
              name="code"
              type="text"
              class="input code"
              inputmode="numeric"
              autocomplete="one-time-code"
              pattern="[0-9]*"
              placeholder="000000"
              autofocus
              [value]="code()"
              (input)="onCode($event)"
            />
          </div>

          @if (error()) {
            <p class="error small">{{ error() }}</p>
          }
          @if (notice()) {
            <p class="done small">{{ notice() }}</p>
          }

          <button class="btn btn-primary btn-block" type="submit" [disabled]="busy() || code().length !== 6">
            {{ busy() ? 'Vérification…' : 'Confirmer' }}
          </button>
        </form>

        <p class="foot body">
          <span class="muted">Rien reçu ?</span>
          @if (wait() > 0) {
            <span class="muted num">Renvoyer le code dans {{ wait() }} s</span>
          } @else {
            <button type="button" class="link" [disabled]="resending()" (click)="resend()">
              {{ resending() ? 'Envoi…' : 'Renvoyer le code' }}
            </button>
          }
        </p>
        <p class="hint small muted">Pense à regarder les indésirables.</p>
      }

      <p class="links small">
        @if (!editing()) {
          <button type="button" class="link" (click)="openEdit()">Corriger mon adresse</button>
        }
        <button type="button" class="link" (click)="auth.logout()">Se déconnecter</button>
      </p>
    </tw-auth-layout>
  `,
  styles: [
    `
      .titles {
        display: flex;
        flex-direction: column;
        gap: 4px;
      }

      h1 {
        font-size: 30px;
        line-height: 38px;
        font-weight: 600;
        letter-spacing: -0.02em;
      }

      .address {
        color: var(--ink);
        font-weight: 600;
        overflow-wrap: anywhere;
      }

      form {
        display: flex;
        flex-direction: column;
        gap: 14px;
        margin-top: 32px;
      }

      .field > label {
        color: var(--ink);
      }

      .code {
        height: 56px;
        text-align: center;
        font-size: 24px;
        font-weight: 600;
        letter-spacing: 0.4em;
        font-variant-numeric: tabular-nums;
      }

      .code::placeholder {
        font-weight: 500;
      }

      .error {
        color: var(--danger);
        margin: 0;
      }

      .done {
        margin: 0;
        padding: 10px 14px;
        border-radius: var(--r-md);
        background: var(--success-soft);
        color: var(--success-ink);
      }

      .btn {
        margin-top: 10px;
      }

      .link {
        color: var(--accent-ink);
        font-weight: 600;
      }

      .link:hover:not(:disabled) {
        color: var(--ink);
      }

      .link:disabled {
        opacity: 0.5;
        cursor: not-allowed;
      }

      .foot {
        display: flex;
        align-items: center;
        justify-content: center;
        flex-wrap: wrap;
        gap: 6px;
        margin-top: 24px;
      }

      .hint {
        text-align: center;
        margin-top: 6px;
      }

      .links {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 20px;
        margin-top: 28px;
      }

      .links .link {
        font-weight: 500;
      }

      @media (max-width: 900px) {
        /* Titre à l'échelle de l'app mobile. */
        h1 {
          font-family: 'GulfsDisplay', 'Poppins', sans-serif;
          font-size: 28px;
          line-height: 36px;
          font-weight: 400;
        }

        form {
          margin-top: 28px;
        }

        .code {
          letter-spacing: 0.3em;
        }

        .link {
          min-height: 44px;
        }

        .links {
          flex-wrap: wrap;
          gap: 4px 20px;
          margin-top: 16px;
        }
      }
    `,
  ],
})
export class VerifyEmailPage {
  protected readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);

  readonly code = signal('');
  readonly busy = signal(false);
  readonly resending = signal(false);
  readonly error = signal('');
  readonly notice = signal('');
  /** Secondes restantes avant de pouvoir redemander un code. */
  readonly wait = signal(this.auth.resendWait());

  // Correction de l'adresse (faute de frappe à l'inscription)
  readonly editing = signal(false);
  newEmail = '';
  password = '';

  constructor() {
    const timer = setInterval(() => {
      if (this.wait() > 0) this.wait.update((s) => s - 1);
    }, 1000);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
  }

  /** Ne garde que les chiffres : un code collé avec des espaces ou un tiret passe quand même. */
  onCode(event: Event) {
    const input = event.target as HTMLInputElement;
    const digits = input.value.replace(/\D/g, '').slice(0, 6);
    if (input.value !== digits) input.value = digits;
    this.code.set(digits);
  }

  submit() {
    if (this.busy() || this.code().length !== 6) return;
    this.error.set('');
    this.notice.set('');
    this.busy.set(true);
    this.auth.verifyEmail(this.code()).subscribe({
      next: () => {
        this.busy.set(false);
        this.toast.success('Adresse confirmée.');
        void this.router.navigate([this.auth.homeUrl()], { replaceUrl: true });
      },
      error: (err: unknown) => {
        this.busy.set(false);
        this.code.set('');
        this.error.set(err instanceof ApiError ? err.message : 'Vérification impossible.');
      },
    });
  }

  resend() {
    if (this.resending() || this.wait() > 0) return;
    this.error.set('');
    this.notice.set('');
    this.resending.set(true);
    this.auth.resendVerification().subscribe({
      next: (res) => {
        this.resending.set(false);
        this.code.set('');
        this.wait.set(60);
        this.notice.set(`Nouveau code envoyé à ${res.email || this.auth.user()?.email}.`);
      },
      error: (err: unknown) => {
        this.resending.set(false);
        if (err instanceof ApiError && err.code === 'RESEND_TOO_SOON') this.wait.set(Math.ceil(err.retryAfter ?? 60));
        this.error.set(err instanceof ApiError ? err.message : 'Envoi impossible.');
      },
    });
  }

  openEdit() {
    this.error.set('');
    this.notice.set('');
    this.newEmail = '';
    this.password = '';
    this.editing.set(true);
  }

  closeEdit() {
    this.error.set('');
    this.editing.set(false);
  }

  /** `PATCH /api/auth/email` : pour un compte non confirmé, l'API envoie d'elle-même un code à la nouvelle adresse. */
  saveEmail() {
    if (this.busy() || !this.newEmail.trim() || !this.password) return;
    this.error.set('');
    this.busy.set(true);
    this.auth.changeEmail(this.newEmail.trim(), this.password).subscribe({
      next: () => {
        this.busy.set(false);
        this.password = '';
        this.code.set('');
        this.wait.set(this.auth.resendWait());
        this.editing.set(false);
        this.notice.set(`Nouveau code envoyé à ${this.auth.user()?.email}.`);
      },
      error: (err: unknown) => {
        this.busy.set(false);
        this.error.set(err instanceof ApiError ? err.message : "Changement d'adresse impossible.");
      },
    });
  }
}

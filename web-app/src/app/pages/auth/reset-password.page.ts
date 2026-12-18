import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';

import { ApiError } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { AuthLayoutComponent } from './auth-layout.component';

/** Arrivée depuis le lien du mail « mot de passe oublié » : `/reset-password/:token`. */
@Component({
  selector: 'tw-reset-password',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AuthLayoutComponent, FormsModule, RouterLink],
  template: `
    <tw-auth-layout>
      <div class="titles">
        <h1>Nouveau mot de passe</h1>
        <p class="body muted">Choisis-en un d'au moins 6 caractères.</p>
      </div>

      @if (done()) {
        <p class="done body">C'est enregistré. Tu peux te connecter avec ton nouveau mot de passe, sur le site comme dans l'app.</p>
      } @else {
        <form (ngSubmit)="submit()">
          <div class="field">
            <label for="password">Nouveau mot de passe</label>
            <input id="password" name="password" type="password" class="input" autocomplete="new-password" [(ngModel)]="password" required />
          </div>
          <div class="field">
            <label for="confirm">Confirmation</label>
            <input id="confirm" name="confirm" type="password" class="input" autocomplete="new-password" [(ngModel)]="confirm" required />
          </div>
          @if (error()) {
            <p class="error small">{{ error() }}</p>
          }
          <button class="btn btn-primary btn-block" type="submit" [disabled]="busy()">
            {{ busy() ? 'Enregistrement…' : 'Enregistrer' }}
          </button>
        </form>
      }

      <p class="foot body">
        @if (expired()) {
          <a routerLink="/mot-de-passe-oublie">Demander un nouveau lien</a>
        } @else {
          <a routerLink="/connexion">Aller à la connexion</a>
        }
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

      form {
        display: flex;
        flex-direction: column;
        gap: 14px;
        margin-top: 32px;
      }

      .field > label {
        color: var(--ink);
      }

      .done {
        margin-top: 28px;
        padding: 14px;
        border-radius: var(--r-md);
        background: var(--success-soft);
        color: var(--success-ink);
      }

      .error {
        color: var(--danger);
        margin: 0;
      }

      .foot {
        display: flex;
        justify-content: center;
        margin-top: 24px;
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

        .foot {
          flex-wrap: wrap;
        }

        .foot a {
          min-height: 44px;
          display: inline-flex;
          align-items: center;
        }
      }
    `,
  ],
})
export class ResetPasswordPage {
  private readonly auth = inject(AuthService);
  private readonly token = inject(ActivatedRoute).snapshot.paramMap.get('token') ?? '';

  password = '';
  confirm = '';
  readonly busy = signal(false);
  readonly done = signal(false);
  readonly expired = signal(false);
  readonly error = signal('');

  submit() {
    if (this.busy()) return;
    if (this.password.length < 6) return this.error.set('Le mot de passe doit contenir au moins 6 caractères.');
    if (this.password !== this.confirm) return this.error.set('Les deux mots de passe ne sont pas identiques.');
    this.busy.set(true);
    this.error.set('');
    this.auth.resetPassword(this.token, this.password).subscribe({
      next: () => {
        this.busy.set(false);
        this.done.set(true);
      },
      error: (err: unknown) => {
        this.busy.set(false);
        this.expired.set(err instanceof ApiError && err.status === 400);
        this.error.set(err instanceof ApiError ? err.message : 'Enregistrement impossible.');
      },
    });
  }
}

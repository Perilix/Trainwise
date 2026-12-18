import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

import { ApiError } from '../../core/api.service';
import { formatDayMonthYear } from '../../core/format';
import { load } from '../../core/load';
import { ToastService } from '../../core/toast.service';
import { AthleteService } from '../../data/athlete.service';
import { AvatarComponent } from '../../ui/avatar.component';
import { IconComponent } from '../../ui/icon.component';
import { PageHeaderComponent } from '../../ui/page-header.component';
import { StateViewComponent } from '../../ui/state-view.component';

/** Mon coach : qui me suit, depuis quand, rejoindre un coach par son code, ou arrêter le suivi. */
@Component({
  selector: 'tw-athlete-my-coach',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AvatarComponent, IconComponent, PageHeaderComponent, RouterLink, StateViewComponent],
  template: `
    <main class="page">
      <tw-page-header title="Mon coach" />

      @if (coach.loading()) {
        <tw-state kind="loading" />
      } @else if (coach.error()) {
        <tw-state kind="error" [message]="coach.error()">
          <button class="btn btn-ghost btn-sm" (click)="coach.reload()">Réessayer</button>
        </tw-state>
      } @else {
        <div class="col">
          @if (coach.data(); as current) {
            <section class="card card-pad">
              <div class="row">
                <tw-avatar [initials]="initials(current)" [src]="current.profilePicture ?? ''" tone="violet" [size]="56" />
                <div class="stack grow">
                  <span class="h2">{{ current.firstName }} {{ current.lastName }}</span>
                  <span class="small muted">{{ sinceLabel(current.connectedSince) }}</span>
                </div>
                <span class="chip chip-coach">Coach</span>
              </div>
              <a class="btn btn-ghost btn-block" routerLink="/messages">
                <tw-icon name="chat" [size]="18" />
                Écrire à mon coach
              </a>
            </section>

            <section class="card card-pad">
              <h2 class="h2">Arrêter le suivi</h2>
              <p class="body muted">
                Ton coach ne verra plus tes séances et ne pourra plus t'en programmer. Tes sorties, tes séances déjà prévues et votre discussion restent dans ton
                compte. Tu pourras rejoindre un autre coach ensuite.
              </p>
              <button class="btn btn-danger" type="button" (click)="confirming.set(true)">Arrêter le suivi</button>
            </section>
          } @else {
            <section class="card card-pad">
              <div class="row">
                <span class="tile"><tw-icon name="user" [size]="22" /></span>
                <div class="stack grow">
                  <span class="h2">Aucun coach pour l'instant</span>
                  <span class="small muted">Ton coach te donne un code d'invitation : saisis-le ici pour le rejoindre.</span>
                </div>
              </div>
              <form class="join" (submit)="$event.preventDefault(); join()">
                <input class="input code" aria-label="Code du coach" placeholder="Code du coach" autocapitalize="characters" [value]="code()" (input)="code.set(text($event))" />
                <button class="btn btn-primary" type="submit" [disabled]="busy() || !code().trim()">{{ busy() ? 'Vérification…' : 'Rejoindre' }}</button>
              </form>
              @if (error()) {
                <p class="err small" role="alert">{{ error() }}</p>
              }
            </section>
          }
        </div>
      }

      @if (confirming() && coach.data(); as current) {
        <div class="scrim" (click)="cancel()">
          <div class="modal card" role="dialog" aria-modal="true" aria-labelledby="leave-title" (click)="$event.stopPropagation()">
            <h2 class="h2" id="leave-title">Arrêter le suivi avec {{ current.firstName }} ?</h2>
            <ul class="body muted">
              <li>{{ current.firstName }} ne verra plus tes séances et ne pourra plus t'en programmer.</li>
              <li>Tu quittes ses groupes et leurs discussions.</li>
              <li>Tes sorties, tes séances déjà prévues et votre discussion restent dans ton compte.</li>
            </ul>
            @if (error()) {
              <p class="err small" role="alert">{{ error() }}</p>
            }
            <div class="modal-actions">
              <button class="btn btn-ghost" type="button" [disabled]="busy()" (click)="cancel()">Annuler</button>
              <button class="btn btn-danger" type="button" [disabled]="busy()" (click)="leave(current.firstName)">{{ busy() ? 'Arrêt…' : 'Arrêter le suivi' }}</button>
            </div>
          </div>
        </div>
      }
    </main>
  `,
  styles: [
    `
      .page {
        flex: 1;
        min-width: 0;
        padding: var(--page-pad);
        display: flex;
        flex-direction: column;
        gap: 20px;
      }

      .col {
        width: 100%;
        max-width: 560px;
        display: flex;
        flex-direction: column;
        gap: 16px;
      }

      .card-pad {
        display: flex;
        flex-direction: column;
        gap: 16px;
      }

      .row {
        display: flex;
        align-items: center;
        gap: 14px;
      }

      .tile {
        flex: none;
        width: 46px;
        height: 46px;
        border-radius: var(--r-md);
        background: var(--subtle);
        display: grid;
        place-items: center;
      }

      .btn-danger {
        align-self: flex-start;
      }

      .join {
        display: flex;
        gap: 10px;
      }

      .code {
        text-transform: uppercase;
        letter-spacing: 0.08em;
        font-weight: 600;
      }

      .code::placeholder {
        text-transform: none;
        letter-spacing: 0;
        font-weight: 400;
      }

      .err {
        margin: 0;
        color: var(--danger);
      }

      .scrim {
        position: fixed;
        inset: 0;
        background: var(--overlay);
        display: flex;
        align-items: center;
        justify-content: center;
        z-index: 40;
      }

      .modal {
        width: 480px;
        max-width: calc(100vw - 48px);
        padding: 24px;
        display: flex;
        flex-direction: column;
        gap: 14px;
      }

      .modal ul {
        margin: 0;
        padding-left: 18px;
        display: flex;
        flex-direction: column;
        gap: 6px;
      }

      .modal-actions {
        display: flex;
        justify-content: flex-end;
        gap: 10px;
        margin-top: 6px;
      }

      @media (max-width: 900px) {
        .col {
          max-width: none;
        }

        .row {
          gap: 12px;
        }

        .btn-danger {
          align-self: stretch;
        }

        .join {
          flex-direction: column;
        }

        /* Fenêtre en feuille basse, au-dessus de la barre d'onglets. */
        .scrim {
          align-items: flex-end;
          z-index: 60;
        }

        .modal {
          width: 100%;
          max-width: none;
          max-height: 88vh;
          overflow-y: auto;
          border-radius: var(--r-xl) var(--r-xl) 0 0;
          padding: 20px 16px calc(20px + env(safe-area-inset-bottom));
        }

        .modal-actions .btn {
          flex: 1;
          align-self: auto;
        }
      }
    `,
  ],
})
export class AthleteMyCoachPage {
  private readonly athlete = inject(AthleteService);
  private readonly toast = inject(ToastService);

  readonly coach = load(() => this.athlete.coach$());
  readonly code = signal('');
  readonly confirming = signal(false);
  readonly busy = signal(false);
  readonly error = signal('');

  text(event: Event) {
    return (event.target as HTMLInputElement).value;
  }

  initials(coach: { firstName?: string; lastName?: string }) {
    return `${coach.firstName?.[0] ?? ''}${coach.lastName?.[0] ?? ''}`.toUpperCase();
  }

  sinceLabel(since?: string | null) {
    const date = since ? new Date(since) : null;
    return date && !Number.isNaN(date.getTime()) ? `Te suit depuis le ${formatDayMonthYear(date)}` : 'Te suit sur Trainwise';
  }

  join() {
    if (this.busy() || !this.code().trim()) return;
    this.busy.set(true);
    this.error.set('');
    this.athlete.joinCoach(this.code()).subscribe({
      next: () => {
        this.busy.set(false);
        this.code.set('');
        this.toast.success('Coach rejoint.');
        this.coach.reload(true);
      },
      error: (err: unknown) => {
        this.busy.set(false);
        this.error.set(err instanceof ApiError ? err.message : 'Ce code ne correspond à aucun coach.');
      },
    });
  }

  cancel() {
    if (this.busy()) return;
    this.error.set('');
    this.confirming.set(false);
  }

  leave(firstName: string) {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    this.athlete.leaveCoach().subscribe({
      next: () => {
        this.busy.set(false);
        this.confirming.set(false);
        this.toast.success(`Suivi avec ${firstName} arrêté.`);
        this.coach.reload(true);
      },
      error: (err: unknown) => {
        this.busy.set(false);
        this.error.set(err instanceof ApiError ? err.message : 'Arrêt impossible pour le moment.');
      },
    });
  }
}

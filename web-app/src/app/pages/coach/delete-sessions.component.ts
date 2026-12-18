import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';

import { formatDayShort } from '../../core/format';
import type { PlannedSession } from '../../domain/athlete.types';
import { IconComponent } from '../../ui/icon.component';

/**
 * Mode suppression du planning : la file des séances choisies dans le calendrier,
 * le raccourci « Tout à partir du… » et la confirmation. Le parent garde la sélection.
 */
@Component({
  selector: 'tw-delete-sessions',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent],
  template: `
    <section class="card card-pad panel">
      <div class="head">
        <h2 class="h2">À supprimer</h2>
        @if (sessions().length) {
          <button type="button" class="link" (click)="cleared.emit()">Tout désélectionner</button>
        }
      </div>

      @if (sessions().length) {
        <div class="queue">
          @for (session of sessions(); track session.id) {
            <div class="item">
              <div class="stack grow">
                <span class="h3 truncate">{{ session.title }}</span>
                <span class="small muted">{{ day(session.date) }}</span>
              </div>
              <button class="icon-btn" type="button" (click)="removed.emit(session)" [attr.aria-label]="'Retirer ' + session.title + ' de la sélection'">
                <tw-icon name="close" [size]="16" />
              </button>
            </div>
          }
        </div>
      } @else {
        <p class="body muted">Cliquez sur les séances à supprimer dans le calendrier. Elles s’ajoutent ici.</p>
      }

      <button class="btn btn-ghost btn-block from" type="button" [disabled]="loadingFrom() || busy()" (click)="takeFrom.emit()">
        <tw-icon name="calendar" [size]="16" />
        {{ loadingFrom() ? 'Recherche…' : 'Tout à partir du ' + day(from()) }}
      </button>
      <button class="btn btn-block delete" type="button" [disabled]="!sessions().length || busy()" (click)="asking.set(true)">
        <tw-icon name="trash" [size]="18" />
        {{ sessions().length ? 'Supprimer ' + count() : 'Supprimer' }}
      </button>
      <p class="small muted">Les séances déjà réalisées ne peuvent pas être sélectionnées.</p>
    </section>

    @if (asking() && sessions().length) {
      <div class="scrim" (click)="close()">
        <div class="modal card" role="dialog" aria-modal="true" aria-labelledby="del-heading" (click)="$event.stopPropagation()">
          <h2 id="del-heading" class="title">Supprimer {{ count() }} ?</h2>
          <p class="body strong">{{ range() }}</p>
          <p class="body muted">
            {{ sessions().length > 1 ? 'Elles disparaîtront' : 'Elle disparaîtra' }} du planning de {{ athlete() }}. Cette action est définitive.
          </p>
          <div class="foot">
            <button class="btn btn-ghost" type="button" [disabled]="busy()" (click)="close()">Revenir à la sélection</button>
            <button class="btn delete" type="button" [disabled]="busy()" (click)="confirmed.emit()">{{ busy() ? 'Suppression…' : 'Supprimer' }}</button>
          </div>
        </div>
      </div>
    }
  `,
  styles: [
    `
      .panel {
        display: flex;
        flex-direction: column;
        gap: 14px;
      }

      .head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        min-height: 32px;
      }

      .link {
        font-size: 13px;
        font-weight: 500;
        color: var(--accent-ink);
      }

      .link:hover {
        color: var(--ink);
      }

      .queue {
        display: flex;
        flex-direction: column;
        max-height: 352px;
        overflow-y: auto;
        overscroll-behavior: contain;
      }

      .item {
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 10px 0;
      }

      .item + .item {
        border-top: 1px solid var(--border);
      }

      .icon-btn {
        width: 32px;
        height: 32px;
        display: flex;
        align-items: center;
        justify-content: center;
        border-radius: var(--r-sm);
        color: var(--text2);
        flex-shrink: 0;
      }

      .icon-btn:hover {
        background: var(--subtle);
        color: var(--ink);
      }

      .from {
        padding: 0 10px;
        font-size: 13px;
      }

      /* Rouge plein dans les deux thèmes : le rouge clair du thème sombre ne porterait pas le blanc. */
      .delete {
        background: #dc2626;
        border-color: #dc2626;
        color: #ffffff;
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
        width: 440px;
        max-width: calc(100vw - 48px);
        padding: 26px;
        border-radius: var(--r-xl);
        display: flex;
        flex-direction: column;
        gap: 8px;
      }

      .title {
        font-size: 22px;
        line-height: 30px;
        font-weight: 600;
      }

      .strong {
        font-weight: 500;
      }

      .foot {
        display: flex;
        justify-content: flex-end;
        gap: 10px;
        margin-top: 16px;
      }

      @media (max-width: 900px) {
        .icon-btn {
          width: 44px;
          height: 44px;
        }

        .link {
          min-height: 44px;
        }

        .item .stack {
          min-width: 0;
        }

        .from {
          white-space: normal;
        }

        /* La confirmation devient une feuille basse, au-dessus de la barre d'onglets. */
        .scrim {
          align-items: flex-end;
          z-index: 60;
        }

        .modal {
          width: 100%;
          max-width: none;
          max-height: 88vh;
          overflow-y: auto;
          padding: 22px 16px calc(20px + env(safe-area-inset-bottom));
          border-radius: var(--r-xl) var(--r-xl) 0 0;
          border-bottom: 0;
        }

        .foot {
          flex-direction: column-reverse;
        }
      }
    `,
  ],
})
export class DeleteSessionsComponent {
  /** Séances choisies, triées par date. */
  readonly sessions = input.required<PlannedSession[]>();
  /** Jour sélectionné dans le calendrier : point de départ du raccourci. */
  readonly from = input.required<string>();
  readonly athlete = input('l’athlète');
  readonly busy = input(false);
  readonly loadingFrom = input(false);

  readonly removed = output<PlannedSession>();
  readonly cleared = output<void>();
  readonly takeFrom = output<void>();
  readonly confirmed = output<void>();

  readonly asking = signal(false);

  readonly count = computed(() => `${this.sessions().length} séance${this.sessions().length > 1 ? 's' : ''}`);
  readonly range = computed(() => {
    const list = this.sessions();
    const first = formatDayShort(list[0].date).toLowerCase();
    const last = formatDayShort(list[list.length - 1].date).toLowerCase();
    return first === last ? `Le ${first}` : `Du ${first} au ${last}`;
  });

  day(iso: string) {
    return formatDayShort(iso).toLowerCase();
  }

  close() {
    if (!this.busy()) this.asking.set(false);
  }
}

import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import { Router } from '@angular/router';

import { ApiError } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import type { ApiSessionTemplate, ApiSportReference, ApiSportStep } from '../../core/api-types';
import { formatDayLong, formatDecimal, formatHoursMinutes, formatPace, toIsoDay } from '../../core/format';
import { load } from '../../core/load';
import { CoachService } from '../../data/coach.service';
import { SESSION_TYPE_LABELS } from '../../domain/athlete.mappers';
import { paceFor, totals } from '../../domain/sessions';
import type { RunStepView } from '../../domain/athlete.types';
import { formatDuration } from '../../domain/sessions';
import {
  POOL_LABELS,
  formatMeters,
  formatSwimPace,
  relativeIntensity,
  resolvedTarget,
  sessionEquipment,
  sportTotals,
  targetLabel,
} from '../../domain/sport-blocks';
import { groupTemplates, mainPercent, templateCopyPayload, templateToDetail } from '../../domain/templates';
import { AvatarComponent } from '../../ui/avatar.component';
import { IconComponent } from '../../ui/icon.component';
import { IntensityLegendComponent } from '../../ui/intensity-legend.component';
import { PageHeaderComponent } from '../../ui/page-header.component';
import { StateViewComponent } from '../../ui/state-view.component';
import { WorkoutProfileComponent } from '../../ui/workout-profile.component';
import { ToastService } from '../../core/toast.service';

@Component({
  selector: 'tw-coach-library',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    AvatarComponent,
    IconComponent,
    IntensityLegendComponent,
    PageHeaderComponent,
    StateViewComponent,
    WorkoutProfileComponent,
  ],
  template: `
    <main class="page">
      <tw-page-header title="Bibliothèque" subtitle="Exercices et séances disponibles pour vos athlètes.">
        <button class="btn btn-primary" type="button" (click)="newTemplate()">
          <tw-icon name="plus" [size]="18" [strokeWidth]="2" />
          Nouvelle séance
        </button>
      </tw-page-header>

      <div class="toolbar">
        <div class="tabs">
          <button type="button" class="tab on">Séances<span class="count">{{ templates.data()?.length ?? 0 }}</span></button>
          <button type="button" class="tab" (click)="openExercises()">Exercices</button>
          @if (auth.hasFeature('prepas')) {
            <button type="button" class="tab" (click)="openPrepas()">Prépas</button>
          }
        </div>
        <div class="filters">
          <div class="segmented">
            @for (option of sports; track option.value) {
              <button type="button" class="seg" [class.on]="sport() === option.value" (click)="sport.set(option.value)">
                {{ option.label }}
              </button>
            }
          </div>
          <div class="search">
            <tw-icon name="search" [size]="16" />
            <input placeholder="Rechercher une séance…" [value]="search()" (input)="search.set(value($event))" />
          </div>
        </div>
      </div>

      @if (templates.loading()) {
        <tw-state kind="loading" />
      } @else if (templates.error()) {
        <tw-state kind="error" [message]="templates.error()">
          <button class="btn btn-ghost btn-sm" (click)="templates.reload()">Réessayer</button>
        </tw-state>
      } @else {
        <div class="cols">
          <section class="card list scroll-y">
            @for (group of groups(); track group.label) {
              <span class="group-label">{{ group.label }}</span>
              @for (row of group.templates; track row.id) {
                <button type="button" class="item" [class.on]="row.id === selectedId()" (click)="selectedId.set(row.id)">
                  <div class="item-head">
                    <span class="tile" [class.strength]="row.sport === 'strength'">
                      <tw-icon [name]="sportIcon(row.sport)" [size]="18" />
                    </span>
                    <div class="stack grow">
                      <span class="h3 truncate">{{ row.name }}</span>
                      <span class="caption muted">{{ row.meta }}</span>
                    </div>
                  </div>
                  @if (row.segments.length) {
                    <div class="mini-profile">
                      <tw-workout-profile [segments]="row.segments" [width]="230" [height]="26" />
                    </div>
                  }
                </button>
              }
            } @empty {
              <tw-state kind="empty" icon="folder" message="Aucune séance type." />
            }
          </section>

          <section class="detail">
            @if (selected(); as template) {
              <div class="card card-pad">
                <div class="detail-head">
                  <div class="stack min">
                    <div class="tags">
                      <span class="chip chip-accent">
                        <tw-icon [name]="sportIcon(template.sport)" [size]="13" [strokeWidth]="2" />
                        {{ sportLabel(template.sport) }}
                      </span>
                      @if (template.sport === 'swim' && template.pool) {
                        <span class="chip">Bassin {{ poolLabel(template.pool) }}</span>
                      } @else if (template.sport !== 'bike' && template.sport !== 'swim') {
                        <span class="chip">{{ typeLabel(template.sessionType) }}</span>
                      }
                      <span class="caption muted">{{ usageLabel(template) }}</span>
                    </div>
                    <h2 class="h1">{{ template.name }}</h2>
                    @if (template.description) {
                      <p class="body muted">{{ template.description }}</p>
                    }
                  </div>
                  <div class="detail-actions">
                    <button class="btn btn-ghost btn-sm" type="button" (click)="duplicate(template)">
                      <tw-icon name="copy" [size]="16" [strokeWidth]="2" />
                      Dupliquer
                    </button>
                    <button class="btn btn-ghost btn-sm" type="button" (click)="edit(template._id)">
                      <tw-icon name="edit" [size]="16" [strokeWidth]="2" />
                      Modifier
                    </button>
                    <button class="btn btn-ghost btn-sm danger-text" type="button" (click)="askDelete()">
                      <tw-icon name="trash" [size]="16" [strokeWidth]="2" />
                      Supprimer
                    </button>
                    <button class="btn btn-primary btn-sm" type="button" (click)="assignOpen.set(true)">
                      <tw-icon name="send" [size]="16" [strokeWidth]="2" />
                      Assigner
                    </button>
                  </div>
                </div>

                <div class="summary">
                  <div class="summary-stats">
                    @if (template.sport !== 'bike') {
                      <div class="stat"><span class="caption muted">{{ template.sport === 'swim' ? 'Volume' : 'Distance' }}</span><span class="value num">{{ detail().distance }}</span></div>
                    }
                    <div class="stat"><span class="caption muted">Durée</span><span class="value num">{{ detail().duration }}</span></div>
                    @if (detail().gear) {
                      <div class="stat"><span class="caption muted">Matériel</span><span class="value">{{ detail().gear }}</span></div>
                    }
                    @if (detail().main) {
                      <div class="stat"><span class="caption muted">Répétitions</span><span class="value">{{ detail().main }}</span></div>
                    }
                  </div>
                  @if (template.sport === 'bike' || template.sport === 'swim') {
                    <span class="caption muted">{{ referenceCaption(template.sport) }}</span>
                  } @else if (referenceVma()) {
                    <span class="caption muted">Aperçu pour VMA {{ dec(referenceVma()!) }}</span>
                  }
                </div>

                @if (detail().segments.length) {
                  <div class="profile">
                    <tw-workout-profile [segments]="detail().segments" [width]="700" [height]="72" />
                  </div>
                  <tw-intensity-legend [sport]="template.sport" />
                }
              </div>

              @if (detail().blocks.length) {
                <div class="card card-pad">
                  <span class="h2">Structure</span>
                  <div class="blocks">
                    @for (block of detail().blocks; track block.key) {
                      <div class="block">
                        <div class="block-head">
                          <span class="chip chip-accent">{{ block.roleLabel }}</span>
                          @if (block.repetitions > 1) {
                            <span class="chip">{{ block.repetitions }} ×</span>
                          }
                        </div>
                        @for (step of block.steps; track step.key) {
                          <div class="step">
                            <span class="swatch" [style.background]="shade(step.pct)"></span>
                            <div class="stack">
                              <span class="h3">{{ step.label }}</span>
                              <span class="small muted">{{ stepDetail(step) }}</span>
                            </div>
                          </div>
                        }
                        @if (block.recoveryLabel) {
                          <div class="step">
                            <span class="swatch" style="background: var(--border)"></span>
                            <div class="stack">
                              <span class="h3">Récupération · {{ block.recoveryLabel }}</span>
                            </div>
                          </div>
                        }
                      </div>
                    }
                  </div>
                </div>
              }

              @if ((template.sport === 'bike' || template.sport === 'swim') && enduranceTargets().length) {
                <div class="card card-pad">
                  <div class="spread">
                    <span class="h2">{{ template.sport === 'bike' ? 'Puissances individualisées' : 'Allures individualisées' }}</span>
                    <span class="caption muted">{{ enduranceStepLabel() }} · {{ template.sport === 'bike' ? 'depuis la FTP' : 'depuis la CSS' }}</span>
                  </div>
                  <div class="paces">
                    <span class="overline muted-3">Athlète</span>
                    <span class="overline muted-3">{{ template.sport === 'bike' ? 'FTP' : 'CSS' }}</span>
                    <span class="overline muted-3">{{ template.sport === 'bike' ? 'Puissance' : 'Allure' }}</span>
                    <span class="overline muted-3">{{ template.sport === 'bike' ? 'Récup' : 'Départ' }}</span>
                    @for (row of enduranceTargets(); track row.id) {
                      <span class="cell who">
                        <tw-avatar [initials]="row.initials" tone="accent" [size]="26" />
                        <span class="truncate">{{ row.name }}</span>
                      </span>
                      <span class="cell num" [class.muted]="!row.known">{{ row.reference }}</span>
                      <span class="cell num">{{ row.value }}</span>
                      <span class="cell num muted">{{ row.recovery }}</span>
                    }
                  </div>
                  <span class="caption muted mt-sm">La FTP et la CSS se renseignent sur la fiche de chaque athlète.</span>
                </div>
              }

              @if (template.sport === 'running' && percentInfo()) {
                <div class="card card-pad">
                  <div class="spread">
                    <span class="h2">Allures individualisées</span>
                    <span class="caption muted">calculées depuis la VMA</span>
                  </div>
                  <div class="paces">
                    <span class="overline muted-3">Athlète</span>
                    <span class="overline muted-3">VMA</span>
                    <span class="overline muted-3">Allure</span>
                    <span class="overline muted-3">Récup</span>
                    @for (row of individualPaces(); track row.id) {
                      <span class="cell who">
                        <tw-avatar [initials]="row.initials" tone="accent" [size]="26" />
                        <span class="truncate">{{ row.name }}</span>
                      </span>
                      <span class="cell num">{{ row.vma }}</span>
                      <span class="cell num">{{ row.pace }}</span>
                      <span class="cell num muted">{{ row.recovery }}</span>
                    }
                  </div>
                  <span class="caption muted mt-sm">Ajustables athlète par athlète au moment d'assigner.</span>
                </div>
              }
            } @else {
              <div class="card card-pad">
                <tw-state kind="empty" icon="folder" message="Choisis une séance dans la liste." />
              </div>
            }
          </section>
        </div>
      }

      @if (deleting() && selected(); as template) {
        <div class="scrim" (click)="deleting.set(false)">
          <div class="modal card" (click)="$event.stopPropagation()">
            <span class="h2">Supprimer « {{ template.name }} » ?</span>
            <p class="small muted mt-sm">
              Cette séance type disparaît de votre bibliothèque. Les séances déjà assignées à vos athlètes ne bougent pas : elles vivent leur vie depuis leur
              planning.
            </p>
            @if (deleteError()) {
              <p class="err small">{{ deleteError() }}</p>
            }
            <div class="modal-actions">
              <button class="btn btn-ghost grow" type="button" (click)="deleting.set(false)">Annuler</button>
              <button class="btn btn-danger grow" type="button" [disabled]="removing()" (click)="remove(template._id)">
                {{ removing() ? 'Suppression…' : 'Supprimer' }}
              </button>
            </div>
          </div>
        </div>
      }

      @if (assignOpen() && selected(); as template) {
        <div class="scrim" (click)="assignOpen.set(false)">
          <div class="modal card" (click)="$event.stopPropagation()">
            <div class="spread">
              <span class="h2">Assigner « {{ template.name }} »</span>
              <button class="icon-btn" type="button" (click)="assignOpen.set(false)" aria-label="Fermer">
                <tw-icon name="close" [size]="18" />
              </button>
            </div>
            <div class="field mt">
              <label for="assign-date">Date</label>
              <input id="assign-date" type="date" class="input" [value]="assignDate()" (change)="assignDate.set(value($event))" />
            </div>
            <div class="athletes scroll-y">
              @for (athlete of athletes.data() ?? []; track athlete.id) {
                <button type="button" class="pick" [class.on]="picked().includes(athlete.id)" (click)="togglePick(athlete.id)">
                  <tw-avatar [initials]="athlete.initials" tone="accent" [size]="36" />
                  <span class="grow truncate">{{ athlete.name }}</span>
                  @if (picked().includes(athlete.id)) {
                    <tw-icon name="check" [size]="18" [strokeWidth]="2.5" />
                  }
                </button>
              }
            </div>
            <div class="modal-actions">
              <button class="btn btn-ghost grow" type="button" (click)="assignOpen.set(false)">Annuler</button>
              <button class="btn btn-primary grow" type="button" [disabled]="!picked().length || !assignDate()" (click)="assign(template._id)">
                Assigner à {{ picked().length }} athlète{{ picked().length > 1 ? 's' : '' }}
              </button>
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

      .toolbar {
        display: flex;
        flex-direction: column;
        gap: 14px;
      }

      .tabs {
        display: flex;
        align-items: center;
        gap: 28px;
        border-bottom: 1px solid var(--border);
      }

      .tab {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 0 0 12px;
        font-size: 15px;
        font-weight: 500;
        color: var(--text2);
        border-bottom: 2px solid transparent;
      }

      .tab.on {
        color: var(--ink);
        font-weight: 600;
        border-bottom-color: var(--brand);
      }

      .count {
        font-size: 12px;
        font-weight: 600;
        color: var(--text3);
      }

      .filters {
        display: flex;
        align-items: center;
        gap: 10px;
      }

      .segmented {
        display: flex;
        padding: 3px;
        border-radius: var(--r-md);
        background: var(--subtle);
        gap: 2px;
      }

      .seg {
        height: 32px;
        padding: 0 16px;
        border-radius: 9px;
        font-size: 13px;
        font-weight: 500;
        color: var(--text2);
      }

      .seg.on {
        background: var(--surface);
        color: var(--ink);
        font-weight: 600;
      }

      .search {
        display: flex;
        align-items: center;
        gap: 8px;
        width: 260px;
        height: 38px;
        padding: 0 12px;
        border-radius: var(--r-md);
        border: 1px solid var(--border);
        color: var(--text3);
      }

      .search input {
        flex: 1;
        min-width: 0;
        border: 0;
        outline: none;
        background: none;
        font-size: 14px;
        color: var(--ink);
      }

      .cols {
        display: grid;
        grid-template-columns: 320px minmax(0, 1fr);
        gap: 20px;
        align-items: start;
      }

      .list {
        padding: 12px;
        max-height: calc(100vh - 260px);
        display: flex;
        flex-direction: column;
        gap: 2px;
      }

      .group-label {
        font-size: 11px;
        font-weight: 700;
        letter-spacing: 0.06em;
        text-transform: uppercase;
        color: var(--text3);
        padding: 12px 8px 4px;
      }

      .item {
        padding: 10px 8px;
        border-radius: var(--r-md);
        text-align: left;
        width: 100%;
      }

      .item:hover {
        background: var(--bg);
      }

      .item.on {
        background: var(--subtle);
      }

      .item-head {
        display: flex;
        align-items: center;
        gap: 10px;
        min-width: 0;
      }

      .tile {
        width: 32px;
        height: 32px;
        border-radius: var(--r-sm);
        background: var(--accent-soft);
        color: var(--accent-ink);
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }

      .tile.strength {
        background: var(--subtle);
        color: var(--brand);
      }

      .mini-profile {
        margin: 8px 0 0 42px;
      }

      .detail {
        display: flex;
        flex-direction: column;
        gap: 20px;
        min-width: 0;
      }

      .detail-head {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 16px;
      }

      .stack.min {
        display: flex;
        flex-direction: column;
        gap: 6px;
        min-width: 0;
      }

      .tags {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
      }

      .detail-actions {
        display: flex;
        gap: 8px;
        flex-shrink: 0;
      }

      .summary {
        display: flex;
        align-items: flex-end;
        justify-content: space-between;
        gap: 16px;
        margin-top: 20px;
        padding-top: 18px;
        border-top: 1px solid var(--border);
      }

      .summary-stats {
        display: flex;
        gap: 36px;
      }

      .stat {
        display: flex;
        flex-direction: column;
        gap: 2px;
      }

      .stat .value {
        font-size: 20px;
        line-height: 28px;
        font-weight: 600;
      }

      .profile {
        margin: 16px 0 14px;
      }

      .blocks {
        display: flex;
        flex-direction: column;
        gap: 8px;
        margin-top: 14px;
      }

      .block {
        display: flex;
        flex-direction: column;
        gap: 8px;
        padding: 12px;
        border: 1px solid var(--border);
        border-radius: var(--r-md);
      }

      .block-head {
        display: flex;
        align-items: center;
        gap: 8px;
      }

      .step {
        display: flex;
        align-items: center;
        gap: 12px;
        padding-left: 4px;
      }

      .swatch {
        width: 6px;
        height: 28px;
        border-radius: 3px;
        flex-shrink: 0;
      }

      .paces {
        display: grid;
        grid-template-columns: minmax(0, 1.4fr) 90px 100px 100px;
        column-gap: 12px;
        align-items: center;
        margin-top: 14px;
      }

      .cell {
        height: 40px;
        display: flex;
        align-items: center;
        border-top: 1px solid var(--border);
        font-size: 13px;
      }

      .cell.who {
        gap: 8px;
        min-width: 0;
      }

      .mt-sm {
        display: block;
        margin-top: 12px;
      }

      .mt {
        margin-top: 14px;
      }

      .icon-btn {
        width: 32px;
        height: 32px;
        display: flex;
        align-items: center;
        justify-content: center;
        border-radius: var(--r-sm);
        color: var(--text2);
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
        width: 520px;
        max-width: calc(100vw - 48px);
        padding: 24px;
      }

      .athletes {
        display: flex;
        flex-direction: column;
        gap: 4px;
        margin-top: 14px;
        max-height: 280px;
      }

      .pick {
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 8px 10px;
        border-radius: var(--r-md);
        text-align: left;
      }

      .pick:hover {
        background: var(--bg);
      }

      .pick.on {
        background: var(--accent-soft);
        color: var(--accent-ink);
      }

      .danger-text {
        color: var(--danger);
      }

      .err {
        color: var(--danger);
        margin-top: 10px;
      }

      .modal-actions {
        display: flex;
        gap: 10px;
        margin-top: 20px;
      }

      /* Téléphone : la liste puis la séance ouverte, l'une sous l'autre. */
      @media (max-width: 900px) {
        .page {
          gap: 16px;
        }

        .tabs {
          gap: 24px;
          overflow-x: auto;
          scrollbar-width: none;
        }

        .tab {
          min-height: 44px;
          padding-bottom: 10px;
          flex-shrink: 0;
        }

        .filters {
          flex-direction: column;
          align-items: stretch;
        }

        .segmented {
          overflow-x: auto;
          scrollbar-width: none;
        }

        .seg {
          flex: 1 0 auto;
          height: 38px;
          padding: 0 12px;
        }

        .search {
          width: 100%;
          height: 44px;
        }

        .search input {
          font-size: 16px;
        }

        .cols {
          grid-template-columns: minmax(0, 1fr);
          gap: 16px;
        }

        /* La liste garde son défilement propre pour que la séance ouverte reste à portée de pouce. */
        .list {
          max-height: 44vh;
          padding: 8px;
        }

        .item {
          min-height: 52px;
        }

        .detail {
          gap: 16px;
        }

        .detail-head {
          flex-direction: column;
          align-items: stretch;
        }

        .detail-actions {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }

        .detail-actions .btn {
          height: 44px;
          padding: 0 10px;
        }

        .summary {
          flex-direction: column;
          align-items: flex-start;
          gap: 10px;
        }

        .summary-stats {
          flex-wrap: wrap;
          gap: 12px 24px;
        }

        .detail .spread {
          flex-wrap: wrap;
          gap: 2px 12px;
        }

        /* Tableau des allures : le nom sur sa ligne, les trois valeurs dessous. */
        .paces {
          grid-template-columns: repeat(3, minmax(0, 1fr));
          column-gap: 10px;
        }

        .paces > .overline:first-child {
          display: none;
        }

        .paces > .overline {
          padding-bottom: 6px;
        }

        .cell.who {
          grid-column: 1 / -1;
          height: 44px;
          padding-top: 4px;
        }

        .cell:not(.who) {
          height: auto;
          border-top: 0;
          padding-bottom: 10px;
          line-height: 18px;
        }

        .icon-btn {
          width: 44px;
          height: 44px;
          margin: -8px -8px -8px 0;
        }

        /* Fenêtres : une feuille posée en bas, au-dessus de la barre d'onglets. */
        .scrim {
          align-items: flex-end;
          z-index: 60;
        }

        .modal {
          width: 100%;
          max-width: none;
          max-height: 88vh;
          overflow-y: auto;
          padding: 20px 16px calc(20px + env(safe-area-inset-bottom));
          border-radius: var(--r-xl) var(--r-xl) 0 0;
          border-bottom: 0;
        }

        .athletes {
          max-height: 40vh;
        }
      }
    `,
  ],
})
export class CoachLibraryPage {
  private readonly coach = inject(CoachService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  readonly auth = inject(AuthService);

  readonly sports = [
    { value: 'all', label: 'Tous' },
    { value: 'running', label: 'Course' },
    { value: 'strength', label: 'Muscu' },
    { value: 'bike', label: 'Vélo' },
    { value: 'swim', label: 'Natation' },
  ] as const;

  readonly templates = load(() => this.coach.templates$());
  readonly athletes = load(() => this.coach.athletes$());

  readonly sport = signal<'all' | ApiSessionTemplate['sport']>('all');
  readonly search = signal('');
  readonly selectedId = signal<string | null>(null);

  readonly deleting = signal(false);
  readonly removing = signal(false);
  readonly deleteError = signal('');

  askDelete() {
    this.deleteError.set('');
    this.deleting.set(true);
  }

  /** Supprimer une séance type ne touche pas aux séances déjà assignées. */
  remove(templateId: string) {
    if (this.removing()) return;
    this.removing.set(true);
    this.deleteError.set('');
    this.coach.deleteTemplate(templateId).subscribe({
      next: () => {
        this.removing.set(false);
        this.deleting.set(false);
        this.selectedId.set(null);
        this.templates.reload(true);
      },
      error: (err: unknown) => {
        this.removing.set(false);
        this.deleteError.set(err instanceof ApiError ? err.message : 'Suppression impossible.');
      },
    });
  }

  readonly assignOpen = signal(false);
  readonly assignDate = signal(toIsoDay(new Date()));
  readonly picked = signal<string[]>([]);

  readonly matching = computed(() => {
    const all = this.templates.data() ?? [];
    const sport = this.sport();
    const term = this.search().trim().toLowerCase();
    return all.filter(
      (template) =>
        (sport === 'all' || template.sport === sport) &&
        (!term || `${template.name} ${template.description ?? ''}`.toLowerCase().includes(term)),
    );
  });

  readonly groups = computed(() => groupTemplates(this.matching()));

  readonly selected = computed(() => this.matching().find((template) => template._id === this.selectedId()) ?? null);

  /** FTP et CSS d'aperçu : celles du premier athlète qui les a renseignées. */
  readonly sportReference = computed<ApiSportReference>(() => {
    const athletes = this.athletes.data() ?? [];
    return { ftp: athletes.find((athlete) => athlete.ftp)?.ftp ?? null, css: athletes.find((athlete) => athlete.css)?.css ?? null };
  });

  readonly detail = computed(() => {
    const template = this.selected();
    if (!template) return { distance: '—', duration: '—', main: '', gear: '', segments: [], blocks: [] };
    if (template.sport === 'bike' || template.sport === 'swim') {
      const reference = this.sportReference();
      const view = templateToDetail(template, reference);
      const estimate = sportTotals(template.sportBlocks, template.sport, reference);
      return {
        distance: estimate.meters ? formatMeters(estimate.meters) : '—',
        duration: estimate.seconds ? `≈ ${formatHoursMinutes(estimate.seconds)}` : '—',
        main: '',
        gear: sessionEquipment(template.sportBlocks).join(', '),
        segments: view.segments,
        blocks: view.blocks,
      };
    }
    const view = templateToDetail(template);
    const total = totals(view.segments);
    const km = template.targetDistance ?? (total.dist ? total.dist / 1000 : undefined);
    const minutes = template.targetDuration ?? (total.sec ? total.sec / 60 : view.strength?.estimatedDuration);
    return {
      distance: km ? `≈ ${formatDecimal(km, 1)} km` : '—',
      duration: minutes ? `≈ ${formatHoursMinutes(minutes * 60)}` : '—',
      main: mainPercent(template)?.label ?? '',
      gear: '',
      segments: view.segments,
      blocks: view.blocks,
    };
  });

  readonly percentInfo = computed(() => {
    const template = this.selected();
    return template ? mainPercent(template) : undefined;
  });

  /** Étape la plus intense du corps de séance, chiffrée pour chaque athlète. */
  private readonly enduranceMain = computed(() => {
    const template = this.selected();
    if (!template || (template.sport !== 'bike' && template.sport !== 'swim')) return null;
    const sport = template.sport;
    let best: ApiSportStep | null = null;
    let bestValue = -1;
    for (const block of template.sportBlocks ?? []) {
      if (block.role !== 'main') continue;
      for (const step of block.children?.length ? block.children : [block]) {
        const value = relativeIntensity(step, sport) ?? 0;
        if (value > bestValue) {
          best = step;
          bestValue = value;
        }
      }
    }
    return best ? { step: best, sport } : null;
  });

  readonly enduranceStepLabel = computed(() => {
    const main = this.enduranceMain();
    if (!main) return '';
    const { step, sport } = main;
    const volume = sport === 'bike' ? (step.duration ? formatDuration(step.duration) : '') : step.distance ? formatMeters(step.distance) : '';
    return [volume, targetLabel(step)].filter(Boolean).join(' à ');
  });

  readonly enduranceTargets = computed(() => {
    const main = this.enduranceMain();
    if (!main) return [];
    const { step, sport } = main;
    return (this.athletes.data() ?? []).map((athlete) => {
      const known = sport === 'bike' ? athlete.ftp : athlete.css;
      const reference = sport === 'bike' ? { ftp: known } : { css: known };
      const recovery = !known
        ? '—'
        : sport === 'bike'
          ? step.recoveryIntensity
            ? `${Math.round((known * step.recoveryIntensity) / 100)} W`
            : '—'
          : step.recoveryMode === 'sendoff' && step.recoverySeconds
            ? formatSwimPace(step.recoverySeconds)
            : step.recoveryMode === 'rest' && step.recoverySeconds
              ? `${step.recoverySeconds} s de repos`
              : '—';
      return {
        id: athlete.id,
        initials: athlete.initials,
        name: athlete.name,
        known: Boolean(known),
        reference: known ? (sport === 'bike' ? `${known} W` : `${formatSwimPace(known)} /100 m`) : sport === 'bike' ? 'FTP manquante' : 'CSS manquante',
        value: known ? (resolvedTarget(step, reference) ?? targetLabel(step) ?? '—') : '—',
        recovery,
      };
    });
  });

  readonly referenceVma = computed(() => this.athletes.data()?.find((athlete) => athlete.vma)?.vma);

  /** Une allure par athlète : la même séance ne se court pas au même rythme. */
  readonly individualPaces = computed(() => {
    const info = this.percentInfo();
    if (!info) return [];
    return (this.athletes.data() ?? []).map((athlete) => {
      if (!athlete.vma) {
        return { id: athlete.id, initials: athlete.initials, name: athlete.name, vma: '—', pace: 'VMA manquante', recovery: '—' };
      }
      return {
        id: athlete.id,
        initials: athlete.initials,
        name: athlete.name,
        vma: `${formatDecimal(athlete.vma, 1)} km/h`,
        pace: `${formatPace(paceFor(athlete.vma, info.percent))} /km`,
        recovery: `${formatPace(paceFor(athlete.vma, 50))} /km`,
      };
    });
  });

  constructor() {
    // Une séance est ouverte d'office : le panneau de droite ne reste pas vide.
    effect(() => {
      const rows = this.matching();
      if (!rows.length) return;
      if (!rows.some((template) => template._id === this.selectedId())) this.selectedId.set(rows[0]._id);
    });
  }

  sportIcon(sport: ApiSessionTemplate['sport']) {
    return { running: 'run', strength: 'dumbbell', bike: 'bike', swim: 'swim' }[sport];
  }

  sportLabel(sport: ApiSessionTemplate['sport']) {
    return { running: 'Course', strength: 'Muscu', bike: 'Vélo', swim: 'Natation' }[sport];
  }

  poolLabel(pool: string) {
    return POOL_LABELS[pool] ?? pool;
  }

  referenceCaption(sport: 'bike' | 'swim') {
    const reference = this.sportReference();
    if (sport === 'bike') return reference.ftp ? `Aperçu pour FTP ${reference.ftp} W` : 'Cibles en % FTP';
    return reference.css ? `Aperçu pour CSS ${formatSwimPace(reference.css)} /100 m` : 'Cibles en % CSS';
  }

  stepDetail(step: RunStepView) {
    return [step.paceLabel, step.recoveryLabel, step.note].filter(Boolean).join(' · ');
  }

  typeLabel(sessionType: string) {
    return SESSION_TYPE_LABELS[sessionType] ?? sessionType;
  }

  usageLabel(template: ApiSessionTemplate) {
    if (!template.usageCount) return 'Jamais utilisée';
    const last = template.lastUsedAt ? ` · dernière le ${new Date(template.lastUsedAt).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}` : '';
    return `Utilisée ${template.usageCount} fois${last}`;
  }

  shade(pct: number) {
    if (pct >= 95) return '#05608F';
    if (pct >= 84) return '#0A8ED6';
    if (pct >= 78) return '#3DB4F5';
    if (pct >= 68) return '#8FD2F8';
    return '#CDEBFB';
  }

  dec(value: number) {
    return formatDecimal(value, 1);
  }

  /** Le bouton ouvre l'éditeur du sport filtré. */
  newTemplate() {
    void this.router.navigate(['/coach/bibliotheque', this.editorPath(this.sport())]);
  }

  edit(id: string) {
    const template = this.templates.data()?.find((item) => item._id === id);
    void this.router.navigate(['/coach/bibliotheque', this.editorPath(template?.sport ?? 'running'), id]);
  }

  private editorPath(sport: 'all' | ApiSessionTemplate['sport']) {
    return { all: 'editeur', running: 'editeur', strength: 'muscu', bike: 'velo', swim: 'natation' }[sport];
  }

  duplicate(template: ApiSessionTemplate) {
    this.coach.saveTemplate(null, templateCopyPayload(template)).subscribe({ next: () => this.templates.reload(true) });
  }

  openPrepas() {
    void this.router.navigate(['/coach/prepas']);
  }

  openExercises() {
    void this.router.navigate(['/coach/exercices']);
  }

  togglePick(id: string) {
    this.picked.update((ids) => (ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id]));
  }

  assign(templateId: string) {
    const count = this.picked().length;
    const day = this.assignDate();
    this.coach.assignTemplate(templateId, { athleteIds: this.picked(), date: day }).subscribe({
      next: () => {
        this.assignOpen.set(false);
        this.picked.set([]);
        this.templates.reload(true);
        this.toast.success(`Séance planifiée le ${formatDayLong(day).toLowerCase()} pour ${count} athlète${count > 1 ? 's' : ''}.`);
      },
      error: (err: unknown) => this.toast.error(err instanceof ApiError ? err.message : 'Planification impossible.'),
    });
  }

  value(event: Event) {
    return (event.target as HTMLInputElement).value;
  }
}

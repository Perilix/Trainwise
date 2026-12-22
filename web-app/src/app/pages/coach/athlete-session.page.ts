import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { Location, NgTemplateOutlet } from '@angular/common';
import { Router } from '@angular/router';

import { formatClock, formatDayShort, formatDecimal, formatPace, paceToSeconds } from '../../core/format';
import { load } from '../../core/load';
import { SocketService } from '../../core/socket.service';
import { ChatService } from '../../data/chat.service';
import { CoachService } from '../../data/coach.service';
import { contextLabel } from '../../domain/prepas';
import { blocksToSegments, describeBlocks } from '../../domain/run-blocks';
import { totals } from '../../domain/sessions';
import { CoachFeedbackComponent } from '../../ui/coach-feedback.component';
import { HeartRateChartComponent } from '../../ui/heart-rate-chart.component';
import { IconComponent } from '../../ui/icon.component';
import { IntensityLegendComponent } from '../../ui/intensity-legend.component';
import { PaceChartComponent } from '../../ui/pace-chart.component';
import { StatComponent } from '../../ui/stat.component';
import { SessionPartsComponent, StepRepsComponent, StepTimelineComponent } from '../../ui/step-comparison.component';
import { StateViewComponent } from '../../ui/state-view.component';
import { WorkoutProfileComponent } from '../../ui/workout-profile.component';
import { ZoneBarsComponent } from '../../ui/zone-bars.component';

/** Séance d'un athlète vue par le coach : ce qui était prévu, ce qui a été fait, et l'écart. */
@Component({
  selector: 'tw-coach-athlete-session',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgTemplateOutlet,
    CoachFeedbackComponent,
    HeartRateChartComponent,
    IconComponent,
    IntensityLegendComponent,
    PaceChartComponent,
    StatComponent,
    SessionPartsComponent,
    StateViewComponent,
    StepRepsComponent,
    StepTimelineComponent,
    WorkoutProfileComponent,
    ZoneBarsComponent,
  ],
  template: `
    <main class="page">
      @if (run.loading()) {
        <tw-state kind="loading" />
      } @else if (run.error()) {
        <tw-state kind="error" [message]="run.error()">
          <button class="btn btn-ghost btn-sm" (click)="run.reload()">Réessayer</button>
        </tw-state>
      } @else if (run.data(); as data) {
        <header>
          <button type="button" class="back" (click)="goBack()">
            <tw-icon name="chevron-left" [size]="16" />
            <span class="small">{{ athleteName() || 'Fiche athlète' }}</span>
          </button>
          <div class="title-line">
            <div class="stack min">
              <span class="small muted">{{ dayLabel() }}</span>
              <h1 class="display">{{ data.detail.title }}</h1>
              <div class="chips">
                <span class="chip chip-done"><tw-icon name="check" [size]="13" [strokeWidth]="2" />Réalisée</span>
                @if (data.detail.fromStrava) {
                  <span class="chip chip-strava">Strava</span>
                }
                @if (data.snapshot?.coach) {
                  <span class="chip chip-coach"><tw-icon name="user" [size]="13" [strokeWidth]="2" />Planifiée par vous</span>
                }
              </div>
            </div>
            <div class="actions">
              <button class="btn btn-ghost" type="button" [disabled]="quoting()" (click)="quoteInChat()">
                <tw-icon name="quote" [size]="18" [strokeWidth]="2" />
                {{ quoted() ? 'Citée' : 'Citer dans le chat' }}
              </button>
              <button class="btn btn-primary" type="button" (click)="openPlanning()">
                <tw-icon name="calendar" [size]="18" [strokeWidth]="2" />
                Voir le planning
              </button>
            </div>
          </div>
        </header>

        <section class="card stats-card">
          <div class="stats">
            <tw-stat label="Distance" [value]="data.detail.distanceKm ? dec(data.detail.distanceKm) : '—'" unit="km" />
            <tw-stat label="Durée" [value]="data.detail.durationSec ? clock(data.detail.durationSec) : '—'" />
            <tw-stat label="Allure moy." [value]="data.detail.paceSecPerKm ? pace(data.detail.paceSecPerKm) : '—'" unit="/km" />
            <tw-stat label="Dénivelé" [value]="data.detail.elevationGain ?? '—'" [unit]="data.detail.elevationGain ? 'm' : ''" />
            <tw-stat label="FC moy." [value]="data.detail.avgHr ?? '—'" [unit]="data.detail.avgHr ? 'bpm' : ''" />
            <tw-stat label="FC max" [value]="data.detail.maxHr ?? '—'" [unit]="data.detail.maxHr ? 'bpm' : ''" />
            <tw-stat label="Ressenti" [value]="data.detail.feeling ?? '—'" [unit]="data.detail.feeling ? '/10' : ''" />
          </div>
        </section>

        <div class="cols">
          <div class="col">
            @if (declaredForm(); as form) {
              <section class="declared">
                <span class="overline">Forme déclarée avant la séance</span>
                <span class="h3">{{ form.label }}</span>
                @if (form.effect) {
                  <span class="small">{{ form.effect }}</span>
                }
              </section>
            }

            @if (data.detail.session; as session) {
              <section class="card card-pad">
                <tw-session-parts [session]="session" [base]="['/coach/athletes', id(), 'sortie']" />
              </section>
            }

            @if (data.snapshot) {
              <section class="card card-pad">
                <span class="h2">Prévu vs réalisé</span>
                <div class="profiles" [hidden]="!!data.detail.session">
                  <div class="profile-row">
                    <span class="caption muted lbl">Prévu</span>
                    <tw-workout-profile [segments]="plannedSegments()" [width]="profileWidth" [height]="44" [totalSeconds]="scale()" />
                  </div>
                  <div class="profile-row">
                    <span class="caption muted lbl">Réalisé</span>
                    <tw-workout-profile [segments]="data.detail.segments" [width]="profileWidth" [height]="44" [totalSeconds]="scale()" />
                  </div>
                </div>
                <div class="mt" [hidden]="!!data.detail.session">
                  <tw-intensity-legend />
                </div>

                <div class="gaps">
                  @for (row of gapRows(); track row.label) {
                    <div class="gap-row">
                      <span class="grow body muted">{{ row.label }}</span>
                      <span class="small muted num">{{ row.planned }}</span>
                      <tw-icon name="arrow-right" [size]="14" [strokeWidth]="2" />
                      <span class="h3 num">{{ row.done }}</span>
                      @if (row.gap) {
                        <span class="chip" [class.chip-done]="row.ok" [class.chip-warn]="!row.ok">{{ row.gap }}</span>
                      }
                    </div>
                  }
                </div>
              </section>
            }

            @if (data.detail.splits.length > 1) {
              <section class="card card-pad">
                <span class="h2">Allure</span>
                <tw-pace-chart [splits]="data.detail.splits" [width]="chartWidth" [height]="210" />
              </section>
            }

            @if (hasHeartRate()) {
              <section class="card card-pad">
                <span class="h2">Fréquence cardiaque</span>
                <tw-heart-rate-chart [splits]="data.detail.splits" [width]="chartWidth" [height]="220" />
              </section>
            }

            @if (data.detail.comparison; as chart) {
              <section class="card card-pad">
                <div class="spread top mb">
                  <span class="h2">Déroulé : prévu et réalisé</span>
                  @if (chart.verdict; as verdict) {
                    <span class="chip" [class.chip-done]="verdict.ok" [class.chip-warn]="!verdict.ok">{{ verdict.label }}</span>
                  }
                </div>
                <tw-step-timeline [chart]="chart" />
              </section>

              @if (chart.reps.length > 1) {
                <section class="card card-pad">
                  <div class="mb"><span class="h2">Les {{ chart.reps.length }} répétitions</span></div>
                  <tw-step-reps [chart]="chart" />
                </section>
              }

              @if (chart.rows.length) {
                <section class="card card-pad">
                  <div class="mb"><span class="h2">Phase par phase</span></div>
                  <div class="phase-table" role="table">
                    <div class="phase-row head" role="row">
                      <span class="overline" role="columnheader">Phase</span>
                      <span class="overline" role="columnheader">Prévu</span>
                      <span class="overline" role="columnheader">Réalisé</span>
                      <span class="overline" role="columnheader">Écart</span>
                    </div>
                    @for (row of chart.rows; track row.label) {
                      <div class="phase-row" role="row">
                        <span class="h3" role="cell">{{ row.label }}</span>
                        <span class="small muted num" role="cell" data-label="Prévu">{{ row.planned }}</span>
                        <span class="small num strong" role="cell" data-label="Réalisé">{{ row.done }}</span>
                        <span role="cell">
                          @if (row.gap) {
                            <span class="chip" [class.chip-done]="row.status === 'ok'" [class.chip-warn]="row.status === 'off'">{{ row.gap }}</span>
                          } @else if (row.status === 'missed') {
                            <span class="chip chip-warn">Pas fait</span>
                          }
                        </span>
                      </div>
                    }
                  </div>
                </section>
              }
            } @else if (data.detail.blocks.length || plannedBlocks().length) {
              <section class="card card-pad">
                <div class="unfold" [class.two]="plannedBlocks().length && data.detail.blocks.length">
                  @if (plannedBlocks().length) {
                    <div class="unfold-col">
                      <span class="h2">Déroulé prévu</span>
                      <ng-container [ngTemplateOutlet]="blockList" [ngTemplateOutletContext]="{ $implicit: plannedBlocks(), done: false }" />
                    </div>
                  }
                  @if (data.detail.blocks.length) {
                    <div class="unfold-col">
                      <div class="spread">
                        <span class="h2">Déroulé réalisé</span>
                        @if (data.detail.blocksAuto) {
                          <span class="chip">Reconstruit depuis les tours Strava</span>
                        }
                      </div>
                      <ng-container [ngTemplateOutlet]="blockList" [ngTemplateOutletContext]="{ $implicit: data.detail.blocks, done: true }" />
                    </div>
                  }
                </div>
              </section>
            }

            <ng-template #blockList let-blocks let-done="done">
              <div class="blocks">
                @for (block of blocks; track block.key) {
                  <div class="block">
                    <div class="block-head">
                      <span class="chip" [class.chip-accent]="done">{{ block.roleLabel }}</span>
                      @if (block.repetitions > 1) {
                        <span class="chip">{{ block.repetitions }} ×</span>
                      }
                    </div>
                    @for (step of block.steps; track step.key) {
                      <div class="step">
                        <span class="h3">{{ step.label }}</span>
                        @if (step.paceLabel) {
                          <span class="small num" [class.accent-text]="done" [class.muted]="!done">{{ step.paceLabel }}</span>
                        }
                        @if (step.recoveryLabel) {
                          <span class="small muted">récup {{ step.recoveryLabel }}</span>
                        }
                      </div>
                    }
                  </div>
                }
              </div>
            </ng-template>
          </div>

          <div class="col">
            @if (data.detail.feeling || data.detail.notes) {
              <section class="card card-pad">
                <div class="spread mb">
                  <span class="h2">Ressenti</span>
                  @if (data.detail.feeling) {
                    <div class="feel"><span class="num">{{ data.detail.feeling }}</span><span class="small muted">/10</span></div>
                  }
                </div>
                @if (data.detail.feeling) {
                  <div class="track">
                    <span class="fill" [style.width.%]="(data.detail.feeling - 1) / 9 * 100"></span>
                  </div>
                }
                @if (data.detail.notes) {
                  <p class="quote">« {{ data.detail.notes }} »</p>
                }
              </section>
            }

            <tw-coach-feedback
              [athleteId]="id()"
              kind="run"
              [sessionId]="runId()"
              [feedback]="data.detail.coachFeedback"
              [editable]="true"
              (saved)="run.reload(true)"
            />

            @if (data.detail.paceZones.length) {
              <section class="card card-pad">
                <span class="h2">Zones d'allure</span>
                <tw-zone-bars [zones]="data.detail.paceZones" />
              </section>
            }

            @if (bestEfforts().length) {
              <section class="card card-pad">
                <span class="h2">Meilleurs efforts</span>
                <div class="rows">
                  @for (effort of bestEfforts(); track effort.label) {
                    <div class="line">
                      <span class="grow body muted">{{ effort.label }}</span>
                      <span class="h3 num">{{ effort.value }}</span>
                    </div>
                  }
                </div>
              </section>
            }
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

      .back {
        display: flex;
        align-items: center;
        gap: 4px;
        color: var(--text2);
        font-weight: 500;
        margin-bottom: 10px;
      }

      .title-line {
        display: flex;
        align-items: flex-end;
        justify-content: space-between;
        gap: 24px;
      }

      .stack.min {
        display: flex;
        flex-direction: column;
        gap: 2px;
        min-width: 0;
      }

      .chips {
        display: flex;
        align-items: center;
        gap: 6px;
        margin-top: 8px;
        flex-wrap: wrap;
      }

      .actions {
        display: flex;
        gap: 10px;
        flex-shrink: 0;
      }

      .stats-card {
        padding: 18px 20px;
      }

      .stats {
        display: grid;
        grid-template-columns: repeat(7, minmax(0, 1fr));
        gap: 12px;
      }

      .cols {
        display: grid;
        grid-template-columns: minmax(0, 1.65fr) minmax(0, 1fr);
        gap: 20px;
        align-items: start;
      }

      .col {
        display: flex;
        flex-direction: column;
        gap: 20px;
        min-width: 0;
      }

      .profiles {
        display: flex;
        flex-direction: column;
        gap: 10px;
        margin-top: 16px;
      }

      .profile-row {
        display: flex;
        align-items: center;
        gap: 12px;
      }

      .lbl {
        width: 64px;
        flex-shrink: 0;
      }

      .gaps {
        display: flex;
        flex-direction: column;
        margin-top: 18px;
        padding-top: 14px;
        border-top: 1px solid var(--border);
      }

      .gap-row {
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 10px 0;
        color: var(--text3);
      }

      .gap-row + .gap-row {
        border-top: 1px solid var(--border);
      }

      /* Fonctionnalité de l'espace club : à sa couleur. */
      .declared {
        display: flex;
        flex-direction: column;
        gap: 2px;
        padding: 14px 16px;
        border-radius: var(--r-lg);
        background: var(--space-soft);
        border: 1px solid var(--space-line);
        color: var(--space-ink);
      }

      .declared .overline {
        color: var(--space-ink);
      }

      .declared .h3 {
        color: var(--ink);
      }

      .profiles[hidden],
      .mt[hidden] {
        display: none;
      }

      .spread.top {
        align-items: flex-start;
        flex-wrap: wrap;
        gap: 8px;
      }

      .phase-row {
        display: grid;
        grid-template-columns: 1.1fr 1.2fr 1.6fr auto;
        gap: 12px;
        align-items: center;
        padding: 10px 0;
        border-top: 1px solid var(--border);
      }

      .phase-row.head {
        border-top: 0;
        padding-top: 0;
      }

      .phase-row .strong {
        color: var(--ink);
        font-weight: 600;
      }

      .phase-row > :last-child {
        min-width: 64px;
        display: flex;
        justify-content: flex-end;
      }

      .unfold {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        gap: 24px;
      }

      .unfold.two {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }

      .blocks {
        display: flex;
        flex-direction: column;
        gap: 10px;
        margin-top: 14px;
      }

      .block {
        border: 1px solid var(--border);
        border-radius: var(--r-md);
        padding: 12px 14px;
        display: flex;
        flex-direction: column;
        gap: 8px;
      }

      .block-head {
        display: flex;
        align-items: center;
        gap: 8px;
      }

      .step {
        display: flex;
        align-items: baseline;
        gap: 10px;
      }

      .accent-text {
        color: var(--accent-ink);
        font-weight: 600;
      }

      .feel {
        display: flex;
        align-items: baseline;
        gap: 2px;
      }

      .feel .num {
        font-size: 20px;
        font-weight: 600;
      }

      .track {
        height: 6px;
        border-radius: var(--r-pill);
        background: var(--subtle);
        overflow: hidden;
      }

      .fill {
        display: block;
        height: 100%;
        border-radius: var(--r-pill);
        background: var(--brand);
      }

      .quote {
        font-size: 14px;
        line-height: 21px;
        font-style: italic;
        margin-top: 14px;
        padding: 12px;
        border-radius: var(--r-md);
        background: var(--bg);
      }

      .rows {
        display: flex;
        flex-direction: column;
        margin-top: 6px;
      }

      .line {
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 10px 0;
      }

      .line + .line {
        border-top: 1px solid var(--border);
      }

      .mb {
        margin-bottom: 14px;
      }

      .mt {
        margin-top: 14px;
      }

      /* Téléphone : sortie en une colonne, chiffres clés en tuiles, comme la sortie de l'app coach. */
      @media (max-width: 900px) {
        .page {
          gap: 16px;
        }

        .back {
          min-height: 44px;
          margin-bottom: 0;
        }

        .title-line {
          flex-direction: column;
          align-items: stretch;
          gap: 14px;
        }

        .title-line .display {
          overflow-wrap: anywhere;
        }

        .actions .btn {
          flex: 1;
          padding: 0 10px;
        }

        .stats-card {
          padding: 16px;
        }

        .stats {
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 14px 10px;
        }

        .cols {
          grid-template-columns: minmax(0, 1fr);
          gap: 16px;
        }

        .col {
          gap: 16px;
        }

        .profile-row {
          gap: 8px;
        }

        .profile-row tw-workout-profile {
          flex: 1;
          min-width: 0;
        }

        .lbl {
          width: 48px;
        }

        .gap-row {
          flex-wrap: wrap;
          gap: 4px 8px;
        }

        .gap-row .grow {
          flex: 1 1 100%;
        }

        .gap-row .chip {
          margin-left: auto;
        }

        .unfold.two {
          grid-template-columns: minmax(0, 1fr);
        }

        /* Téléphone : chaque phase devient un petit bloc, l'écart reste à droite du titre. */
        .phase-row.head {
          display: none;
        }

        .phase-row {
          grid-template-columns: minmax(0, 1fr) auto;
          gap: 4px 12px;
        }

        .phase-row:first-of-type,
        .phase-row.head + .phase-row {
          border-top: 0;
          padding-top: 0;
        }

        .phase-row > :nth-child(1) {
          grid-column: 1;
          grid-row: 1;
        }

        .phase-row > :nth-child(4) {
          grid-column: 2;
          grid-row: 1;
        }

        .phase-row > :nth-child(2),
        .phase-row > :nth-child(3) {
          grid-column: 1 / -1;
        }

        .phase-row > [data-label]::before {
          content: attr(data-label) ' : ';
          color: var(--text3);
          font-weight: 400;
        }

        .unfold-col .spread {
          flex-wrap: wrap;
        }

        .unfold-col .chip {
          height: auto;
          min-height: 24px;
          padding-top: 4px;
          padding-bottom: 4px;
          white-space: normal;
        }

        .step {
          flex-wrap: wrap;
          gap: 2px 10px;
        }

        .quote {
          overflow-wrap: anywhere;
        }
      }
    `,
  ],
})
export class CoachAthleteSessionPage {
  private readonly coach = inject(CoachService);
  private readonly chat = inject(ChatService);
  private readonly socket = inject(SocketService);
  private readonly router = inject(Router);
  private readonly location = inject(Location);

  /** Largeurs fixes sur ordinateur ; sur téléphone les graphiques se mesurent sur leur carte, sinon ils seraient réduits de moitié. */
  private readonly phone = typeof matchMedia === 'function' && matchMedia('(max-width: 900px)').matches;
  readonly profileWidth = this.phone ? undefined : 560;
  readonly chartWidth = this.phone ? undefined : 640;

  readonly id = input.required<string>();
  readonly runId = input.required<string>();

  readonly quoting = signal(false);
  readonly quoted = signal(false);

  readonly fiche = load(() => this.coach.athlete$(this.id()));
  readonly run = load(() => this.coach.athleteRun$(this.id(), this.runId(), this.fiche.data()?.physical.vma));

  readonly athleteName = computed(() => this.fiche.data()?.name ?? '');

  readonly dayLabel = computed(() => {
    const detail = this.run.data()?.detail;
    if (!detail) return '';
    return detail.startTime ? `${formatDayShort(detail.date)} · ${detail.startTime}` : formatDayShort(detail.date);
  });

  readonly hasHeartRate = computed(() => (this.run.data()?.detail.splits ?? []).some((split) => typeof split.avgHr === 'number'));

  /** Les deux profils se lisent à la même échelle : sinon la comparaison ment. */
  readonly scale = computed(() => {
    const data = this.run.data();
    if (!data) return undefined;
    const done = totals(data.detail.segments).sec;
    const planned = totals(this.plannedSegments()).sec;
    return Math.max(done, planned) || undefined;
  });

  readonly plannedSegments = computed(() => {
    const snapshot = this.run.data()?.snapshot;
    if (!snapshot?.runBlocks?.length) return [];
    const vma = this.fiche.data()?.physical.vma;
    // Les blocs prévus se déplient comme ceux réalisés, avec la VMA de l'athlète.
    return blocksToSegments(snapshot.runBlocks, vma);
  });

  /** Ce que le coach avait demandé, bloc par bloc, à lire à côté du réalisé. */
  readonly plannedBlocks = computed(() => {
    const blocks = this.run.data()?.snapshot?.runBlocks;
    return blocks?.length ? describeBlocks(blocks, this.fiche.data()?.physical.vma) : [];
  });

  /** Forme et type de semaine déclarés par l'athlète avant de partir (espace club). */
  readonly declaredForm = computed(() => {
    const context = this.run.data()?.snapshot?.context;
    const label = contextLabel(context ?? undefined);
    if (!context || !label) return null;
    const effect =
      context.fatigue === -2
        ? 'Allures allégées de 4 % de sa VMA sur les blocs principaux : le « prévu » ci-dessous en tient compte.'
        : context.fatigue === -1
          ? 'Allures allégées de 2 % de sa VMA sur les blocs principaux : le « prévu » ci-dessous en tient compte.'
          : '';
    return { label: label[0].toUpperCase() + label.slice(1), effect };
  });

  readonly gapRows = computed(() => {
    const data = this.run.data();
    const snapshot = data?.snapshot;
    if (!data || !snapshot) return [];
    const rows: { label: string; planned: string; done: string; gap?: string; ok: boolean }[] = [];
    // Séance courue en plusieurs sorties : c'est la séance entière qui se compare au prévu.
    const detail = data.detail.session?.planned ? data.detail.session : data.detail;

    if (snapshot.targetDistance && detail.distanceKm) {
      const gap = detail.distanceKm - snapshot.targetDistance;
      rows.push({
        label: 'Distance',
        planned: `${formatDecimal(snapshot.targetDistance, 1)} km`,
        done: `${formatDecimal(detail.distanceKm, 1)} km`,
        gap: Math.abs(gap) >= 0.1 ? `${gap > 0 ? '+' : '−'}${formatDecimal(Math.abs(gap), 1)} km` : undefined,
        ok: Math.abs(gap) <= 0.5,
      });
    }

    if (snapshot.targetDuration && detail.durationSec) {
      const gap = detail.durationSec - snapshot.targetDuration * 60;
      rows.push({
        label: 'Durée',
        planned: formatClock(snapshot.targetDuration * 60),
        done: formatClock(detail.durationSec),
        gap: Math.abs(gap) >= 60 ? `${gap > 0 ? '+' : '−'}${Math.abs(Math.round(gap / 60))} min` : undefined,
        ok: Math.abs(gap) <= 180,
      });
    }

    const plannedPace = paceToSeconds(snapshot.targetPace ?? null);
    if (plannedPace && detail.paceSecPerKm) {
      const gap = detail.paceSecPerKm - plannedPace;
      rows.push({
        label: 'Allure',
        planned: `${formatPace(plannedPace)} /km`,
        done: `${formatPace(detail.paceSecPerKm)} /km`,
        gap: Math.abs(gap) >= 3 ? `${Math.abs(Math.round(gap))} s/km plus ${gap < 0 ? 'vite' : 'lent'}` : undefined,
        ok: Math.abs(gap) <= 10,
      });
    }

    return rows;
  });

  /** Meilleur kilomètre et meilleure moitié : les repères que le coach regarde en premier. */
  readonly bestEfforts = computed(() => {
    const splits = this.run.data()?.detail.splits ?? [];
    if (splits.length < 2) return [];
    const fastest = Math.min(...splits.map((split) => split.paceSecPerKm));
    const efforts = [{ label: 'Meilleur kilomètre', value: `${formatPace(fastest)} /km` }];
    if (splits.length >= 6) {
      const half = Math.floor(splits.length / 2);
      const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
      const second = mean(splits.slice(half).map((split) => split.paceSecPerKm));
      efforts.push({ label: 'Seconde moitié', value: `${formatPace(second)} /km` });
    }
    return efforts;
  });

  dec(value: number) {
    return formatDecimal(value, 1);
  }

  clock(value: number) {
    return formatClock(value);
  }

  pace(value: number) {
    return formatPace(value);
  }

  quoteInChat() {
    const data = this.run.data();
    if (!data || this.quoting()) return;
    this.quoting.set(true);
    const detail = data.detail;
    const meta = [detail.distanceKm ? `${formatDecimal(detail.distanceKm, 1)} km` : null, formatClock(detail.durationSec)]
      .filter(Boolean)
      .join(' · ');

    this.chat.openWith$(this.id()).subscribe({
      next: (conversation) => {
        this.socket.emit('conversation:join', { conversationId: conversation._id });
        this.socket.emit('message:send', {
          conversationId: conversation._id,
          content: `À propos de « ${detail.title} »`,
          type: 'session',
          sessionRef: { kind: 'run', id: this.runId(), sport: 'running', title: detail.title, date: detail.date, meta },
        });
        this.quoting.set(false);
        this.quoted.set(true);
      },
      error: () => this.quoting.set(false),
    });
  }

  openPlanning() {
    void this.router.navigate(['/coach/athletes', this.id(), 'planning']);
  }

  goBack() {
    if (history.length > 1) this.location.back();
    else void this.router.navigate(['/coach/athletes', this.id()]);
  }
}


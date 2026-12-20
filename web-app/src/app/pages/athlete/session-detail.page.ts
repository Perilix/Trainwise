import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { Location } from '@angular/common';
import { Router } from '@angular/router';

import { formatDayLong, formatDecimal, formatHoursMinutes, formatPace, toIsoDay } from '../../core/format';
import { AuthService } from '../../core/auth.service';
import { load } from '../../core/load';
import { ToastService } from '../../core/toast.service';
import { weekTypeLabel } from '../../domain/prepas';
import { DayFormComponent, type DayFormValue } from '../../ui/day-form.component';
import { FeelingScaleComponent } from '../../ui/expected-feeling.component';
import { AthleteService } from '../../data/athlete.service';
import { SPORT_LABELS, isOtherSport, plannedOtherStats } from '../../domain/other-sports';
import { totals } from '../../domain/sessions';
import { IconComponent } from '../../ui/icon.component';
import { BlockListComponent } from '../../ui/block-list.component';
import { IntensityLegendComponent } from '../../ui/intensity-legend.component';
import { StateViewComponent } from '../../ui/state-view.component';
import { StrengthPlanComponent } from '../../ui/strength-plan.component';
import { WorkoutProfileComponent } from '../../ui/workout-profile.component';
import { formatMeters } from '../../domain/sport-blocks';

/** Séance planifiée ouverte par l'athlète : carte navy de mise en avant, puis le déroulé (DA §6.8). */
@Component({
  selector: 'tw-session-detail',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [BlockListComponent, DayFormComponent, FeelingScaleComponent, IconComponent, IntensityLegendComponent, StateViewComponent, StrengthPlanComponent, WorkoutProfileComponent],
  template: `
    <main class="page">
      @if (session.loading()) {
        <tw-state kind="loading" />
      } @else if (session.error()) {
        <tw-state kind="error" [message]="session.error()">
          <button class="btn btn-ghost btn-sm" (click)="session.reload()">Réessayer</button>
        </tw-state>
      } @else if (session.data(); as data) {
        <button type="button" class="back" (click)="goBack()">
          <tw-icon name="chevron-left" [size]="16" />
          <span class="small">Planning</span>
        </button>

        <div class="cols">
          <div class="main-col">
            <section class="hero">
              <div class="hero-left">
                <span class="overline hl">{{ dayLabel() }}</span>
                <h1 class="h1">{{ data.title }}</h1>
                <div class="chips">
                  @if (data.plannedBy === 'coach' && data.coachName) {
                    <span class="chip chip-on-brand"><tw-icon name="user" [size]="13" [strokeWidth]="2" />Planifiée par {{ data.coachName }}</span>
                  }
                  <span class="chip chip-on-brand">
                    <tw-icon [name]="data.status === 'done' ? 'check' : 'clock'" [size]="13" [strokeWidth]="2" />
                    {{ data.status === 'done' ? 'Faite' : data.status === 'skipped' ? 'Passée' : 'À faire' }}
                  </span>
                </div>
                @if (data.expectedFeeling; as expected) {
                  <tw-feeling-scale class="scale" [value]="expected" label="Difficulté annoncée par ton coach" />
                }
                @if (data.description) {
                  <p class="desc">{{ data.description }}</p>
                }
              </div>
              <div class="hero-right">
                <div class="hero-stats">
                  @for (stat of keyStats(); track stat.label) {
                    <div class="hero-stat">
                      <span class="hero-label">{{ stat.label }}</span>
                      <div class="hero-value">
                        <span class="num">{{ stat.value }}</span>
                        @if (stat.unit) {
                          <span class="hero-unit">{{ stat.unit }}</span>
                        }
                      </div>
                    </div>
                  }
                </div>
                <div class="hero-actions">
                  @if (data.status === 'planned') {
                    <button class="btn btn-inverse grow" type="button" (click)="complete()">
                      <tw-icon name="check" [size]="18" [strokeWidth]="2" />
                      Marquer faite
                    </button>
                    <button class="btn btn-outline-light grow" type="button" (click)="skip()">Passer</button>
                    @if (data.sport === 'running') {
                      <button class="btn btn-outline-light wide" type="button" (click)="detailDone(data.date, data.sessionType)">Préciser ce que j'ai fait</button>
                    }
                  } @else {
                    <button class="btn btn-outline-light grow" type="button" (click)="reopen()">Remettre à faire</button>
                  }
                  @if (data.sport === 'strength') {
                    <button class="btn btn-inverse grow" type="button" (click)="openStrength()">Saisir la séance</button>
                  }
                </div>
              </div>
            </section>

            @if (data.status === 'planned' && data.adjustable && auth.hasFeature('forme-du-jour')) {
              <tw-day-form
                [fatigue]="data.context?.fatigue ?? null"
                [weekType]="data.context?.weekType ?? null"
                [plannedLabel]="data.prepa?.weekType ? weekLabel(data.prepa?.weekType) : ''"
                [plannedType]="data.prepa?.weekType ?? null"
                [coachName]="data.coachName ?? 'ton coach'"
                [busy]="savingForm()"
                (changed)="setDayForm($event)"
              />
            }

            @if (data.segments.length) {
              <section class="card card-pad">
                <span class="h2">Profil de séance</span>
                <div class="profile">
                  <tw-workout-profile [segments]="data.segments" [width]="profileWidth" [height]="72" />
                </div>
                <tw-intensity-legend [sport]="data.sport" />
                <div class="profile-totals">
                  <span class="small muted">Durée estimée {{ estimated().duration }}</span>
                  @if (estimated().distance) {
                    <span class="small muted">Distance estimée {{ estimated().distance }}</span>
                  }
                </div>
              </section>
            }

            @if (data.blocks.length) {
              <section class="card card-pad">
                <span class="h2">Déroulé</span>
                <tw-block-list [blocks]="data.blocks" />
              </section>
            }

            @for (part of data.textPlan; track part.label) {
              <section class="card card-pad">
                <span class="h2">{{ part.label }}</span>
                <p class="body muted mt-sm">{{ part.text }}</p>
              </section>
            }
          </div>

          <aside class="side">
            @if (data.strength; as plan) {
              <section class="card card-pad">
                <span class="h2 mb">Séance de renforcement</span>
                <tw-strength-plan [plan]="plan" />
                <button class="btn btn-primary btn-block mt" type="button" (click)="openStrength()">Saisir la séance</button>
              </section>
            }

            @if (data.linkedRunId) {
              <section class="card card-pad">
                <span class="h2">Sortie rattachée</span>
                <p class="body muted mt-sm">Cette séance a été rapprochée d'une sortie enregistrée.</p>
                <button class="btn btn-ghost btn-block mt" type="button" (click)="openRun(data.linkedRunId!)">
                  <tw-icon name="run" [size]="18" [strokeWidth]="2" />
                  Voir la sortie
                </button>
              </section>
            }

            <section class="card card-pad">
              <span class="h2">Résumé</span>
              <div class="rows">
                <div class="line"><span class="grow body muted">Discipline</span><span class="h3">{{ sportLabels[data.sport] }}</span></div>
                <div class="line"><span class="grow body muted">Origine</span><span class="h3">{{ data.plannedBy === 'coach' ? 'Coach' : 'Toi' }}</span></div>
                <div class="line"><span class="grow body muted">Date</span><span class="h3">{{ dayLabel() }}</span></div>
              </div>
            </section>
          </aside>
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
      }

      .back:hover {
        color: var(--ink);
      }

      .cols {
        display: grid;
        grid-template-columns: minmax(0, 1.65fr) minmax(0, 1fr);
        gap: 20px;
        align-items: start;
      }

      .main-col,
      .side {
        display: flex;
        flex-direction: column;
        gap: 20px;
        min-width: 0;
      }

      .hero {
        background: var(--brand);
        color: var(--on-brand);
        border-radius: var(--r-xl);
        padding: 24px;
        display: grid;
        grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
        gap: 32px;
      }

      .hero-left {
        display: flex;
        flex-direction: column;
      }

      .hl {
        color: var(--highlight);
      }

      .hero h1 {
        margin-top: 10px;
      }

      .chips {
        display: flex;
        align-items: center;
        gap: 6px;
        margin-top: 12px;
        flex-wrap: wrap;
      }

      .scale {
        margin-top: 14px;
        max-width: 420px;
      }

      .desc {
        font-size: 15px;
        line-height: 23px;
        color: rgba(255, 255, 255, 0.72);
        margin-top: 12px;
      }

      .hero-right {
        display: flex;
        flex-direction: column;
        justify-content: flex-end;
      }

      .hero-stats {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 8px;
        padding: 0 0 18px;
        border-bottom: 1px solid rgba(255, 255, 255, 0.14);
      }

      .hero-label {
        font-size: 12px;
        color: rgba(255, 255, 255, 0.6);
      }

      .hero-value {
        display: flex;
        align-items: baseline;
        gap: 3px;
      }

      .hero-value .num {
        font-size: 22px;
        font-weight: 600;
      }

      .hero-unit {
        font-size: 12px;
        color: rgba(255, 255, 255, 0.6);
      }

      .hero-actions {
        display: flex;
        flex-wrap: wrap;
        gap: 10px;
        margin-top: 18px;
      }

      .hero-actions .wide {
        flex: 1 0 100%;
      }

      .profile {
        margin: 16px 0 14px;
      }

      .profile-totals {
        display: flex;
        gap: 18px;
        margin-top: 12px;
      }

      .ex-list {
        display: flex;
        flex-direction: column;
        margin-top: 8px;
      }

      .ex {
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 10px 0;
      }

      .ex + .ex {
        border-top: 1px solid var(--border);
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

      .mt {
        margin-top: 14px;
      }

      .mt-sm {
        margin-top: 6px;
      }

      /* Téléphone : carte navy empilée (titre, chiffres, actions), puis le reste en une colonne. */
      @media (max-width: 900px) {
        .page {
          gap: 12px;
        }

        .back {
          min-height: 44px;
        }

        .cols {
          grid-template-columns: minmax(0, 1fr);
          gap: 16px;
        }

        .main-col,
        .side {
          gap: 16px;
        }

        .hero {
          grid-template-columns: minmax(0, 1fr);
          gap: 18px;
          padding: 20px;
        }

        .scale {
          max-width: none;
        }

        .desc {
          font-size: 14px;
          line-height: 21px;
        }

        .hero-stats {
          padding-top: 16px;
          border-top: 1px solid var(--brand-line);
        }

        .hero-actions .btn {
          min-height: 44px;
          flex-basis: 130px;
        }

        .hero-actions .wide {
          flex-basis: 100%;
        }

        .profile-totals {
          flex-wrap: wrap;
          gap: 4px 18px;
        }

        .line .h3 {
          text-align: right;
        }
      }
    `,
  ],
})
export class SessionDetailPage {
  /** Le libellé d'une note, pour que coach et athlète parlent de la même chose. */

  private readonly athlete = inject(AthleteService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  readonly auth = inject(AuthService);
  readonly savingForm = signal(false);
  readonly weekLabel = weekTypeLabel;
  private readonly location = inject(Location);

  readonly id = input.required<string>();

  /** Largeur fixe sur ordinateur ; sur téléphone le profil se mesure sur sa carte, sinon il serait réduit de moitié. */
  readonly profileWidth = typeof matchMedia === 'function' && matchMedia('(max-width: 900px)').matches ? undefined : 700;

  readonly session = load(() => this.athlete.plannedSession$(this.id()));

  readonly dayLabel = computed(() => {
    const data = this.session.data();
    return data ? formatDayLong(data.date) : '';
  });

  readonly sportLabels = SPORT_LABELS;

  readonly keyStats = computed(() => {
    const data = this.session.data();
    if (!data) return [];
    if (isOtherSport(data.sport)) return plannedOtherStats(data);
    if (data.sport === 'strength') {
      return [
        { label: 'Durée', value: data.durationMin ? formatHoursMinutes(data.durationMin * 60) : '—', unit: '' },
        { label: 'Exercices', value: data.exercisesCount ?? '—', unit: '' },
      ];
    }
    return [
      { label: 'Distance', value: data.distanceKm ? formatDecimal(data.distanceKm, data.distanceKm % 1 ? 1 : 0) : '—', unit: 'km' },
      { label: 'Durée', value: data.durationMin ? formatHoursMinutes(data.durationMin * 60) : '—', unit: '' },
      { label: 'Allure', value: data.paceSecPerKm ? formatPace(data.paceSecPerKm) : '—', unit: data.paceSecPerKm ? '/km' : '' },
    ];
  });

  readonly estimated = computed(() => {
    const segments = this.session.data()?.segments ?? [];
    const total = totals(segments);
    const sport = this.session.data()?.sport;
    // Vélo : on programme en durée ; natation : un volume en mètres.
    const distance = sport === 'bike' ? '' : sport === 'swim' ? formatMeters(total.dist) : `${formatDecimal(total.dist / 1000, 1)} km`;
    return { duration: formatHoursMinutes(total.sec), distance };
  });

  duration(seconds: number) {
    return formatHoursMinutes(seconds);
  }

  exerciseTarget(sets?: number, reps?: string, weight?: number) {
    const parts: string[] = [];
    if (sets) parts.push(`${sets} séries`);
    if (reps) parts.push(`${reps} reps`);
    if (weight) parts.push(`${weight} kg`);
    return parts.join(' · ') || 'À ton rythme';
  }

  /** Déclarer la sortie plutôt que cocher : distance, durée, ressenti, puis le déroulé bloc par bloc. */
  detailDone(date: string, type?: string | null) {
    void this.router.navigate(['/sorties/nouvelle'], { queryParams: { seance: this.id(), jour: toIsoDay(new Date(date)), type: type || undefined } });
  }

  complete() {
    this.athlete.setSessionStatus(this.id(), 'completed').subscribe({ next: () => this.session.reload(true) });
  }

  setDayForm(value: DayFormValue) {
    this.savingForm.set(true);
    this.athlete.setSessionContext(this.id(), value).subscribe({
      next: () => {
        this.savingForm.set(false);
        this.session.reload(true);
      },
      error: () => {
        this.savingForm.set(false);
        this.toast.error('Ta forme n’a pas pu être enregistrée.');
      },
    });
  }

  skip() {
    this.athlete.setSessionStatus(this.id(), 'skipped').subscribe({ next: () => this.session.reload(true) });
  }

  reopen() {
    this.athlete.setSessionStatus(this.id(), 'planned').subscribe({ next: () => this.session.reload(true) });
  }

  openStrength() {
    void this.router.navigate(['/muscu', this.id()]);
  }

  openRun(runId: string) {
    void this.router.navigate(['/sorties', runId]);
  }

  goBack() {
    if (history.length > 1) this.location.back();
    else void this.router.navigate(['/planning']);
  }
}

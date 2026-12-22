import { ChangeDetectionStrategy, Component, Directive, computed, input, signal } from '@angular/core';

import { formatPace } from '../core/format';
import { RouterLink } from '@angular/router';

import type { SessionView, StepChart, StepView } from '../domain/step-comparison';

const pct = (level: number) => Math.max(0, Math.min(1, level)) * 100;

/** Séance courue en plusieurs sorties : la liste des sorties, chacune ouvrable. */
@Component({
  selector: 'tw-session-parts',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink],
  template: `
    <span class="h2">Séance en {{ session().parts.length }} sorties</span>
    <p class="small muted note">La montre a été arrêtée entre les parties : elles sont lues ensemble pour comparer au prévu.</p>
    <div class="list">
      @for (part of session().parts; track part.id) {
        @if (part.current) {
          <div class="row on" aria-current="page">
            <span class="h3">{{ part.label }}</span>
            <span class="small muted num">{{ part.detail }}</span>
            <span class="chip">Cette sortie</span>
          </div>
        } @else {
          <a class="row" [routerLink]="base().concat(part.id)">
            <span class="h3">{{ part.label }}</span>
            <span class="small muted num">{{ part.detail }}</span>
            <span class="small link">Ouvrir</span>
          </a>
        }
      }
    </div>
  `,
  styles: [
    `
      :host {
        display: block;
      }

      .note {
        margin: 4px 0 12px;
      }

      .row {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto auto;
        gap: 12px;
        align-items: center;
        padding: 10px 0;
        border-top: 1px solid var(--border);
        color: inherit;
        text-decoration: none;
      }

      .link {
        color: var(--accent-ink);
        font-weight: 600;
      }

      a.row:hover .link {
        text-decoration: underline;
      }

      @media (max-width: 900px) {
        .row {
          grid-template-columns: minmax(0, 1fr) auto;
        }

        .row > :nth-child(2) {
          grid-column: 1;
          grid-row: 2;
        }

        .row > :nth-child(3) {
          grid-row: 1 / span 2;
        }
      }
    `,
  ],
})
export class SessionPartsComponent {
  readonly session = input.required<SessionView>();
  /** Début du lien vers une sortie ; son identifiant s'ajoute au bout. */
  readonly base = input.required<string[]>();
}

/** Styles communs aux trois diagrammes prévu / réalisé. */
const SHARED = `
  :host {
    display: block;
  }

  .legend {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 16px;
    font-size: 12px;
    color: var(--text2);
  }

  .legend span {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  .key {
    width: 12px;
    height: 12px;
    border-radius: 3px;
    flex: none;
  }

  .key.run {
    background: var(--accent-ink);
  }

  .key.calm {
    background: var(--int-1);
    box-shadow: inset 0 0 0 1px var(--int-2);
  }

  .key.plan {
    background: var(--violet);
  }

  .key.line {
    height: 3px;
    width: 16px;
    border-radius: 2px;
    background: var(--violet-ink);
  }

  .dot {
    display: block;
    width: 10px;
    height: 10px;
    border-radius: 50%;
    flex: none;
    box-sizing: border-box;
    background: var(--success);
    border: 1.5px solid var(--success-ink);
  }

  .dot.off {
    background: var(--warn);
    border-color: var(--warn-ink);
  }

  .detail {
    margin-top: 16px;
    padding: 12px 14px;
    border-radius: var(--r-md);
    background: var(--subtle);
  }

  .detail-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
    margin-bottom: 8px;
  }

  .facts {
    display: flex;
    flex-wrap: wrap;
    gap: 8px 28px;
  }

  .fact {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .fact b {
    font-weight: 600;
    font-size: 14px;
    color: var(--ink);
    font-variant-numeric: tabular-nums;
  }

  .fact b.warn {
    color: var(--warn-ink);
  }

  .fact b.good {
    color: var(--success-ink);
  }

  button.col,
  button.group {
    appearance: none;
    border: 0;
    background: none;
    padding: 0;
    margin: 0;
    font: inherit;
    color: inherit;
    cursor: pointer;
  }

  button:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
    border-radius: 4px;
  }
`;

/** Sélection d'une étape : au survol sur ordinateur, au toucher sur téléphone. */
@Directive()
abstract class StepSelection {
  readonly chart = input.required<StepChart>();
  protected readonly picked = signal<string | undefined>(undefined);
  protected abstract pool(): readonly StepView[];

  readonly selected = computed(() => {
    const pool = this.pool();
    return pool.find((step) => step.key === this.picked()) ?? pool.find((step) => step.key === this.chart().focusKey) ?? pool[0];
  });

  pick(step: StepView) {
    this.picked.set(step.key);
  }

  hover(event: PointerEvent, step: StepView) {
    if (event.pointerType === 'mouse') this.picked.set(step.key);
  }

  readonly pct = pct;
  readonly pace = formatPace;
  /** Le repère se pose au-dessus de la plus haute des deux : la barre ou le trait de cible. */
  readonly peak = (step: StepView) => pct(Math.max(step.doneLevel, step.plannedLevel ?? 0));
  readonly aria = (step: StepView) =>
    `${step.title} : prévu ${step.plannedLabel}, réalisé ${step.doneLabel}${step.status === 'ok' ? ', dans la cible' : step.status === 'off' ? ', hors cible' : ''}`;
}

/** Frise du coach : une barre par étape (largeur = durée, hauteur = vitesse), la cible en trait violet. */
@Component({
  selector: 'tw-step-timeline',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="legend">
      <span><i class="key run"></i>Allure de course</span>
      <span><i class="key calm"></i>Allure calme</span>
      <span><i class="key line"></i>Allure prévue</span>
      <span><i class="dot"></i>Dans la cible</span>
      <span><i class="dot off"></i>Hors cible</span>
    </div>

    <div class="frame">
      <div class="plot" [class.tight]="chart().repShare < 0.045" [class.roomy]="chart().repShare >= 0.09">
        @for (line of chart().grid; track line.label) {
          <div class="grid" [style.bottom.%]="pct(line.level)"><span>{{ line.label }}</span></div>
        }
        <div class="bars">
          @for (step of chart().steps; track step.key) {
            <button
              type="button"
              class="col"
              [class.sel]="selected().key === step.key"
              [style.flex]="step.seconds + ' 1 0'"
              [attr.aria-label]="aria(step)"
              (pointerenter)="hover($event, step)"
              (focus)="pick(step)"
              (click)="pick(step)"
            >
              <span class="bar" [class.calm]="step.calm" [style.height.%]="pct(step.doneLevel)"></span>
              @if (step.plannedLevel) {
                <span class="target" [style.bottom.%]="pct(step.plannedLevel)"></span>
              }
              @if (step.kind === 'effort' && (step.status === 'ok' || step.status === 'off')) {
                <span class="mark" [style.bottom]="'calc(' + peak(step) + '% + 8px)'">
                  @if (step.status === 'off') {
                    <span class="gap">{{ step.gapLabel }}</span>
                  }
                  <i class="dot" [class.off]="step.status === 'off'"></i>
                </span>
              }
            </button>
          }
        </div>
      </div>

      <div class="strip">
        @for (phase of chart().phases; track $index) {
          <span [style.flex]="phase.seconds + ' 1 0'" [title]="phase.label">{{ phase.label }}</span>
        }
      </div>
      <div class="axis">
        @for (tick of chart().ticks; track tick.label) {
          <span [style.left.%]="tick.at * 100" [class.first]="$first">{{ tick.label }}</span>
        }
      </div>
    </div>

    @if (selected(); as step) {
      <div class="detail" aria-live="polite">
        <div class="detail-head">
          <span class="h3">{{ step.title }}</span>
          @if (step.status === 'ok') {
            <span class="chip chip-done">Dans la cible</span>
          } @else if (step.status === 'off') {
            <span class="chip chip-warn">Hors cible</span>
          }
        </div>
        <div class="facts">
          <span class="fact"><span class="overline">Prévu</span><b>{{ step.plannedLabel }}</b></span>
          <span class="fact"><span class="overline">Réalisé</span><b>{{ step.doneLabel }}</b></span>
          @if (step.gapLabel) {
            <span class="fact"><span class="overline">Écart</span><b [class.warn]="step.status === 'off'" [class.good]="step.status === 'ok'">{{ step.gapLabel }}/km</b></span>
          }
          @if (step.heartRate) {
            <span class="fact"><span class="overline">FC moyenne</span><b>{{ step.heartRate }} bpm</b></span>
          }
        </div>
      </div>
    }
  `,
  styles: [
    SHARED,
    `
      .frame {
        margin-top: 14px;
        padding-left: 44px;
      }

      .plot {
        position: relative;
        height: 190px;
        margin-top: 38px;
        border-bottom: 1px solid var(--border-strong);
      }

      .grid {
        position: absolute;
        left: 0;
        right: 0;
        border-top: 1px dashed var(--border);
      }

      .grid span {
        position: absolute;
        right: 100%;
        top: -8px;
        margin-right: 8px;
        font-size: 11px;
        line-height: 16px;
        color: var(--text3);
        font-variant-numeric: tabular-nums;
      }

      .bars {
        position: absolute;
        inset: 0;
        display: flex;
      }

      button.col {
        position: relative;
        min-width: 3px;
        height: 100%;
      }

      .bar {
        position: absolute;
        left: 1px;
        right: 1px;
        bottom: 0;
        min-height: 4px;
        border-radius: 4px 4px 0 0;
        background: var(--accent-ink);
        box-sizing: border-box;
      }

      .bar.calm {
        background: var(--int-1);
        border: 1px solid var(--int-2);
        border-bottom: 0;
      }

      .col.sel .bar {
        box-shadow: 0 0 0 2px var(--surface), 0 0 0 4px var(--ink);
      }

      .target {
        position: absolute;
        left: -1px;
        right: -1px;
        height: 3px;
        margin-bottom: -1.5px;
        border-radius: 2px;
        background: var(--violet-ink);
        z-index: 1;
      }

      .mark {
        position: absolute;
        left: 50%;
        transform: translateX(-50%);
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 3px;
        z-index: 2;
        pointer-events: none;
      }

      .gap {
        font-size: 11px;
        line-height: 14px;
        font-weight: 600;
        white-space: nowrap;
        color: var(--warn-ink);
        font-variant-numeric: tabular-nums;
      }

      .plot.tight .gap {
        display: none;
      }

      .strip {
        display: flex;
        gap: 2px;
        margin-top: 8px;
      }

      .strip span {
        min-width: 0;
        padding: 3px 6px;
        border-radius: 6px;
        background: var(--subtle);
        font-size: 11px;
        line-height: 16px;
        color: var(--text2);
        text-align: center;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }

      .axis {
        position: relative;
        height: 18px;
        margin-top: 6px;
      }

      .axis span {
        position: absolute;
        transform: translateX(-50%);
        font-size: 11px;
        color: var(--text3);
        white-space: nowrap;
        font-variant-numeric: tabular-nums;
      }

      .axis span.first {
        transform: none;
      }

      @media (max-width: 900px) {
        .frame {
          padding-left: 36px;
        }

        .plot {
          height: 160px;
        }

        .plot:not(.roomy) .gap {
          display: none;
        }

        .grid span {
          margin-right: 6px;
        }
      }
    `,
  ],
})
export class StepTimelineComponent extends StepSelection {
  protected pool() {
    return this.chart().steps;
  }
}

/** Les répétitions une à une, centrées sur la cible : au-dessus plus vite, en dessous plus lent. */
@Component({
  selector: 'tw-step-reps',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="scroll">
      <div class="inner" [style.min-width.px]="chart().reps.length * 38">
        <div class="plot">
          <span class="side up">Plus vite</span>
          <span class="side down">Plus lent</span>
          <div class="band" [style.height.%]="band()"></div>
          <div class="center"></div>
          <div class="cols">
            @for (step of chart().reps; track step.key) {
              <span class="cell"><i class="dot" [class.off]="step.status === 'off'" [style.top.%]="top(step)"></i></span>
            }
          </div>
        </div>
        <div class="cols table">
          @for (step of chart().reps; track step.key) {
            <span class="cell">
              <span class="overline">{{ step.rep }}</span>
              <b>{{ pace(step.donePace!) }}</b>
              <span class="delta" [class.warn]="step.status === 'off'">{{ step.gapLabel }}</span>
              @if (step.heartRate) {
                <span class="hr">{{ step.heartRate }}<span class="unit"> bpm</span></span>
              }
            </span>
          }
        </div>
      </div>
    </div>
    <div class="legend">
      <span><i class="key line"></i>Allure prévue</span>
      <span><i class="key zone"></i>Cible à ± {{ chart().tolerance }} s/km</span>
    </div>
  `,
  styles: [
    SHARED,
    `
      .scroll {
        overflow-x: auto;
      }

      .plot {
        position: relative;
        height: 120px;
      }

      .side {
        position: absolute;
        left: 0;
        font-size: 11px;
        color: var(--text3);
      }

      .side.up {
        top: 0;
      }

      .side.down {
        bottom: 0;
      }

      .band {
        position: absolute;
        left: 0;
        right: 0;
        top: 50%;
        transform: translateY(-50%);
        background: var(--success-soft);
        border-radius: 4px;
      }

      .center {
        position: absolute;
        left: 0;
        right: 0;
        top: 50%;
        height: 2px;
        margin-top: -1px;
        background: var(--violet-ink);
      }

      .cols {
        position: absolute;
        inset: 0;
        display: flex;
      }

      .cols.table {
        position: static;
        margin-top: 8px;
        border-top: 1px solid var(--border);
        padding-top: 8px;
      }

      .cell {
        position: relative;
        flex: 1 1 0;
        min-width: 0;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 2px;
      }

      .plot .dot {
        position: absolute;
        left: 50%;
        width: 12px;
        height: 12px;
        margin: -6px 0 0 -6px;
      }

      .cell b {
        font-size: 13px;
        font-weight: 600;
        color: var(--ink);
        font-variant-numeric: tabular-nums;
      }

      .delta,
      .hr {
        font-size: 11px;
        color: var(--text2);
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
      }

      .delta.warn {
        color: var(--warn-ink);
        font-weight: 600;
      }

      .legend {
        margin-top: 12px;
      }

      @media (max-width: 900px) {
        .unit {
          display: none;
        }
      }

      .key.zone {
        background: var(--success-soft);
        box-shadow: inset 0 0 0 1px var(--success);
      }
    `,
  ],
})
export class StepRepsComponent {
  readonly chart = input.required<StepChart>();
  readonly pace = formatPace;
  readonly band = computed(() => (this.chart().tolerance / this.chart().gapRange) * 100);
  /** Écart positif = plus lent = sous la ligne. */
  readonly top = (step: StepView) => 50 + (Math.max(-1, Math.min(1, (step.gap ?? 0) / this.chart().gapRange)) * 50 * 0.92);
}

/** Vue de l'athlète : pour chaque étape, la barre prévue (violet) à côté de la barre réalisée (bleu). */
@Component({
  selector: 'tw-step-pairs',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="legend">
      <span><i class="key plan"></i>Prévu{{ byCoach() ? ' par ton coach' : '' }}</span>
      <span><i class="key run"></i>Réalisé</span>
      <span><i class="dot"></i>Dans la cible</span>
      <span><i class="dot off"></i>Hors cible, écart en s/km</span>
    </div>

    <div class="scroll">
      <div class="inner" [style.min-width.px]="chart().pairs.length * 34">
        <div class="plot">
          @for (step of chart().pairs; track step.key) {
            <button
              type="button"
              class="group"
              [class.sel]="selected().key === step.key"
              [attr.aria-label]="aria(step)"
              (pointerenter)="hover($event, step)"
              (focus)="pick(step)"
              (click)="pick(step)"
            >
              <span class="pair">
                <span class="bar plan" [style.height.%]="pct(step.plannedLevel ?? 0)"></span>
                @if (step.status !== 'missed') {
                  <span class="bar" [style.height.%]="pct(step.doneLevel)"></span>
                } @else {
                  <span class="bar none"></span>
                }
              </span>
              @if (step.status === 'ok' || step.status === 'off') {
                <span class="mark" [style.bottom]="'calc(' + peak(step) + '% + 8px)'">
                  @if (step.status === 'off') {
                    <span class="gap">{{ step.gapLabel }}</span>
                  }
                  <i class="dot" [class.off]="step.status === 'off'"></i>
                </span>
              }
            </button>
          }
        </div>
        <div class="names">
          @for (step of chart().pairs; track step.key) {
            <span [class.on]="selected().key === step.key">{{ step.short }}</span>
          }
        </div>
      </div>
    </div>

    @if (selected(); as step) {
      <div class="detail" aria-live="polite">
        <div class="detail-head">
          <span class="h3">{{ step.title }}</span>
          @if (step.status === 'ok') {
            <span class="chip chip-done">Dans la cible</span>
          } @else if (step.status === 'off') {
            <span class="chip chip-warn">Hors cible</span>
          }
        </div>
        <div class="facts">
          <span class="fact"><span class="overline">Prévu</span><b>{{ step.plannedLabel }}</b></span>
          <span class="fact"><span class="overline">Réalisé</span><b>{{ step.doneLabel }}</b></span>
        </div>
        @if (step.gapSentence) {
          <p class="small muted line">{{ step.gapSentence }}</p>
        }
      </div>
    }
  `,
  styles: [
    SHARED,
    `
      .scroll {
        margin-top: 14px;
        overflow-x: auto;
      }

      .plot {
        display: flex;
        height: 180px;
        margin-top: 36px;
        border-bottom: 1px solid var(--border-strong);
      }

      button.group {
        position: relative;
        flex: 1 1 0;
        min-width: 0;
        height: 100%;
        display: flex;
        justify-content: center;
      }

      .pair {
        display: flex;
        align-items: flex-end;
        justify-content: center;
        gap: 2px;
        width: 100%;
        max-width: 52px;
        height: 100%;
        padding: 0 3px;
        box-sizing: border-box;
      }

      .bar {
        flex: 1 1 0;
        min-height: 4px;
        border-radius: 4px 4px 0 0;
        background: var(--accent-ink);
      }

      .bar.plan {
        background: var(--violet);
      }

      .bar.none {
        min-height: 0;
        height: 0;
      }

      .group.sel .pair {
        background: var(--subtle);
        border-radius: 6px 6px 0 0;
      }

      .mark {
        position: absolute;
        left: 50%;
        transform: translateX(-50%);
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 3px;
        pointer-events: none;
      }

      .gap {
        font-size: 11px;
        line-height: 14px;
        font-weight: 600;
        white-space: nowrap;
        color: var(--warn-ink);
        font-variant-numeric: tabular-nums;
      }

      .names {
        display: flex;
        margin-top: 6px;
      }

      .names span {
        flex: 1 1 0;
        min-width: 0;
        text-align: center;
        font-size: 11px;
        line-height: 16px;
        color: var(--text3);
        white-space: nowrap;
        overflow: hidden;
        font-variant-numeric: tabular-nums;
      }

      .names span.on {
        color: var(--ink);
        font-weight: 600;
      }

      .line {
        margin: 8px 0 0;
      }
    `,
  ],
})
export class StepPairsComponent extends StepSelection {
  readonly byCoach = input(false);

  protected pool() {
    return this.chart().pairs;
  }
}

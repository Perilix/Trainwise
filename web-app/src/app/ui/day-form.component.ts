import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';

import type { ApiWeekType } from '../core/api-types';
import { WEEK_TYPES } from '../domain/prepas';

/** Les cinq niveaux de forme du coach : du « − − » (très fatigué) au « + + » (très en forme). */
export const FATIGUE_LEVELS: { value: number; sign: string; label: string }[] = [
  { value: -2, sign: '− −', label: 'Très fatigué' },
  { value: -1, sign: '−', label: 'Fatigué' },
  { value: 0, sign: '0', label: 'Normal' },
  { value: 1, sign: '+', label: 'En forme' },
  { value: 2, sign: '+ +', label: 'Très en forme' },
];

export type DayFormValue = { fatigue: number | null; weekType: ApiWeekType | null };

/**
 * Forme du jour : l'athlète dit comment il se sent et quel type de semaine il
 * vit. Les allures de la séance s'ajustent ; le coach voit la réponse.
 * Fonctionnalité d'espace, d'où la teinte `--space`.
 */
@Component({
  selector: 'tw-day-form',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="form" [class.busy]="busy()">
      <span class="title">Ta forme aujourd'hui</span>
      <div class="levels" role="radiogroup" aria-label="Ta forme aujourd'hui">
        @for (level of levels; track level.value) {
          <button
            type="button"
            class="level"
            role="radio"
            [class.on]="fatigue() === level.value"
            [attr.aria-checked]="fatigue() === level.value"
            [disabled]="busy()"
            (click)="changed.emit({ fatigue: level.value, weekType: weekType() })"
          >
            <span class="sign" aria-hidden="true">{{ level.sign }}</span>
            <span class="label">{{ level.label }}</span>
          </button>
        }
      </div>

      <div class="week">
        <label for="day-form-week" class="caption">Ta semaine, en vrai</label>
        <select id="day-form-week" class="input" [disabled]="busy()" (change)="pickWeek($event)">
          <option value="" [selected]="!weekType()">Comme prévu{{ plannedLabel() ? ' (' + plannedLabel() + ')' : '' }}</option>
          @for (type of weekTypes; track type.value) {
            <option [value]="type.value" [selected]="type.value === weekType()">{{ type.label }}</option>
          }
        </select>
      </div>

      <p class="note">{{ note() }}</p>
    </section>
  `,
  styles: [
    `
      .form {
        display: flex;
        flex-direction: column;
        gap: 12px;
        padding: 16px;
        border-radius: var(--r-xl);
        background: var(--space-soft);
        border: 1px solid var(--space-line);
      }

      .form.busy {
        opacity: 0.7;
      }

      .title {
        font-size: 13px;
        line-height: 16px;
        font-weight: 800;
        letter-spacing: 0.06em;
        text-transform: uppercase;
        color: var(--space-ink);
      }

      .levels {
        display: grid;
        grid-template-columns: repeat(5, minmax(0, 1fr));
        gap: 8px;
      }

      .level {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 2px;
        min-height: 64px;
        padding: 6px 4px;
        border-radius: var(--r-md);
        border: 1px solid var(--border-strong);
        background: var(--surface);
        color: var(--ink);
      }

      .level.on {
        background: var(--space);
        border-color: var(--space);
        color: var(--on-space);
      }

      .sign {
        font-size: 18px;
        line-height: 22px;
        font-weight: 700;
      }

      .label {
        font-size: 11px;
        line-height: 13px;
        font-weight: 600;
        text-align: center;
      }

      .week {
        display: flex;
        flex-direction: column;
        gap: 6px;
        max-width: 320px;
      }

      .caption {
        font-size: 12px;
        font-weight: 500;
        color: var(--text2);
      }

      .note {
        margin: 0;
        font-size: 13px;
        line-height: 18px;
        color: var(--space-ink);
      }

      @media (max-width: 900px) {
        .levels {
          gap: 6px;
        }

        .level {
          padding: 6px 2px;
        }

        .label {
          font-size: 10px;
          overflow-wrap: anywhere;
        }

        .week {
          max-width: none;
        }
      }
    `,
  ],
})
export class DayFormComponent {
  readonly fatigue = input<number | null>(null);
  readonly weekType = input<ApiWeekType | null>(null);
  /** Type de semaine prévu par le coach, pour le rappeler dans le choix « Comme prévu ». */
  readonly plannedLabel = input('');
  /** Type de semaine prévu : une récupération ou une reprise allège déjà les allures. */
  readonly plannedType = input<ApiWeekType | null>(null);
  readonly coachName = input('ton coach');
  readonly busy = input(false);
  readonly changed = output<DayFormValue>();

  readonly levels = FATIGUE_LEVELS;
  readonly weekTypes = WEEK_TYPES;

  readonly note = computed(() => {
    const who = this.coachName();
    // Mêmes règles que l'API (services/clubPace.js) : la semaine vécue, sinon la semaine prévue, puis la fatigue.
    const week = { recuperation: 2, reprise: 4 }[(this.weekType() ?? this.plannedType()) as string] ?? 0;
    const tired = this.fatigue() === -2 ? 4 : this.fatigue() === -1 ? 2 : 0;
    const untouched = this.fatigue() === null && !this.weekType();
    if (week + tired) {
      const why = [week ? (this.weekType() ?? this.plannedType()) === 'reprise' ? 'semaine de reprise' : 'semaine de récupération' : '', tired ? 'fatigue' : ''].filter(Boolean).join(' + ');
      const tail = untouched ? `Dis comment tu te sens : elles s'ajustent et ${who} voit ta réponse.` : `${who} voit ta réponse.`;
      return `Allures allégées de ${week + tired} % de ta VMA sur les blocs principaux (${why}). ${tail}`;
    }
    if (untouched) return `Dis comment tu te sens : tes allures s'ajustent et ${who} voit ta réponse.`;
    return `Allures du coach conservées. ${who} voit ta réponse.`;
  });

  pickWeek(event: Event) {
    const value = (event.target as HTMLSelectElement).value;
    const weekType = WEEK_TYPES.find((type) => type.value === value)?.value ?? null;
    this.changed.emit({ fatigue: this.fatigue(), weekType });
  }
}

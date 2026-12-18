import { ChangeDetectionStrategy, Component, inject, input, output, signal } from '@angular/core';

import { ApiError } from '../core/api.service';
import type { ApiRaceIndexes } from '../core/api-types';
import { CoachService } from '../data/coach.service';

const DISTANCES: { key: keyof ApiRaceIndexes; label: string }[] = [
  { key: 'k5', label: '5 km' },
  { key: 'k10', label: '10 km' },
  { key: 'half', label: 'Semi' },
  { key: 'marathon', label: 'Marathon' },
];

/**
 * Indices de course d'un athlète, de 0 à 6, posés par le coach. Ils servent au
 * calcul d'allure du club pour les blocs en indice « Course » : 6 = l'athlète
 * tient l'allure de sa VMA, 0 = celle d'une VMA plus basse de 1 km/h.
 */
@Component({
  selector: 'tw-race-indexes',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="card card-pad">
      <div class="head">
        <span class="h2">Indices de course</span>
        <span class="chip chip-space">Calcul d'allure du club</span>
      </div>
      <p class="small muted">De 0 à 6, par distance. Ils règlent l'allure des blocs en indice « Course ».</p>
      <div class="grid">
        @for (distance of distances; track distance.key) {
          <div class="field">
            <label [for]="'race-index-' + distance.key">{{ distance.label }}</label>
            <select [id]="'race-index-' + distance.key" class="input" [disabled]="saving()" (change)="set(distance.key, $event)">
              <option value="" [selected]="value(distance.key) === null">—</option>
              @for (level of levels; track level) {
                <option [value]="level" [selected]="value(distance.key) === level">{{ level }}</option>
              }
            </select>
          </div>
        }
      </div>
      @if (error()) {
        <p class="small err">{{ error() }}</p>
      }
    </section>
  `,
  styles: [
    `
      .head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        flex-wrap: wrap;
        margin-bottom: 6px;
      }

      .grid {
        display: grid;
        grid-template-columns: repeat(4, minmax(0, 1fr));
        gap: 12px;
        margin-top: 14px;
      }

      .err {
        color: var(--danger);
        margin-top: 10px;
      }

      @media (max-width: 900px) {
        .grid {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
      }
    `,
  ],
})
export class RaceIndexesComponent {
  private readonly coach = inject(CoachService);

  readonly athleteId = input.required<string>();
  readonly indexes = input<ApiRaceIndexes | null | undefined>(null);
  readonly saved = output<void>();

  readonly distances = DISTANCES;
  readonly levels = [0, 1, 2, 3, 4, 5, 6];
  readonly saving = signal(false);
  readonly error = signal('');

  value(key: keyof ApiRaceIndexes): number | null {
    return this.indexes()?.[key] ?? null;
  }

  set(key: keyof ApiRaceIndexes, event: Event) {
    const raw = (event.target as HTMLSelectElement).value;
    const next = { k5: this.value('k5'), k10: this.value('k10'), half: this.value('half'), marathon: this.value('marathon'), [key]: raw === '' ? null : Number(raw) };
    this.saving.set(true);
    this.error.set('');
    this.coach.updateAthleteRaceIndexes(this.athleteId(), next).subscribe({
      next: () => {
        this.saving.set(false);
        this.saved.emit();
      },
      error: (err: unknown) => {
        this.saving.set(false);
        this.error.set(err instanceof ApiError ? err.message : 'Enregistrement impossible.');
      },
    });
  }
}

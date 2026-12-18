import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import type { Segment } from '../domain/sessions';
import { SPORT_CLASS, SPORT_ICONS, isQuality, subtypeLabel, subtypeShort, type SportKey } from '../domain/sports';
import { IconComponent } from './icon.component';
import { WorkoutProfileComponent } from './workout-profile.component';

/**
 * Une séance type, reconnaissable d'un coup d'œil : la couleur et l'icône du
 * sport, le sous-type écrit (Fractionné, Tempo…), et le profil de la séance.
 * Une séance de qualité est en couleur pleine, une séance facile en clair.
 *
 * `compact` : la version d'une case de grille (éditeur de prépa).
 */
@Component({
  selector: 'tw-template-card',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent, WorkoutProfileComponent],
  host: { '[class]': 'hostClass()' },
  template: `
    @if (compact()) {
      <span class="kind"><tw-icon [name]="icon()" [size]="12" [strokeWidth]="2" />{{ subtype() }}</span>
      <span class="name clamp">{{ name() }}</span>
    } @else {
      <div class="head">
        <span class="tile"><tw-icon [name]="icon()" [size]="18" [strokeWidth]="1.9" /></span>
        <div class="texts">
          <span class="name truncate">{{ name() }}</span>
          <div class="meta">
            <span class="sub">{{ subtype() }}</span>
            @if (meta()) {
              <span class="caption muted truncate">{{ meta() }}</span>
            }
          </div>
        </div>
      </div>
    }
    @if (segments().length) {
      <tw-workout-profile [segments]="segments()" [height]="compact() ? 14 : 18" [gap]="1" />
    }
  `,
  styles: [
    `
      :host {
        display: flex;
        flex-direction: column;
        gap: 8px;
        min-width: 0;
        padding: 10px;
        border-radius: var(--r-md);
        border: 1px solid var(--border);
        background: var(--surface);
        color: var(--ink);
      }

      :host(.compact) {
        gap: 3px;
        padding: 7px 6px 6px;
        border: 0;
        border-radius: 10px;
        background: var(--s-soft);
        height: 100%;
      }

      :host(.compact.quality) {
        box-shadow: inset 0 0 0 1.5px var(--s-ink);
      }

      .head {
        display: flex;
        align-items: center;
        gap: 10px;
        min-width: 0;
      }

      .tile {
        width: 34px;
        height: 34px;
        border-radius: var(--r-sm);
        background: var(--s-soft);
        color: var(--s-ink);
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }

      .texts {
        display: flex;
        flex-direction: column;
        gap: 2px;
        min-width: 0;
        flex: 1;
      }

      .name {
        font-size: 14px;
        line-height: 20px;
        font-weight: 600;
      }

      :host(.compact) .name {
        font-size: 12px;
        line-height: 15px;
        flex: 1;
      }

      .clamp {
        overflow: hidden;
        display: -webkit-box;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
      }

      .meta {
        display: flex;
        align-items: center;
        gap: 6px;
        min-width: 0;
      }

      .sub {
        display: inline-flex;
        align-items: center;
        height: 20px;
        padding: 0 8px;
        border-radius: var(--r-pill);
        background: var(--s-soft);
        color: var(--s-ink);
        font-size: 11px;
        font-weight: 600;
        white-space: nowrap;
        flex-shrink: 0;
      }

      :host(.quality) .tile,
      :host(.quality) .sub {
        background: var(--s-ink);
        color: var(--s-on);
      }

      .kind {
        display: flex;
        align-items: center;
        gap: 4px;
        font-size: 9px;
        line-height: 12px;
        font-weight: 700;
        letter-spacing: 0.02em;
        text-transform: uppercase;
        color: var(--s-ink);
        white-space: nowrap;
        overflow: hidden;
      }

      /* Petit écran : la version compacte occupe une ligne entière (jour d'une prépa), le texte grandit. */
      @media (max-width: 900px) {
        :host(.compact) {
          gap: 4px;
          padding: 9px 10px 8px;
        }

        :host(.compact) .name {
          font-size: 14px;
          line-height: 19px;
        }

        .kind {
          font-size: 10px;
        }
      }
    `,
  ],
})
export class TemplateCardComponent {
  readonly name = input.required<string>();
  readonly sport = input.required<SportKey>();
  readonly sessionType = input<string | undefined>(undefined);
  readonly meta = input('');
  readonly segments = input<readonly Segment[]>([]);
  readonly compact = input(false);

  readonly icon = computed(() => SPORT_ICONS[this.sport()]);
  readonly subtype = computed(() => (this.compact() ? subtypeShort : subtypeLabel)(this.sport(), this.sessionType()));
  readonly hostClass = computed(() => [SPORT_CLASS[this.sport()], isQuality(this.sessionType()) ? 'quality' : '', this.compact() ? 'compact' : ''].filter(Boolean).join(' '));
}

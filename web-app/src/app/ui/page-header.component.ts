import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/** En-tête d'écran : titre, sous-titre, et actions à droite. */
@Component({
  selector: 'tw-page-header',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="head">
      <div class="titles">
        <h1 class="display">{{ title() }}</h1>
        @if (subtitle()) {
          <p class="body muted">{{ subtitle() }}</p>
        }
      </div>
      <div class="actions"><ng-content /></div>
    </div>
  `,
  styles: [
    `
      .head {
        display: flex;
        align-items: flex-end;
        justify-content: space-between;
        gap: 24px;
      }

      .titles {
        display: flex;
        flex-direction: column;
        gap: 2px;
        min-width: 0;
      }

      .actions {
        display: flex;
        align-items: center;
        gap: 10px;
        flex-shrink: 0;
      }

      /* Petit écran : les actions passent sous le titre et prennent la largeur. */
      @media (max-width: 900px) {
        .head {
          flex-direction: column;
          align-items: stretch;
          gap: 14px;
        }

        .actions {
          flex-wrap: wrap;
        }

        .actions:empty {
          display: none;
        }
      }
    `,
  ],
})
export class PageHeaderComponent {
  readonly title = input('');
  readonly subtitle = input('');
}

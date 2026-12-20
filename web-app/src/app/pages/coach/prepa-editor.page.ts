import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { Router } from '@angular/router';

import { ApiError } from '../../core/api.service';
import type { ApiPrepaTemplate, ApiWeekType } from '../../core/api-types';
import { load } from '../../core/load';
import { ToastService } from '../../core/toast.service';
import { CoachService } from '../../data/coach.service';
import { DAY_LABELS, DAY_NAMES, WEEK_TYPES, templateMeta, weekTypeTone } from '../../domain/prepas';
import { GROUP_TINT } from '../../domain/group-colors';
import { SPORT_CLASS, SPORT_FILTERS, PREPA_COLORS, prepaColorClass, type SportKey } from '../../domain/sports';
import { mapTemplateRow } from '../../domain/templates';
import { IconComponent } from '../../ui/icon.component';
import { TemplateCardComponent } from '../../ui/template-card.component';
import { StateViewComponent } from '../../ui/state-view.component';

/** Une semaine en cours d'édition : son type et une séance au plus par jour. */
type Week = { type: ApiWeekType | null; days: (ApiPrepaTemplate | null)[] };

/** Ce qui est en train d'être glissé : une séance de la bibliothèque, ou une case de la grille. */
type Drag = { from: 'library'; template: ApiPrepaTemplate } | { from: 'cell'; week: number; day: number };

const emptyWeek = (): Week => ({ type: null, days: Array.from({ length: 7 }, () => null) });

/**
 * Pose `template` au jour `day`. La séance qui s'y trouvait se décale au jour
 * suivant, et ainsi de suite jusqu'au premier jour libre. Renvoie `null` s'il
 * n'y a plus de jour libre avant la fin de la semaine.
 */
function insertAt(days: (ApiPrepaTemplate | null)[], day: number, template: ApiPrepaTemplate): (ApiPrepaTemplate | null)[] | null {
  const free = days.findIndex((slot, index) => index >= day && !slot);
  if (free === -1) return null;
  const next = [...days];
  for (let index = free; index > day; index--) next[index] = next[index - 1];
  next[day] = template;
  return next;
}

/**
 * Éditeur de prépa : une grille semaines × jours. Les séances se glissent depuis
 * la bibliothèque ou d'un jour à l'autre ; le « + » et la croix font la même
 * chose au clic, pour qui ne glisse pas.
 */
@Component({
  selector: 'tw-coach-prepa-editor',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent, NgTemplateOutlet, StateViewComponent, TemplateCardComponent],
  template: `
    <main class="page" data-hide-tabbar>
      <header class="head">
        <div class="stack grow">
          <button type="button" class="back caption" (click)="cancel()">← Prépas</button>
          <label class="sr" for="prepa-name">Nom de la prépa</label>
          <input id="prepa-name" class="name" placeholder="Nom de la prépa" maxlength="80" [value]="name()" (input)="name.set(value($event))" />
          <label class="sr" for="prepa-description">Description</label>
          <input
            id="prepa-description"
            class="description"
            placeholder="Objectif, public, particularités (facultatif)"
            maxlength="500"
            [value]="description()"
            (input)="description.set(value($event))"
          />
          <div class="colors" role="radiogroup" aria-label="Couleur dans le planning de l'athlète">
            <span class="caption muted">Couleur dans le planning de l'athlète</span>
            @for (option of colors; track option.value) {
              <button
                type="button"
                class="swatch"
                role="radio"
                [class.on]="color() === option.value"
                [style.background]="swatchTint(option.value).soft"
                [style.border-color]="swatchTint(option.value).ink"
                [style.color]="swatchTint(option.value).ink"
                [attr.aria-checked]="color() === option.value"
                [attr.aria-label]="option.label"
                [title]="option.label"
                (click)="color.set(option.value)"
              >
                @if (color() === option.value) {
                  <tw-icon name="check" [size]="15" [strokeWidth]="2.5" />
                }
              </button>
            }
          </div>
        </div>
        <div class="actions">
          <span class="chip">{{ weeks().length }} semaine{{ weeks().length > 1 ? 's' : '' }} · {{ total() }} séance{{ total() > 1 ? 's' : '' }}</span>
          <button class="btn btn-ghost" type="button" (click)="cancel()">Annuler</button>
          <button class="btn btn-space" type="button" [disabled]="saving() || !name().trim()" (click)="save()">
            {{ saving() ? 'Enregistrement…' : 'Enregistrer la prépa' }}
          </button>
        </div>
      </header>

      @if (loading()) {
        <tw-state kind="loading" />
      } @else if (loadError()) {
        <tw-state kind="error" [message]="loadError()" />
      } @else {
        <div class="cols">
          <section class="card grid-card">
            <div class="wr head overline muted-3">
              <span>Semaine</span>
              @for (day of dayLabels; track day) {
                <span>{{ day }}</span>
              }
            </div>

            @for (week of weeks(); track $index; let w = $index) {
              <div class="wr">
                <div class="week-head">
                  <span class="h3">Semaine {{ w + 1 }}</span>
                  <label class="sr" [for]="'week-type-' + w">Type de la semaine {{ w + 1 }}</label>
                  <span class="wt type" [class]="'wt type wt-' + tone(week.type)">
                    <select [id]="'week-type-' + w" [value]="week.type ?? ''" (change)="setType(w, value($event))">
                      <option value="">Sans type</option>
                      @for (type of weekTypes; track type.value) {
                        <option [value]="type.value" [selected]="type.value === week.type">{{ type.label }}</option>
                      }
                    </select>
                  </span>
                  <span class="week-tools">
                    <button type="button" class="tool" (click)="duplicateWeek(w)" [attr.aria-label]="'Dupliquer la semaine ' + (w + 1)" title="Dupliquer la semaine">
                      <tw-icon name="copy" [size]="15" [strokeWidth]="2" />
                    </button>
                    <button type="button" class="tool" (click)="removeWeek(w)" [attr.aria-label]="'Supprimer la semaine ' + (w + 1)" title="Supprimer la semaine">
                      <tw-icon name="trash" [size]="15" [strokeWidth]="2" />
                    </button>
                  </span>
                </div>

                @for (slot of week.days; track $index; let d = $index) {
                  <div
                    class="cell"
                    [class.filled]="slot"
                    [class.over]="over() === w * 7 + d"
                    [attr.data-day]="dayLabels[d]"
                    (dragover)="allowDrop($event, w, d)"
                    (dragleave)="leave(w, d)"
                    (drop)="drop($event, w, d)"
                  >
                    @if (slot) {
                      <div class="session" draggable="true" (dragstart)="dragCell($event, w, d)" (dragend)="endDrag()" [title]="slot.name + (meta(slot) ? ' · ' + meta(slot) : '')">
                        <tw-template-card [compact]="true" [name]="slot.name" [sport]="slot.sport" [sessionType]="slot.sessionType" [segments]="segmentsOf(slot._id)" />
                        <button type="button" class="remove" (click)="clear(w, d)" [attr.aria-label]="'Retirer ' + slot.name + ' du ' + dayNames[d]">
                          <tw-icon name="close" [size]="13" [strokeWidth]="2.5" />
                        </button>
                      </div>
                    } @else {
                      <button type="button" class="add" (click)="openPicker(w, d)" [attr.aria-label]="'Ajouter une séance le ' + dayNames[d] + ' de la semaine ' + (w + 1)">
                        <tw-icon name="plus" [size]="16" [strokeWidth]="2" />
                      </button>
                    }
                  </div>
                }
              </div>
            } @empty {
              <p class="small muted empty">Aucune semaine. Ajoutez la première pour commencer.</p>
            }

            <div class="foot">
              <button class="btn btn-ghost btn-sm" type="button" (click)="addWeek()">
                <tw-icon name="plus" [size]="16" [strokeWidth]="2" />
                Ajouter une semaine
              </button>
            </div>
          </section>

          <aside class="card lib">
            <span class="h2">Vos séances</span>
            <span class="caption muted">Glissez une séance sur un jour, ou cliquez sur « + » dans la grille.</span>
            <ng-container [ngTemplateOutlet]="filters" />
            <div class="lib-list scroll-y">
              @for (template of filtered(); track template._id) {
                <div class="lib-item" draggable="true" (dragstart)="dragLibrary($event, template)" (dragend)="endDrag()">
                  <tw-template-card [name]="template.name" [sport]="template.sport" [sessionType]="template.sessionType" [meta]="meta(template)" [segments]="segmentsOf(template._id)" />
                </div>
              } @empty {
                <p class="small muted">{{ templates.loading() ? 'Chargement…' : 'Aucune séance type. Créez-en dans l’onglet Séances.' }}</p>
              }
            </div>
          </aside>
        </div>
      }

      @if (picker(); as target) {
        <div class="scrim" (click)="picker.set(null)">
          <div class="modal card" (click)="$event.stopPropagation()">
            <div class="spread">
              <span class="h2">Séance du {{ dayNames[target.day] }}, semaine {{ target.week + 1 }}</span>
              <button class="icon-btn" type="button" (click)="picker.set(null)" aria-label="Fermer">
                <tw-icon name="close" [size]="18" />
              </button>
            </div>
            <div class="mt stack-gap">
              <ng-container [ngTemplateOutlet]="filters" />
            </div>
            <div class="pick-list scroll-y">
              @for (template of filtered(); track template._id) {
                <button type="button" class="pick" (click)="place(target.week, target.day, template)">
                  <tw-template-card [name]="template.name" [sport]="template.sport" [sessionType]="template.sessionType" [meta]="meta(template)" [segments]="segmentsOf(template._id)" />
                </button>
              } @empty {
                <p class="small muted">Aucune séance type ne correspond.</p>
              }
            </div>
          </div>
        </div>
      }
    </main>

    <ng-template #filters>
      <div class="sports" role="radiogroup" aria-label="Filtrer par sport">
        @for (option of sportFilters; track option.value) {
          <button
            type="button"
            role="radio"
            [class]="'sport-pill ' + sportClass(option.value)"
            [class.on]="sport() === option.value"
            [attr.aria-checked]="sport() === option.value"
            (click)="sport.set(option.value)"
          >
            {{ option.label }}
          </button>
        }
      </div>
      <div class="search">
        <tw-icon name="search" [size]="16" />
        <input placeholder="Rechercher…" aria-label="Rechercher une séance" [value]="search()" (input)="search.set(value($event))" />
      </div>
    </ng-template>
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

      .head {
        display: flex;
        align-items: flex-end;
        justify-content: space-between;
        gap: 24px;
      }

      .back {
        align-self: flex-start;
        color: var(--text2);
        padding: 4px 0;
      }

      .name,
      .description {
        border: 0;
        outline: none;
        background: none;
        color: var(--ink);
        width: 100%;
        padding: 2px 0;
        border-bottom: 1px solid transparent;
      }

      .name {
        font-size: 26px;
        line-height: 34px;
        font-weight: 600;
        letter-spacing: -0.01em;
      }

      .description {
        font-size: 14px;
        line-height: 21px;
        color: var(--text2);
      }

      .name:focus,
      .description:focus {
        border-bottom-color: var(--border-strong);
      }

      .actions {
        display: flex;
        align-items: center;
        gap: 10px;
        flex-shrink: 0;
      }

      .sr {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip: rect(0 0 0 0);
        white-space: nowrap;
      }

      .cols {
        display: grid;
        grid-template-columns: minmax(0, 1fr) 264px;
        gap: 20px;
        align-items: start;
      }

      .grid-card {
        padding: 16px;
        overflow-x: auto;
      }

      .wr {
        display: grid;
        grid-template-columns: 168px repeat(7, minmax(84px, 1fr));
        gap: 8px;
        padding: 10px 0;
        border-top: 1px solid var(--border);
        min-width: 800px;
      }

      .wr.head {
        border-top: 0;
        padding: 0 0 8px;
      }

      .week-head {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: 6px;
      }

      .type {
        position: relative;
        height: 28px;
        padding-right: 4px;
      }

      .type select {
        appearance: none;
        border: 0;
        background: none;
        font: inherit;
        color: inherit;
        padding: 0 16px 0 0;
        cursor: pointer;
        max-width: 136px;
        background-image: linear-gradient(45deg, transparent 50%, currentColor 50%), linear-gradient(135deg, currentColor 50%, transparent 50%);
        background-position:
          calc(100% - 7px) 12px,
          calc(100% - 3px) 12px;
        background-size:
          4px 4px,
          4px 4px;
        background-repeat: no-repeat;
      }

      .week-tools {
        display: flex;
        gap: 2px;
      }

      .tool {
        width: 28px;
        height: 28px;
        border-radius: 8px;
        display: flex;
        align-items: center;
        justify-content: center;
        color: var(--text3);
      }

      .tool:hover {
        background: var(--subtle);
        color: var(--ink);
      }

      .cell {
        min-height: 72px;
        border-radius: 10px;
        border: 1px dashed var(--border-strong);
        display: flex;
      }

      .cell.filled {
        border-style: solid;
        border-color: transparent;
      }

      .cell.over {
        outline: 2px solid var(--space);
        outline-offset: 2px;
      }

      .add {
        flex: 1;
        display: flex;
        align-items: center;
        justify-content: center;
        color: var(--text3);
        border-radius: 10px;
      }

      .add:hover {
        background: var(--bg);
        color: var(--ink);
      }

      .session {
        position: relative;
        flex: 1;
        min-width: 0;
        display: flex;
        cursor: grab;
      }

      .session tw-template-card {
        flex: 1;
      }

      .colors {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
        padding-top: 6px;
      }

      /* Mêmes pastilles que pour un groupe : fond pastel, coche à l'encre, anneau sur la couleur choisie. */
      .swatch {
        width: 34px;
        height: 34px;
        border-radius: var(--r-pill);
        border: 1.5px solid transparent;
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        transition:
          transform 0.12s ease,
          box-shadow 0.12s ease;
      }

      .swatch:hover {
        transform: scale(1.06);
      }

      .swatch.on {
        box-shadow:
          0 0 0 2px var(--surface),
          0 0 0 3px currentColor;
      }

      .sports {
        display: flex;
        gap: 6px;
        flex-wrap: wrap;
      }

      .stack-gap {
        display: flex;
        flex-direction: column;
        gap: 10px;
      }




      .remove {
        position: absolute;
        top: 2px;
        right: 2px;
        width: 24px;
        height: 24px;
        border-radius: 8px;
        display: flex;
        align-items: center;
        justify-content: center;
        color: var(--text2);
        background: var(--surface);
        opacity: 0;
      }

      /* La croix n'apparaît qu'au survol ou au clavier : elle ne mange pas la place du nom. */
      .session:hover .remove,
      .remove:focus-visible {
        opacity: 1;
      }

      .remove:hover {
        background: var(--surface);
        color: var(--danger);
      }

      .empty {
        padding: 20px 0;
      }

      .foot {
        padding-top: 12px;
        border-top: 1px solid var(--border);
      }

      .lib {
        padding: 16px;
        display: flex;
        flex-direction: column;
        gap: 10px;
        position: sticky;
        top: 20px;
      }

      .search {
        display: flex;
        align-items: center;
        gap: 8px;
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

      .lib-list {
        display: flex;
        flex-direction: column;
        gap: 8px;
        max-height: calc(100vh - 300px);
      }

      .lib-item {
        cursor: grab;
      }



      .mt {
        margin-top: 14px;
      }

      .icon-btn {
        width: 36px;
        height: 36px;
        border-radius: var(--r-sm);
        display: flex;
        align-items: center;
        justify-content: center;
        color: var(--text2);
        flex-shrink: 0;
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
        width: 600px;
        max-width: calc(100vw - 48px);
        padding: 24px;
      }


      .pick-list {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 8px;
        margin-top: 12px;
        max-height: 420px;
      }

      .pick {
        text-align: left;
        border-radius: var(--r-md);
      }

      .pick tw-template-card {
        height: 100%;
      }

      .pick:hover tw-template-card {
        border-color: var(--border-strong);
      }

      /* Téléphone : les semaines empilées, les sept jours en liste. Une séance se pose
         avec « + » (feuille de choix) ; l'enregistrement flotte au-dessus de la barre d'onglets. */
      @media (max-width: 900px) {
        .page {
          gap: 16px;
          padding-bottom: 136px;
        }

        .head {
          flex-direction: column;
          align-items: stretch;
          gap: 12px;
        }

        .back {
          min-height: 44px;
        }

        .name {
          font-size: 22px;
          line-height: 29px;
        }

        .description {
          font-size: 16px;
        }

        .colors {
          gap: 10px;
        }

        .colors .caption {
          flex-basis: 100%;
        }

        .swatch {
          width: 40px;
          height: 40px;
        }

        .actions {
          position: fixed;
          left: 16px;
          right: 16px;
          bottom: var(--float-bottom);
          z-index: 30;
          flex-wrap: wrap;
          gap: 8px;
          padding: 8px;
          border-radius: var(--r-lg);
          border: 1px solid var(--border);
          background: color-mix(in srgb, var(--surface) 82%, transparent);
          -webkit-backdrop-filter: blur(18px);
          backdrop-filter: blur(18px);
        }

        .actions .chip {
          flex-basis: 100%;
          justify-content: center;
          height: 18px;
          background: none;
          color: var(--text2);
        }

        .actions .btn {
          flex: 1;
          min-width: 0;
          padding: 0 12px;
        }

        .cols {
          grid-template-columns: minmax(0, 1fr);
          gap: 16px;
        }

        .grid-card {
          padding: 2px 14px 14px;
          overflow-x: visible;
        }

        .wr.head {
          display: none;
        }

        .wr {
          display: flex;
          flex-direction: column;
          gap: 6px;
          min-width: 0;
          padding: 12px 0;
        }

        .wr:first-of-type,
        .wr.head + .wr {
          border-top: 0;
        }

        .week-head {
          flex-direction: row;
          align-items: center;
          flex-wrap: wrap;
          gap: 8px;
        }

        .type {
          height: 36px;
        }

        .type select {
          height: 34px;
          background-position:
            calc(100% - 7px) 15px,
            calc(100% - 3px) 15px;
        }

        .week-tools {
          margin-left: auto;
        }

        .tool {
          width: 44px;
          height: 44px;
        }

        /* Un jour = son libellé à gauche, la séance ou le « + » à droite. */
        .cell,
        .cell.filled {
          min-height: 48px;
          border: 0;
          align-items: stretch;
          gap: 8px;
        }

        .cell::before {
          content: attr(data-day);
          width: 30px;
          flex-shrink: 0;
          align-self: center;
          font-size: 11px;
          line-height: 14px;
          font-weight: 700;
          letter-spacing: 0.06em;
          text-transform: uppercase;
          color: var(--text3);
        }

        .add {
          min-height: 48px;
          border: 1px dashed var(--border-strong);
        }

        .session {
          gap: 2px;
        }

        /* Pas de survol au doigt : la croix reste visible, à côté de la séance. */
        .remove {
          position: static;
          opacity: 1;
          width: 44px;
          height: auto;
          min-height: 44px;
          flex-shrink: 0;
          background: none;
        }

        .foot .btn {
          width: 100%;
          height: 44px;
        }

        .lib {
          position: static;
        }

        .lib-list {
          max-height: 50vh;
        }

        .sports .sport-pill {
          height: 40px;
          padding: 0 14px;
        }

        .search {
          height: 44px;
        }

        .search input {
          font-size: 16px;
        }

        .icon-btn {
          width: 44px;
          height: 44px;
          margin: -8px -8px -8px 0;
        }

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

        .pick-list {
          grid-template-columns: minmax(0, 1fr);
          max-height: 50vh;
        }
      }

      /* Au doigt, on ne glisse pas depuis la liste : elle ferait doublon avec la feuille du « + ». */
      @media (max-width: 900px) and (pointer: coarse) {
        .lib {
          display: none;
        }
      }
    `,
  ],
})
export class CoachPrepaEditorPage {
  private readonly coach = inject(CoachService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);

  /** Identifiant de la prépa à modifier ; absent pour une création. */
  readonly id = input<string>();

  readonly dayLabels = DAY_LABELS;
  readonly dayNames = DAY_NAMES;
  readonly weekTypes = WEEK_TYPES;

  readonly templates = load(() => this.coach.templates$());

  readonly name = signal('');
  readonly description = signal('');
  readonly color = signal<string>('bleu');
  readonly sport = signal<SportKey | 'all'>('all');
  readonly colors = PREPA_COLORS;
  readonly sportFilters = SPORT_FILTERS;
  readonly colorClass = prepaColorClass;

  /** Les ronds du choix de couleur sont ceux d'un groupe : mêmes teintes, dans les deux thèmes. */
  swatchTint(color: string) {
    return GROUP_TINT[color as keyof typeof GROUP_TINT] ?? GROUP_TINT.bleu;
  }
  readonly weeks = signal<Week[]>([emptyWeek(), emptyWeek(), emptyWeek(), emptyWeek()]);
  readonly loading = signal(false);
  readonly loadError = signal('');
  readonly saving = signal(false);

  readonly search = signal('');
  readonly picker = signal<{ week: number; day: number } | null>(null);
  /** Case survolée pendant un glisser (semaine × 7 + jour), pour la mettre en évidence. */
  readonly over = signal(-1);
  private drag: Drag | null = null;
  private loadedId: string | null = null;

  readonly total = computed(() => this.weeks().reduce((sum, week) => sum + week.days.filter(Boolean).length, 0));

  readonly filtered = computed(() => {
    const query = this.search().trim().toLowerCase();
    const sport = this.sport();
    return (this.templates.data() ?? []).filter((template) => (sport === 'all' || template.sport === sport) && (!query || template.name.toLowerCase().includes(query)));
  });

  /** Profil de chaque séance type, par identifiant : les cases de la grille n'en connaissent que le nom. */
  private readonly profiles = computed(() => new Map((this.templates.data() ?? []).map((template) => [template._id, mapTemplateRow(template).segments])));

  constructor() {
    effect(() => {
      const id = this.id();
      if (!id || id === this.loadedId) return;
      this.loadedId = id;
      this.loading.set(true);
      this.coach.prepa$(id).subscribe({
        next: (prepa) => {
          this.name.set(prepa.name);
          this.description.set(prepa.description ?? '');
          this.color.set(prepa.color ?? 'bleu');
          this.weeks.set(
            prepa.weeks.map((week) => {
              const draft = { ...emptyWeek(), type: week.type };
              for (const session of week.sessions) if (session.template && !draft.days[session.day]) draft.days[session.day] = session.template;
              return draft;
            }),
          );
          this.loading.set(false);
        },
        error: (err: unknown) => {
          this.loading.set(false);
          this.loadError.set(err instanceof ApiError ? err.message : 'Chargement impossible.');
        },
      });
    });
  }

  tone = weekTypeTone;
  meta = templateMeta;

  segmentsOf(id: string) {
    return this.profiles().get(id) ?? [];
  }

  sportClass(sport: SportKey | 'all') {
    return sport === 'all' ? '' : SPORT_CLASS[sport];
  }



  // ---------- Semaines ----------

  addWeek() {
    this.weeks.update((weeks) => [...weeks, emptyWeek()]);
  }

  duplicateWeek(index: number) {
    if (this.weeks().length >= 52) return this.toast.error('Une prépa ne dépasse pas 52 semaines.');
    this.weeks.update((weeks) => {
      const copy = { type: weeks[index].type, days: [...weeks[index].days] };
      return [...weeks.slice(0, index + 1), copy, ...weeks.slice(index + 1)];
    });
  }

  removeWeek(index: number) {
    this.weeks.update((weeks) => weeks.filter((_, position) => position !== index));
  }

  setType(index: number, value: string) {
    const type = (WEEK_TYPES.find((option) => option.value === value)?.value ?? null) as ApiWeekType | null;
    this.weeks.update((weeks) => weeks.map((week, position) => (position === index ? { ...week, type } : week)));
  }

  // ---------- Séances ----------

  openPicker(week: number, day: number) {
    this.search.set('');
    this.picker.set({ week, day });
  }

  /** Pose une séance : celle qui occupait le jour se décale au suivant. */
  place(week: number, day: number, template: ApiPrepaTemplate) {
    this.picker.set(null);
    const days = insertAt(this.weeks()[week].days, day, template);
    if (!days) return this.toast.error('Plus de jour libre dans cette semaine à partir de ce jour.');
    this.setDays(week, days);
  }

  clear(week: number, day: number) {
    this.setDays(week, this.weeks()[week].days.map((slot, index) => (index === day ? null : slot)));
  }

  // ---------- Glisser-déposer ----------

  dragLibrary(event: DragEvent, template: ApiPrepaTemplate) {
    this.drag = { from: 'library', template };
    this.startDrag(event, 'copy');
  }

  dragCell(event: DragEvent, week: number, day: number) {
    this.drag = { from: 'cell', week, day };
    this.startDrag(event, 'move');
  }

  endDrag() {
    this.drag = null;
    this.over.set(-1);
  }

  allowDrop(event: DragEvent, week: number, day: number) {
    if (!this.drag) return;
    event.preventDefault();
    this.over.set(week * 7 + day);
  }

  leave(week: number, day: number) {
    if (this.over() === week * 7 + day) this.over.set(-1);
  }

  drop(event: DragEvent, week: number, day: number) {
    event.preventDefault();
    const drag = this.drag;
    this.endDrag();
    if (!drag) return;

    if (drag.from === 'library') return this.place(week, day, drag.template);
    if (drag.week === week && drag.day === day) return;

    const weeks = this.weeks().map((item) => ({ ...item, days: [...item.days] }));
    const moved = weeks[drag.week].days[drag.day];
    if (!moved) return;
    const displaced = weeks[week].days[day];

    // La case de départ se libère, puis la séance s'insère : celle en place se décale à droite.
    weeks[drag.week].days[drag.day] = null;
    const inserted = insertAt(weeks[week].days, day, moved);
    if (inserted) {
      weeks[week].days = inserted;
    } else {
      // Plus de place à droite : les deux séances échangent leur jour.
      weeks[week].days[day] = moved;
      weeks[drag.week].days[drag.day] = displaced;
    }
    this.weeks.set(weeks);
  }

  // ---------- Enregistrement ----------

  save() {
    const name = this.name().trim();
    if (!name) return;
    this.saving.set(true);
    const body = {
      name,
      description: this.description().trim(),
      color: this.color(),
      weeks: this.weeks().map((week) => ({
        type: week.type,
        sessions: week.days.flatMap((template, day) => (template ? [{ day, template: template._id }] : [])),
      })),
    };
    this.coach.savePrepa(this.id() ?? null, body).subscribe({
      next: () => {
        this.saving.set(false);
        this.toast.success(`« ${name} » enregistrée.`);
        void this.router.navigate(['/coach/prepas']);
      },
      error: (err: unknown) => {
        this.saving.set(false);
        this.toast.error(err instanceof ApiError ? err.message : 'Enregistrement impossible.');
      },
    });
  }

  cancel() {
    void this.router.navigate(['/coach/prepas']);
  }

  value(event: Event) {
    return (event.target as HTMLInputElement).value;
  }

  private setDays(week: number, days: (ApiPrepaTemplate | null)[]) {
    this.weeks.update((weeks) => weeks.map((item, index) => (index === week ? { ...item, days } : item)));
  }

  private startDrag(event: DragEvent, effect: 'copy' | 'move') {
    // Firefox n'amorce un glisser que si des données sont posées.
    event.dataTransfer?.setData('text/plain', 'prepa');
    if (event.dataTransfer) event.dataTransfer.effectAllowed = effect;
  }
}

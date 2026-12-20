import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import { Router } from '@angular/router';

import { ApiError } from '../../core/api.service';
import type { ApiPrepa, ApiPrepaPreview, ApiWeekType, GroupColor } from '../../core/api-types';
import { formatDayLong, toIsoDay } from '../../core/format';
import { load } from '../../core/load';
import { ToastService } from '../../core/toast.service';
import { CoachService } from '../../data/coach.service';
import { GROUP_TINT } from '../../domain/group-colors';
import { DAY_LABELS, WEEK_TYPES, mondayOf, prepaSummary, sessionCount, templateMeta, weekTypeLabel, weekTypeTone } from '../../domain/prepas';
import { PREPA_COLORS, SPORT_CLASS, isQuality, prepaColorClass } from '../../domain/sports';
import { AvatarComponent } from '../../ui/avatar.component';
import { IconComponent } from '../../ui/icon.component';
import { PageHeaderComponent } from '../../ui/page-header.component';
import { StateViewComponent } from '../../ui/state-view.component';

/**
 * Bibliothèque de prépas : la liste à gauche, la prépa semaine par semaine à
 * droite, et la fenêtre « Programmer » qui la pose dans le planning d'athlètes.
 */
@Component({
  selector: 'tw-coach-prepas',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AvatarComponent, IconComponent, PageHeaderComponent, StateViewComponent],
  template: `
    <main class="page">
      <tw-page-header title="Bibliothèque" subtitle="Exercices, séances et prépas disponibles pour vos athlètes.">
        <button class="btn btn-space" type="button" (click)="create()">
          <tw-icon name="plus" [size]="18" [strokeWidth]="2" />
          Nouvelle prépa
        </button>
      </tw-page-header>

      <div class="tabs">
        <button type="button" class="tab" (click)="go('/coach/bibliotheque')">Séances</button>
        <button type="button" class="tab" (click)="go('/coach/exercices')">Exercices</button>
        <button type="button" class="tab on">Prépas<span class="count">{{ prepas.data()?.length ?? 0 }}</span></button>
      </div>

      @if (prepas.loading()) {
        <tw-state kind="loading" />
      } @else if (prepas.error()) {
        <tw-state kind="error" [message]="prepas.error()">
          <button class="btn btn-ghost btn-sm" (click)="prepas.reload()">Réessayer</button>
        </tw-state>
      } @else if (!(prepas.data() ?? []).length) {
        <div class="card card-pad">
          <tw-state kind="empty" icon="folder" message="Aucune prépa pour le moment. Une prépa est un plan sur plusieurs semaines, à programmer d'un coup.">
            <button class="btn btn-space btn-sm" type="button" (click)="create()">Créer ma première prépa</button>
          </tw-state>
        </div>
      } @else {
        <div class="cols">
          <section class="card list scroll-y">
            @for (prepa of prepas.data() ?? []; track prepa._id) {
              <button type="button" class="item" [class.on]="prepa._id === selectedId()" (click)="selectedId.set(prepa._id)">
                <span class="tile" [class]="'tile ' + colorClass(prepa.color)" aria-hidden="true">
                  <tw-icon name="calendar" [size]="18" />
                </span>
                <span class="item-body">
                  <span class="h3 truncate">{{ prepa.name }}</span>
                  <span class="caption muted">{{ summary(prepa) }}</span>
                  @if (prepa.weeks.length) {
                    <span class="strip" aria-hidden="true">
                      @for (week of prepa.weeks; track $index) {
                        <span class="seg" [class]="'seg tone-' + tone(week.type)"></span>
                      }
                    </span>
                  }
                </span>
              </button>
            }
          </section>

          <section class="detail">
            @if (selected(); as prepa) {
              <div class="card card-pad">
                <div class="detail-head">
                  <div class="stack min">
                    <div class="tags">
                      <span class="chip">{{ prepa.weeks.length }} semaine{{ prepa.weeks.length > 1 ? 's' : '' }}</span>
                      <span class="caption muted">{{ usage(prepa) }}</span>
                    </div>
                    <h2 class="h1">{{ prepa.name }}</h2>
                    @if (prepa.description) {
                      <p class="body muted">{{ prepa.description }}</p>
                    }
                  </div>
                  <div class="detail-actions">
                    <button class="btn btn-ghost btn-sm" type="button" (click)="duplicate(prepa)">
                      <tw-icon name="copy" [size]="16" [strokeWidth]="2" />
                      Dupliquer
                    </button>
                    <button class="btn btn-ghost btn-sm" type="button" (click)="edit(prepa._id)">
                      <tw-icon name="edit" [size]="16" [strokeWidth]="2" />
                      Modifier
                    </button>
                    <button class="btn btn-ghost btn-sm danger-text" type="button" (click)="deleting.set(true)">
                      <tw-icon name="trash" [size]="16" [strokeWidth]="2" />
                      Supprimer
                    </button>
                    <button class="btn btn-space btn-sm" type="button" [disabled]="!count(prepa)" (click)="openSchedule()">
                      <tw-icon name="calendar" [size]="16" [strokeWidth]="2" />
                      Programmer
                    </button>
                  </div>
                </div>

                <div class="summary">
                  <div class="stat"><span class="caption muted">Durée</span><span class="value num">{{ prepa.weeks.length }} sem.</span></div>
                  <div class="stat"><span class="caption muted">Séances</span><span class="value num">{{ count(prepa) }}</span></div>
                  <div class="stat"><span class="caption muted">Programmée</span><span class="value num">{{ prepa.usageCount }} fois</span></div>
                  <div class="stat">
                    <span class="caption muted">Couleur chez l'athlète</span>
                    <span class="value"><span class="color-dot" role="img" [style.background]="dotTint(prepa.color).soft" [style.border-color]="dotTint(prepa.color).ink" [attr.aria-label]="colorLabel(prepa.color)" [title]="colorLabel(prepa.color)"></span></span>
                  </div>
                </div>

                <div class="weeks-head">
                  <span class="h2">Semaines</span>
                  <div class="filter">
                    <button type="button" class="wt-btn" [class.on]="typeFilter() === 'all'" (click)="typeFilter.set('all')">Toutes</button>
                    @for (type of usedTypes(); track type.value) {
                      <button type="button" class="wt wt-btn" [class]="'wt wt-btn wt-' + type.tone" [class.on]="typeFilter() === type.value" (click)="typeFilter.set(type.value)">
                        {{ type.label }}
                      </button>
                    }
                  </div>
                </div>

                <div class="grid-wrap">
                  <div class="wk head overline muted-3">
                    <span></span>
                    <span>Type</span>
                    @for (day of days; track day) {
                      <span>{{ day }}</span>
                    }
                  </div>
                  @for (row of visibleWeeks(); track row.index) {
                    <div class="wk">
                      <span class="h3">S{{ row.index + 1 }}</span>
                      <span><span class="wt" [class]="'wt wt-' + tone(row.week.type)">{{ typeLabel(row.week.type) }}</span></span>
                      @for (cell of row.cells; track $index) {
                        @if (cell) {
                          <span class="s" [class]="'s ' + cell.sportClass" [class.q]="cell.quality" [title]="cell.title" [attr.data-day]="days[$index]">{{ cell.name }}</span>
                        } @else {
                          <span class="s r">Repos</span>
                        }
                      }
                    </div>
                  } @empty {
                    <p class="small muted pad">Aucune semaine de ce type.</p>
                  }
                </div>
              </div>
            }
          </section>
        </div>
      }

      @if (deleting() && selected(); as prepa) {
        <div class="scrim" (click)="deleting.set(false)">
          <div class="modal card" (click)="$event.stopPropagation()">
            <span class="h2">Supprimer « {{ prepa.name }} » ?</span>
            <p class="small muted mt-sm">
              La prépa disparaît de votre bibliothèque. Les séances déjà programmées chez vos athlètes restent dans leur planning.
            </p>
            <div class="modal-actions">
              <button class="btn btn-ghost grow" type="button" (click)="deleting.set(false)">Annuler</button>
              <button class="btn btn-danger grow" type="button" [disabled]="busy()" (click)="remove(prepa._id)">Supprimer</button>
            </div>
          </div>
        </div>
      }

      @if (scheduleOpen() && selected(); as prepa) {
        <div class="scrim" (click)="scheduleOpen.set(false)">
          <div class="modal wide card" (click)="$event.stopPropagation()">
            <div class="spread">
              <div class="stack">
                <span class="overline space-ink">Programmer une prépa</span>
                <span class="h1">{{ prepa.name }}</span>
                <span class="small muted">{{ summary(prepa) }}</span>
              </div>
              <button class="icon-btn" type="button" (click)="scheduleOpen.set(false)" aria-label="Fermer">
                <tw-icon name="close" [size]="18" />
              </button>
            </div>

            <div class="spread mt">
              <span class="h2">Pour qui</span>
              <span class="caption muted">{{ picked().length }} athlète{{ picked().length > 1 ? 's' : '' }} sélectionné{{ picked().length > 1 ? 's' : '' }}</span>
            </div>
            <div class="who-tabs" role="tablist">
              <button type="button" role="tab" class="who-tab" [class.on]="who() === 'athletes'" [attr.aria-selected]="who() === 'athletes'" (click)="who.set('athletes')">Athlètes</button>
              <button type="button" role="tab" class="who-tab" [class.on]="who() === 'groups'" [attr.aria-selected]="who() === 'groups'" (click)="who.set('groups')">Groupes</button>
            </div>
            @if (who() === 'groups') {
              <div class="athletes scroll-y">
                @for (group of groups.data() ?? []; track group.id) {
                  <button
                    type="button"
                    class="pick"
                    [style.background]="groupPicked(group.athletes) ? tint(group.color).soft : null"
                    [style.color]="groupPicked(group.athletes) ? tint(group.color).ink : null"
                    [disabled]="!group.athletes.length"
                    (click)="toggleGroup(group.athletes)"
                    [attr.aria-pressed]="groupPicked(group.athletes)"
                  >
                    <span class="group-tile" [style.background]="tint(group.color).soft" [style.color]="tint(group.color).ink">
                      <tw-icon name="friends" [size]="18" />
                    </span>
                    <span class="stack grow">
                      <span class="truncate">{{ group.name }}</span>
                      <span class="caption muted">{{ group.athletes.length }} athlète{{ group.athletes.length > 1 ? 's' : '' }}</span>
                    </span>
                    @if (groupPicked(group.athletes)) {
                      <tw-icon name="check" [size]="18" [strokeWidth]="2.5" />
                    }
                  </button>
                } @empty {
                  <p class="small muted">Aucun groupe pour l'instant. Créez-en depuis l'accueil.</p>
                }
              </div>
            } @else {
            <div class="athletes scroll-y">
              @for (athlete of athletes.data() ?? []; track athlete.id) {
                <button type="button" class="pick" [class.on]="picked().includes(athlete.id)" (click)="togglePick(athlete.id)" [attr.aria-pressed]="picked().includes(athlete.id)">
                  <tw-avatar [initials]="athlete.initials" tone="accent" [size]="32" />
                  <span class="grow truncate">{{ athlete.name }}</span>
                  @if (picked().includes(athlete.id)) {
                    <tw-icon name="check" [size]="18" [strokeWidth]="2.5" />
                  }
                </button>
              } @empty {
                <p class="small muted">Vous ne suivez encore aucun athlète.</p>
              }
            </div>
            }

            <div class="field mt">
              <label for="prepa-start">Début</label>
              <input id="prepa-start" type="date" class="input" [value]="startDate()" (change)="startDate.set(value($event))" />
              <span class="caption muted">{{ periodLabel() }}</span>
            </div>

            @if (conflicts().length) {
              <div class="warn">
                <tw-icon name="alert" [size]="18" />
                <div class="stack">
                  @for (conflict of conflicts(); track conflict.athleteId) {
                    @for (other of conflict.prepas; track other.label) {
                      <span class="small">
                        <strong>{{ conflict.firstName }} a déjà la prépa « {{ other.name }} » sur cette période.</strong>
                        {{ other.sharedDays }} jour{{ other.sharedDays > 1 ? 's portent' : ' porte' }} une séance des deux prépas.
                      </span>
                    }
                  }
                </div>
              </div>
              <div class="modes">
                <button type="button" class="mode" [class.on]="conflictMode() === 'choice'" (click)="conflictMode.set('choice')" [attr.aria-pressed]="conflictMode() === 'choice'">
                  <span class="h3">Laisser le choix à l'athlète</span>
                  <span class="caption muted">Les deux séances restent au planning, chacune avec la lettre de sa prépa.</span>
                </button>
                <button type="button" class="mode" [class.on]="conflictMode() === 'replace'" (click)="conflictMode.set('replace')" [attr.aria-pressed]="conflictMode() === 'replace'">
                  <span class="h3">Remplacer</span>
                  <span class="caption muted">Les séances de l'autre prépa, pas encore faites, sont retirées ces jours-là.</span>
                </button>
              </div>
            }

            <div class="modal-actions">
              <button class="btn btn-ghost grow" type="button" (click)="scheduleOpen.set(false)">Annuler</button>
              <button class="btn btn-space grow" type="button" [disabled]="!picked().length || !startDate() || busy()" (click)="schedule(prepa)">
                {{ busy() ? 'Programmation…' : scheduleLabel(prepa) }}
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
        border-bottom-color: var(--space);
      }

      .count {
        font-size: 12px;
        font-weight: 600;
        color: var(--text3);
      }

      .cols {
        display: grid;
        grid-template-columns: 300px minmax(0, 1fr);
        gap: 20px;
        align-items: start;
      }

      .list {
        padding: 12px;
        max-height: calc(100vh - 220px);
        display: flex;
        flex-direction: column;
        gap: 2px;
      }

      .item {
        display: flex;
        align-items: flex-start;
        gap: 12px;
        padding: 10px 8px;
        border-radius: var(--r-md);
        text-align: left;
        width: 100%;
      }

      .item-body {
        display: flex;
        flex-direction: column;
        gap: 4px;
        flex: 1;
        min-width: 0;
      }

      /* Même repère que la carte d'un groupe : tuile pastel, pictogramme à l'encre. */
      .tile {
        width: 36px;
        height: 36px;
        border-radius: var(--r-md);
        background: var(--p-soft);
        color: var(--p-ink);
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }

      .item:hover {
        background: var(--bg);
      }

      .item.on {
        background: var(--subtle);
      }

      .strip {
        display: flex;
        gap: 3px;
        margin-top: 4px;
      }

      .seg {
        height: 8px;
        flex: 1;
        border-radius: 3px;
        background: var(--subtle);
        box-shadow: inset 0 0 0 1px var(--border-strong);
      }

      .seg.tone-1 { background: var(--int-1); box-shadow: none; }
      .seg.tone-2 { background: var(--int-2); box-shadow: none; }
      .seg.tone-3 { background: var(--int-3); box-shadow: none; }
      .seg.tone-4 { background: var(--int-4); box-shadow: none; }
      .seg.tone-5 { background: var(--int-5); box-shadow: none; }

      .detail {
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
        flex-wrap: wrap;
        justify-content: flex-end;
      }

      .summary {
        display: flex;
        gap: 36px;
        margin-top: 20px;
        padding-top: 18px;
        border-top: 1px solid var(--border);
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

      .weeks-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        flex-wrap: wrap;
        margin: 22px 0 10px;
      }

      .filter {
        display: flex;
        gap: 6px;
        flex-wrap: wrap;
      }

      .wt-btn {
        height: 28px;
        padding: 0 12px;
        border-radius: var(--r-pill);
        border: 1px solid var(--border-strong);
        background: var(--surface);
        font-size: 12px;
        font-weight: 500;
      }

      .wt.wt-btn {
        padding-left: 8px;
      }

      .wt-btn.on {
        background: var(--primary);
        border-color: var(--primary);
        color: var(--on-primary);
      }

      .grid-wrap {
        overflow-x: auto;
      }

      .wk {
        display: grid;
        grid-template-columns: 30px 150px repeat(7, minmax(72px, 1fr));
        gap: 8px;
        align-items: center;
        min-height: 46px;
        padding: 4px 0;
        border-top: 1px solid var(--border);
        min-width: 820px;
      }

      .wk.head {
        border-top: 0;
        min-height: 26px;
      }

      .right {
        text-align: right;
      }

      /* Le nom tient sur deux lignes : « Endurance 45 min » ne doit pas finir en « Endura… ». */
      .s {
        border-radius: 8px;
        background: var(--s-soft, var(--subtle));
        padding: 4px 8px;
        font-size: 12px;
        font-weight: 500;
        line-height: 15px;
        overflow: hidden;
        display: -webkit-box;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
      }

      /* Séance de qualité : contour à la couleur du sport. */
      .s.q {
        box-shadow: inset 0 0 0 1.5px var(--s-ink, var(--accent-ink));
        font-weight: 600;
      }

      .color-dot {
        display: inline-block;
        width: 22px;
        height: 22px;
        border-radius: var(--r-pill);
        border: 1.5px solid transparent;
        vertical-align: -3px;
      }

      .s.r {
        background: transparent;
        color: var(--text3);
        padding-left: 8px;
      }

      .pad {
        padding: 12px 0;
      }

      .mt-sm {
        margin-top: 8px;
      }

      .mt {
        margin-top: 16px;
      }

      .space-ink {
        color: var(--space-ink);
      }

      .danger-text {
        color: var(--danger);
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
        width: 520px;
        max-width: calc(100vw - 48px);
        max-height: calc(100vh - 48px);
        overflow-y: auto;
        padding: 24px;
        display: flex;
        flex-direction: column;
      }

      .modal.wide {
        width: 640px;
      }

      .who-tabs {
        display: flex;
        gap: 2px;
        padding: 3px;
        margin-top: 10px;
        border-radius: var(--r-md);
        background: var(--subtle);
      }

      .who-tab {
        flex: 1;
        height: 36px;
        border-radius: 9px;
        font-size: 13px;
        font-weight: 500;
        color: var(--text2);
      }

      .who-tab.on {
        background: var(--surface);
        color: var(--ink);
        font-weight: 600;
      }

      .group-tile {
        width: 32px;
        height: 32px;
        border-radius: 10px;
        display: flex;
        align-items: center;
        justify-content: center;
        flex: none;
      }

      .pick[disabled] {
        opacity: 0.5;
      }

      .athletes {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 4px;
        margin-top: 10px;
        max-height: 216px;
      }

      .pick {
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 8px 10px;
        border-radius: var(--r-md);
        text-align: left;
        min-height: 48px;
      }

      .pick:hover {
        background: var(--bg);
      }

      .pick.on {
        background: var(--space-soft);
        color: var(--space-ink);
      }

      .warn {
        display: flex;
        gap: 10px;
        align-items: flex-start;
        margin-top: 16px;
        padding: 12px;
        border-radius: var(--r-md);
        background: var(--warn-soft);
        color: var(--warn-ink);
      }

      .modes {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 8px;
        margin-top: 10px;
      }

      .mode {
        display: flex;
        flex-direction: column;
        gap: 4px;
        padding: 12px;
        border-radius: var(--r-md);
        border: 1px solid var(--border);
        text-align: left;
      }

      .mode.on {
        border-color: var(--space);
        background: var(--space-soft);
      }

      .modal-actions {
        display: flex;
        gap: 10px;
        margin-top: 20px;
      }

      /* Téléphone : la liste puis la prépa ouverte ; chaque semaine devient un bloc
         « S1 + type » suivi de ses séances, jour par jour (les jours de repos sont omis). */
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

        .cols {
          grid-template-columns: minmax(0, 1fr);
          gap: 16px;
        }

        .list {
          max-height: 36vh;
          padding: 8px;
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
          flex-wrap: wrap;
          gap: 12px 24px;
        }

        .wt-btn {
          height: 40px;
          padding: 0 14px;
        }

        .grid-wrap {
          overflow-x: visible;
        }

        .wk.head {
          display: none;
        }

        .wk {
          grid-template-columns: auto minmax(0, 1fr);
          gap: 6px 10px;
          min-width: 0;
          min-height: 0;
          padding: 12px 0;
        }

        .s {
          grid-column: 1 / -1;
          display: flex;
          align-items: center;
          gap: 10px;
          min-height: 40px;
          padding: 8px 10px;
          font-size: 13px;
          line-height: 18px;
          -webkit-line-clamp: unset;
        }

        .s::before {
          content: attr(data-day);
          width: 30px;
          flex-shrink: 0;
          font-size: 11px;
          line-height: 14px;
          font-weight: 700;
          letter-spacing: 0.06em;
          text-transform: uppercase;
          color: var(--s-ink, var(--text2));
        }

        .s.r {
          display: none;
        }

        .icon-btn {
          width: 44px;
          height: 44px;
          margin: -6px -8px 0 0;
        }

        /* Fenêtres : une feuille posée en bas, au-dessus de la barre d'onglets. */
        .scrim {
          align-items: flex-end;
          z-index: 60;
        }

        .modal,
        .modal.wide {
          width: 100%;
          max-width: none;
          max-height: 88vh;
          padding: 20px 16px calc(20px + env(safe-area-inset-bottom));
          border-radius: var(--r-xl) var(--r-xl) 0 0;
          border-bottom: 0;
        }

        .modal .spread {
          align-items: flex-start;
        }

        .who-tab {
          height: 40px;
        }

        .athletes {
          grid-template-columns: minmax(0, 1fr);
          max-height: 32vh;
          flex-shrink: 0;
        }

        .modes {
          grid-template-columns: minmax(0, 1fr);
        }

        .modal-actions .btn {
          min-width: 0;
          padding: 0 12px;
          white-space: normal;
          line-height: 18px;
        }
      }
    `,
  ],
})
export class CoachPrepasPage {
  private readonly coach = inject(CoachService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);

  readonly days = DAY_LABELS;
  readonly prepas = load(() => this.coach.prepas$());
  readonly athletes = load(() => this.coach.athletes$());
  readonly groups = load(() => this.coach.groups$());

  readonly selectedId = signal('');
  readonly typeFilter = signal<ApiWeekType | 'all'>('all');
  readonly deleting = signal(false);
  readonly busy = signal(false);

  readonly scheduleOpen = signal(false);
  /** « Pour qui » : la liste des athlètes, ou celle des groupes (aux couleurs choisies par le coach). */
  readonly who = signal<'athletes' | 'groups'>('athletes');
  readonly picked = signal<string[]>([]);
  readonly startDate = signal(mondayOf(toIsoDay(new Date(Date.now() + 7 * 24 * 60 * 60 * 1000))));
  readonly conflictMode = signal<'choice' | 'replace'>('choice');
  readonly preview = signal<ApiPrepaPreview | null>(null);

  readonly selected = computed(() => (this.prepas.data() ?? []).find((prepa) => prepa._id === this.selectedId()) ?? null);

  /** Les types réellement présents dans la prépa ouverte : inutile de proposer un filtre vide. */
  readonly usedTypes = computed(() => {
    const used = new Set((this.selected()?.weeks ?? []).map((week) => week.type));
    return WEEK_TYPES.filter((type) => used.has(type.value));
  });

  readonly visibleWeeks = computed(() => {
    const prepa = this.selected();
    if (!prepa) return [];
    const filter = this.typeFilter();
    return prepa.weeks
      .map((week, index) => ({
        index,
        week,
        cells: this.days.map((_, day) => {
          const template = week.sessions.find((session) => session.day === day)?.template;
          if (!template) return null;
          const meta = templateMeta(template);
          return {
            name: template.name,
            title: meta ? `${template.name} · ${meta}` : template.name,
            quality: isQuality(template.sessionType),
            sportClass: SPORT_CLASS[template.sport],
          };
        }),
      }))
      .filter((row) => filter === 'all' || row.week.type === filter);
  });

  readonly conflicts = computed(() => this.preview()?.conflicts ?? []);

  readonly periodLabel = computed(() => {
    const day = this.startDate();
    if (!day) return 'Choisissez la date de la première semaine.';
    const monday = mondayOf(day);
    const preview = this.preview();
    const start = `Démarre le ${formatDayLong(monday).toLowerCase()}`;
    const snapped = monday !== day ? ' (le lundi de la semaine choisie)' : '';
    return preview ? `${start}${snapped}, se termine le ${formatDayLong(preview.end).toLowerCase()}. Les allures sont calculées sur la VMA de chacun.` : `${start}${snapped}.`;
  });

  constructor() {
    // Une prépa est ouverte d'office : le panneau de droite ne reste pas vide.
    effect(() => {
      const rows = this.prepas.data() ?? [];
      if (rows.length && !rows.some((prepa) => prepa._id === this.selectedId())) this.selectedId.set(rows[0]._id);
    });

    // Le filtre n'a de sens que pour la prépa affichée.
    effect(() => {
      this.selectedId();
      this.typeFilter.set('all');
    });

    // Dates réelles et prépas déjà en cours, dès que la cible ou la date change.
    effect((onCleanup) => {
      const id = this.selectedId();
      const athleteIds = this.picked();
      const startDate = this.startDate();
      if (!this.scheduleOpen() || !id || !startDate) {
        this.preview.set(null);
        return;
      }
      const subscription = this.coach.previewPrepa(id, { athleteIds, startDate }).subscribe({
        next: (preview) => this.preview.set(preview),
        error: () => this.preview.set(null),
      });
      onCleanup(() => subscription.unsubscribe());
    });
  }

  colorClass = prepaColorClass;

  colorLabel(color: string | undefined) {
    return PREPA_COLORS.find((option) => option.value === color)?.label ?? 'Bleu';
  }

  summary = prepaSummary;
  count = sessionCount;
  tone = weekTypeTone;
  typeLabel = weekTypeLabel;


  usage(prepa: ApiPrepa) {
    if (!prepa.usageCount) return 'Jamais programmée';
    return `Programmée ${prepa.usageCount} fois`;
  }

  go(path: string) {
    void this.router.navigate([path]);
  }

  create() {
    void this.router.navigate(['/coach/prepas/nouvelle']);
  }

  edit(id: string) {
    void this.router.navigate(['/coach/prepas', id]);
  }

  duplicate(prepa: ApiPrepa) {
    this.coach.duplicatePrepa(prepa._id).subscribe({
      next: (copy) => {
        this.prepas.reload(true);
        this.selectedId.set(copy._id);
        this.toast.success(`« ${prepa.name} » dupliquée.`);
      },
      error: (err: unknown) => this.toast.error(this.message(err, 'Duplication impossible.')),
    });
  }

  remove(id: string) {
    this.busy.set(true);
    this.coach.deletePrepa(id).subscribe({
      next: () => {
        this.busy.set(false);
        this.deleting.set(false);
        this.prepas.reload(true);
        this.toast.success('Prépa supprimée.');
      },
      error: (err: unknown) => {
        this.busy.set(false);
        this.toast.error(this.message(err, 'Suppression impossible.'));
      },
    });
  }

  openSchedule() {
    this.picked.set([]);
    this.conflictMode.set('choice');
    this.who.set('athletes');
    this.scheduleOpen.set(true);
  }

  togglePick(id: string) {
    this.picked.update((ids) => (ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id]));
  }

  /** Un groupe est coché quand tous ses membres le sont. */
  groupPicked(members: { id: string }[]) {
    const ids = this.picked();
    return members.length > 0 && members.every((member) => ids.includes(member.id));
  }

  toggleGroup(members: { id: string }[]) {
    const group = members.map((member) => member.id);
    this.picked.update((ids) => (this.groupPicked(members) ? ids.filter((id) => !group.includes(id)) : [...new Set([...ids, ...group])]));
  }

  /** Le rond de couleur d'une prépa est celui d'un groupe : mêmes teintes, dans les deux thèmes. */
  dotTint(color: string | undefined) {
    return GROUP_TINT[color as GroupColor] ?? GROUP_TINT.bleu;
  }

  tint(color: GroupColor) {
    return GROUP_TINT[color] ?? GROUP_TINT.bleu;
  }

  scheduleLabel(prepa: ApiPrepa) {
    const athletes = this.picked().length;
    if (!athletes) return 'Choisissez au moins un athlète';
    return `Programmer ${sessionCount(prepa)} séances pour ${athletes} athlète${athletes > 1 ? 's' : ''}`;
  }

  schedule(prepa: ApiPrepa) {
    this.busy.set(true);
    const conflict = this.conflicts().length ? this.conflictMode() : 'choice';
    this.coach.schedulePrepa(prepa._id, { athleteIds: this.picked(), startDate: this.startDate(), conflict }).subscribe({
      next: (result) => {
        this.busy.set(false);
        this.scheduleOpen.set(false);
        this.prepas.reload(true);
        const missing = result.missing ? ` ${result.missing} séance${result.missing > 1 ? 's' : ''} supprimée${result.missing > 1 ? 's' : ''} de la bibliothèque n'ont pas pu être posées.` : '';
        this.toast.success(
          `${result.created} séances programmées pour ${result.athletes} athlète${result.athletes > 1 ? 's' : ''}, à partir du ${formatDayLong(result.start).toLowerCase()}.${missing}`,
        );
      },
      error: (err: unknown) => {
        this.busy.set(false);
        this.toast.error(this.message(err, 'Programmation impossible.'));
      },
    });
  }

  value(event: Event) {
    return (event.target as HTMLInputElement).value;
  }

  private message(err: unknown, fallback: string) {
    return err instanceof ApiError ? err.message : fallback;
  }
}

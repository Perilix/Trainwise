import { AuthService } from '../../core/auth.service';
import { RaceIndexesComponent } from '../../ui/race-indexes.component';
import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';

import { ApiError } from '../../core/api.service';
import { formatDecimal } from '../../core/format';
import { load } from '../../core/load';
import { CoachService } from '../../data/coach.service';
import { ATHLETE_STATUS_STYLE } from '../../domain/coach.status';
import { formatSwimPace, parseSwimPace } from '../../domain/sport-blocks';
import { AvatarComponent } from '../../ui/avatar.component';
import { IconComponent } from '../../ui/icon.component';
import { StateViewComponent } from '../../ui/state-view.component';

const DAYS = ['Lun.', 'Mar.', 'Mer.', 'Jeu.', 'Ven.', 'Sam.', 'Dim.'];

const TRENDS: Record<'improving' | 'declining' | 'stable', { label: string; icon: string; chip: string }> = {
  improving: { label: 'En progrès', icon: 'trending-up', chip: 'chip-done' },
  declining: { label: 'En dégradation', icon: 'trending-down', chip: 'chip-warn' },
  stable: { label: 'Stable', icon: 'arrow-right', chip: '' },
};

@Component({
  selector: 'tw-coach-athlete',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RaceIndexesComponent, AvatarComponent, IconComponent, RouterLink, StateViewComponent],
  template: `
    <main class="page">
      @if (fiche.loading()) {
        <tw-state kind="loading" />
      } @else if (fiche.error()) {
        <tw-state kind="error" [message]="fiche.error()">
          <button class="btn btn-ghost btn-sm" (click)="fiche.reload()">Réessayer</button>
        </tw-state>
      } @else if (fiche.data(); as data) {
        <header>
          <a class="back" routerLink="/coach">
            <tw-icon name="chevron-left" [size]="16" />
            <span class="small">Mes athlètes</span>
          </a>
          <div class="title-line">
            <div class="who">
              <tw-avatar [initials]="data.initials" tone="accent" [size]="60" />
              <div class="stack">
                <h1 class="display">{{ data.name }}</h1>
                <span class="body muted">{{ data.sinceLabel || 'Votre athlète' }}</span>
              </div>
            </div>
            <div class="actions">
              <button class="btn btn-ghost" routerLink="/messages" [queryParams]="{ athlete: id() }">
                <tw-icon name="chat" [size]="18" [strokeWidth]="2" />
                Message
              </button>
              <button class="btn btn-primary" type="button" (click)="openPlanning()">
                <tw-icon name="calendar" [size]="18" [strokeWidth]="2" />
                Planning
              </button>
            </div>
          </div>
        </header>

        <div class="cols">
          <div class="col">
            <section class="card card-pad">
              <div class="spread">
                <div class="status">
                  <span class="status-tile" [style.background]="statusColor(data.status)">
                    <tw-icon [name]="data.status === 'green' ? 'check' : 'alert'" [size]="20" [strokeWidth]="2" />
                  </span>
                  <div class="stack">
                    <span class="caption muted">Statut de forme</span>
                    <span class="status-label">{{ statusLabel(data.status) }}</span>
                  </div>
                </div>
                <div class="trend">
                  <span class="chip" [class]="trend().chip">
                    <tw-icon [name]="trend().icon" [size]="13" [strokeWidth]="2" />
                    {{ trend().label }}
                  </span>
                  @if (data.statusSinceLabel) {
                    <span class="small muted">{{ data.statusSinceLabel }}</span>
                  }
                </div>
              </div>

              <div class="metrics">
                <div class="metric">
                  <span class="caption muted">Dernière activité</span>
                  <span class="metric-value">{{ data.lastActivityLabel }}</span>
                </div>
                <div class="metric">
                  <span class="caption muted">Sautées · 4 sem.</span>
                  <span class="metric-value num">{{ data.skippedCount }}</span>
                </div>
                <div class="metric">
                  <span class="caption muted">Ressenti moyen</span>
                  <span class="metric-value num">{{ data.avgFeeling ? dec(data.avgFeeling) : '—' }}<span class="unit">{{ data.avgFeeling ? ' /10' : '' }}</span></span>
                </div>
                <div class="metric">
                  <span class="caption muted">Volume · 7 jours</span>
                  <span class="metric-value num">{{ round(data.weeklyVolume) }}<span class="unit"> km</span></span>
                  <span class="caption muted">habituel : {{ round(data.baselineWeeklyVolume) }} km</span>
                </div>
              </div>

              <div class="weeks">
                <div class="spread">
                  <span class="caption muted">8 dernières semaines</span>
                  <div class="legend">
                    <span class="leg"><span class="dot" style="background: var(--success)"></span>En forme</span>
                    <span class="leg"><span class="dot" style="background: var(--warn)"></span>Vigilance</span>
                    <span class="leg"><span class="dot" style="background: var(--danger)"></span>Alerte</span>
                  </div>
                </div>
                <div class="bars">
                  @for (week of data.weeks; track $index) {
                    <span class="week-bar" [style.background]="week ? statusColor(week) : 'var(--border)'"></span>
                  }
                </div>
              </div>
            </section>

            <section class="card activity">
              <div class="act-head">
                <span class="h2">Activité</span>
                <span class="small muted">7 derniers jours</span>
              </div>
              <div class="act-row head">
                <span class="overline muted-3">Séance</span>
                <span class="overline muted-3">Volume</span>
                <span class="overline muted-3">Durée</span>
                <span class="overline muted-3">Ressenti</span>
                <span></span>
              </div>
              @for (activity of data.activities; track activity.id) {
                <button type="button" class="act-row" (click)="openActivity(activity.id, activity.sport)">
                  <div class="who small-who">
                    <span class="tile" [class.strength]="activity.sport === 'strength'">
                      <tw-icon [name]="activity.sport === 'strength' ? 'dumbbell' : 'run'" [size]="18" />
                    </span>
                    <div class="stack">
                      <span class="h3">{{ activity.title }}</span>
                      <span class="small muted">{{ activity.dateLabel }}</span>
                    </div>
                  </div>
                  <span class="body num">{{ activity.value }}</span>
                  <span class="body num muted">—</span>
                  <span class="body num" data-label="Ressenti">{{ activity.feeling ? activity.feeling + ' /10' : '—' }}</span>
                  <tw-icon name="chevron-right" [size]="18" />
                </button>
              } @empty {
                <tw-state kind="empty" icon="run" message="Aucune activité récente." />
              }
            </section>
          </div>

          <div class="col">
            <section class="card card-pad">
              <span class="h2">Données physiques</span>
              <div class="specs">
                <div class="spec"><span class="caption muted">Taille</span><span class="h3">{{ data.physical.heightCm ? data.physical.heightCm + ' cm' : '—' }}</span></div>
                <div class="spec"><span class="caption muted">Poids</span><span class="h3">{{ data.physical.weightKg ? data.physical.weightKg + ' kg' : '—' }}</span></div>
                <div class="spec">
                  <span class="caption muted">VMA</span>
                  <div class="vma">
                    @if (editingVma()) {
                      <input class="vma-input num" inputmode="decimal" [value]="vmaDraft()" (input)="vmaDraft.set(value($event))" />
                      <button class="icon-btn" type="button" (click)="saveVma()" aria-label="Enregistrer la VMA">
                        <tw-icon name="check" [size]="16" [strokeWidth]="2" />
                      </button>
                    } @else {
                      <span class="h3">{{ data.physical.vma ? dec(data.physical.vma) + ' km/h' : '—' }}</span>
                      <button class="icon-btn" type="button" (click)="startVma(data.physical.vma)" aria-label="Modifier la VMA">
                        <tw-icon name="edit" [size]="16" />
                      </button>
                    }
                  </div>
                </div>
                <div class="spec"><span class="caption muted">FCmax</span><span class="h3">{{ data.physical.fcMax ? data.physical.fcMax + ' bpm' : '—' }}</span></div>
                <div class="spec">
                  <span class="caption muted">FTP vélo</span>
                  <div class="vma">
                    @if (editingRef() === 'ftp') {
                      <input class="vma-input num" inputmode="numeric" placeholder="250" [value]="refDraft()" (input)="refDraft.set(value($event))" (keyup.enter)="saveRef()" />
                      <button class="icon-btn" type="button" (click)="saveRef()" aria-label="Enregistrer la FTP">
                        <tw-icon name="check" [size]="16" [strokeWidth]="2" />
                      </button>
                    } @else {
                      <span class="h3">{{ data.physical.ftp ? data.physical.ftp + ' W' : '—' }}</span>
                      <button class="icon-btn" type="button" (click)="startRef('ftp', data.physical.ftp)" aria-label="Modifier la FTP">
                        <tw-icon name="edit" [size]="16" />
                      </button>
                    }
                  </div>
                </div>
                <div class="spec">
                  <span class="caption muted">CSS natation</span>
                  <div class="vma">
                    @if (editingRef() === 'css') {
                      <input class="vma-input num" placeholder="1'45" [value]="refDraft()" (input)="refDraft.set(value($event))" (keyup.enter)="saveRef()" />
                      <button class="icon-btn" type="button" (click)="saveRef()" aria-label="Enregistrer la CSS">
                        <tw-icon name="check" [size]="16" [strokeWidth]="2" />
                      </button>
                    } @else {
                      <span class="h3">{{ data.physical.css ? swimPace(data.physical.css) + ' /100 m' : '—' }}</span>
                      <button class="icon-btn" type="button" (click)="startRef('css', data.physical.css)" aria-label="Modifier la CSS">
                        <tw-icon name="edit" [size]="16" />
                      </button>
                    }
                  </div>
                </div>
              </div>
              @if (refError()) {
                <p class="small ref-err">{{ refError() }}</p>
              }
            </section>

            @if (auth.hasFeature('indices-allure')) {
              <tw-race-indexes [athleteId]="id()" [indexes]="data.raceIndexes" (saved)="fiche.reload(true)" />
            }

            <section class="card card-pad">
              <span class="h2">Profil sportif</span>
              <span class="sub">Course à pied</span>
              <div class="rows">
                <div class="line"><span class="grow body muted">Niveau</span><span class="h3">{{ data.running.level ?? '—' }}</span></div>
                <div class="line"><span class="grow body muted">Fréquence</span><span class="h3">{{ data.running.frequency ? data.running.frequency + ' séances/sem.' : '—' }}</span></div>
                <div class="line"><span class="grow body muted">Blessures</span><span class="h3 right">{{ data.running.injuries || 'Aucune' }}</span></div>
              </div>

              @if (data.competition; as competition) {
                <div class="comp">
                  <span class="prio" [class]="'p-' + competition.priority">{{ competition.priority }}</span>
                  <div class="stack grow">
                    <span class="h3">{{ competition.name }}</span>
                    <span class="small muted">{{ competition.dateLabel }}{{ competition.goal ? ' · Objectif ' + competition.goal : '' }}</span>
                  </div>
                </div>
              }

              <span class="sub">Musculation</span>
              <div class="rows">
                <div class="line"><span class="grow body muted">Objectif</span><span class="h3">{{ data.strength.goal ?? '—' }}</span></div>
                <div class="line"><span class="grow body muted">Type</span><span class="h3">{{ data.strength.type ?? '—' }}</span></div>
                <div class="line"><span class="grow body muted">Fréquence</span><span class="h3">{{ data.strength.frequency ? data.strength.frequency + ' séances/sem.' : '—' }}</span></div>
              </div>
            </section>

            <section class="card card-pad">
              <span class="h2">Disponibilités</span>
              <div class="days">
                @for (day of days; track day; let i = $index) {
                  <span class="day" [class.on]="data.availability.days[i]">{{ day }}</span>
                }
              </div>
              @if (data.availability.preferredTime) {
                <span class="caption muted mt-sm">Créneau préféré : {{ data.availability.preferredTime }}</span>
              }
            </section>

            <section class="card card-pad end">
              <span class="h2">Fin du suivi</span>
              <p class="small muted">{{ data.name }} garde ses sorties et ses séances déjà programmées, mais vous ne les verrez plus et ne pourrez plus lui en programmer.</p>
              <button class="btn btn-danger btn-sm" type="button" (click)="confirmRemove.set(true)">Retirer de mes athlètes</button>
            </section>
          </div>
        </div>

        @if (confirmRemove()) {
          <div class="scrim" (click)="cancelRemove()">
            <div class="modal card" role="dialog" aria-modal="true" aria-labelledby="remove-title" (click)="$event.stopPropagation()">
              <h2 class="h2" id="remove-title">Retirer {{ data.name }} de vos athlètes ?</h2>
              <ul class="body muted">
                <li>Vous ne verrez plus ses séances et ne pourrez plus lui en programmer.</li>
                <li>Il ou elle sort de vos groupes et de leurs discussions, et reçoit une notification.</li>
                <li>Ses sorties et les séances déjà programmées restent dans son compte.</li>
                <li>Pour reprendre le suivi, il faudra une nouvelle invitation.</li>
              </ul>
              @if (removeError()) {
                <p class="small remove-error" role="alert">{{ removeError() }}</p>
              }
              <div class="modal-actions">
                <button class="btn btn-ghost" type="button" [disabled]="removing()" (click)="cancelRemove()">Annuler</button>
                <button class="btn btn-danger" type="button" [disabled]="removing()" (click)="remove()">{{ removing() ? 'Retrait…' : 'Retirer' }}</button>
              </div>
            </div>
          </div>
        }
      }
    </main>
  `,
  styles: [
    `
      .end {
        display: flex;
        flex-direction: column;
        gap: 10px;
      }

      .end .btn {
        align-self: flex-start;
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
        width: 480px;
        max-width: calc(100vw - 48px);
        padding: 24px;
        display: flex;
        flex-direction: column;
        gap: 14px;
      }

      .modal ul {
        margin: 0;
        padding-left: 18px;
        display: flex;
        flex-direction: column;
        gap: 6px;
      }

      .modal-actions {
        display: flex;
        justify-content: flex-end;
        gap: 10px;
        margin-top: 6px;
      }

      .remove-error {
        margin: 0;
        color: var(--danger);
      }

      .page {
        flex: 1;
        min-width: 0;
        padding: var(--page-pad);
        display: flex;
        flex-direction: column;
        gap: 24px;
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
        align-items: center;
        justify-content: space-between;
        gap: 24px;
      }

      .who {
        display: flex;
        align-items: center;
        gap: 16px;
        min-width: 0;
      }

      .who.small-who {
        gap: 12px;
      }

      .actions {
        display: flex;
        gap: 10px;
        flex-shrink: 0;
      }

      .cols {
        display: grid;
        grid-template-columns: minmax(0, 1.5fr) minmax(0, 1fr);
        gap: 20px;
        align-items: start;
      }

      .col {
        display: flex;
        flex-direction: column;
        gap: 20px;
        min-width: 0;
      }

      .status {
        display: flex;
        align-items: center;
        gap: 14px;
      }

      .status-tile {
        width: 44px;
        height: 44px;
        border-radius: var(--r-md);
        display: flex;
        align-items: center;
        justify-content: center;
        color: #fff;
      }

      .status-label {
        font-size: 20px;
        line-height: 28px;
        font-weight: 600;
      }

      .trend {
        display: flex;
        align-items: center;
        gap: 8px;
      }

      .metrics {
        display: grid;
        grid-template-columns: repeat(4, minmax(0, 1fr));
        gap: 12px;
        margin-top: 20px;
        padding-top: 18px;
        border-top: 1px solid var(--border);
      }

      .metric {
        display: flex;
        flex-direction: column;
        gap: 2px;
      }

      .metric-value {
        font-size: 20px;
        line-height: 28px;
        font-weight: 600;
      }

      .unit {
        font-size: 13px;
        color: var(--text2);
        font-weight: 500;
      }

      .weeks {
        margin-top: 20px;
        padding-top: 18px;
        border-top: 1px solid var(--border);
        display: flex;
        flex-direction: column;
        gap: 10px;
      }

      .legend {
        display: flex;
        gap: 12px;
      }

      .leg {
        display: flex;
        align-items: center;
        gap: 4px;
        font-size: 12px;
        font-weight: 500;
        color: var(--text2);
      }

      .bars {
        display: flex;
        gap: 4px;
      }

      .week-bar {
        flex: 1;
        height: 10px;
        border-radius: 3px;
      }

      .activity {
        overflow: hidden;
      }

      .act-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 16px 20px;
      }

      /* La ligne entière ouvre l'activité : viser le chevron n'était pas évident. */
      button.act-row {
        width: 100%;
        text-align: left;
        cursor: pointer;
        color: inherit;
      }

      button.act-row:hover {
        background: var(--bg);
      }

      .act-row {
        display: grid;
        grid-template-columns: minmax(0, 1.6fr) 90px 90px 80px 40px;
        align-items: center;
        gap: 12px;
        padding: 12px 20px;
        border-top: 1px solid var(--border);
      }

      .act-row.head {
        background: var(--bg);
        padding-top: 10px;
        padding-bottom: 10px;
      }

      .tile {
        width: 36px;
        height: 36px;
        border-radius: var(--r-md);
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

      .icon-btn {
        width: 32px;
        height: 32px;
        display: flex;
        align-items: center;
        justify-content: center;
        border-radius: var(--r-sm);
        color: var(--text2);
      }

      .icon-btn:hover {
        background: var(--subtle);
        color: var(--ink);
      }

      .specs {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 14px;
        margin-top: 16px;
      }

      .spec {
        display: flex;
        flex-direction: column;
        gap: 2px;
      }

      .vma {
        display: flex;
        align-items: center;
        gap: 6px;
      }

      .ref-err {
        color: var(--danger);
        margin-top: 10px;
      }

      .vma-input {
        width: 70px;
        height: 32px;
        border-radius: var(--r-sm);
        border: 1px solid var(--border);
        background: var(--surface);
        padding: 0 8px;
        outline: none;
      }

      .sub {
        display: block;
        font-size: 12px;
        line-height: 16px;
        font-weight: 700;
        letter-spacing: 0.06em;
        text-transform: uppercase;
        color: var(--text3);
        margin: 16px 0 4px;
      }

      .rows {
        display: flex;
        flex-direction: column;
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

      .right {
        text-align: right;
      }

      .comp {
        display: flex;
        align-items: center;
        gap: 12px;
        margin-top: 16px;
        padding: 12px;
        border-radius: var(--r-md);
        background: var(--subtle);
      }

      .prio {
        width: 32px;
        height: 32px;
        border-radius: var(--r-sm);
        display: flex;
        align-items: center;
        justify-content: center;
        font-weight: 700;
        font-size: 13px;
        background: var(--surface);
        color: var(--ink);
        flex-shrink: 0;
      }

      .prio.p-A {
        background: var(--brand);
        color: var(--on-brand);
      }

      .days {
        display: grid;
        grid-template-columns: repeat(7, minmax(0, 1fr));
        gap: 6px;
        margin-top: 14px;
      }

      .day {
        height: 34px;
        border-radius: var(--r-sm);
        background: var(--bg);
        color: var(--text3);
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: 12px;
        font-weight: 500;
      }

      .day.on {
        background: var(--accent-soft);
        color: var(--accent-ink);
        font-weight: 600;
      }

      .mt-sm {
        display: block;
        margin-top: 12px;
      }

      /* Téléphone : fiche en une colonne, comme l'écran athlète de l'app coach. */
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

        .who {
          gap: 12px;
        }

        .who .stack {
          min-width: 0;
        }

        .who .display {
          overflow-wrap: anywhere;
        }

        .actions .btn {
          flex: 1;
          padding: 0 12px;
        }

        .cols {
          grid-template-columns: minmax(0, 1fr);
          gap: 16px;
        }

        .col {
          gap: 16px;
        }

        .card-pad > .spread {
          flex-wrap: wrap;
        }

        .trend {
          flex-wrap: wrap;
        }

        .metrics {
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 16px 12px;
          margin-top: 16px;
          padding-top: 16px;
        }

        .weeks {
          margin-top: 16px;
          padding-top: 16px;
        }

        .weeks .spread {
          flex-wrap: wrap;
          row-gap: 6px;
        }

        .legend {
          flex-wrap: wrap;
          gap: 4px 12px;
        }

        .act-head {
          padding: 16px;
        }

        /* Le tableau d'activité devient une liste : séance et chevron, puis volume et ressenti dessous. */
        .act-row.head {
          display: none;
        }

        .act-row {
          display: flex;
          flex-wrap: wrap;
          gap: 2px 12px;
          padding: 12px 16px;
          min-height: 56px;
        }

        .act-row > .who {
          flex: 1 1 calc(100% - 30px);
        }

        .act-row > tw-icon {
          order: 1;
          color: var(--text3);
        }

        .act-row > span {
          order: 2;
          font-size: 13px;
          line-height: 18px;
          color: var(--text2);
        }

        .act-row > span:nth-of-type(1) {
          margin-left: 48px;
        }

        /* La durée n'est pas renseignée (tiret) : inutile sur une ligne étroite. */
        .act-row > span:nth-of-type(2) {
          display: none;
        }

        .act-row > span[data-label]::before {
          content: attr(data-label) ' ';
        }

        .icon-btn {
          width: 44px;
          height: 44px;
        }

        .vma {
          min-height: 44px;
        }

        .vma-input {
          flex: 1;
          min-width: 0;
          width: auto;
          height: 44px;
          font-size: 16px;
        }

        .line .h3 {
          min-width: 0;
          text-align: right;
          overflow-wrap: anywhere;
        }

        .comp .stack {
          min-width: 0;
        }

        .days {
          gap: 4px;
        }

        .day {
          height: 40px;
        }

        .end .btn {
          align-self: stretch;
          height: 44px;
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

        .modal-actions .btn {
          flex: 1;
        }
      }
    `,
  ],
})
export class CoachAthletePage {
  private readonly coach = inject(CoachService);
  readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  readonly id = input.required<string>();
  readonly days = DAYS;

  readonly fiche = load(() => this.coach.athlete$(this.id()));

  readonly confirmRemove = signal(false);
  readonly removing = signal(false);
  readonly removeError = signal('');

  cancelRemove() {
    if (this.removing()) return;
    this.removeError.set('');
    this.confirmRemove.set(false);
  }

  /** Fin du suivi décidée par le coach : l'athlète est prévenu, puis retour à la liste. */
  remove() {
    if (this.removing()) return;
    this.removing.set(true);
    this.removeError.set('');
    this.coach.removeAthlete(this.id()).subscribe({
      next: () => void this.router.navigate(['/coach'], { replaceUrl: true }),
      error: (err: unknown) => {
        this.removing.set(false);
        this.removeError.set(err instanceof ApiError ? err.message : 'Retrait impossible pour le moment.');
      },
    });
  }

  readonly editingVma = signal(false);
  readonly vmaDraft = signal('');

  /** FTP (watts) ou CSS (allure seuil en natation) en cours de saisie. */
  readonly editingRef = signal<'ftp' | 'css' | null>(null);
  readonly refDraft = signal('');
  readonly refError = signal('');

  readonly trend = computed(() => TRENDS[this.fiche.data()?.trend ?? 'stable']);

  statusColor(status: 'green' | 'orange' | 'red') {
    return ATHLETE_STATUS_STYLE[status].color;
  }

  statusLabel(status: 'green' | 'orange' | 'red') {
    return ATHLETE_STATUS_STYLE[status].label;
  }

  dec(value: number) {
    return formatDecimal(value, 1);
  }

  round(value: number) {
    return Math.round(value);
  }

  startVma(current?: number) {
    this.vmaDraft.set(current ? String(current).replace('.', ',') : '');
    this.editingVma.set(true);
  }

  saveVma() {
    const parsed = Number(this.vmaDraft().replace(',', '.'));
    if (!Number.isFinite(parsed) || parsed <= 0) {
      this.editingVma.set(false);
      return;
    }
    this.coach.updateAthleteVma(this.id(), parsed).subscribe({
      next: () => {
        this.editingVma.set(false);
        this.fiche.reload(true);
      },
    });
  }

  swimPace(seconds: number) {
    return formatSwimPace(seconds);
  }

  startRef(kind: 'ftp' | 'css', current?: number) {
    this.refError.set('');
    this.refDraft.set(current ? (kind === 'css' ? formatSwimPace(current) : String(current)) : '');
    this.editingRef.set(kind);
  }

  saveRef() {
    const kind = this.editingRef();
    if (!kind) return;
    const draft = this.refDraft().trim();
    const parsed = !draft ? null : kind === 'css' ? (parseSwimPace(draft) ?? NaN) : Number(draft.replace(',', '.'));
    if (parsed !== null && !Number.isFinite(parsed)) {
      this.refError.set(kind === 'css' ? 'Allure attendue au format 1\'45.' : 'FTP attendue en watts, par exemple 250.');
      return;
    }
    this.coach.updateAthleteReferences(this.id(), { [kind]: parsed }).subscribe({
      next: () => {
        this.editingRef.set(null);
        this.refError.set('');
        this.fiche.reload(true);
      },
      error: (err: unknown) => this.refError.set(err instanceof ApiError ? err.message : 'Enregistrement impossible.'),
    });
  }

  openPlanning() {
    void this.router.navigate(['/coach/athletes', this.id(), 'planning']);
  }

  openActivity(activityId: string, sport: string) {
    void this.router.navigate(['/coach/athletes', this.id(), sport === 'strength' ? 'muscu' : 'sortie', activityId]);
  }

  value(event: Event) {
    return (event.target as HTMLInputElement).value;
  }
}

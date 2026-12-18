import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { catchError, of, switchMap } from 'rxjs';

import { ApiError } from '../../core/api.service';
import type { ApiUser } from '../../core/api-types';
import { AuthService } from '../../core/auth.service';
import { formatDayMonthYear, parseDecimal } from '../../core/format';
import { ToastService } from '../../core/toast.service';
import { AthleteService, type CompetitionPayload } from '../../data/athlete.service';
import { IconComponent } from '../../ui/icon.component';
import { GlyphComponent, LogoComponent } from '../../ui/logo.component';

type Sport = 'running' | 'bike' | 'swim' | 'fitness';
type Step = 'welcome' | 'sport' | Sport | 'days' | 'body' | 'goal' | 'done';
type GoalSport = 'running' | 'bike' | 'swim' | 'triathlon';

const SPORTS: { value: Sport; icon: string; label: string; hint: string; unit: [string, string] }[] = [
  { value: 'running', icon: 'run', label: 'Course à pied', hint: 'Route, trail, piste', unit: ['sortie', 'sorties'] },
  { value: 'bike', icon: 'bike', label: 'Vélo', hint: 'Route, gravel, VTT, home trainer', unit: ['sortie', 'sorties'] },
  { value: 'swim', icon: 'swim', label: 'Natation', hint: 'Bassin ou eau libre', unit: ['séance', 'séances'] },
  { value: 'fitness', icon: 'dumbbell', label: 'Musculation', hint: 'Renforcement, force, préparation physique', unit: ['séance', 'séances'] },
];

const STEP_LABELS: Record<Step, string> = {
  welcome: 'Bienvenue',
  sport: 'Tes sports',
  running: 'Course à pied',
  bike: 'Vélo',
  swim: 'Natation',
  fitness: 'Musculation',
  days: 'Ta semaine',
  body: 'Tes repères',
  goal: 'Ton prochain objectif',
  done: 'Récapitulatif',
};

const ALL_STEPS: Step[] = ['welcome', 'sport', 'running', 'bike', 'swim', 'fitness', 'days', 'body', 'goal', 'done'];

/** Nombre saisi, s'il tient dans les bornes acceptées par le serveur. */
function inRange(text: string | number | null, min: number, max: number) {
  const value = parseDecimal(String(text ?? ''));
  return value !== undefined && value >= min && value <= max ? value : undefined;
}

/** « 1:45 » en secondes pour 100 m. */
function paceSeconds(text: string) {
  const match = /^(\d{1,2})\s*[:'.,]\s*(\d{2})$/.exec(text.trim());
  if (!match || Number(match[2]) > 59) return undefined;
  const seconds = Number(match[1]) * 60 + Number(match[2]);
  return seconds >= 50 && seconds <= 300 ? seconds : undefined;
}

/**
 * Mise en route d'un athlète à sa première connexion sur le site : mêmes questions et mêmes
 * champs que l'app mobile (app/src/features/onboarding), mis en page pour un grand écran.
 */
@Component({
  selector: 'tw-onboarding',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, GlyphComponent, IconComponent, LogoComponent],
  template: `
    <div class="split">
      <aside class="rail">
        <span class="glyph"><tw-glyph /></span>
        <tw-logo class="logo" [height]="44" />

        <p class="overline rail-over">Mise en route</p>
        <ol class="steps">
          @for (item of numbered(); track item; let i = $index) {
            <li [class.current]="item === step()" [class.past]="i < position()">
              <button type="button" class="step" [disabled]="i > reached() || busy()" (click)="jump(item)">
                <span class="bullet num">
                  @if (i < position() && !skipped().includes(item)) {
                    <tw-icon name="check" [size]="14" [strokeWidth]="2.4" />
                  } @else {
                    {{ i + 1 }}
                  }
                </span>
                <span class="step-text">
                  <span class="step-label">{{ labels[item] }}</span>
                  @if (i < position()) {
                    <span class="step-value">{{ summary(item) }}</span>
                  }
                </span>
              </button>
            </li>
          }
        </ol>

        <p class="rail-foot small">Deux minutes, et tout reste modifiable ensuite dans ton profil.</p>
      </aside>

      <main class="panel">
        <header class="top">
          @if (position() >= 0 && position() < numbered().length) {
            <span class="overline step-count">Étape {{ position() + 1 }} sur {{ numbered().length }}</span>
            <div class="bar" role="progressbar" [attr.aria-valuenow]="position() + 1" aria-valuemin="1" [attr.aria-valuemax]="numbered().length">
              <span [style.width.%]="((position() + 1) / numbered().length) * 100"></span>
            </div>
            <button type="button" class="link" [disabled]="busy()" (click)="skip()">Passer cette étape</button>
          }
        </header>

        <form class="content" (ngSubmit)="forward()">
          <div class="column">
            <h1 class="display">{{ title() }}</h1>
            <p class="body muted intro">{{ intro() }}</p>

            @switch (step()) {
              @case ('welcome') {
                <ul class="promises">
                  <li>
                    <span class="tile"><tw-icon name="activity" [size]="22" /></span>
                    <span><strong>Tes sports</strong><span class="small muted">Course, vélo, natation, musculation</span></span>
                  </li>
                  <li>
                    <span class="tile"><tw-icon name="calendar" [size]="22" /></span>
                    <span><strong>Ton rythme</strong><span class="small muted">Tes jours et ton nombre de séances</span></span>
                  </li>
                  <li>
                    <span class="tile"><tw-icon name="gauge" [size]="22" /></span>
                    <span><strong>Tes repères</strong><span class="small muted">Allures, fréquence cardiaque, puissance</span></span>
                  </li>
                </ul>
              }

              @case ('sport') {
                <div class="grid-2 block">
                  @for (sport of sportList; track sport.value) {
                    <button
                      type="button"
                      class="pick sport"
                      role="checkbox"
                      [attr.aria-checked]="sports().includes(sport.value)"
                      [class.on]="sports().includes(sport.value)"
                      (click)="toggleSport(sport.value)"
                    >
                      <span class="tile"><tw-icon [name]="sport.icon" [size]="24" /></span>
                      <span class="pick-text"><strong>{{ sport.label }}</strong><span class="small muted">{{ sport.hint }}</span></span>
                      <span class="mark"><tw-icon name="check" [size]="14" [strokeWidth]="2.4" /></span>
                    </button>
                  }
                </div>
              }

              @case ('running') {
                <h2 class="block-title">Niveau</h2>
                <div class="grid-2" role="radiogroup" aria-label="Niveau">
                  @for (option of levels; track option.value) {
                    <button type="button" class="pick" role="radio" [attr.aria-checked]="level() === option.value" [class.on]="level() === option.value" (click)="level.set(option.value)">
                      <span class="pick-text"><strong>{{ option.label }}</strong><span class="small muted">{{ option.hint }}</span></span>
                      <span class="mark"><tw-icon name="check" [size]="14" [strokeWidth]="2.4" /></span>
                    </button>
                  }
                </div>
                <h2 class="block-title">Rythme</h2>
                <div class="stepper">
                  <span class="pick-text"><strong>Sorties par semaine</strong><span class="small muted">en moyenne</span></span>
                  <button type="button" class="round" aria-label="Une de moins" [disabled]="frequency() <= 1" (click)="frequency.set(frequency() - 1)"><tw-icon name="minus" [size]="20" /></button>
                  <span class="count display num">{{ frequency() }}</span>
                  <button type="button" class="round" aria-label="Une de plus" [disabled]="frequency() >= 14" (click)="frequency.set(frequency() + 1)"><tw-icon name="plus" [size]="20" /></button>
                </div>
              }

              @case ('bike') {
                <h2 class="block-title">Pratique</h2>
                <div class="chips">
                  @for (option of cyclingOptions; track option.value) {
                    <button type="button" class="opt" role="checkbox" [attr.aria-checked]="cyclingTypes().includes(option.value)" [class.on]="cyclingTypes().includes(option.value)" (click)="toggle(cyclingTypes, option.value)">
                      {{ option.label }}
                    </button>
                  }
                </div>
                <h2 class="block-title">Rythme</h2>
                <div class="stepper">
                  <span class="pick-text"><strong>Sorties par semaine</strong><span class="small muted">en moyenne</span></span>
                  <button type="button" class="round" aria-label="Une de moins" [disabled]="cyclingFrequency() <= 1" (click)="cyclingFrequency.set(cyclingFrequency() - 1)"><tw-icon name="minus" [size]="20" /></button>
                  <span class="count display num">{{ cyclingFrequency() }}</span>
                  <button type="button" class="round" aria-label="Une de plus" [disabled]="cyclingFrequency() >= 14" (click)="cyclingFrequency.set(cyclingFrequency() + 1)"><tw-icon name="plus" [size]="20" /></button>
                </div>
                <h2 class="block-title">Repère <span class="optional">optionnel</span></h2>
                <div class="grid-2">
                  <div class="field">
                    <label for="ftp">FTP</label>
                    <div class="unit-input"><input id="ftp" name="ftp" class="input num" inputmode="numeric" maxlength="3" placeholder="245" [(ngModel)]="ftp" /><span>W</span></div>
                  </div>
                </div>
                <details class="help">
                  <summary>Je ne connais pas ma FTP</summary>
                  <p class="small muted">La FTP est la puissance que tu peux tenir environ une heure. Sans capteur de puissance, laisse vide : tes séances se feront à la fréquence cardiaque ou au ressenti.</p>
                </details>
              }

              @case ('swim') {
                <h2 class="block-title">Où nages-tu ?</h2>
                <div class="chips">
                  @for (option of swimmingOptions; track option.value) {
                    <button type="button" class="opt" role="checkbox" [attr.aria-checked]="swimmingPlaces().includes(option.value)" [class.on]="swimmingPlaces().includes(option.value)" (click)="toggle(swimmingPlaces, option.value)">
                      {{ option.label }}
                    </button>
                  }
                </div>
                <h2 class="block-title">Rythme</h2>
                <div class="stepper">
                  <span class="pick-text"><strong>Séances par semaine</strong><span class="small muted">en moyenne</span></span>
                  <button type="button" class="round" aria-label="Une de moins" [disabled]="swimmingFrequency() <= 1" (click)="swimmingFrequency.set(swimmingFrequency() - 1)"><tw-icon name="minus" [size]="20" /></button>
                  <span class="count display num">{{ swimmingFrequency() }}</span>
                  <button type="button" class="round" aria-label="Une de plus" [disabled]="swimmingFrequency() >= 14" (click)="swimmingFrequency.set(swimmingFrequency() + 1)"><tw-icon name="plus" [size]="20" /></button>
                </div>
                <h2 class="block-title">Repère <span class="optional">optionnel</span></h2>
                <div class="grid-2">
                  <div class="field">
                    <label for="css">Allure aux 100 m</label>
                    <div class="unit-input"><input id="css" name="css" class="input num" maxlength="5" placeholder="1:45" [(ngModel)]="css" /><span>/100 m</span></div>
                  </div>
                </div>
                <details class="help">
                  <summary>Je ne connais pas mon allure</summary>
                  <p class="small muted">Nage un 400 m à fond, récupère vraiment, puis un 200 m à fond. Ton allure seuil aux 100 m vaut le temps du 400 moins celui du 200, divisé par deux. Sinon laisse vide.</p>
                </details>
              }

              @case ('fitness') {
                <h2 class="block-title">Objectif</h2>
                <div class="chips" role="radiogroup" aria-label="Objectif">
                  @for (option of strengthGoals; track option.value) {
                    <button type="button" class="opt" role="radio" [attr.aria-checked]="strengthGoal() === option.value" [class.on]="strengthGoal() === option.value" (click)="strengthGoal.set(option.value)">
                      {{ option.label }}
                    </button>
                  }
                </div>
                <h2 class="block-title">Rythme</h2>
                <div class="stepper">
                  <span class="pick-text"><strong>Séances par semaine</strong><span class="small muted">en moyenne</span></span>
                  <button type="button" class="round" aria-label="Une de moins" [disabled]="strengthFrequency() <= 1" (click)="strengthFrequency.set(strengthFrequency() - 1)"><tw-icon name="minus" [size]="20" /></button>
                  <span class="count display num">{{ strengthFrequency() }}</span>
                  <button type="button" class="round" aria-label="Une de plus" [disabled]="strengthFrequency() >= 14" (click)="strengthFrequency.set(strengthFrequency() + 1)"><tw-icon name="plus" [size]="20" /></button>
                </div>
              }

              @case ('days') {
                <h2 class="block-title">Jours disponibles</h2>
                <div class="week">
                  @for (day of days; track day.value) {
                    <button type="button" class="opt day" role="checkbox" [attr.aria-checked]="availableDays().includes(day.value)" [class.on]="availableDays().includes(day.value)" (click)="toggle(availableDays, day.value)">
                      {{ day.label }}
                    </button>
                  }
                </div>
                <h2 class="block-title">Moment préféré</h2>
                <div class="segmented" role="radiogroup" aria-label="Moment préféré">
                  @for (option of times; track option.value) {
                    <button type="button" role="radio" [attr.aria-checked]="time() === option.value" [class.on]="time() === option.value" (click)="time.set(option.value)">{{ option.label }}</button>
                  }
                </div>
                @if (sessionsHint(); as hint) {
                  <p class="small muted note">{{ hint }}</p>
                }
              }

              @case ('body') {
                <h2 class="block-title">{{ sports().includes('running') ? 'Course et cardio' : 'Cardio' }}</h2>
                <div class="grid-2">
                  @if (sports().includes('running')) {
                    <div class="field">
                      <label for="vma">VMA</label>
                      <div class="unit-input"><input id="vma" name="vma" class="input num" inputmode="decimal" maxlength="5" placeholder="16,5" [(ngModel)]="vma" /><span>km/h</span></div>
                    </div>
                  }
                  <div class="field">
                    <label for="fcmax">FC max</label>
                    <div class="unit-input"><input id="fcmax" name="fcmax" class="input num" inputmode="numeric" maxlength="3" placeholder="191" [(ngModel)]="fcmax" /><span>bpm</span></div>
                  </div>
                </div>
                <h2 class="block-title">Morphologie</h2>
                <div class="grid-2">
                  <div class="field">
                    <label for="height">Taille</label>
                    <div class="unit-input"><input id="height" name="height" class="input num" inputmode="numeric" maxlength="3" placeholder="178" [(ngModel)]="height" /><span>cm</span></div>
                  </div>
                  <div class="field">
                    <label for="weight">Poids</label>
                    <div class="unit-input"><input id="weight" name="weight" class="input num" inputmode="decimal" maxlength="5" placeholder="71" [(ngModel)]="weight" /><span>kg</span></div>
                  </div>
                </div>
                <details class="help">
                  @if (sports().includes('running')) {
                    <summary>Comment estimer ma VMA ?</summary>
                    <p class="small muted">Sur une piste, cours la plus grande distance possible en 6 minutes. La distance en mètres divisée par 100 donne ta VMA : 1 650 m font 16,5 km/h. Pour la FC max, à défaut de test : 220 moins ton âge.</p>
                  } @else {
                    <summary>Comment estimer ma FC max ?</summary>
                    <p class="small muted">À défaut de test à l’effort, compte 220 moins ton âge. C’est une estimation : ton coach l’affinera avec tes séances.</p>
                  }
                </details>
              }

              @case ('goal') {
                <h2 class="block-title">Sport</h2>
                <div class="chips" role="radiogroup" aria-label="Sport de l’épreuve">
                  @for (option of goalSports; track option.value) {
                    <button type="button" class="opt" role="radio" [attr.aria-checked]="goalSport() === option.value" [class.on]="goalSport() === option.value" (click)="goalSportChoice.set(option.value)">
                      {{ option.label }}
                    </button>
                  }
                </div>
                @if (goalSport() === 'running') {
                  <h2 class="block-title">Format</h2>
                  <div class="chips" role="radiogroup" aria-label="Format de course">
                    @for (option of runFormats; track option.value) {
                      <button type="button" class="opt" role="radio" [attr.aria-checked]="runFormat() === option.value" [class.on]="runFormat() === option.value" (click)="runFormat.set(option.value)">
                        {{ option.label }}
                      </button>
                    }
                  </div>
                }
                <h2 class="block-title">Épreuve</h2>
                <div class="race">
                  <div class="field">
                    <label for="raceName">Nom</label>
                    <input id="raceName" name="raceName" class="input" maxlength="80" placeholder="Nom de l’épreuve" [(ngModel)]="raceName" />
                  </div>
                  <div class="field">
                    <label for="raceDate">Date</label>
                    <input id="raceDate" name="raceDate" type="date" class="input num" [(ngModel)]="raceDate" />
                  </div>
                </div>
                <button type="button" class="link no-goal" [disabled]="busy()" (click)="skip()">Pas d’objectif pour l’instant</button>
              }

              @case ('done') {
                <div class="recap-row block">
                  @if (practiced().length) {
                    <section class="recap">
                      <span class="glyph small-glyph"><tw-glyph /></span>
                      <p class="overline">Ton profil · {{ practiced().length }} sport{{ practiced().length > 1 ? 's' : '' }}</p>
                      <p class="display recap-title">{{ totalSessions() }} séance{{ totalSessions() > 1 ? 's' : '' }} par semaine</p>
                      <ul>
                        @for (sport of practiced(); track sport.value) {
                          <li>
                            <tw-icon [name]="sport.icon" [size]="20" />
                            <span class="grow">{{ sport.label }}</span>
                            <span class="recap-count num">{{ sessions(sport.value) }} {{ sport.unit[sessions(sport.value) > 1 ? 1 : 0] }}</span>
                          </li>
                        }
                      </ul>
                    </section>
                  }
                  <section class="facts">
                    @for (fact of facts(); track fact.label) {
                      <div class="fact">
                        <span class="tile"><tw-icon [name]="fact.icon" [size]="20" /></span>
                        <span class="pick-text"><strong>{{ fact.value }}</strong><span class="small muted">{{ fact.label }}</span></span>
                      </div>
                    }
                  </section>
                </div>
              }
            }

            @if (error()) {
              <p class="error small" role="alert">{{ error() }}</p>
            }
          </div>

          <footer class="actions">
            @if (step() === 'welcome') {
              <button type="button" class="btn btn-ghost" [disabled]="busy()" (click)="finish(true)">Plus tard</button>
            } @else {
              <button type="button" class="btn btn-ghost" [disabled]="busy()" (click)="back()">
                <tw-icon name="chevron-left" [size]="18" />
                Retour
              </button>
            }
            <button type="submit" class="btn btn-primary" [disabled]="busy()">
              {{ busy() ? 'Enregistrement…' : step() === 'welcome' ? 'Commencer' : step() === 'done' ? 'Enregistrer et entrer' : step() === 'goal' ? 'Terminer' : 'Continuer' }}
              <tw-icon name="arrow-right" [size]="18" />
            </button>
          </footer>
        </form>
      </main>
    </div>
  `,
  styles: [
    `
      .split {
        min-height: 100vh;
        display: grid;
        grid-template-columns: 340px minmax(0, 1fr);
        background: var(--bg);
      }

      /* ---- Colonne de gauche : où on en est ---- */
      .rail {
        position: relative;
        overflow: hidden;
        background: var(--brand);
        color: var(--on-brand);
        padding: 40px 28px 32px 32px;
        display: flex;
        flex-direction: column;
      }

      .glyph {
        position: absolute;
        right: -120px;
        bottom: -140px;
        width: 420px;
        height: 420px;
        color: #fff;
        opacity: 0.07;
        pointer-events: none;
      }

      .logo {
        position: relative;
        align-self: flex-start;
      }

      .rail-over {
        margin-top: 56px;
        color: var(--highlight);
      }

      .steps {
        position: relative;
        list-style: none;
        margin: 14px 0 0;
        padding: 0;
        display: flex;
        flex-direction: column;
        gap: 2px;
      }

      .step {
        width: 100%;
        display: flex;
        align-items: flex-start;
        gap: 12px;
        padding: 10px;
        margin-left: -10px;
        border-radius: var(--r-md);
        text-align: left;
        color: var(--brand-text2);
      }

      .step:disabled {
        cursor: default;
      }

      .step:hover:not(:disabled) {
        background: rgba(255, 255, 255, 0.06);
      }

      .bullet {
        flex: none;
        width: 26px;
        height: 26px;
        border-radius: var(--r-pill);
        border: 1.5px solid var(--brand-line);
        display: grid;
        place-items: center;
        font-size: 12px;
        font-weight: 600;
      }

      .step-text {
        display: flex;
        flex-direction: column;
        min-width: 0;
        padding-top: 3px;
      }

      .step-label {
        font-size: 14px;
        line-height: 20px;
        font-weight: 500;
      }

      .step-value {
        font-size: 12px;
        line-height: 17px;
        color: var(--brand-text3);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      li.past .step {
        color: #fff;
      }

      li.past .bullet {
        background: rgba(255, 255, 255, 0.14);
        border-color: transparent;
      }

      li.current .step {
        color: #fff;
        background: rgba(255, 255, 255, 0.08);
      }

      li.current .bullet {
        background: var(--accent);
        border-color: var(--accent);
        color: var(--on-accent);
      }

      li.current .step-label {
        font-weight: 600;
      }

      .rail-foot {
        position: relative;
        margin-top: auto;
        padding-top: 32px;
        color: var(--brand-text2);
      }

      /* ---- Colonne de droite : la question ---- */
      .panel {
        display: flex;
        flex-direction: column;
        min-width: 0;
      }

      .top {
        height: 72px;
        display: flex;
        align-items: center;
        gap: 20px;
        padding: 0 48px;
      }

      .step-count {
        color: var(--accent-ink);
        white-space: nowrap;
      }

      .bar {
        flex: 1;
        height: 4px;
        border-radius: var(--r-pill);
        background: var(--subtle);
        overflow: hidden;
      }

      .bar span {
        display: block;
        height: 100%;
        border-radius: var(--r-pill);
        background: var(--accent);
        transition: width 0.2s ease;
      }

      .content {
        flex: 1;
        display: flex;
        flex-direction: column;
        padding: 0 48px;
      }

      .column {
        width: 100%;
        max-width: 720px;
        margin: 0 auto;
        padding: 32px 0 40px;
        flex: 1;
      }

      h1.display {
        font-size: 32px;
        line-height: 40px;
      }

      .intro {
        margin-top: 8px;
        font-size: 15px;
        line-height: 23px;
        max-width: 560px;
      }

      .block {
        margin-top: 32px;
      }

      .block-title {
        margin: 32px 0 12px;
        font-size: 13px;
        line-height: 16px;
        font-weight: 800;
        letter-spacing: 0.06em;
        text-transform: uppercase;
        color: var(--primary);
      }

      .optional {
        margin-left: 6px;
        font-weight: 600;
        color: var(--text3);
      }

      .grid-2 {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 12px;
      }

      .tile {
        flex: none;
        width: 46px;
        height: 46px;
        border-radius: var(--r-md);
        background: var(--subtle);
        display: grid;
        place-items: center;
        color: var(--ink);
      }

      /* Cartes à cocher (sports, niveaux) */
      .pick {
        display: flex;
        align-items: center;
        gap: 14px;
        padding: 16px;
        text-align: left;
        background: var(--surface);
        border: 1px solid var(--border);
        border-radius: var(--r-lg);
        box-shadow: var(--shadow-card);
        transition: border-color 0.12s ease;
      }

      .pick:hover {
        border-color: var(--border-strong);
      }

      .pick.on {
        border-color: var(--primary);
        box-shadow: inset 0 0 0 1px var(--primary);
      }

      .pick-text {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
      }

      .pick-text strong,
      .promises strong {
        font-size: 15px;
        line-height: 21px;
        font-weight: 600;
        color: var(--ink);
      }

      .mark {
        flex: none;
        width: 24px;
        height: 24px;
        border-radius: var(--r-pill);
        border: 1.5px solid var(--border-strong);
        display: grid;
        place-items: center;
        color: transparent;
      }

      .pick.on .mark {
        background: var(--primary);
        border-color: var(--primary);
        color: var(--on-primary);
      }

      /* Pastilles de choix */
      .chips {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
      }

      .opt {
        height: 44px;
        padding: 0 18px;
        border-radius: var(--r-md);
        border: 1px solid var(--border);
        background: var(--surface);
        color: var(--ink);
        font-size: 14px;
        font-weight: 500;
        transition: border-color 0.12s ease;
      }

      .opt:hover {
        border-color: var(--border-strong);
      }

      .opt.on {
        background: var(--primary);
        border-color: var(--primary);
        color: var(--on-primary);
        font-weight: 600;
      }

      .week {
        display: grid;
        grid-template-columns: repeat(7, minmax(0, 1fr));
        gap: 8px;
      }

      .day {
        padding: 0;
        height: 52px;
      }

      .segmented {
        display: grid;
        grid-template-columns: repeat(4, minmax(0, 1fr));
        gap: 4px;
        padding: 4px;
        border-radius: var(--r-md);
        background: var(--subtle);
        max-width: 520px;
      }

      .segmented button {
        height: 40px;
        border-radius: 9px;
        font-size: 14px;
        font-weight: 500;
        color: var(--text2);
      }

      .segmented button.on {
        background: var(--surface);
        color: var(--ink);
        font-weight: 600;
        box-shadow: 0 1px 2px rgba(5, 25, 35, 0.08);
      }

      /* Compteur de séances */
      .stepper {
        display: flex;
        align-items: center;
        gap: 14px;
        max-width: 520px;
        padding: 14px 14px 14px 18px;
        background: var(--surface);
        border: 1px solid var(--border);
        border-radius: var(--r-lg);
        box-shadow: var(--shadow-card);
      }

      .round {
        width: 44px;
        height: 44px;
        border-radius: var(--r-pill);
        background: var(--subtle);
        display: grid;
        place-items: center;
        color: var(--ink);
      }

      .round:disabled {
        opacity: 0.4;
        cursor: not-allowed;
      }

      .count {
        min-width: 40px;
        text-align: center;
        font-size: 30px;
        line-height: 36px;
      }

      /* Champ avec son unité */
      .field > label {
        color: var(--ink);
      }

      .unit-input {
        position: relative;
      }

      .unit-input .input {
        padding-right: 72px;
        font-weight: 600;
      }

      .unit-input .input::placeholder {
        font-weight: 400;
      }

      .unit-input span {
        position: absolute;
        right: 14px;
        top: 50%;
        transform: translateY(-50%);
        color: var(--text3);
        font-size: 14px;
        pointer-events: none;
      }

      .race {
        display: grid;
        grid-template-columns: minmax(0, 1fr) 200px;
        gap: 12px;
      }

      .help {
        margin-top: 16px;
        max-width: 560px;
      }

      .help summary {
        cursor: pointer;
        list-style: none;
        color: var(--accent-ink);
        font-size: 14px;
        font-weight: 600;
      }

      .help summary::-webkit-details-marker {
        display: none;
      }

      .help summary:hover {
        color: var(--ink);
      }

      .help p {
        margin-top: 6px;
      }

      .note {
        margin-top: 14px;
      }

      .link {
        color: var(--accent-ink);
        font-size: 14px;
        font-weight: 600;
        white-space: nowrap;
      }

      .link:hover:not(:disabled) {
        color: var(--ink);
      }

      .no-goal {
        margin-top: 16px;
      }

      /* Accueil */
      .promises {
        list-style: none;
        margin: 32px 0 0;
        padding: 0;
        max-width: 520px;
        background: var(--surface);
        border: 1px solid var(--border);
        border-radius: var(--r-lg);
        box-shadow: var(--shadow-card);
      }

      .promises li {
        display: flex;
        align-items: center;
        gap: 14px;
        padding: 16px;
      }

      .promises li + li {
        border-top: 1px solid var(--border);
      }

      .promises li > span:last-child {
        display: flex;
        flex-direction: column;
      }

      /* Récapitulatif */
      .recap-row {
        display: grid;
        grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr);
        gap: 16px;
        align-items: start;
      }

      .recap {
        position: relative;
        overflow: hidden;
        background: var(--brand);
        color: var(--on-brand);
        border-radius: var(--r-xl);
        padding: 22px 20px 8px;
      }

      .recap .overline {
        position: relative;
        color: var(--highlight);
      }

      .small-glyph {
        right: -24px;
        bottom: -34px;
        width: 180px;
        height: 180px;
        opacity: 0.08;
      }

      .recap-title {
        position: relative;
        margin: 8px 0 14px;
        font-size: 24px;
        line-height: 31px;
      }

      .recap ul {
        position: relative;
        list-style: none;
        margin: 0;
        padding: 0;
      }

      .recap li {
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 11px 0;
        border-top: 1px solid var(--brand-line);
        font-size: 15px;
      }

      .grow {
        flex: 1;
      }

      .recap-count {
        color: var(--brand-text2);
        font-size: 14px;
      }

      .facts {
        display: flex;
        flex-direction: column;
        background: var(--surface);
        border: 1px solid var(--border);
        border-radius: var(--r-lg);
        box-shadow: var(--shadow-card);
      }

      .fact {
        display: flex;
        align-items: center;
        gap: 14px;
        padding: 14px 16px;
      }

      .fact + .fact {
        border-top: 1px solid var(--border);
      }

      .fact .tile {
        width: 40px;
        height: 40px;
      }

      .error {
        margin-top: 24px;
        padding: 10px 14px;
        border-radius: var(--r-md);
        background: var(--danger-soft);
        color: var(--danger-ink);
        max-width: 560px;
      }

      .actions {
        position: sticky;
        bottom: 0;
        width: 100%;
        max-width: 720px;
        margin: 0 auto;
        display: flex;
        justify-content: space-between;
        gap: 12px;
        padding: 16px 0 28px;
        background: linear-gradient(to top, var(--bg) 70%, transparent);
      }

      .actions .btn-primary {
        min-width: 200px;
      }

      @media (max-width: 1100px) {
        .split {
          grid-template-columns: 280px minmax(0, 1fr);
        }

        .top,
        .content {
          padding-left: 32px;
          padding-right: 32px;
        }
      }

      /* Téléphone, comme l'onboarding de l'app : une question par écran, en une colonne,
         la progression en haut et les deux boutons collés en bas. */
      @media (max-width: 900px) {
        .split {
          grid-template-columns: minmax(0, 1fr);
          min-height: 100dvh;
        }

        .rail {
          display: none;
        }

        .top {
          height: auto;
          min-height: 44px;
          flex-wrap: wrap;
          gap: 4px 12px;
          padding: calc(12px + env(safe-area-inset-top)) var(--gutter) 0;
        }

        /* Barre et « Passer » sur la première ligne, le numéro d'étape en dessous. */
        .bar {
          order: 1;
        }

        .top .link {
          order: 2;
          min-height: 44px;
        }

        .step-count {
          order: 3;
          flex-basis: 100%;
        }

        .content {
          padding: 0 var(--gutter);
        }

        .column {
          padding: 12px 0 24px;
        }

        h1.display {
          font-size: 26px;
          line-height: 33px;
        }

        .intro,
        .promises,
        .segmented,
        .stepper,
        .help,
        .error {
          max-width: none;
        }

        .block,
        .promises {
          margin-top: 24px;
        }

        .block-title {
          margin-top: 26px;
        }

        .grid-2,
        .race,
        .recap-row {
          grid-template-columns: minmax(0, 1fr);
        }

        .pick {
          padding: 14px;
        }

        .week {
          gap: 4px;
        }

        .day {
          height: 48px;
          font-size: 13px;
        }

        .segmented button {
          height: 44px;
          font-size: 13px;
        }

        .stepper {
          gap: 10px;
          padding: 12px 12px 12px 16px;
        }

        .help summary {
          min-height: 44px;
          display: flex;
          align-items: center;
        }

        .no-goal {
          min-height: 44px;
          white-space: normal;
          text-align: left;
        }

        .actions {
          max-width: none;
          padding: 12px 0 calc(16px + env(safe-area-inset-bottom));
        }

        .actions .btn {
          flex: 1;
          min-width: 0;
          padding: 0 12px;
        }

        .actions .btn-primary {
          flex: 2;
          min-width: 0;
        }
      }
    `,
  ],
})
export class OnboardingPage {
  private readonly auth = inject(AuthService);
  private readonly athlete = inject(AthleteService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);

  protected readonly labels = STEP_LABELS;
  protected readonly sportList = SPORTS;
  protected readonly levels = [
    { value: 'debutant', label: 'Débutant', hint: 'Je cours de temps en temps' },
    { value: 'intermediaire', label: 'Intermédiaire', hint: 'Régulièrement depuis un ou deux ans' },
    { value: 'confirme', label: 'Confirmé', hint: 'Je m’entraîne de façon structurée' },
    { value: 'expert', label: 'Expert', hint: 'Compétition, gros volume' },
  ] as const;
  protected readonly cyclingOptions = [
    { value: 'route', label: 'Route' },
    { value: 'gravel', label: 'Gravel' },
    { value: 'vtt', label: 'VTT' },
    { value: 'home_trainer', label: 'Home trainer' },
  ];
  protected readonly swimmingOptions = [
    { value: 'bassin_25', label: 'Bassin 25 m' },
    { value: 'bassin_50', label: 'Bassin 50 m' },
    { value: 'eau_libre', label: 'Eau libre' },
  ];
  protected readonly strengthGoals = [
    { value: 'force', label: 'Force' },
    { value: 'hypertrophie', label: 'Hypertrophie' },
    { value: 'endurance_musculaire', label: 'Endurance musculaire' },
    { value: 'remise_en_forme', label: 'Remise en forme' },
    { value: 'renfo_sport', label: 'Renfo pour mon sport' },
    { value: 'calisthenie', label: 'Calisthénie' },
  ];
  protected readonly days = [
    { value: 'lundi', label: 'Lun' },
    { value: 'mardi', label: 'Mar' },
    { value: 'mercredi', label: 'Mer' },
    { value: 'jeudi', label: 'Jeu' },
    { value: 'vendredi', label: 'Ven' },
    { value: 'samedi', label: 'Sam' },
    { value: 'dimanche', label: 'Dim' },
  ];
  protected readonly times = [
    { value: 'matin', label: 'Matin' },
    { value: 'midi', label: 'Midi' },
    { value: 'soir', label: 'Soir' },
    { value: 'flexible', label: 'Variable' },
  ];
  protected readonly goalSports: { value: GoalSport; label: string }[] = [
    { value: 'running', label: 'Course' },
    { value: 'bike', label: 'Vélo' },
    { value: 'swim', label: 'Natation' },
    { value: 'triathlon', label: 'Triathlon' },
  ];
  protected readonly runFormats = [
    { value: '5km', label: '5 km' },
    { value: '10km', label: '10 km' },
    { value: 'semi_marathon', label: 'Semi' },
    { value: 'marathon', label: 'Marathon' },
    { value: 'trail', label: 'Trail' },
    { value: 'autre', label: 'Autre' },
  ];

  readonly index = signal(0);
  /** Étape la plus avancée déjà atteinte : la colonne de gauche permet d'y revenir. */
  readonly reached = signal(-1);
  readonly skipped = signal<Step[]>([]);
  readonly busy = signal(false);
  readonly error = signal('');

  readonly sports = signal<Sport[]>(['running']);
  readonly level = signal<ApiUser['runningLevel'] | ''>('');
  readonly frequency = signal(3);
  readonly cyclingTypes = signal<string[]>([]);
  readonly cyclingFrequency = signal(2);
  readonly ftp = signal('');
  readonly swimmingPlaces = signal<string[]>([]);
  readonly swimmingFrequency = signal(2);
  readonly css = signal('');
  readonly strengthGoal = signal('');
  readonly strengthFrequency = signal(2);
  readonly availableDays = signal<string[]>([]);
  readonly time = signal('flexible');
  readonly vma = signal('');
  readonly fcmax = signal('');
  readonly height = signal('');
  readonly weight = signal('');
  readonly goalSportChoice = signal<GoalSport | null>(null);
  readonly runFormat = signal('10km');
  readonly raceName = signal('');
  readonly raceDate = signal('');

  /** Un écran par sport coché, dans l'ordre de la liste. */
  readonly steps = computed(() => ALL_STEPS.filter((key) => !SPORTS.some((sport) => sport.value === key) || this.sports().includes(key as Sport)));
  readonly numbered = computed<Step[]>(() => this.steps().filter((key) => key !== 'welcome' && key !== 'done'));
  readonly step = computed<Step>(() => this.steps()[Math.min(this.index(), this.steps().length - 1)]);
  /** Rang de l'étape courante parmi les étapes numérotées ; −1 à l'accueil, leur nombre au récapitulatif. */
  readonly position = computed(() => (this.step() === 'welcome' ? -1 : this.step() === 'done' ? this.numbered().length : this.numbered().indexOf(this.step())));

  readonly goalSport = computed<GoalSport>(() => {
    const endurance = this.sports().filter((sport) => sport !== 'fitness') as GoalSport[];
    return this.goalSportChoice() ?? (endurance.length > 1 ? 'triathlon' : (endurance[0] ?? 'running'));
  });
  readonly raceDay = computed(() => {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(this.raceDate());
    if (!match) return undefined;
    const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 9, 0, 0);
    return Number.isNaN(date.getTime()) ? undefined : date;
  });
  readonly hasRace = computed(() => this.kept('goal') && Boolean(this.raceName().trim()) && Boolean(this.raceDay()));

  readonly practiced = computed(() => SPORTS.filter((sport) => this.kept(sport.value)));
  readonly totalSessions = computed(() => this.practiced().reduce((sum, sport) => sum + this.sessions(sport.value), 0));

  readonly sessionsHint = computed(() => {
    const count = this.availableDays().length;
    if (!count || this.totalSessions() <= count) return '';
    return `${count} jour${count > 1 ? 's' : ''} coché${count > 1 ? 's' : ''} pour ${this.totalSessions()} séances par semaine : certaines journées en auront deux.`;
  });

  readonly title = computed(() => {
    const firstName = this.auth.user()?.firstName?.trim();
    if (this.step() === 'welcome') return firstName ? `Bienvenue, ${firstName} !` : 'Bienvenue !';
    if (this.step() === 'done') return firstName ? `Tout est prêt, ${firstName}` : 'Tout est prêt';
    return STEP_LABELS[this.step()];
  });

  readonly intro = computed(() => {
    const texts: Record<Step, string> = {
      welcome: 'Quelques questions pour que ton planning et tes allures te correspondent.',
      sport: 'Coche tout ce que tu fais, même de temps en temps.',
      running: 'Ton niveau et ton rythme actuels, pas ceux que tu vises.',
      bike: 'Ce que tu roules et à quelle fréquence.',
      swim: 'Où tu nages et à quelle fréquence.',
      fitness: 'Ton objectif principal et ton rythme.',
      days: 'Les jours où tu peux t’entraîner. Ton coach s’en sert pour placer tes séances.',
      body: 'Ils servent à calculer tes allures et tes zones. Laisse vide ce que tu ne connais pas.',
      goal: 'Il s’affichera avec son compte à rebours. Tu pourras en ajouter d’autres.',
      done: this.facts().length || this.practiced().length ? 'Vérifie le résumé, puis entre dans ton espace.' : 'Tu pourras compléter ton profil plus tard, depuis ton espace.',
    };
    return texts[this.step()];
  });

  /** Ce qui a été renseigné hors sports, pour le récapitulatif. */
  readonly facts = computed(() => {
    const list: { icon: string; label: string; value: string }[] = [];
    if (this.kept('days') && this.availableDays().length) {
      const names = this.days.filter((day) => this.availableDays().includes(day.value)).map((day) => day.label);
      const time = this.times.find((option) => option.value === this.time())?.label.toLowerCase();
      list.push({ icon: 'calendar', label: 'Jours disponibles', value: `${names.join(', ')}${time && this.time() !== 'flexible' ? ` · le ${time}` : ''}` });
    }
    if (this.kept('body')) {
      const marks = [
        this.sports().includes('running') && inRange(this.vma(), 8, 25) !== undefined ? `VMA ${this.vma().trim()} km/h` : '',
        inRange(this.fcmax(), 120, 230) !== undefined ? `FC max ${this.fcmax().trim()}` : '',
        this.kept('bike') && inRange(this.ftp(), 50, 600) !== undefined ? `FTP ${this.ftp().trim()} W` : '',
        this.kept('swim') && paceSeconds(this.css()) !== undefined ? `${this.css().trim()} /100 m` : '',
      ].filter(Boolean);
      if (marks.length) list.push({ icon: 'gauge', label: 'Repères', value: marks.join(' · ') });
    }
    const day = this.raceDay();
    if (this.hasRace() && day) list.push({ icon: 'flag', label: `${formatDayMonthYear(day)}${this.countdown(day)}`, value: this.raceName().trim() });
    return list;
  });

  protected sessions(sport: Sport) {
    return { running: this.frequency(), bike: this.cyclingFrequency(), swim: this.swimmingFrequency(), fitness: this.strengthFrequency() }[sport];
  }

  private kept(key: Step) {
    return this.steps().includes(key) && !this.skipped().includes(key);
  }

  /** Résumé d'une étape passée, sous son nom dans la colonne de gauche. */
  protected summary(key: Step): string {
    if (this.skipped().includes(key)) return 'Passée';
    const perWeek = (sport: Sport) => `${this.sessions(sport)} par semaine`;
    switch (key) {
      case 'sport':
        return SPORTS.filter((sport) => this.sports().includes(sport.value))
          .map((sport) => sport.label)
          .join(', ');
      case 'running':
        return [this.levels.find((option) => option.value === this.level())?.label, perWeek('running')].filter(Boolean).join(' · ');
      case 'bike':
      case 'swim':
      case 'fitness':
        return perWeek(key);
      case 'days':
        return this.availableDays().length ? `${this.availableDays().length} jour${this.availableDays().length > 1 ? 's' : ''}` : 'Aucun jour coché';
      case 'body':
        return [this.vma(), this.fcmax(), this.height(), this.weight()].some((value) => String(value ?? '').trim()) ? 'Renseignés' : 'À compléter plus tard';
      case 'goal':
        return this.hasRace() ? this.raceName().trim() : 'Aucun pour l’instant';
      default:
        return '';
    }
  }

  private countdown(date: Date) {
    const days = Math.round((date.getTime() - Date.now()) / 86_400_000);
    if (days < 0) return '';
    if (days < 14) return ` · dans ${Math.max(days, 1)} jour${days > 1 ? 's' : ''}`;
    return ` · dans ${Math.round(days / 7)} semaines`;
  }

  protected toggle(list: { (): string[]; set(value: string[]): void }, value: string) {
    list.set(list().includes(value) ? list().filter((item) => item !== value) : [...list(), value]);
  }

  protected toggleSport(value: Sport) {
    this.error.set('');
    this.sports.set(this.sports().includes(value) ? this.sports().filter((item) => item !== value) : [...this.sports(), value]);
  }

  /** Ce qui empêche de quitter l'écran courant par « Continuer ». */
  private problem(): string {
    const bad = (text: string | number | null, ok: unknown) => Boolean(String(text ?? '').trim()) && ok === undefined;
    switch (this.step()) {
      case 'sport':
        return this.sports().length ? '' : 'Coche au moins un sport.';
      case 'bike':
        return bad(this.ftp(), inRange(this.ftp(), 50, 600)) ? 'La FTP doit être un nombre entre 50 et 600 watts.' : '';
      case 'swim':
        return bad(this.css(), paceSeconds(String(this.css() ?? ''))) ? 'L’allure aux 100 m s’écrit comme 1:45, entre 0:50 et 5:00.' : '';
      case 'body':
        if (bad(this.vma(), inRange(this.vma(), 8, 25))) return 'La VMA doit être un nombre entre 8 et 25 km/h.';
        if (bad(this.fcmax(), inRange(this.fcmax(), 120, 230))) return 'La FC max doit être un nombre entre 120 et 230.';
        if (bad(this.height(), inRange(this.height(), 120, 230))) return 'La taille doit être un nombre entre 120 et 230 cm.';
        if (bad(this.weight(), inRange(this.weight(), 30, 200))) return 'Le poids doit être un nombre entre 30 et 200 kg.';
        return '';
      case 'goal':
        if (this.raceName().trim() && !this.raceDay()) return 'Ajoute la date de l’épreuve, ou choisis « Pas d’objectif pour l’instant ».';
        if (this.raceDay() && !this.raceName().trim()) return 'Donne un nom à l’épreuve.';
        return '';
      default:
        return '';
    }
  }

  private go(target: number) {
    this.error.set('');
    const next = Math.max(0, Math.min(target, this.steps().length - 1));
    this.index.set(next);
    this.reached.update((value) => Math.max(value, this.position()));
  }

  /** Bouton principal (et touche Entrée) : avancer, ou enregistrer au récapitulatif. */
  forward() {
    if (this.busy()) return;
    if (this.step() === 'done') return this.finish(false);
    const message = this.problem();
    if (message) return this.error.set(message);
    const current = this.step();
    this.skipped.update((list) => list.filter((key) => key !== current));
    this.go(this.index() + 1);
  }

  skip() {
    const current = this.step();
    this.skipped.update((list) => (list.includes(current) ? list : [...list, current]));
    this.go(this.index() + 1);
  }

  back() {
    this.go(this.index() - 1);
  }

  /** Retour à une étape déjà vue, depuis la colonne de gauche. */
  jump(target: Step) {
    const index = this.steps().indexOf(target);
    if (index >= 0) this.go(index);
  }

  /** Tout ce qui a été renseigné sur les écrans gardés. Un écran passé n'enregistre rien. */
  private patch(): Partial<ApiUser> {
    const rounded = (value: number | undefined) => (value === undefined ? undefined : Math.round(value));
    return {
      ...(this.kept('sport') ? { disciplines: this.sports() } : null),
      ...(this.kept('running') ? { runningLevel: this.level() || undefined, weeklyFrequency: this.frequency() } : null),
      ...(this.kept('bike') ? { cyclingTypes: this.cyclingTypes(), cyclingFrequency: this.cyclingFrequency(), ftp: rounded(inRange(this.ftp(), 50, 600)) } : null),
      ...(this.kept('swim') ? { swimmingPlaces: this.swimmingPlaces(), swimmingFrequency: this.swimmingFrequency(), css: paceSeconds(String(this.css() ?? '')) } : null),
      ...(this.kept('fitness') ? { strengthGoal: this.strengthGoal() || undefined, strengthFrequency: this.strengthFrequency() } : null),
      ...(this.kept('days') ? { availableDays: this.availableDays(), preferredTime: this.time() } : null),
      ...(this.kept('body')
        ? {
            vma: this.sports().includes('running') ? inRange(this.vma(), 8, 25) : undefined,
            fcmax: rounded(inRange(this.fcmax(), 120, 230)),
            height: rounded(inRange(this.height(), 120, 230)),
            weight: inRange(this.weight(), 30, 200),
          }
        : null),
    };
  }

  private competition(): CompetitionPayload | null {
    const day = this.raceDay();
    if (!this.hasRace() || !day) return null;
    const sport = this.goalSport();
    const discipline = sport === 'running' ? this.runFormat() : sport === 'bike' ? 'velo' : sport === 'swim' ? 'natation' : 'triathlon';
    return { name: this.raceName().trim(), date: day.toISOString(), discipline, priority: 'A' };
  }

  /** `later` : « Plus tard » à l'accueil, rien n'est enregistré sauf la fin de la mise en route. */
  finish(later: boolean) {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    const competition = later ? null : this.competition();
    this.auth
      .updateProfile({ ...(later ? {} : this.patch()), hasCompletedOnboarding: true })
      .pipe(
        // L'objectif part après le profil ; s'il échoue, le profil reste enregistré et on le signale.
        switchMap(() =>
          competition
            ? this.athlete.saveCompetition(null, competition).pipe(
                catchError(() => {
                  this.toast.error('Profil enregistré, mais l’objectif n’a pas pu l’être : ajoute-le depuis ton profil.');
                  return of(null);
                }),
              )
            : of(null),
        ),
      )
      .subscribe({
        next: () => {
          if (!later) this.toast.success('Profil enregistré.');
          void this.router.navigate(['/accueil'], { replaceUrl: true });
        },
        error: (err: unknown) => {
          this.busy.set(false);
          this.error.set(err instanceof ApiError ? err.message : 'Enregistrement impossible.');
        },
      });
  }
}

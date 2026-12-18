import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';

import { load } from '../../core/load';
import { ToastService } from '../../core/toast.service';
import { AthleteService } from '../../data/athlete.service';
import { IconComponent } from '../../ui/icon.component';
import { PageHeaderComponent } from '../../ui/page-header.component';
import { StateViewComponent } from '../../ui/state-view.component';

type Connector = { id: string; name: string; purpose: string; icon: string };

// Strava est branché, et Intervals.icu sert de passerelle pour envoyer les séances sur
// la montre en attendant les liaisons directes ; les autres arrivent. Ils restent affichés pour que l'athlète
// sache ce qu'on prépare, en gris pour qu'on ne les confonde pas avec un connecteur
// utilisable (même liste que l'application mobile).
const SOON: Connector[] = [
  { id: 'garmin', name: 'Garmin Connect', purpose: 'Forerunner, Fenix, Venu', icon: 'watch' },
  { id: 'polar', name: 'Polar Flow', purpose: 'Vantage, Pacer, Grit X', icon: 'watch' },
  { id: 'coros', name: 'COROS', purpose: 'Pace, Apex, Vertix', icon: 'watch' },
  { id: 'suunto', name: 'Suunto', purpose: 'Race, Vertical, 9', icon: 'watch' },
  { id: 'apple-sante', name: 'Apple Santé', purpose: "Séances de l'Apple Watch", icon: 'heart' },
];

/** Connecteurs : d'où viennent les séances importées automatiquement. */
@Component({
  selector: 'tw-athlete-connectors',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent, PageHeaderComponent, StateViewComponent],
  template: `
    <main class="page">
      <tw-page-header title="Connecteurs" />

      <p class="body muted intro">
        Relie tes applications et tes montres : tes séances arrivent alors toutes seules dans Trainwise, avec leurs allures, leur fréquence cardiaque et leur
        tracé.
      </p>

      @if (strava.loading()) {
        <tw-state kind="loading" />
      } @else if (strava.error()) {
        <tw-state kind="error" [message]="strava.error()">
          <button class="btn btn-ghost btn-sm" (click)="strava.reload()">Réessayer</button>
        </tw-state>
      } @else if (strava.data(); as status) {
        <div class="cols">
          <section class="group">
            <span class="overline">Disponible</span>
            <div class="card card-pad">
              <div class="row">
                <span class="tile strava"><tw-icon name="run" [size]="22" [strokeWidth]="2" /></span>
                <div class="stack grow">
                  <span class="h3">Strava</span>
                  <span class="small muted">Course, trail, vélo</span>
                </div>
                @if (status.connected) {
                  <span class="chip chip-done"><tw-icon name="check" [size]="13" [strokeWidth]="2" />Connecté</span>
                } @else {
                  <span class="chip">Non connecté</span>
                }
              </div>

              <div class="status">
                <span class="dot" [style.background]="status.connected ? 'var(--success)' : 'var(--text3)'"></span>
                <span class="small muted grow">
                  {{ status.connected ? importLabel(status.since) : "Tes sorties ne sont pas importées pour l'instant." }}
                </span>
              </div>

              @if (status.connected) {
                <button class="btn btn-ghost btn-block" type="button" [disabled]="busy()" (click)="disconnect()">
                  {{ busy() ? 'Déliaison…' : 'Délier Strava' }}
                </button>
              } @else {
                <button class="btn btn-primary btn-block" type="button" [disabled]="busy()" (click)="connect()">
                  {{ busy() ? 'Connexion…' : 'Connecter Strava' }}
                </button>
              }
            </div>

            @if (intervals.data(); as link) {
              @if (link.available) {
                <span class="overline second">Sur ta montre</span>
                <div class="card card-pad">
                  <div class="row">
                    <span class="tile watch"><tw-icon name="watch" [size]="22" [strokeWidth]="2" /></span>
                    <div class="stack grow">
                      <span class="h3">Intervals.icu</span>
                      <span class="small muted">Garmin, COROS, Suunto, Wahoo</span>
                    </div>
                    @if (link.connected && !link.needsReconnect) {
                      <span class="chip chip-done"><tw-icon name="check" [size]="13" [strokeWidth]="2" />Connecté</span>
                    } @else if (link.needsReconnect) {
                      <span class="chip">À relier</span>
                    } @else {
                      <span class="chip">Non connecté</span>
                    }
                  </div>

                  @if (link.connected && !link.needsReconnect) {
                    <div class="status">
                      <span class="dot" style="background: var(--success)"></span>
                      <span class="small muted grow">{{ intervalsLabel(link) }}</span>
                    </div>
                    <p class="small muted how">
                      Tes séances des {{ link.windowDays }} prochains jours partent dans ton calendrier Intervals.icu, qui les envoie sur ta montre. Une séance
                      modifiée ou supprimée par ton coach y est mise à jour toute seule.
                    </p>
                    <div class="pair-actions">
                      <button class="btn btn-ghost grow" type="button" [disabled]="watchBusy()" (click)="disconnectIntervals()">Délier</button>
                      <button class="btn btn-primary grow" type="button" [disabled]="watchBusy()" (click)="syncIntervals()">
                        {{ watchBusy() ? 'Envoi…' : 'Envoyer maintenant' }}
                      </button>
                    </div>
                  } @else {
                    @if (link.needsReconnect) {
                      <div class="status">
                        <span class="dot" style="background: var(--warning, var(--text3))"></span>
                        <span class="small muted grow">Intervals.icu a coupé l'accès : relie ton compte pour que tes séances repartent sur ta montre.</span>
                      </div>
                    } @else {
                      <ol class="small muted steps">
                        <li>Crée un compte gratuit sur <a href="https://intervals.icu" target="_blank" rel="noopener">intervals.icu</a>.</li>
                        <li>Dans ses réglages, onglet Connexions, relie ta montre et coche « Envoyer les entraînements planifiés ».</li>
                        <li>Reviens ici et connecte Intervals.icu : tes séances arrivent sur ta montre, étape par étape.</li>
                      </ol>
                    }
                    <button class="btn btn-primary btn-block" type="button" [disabled]="watchBusy()" (click)="connectIntervals()">
                      {{ watchBusy() ? 'Connexion…' : link.needsReconnect ? 'Relier Intervals.icu' : 'Connecter Intervals.icu' }}
                    </button>
                  }
                </div>
              }
            }
          </section>

          <section class="group">
            <span class="overline">Bientôt</span>
            <div class="card soon">
              @for (connector of soon; track connector.id) {
                <div class="soon-row">
                  <span class="tile"><tw-icon [name]="connector.icon" [size]="20" /></span>
                  <div class="stack grow">
                    <span class="h3">{{ connector.name }}</span>
                    <span class="small muted">{{ connector.purpose }}</span>
                  </div>
                  <span class="chip">Bientôt</span>
                </div>
              }
            </div>
            <p class="caption muted note">
              En attendant, les séances d'une montre Garmin, Polar, COROS ou Suunto arrivent déjà dans Trainwise si elles se synchronisent avec Strava.
            </p>
          </section>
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

      .intro {
        margin: -8px 0 0;
        max-width: 720px;
      }

      .cols {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 20px;
        align-items: start;
      }

      @media (max-width: 1100px) {
        .cols {
          grid-template-columns: minmax(0, 1fr);
        }
      }

      .group {
        display: flex;
        flex-direction: column;
        gap: 10px;
      }

      .overline {
        font-size: 11px;
        line-height: 16px;
        font-weight: 600;
        letter-spacing: 0.06em;
        text-transform: uppercase;
        color: var(--text3);
      }

      .row {
        display: flex;
        align-items: center;
        gap: 12px;
      }

      .tile {
        width: 44px;
        height: 44px;
        border-radius: var(--r-md);
        background: var(--subtle);
        color: var(--text3);
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }

      .tile.strava {
        background: var(--strava-soft);
        color: var(--strava-ink);
      }

      .status {
        display: flex;
        align-items: center;
        gap: 8px;
        margin-top: 14px;
        padding-top: 12px;
        border-top: 1px solid var(--border);
      }

      .dot {
        width: 8px;
        height: 8px;
        border-radius: var(--r-pill);
        flex-shrink: 0;
      }

      .card-pad .btn-block {
        margin-top: 14px;
      }

      .overline.second {
        margin-top: 10px;
      }

      .tile.watch {
        background: var(--accent-soft, var(--subtle));
        color: var(--accent-ink, var(--text));
      }

      .how {
        margin: 10px 0 0;
      }

      .steps {
        margin: 14px 0 0;
        padding: 12px 0 0 18px;
        border-top: 1px solid var(--border);
        display: flex;
        flex-direction: column;
        gap: 6px;
      }

      .steps a {
        color: inherit;
        text-decoration: underline;
      }

      .pair-actions {
        display: flex;
        gap: 10px;
        margin-top: 14px;
      }

      .soon-row {
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 12px 16px;
      }

      .soon-row + .soon-row {
        border-top: 1px solid var(--border);
      }

      .note {
        margin: 2px 0 0;
      }

      @media (max-width: 900px) {
        .page {
          gap: 16px;
        }

        .intro {
          margin-top: 0;
        }

        .cols {
          gap: 24px;
        }

        .row,
        .soon-row {
          flex-wrap: wrap;
        }

        /* Le texte garde sa place ; la pastille d'état passe dessous si elle ne tient pas. */
        .row .stack,
        .soon-row .stack {
          flex-basis: 140px;
        }

        .status {
          align-items: flex-start;
        }

        .status .dot {
          margin-top: 5px;
        }

        .pair-actions {
          flex-wrap: wrap;
        }

        .pair-actions .btn {
          flex-basis: 130px;
          padding: 0 14px;
        }
      }
    `,
  ],
})
export class AthleteConnectorsPage {
  private readonly athlete = inject(AthleteService);
  private readonly toast = inject(ToastService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly soon = SOON;
  readonly busy = signal(false);

  readonly strava = load(() => this.athlete.stravaStatus$());

  /** Intervals.icu : la passerelle vers la montre. Masqué tant que l'API ne l'annonce pas disponible. */
  readonly watchBusy = signal(false);
  readonly intervals = load(() => this.athlete.intervalsStatus$());

  constructor() {
    // Retour de l'autorisation Intervals.icu : on confirme, puis on nettoie l'adresse.
    const outcome = this.route.snapshot.queryParamMap.get('intervals');
    if (outcome) {
      if (outcome === 'success') this.toast.success('Intervals.icu est relié : tes séances à venir partent sur ta montre.');
      else this.toast.error("La liaison avec Intervals.icu n'a pas abouti.");
      void this.router.navigate([], { relativeTo: this.route, queryParams: {}, replaceUrl: true });
    }
  }

  importLabel(since?: string) {
    return since ? `Import automatique actif · depuis le ${since}` : 'Import automatique actif';
  }

  connect() {
    if (this.busy()) return;
    this.busy.set(true);
    const returnTo = `${location.origin}/connecteurs`;
    this.athlete.stravaAuthUrl$(returnTo).subscribe({
      next: ({ authUrl }) => (location.href = authUrl),
      error: () => this.busy.set(false),
    });
  }

  intervalsLabel(link: { sessions: number; lastSyncAt: string | null }) {
    const count = link.sessions === 0 ? 'Aucune séance à venir' : link.sessions === 1 ? '1 séance envoyée' : `${link.sessions} séances envoyées`;
    if (!link.lastSyncAt) return count;
    const when = new Date(link.lastSyncAt).toLocaleString('fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
    return `${count} · dernier envoi le ${when}`;
  }

  connectIntervals() {
    if (this.watchBusy()) return;
    this.watchBusy.set(true);
    this.athlete.intervalsAuthUrl$(`${location.origin}/connecteurs`).subscribe({
      next: ({ authUrl }) => (location.href = authUrl),
      error: () => {
        this.watchBusy.set(false);
        this.toast.error("Impossible d'ouvrir Intervals.icu pour l'instant.");
      },
    });
  }

  syncIntervals() {
    if (this.watchBusy()) return;
    this.watchBusy.set(true);
    this.athlete.syncIntervals().subscribe({
      next: ({ total }) => {
        this.watchBusy.set(false);
        this.toast.success(total ? 'Séances envoyées à Intervals.icu. Synchronise ta montre pour les récupérer.' : 'Aucune séance à venir à envoyer.');
        this.intervals.reload(true);
      },
      error: () => {
        this.watchBusy.set(false);
        this.toast.error("L'envoi vers Intervals.icu n'a pas abouti.");
        this.intervals.reload(true);
      },
    });
  }

  disconnectIntervals() {
    if (this.watchBusy()) return;
    this.watchBusy.set(true);
    this.athlete.disconnectIntervals().subscribe({
      next: () => {
        this.watchBusy.set(false);
        this.toast.success('Intervals.icu est délié. Les séances à venir ont été retirées de ton calendrier Intervals.');
        this.intervals.reload(true);
      },
      error: () => {
        this.watchBusy.set(false);
        this.toast.error('La déliaison a échoué.');
      },
    });
  }

  disconnect() {
    if (this.busy()) return;
    this.busy.set(true);
    this.athlete.disconnectStrava().subscribe({
      next: () => {
        this.busy.set(false);
        this.strava.reload(true);
      },
      error: () => this.busy.set(false),
    });
  }
}

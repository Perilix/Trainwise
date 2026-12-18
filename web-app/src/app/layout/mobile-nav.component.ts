import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';

import { AuthService } from '../core/auth.service';
import { BadgesService } from '../core/badges.service';
import { IconComponent } from '../ui/icon.component';
import { LogoComponent } from '../ui/logo.component';

type TabItem = { label: string; icon: string; link: string; exact?: boolean; badge?: () => number };

/**
 * Navigation des petits écrans, reprise de l'app mobile (app/docs/design-system.md § 6.1 et 6.7) :
 * en-tête sans bandeau (avatar, logo centré, cloche) et barre d'onglets flottante en verre.
 * Affichée seulement sous le seuil mobile, où elle remplace la barre latérale.
 */
@Component({
  selector: 'tw-mobile-nav',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, RouterLinkActive, IconComponent, LogoComponent],
  template: `
    <header class="bar">
      <a class="glass round" [routerLink]="settingsLink()" aria-label="Mon profil">
        <span class="initials">{{ auth.initials() }}</span>
      </a>
      <a class="logo" [routerLink]="homeLink()" aria-label="Accueil">
        <tw-logo [height]="41" />
      </a>
      <a class="glass round" routerLink="/notifications" aria-label="Notifications">
        <tw-icon name="bell" [size]="22" [strokeWidth]="1.9" />
        @if (badges.unreadNotifications() > 0) {
          <span class="pin"></span>
        }
      </a>
    </header>

    <nav class="tabs glass" aria-label="Navigation principale">
      @for (item of tabs(); track item.link) {
        <a class="tab" [routerLink]="item.link" routerLinkActive="active" [routerLinkActiveOptions]="{ exact: !!item.exact }">
          <span class="icon">
            <tw-icon [name]="item.icon" [size]="24" />
            @if (item.badge && item.badge() > 0) {
              <span class="badge">{{ item.badge() > 99 ? '99+' : item.badge() }}</span>
            }
          </span>
          <span class="label">{{ item.label }}</span>
        </a>
      }
    </nav>
  `,
  styles: [
    `
      :host {
        display: none;
      }

      @media (max-width: 900px) {
        :host {
          display: block;
        }
      }

      /* Verre : voile de surface + flou, comme le repli de l'app hors iOS 26. */
      .glass {
        background: color-mix(in srgb, var(--surface) 72%, transparent);
        -webkit-backdrop-filter: blur(22px) saturate(1.6);
        backdrop-filter: blur(22px) saturate(1.6);
        border: 1px solid color-mix(in srgb, var(--border) 70%, transparent);
        box-shadow: 0 6px 24px rgba(5, 25, 35, 0.1);
      }

      .bar {
        height: 64px;
        padding: 0 var(--gutter);
        padding-top: env(safe-area-inset-top);
        box-sizing: content-box;
        display: flex;
        align-items: center;
        justify-content: space-between;
      }

      .round {
        position: relative;
        width: 44px;
        height: 44px;
        border-radius: var(--r-pill);
        display: flex;
        align-items: center;
        justify-content: center;
        color: var(--ink);
        box-shadow: none;
      }

      .initials {
        font-size: 15px;
        line-height: 20px;
        font-weight: 600;
      }

      .logo {
        display: flex;
        /* « Train » navy en clair, clair en sombre : c'est exactement --primary. */
        color: var(--primary);
      }

      .pin {
        position: absolute;
        top: 11px;
        right: 12px;
        width: 9px;
        height: 9px;
        border-radius: var(--r-pill);
        background: var(--danger);
      }

      .tabs {
        position: fixed;
        z-index: 40;
        left: var(--gutter);
        right: var(--gutter);
        bottom: max(16px, env(safe-area-inset-bottom));
        height: var(--tabbar-h);
        padding: 7px;
        border-radius: var(--r-pill);
        display: flex;
      }

      .tab {
        flex: 1;
        min-width: 0;
        border-radius: var(--r-pill);
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 3px;
        color: var(--text3);
        font-size: 11px;
        line-height: 14px;
        font-weight: 500;
      }

      /* Onglet actif : pastille beige et encre, jamais de bleu. */
      .tab.active {
        background: var(--subtle);
        color: var(--ink);
        font-weight: 700;
      }

      .icon {
        position: relative;
        display: flex;
      }

      .badge {
        position: absolute;
        top: -6px;
        right: -11px;
        min-width: 17px;
        height: 17px;
        padding: 0 4px;
        border-radius: 9px;
        background: var(--danger);
        color: #ffffff;
        font-size: 10px;
        line-height: 17px;
        font-weight: 600;
        text-align: center;
      }

      .label {
        max-width: 100%;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
    `,
  ],
})
export class MobileNavComponent {
  readonly auth = inject(AuthService);
  readonly badges = inject(BadgesService);

  // Mêmes onglets, dans le même ordre, que l'app mobile.
  private readonly athleteTabs: TabItem[] = [
    { label: 'Accueil', icon: 'home', link: '/accueil', exact: true },
    { label: 'Messages', icon: 'chat', link: '/messages', badge: () => this.badges.unreadMessages() },
    { label: 'Planning', icon: 'calendar', link: '/planning' },
    { label: 'Sorties', icon: 'run', link: '/sorties' },
  ];

  private readonly coachTabs: TabItem[] = [
    { label: 'Accueil', icon: 'home', link: '/coach', exact: true },
    { label: 'Bibliothèque', icon: 'folder', link: '/coach/bibliotheque' },
    { label: 'Stats', icon: 'chart', link: '/coach/stats' },
    { label: 'Messages', icon: 'chat', link: '/messages', badge: () => this.badges.unreadMessages() },
  ];

  readonly tabs = computed(() => (this.auth.isCoach() ? this.coachTabs : this.athleteTabs));
  readonly homeLink = computed(() => (this.auth.isCoach() ? '/coach' : '/accueil'));
  readonly settingsLink = computed(() => (this.auth.isCoach() ? '/coach/profil' : '/profil'));
}

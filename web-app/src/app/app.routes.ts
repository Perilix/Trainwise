import { Routes } from '@angular/router';

import { athleteGuard, authGuard, coachGuard, guestGuard, featureGuard, onboardingGuard, verifyEmailGuard } from './core/guards';
import { ShellComponent } from './layout/shell.component';

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'accueil' },

  // ---- Pages publiques, lisibles sans compte ----
  // Apple et Google exigent une politique de confidentialité et un point de
  // support joignables depuis une simple URL, sans connexion.
  {
    path: 'a-propos',
    loadComponent: () => import('./pages/public/about.page').then((m) => m.AboutPage),
  },
  { path: 'about', redirectTo: 'a-propos' },
  {
    path: 'support',
    loadComponent: () => import('./pages/public/support.page').then((m) => m.SupportPage),
  },
  {
    path: 'confidentialite',
    loadComponent: () => import('./pages/public/privacy.page').then((m) => m.PrivacyPage),
  },
  { path: 'privacy', redirectTo: 'confidentialite' },
  {
    path: 'contact',
    loadComponent: () => import('./pages/public/contact.page').then((m) => m.ContactPage),
  },
  // Lien des mails de prospection : la vidéo de présentation et le contact.
  {
    path: 'demo',
    loadComponent: () => import('./pages/public/demo.page').then((m) => m.DemoPage),
  },

  // ---- Écrans publics ----
  {
    path: 'connexion',
    canActivate: [guestGuard],
    loadComponent: () => import('./pages/auth/login.page').then((m) => m.LoginPage),
  },
  {
    path: 'inscription',
    canActivate: [guestGuard],
    loadComponent: () => import('./pages/auth/register.page').then((m) => m.RegisterPage),
  },
  {
    path: 'mot-de-passe-oublie',
    canActivate: [guestGuard],
    loadComponent: () => import('./pages/auth/forgot-password.page').then((m) => m.ForgotPasswordPage),
  },
  // Après une inscription par mot de passe : code à 6 chiffres reçu par mail, à saisir avant d'entrer.
  {
    path: 'verification-email',
    canActivate: [verifyEmailGuard],
    loadComponent: () => import('./pages/auth/verify-email.page').then((m) => m.VerifyEmailPage),
  },
  // Lien du mail de réinitialisation (l'API écrit cette adresse) ; sans garde : il doit marcher même connecté.
  {
    path: 'reset-password/:token',
    loadComponent: () => import('./pages/auth/reset-password.page').then((m) => m.ResetPasswordPage),
  },

  // Arrivée depuis le back-office (« Se connecter en tant que »), sans garde : elle remplace la session en cours.
  {
    path: 'impersonate',
    loadComponent: () => import('./pages/auth/impersonate.page').then((m) => m.ImpersonatePage),
  },

  // Mise en route de l'athlète à sa première connexion, en plein écran (sans la barre latérale).
  {
    path: 'bienvenue',
    canActivate: [onboardingGuard],
    loadComponent: () => import('./pages/athlete/onboarding.page').then((m) => m.OnboardingPage),
  },

  // ---- Application connectée ----
  {
    path: '',
    component: ShellComponent,
    canActivate: [authGuard],
    children: [
      // Athlète
      {
        path: 'accueil',
        canActivate: [athleteGuard],
        loadComponent: () => import('./pages/athlete/home.page').then((m) => m.AthleteHomePage),
      },
      {
        path: 'planning',
        canActivate: [athleteGuard],
        loadComponent: () => import('./pages/athlete/planning.page').then((m) => m.AthletePlanningPage),
      },
      {
        path: 'sorties',
        canActivate: [athleteGuard],
        loadComponent: () => import('./pages/athlete/runs.page').then((m) => m.AthleteRunsPage),
      },
      {
        path: 'sorties/nouvelle',
        canActivate: [athleteGuard],
        loadComponent: () => import('./pages/athlete/log-run.page').then((m) => m.LogRunPage),
      },
      {
        path: 'sorties/:id/deroule',
        canActivate: [athleteGuard],
        loadComponent: () => import('./pages/athlete/run-blocks.page').then((m) => m.AthleteRunBlocksPage),
      },
      {
        path: 'sorties/:id',
        canActivate: [athleteGuard],
        loadComponent: () => import('./pages/athlete/run-detail.page').then((m) => m.RunDetailPage),
      },
      {
        path: 'seance/:id',
        canActivate: [athleteGuard],
        loadComponent: () => import('./pages/athlete/session-detail.page').then((m) => m.SessionDetailPage),
      },
      {
        path: 'muscu/:id',
        canActivate: [athleteGuard],
        loadComponent: () => import('./pages/athlete/strength.page').then((m) => m.AthleteStrengthPage),
      },
      {
        path: 'muscu-realisee/:id',
        canActivate: [athleteGuard],
        loadComponent: () => import('./pages/athlete/strength-done.page').then((m) => m.AthleteStrengthDonePage),
      },
      {
        path: 'compte',
        canActivate: [athleteGuard],
        loadComponent: () => import('./pages/athlete/account.page').then((m) => m.AthleteAccountPage),
      },
      {
        path: 'mon-coach',
        canActivate: [athleteGuard],
        loadComponent: () => import('./pages/athlete/my-coach.page').then((m) => m.AthleteMyCoachPage),
      },
      {
        path: 'connecteurs',
        canActivate: [athleteGuard],
        loadComponent: () => import('./pages/athlete/connectors.page').then((m) => m.AthleteConnectorsPage),
      },
      {
        path: 'profil',
        canActivate: [athleteGuard],
        loadComponent: () => import('./pages/athlete/profile.page').then((m) => m.AthleteProfilePage),
      },

      // Coach
      {
        path: 'coach',
        canActivate: [coachGuard],
        loadComponent: () => import('./pages/coach/dashboard.page').then((m) => m.CoachDashboardPage),
      },
      {
        path: 'coach/profil',
        canActivate: [coachGuard],
        loadComponent: () => import('./pages/coach/profile.page').then((m) => m.CoachProfilePage),
      },
      {
        path: 'coach/abonnement',
        canActivate: [coachGuard],
        loadComponent: () => import('./pages/coach/billing.page').then((m) => m.CoachBillingPage),
      },
      {
        path: 'coach/stats',
        canActivate: [coachGuard],
        loadComponent: () => import('./pages/coach/stats.page').then((m) => m.CoachStatsPage),
      },
      {
        path: 'coach/bibliotheque',
        canActivate: [coachGuard],
        loadComponent: () => import('./pages/coach/library.page').then((m) => m.CoachLibraryPage),
      },
      {
        path: 'coach/bibliotheque/editeur',
        canActivate: [coachGuard],
        loadComponent: () => import('./pages/coach/session-editor.page').then((m) => m.CoachSessionEditorPage),
      },
      {
        path: 'coach/bibliotheque/editeur/:id',
        canActivate: [coachGuard],
        loadComponent: () => import('./pages/coach/session-editor.page').then((m) => m.CoachSessionEditorPage),
      },
      {
        path: 'coach/bibliotheque/velo',
        canActivate: [coachGuard],
        data: { sport: 'bike' },
        loadComponent: () => import('./pages/coach/endurance-editor.page').then((m) => m.CoachEnduranceEditorPage),
      },
      {
        path: 'coach/bibliotheque/velo/:id',
        canActivate: [coachGuard],
        data: { sport: 'bike' },
        loadComponent: () => import('./pages/coach/endurance-editor.page').then((m) => m.CoachEnduranceEditorPage),
      },
      {
        path: 'coach/bibliotheque/natation',
        canActivate: [coachGuard],
        data: { sport: 'swim' },
        loadComponent: () => import('./pages/coach/endurance-editor.page').then((m) => m.CoachEnduranceEditorPage),
      },
      {
        path: 'coach/bibliotheque/natation/:id',
        canActivate: [coachGuard],
        data: { sport: 'swim' },
        loadComponent: () => import('./pages/coach/endurance-editor.page').then((m) => m.CoachEnduranceEditorPage),
      },
      {
        path: 'coach/bibliotheque/muscu',
        canActivate: [coachGuard],
        loadComponent: () => import('./pages/coach/strength-editor.page').then((m) => m.CoachStrengthEditorPage),
      },
      {
        path: 'coach/bibliotheque/muscu/:id',
        canActivate: [coachGuard],
        loadComponent: () => import('./pages/coach/strength-editor.page').then((m) => m.CoachStrengthEditorPage),
      },
      {
        path: 'coach/prepas',
        canActivate: [coachGuard, featureGuard('prepas', '/coach/bibliotheque')],
        loadComponent: () => import('./pages/coach/prepas.page').then((m) => m.CoachPrepasPage),
      },
      {
        path: 'coach/prepas/nouvelle',
        canActivate: [coachGuard, featureGuard('prepas', '/coach/bibliotheque')],
        loadComponent: () => import('./pages/coach/prepa-editor.page').then((m) => m.CoachPrepaEditorPage),
      },
      {
        path: 'coach/prepas/:id',
        canActivate: [coachGuard, featureGuard('prepas', '/coach/bibliotheque')],
        loadComponent: () => import('./pages/coach/prepa-editor.page').then((m) => m.CoachPrepaEditorPage),
      },
      {
        path: 'coach/exercices',
        canActivate: [coachGuard],
        loadComponent: () => import('./pages/coach/exercises.page').then((m) => m.CoachExercisesPage),
      },
      {
        path: 'coach/athletes/:id',
        canActivate: [coachGuard],
        loadComponent: () => import('./pages/coach/athlete-detail.page').then((m) => m.CoachAthletePage),
      },
      {
        path: 'coach/athletes/:id/planning',
        canActivate: [coachGuard],
        loadComponent: () => import('./pages/coach/athlete-planning.page').then((m) => m.CoachAthletePlanningPage),
      },
      {
        path: 'coach/athletes/:id/seance/:planId',
        canActivate: [coachGuard],
        loadComponent: () => import('./pages/coach/athlete-planned.page').then((m) => m.CoachAthletePlannedPage),
      },
      {
        path: 'coach/athletes/:id/sortie/:runId',
        canActivate: [coachGuard],
        loadComponent: () => import('./pages/coach/athlete-session.page').then((m) => m.CoachAthleteSessionPage),
      },
      {
        path: 'coach/athletes/:id/muscu/:sessionId',
        canActivate: [coachGuard],
        loadComponent: () => import('./pages/coach/athlete-strength.page').then((m) => m.CoachAthleteStrengthPage),
      },

      // Écrans partagés par les deux rôles
      {
        path: 'messages',
        loadComponent: () => import('./pages/chat/messages.page').then((m) => m.MessagesPage),
      },
      {
        path: 'notifications',
        loadComponent: () => import('./pages/shared/notifications.page').then((m) => m.NotificationsPage),
      },
      {
        path: 'boutique',
        loadComponent: () => import('./pages/shared/shop.page').then((m) => m.ShopPage),
      },
    ],
  },

  { path: '**', redirectTo: 'accueil' },
];

// Modèles de vue de l'espace coach.
import type { Sport } from './athlete.types';
import type { ApiAthleteStatus, ApiPackageType, GroupColor } from '../core/api-types';

export type AthleteStatus = ApiAthleteStatus;
export type { GroupColor };
export type PackageType = ApiPackageType;

export type CoachAthleteRow = {
  id: string;
  name: string;
  initials: string;
  email: string;
  status: AthleteStatus;
  offer: string;
  subtitle: string;
  /** Niveau de course, affiché sous le nom dans le tableau du bureau. */
  level?: string;
  /** Prochaine compétition, colonne « Prochaine course » du tableau. */
  nextRace?: { name: string; meta: string };
};

/** Groupe d'athlètes du coach : une étiquette, pas un dossier. */
export type CoachGroup = {
  id: string;
  name: string;
  color: GroupColor;
  race?: { name: string; dateLabel?: string; countdown?: string };
  athletes: { id: string; name: string; initials: string }[];
};

export type CoachAthleteLite = { id: string; name: string; initials: string; vma?: number; ftp?: number; css?: number };

export type SubscriptionRequestRow = {
  id: string;
  athleteId: string;
  name: string;
  initials: string;
  offer: string;
  requestedLabel: string;
};

export type CoachHome = {
  stats: { athletes: number; pendingInvitations: number; sessionsThisWeek: number; sessionsTotal: number };
  requests: SubscriptionRequestRow[];
  athletes: CoachAthleteRow[];
};

export type AthleteFiche = {
  id: string;
  name: string;
  initials: string;
  sinceLabel?: string;
  status: AthleteStatus;
  trend: 'improving' | 'declining' | 'stable';
  statusSinceLabel?: string;
  lastActivityLabel: string;
  skippedCount: number;
  avgFeeling?: number;
  weeklyVolume: number;
  baselineWeeklyVolume: number;
  weeks: (AthleteStatus | null)[]; // 8 dernières semaines, la plus ancienne en premier
  physical: { heightCm?: number; weightKg?: number; vma?: number; fcMax?: number; ftp?: number; css?: number };
  /** Indices de course (0 à 6) du calcul d'allure du club. */
  raceIndexes?: import('../core/api-types').ApiRaceIndexes | null;
  running: { level?: string; frequency?: number; injuries?: string };
  competition?: { name: string; dateLabel: string; priority: 'A' | 'B' | 'C'; goal?: string };
  strength: { goal?: string; type?: string; frequency?: number };
  availability: { days: boolean[]; preferredTime?: string };
  activities: { id: string; sport: Sport; title: string; dateLabel: string; value: string; feeling?: number }[];
};

export type InviteOverview = {
  code: string | null;
  pending: { id: string; name: string; initials: string; sentLabel: string }[];
};

export type AthleteSearchRow = {
  id: string;
  name: string;
  initials: string;
  email?: string;
  state: 'available' | 'pending' | 'following' | 'taken';
};

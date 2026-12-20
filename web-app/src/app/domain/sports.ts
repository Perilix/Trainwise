import { SESSION_TYPE_LABELS } from './athlete.mappers';

export type SportKey = 'running' | 'strength' | 'bike' | 'swim';

/** Classe CSS qui pose la couleur du sport (`--s-soft`, `--s-ink` dans styles.scss). */
export const SPORT_CLASS: Record<SportKey, string> = { running: 'sport-run', strength: 'sport-str', bike: 'sport-bike', swim: 'sport-swim' };
export const SPORT_NAMES: Record<SportKey, string> = { running: 'Course', strength: 'Muscu', bike: 'Vélo', swim: 'Natation' };
export const SPORT_ICONS: Record<SportKey, string> = { running: 'run', strength: 'dumbbell', bike: 'bike', swim: 'swim' };
export const SPORT_FILTERS: { value: SportKey | 'all'; label: string }[] = [
  { value: 'all', label: 'Toutes' },
  { value: 'running', label: 'Course' },
  { value: 'strength', label: 'Muscu' },
  { value: 'bike', label: 'Vélo' },
  { value: 'swim', label: 'Natation' },
];

const QUALITY = ['fractionne', 'tempo', 'cotes', 'fartlek', 'hiit'];

/** Séance de qualité : sa carte est en couleur pleine, une séance facile en clair. */
export const isQuality = (sessionType: string | undefined) => QUALITY.includes(sessionType ?? '');

/** « Fractionné », « Tempo », « Sortie longue »… : ce qui distingue deux séances d'un même sport. */
export function subtypeLabel(sport: SportKey, sessionType: string | undefined): string {
  if (sport === 'bike' || sport === 'swim') return SPORT_NAMES[sport];
  const label = SESSION_TYPE_LABELS[sessionType ?? ''];
  if (!label) return SPORT_NAMES[sport];
  return sport === 'strength' ? label.replace(/^Renfo /, '').replace(/^./, (letter) => letter.toUpperCase()) : label;
}

/** Version courte pour une case de grille : « Longue », « Récup ». */
export function subtypeShort(sport: SportKey, sessionType: string | undefined): string {
  const short: Record<string, string> = { sortie_longue: 'Longue', recuperation: 'Récup', upper_body: 'Haut', lower_body: 'Bas', full_body: 'Complet' };
  return short[sessionType ?? ''] ?? subtypeLabel(sport, sessionType);
}

/** Couleurs proposées pour une prépa : les mêmes que pour un groupe (api/src/constants/weekTypes.js). */
export const PREPA_COLORS = [
  { value: 'rouge', label: 'Rouge' },
  { value: 'bleu', label: 'Bleu' },
  { value: 'vert', label: 'Vert' },
  { value: 'jaune', label: 'Jaune' },
  { value: 'orange', label: 'Orange' },
  { value: 'violet', label: 'Violet' },
  { value: 'rose', label: 'Rose' },
] as const;
export type PrepaColor = (typeof PREPA_COLORS)[number]['value'];

export const prepaColorClass = (color: string | null | undefined) => `prepa-c-${PREPA_COLORS.some((option) => option.value === color) ? color : 'bleu'}`;

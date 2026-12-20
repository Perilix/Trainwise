import type { ApiWeekType } from '@/lib/api-types';

/** Types de semaine, dans l'ordre du tableur du coach. `tone` : niveau de la rampe d'intensité (0 = neutre). */
export const WEEK_TYPES: { value: ApiWeekType; label: string; tone: 0 | 1 | 2 | 3 | 4 | 5 }[] = [
  { value: 'recuperation', label: 'Récupération', tone: 1 },
  { value: 'reprise', label: 'Reprise', tone: 2 },
  { value: 'montee_en_charge', label: 'Montée en charge', tone: 3 },
  { value: 'intensive', label: 'Intensive', tone: 4 },
  { value: 'cycle_vma', label: 'Cycle VMA', tone: 5 },
  { value: 'affutage', label: 'Affûtage', tone: 0 },
];

const BY_VALUE = new Map(WEEK_TYPES.map((type) => [type.value, type]));

export const weekTypeLabel = (type: ApiWeekType | null | undefined) => (type ? (BY_VALUE.get(type)?.label ?? type) : 'Sans type');
export const weekTypeTone = (type: ApiWeekType | null | undefined) => (type ? (BY_VALUE.get(type)?.tone ?? 0) : 0);

export const DAY_LABELS = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];
export const DAY_NAMES = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];

/** « #7B1E3A » + 0.1 → « rgba(123, 30, 58, 0.1) » : la teinte douce d'un espace. */
export function withAlpha(hex: string, alpha: number): string {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!match) return 'transparent';
  const [red, green, blue] = match.slice(1).map((part) => parseInt(part, 16));
  return `rgba(${red}, ${green}, ${blue}, ${alpha})`;
}

/** « Fatigué · semaine vécue : Reprise » : la forme du jour, telle que l'athlète l'a déclarée. */
export function contextLabel(context: { fatigue: number | null; weekType: ApiWeekType | null } | undefined): string {
  if (!context || (context.fatigue === null && !context.weekType)) return '';
  const fatigue = context.fatigue === null ? null : ({ '-2': 'Très fatigué', '-1': 'Fatigué', '0': 'Forme normale', '1': 'En forme', '2': 'Très en forme' }[String(context.fatigue)] ?? null);
  return [fatigue, context.weekType ? `semaine vécue : ${weekTypeLabel(context.weekType)}` : null].filter(Boolean).join(' · ');
}

// ---------- Couleurs : un sport, une prépa ----------

export type SportKey = 'running' | 'strength' | 'bike' | 'swim';
type Tint = { soft: string; ink: string };
type Scheme = 'light' | 'dark';

/** Une couleur par sport (cartes de séance type) : fond doux et encre, en clair et en sombre. */
const SPORT_TINTS: Record<Scheme, Record<SportKey, Tint>> = {
  light: {
    running: { soft: '#E2EFFA', ink: '#2F76AE' },
    strength: { soft: '#ECE8E1', ink: '#3F4A56' },
    bike: { soft: '#FAF0D8', ink: '#86660F' },
    swim: { soft: '#DDF1F0', ink: '#1F7672' },
  },
  dark: {
    running: { soft: '#12314A', ink: '#8CC4EE' },
    strength: { soft: '#232C35', ink: '#C3CCD6' },
    bike: { soft: '#3A2F10', ink: '#E9C766' },
    swim: { soft: '#0F3331', ink: '#7FD3CD' },
  },
};

export const sportTint = (sport: SportKey, scheme: Scheme) => SPORT_TINTS[scheme][sport];
export const SPORT_NAMES: Record<SportKey, string> = { running: 'Course', strength: 'Muscu', bike: 'Vélo', swim: 'Natation' };
export const SPORT_FILTERS: { value: SportKey | 'all'; label: string }[] = [
  { value: 'all', label: 'Toutes' },
  { value: 'running', label: 'Course' },
  { value: 'strength', label: 'Muscu' },
  { value: 'bike', label: 'Vélo' },
  { value: 'swim', label: 'Natation' },
];

const SUBTYPES: Record<string, string> = {
  endurance: 'Endurance', fractionne: 'Fractionné', tempo: 'Tempo', recuperation: 'Récupération', sortie_longue: 'Sortie longue', cotes: 'Côtes', fartlek: 'Fartlek',
  upper_body: 'Haut du corps', lower_body: 'Bas du corps', full_body: 'Corps complet', push: 'Poussée', pull: 'Tirage', legs: 'Jambes', core: 'Gainage', hiit: 'HIIT',
};

/** « Fractionné », « Tempo », « Sortie longue »… : ce qui distingue deux séances d'un même sport. */
export const subtypeLabel = (sport: SportKey, sessionType: string | undefined) => (sport === 'bike' || sport === 'swim' ? SPORT_NAMES[sport] : (SUBTYPES[sessionType ?? ''] ?? SPORT_NAMES[sport]));

/** Séance de qualité : sa carte est en couleur pleine, une séance facile en clair. */
export const isQuality = (sessionType: string | undefined) => ['fractionne', 'tempo', 'cotes', 'fartlek', 'hiit'].includes(sessionType ?? '');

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

const PREPA_TINTS: Record<Scheme, Record<string, Tint>> = {
  light: {
    // Mêmes teintes que les groupes (features/coach/group-colors.ts).
    rouge: { soft: '#FBE4E2', ink: '#B4463D' },
    bleu: { soft: '#E2EFFA', ink: '#2F76AE' },
    vert: { soft: '#E4F1E6', ink: '#41815A' },
    jaune: { soft: '#FAF0D8', ink: '#96731C' },
    orange: { soft: '#FBE8D8', ink: '#B4662F' },
    violet: { soft: '#EDE6F8', ink: '#6F52A8' },
    rose: { soft: '#FAE4EE', ink: '#AE5081' },
  },
  dark: {
    bleu: { soft: '#12314A', ink: '#8CC4EE' },
    orange: { soft: '#3B2413', ink: '#F0A877' },
    rose: { soft: '#3A1C2B', ink: '#F0A3C6' },
    jaune: { soft: '#3A2F10', ink: '#E9C766' },
    rouge: { soft: '#3B1C1A', ink: '#F29D95' },
    vert: { soft: '#16321F', ink: '#8FD3A6' },
    violet: { soft: '#2A2140', ink: '#C3ADF0' },
  },
};

export const prepaTint = (color: string | null | undefined, scheme: Scheme) => PREPA_TINTS[scheme][color ?? 'bleu'] ?? PREPA_TINTS[scheme].bleu;
export const prepaColorLabel = (color: string | null | undefined) => PREPA_COLORS.find((option) => option.value === color)?.label ?? 'Bleu';

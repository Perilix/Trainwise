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

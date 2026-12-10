import type { ApiPrepa, ApiPrepaTemplate, ApiWeekType } from '../core/api-types';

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

/** « 8 km », « 45 min », ou rien si la séance type ne dit ni l'un ni l'autre. */
export function templateMeta(template: ApiPrepaTemplate): string {
  if (template.targetDistance) return `${String(template.targetDistance).replace('.', ',')} km`;
  if (template.targetDuration) {
    const hours = Math.floor(template.targetDuration / 60);
    const minutes = Math.round(template.targetDuration % 60);
    return hours ? `${hours} h${minutes ? ` ${String(minutes).padStart(2, '0')}` : ''}` : `${minutes} min`;
  }
  return '';
}

export const sessionCount = (prepa: ApiPrepa) => prepa.weeks.reduce((sum, week) => sum + week.sessions.length, 0);

/** Kilomètres de course prévus dans la semaine (les séances sans distance ne comptent pas). */
export const weekKm = (week: ApiPrepa['weeks'][number]) =>
  Math.round(week.sessions.reduce((sum, session) => sum + (session.template?.sport === 'running' ? (session.template.targetDistance ?? 0) : 0), 0));

export function prepaSummary(prepa: ApiPrepa): string {
  const weeks = prepa.weeks.length;
  const sessions = sessionCount(prepa);
  return `${weeks} semaine${weeks > 1 ? 's' : ''} · ${sessions} séance${sessions > 1 ? 's' : ''}`;
}

/** Le lundi de la semaine d'un jour « AAAA-MM-JJ », au même format. */
export function mondayOf(isoDay: string): string {
  const [year, month, day] = isoDay.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  date.setDate(date.getDate() - ((date.getDay() + 6) % 7));
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** « Fatigué · semaine vécue : Reprise » : la forme du jour, telle que l'athlète l'a déclarée. */
export function contextLabel(context: { fatigue: number | null; weekType: ApiWeekType | null } | undefined): string {
  if (!context || (context.fatigue === null && !context.weekType)) return '';
  const fatigue = context.fatigue === null ? null : ({ '-2': 'Très fatigué', '-1': 'Fatigué', '0': 'Forme normale', '1': 'En forme', '2': 'Très en forme' }[String(context.fatigue)] ?? null);
  return [fatigue, context.weekType ? `semaine vécue : ${weekTypeLabel(context.weekType)}` : null].filter(Boolean).join(' · ');
}

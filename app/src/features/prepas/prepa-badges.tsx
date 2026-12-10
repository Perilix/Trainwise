import { StyleSheet, View } from 'react-native';

import { Text } from '@/components/ui';
import type { PrepaMark } from '@/features/athlete/types';
import type { ApiWeekType } from '@/lib/api-types';
import { useTheme } from '@/theme/theme-provider';
import { radius } from '@/theme/tokens';

import { useSpace } from '@/features/auth/session';

import { contextLabel, prepaTint, weekTypeLabel, weekTypeTone, withAlpha } from './prepas';

/**
 * Forme et type de semaine déclarés par l'athlète avant sa séance, en lecture
 * seule. Fonctionnalité de l'espace club : la carte prend sa couleur.
 */
export function DeclaredForm({ context, done }: { context: { fatigue: number | null; weekType: ApiWeekType | null } | null | undefined; done?: boolean }) {
  const { colors } = useTheme();
  const { color } = useSpace();
  const label = contextLabel(context ?? undefined);
  if (!context || !label) return null;
  const tint = color ?? colors.primary;
  const eased = context.fatigue === -2 ? 4 : context.fatigue === -1 ? 2 : 0;

  return (
    <View style={[styles.declared, { backgroundColor: withAlpha(tint, 0.09), borderColor: withAlpha(tint, 0.26) }]}>
      <Text variant="overline" style={{ color: tint }}>
        {done ? 'Forme déclarée avant la séance' : 'Forme déclarée'}
      </Text>
      <Text variant="h3">{label[0].toUpperCase() + label.slice(1)}</Text>
      {eased ? <Text variant="small">Allures allégées de {eased} % de sa VMA sur les blocs principaux{done ? ' : le prévu en tient compte' : ''}.</Text> : null}
    </View>
  );
}

/** Lettre d'une prépa (A, B…) : ce qui distingue deux prépas menées en parallèle. */
export function PrepaLetter({ label, size = 22, color }: { label: string; size?: number; color?: string }) {
  const { scheme } = useTheme();
  const tint = prepaTint(color, scheme);
  return (
    <View style={[styles.letter, { width: size, height: size, borderRadius: size / 3.2, backgroundColor: tint.ink }]}>
      <Text variant="caption" style={{ color: tint.soft, fontSize: size * 0.55, lineHeight: size, fontWeight: '700' }}>
        {label}
      </Text>
    </View>
  );
}

/** Type de semaine : une pastille de la rampe d'intensité, toujours avec son libellé. */
export function WeekTypeChip({ type }: { type: ApiWeekType | null | undefined }) {
  const { colors, ramp } = useTheme();
  const tone = weekTypeTone(type);
  return (
    <View style={[styles.weekType, { borderColor: colors.borderStrong, backgroundColor: colors.surface }]}>
      <View style={[styles.swatch, tone ? { backgroundColor: ramp[tone - 1] } : { backgroundColor: colors.subtle, borderWidth: 1, borderColor: colors.borderStrong }]} />
      <Text variant="caption" color="ink" numberOfLines={1}>
        {weekTypeLabel(type)}
      </Text>
    </View>
  );
}

/** « A · Prépa 10 km · S3 » suivi du type de semaine : l'en-tête d'une séance issue d'une prépa. */
export function PrepaTag({ prepa }: { prepa: PrepaMark }) {
  return (
    <View style={styles.tag} accessible accessibilityLabel={`Prépa ${prepa.label}, ${prepa.name}${prepa.week ? `, semaine ${prepa.week}` : ''}`}>
      <PrepaLetter label={prepa.label} color={prepa.color} />
      <Text variant="caption" color="ink" numberOfLines={1} style={styles.tagName}>
        {prepa.name}
        {prepa.week ? ` · S${prepa.week}` : ''}
      </Text>
      {prepa.weekType ? <WeekTypeChip type={prepa.weekType} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  declared: { gap: 2, paddingHorizontal: 16, paddingVertical: 14, borderRadius: radius.lg, borderWidth: 1 },
  letter: { alignItems: 'center', justifyContent: 'center' },
  weekType: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 24, paddingLeft: 8, paddingRight: 10, borderRadius: radius.pill, borderWidth: 1 },
  swatch: { width: 10, height: 10, borderRadius: 3 },
  tag: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  tagName: { flexShrink: 1 },
});

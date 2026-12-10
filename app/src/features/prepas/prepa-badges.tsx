import { StyleSheet, View } from 'react-native';

import { Text } from '@/components/ui';
import type { PrepaMark } from '@/features/athlete/types';
import type { ApiWeekType } from '@/lib/api-types';
import { useTheme } from '@/theme/theme-provider';
import { radius } from '@/theme/tokens';

import { prepaTint, weekTypeLabel, weekTypeTone } from './prepas';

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
  letter: { alignItems: 'center', justifyContent: 'center' },
  weekType: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 24, paddingLeft: 8, paddingRight: 10, borderRadius: radius.pill, borderWidth: 1 },
  swatch: { width: 10, height: 10, borderRadius: 3 },
  tag: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  tagName: { flexShrink: 1 },
});

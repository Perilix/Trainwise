import { Pressable, StyleSheet, View } from 'react-native';

import { ChoicePill, Text } from '@/components/ui';
import { useSpace } from '@/features/auth/session';
import { WEEK_TYPES, weekTypeLabel, withAlpha } from '@/features/prepas/prepas';
import type { ApiWeekType } from '@/lib/api-types';
import { useTheme } from '@/theme/theme-provider';
import { radius } from '@/theme/tokens';

/** Les cinq niveaux de forme du coach : du « − − » (très fatigué) au « + + » (très en forme). */
const LEVELS: { value: number; sign: string; label: string }[] = [
  { value: -2, sign: '− −', label: 'Très fatigué' },
  { value: -1, sign: '−', label: 'Fatigué' },
  { value: 0, sign: '0', label: 'Normal' },
  { value: 1, sign: '+', label: 'En forme' },
  { value: 2, sign: '+ +', label: 'Très en forme' },
];

export type DayFormValue = { fatigue: number | null; weekType: ApiWeekType | null };

type Props = {
  value: DayFormValue;
  /** Type de semaine prévu par le coach : celui que « Comme prévu » sous-entend. */
  plannedWeekType?: ApiWeekType | null;
  coachName?: string;
  disabled?: boolean;
  onChange: (value: DayFormValue) => void;
};

const noteFor = (value: DayFormValue, who: string) => {
  if (value.fatigue === null && !value.weekType) return `Dis comment tu te sens : tes allures s’ajustent et ${who} voit ta réponse.`;
  if (value.fatigue === -2) return `Allures allégées de 4 % de ta VMA sur les blocs principaux. ${who} voit ta réponse.`;
  if (value.fatigue === -1) return `Allures allégées de 2 % de ta VMA sur les blocs principaux. ${who} voit ta réponse.`;
  return `Allures du coach conservées. ${who} voit ta réponse.`;
};

/**
 * Forme du jour : l'athlète dit comment il se sent et quel type de semaine il
 * vit. Fonctionnalité d'espace, teintée de sa couleur.
 */
export function DayForm({ value, plannedWeekType, coachName = 'ton coach', disabled, onChange }: Props) {
  const { colors } = useTheme();
  const { color } = useSpace();
  const tint = color ?? colors.primary;

  return (
    <View style={[styles.card, { backgroundColor: withAlpha(tint, 0.08), borderColor: withAlpha(tint, 0.26) }, disabled && styles.disabled]}>
      <Text variant="sectionTitle">Ta forme aujourd’hui</Text>

      <View accessibilityRole="radiogroup" accessibilityLabel="Ta forme aujourd’hui" style={styles.levels}>
        {LEVELS.map((level) => {
          const on = value.fatigue === level.value;
          return (
            <Pressable
              key={level.value}
              accessibilityRole="radio"
              accessibilityState={{ checked: on, disabled }}
              accessibilityLabel={level.label}
              disabled={disabled}
              onPress={() => onChange({ ...value, fatigue: level.value })}
              style={[styles.level, { backgroundColor: on ? tint : colors.surface, borderColor: on ? tint : colors.borderStrong }]}>
              <Text variant="h3" style={{ color: on ? '#FFFFFF' : colors.ink }}>
                {level.sign}
              </Text>
              <Text variant="caption" numberOfLines={2} style={[styles.levelLabel, { color: on ? '#FFFFFF' : colors.text2 }]}>
                {level.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <View style={styles.week}>
        <Text variant="caption">Ta semaine, en vrai</Text>
        <View accessibilityRole="radiogroup" accessibilityLabel="Ta semaine, en vrai" style={styles.pills}>
          <ChoicePill
            role="radio"
            label={plannedWeekType ? `Comme prévu (${weekTypeLabel(plannedWeekType)})` : 'Comme prévu'}
            selected={!value.weekType}
            onPress={() => !disabled && onChange({ ...value, weekType: null })}
          />
          {WEEK_TYPES.map((type) => (
            <ChoicePill key={type.value} role="radio" label={type.label} selected={value.weekType === type.value} onPress={() => !disabled && onChange({ ...value, weekType: type.value })} />
          ))}
        </View>
      </View>

      <Text variant="small" color="ink">
        {noteFor(value, coachName)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: 12, padding: 16, borderRadius: radius.xl, borderWidth: 1 },
  disabled: { opacity: 0.7 },
  levels: { flexDirection: 'row', gap: 6 },
  level: { flex: 1, minHeight: 68, alignItems: 'center', justifyContent: 'center', gap: 2, paddingHorizontal: 2, borderRadius: radius.md, borderWidth: 1 },
  levelLabel: { fontSize: 10.5, lineHeight: 13, textAlign: 'center' },
  week: { gap: 6 },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
});

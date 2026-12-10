import { StyleSheet, View } from 'react-native';

import type { ApiPrepa } from '@/lib/api-types';
import { useTheme } from '@/theme/theme-provider';

import { weekTypeTone } from './prepas';

/** Une barre par semaine, teintée selon son type : la forme de la prépa d'un coup d'œil. */
export function PrepaStrip({ weeks }: { weeks: ApiPrepa['weeks'] }) {
  const { colors, ramp } = useTheme();
  return (
    <View style={styles.strip} accessible={false} importantForAccessibility="no-hide-descendants">
      {weeks.map((week, index) => {
        const tone = weekTypeTone(week.type);
        return <View key={index} style={[styles.segment, tone ? { backgroundColor: ramp[tone - 1] } : { backgroundColor: colors.subtle, borderWidth: 1, borderColor: colors.borderStrong }]} />;
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  strip: { flexDirection: 'row', gap: 3 },
  segment: { flex: 1, height: 8, borderRadius: 3 },
});

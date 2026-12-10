import { StyleSheet, View } from 'react-native';

import { Icon, Text, WorkoutProfile, type IconName } from '@/components/ui';
import type { Segment } from '@/lib/sessions';
import { useTheme } from '@/theme/theme-provider';
import { radius } from '@/theme/tokens';

import { isQuality, sportTint, subtypeLabel, type SportKey } from './prepas';

const SPORT_ICONS: Record<SportKey, IconName> = { running: 'route', strength: 'dumbbell', bike: 'bike', swim: 'swim' };

/** Tuile à la couleur du sport : claire pour une séance facile, pleine pour une séance de qualité. */
export function SportTile({ sport, sessionType, size = 36 }: { sport: SportKey; sessionType?: string; size?: number }) {
  const { scheme, colors } = useTheme();
  const tint = sportTint(sport, scheme);
  const quality = isQuality(sessionType);
  return (
    <View style={[styles.tile, { width: size, height: size, backgroundColor: quality ? tint.ink : tint.soft }]}>
      <Icon name={SPORT_ICONS[sport]} size={size * 0.52} color={quality ? colors.surface : tint.ink} strokeWidth={1.9} />
    </View>
  );
}

/** Étiquette du sous-type (Fractionné, Tempo…), à la couleur du sport. */
export function SubtypeChip({ sport, sessionType }: { sport: SportKey; sessionType?: string }) {
  const { scheme, colors } = useTheme();
  const tint = sportTint(sport, scheme);
  const quality = isQuality(sessionType);
  return (
    <View style={[styles.chip, { backgroundColor: quality ? tint.ink : tint.soft }]}>
      <Text variant="caption" numberOfLines={1} style={{ color: quality ? colors.surface : tint.ink, fontSize: 11, fontWeight: '600' }}>
        {subtypeLabel(sport, sessionType)}
      </Text>
    </View>
  );
}

type Props = {
  name: string;
  sport: SportKey;
  sessionType?: string;
  meta?: string;
  segments?: readonly Segment[];
  /** Largeur disponible pour le profil de la séance. */
  profileWidth?: number;
};

/**
 * Une séance type, reconnaissable d'un coup d'œil : la couleur et l'icône du
 * sport, le sous-type écrit, et le profil de la séance.
 */
export function SessionTypeCard({ name, sport, sessionType, meta, segments, profileWidth }: Props) {
  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <SportTile sport={sport} sessionType={sessionType} />
        <View style={styles.texts}>
          <Text variant="h3" numberOfLines={1}>
            {name}
          </Text>
          <View style={styles.meta}>
            <SubtypeChip sport={sport} sessionType={sessionType} />
            {meta ? (
              <Text variant="small" numberOfLines={1} style={styles.flex}>
                {meta}
              </Text>
            ) : null}
          </View>
        </View>
      </View>
      {segments?.length && profileWidth ? <WorkoutProfile segments={segments} width={profileWidth} height={18} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  tile: { borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
  chip: { height: 20, paddingHorizontal: 8, borderRadius: radius.pill, justifyContent: 'center' },
  card: { gap: 8 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  texts: { flex: 1, gap: 3 },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 6 },
});

import { useFocusEffect, useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { BackBar, Button, Card, Icon, Screen, Section, StateView, Text } from '@/components/ui';
import { prepaTint } from '@/features/prepas/prepas';
import { useTheme } from '@/theme/theme-provider';
import { radius } from '@/theme/tokens';
import { prepaSummary, usePrepas } from '@/features/prepas/queries';
import { PrepaStrip } from '@/features/prepas/week-strip';

/** Bibliothèque de prépas du coach : des plans sur plusieurs semaines, à programmer d'un coup. */
export default function PrepasScreen() {
  const router = useRouter();
  const { data, loading, error, refetch } = usePrepas();
  const { scheme } = useTheme();

  // Une prépa peut avoir été créée ou modifiée depuis le web entre deux visites.
  useFocusEffect(refetch);

  return (
    <Screen>
      <BackBar title="Prépas" right={<Button label="Nouvelle" icon="plus" size="sm" onPress={() => router.push('/pro/prepas/editeur')} />} />

      <Section style={styles.intro}>
        <Text variant="body2">Vos plans sur plusieurs semaines, à programmer d’un coup dans le planning d’un athlète.</Text>
      </Section>

      {data ? (
        data.length ? (
          <Section style={styles.list}>
            {data.map((prepa) => (
              <Card key={prepa._id} onPress={() => router.push({ pathname: '/pro/prepas/[id]', params: { id: prepa._id } })} accessibilityLabel={`${prepa.name}, ${prepaSummary(prepa)}`}>
                <View style={styles.row}>
                  {/* Même repère que la carte d'un groupe : tuile pastel, pictogramme à l'encre. */}
                  <View style={[styles.tile, { backgroundColor: prepaTint(prepa.color, scheme).soft }]}>
                    <Icon name="calendar" size={20} color={prepaTint(prepa.color, scheme).ink} />
                  </View>
                  <View style={styles.card}>
                    <Text variant="h3" numberOfLines={1}>
                      {prepa.name}
                    </Text>
                    <Text variant="small">{prepaSummary(prepa)}</Text>
                    {prepa.weeks.length ? <PrepaStrip weeks={prepa.weeks} /> : null}
                  </View>
                </View>
              </Card>
            ))}
          </Section>
        ) : (
          <Section>
            <Card>
              <Text variant="body2">Aucune prépa pour l’instant. Créez la première avec « Nouvelle ».</Text>
            </Card>
          </Section>
        )
      ) : (
        <StateView loading={loading} error={error} onRetry={refetch} />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  intro: { paddingBottom: 14 },
  list: { gap: 10 },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  tile: { width: 40, height: 40, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  card: { flex: 1, minWidth: 0, gap: 6 },
});

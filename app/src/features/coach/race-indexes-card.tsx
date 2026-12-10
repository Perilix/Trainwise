import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Card, Chip, FormError, IconButton, Text } from '@/components/ui';
import type { ApiRaceIndexes } from '@/lib/api-types';
import { useTheme } from '@/theme/theme-provider';

const DISTANCES: { key: keyof ApiRaceIndexes; label: string }[] = [
  { key: 'k5', label: '5 km' },
  { key: 'k10', label: '10 km' },
  { key: 'half', label: 'Semi' },
  { key: 'marathon', label: 'Marathon' },
];

type Props = {
  indexes?: ApiRaceIndexes | null;
  onSave: (indexes: Required<ApiRaceIndexes>) => Promise<void>;
};

/**
 * Indices de course d'un athlète, de 0 à 6, posés par le coach. Ils servent au
 * calcul d'allure du club pour les blocs en indice « Course ».
 */
export function RaceIndexesCard({ indexes, onSave }: Props) {
  const { colors } = useTheme();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const current = (key: keyof ApiRaceIndexes) => indexes?.[key] ?? null;

  const change = async (key: keyof ApiRaceIndexes, next: number | null) => {
    setSaving(true);
    setError(null);
    try {
      await onSave({ k5: current('k5'), k10: current('k10'), half: current('half'), marathon: current('marathon'), [key]: next } as Required<ApiRaceIndexes>);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Enregistrement impossible.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card style={styles.card}>
      <View style={styles.head}>
        <Text variant="sectionTitle">Indices de course</Text>
        <Chip label="Calcul du club" tone="neutral" />
      </View>
      <Text variant="small">De 0 à 6, par distance. Ils règlent l’allure des blocs en indice « Course ».</Text>
      {DISTANCES.map((distance, index) => {
        const value = current(distance.key);
        return (
          <View key={distance.key} style={[styles.row, index > 0 && { borderTopWidth: 1, borderTopColor: colors.border }]}>
            <Text variant="h3" style={styles.flex}>
              {distance.label}
            </Text>
            <IconButton
              icon="minus"
              size={40}
              bordered
              accessibilityLabel={`Baisser l’indice ${distance.label}`}
              onPress={saving ? undefined : () => change(distance.key, value === null || value <= 0 ? null : value - 1)}
            />
            <Text variant="stat" tabular style={styles.value} accessibilityLabel={`Indice ${distance.label} : ${value ?? 'non défini'}`}>
              {value ?? '—'}
            </Text>
            <IconButton
              icon="plus"
              size={40}
              bordered
              accessibilityLabel={`Monter l’indice ${distance.label}`}
              onPress={saving ? undefined : () => change(distance.key, value === null ? 0 : Math.min(6, value + 1))}
            />
          </View>
        );
      })}
      <FormError message={error} />
    </Card>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  card: { gap: 6 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 },
  value: { width: 28, textAlign: 'center' },
});

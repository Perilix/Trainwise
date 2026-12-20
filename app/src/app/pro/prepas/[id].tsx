import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';

import { BackBar, Button, Card, Screen, Section, Stat, StateView, Text, useToast } from '@/components/ui';
import { tintOf } from '@/features/coach/group-colors';
import { WeekTypeChip } from '@/features/prepas/prepa-badges';
import { DAY_LABELS, prepaColorLabel } from '@/features/prepas/prepas';
import { SportTile } from '@/features/prepas/session-type-card';
import { prepaSummary, sessionCount, templateMeta, usePrepa, usePrepaActions } from '@/features/prepas/queries';
import type { GroupColor } from '@/lib/api-types';
import { useTheme } from '@/theme/theme-provider';
import { layout } from '@/theme/tokens';

/** Une prépa, semaine par semaine, avec ses actions : programmer, modifier, dupliquer, supprimer. */
export default function PrepaScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { colors } = useTheme();
  const toast = useToast();
  const { data: prepa, loading, error, refetch } = usePrepa(id);
  const { duplicatePrepa, deletePrepa } = usePrepaActions();
  const [busy, setBusy] = useState(false);

  useFocusEffect(refetch);

  const run = async (action: () => Promise<unknown>, done: string, failed: string) => {
    setBusy(true);
    try {
      await action();
      toast.success(done);
      router.back();
    } catch (reason) {
      toast.error(reason instanceof Error ? reason.message : failed);
      setBusy(false);
    }
  };

  const confirmDelete = () =>
    Alert.alert('Supprimer cette prépa ?', 'Elle disparaît de votre bibliothèque. Les séances déjà programmées chez vos athlètes restent dans leur planning.', [
      { text: 'Annuler', style: 'cancel' },
      { text: 'Supprimer', style: 'destructive', onPress: () => run(() => deletePrepa(id), 'Prépa supprimée', 'Suppression impossible.') },
    ]);

  const count = prepa ? sessionCount(prepa) : 0;

  return (
    <Screen
      footer={
        prepa ? (
          <View style={styles.footer}>
            <Button label="Programmer" icon="calendar" fullWidth disabled={!count || busy} onPress={() => router.push({ pathname: '/pro/prepas/programmer', params: { id } })} />
          </View>
        ) : null
      }>
      <BackBar title="Prépa" />

      {prepa ? (
        <>
          <Section style={styles.head}>
            <Text variant="h1">{prepa.name}</Text>
            {prepa.description ? <Text variant="body2">{prepa.description}</Text> : null}
            <View style={styles.colorRow}>
              <Text variant="small">Couleur chez l’athlète</Text>
              <View
                accessibilityRole="image"
                accessibilityLabel={prepaColorLabel(prepa.color)}
                style={[styles.colorDot, { backgroundColor: tintOf(prepa.color as GroupColor).soft, borderColor: tintOf(prepa.color as GroupColor).ink }]}
              />
            </View>
            <Card style={styles.stats}>
              <Stat label="Durée" value={String(prepa.weeks.length)} unit="sem." style={styles.flex} />
              <Stat label="Séances" value={String(count)} style={styles.flex} />
              <Stat label="Programmée" value={String(prepa.usageCount)} unit="fois" style={styles.flex} />
            </Card>
            <View style={styles.actions}>
              <Button label="Modifier" icon="pen" variant="secondary" size="sm" disabled={busy} onPress={() => router.push({ pathname: '/pro/prepas/editeur', params: { id } })} />
              <Button label="Dupliquer" icon="copy" variant="secondary" size="sm" disabled={busy} onPress={() => run(() => duplicatePrepa(id), 'Prépa dupliquée', 'Duplication impossible.')} />
              <Button label="Supprimer" icon="trash" variant="danger" size="sm" disabled={busy} onPress={confirmDelete} />
            </View>
          </Section>

          <Section style={styles.weeks}>
            {prepa.weeks.map((week, index) => (
              <Card key={index} padding={0}>
                <View style={styles.weekHead}>
                  <Text variant="h3">Semaine {index + 1}</Text>
                  <WeekTypeChip type={week.type} />
                </View>
                {week.sessions.length ? (
                  week.sessions.map((session, row) => (
                    <View key={`${session.day}-${row}`} style={[styles.session, { borderTopColor: colors.border }]}>
                      <Text variant="overline" style={styles.day}>
                        {DAY_LABELS[session.day]}
                      </Text>
                      {session.template ? <SportTile sport={session.template.sport} sessionType={session.template.sessionType} size={32} /> : null}
                      <View style={styles.flex}>
                        <Text variant="h3" numberOfLines={1}>
                          {session.template?.name ?? 'Séance supprimée de la bibliothèque'}
                        </Text>
                        {session.template && templateMeta(session.template) ? <Text variant="small">{templateMeta(session.template)}</Text> : null}
                      </View>
                    </View>
                  ))
                ) : (
                  <View style={[styles.session, { borderTopColor: colors.border }]}>
                    <Text variant="small">Aucune séance cette semaine.</Text>
                  </View>
                )}
              </Card>
            ))}
            {!prepa.weeks.length ? (
              <Card>
                <Text variant="body2">Cette prépa n’a pas encore de semaine. {prepaSummary(prepa)}.</Text>
              </Card>
            ) : null}
          </Section>
        </>
      ) : (
        <StateView loading={loading} error={error} onRetry={refetch} />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  head: { gap: 8, paddingBottom: 16 },
  colorRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  colorDot: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5 },
  stats: { flexDirection: 'row', gap: 8, marginTop: 4 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  weeks: { gap: 10 },
  weekHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: 14 },
  session: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 10, borderTopWidth: 1 },
  day: { width: 32 },
  footer: { paddingHorizontal: layout.gutter, paddingTop: 12, paddingBottom: 8 },
});

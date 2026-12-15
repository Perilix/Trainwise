import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Icon, Text } from '@/components/ui';
import type { PlannedSession } from '@/features/athlete/types';
import { formatDayShort } from '@/lib/format';
import { useTheme } from '@/theme/theme-provider';
import { radius } from '@/theme/tokens';

type Props = {
  /** Séances choisies, triées par date. */
  sessions: PlannedSession[];
  /** Prénom de l'athlète, pour la confirmation. */
  athlete?: string;
  busy: boolean;
  onRemove: (session: PlannedSession) => void;
  onConfirm: () => Promise<void>;
};

const shortDay = (isoDay: string) => formatDayShort(isoDay).toLowerCase();

/** Barre du mode suppression : la file des séances choisies, le bouton, puis la confirmation. */
export function DeleteSessionsFooter({ sessions, athlete, busy, onRemove, onConfirm }: Props) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [asking, setAsking] = useState(false);

  const many = sessions.length > 1;
  const count = `${sessions.length} séance${many ? 's' : ''}`;
  const first = sessions.length ? shortDay(sessions[0].date) : '';
  const last = sessions.length ? shortDay(sessions[sessions.length - 1].date) : '';
  const close = () => {
    if (!busy) setAsking(false);
  };

  return (
    <View style={styles.footer}>
      {sessions.length ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.queue} style={styles.queueBox}>
          {sessions.map((session) => (
            <Pressable
              key={session.id}
              accessibilityRole="button"
              accessibilityLabel={`Retirer ${session.title} de la sélection`}
              disabled={busy}
              onPress={() => onRemove(session)}
              style={[styles.pill, { backgroundColor: colors.dangerSoft }]}>
              <Text variant="caption" numberOfLines={1} style={[styles.pillLabel, { color: colors.danger }]}>
                {shortDay(session.date)} · {session.title}
              </Text>
              <Icon name="x" size={14} color={colors.danger} strokeWidth={2} />
            </Pressable>
          ))}
        </ScrollView>
      ) : (
        <Text variant="body2" style={styles.hint}>
          Touchez les jours à vider dans le calendrier.
        </Text>
      )}
      <Button label={sessions.length ? `Supprimer ${count}` : 'Supprimer'} icon="trash" variant="delete" fullWidth disabled={!sessions.length || busy} onPress={() => setAsking(true)} />

      <Modal visible={asking} transparent animationType="fade" statusBarTranslucent onRequestClose={close}>
        <View style={styles.scrim}>
          <Pressable style={StyleSheet.absoluteFill} accessibilityLabel="Revenir à la sélection" onPress={close} />
          <View accessibilityViewIsModal style={[styles.sheet, { backgroundColor: colors.surface, paddingBottom: insets.bottom + 20 }]}>
            <Text variant="h1">Supprimer {count} ?</Text>
            <Text variant="h3">{first === last ? `Le ${first}` : `Du ${first} au ${last}`}</Text>
            <Text variant="body2" style={styles.warning}>
              {many ? 'Elles disparaîtront' : 'Elle disparaîtra'} du planning de {athlete ?? 'l’athlète'}. Cette action est définitive.
            </Text>
            <Button label={busy ? 'Suppression…' : 'Supprimer'} variant="delete" fullWidth disabled={busy} onPress={() => void onConfirm().finally(() => setAsking(false))} />
            <Button label="Revenir à la sélection" variant="secondary" fullWidth disabled={busy} onPress={close} />
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  footer: { gap: 12, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 12 },
  // La file défile jusqu'aux bords de l'écran.
  queueBox: { marginHorizontal: -16, flexGrow: 0 },
  queue: { gap: 8, paddingHorizontal: 16 },
  pill: { height: 44, maxWidth: 260, paddingHorizontal: 12, borderRadius: radius.md, flexDirection: 'row', alignItems: 'center', gap: 8 },
  pillLabel: { flexShrink: 1 },
  hint: { lineHeight: 44 },
  scrim: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(5, 25, 35, 0.4)' },
  sheet: { borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, paddingHorizontal: 20, paddingTop: 26, gap: 8 },
  warning: { marginBottom: 12 },
});

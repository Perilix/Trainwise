import { Redirect, useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Avatar, BackBar, Button, Card, FormError, Screen, Section, StateView, Text } from '@/components/ui';
import { useAthleteActions, useAthleteProfile } from '@/features/athlete/queries';
import { emitAppEvent } from '@/lib/app-events';

/** Mon coach : qui me suit, lui écrire, ou arrêter le suivi. */
export default function MyCoachScreen() {
  const router = useRouter();
  const { data: profile, loading, error, refetch } = useAthleteProfile();
  const { leaveCoach } = useAthleteActions();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [leaveError, setLeaveError] = useState<string | null>(null);

  const leave = async () => {
    setBusy(true);
    setLeaveError(null);
    try {
      await leaveCoach();
      // L'onglet Coach, l'accueil et le profil se rechargent sans coach.
      emitAppEvent('coach:changed');
      router.back();
    } catch (reason) {
      setLeaveError(reason instanceof Error ? reason.message : 'Arrêt impossible pour le moment.');
      setBusy(false);
    }
  };

  if (!profile) {
    return (
      <Screen>
        <BackBar title="Mon coach" />
        <StateView loading={loading} error={error} onRetry={refetch} />
      </Screen>
    );
  }

  const coach = profile.coach;
  // Sans coach, cet écran n'a rien à montrer : on passe à « Rejoindre un coach ».
  if (!coach) return busy ? null : <Redirect href="/rejoindre-coach" />;

  const firstName = coach.name.split(' ')[0] || 'ton coach';
  const initials = coach.name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase();

  return (
    <Screen>
      <BackBar title="Mon coach" />

      <Section style={styles.tight}>
        <Card style={styles.gap}>
          <View style={styles.row}>
            <Avatar initials={initials} size={52} tone="violet" />
            <View style={styles.flex}>
              <Text variant="h2">{coach.name}</Text>
              <Text variant="small">Te suit depuis {coach.since}</Text>
            </View>
          </View>
          <Button label="Écrire à mon coach" icon="message" variant="secondary" fullWidth onPress={() => router.navigate('/coach')} />
        </Card>
      </Section>

      <Section>
        {confirming ? (
          <Card style={styles.gap}>
            <Text variant="h3">Arrêter le suivi avec {firstName} ?</Text>
            <Text variant="body2">
              {firstName} ne verra plus tes séances et ne pourra plus t’en programmer. Tu quittes aussi ses groupes. Tes sorties, tes séances déjà prévues et votre discussion restent dans
              ton compte.
            </Text>
            <FormError message={leaveError} />
            <View style={styles.actions}>
              <Button label="Annuler" variant="secondary" disabled={busy} onPress={() => setConfirming(false)} style={styles.flex} />
              <Button label={busy ? 'Arrêt…' : 'Arrêter'} variant="danger" icon="x" disabled={busy} onPress={leave} style={styles.flex} />
            </View>
          </Card>
        ) : (
          <View style={styles.gap}>
            <Text variant="small">Tu peux arrêter le suivi quand tu veux, puis rejoindre un autre coach avec son code.</Text>
            <Button label="Arrêter le suivi" variant="danger" icon="x" fullWidth onPress={() => setConfirming(true)} />
          </View>
        )}
      </Section>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  tight: { paddingBottom: 16 },
  gap: { gap: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  actions: { flexDirection: 'row', gap: 8 },
});

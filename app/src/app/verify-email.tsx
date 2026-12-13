import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { SvgXml } from 'react-native-svg';

import { BRAND } from '@/components/ui/brand-svg';
import { Button, Field, FormError, Screen, Text } from '@/components/ui';
import { useSession } from '@/features/auth/session';
import { ApiError } from '@/lib/api';
import { useTheme } from '@/theme/theme-provider';

const CODE_LENGTH = 6;
/** Délai imposé par l'API entre deux envois du code. */
const RESEND_DELAY = 60;

const retryAfterOf = (reason: unknown) => {
  if (!(reason instanceof ApiError) || reason.code !== 'RESEND_TOO_SOON') return null;
  const data = reason.data;
  const seconds = data && typeof data === 'object' && 'retryAfter' in data ? Number(data.retryAfter) : NaN;
  return Number.isFinite(seconds) && seconds > 0 ? Math.ceil(seconds) : RESEND_DELAY;
};

// Adresse à confirmer : seul écran ouvert à un compte connecté tant que le code reçu par mail n'est pas saisi.
// Une fois le code accepté, la navigation protégée bascule d'elle-même vers l'espace du compte.
export default function VerifyEmailScreen() {
  const { scheme } = useTheme();
  const { user, verifyEmail, resendVerification, signOut } = useSession();
  const [code, setCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [wait, setWait] = useState(0);

  // Compte à rebours avant de pouvoir redemander un code.
  useEffect(() => {
    if (wait <= 0) return;
    const timer = setTimeout(() => setWait((seconds) => seconds - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  const submit = async () => {
    if (code.length !== CODE_LENGTH) {
      setError('Saisis les 6 chiffres du code reçu par mail.');
      return;
    }
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      await verifyEmail(code);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Confirmation impossible.');
      setSubmitting(false);
    }
  };

  const resend = async () => {
    setResending(true);
    setError(null);
    setNotice(null);
    try {
      const email = await resendVerification();
      setCode('');
      setNotice(`Un nouveau code vient d’être envoyé à ${email}.`);
      setWait(RESEND_DELAY);
    } catch (reason) {
      const retryAfter = retryAfterOf(reason);
      if (retryAfter) setWait(retryAfter);
      setError(reason instanceof Error ? reason.message : 'Envoi impossible.');
    } finally {
      setResending(false);
    }
  };

  const canResend = wait <= 0 && !resending;

  return (
    <Screen edges={['top', 'bottom']} contentStyle={styles.container}>
      <View style={styles.flex}>
        <SvgXml xml={scheme === 'dark' ? BRAND.logoDark : BRAND.logoLight} width={102} height={48} accessibilityLabel="Trainwise" />
        <View style={styles.heading}>
          <Text variant="h1" style={styles.title}>
            Confirme ton adresse email
          </Text>
          <Text variant="body2">On t’a envoyé un code à 6 chiffres à l’adresse</Text>
          <Text variant="h3">{user?.email}</Text>
        </View>
        <View style={styles.form}>
          <Field
            label="Code de confirmation"
            icon="lock"
            placeholder="123456"
            keyboardType="number-pad"
            inputMode="numeric"
            textContentType="oneTimeCode"
            autoComplete="one-time-code"
            autoCorrect={false}
            returnKeyType="go"
            onSubmitEditing={submit}
            value={code}
            onChangeText={(value) => setCode(value.replace(/\D/g, '').slice(0, CODE_LENGTH))}
          />
          <Text variant="small">Le code est valable 30 minutes. Pense à regarder dans tes indésirables.</Text>
        </View>
        <FormError message={error} style={styles.error} />
        {notice ? (
          <Text variant="small" color="successInk" accessibilityLiveRegion="polite" style={styles.error}>
            {notice}
          </Text>
        ) : null}
        <Button label={submitting ? 'Confirmation…' : 'Confirmer'} fullWidth disabled={submitting} onPress={submit} style={styles.submit} />
        <View style={styles.resend}>
          <Text variant="body2">Rien reçu ?</Text>
          {canResend ? (
            <Pressable accessibilityRole="button" hitSlop={8} onPress={resend}>
              <Text variant="h3" color="accentInk">
                Renvoyer le code
              </Text>
            </Pressable>
          ) : (
            <Text variant="h3" color="text3" tabular>
              {resending ? 'Envoi…' : `Renvoyer le code dans ${wait} s`}
            </Text>
          )}
        </View>
        <View style={styles.flex} />
        <View style={styles.signout}>
          <Text variant="body2">Mauvaise adresse ?</Text>
          <Pressable accessibilityRole="button" hitSlop={8} onPress={() => void signOut()}>
            <Text variant="h3" color="accentInk">
              Se déconnecter
            </Text>
          </Pressable>
        </View>
      </View>
    </Screen>
  );
}

// Mêmes mesures que l'écran de connexion.
const styles = StyleSheet.create({
  flex: { flex: 1 },
  container: { flexGrow: 1, paddingHorizontal: 24, paddingTop: 56, paddingBottom: 24 },
  heading: { gap: 4, marginTop: 40 },
  title: { fontSize: 28, lineHeight: 36 },
  form: { gap: 14, marginTop: 28 },
  error: { marginTop: 20 },
  submit: { marginTop: 24 },
  resend: { flexDirection: 'row', justifyContent: 'center', gap: 6, marginTop: 24 },
  signout: { flexDirection: 'row', justifyContent: 'center', gap: 6, marginTop: 24 },
});

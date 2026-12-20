import { useEffect, useState } from "react";
import { Modal, StyleSheet, View } from "react-native";

import {
  Button,
  Card,
  Field,
  FormError,
  Screen,
  Section,
  Text,
  useToast,
} from "@/components/ui";
import {
  type GroupResetResult,
  useCoachActions,
} from "@/features/coach/queries";
import type { CoachGroup } from "@/features/coach/types";
import { emitAppEvent } from "@/lib/app-events";
import { addDays } from "@/lib/dates";
import { toIsoDay } from "@/lib/format";
import { useTheme } from "@/theme/theme-provider";
import { radius } from "@/theme/tokens";

type Props = {
  group: CoachGroup | null;
  onClose: () => void;
};

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const plural = (count: number) => (count > 1 ? "s" : "");
const sessionsLabel = (count: number) => `${count} séance${plural(count)}`;

/**
 * Réinitialiser le planning d'un groupe.
 *
 * Toutes les séances prévues des athlètes du groupe partent entre deux dates,
 * prépas comprises ; les séances réalisées restent. L'écran compte d'abord ce
 * qui partirait : la suppression est définitive.
 */
export function ResetGroupModal({ group, onClose }: Props) {
  const { colors } = useTheme();
  const { resetGroupPlanning } = useCoachActions();
  const toast = useToast();

  const [start, setStart] = useState(() => toIsoDay(new Date()));
  const [end, setEnd] = useState(() => toIsoDay(addDays(new Date(), 27)));
  /** Dernier aperçu reçu, avec la période qu'il décrit : il ne vaut que pour elle. */
  const [counted, setCounted] = useState<{
    key: string;
    result?: GroupResetResult;
    error?: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const groupId = group?.id;
  const valid = ISO_DAY.test(start) && ISO_DAY.test(end);
  const ordered = valid && end >= start;
  const key = `${groupId}|${start}|${end}`;

  // L'aperçu suit les dates ; une réponse arrivée pour une autre période est ignorée à la lecture.
  useEffect(() => {
    if (!groupId || !ordered) return;
    let current = true;
    resetGroupPlanning(groupId, {
      startDate: start,
      endDate: end,
      preview: true,
    })
      .then((result) => {
        if (current) setCounted({ key, result });
      })
      .catch((reason: unknown) => {
        if (current)
          setCounted({
            key,
            error:
              reason instanceof Error ? reason.message : "Calcul impossible.",
          });
      });
    return () => {
      current = false;
    };
    // resetGroupPlanning change d'identité à chaque rendu : il n'entre pas dans les dépendances.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupId, start, end, ordered, key]);

  const fresh = ordered && counted?.key === key ? counted : null;
  const preview = fresh?.result ?? null;
  const counting = ordered && !fresh;
  const error =
    failure ??
    fresh?.error ??
    (valid && !ordered ? "La date de fin doit suivre la date de début." : null);

  const sessions = preview?.sessions ?? 0;
  const concerned = preview?.concerned ?? 0;
  const kept = preview?.kept ?? 0;

  const confirm = async () => {
    if (!group || !sessions) return;
    setBusy(true);
    setFailure(null);
    try {
      const result = await resetGroupPlanning(group.id, {
        startDate: start,
        endDate: end,
      });
      const deleted = result.deleted ?? 0;
      emitAppEvent("athletes:changed");
      toast.success(
        `${sessionsLabel(deleted)} supprimée${plural(deleted)} du planning du groupe ${group.name}`,
      );
      onClose();
    } catch (reason) {
      setFailure(
        reason instanceof Error ? reason.message : "Suppression impossible.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      visible={group !== null}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <Screen
        footer={
          <View style={styles.footer}>
            <FormError message={error} />
            <Text variant="small">Cette action est définitive.</Text>
            <View style={styles.footerRow}>
              <Button
                label="Annuler"
                variant="secondary"
                disabled={busy}
                onPress={onClose}
                style={styles.flex}
              />
              <Button
                label={
                  busy
                    ? "Suppression…"
                    : sessions
                      ? `Supprimer ${sessionsLabel(sessions)}`
                      : "Supprimer"
                }
                variant="delete"
                icon="trash"
                disabled={busy || counting || !sessions}
                onPress={confirm}
                style={styles.flex}
              />
            </View>
          </View>
        }
      >
        <Section style={styles.heading}>
          <Text variant="h1">Supprimer des séances</Text>
          <Text variant="body2">
            Toutes les séances prévues{" "}
            {(group?.athletes.length ?? 0) > 1
              ? `des ${group?.athletes.length} athlètes`
              : "de l’athlète"}{" "}
            de {group?.name ?? "ce groupe"} sont supprimées entre ces deux
            dates, prépas comprises. Les séances déjà réalisées restent.
          </Text>
        </Section>

        <Section style={styles.tight}>
          <Card style={styles.dates}>
            <Field
              label="Du"
              placeholder="2026-09-22"
              value={start}
              onChangeText={setStart}
              autoCapitalize="none"
            />
            <Field
              label="Au"
              placeholder="2026-10-19"
              value={end}
              onChangeText={setEnd}
              autoCapitalize="none"
            />
          </Card>
        </Section>

        <Section>
          <View style={[styles.count, { backgroundColor: colors.subtle }]}>
            {counting ? (
              <Text variant="small">Calcul…</Text>
            ) : preview ? (
              <>
                <Text variant="h3">
                  {sessions
                    ? `${sessionsLabel(sessions)} à supprimer`
                    : "Aucune séance prévue sur cette période"}
                </Text>
                <Text variant="small">
                  {concerned} athlète{plural(concerned)} concerné
                  {plural(concerned)} sur {preview.athletes}
                  {kept
                    ? ` · ${sessionsLabel(kept)} réalisée${plural(kept)} conservée${plural(kept)}`
                    : ""}
                </Text>
              </>
            ) : (
              <Text variant="small">
                Indiquez les deux dates au format AAAA-MM-JJ.
              </Text>
            )}
          </View>
        </Section>
      </Screen>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  heading: { gap: 2, paddingTop: 16, paddingBottom: 14 },
  tight: { paddingBottom: 12 },
  dates: { gap: 14 },
  count: {
    gap: 2,
    minHeight: 60,
    justifyContent: "center",
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: radius.md,
  },
  footer: { gap: 8, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 8 },
  footerRow: { flexDirection: "row", gap: 8 },
});

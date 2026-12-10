import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Avatar, BackBar, Button, Card, FormError, Icon, IconButton, Screen, Section, Segmented, StateView, Text, avatarToneFor, useToast } from '@/components/ui';
import { useSpace } from '@/features/auth/session';
import { tintOf } from '@/features/coach/group-colors';
import { useCoachAthleteList, useCoachGroups } from '@/features/coach/queries';
import { withAlpha } from '@/features/prepas/prepas';
import { sessionCount, usePrepa, usePrepaActions } from '@/features/prepas/queries';
import { emitAppEvent } from '@/lib/app-events';
import type { ApiPrepaPreview } from '@/lib/api-types';
import { addDays, startOfWeek } from '@/lib/dates';
import { formatDayLong, toIsoDay } from '@/lib/format';
import { useTheme } from '@/theme/theme-provider';
import { layout, radius } from '@/theme/tokens';

const parseDay = (isoDay: string) => {
  const [year, month, day] = isoDay.split('-').map(Number);
  return new Date(year, month - 1, day);
};

/** Programmer une prépa : des athlètes, un lundi de départ, et la conduite à tenir si une autre prépa est déjà en cours. */
export default function SchedulePrepaScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { colors } = useTheme();
  const { color: spaceColor } = useSpace();
  const toast = useToast();
  const { data: prepa } = usePrepa(id);
  const { data: athletes, loading, error, refetch } = useCoachAthleteList();
  const { data: groups } = useCoachGroups();
  // « Pour qui » : la liste des athlètes, ou celle des groupes (aux couleurs choisies par le coach).
  const [who, setWho] = useState<'athletes' | 'groups'>('athletes');
  const { previewPrepa, schedulePrepa } = usePrepaActions();

  // Par défaut : le lundi de la semaine prochaine.
  const [start, setStart] = useState(() => toIsoDay(addDays(startOfWeek(new Date()), 7)));
  const [selected, setSelected] = useState<string[]>([]);
  const [preview, setPreview] = useState<ApiPrepaPreview | null>(null);
  const [conflictMode, setConflictMode] = useState<'choice' | 'replace'>('choice');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const key = selected.join(',');
  useEffect(() => {
    let cancelled = false;
    previewPrepa(id, { athleteIds: key ? key.split(',') : [], startDate: start })
      .then((result) => {
        if (!cancelled) setPreview(result);
      })
      .catch(() => {
        if (!cancelled) setPreview(null);
      });
    return () => {
      cancelled = true;
    };
    // `previewPrepa` change à chaque rendu sans changer de sens : l'aperçu ne dépend que de la cible et de la date.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, key, start]);

  const toggle = (athleteId: string) => setSelected((list) => (list.includes(athleteId) ? list.filter((item) => item !== athleteId) : [...list, athleteId]));
  const shiftWeek = (weeks: number) => setStart((current) => toIsoDay(addDays(parseDay(current), weeks * 7)));

  const count = selected.length;
  const sessions = prepa ? sessionCount(prepa) : 0;
  const conflicts = preview?.conflicts ?? [];
  // Un groupe est coché quand tous ses membres le sont ; le toucher les ajoute ou les retire d'un coup.
  const usableGroups = (groups ?? []).filter((group) => group.athletes.length > 0);
  const groupSelected = (group: { athletes: { id: string }[] }) => group.athletes.every((member) => selected.includes(member.id));
  const toggleGroup = (group: { athletes: { id: string }[] }) => {
    const ids = group.athletes.map((member) => member.id);
    setSelected((list) => (groupSelected(group) ? list.filter((item) => !ids.includes(item)) : [...new Set([...list, ...ids])]));
  };
  const allSelected = Boolean(athletes?.length) && count === athletes?.length;
  const tint = spaceColor ?? colors.primary;

  const submit = async () => {
    if (!count) return;
    setSaving(true);
    setSaveError(null);
    try {
      await schedulePrepa(id, { athleteIds: selected, startDate: start, conflict: conflicts.length ? conflictMode : 'choice' });
      toast.success(`${sessions * count} séances programmées à partir du ${formatDayLong(start).toLowerCase()}`);
      emitAppEvent('sessions:changed');
      router.back();
    } catch (reason) {
      setSaveError(reason instanceof Error ? reason.message : 'Programmation impossible.');
      setSaving(false);
    }
  };

  return (
    <Screen
      footer={
        <View style={styles.footer}>
          <FormError message={saveError} />
          <Button
            label={saving ? 'Programmation…' : count ? `Programmer ${sessions} séances pour ${count} athlète${count > 1 ? 's' : ''}` : 'Choisissez des athlètes'}
            icon="calendar"
            fullWidth
            disabled={!count || !sessions || saving}
            onPress={submit}
          />
        </View>
      }>
      <BackBar title="Programmer la prépa" />

      {prepa ? (
        <Section style={styles.intro}>
          <Text variant="h2">{prepa.name}</Text>
          <Text variant="small">Les allures sont calculées avec la VMA de chaque athlète.</Text>
        </Section>
      ) : null}

      <Section style={styles.tight}>
        <Card style={styles.stepper}>
          <IconButton icon="chevronLeft" size={36} accessibilityLabel="Semaine précédente" onPress={() => shiftWeek(-1)} />
          <View style={styles.stepperLabel} accessible accessibilityLabel={`Début : ${formatDayLong(start)}`}>
            <Text variant="caption">Début</Text>
            <Text variant="h3">{formatDayLong(start)}</Text>
            {preview ? <Text variant="small">Fin le {formatDayLong(preview.end).toLowerCase()}</Text> : null}
          </View>
          <IconButton icon="chevronRight" size={36} accessibilityLabel="Semaine suivante" onPress={() => shiftWeek(1)} />
        </Card>
      </Section>

      {conflicts.length ? (
        <Section style={styles.tight}>
          <Card style={[styles.warning, { backgroundColor: colors.warningSoft, borderColor: colors.warningSoft }]}>
            <Icon name="warning" size={18} color={colors.warningInk} />
            <View style={styles.flex}>
              {conflicts.flatMap((conflict) =>
                conflict.prepas.map((other) => (
                  <Text key={`${conflict.athleteId}-${other.label}`} variant="small" color="warningInk">
                    {conflict.firstName} a déjà la prépa « {other.name} » : {other.sharedDays} jour{other.sharedDays > 1 ? 's' : ''} en commun.
                  </Text>
                )),
              )}
            </View>
          </Card>
          <View accessibilityRole="radiogroup" style={styles.modes}>
            {(
              [
                { value: 'choice', title: 'Laisser le choix à l’athlète', text: 'Les deux séances restent au planning, chacune avec la lettre de sa prépa.' },
                { value: 'replace', title: 'Remplacer', text: 'Les séances de l’autre prépa, pas encore faites, sont retirées ces jours-là.' },
              ] as const
            ).map((mode) => {
              const on = conflictMode === mode.value;
              return (
                <Pressable
                  key={mode.value}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on }}
                  onPress={() => setConflictMode(mode.value)}
                  style={[styles.mode, { borderColor: on ? tint : colors.border, backgroundColor: on ? withAlpha(tint, 0.08) : colors.surface }]}>
                  <Text variant="h3">{mode.title}</Text>
                  <Text variant="small">{mode.text}</Text>
                </Pressable>
              );
            })}
          </View>
        </Section>
      ) : null}

      <Section>
        <View style={styles.rowBetween}>
          <Text variant="sectionTitle">Pour qui</Text>
          {who === 'athletes' && athletes?.length ? <Button label={allSelected ? 'Aucun' : 'Tous'} variant="ghost" size="sm" onPress={() => setSelected(allSelected ? [] : athletes.map((athlete) => athlete.id))} /> : null}
        </View>
        <Segmented<'athletes' | 'groups'>
          options={[
            { value: 'athletes', label: 'Athlètes' },
            { value: 'groups', label: 'Groupes' },
          ]}
          value={who}
          onChange={setWho}
          style={styles.who}
        />
        {who === 'groups' ? (
          usableGroups.length ? (
            <Card padding={0} style={styles.list}>
              {usableGroups.map((group, index) => {
                const checked = groupSelected(group);
                const tint = tintOf(group.color);
                return (
                  <Pressable
                    key={group.id}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked }}
                    accessibilityLabel={`${group.name}, ${group.athletes.length} athlètes`}
                    onPress={() => toggleGroup(group)}
                    style={[styles.athlete, index > 0 && { borderTopWidth: 1, borderTopColor: colors.border }]}>
                    <View style={[styles.groupTile, { backgroundColor: tint.soft }]}>
                      <Icon name="users" size={20} color={tint.ink} />
                    </View>
                    <View style={styles.flex}>
                      <Text variant="h3" numberOfLines={1}>
                        {group.name}
                      </Text>
                      <Text variant="small">
                        {group.athletes.length} athlète{group.athletes.length > 1 ? 's' : ''}
                      </Text>
                    </View>
                    <View style={[styles.check, checked ? { backgroundColor: tint.ink, borderColor: tint.ink } : { borderColor: colors.borderStrong }]}>
                      {checked ? <Icon name="check" size={14} color="#FFFFFF" strokeWidth={2.5} /> : null}
                    </View>
                  </Pressable>
                );
              })}
            </Card>
          ) : (
            <Card style={styles.list}>
              <Text variant="body2">Aucun groupe pour l’instant. Créez-en depuis l’accueil.</Text>
            </Card>
          )
        ) : athletes ? (
          athletes.length ? (
            <Card padding={0} style={styles.list}>
              {athletes.map((athlete, index) => {
                const checked = selected.includes(athlete.id);
                return (
                  <Pressable
                    key={athlete.id}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked }}
                    accessibilityLabel={athlete.name}
                    onPress={() => toggle(athlete.id)}
                    style={[styles.athlete, index > 0 && { borderTopWidth: 1, borderTopColor: colors.border }]}>
                    <Avatar initials={athlete.initials} size={40} tone={avatarToneFor(athlete.id)} />
                    <Text variant="h3" style={styles.flex}>
                      {athlete.name}
                    </Text>
                    <View style={[styles.check, checked ? { backgroundColor: colors.primary, borderColor: colors.primary } : { borderColor: colors.borderStrong }]}>
                      {checked ? <Icon name="check" size={14} color={colors.onPrimary} strokeWidth={2.5} /> : null}
                    </View>
                  </Pressable>
                );
              })}
            </Card>
          ) : (
            <Card style={styles.list}>
              <Text variant="body2">Vous n’avez pas encore d’athlète. Invitez-en depuis l’accueil.</Text>
            </Card>
          )
        ) : (
          <StateView loading={loading} error={error} onRetry={refetch} />
        )}
      </Section>
    </Screen>
  );
}

const styles = StyleSheet.create({
  who: { marginTop: 8 },
  groupTile: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  flex: { flex: 1 },
  intro: { gap: 2, paddingBottom: 12 },
  tight: { paddingBottom: 16, gap: 10 },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 8, paddingVertical: 10 },
  stepperLabel: { flex: 1, alignItems: 'center' },
  warning: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  modes: { gap: 8 },
  mode: { gap: 4, padding: 12, borderRadius: radius.md, borderWidth: 1 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  list: { paddingHorizontal: 16, marginTop: 8 },
  athlete: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  check: { width: 24, height: 24, borderRadius: 12, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  footer: { gap: 8, paddingHorizontal: layout.gutter, paddingTop: 12, paddingBottom: 8 },
});

import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { BackBar, Button, Card, Chip, Icon, Screen, Section, SectionHeader, Stat, Text, useToast } from '@/components/ui';
import { isOtherSport, otherActivityMeta, otherSessionMeta, otherSportIcon, SPORT_LABELS, sportIcon } from '@/features/athlete/other-sports';
import { SESSION_STATUS_CHIP } from '@/features/athlete/session-status';
import type { Activity, OtherActivity, PlannedSession } from '@/features/athlete/types';
import { DeleteSessionsFooter } from '@/features/coach/delete-sessions-footer';
import { useAthletePlanning, useCoachActions } from '@/features/coach/queries';
import { MonthCalendar } from '@/features/planning/month-calendar';
import { emitAppEvent, onAppEvent } from '@/lib/app-events';
import { formatClock, formatDayLong, formatDayShort, formatDecimal, formatHoursMinutes, formatPace, toIsoDay } from '@/lib/format';
import { useTheme } from '@/theme/theme-provider';
import { DELETE_RED, radius } from '@/theme/tokens';

export default function CoachAthletePlanningScreen() {
  const { id, name } = useLocalSearchParams<{ id: string; name?: string }>();
  const router = useRouter();
  const [now] = useState(() => new Date());
  const today = toIsoDay(now);
  const [month, setMonth] = useState({ year: now.getFullYear(), monthIndex: now.getMonth() });
  const [selected, setSelected] = useState(today);
  const { data, loading, error, refetch } = useAthletePlanning(id, month.year, month.monthIndex);

  useEffect(() => onAppEvent('sessions:changed', refetch), [refetch]);

  const shiftMonth = (delta: number) =>
    setMonth(({ year, monthIndex }) => {
      const date = new Date(year, monthIndex + delta, 1);
      return { year: date.getFullYear(), monthIndex: date.getMonth() };
    });

  const goToToday = () => {
    setMonth({ year: now.getFullYear(), monthIndex: now.getMonth() });
    setSelected(today);
  };

  // Mode suppression : on choisit des séances, d'un mois à l'autre, puis on confirme.
  const { removableSessionsFrom, deleteAthleteSessions } = useCoachActions();
  const toast = useToast();
  const [deleting, setDeleting] = useState(false);
  const [picked, setPicked] = useState<PlannedSession[]>([]);
  const [busy, setBusy] = useState(false);
  const [searching, setSearching] = useState(false);

  const isPicked = (session: PlannedSession) => picked.some((item) => item.id === session.id);
  const removable = (isoDay: string) => (data?.sessionsByDay[isoDay] ?? []).filter((session) => session.status !== 'done');

  const addPicked = (added: PlannedSession[]) =>
    setPicked((list) => {
      const known = new Set(list.map((item) => item.id));
      return [...list, ...added.filter((item) => !known.has(item.id))].sort((a, b) => a.date.localeCompare(b.date));
    });

  const toggle = (toggled: PlannedSession[]) => {
    if (!toggled.length || busy) return;
    if (!toggled.every(isPicked)) return addPicked(toggled);
    const ids = new Set(toggled.map((item) => item.id));
    setPicked((list) => list.filter((item) => !ids.has(item.id)));
  };

  // Le calendrier ne montre que des points : toucher un jour prend toutes ses séances,
  // la liste en dessous permet d'en retirer.
  const selectDay = (isoDay: string) => {
    setSelected(isoDay);
    if (deleting) toggle(removable(isoDay));
  };

  const stopDeleting = () => {
    setDeleting(false);
    setPicked([]);
  };

  const pickFrom = async () => {
    setSearching(true);
    try {
      const found = await removableSessionsFrom(id, selected);
      if (found.length) addPicked(found);
      else toast.error(`Aucune séance à supprimer à partir du ${formatDayLong(selected).toLowerCase()}.`);
    } catch (reason) {
      toast.error(reason instanceof Error ? reason.message : 'Chargement impossible.');
    } finally {
      setSearching(false);
    }
  };

  const removePicked = async () => {
    if (busy || !picked.length) return;
    setBusy(true);
    try {
      const deleted = await deleteAthleteSessions(id, picked.map((item) => item.id));
      stopDeleting();
      emitAppEvent('sessions:changed');
      toast.success(deleted > 1 ? `${deleted} séances supprimées.` : `${deleted} séance supprimée.`);
    } catch (reason) {
      toast.error(reason instanceof Error ? reason.message : 'Suppression impossible.');
    } finally {
      setBusy(false);
    }
  };

  const pickedDays: Record<string, 'all' | 'some'> = {};
  picked.forEach((session) => {
    pickedDays[session.date] = removable(session.date).every(isPicked) ? 'all' : 'some';
  });

  const sessions = data?.sessionsByDay[selected] ?? [];
  const activities = data?.activitiesByDay[selected] ?? [];
  const others = data?.othersByDay[selected] ?? [];
  const firstName = name?.split(' ')[0];

  return (
    <Screen
      footer={
        deleting ? (
          <DeleteSessionsFooter sessions={picked} athlete={firstName} busy={busy} onRemove={(session) => toggle([session])} onConfirm={removePicked} />
        ) : undefined
      }>
      {deleting ? (
        <BackBar title="Supprimer des séances" onBack={stopDeleting} right={<Button label="Annuler" variant="ghost" size="sm" disabled={busy} onPress={stopDeleting} />} />
      ) : (
        <BackBar title={firstName ? `Planning de ${firstName}` : 'Planning'} right={<Button label="Aujourd’hui" variant="ghost" size="sm" onPress={goToToday} />} />
      )}

      <Section style={styles.tight}>
        <MonthCalendar
          year={month.year}
          monthIndex={month.monthIndex}
          month={data}
          selected={selected}
          onSelect={selectDay}
          picked={deleting ? pickedDays : undefined}
          onShiftMonth={shiftMonth}
          labels={{ coach: 'Par vous', athlete: 'Par l’athlète' }}
          loading={loading}
          error={error}
          onRetry={refetch}
        />
        {data && !deleting ? (
          <Button label="Supprimer des séances" icon="trash" variant="secondary" fullWidth onPress={() => setDeleting(true)} style={styles.deleteButton} />
        ) : null}
      </Section>

      {data ? (
        <>
          <Section>
            <View style={styles.dayHeader}>
              <View style={styles.flex}>
                <Text variant="h2">{formatDayLong(selected)}</Text>
                {selected === today ? <Text variant="small">Aujourd’hui</Text> : null}
              </View>
              {deleting ? null : (
                <Button label="Ajouter" icon="plus" size="sm" onPress={() => router.push({ pathname: '/pro/athletes/[id]/ajouter', params: { id, date: selected, name: firstName } })} />
              )}
            </View>
            {sessions.length || (!deleting && (activities.length || others.length)) ? (
              <View style={styles.list}>
                {sessions.map((session) => (
                  <SessionItem
                    key={session.id}
                    session={session}
                    picked={deleting ? isPicked(session) : undefined}
                    onPress={() => (deleting ? toggle([session]) : router.push({ pathname: '/pro/athletes/[id]/seance/[planId]', params: { id, planId: session.id } }))}
                  />
                ))}
                {deleting ? null : activities.map((activity) => (
                  <ActivityItem
                    key={activity.id}
                    activity={activity}
                    onPress={() =>
                      activity.sport === 'running'
                        ? router.push({ pathname: '/pro/athletes/[id]/sortie/[runId]', params: { id, runId: activity.id } })
                        : router.push({ pathname: '/pro/athletes/[id]/muscu/[sessionId]', params: { id, sessionId: activity.id } })
                    }
                  />
                ))}
                {deleting ? null : others.map((other) => (
                  <OtherItem key={other.id} activity={other} />
                ))}
              </View>
            ) : (
              <Card>
                <Text variant="body2">{deleting ? 'Aucune séance prévue ce jour.' : 'Rien de prévu ce jour. Ajoutez une séance depuis la bibliothèque ou créez-en une.'}</Text>
              </Card>
            )}
            {deleting ? (
              <Button
                label={searching ? 'Recherche…' : `Tout à partir du ${formatDayShort(selected).toLowerCase()}`}
                icon="calendar"
                variant="secondary"
                fullWidth
                disabled={searching || busy}
                onPress={pickFrom}
                style={styles.deleteButton}
              />
            ) : null}
          </Section>

          <Section>
            <SectionHeader title="Ce mois" />
            <Card style={styles.monthStats}>
              <Stat label="Planifiées" value={String(data.stats.planned)} style={styles.flex} />
              <Stat label="Effectuées" value={String(data.stats.done)} style={styles.flex} />
              <Stat label="Distance" value={formatDecimal(data.stats.distanceKm, 0)} unit="km" style={styles.flex} />
            </Card>
          </Section>
        </>
      ) : null}
    </Screen>
  );
}

/** `picked` défini : mode suppression, la carte devient une case à cocher. */
function SessionItem({ session, picked, onPress }: { session: PlannedSession; picked?: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  const byCoach = session.plannedBy === 'coach';
  const status = SESSION_STATUS_CHIP[session.status];
  const choosing = picked !== undefined;
  const locked = choosing && session.status === 'done';
  const meta =
    isOtherSport(session.sport)
      ? [otherSessionMeta(session)]
      : session.sport === 'running'
      ? [
          session.distanceKm ? `${formatDecimal(session.distanceKm, session.distanceKm % 1 ? 1 : 0)} km` : null,
          session.durationMin ? formatHoursMinutes(session.durationMin * 60) : null,
          session.paceSecPerKm ? `${formatPace(session.paceSecPerKm)} /km` : null,
        ]
      : [session.exercisesCount ? `${session.exercisesCount} exercices` : null, session.durationMin ? formatHoursMinutes(session.durationMin * 60) : null];

  return (
    <Card
      onPress={locked ? undefined : onPress}
      accessibilityLabel={`${session.title}, ${status.label}${picked ? ', à supprimer' : ''}`}
      style={[picked && { borderColor: DELETE_RED }, locked && styles.locked]}>
      <View style={styles.itemRow}>
        {choosing && !locked ? (
          <View style={[styles.tick, { borderColor: picked ? DELETE_RED : colors.borderStrong, backgroundColor: picked ? DELETE_RED : 'transparent' }]}>
            {picked ? <Icon name="check" size={14} color="#FFFFFF" strokeWidth={3} /> : null}
          </View>
        ) : null}
        <View style={styles.flex}>
          <View style={styles.chips}>
            <Chip label={byCoach ? 'Par vous' : 'Par l’athlète'} tone={byCoach ? 'violet' : 'neutral'} icon={byCoach ? 'user' : 'pen'} />
            <Chip label={status.label} tone={status.tone} icon={status.icon} />
            {isOtherSport(session.sport) ? <Chip label={SPORT_LABELS[session.sport]} tone="accent" icon={sportIcon(session.sport)} /> : null}
          </View>
          <Text variant="h3" style={styles.itemTitle}>
            {session.title}
          </Text>
          {meta.some(Boolean) ? (
            <Text variant="small" tabular>
              {meta.filter(Boolean).join(' · ')}
            </Text>
          ) : null}
        </View>
        {choosing ? null : <Icon name="chevronRight" size={18} color={colors.text3} />}
      </View>
    </Card>
  );
}

function ActivityItem({ activity, onPress }: { activity: Activity; onPress: () => void }) {
  const { colors } = useTheme();
  const running = activity.sport === 'running';
  const meta = running
    ? [activity.distanceKm ? `${formatDecimal(activity.distanceKm)} km` : null, formatClock(activity.durationSec), activity.paceSecPerKm ? `${formatPace(activity.paceSecPerKm)} /km` : null]
    : [formatHoursMinutes(activity.durationSec), activity.setsCount ? `${activity.setsCount} séries` : null];

  return (
    <Card onPress={onPress} accessibilityLabel={`${activity.title}, séance réalisée`}>
      <View style={styles.itemRow}>
        <View style={[styles.tile, { backgroundColor: running ? colors.accentSoft : colors.subtle }]}>
          <Icon name={running ? 'route' : 'dumbbell'} size={20} color={running ? colors.accentInk : colors.primary} />
        </View>
        <View style={styles.flex}>
          <Text variant="h3" numberOfLines={1}>
            {activity.title}
          </Text>
          <Text variant="small" tabular numberOfLines={1}>
            {meta.filter(Boolean).join(' · ')}
          </Text>
        </View>
        <View style={styles.activityEnd}>
          <Chip label="Réalisée" tone="success" icon="check" />
          {activity.feeling ? <Text variant="caption">Ressenti {activity.feeling}/10</Text> : null}
        </View>
      </View>
    </Card>
  );
}

/** Vélo, natation… importé de Strava : pas de page de détail, la carte suffit. */
function OtherItem({ activity }: { activity: OtherActivity }) {
  const { colors } = useTheme();
  return (
    <Card accessibilityLabel={`${activity.title}, ${activity.sportLabel}, importée de Strava`}>
      <View style={styles.itemRow}>
        <View style={[styles.tile, { backgroundColor: colors.accentSoft }]}>
          <Icon name={otherSportIcon(activity.family)} size={20} color={colors.accentInk} />
        </View>
        <View style={styles.flex}>
          <Text variant="h3" numberOfLines={1}>
            {activity.title}
          </Text>
          <Text variant="small" tabular numberOfLines={1}>
            {otherActivityMeta(activity) || activity.sportLabel}
          </Text>
        </View>
        <Chip label="Strava" tone="strava" badge />
      </View>
      {activity.description ? (
        <Text variant="body2" style={styles.otherDesc}>
          {activity.description}
        </Text>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  tight: { paddingBottom: 16 },
  dayHeader: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12 },
  list: { gap: 10 },
  itemRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  itemTitle: { marginTop: 8 },
  deleteButton: { marginTop: 12 },
  locked: { opacity: 0.5 },
  tick: { width: 24, height: 24, borderRadius: 7, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  tile: { width: 40, height: 40, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  activityEnd: { alignItems: 'flex-end', gap: 4 },
  monthStats: { flexDirection: 'row', gap: 8, marginTop: 12 },
  otherDesc: { marginTop: 10 },
});

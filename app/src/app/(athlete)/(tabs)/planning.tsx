import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, Card, Chip, Icon, Screen, Section, SectionHeader, Stat, Text } from '@/components/ui';
import { activityHref } from '@/features/athlete/activity-link';
import { isOtherSport, otherActivityMeta, otherSportIcon, sessionDistance, SPORT_LABELS, sportIcon } from '@/features/athlete/other-sports';
import { AthleteAppBar } from '@/features/athlete/athlete-app-bar';
import { isChoiceDay } from '@/features/athlete/mappers';
import { useAthleteActions, usePlanningMonth } from '@/features/athlete/queries';
import { SESSION_STATUS_CHIP } from '@/features/athlete/session-status';
import type { Activity, OtherActivity, PlannedSession } from '@/features/athlete/types';
import { useSpace } from '@/features/auth/session';
import { MonthCalendar } from '@/features/planning/month-calendar';
import { PrepaTag } from '@/features/prepas/prepa-badges';
import { prepaTint, withAlpha } from '@/features/prepas/prepas';
import { emitAppEvent, onAppEvent } from '@/lib/app-events';
import { formatClock, formatDayLong, formatDecimal, formatHoursMinutes, formatPace, toIsoDay } from '@/lib/format';
import { useTheme } from '@/theme/theme-provider';
import { radius } from '@/theme/tokens';

export default function PlanningScreen() {
  const [now] = useState(() => new Date());
  const today = toIsoDay(now);
  const [month, setMonth] = useState({ year: now.getFullYear(), monthIndex: now.getMonth() });
  const [selected, setSelected] = useState(today);
  const { data, loading, error, refetch } = usePlanningMonth(month.year, month.monthIndex);
  const { skipSession } = useAthleteActions();
  const router = useRouter();
  const { colors } = useTheme();
  const { color: spaceColor } = useSpace();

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

  const skip = async (id: string) => {
    await skipSession(id).catch(() => undefined);
    emitAppEvent('sessions:changed');
  };

  const sessions = data?.sessionsByDay[selected] ?? [];
  // Séances réalisées du jour (saisies ou importées de Strava) : elles ne sont pas des séances planifiées.
  const activities = data?.activitiesByDay[selected] ?? [];
  // Vélo, natation… venus de Strava : pas de page de détail, la carte suffit.
  const others = data?.othersByDay[selected] ?? [];
  // Deux prépas proposent une séance ce jour-là : l'athlète choisit laquelle il fait.
  const choice = isChoiceDay(sessions);
  const choiceColor = spaceColor ?? colors.primary;

  const sessionCards = sessions.map((session) => (
    <SessionCard
      key={session.id}
      session={session}
      onSkip={() => skip(session.id)}
      onOpen={() => router.push({ pathname: '/seance/[id]', params: { id: session.id } })}
    />
  ));

  return (
    <Screen tabs>
      <AthleteAppBar />

      <Section style={styles.header}>
        <Text variant="h1">Planning</Text>
        <Button label="Aujourd’hui" variant="secondary" size="sm" onPress={goToToday} />
      </Section>

      <Section>
        <MonthCalendar
          year={month.year}
          monthIndex={month.monthIndex}
          month={data}
          selected={selected}
          onSelect={setSelected}
          onShiftMonth={shiftMonth}
          labels={{ coach: 'Coach', athlete: 'Par toi' }}
          loading={loading}
          error={error}
          onRetry={refetch}
        />
      </Section>

      {data ? (
        <>
          <Section>
            <View style={styles.dayHeader}>
              <View style={styles.flex}>
                <Text variant="h2">{formatDayLong(selected)}</Text>
                {selected === today ? <Text variant="small">Aujourd’hui</Text> : null}
              </View>
              <Button label="Ajouter" variant="secondary" size="sm" icon="plus" onPress={() => router.push({ pathname: '/seance/nouvelle', params: { date: selected } })} />
            </View>
            {sessions.length || activities.length || others.length ? (
              <View style={styles.sessionList}>
                {choice ? (
                  <View style={[styles.choice, { backgroundColor: withAlpha(choiceColor, 0.08), borderColor: withAlpha(choiceColor, 0.26) }]}>
                    <View style={styles.choiceHead}>
                      <Text variant="overline" color="ink">
                        Au choix
                      </Text>
                      <Text variant="caption" color="ink">
                        1 séance sur {sessions.length}
                      </Text>
                    </View>
                    {sessionCards}
                  </View>
                ) : (
                  sessionCards
                )}
                {activities.map((activity) => (
                  <ActivityCard
                    key={activity.id}
                    activity={activity}
                    onPress={() => router.push(activityHref(activity))}
                  />
                ))}
                {others.map((other) => (
                  <OtherActivityCard key={other.id} activity={other} />
                ))}
              </View>
            ) : (
              <Card>
                <Text variant="body2">Aucune séance ce jour.</Text>
              </Card>
            )}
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

function SessionCard({ session, onSkip, onOpen }: { session: PlannedSession; onSkip: () => void; onOpen: () => void }) {
  const { scheme } = useTheme();
  const byCoach = session.plannedBy === 'coach';
  const status = SESSION_STATUS_CHIP[session.status];
  // Séance d'une prépa : un liseré à sa couleur, pour la retrouver d'un coup d'œil.
  const prepaStyle = session.prepa ? { borderColor: prepaTint(session.prepa.color, scheme).ink, borderWidth: 1.5 } : undefined;
  return (
    <Card style={prepaStyle}>
      {session.prepa ? (
        <View style={styles.prepa}>
          <PrepaTag prepa={session.prepa} />
        </View>
      ) : null}
      <View style={styles.chips}>
        <Chip label={byCoach ? `Planifiée par ${session.coachName ?? 'ton coach'}` : 'Ajoutée par toi'} tone={byCoach ? 'violet' : 'neutral'} icon={byCoach ? 'user' : 'pen'} />
        <Chip label={status.label} tone={status.tone} icon={status.icon} />
        {isOtherSport(session.sport) ? <Chip label={SPORT_LABELS[session.sport]} tone="accent" icon={sportIcon(session.sport)} /> : null}
      </View>
      <View style={styles.sessionTitle}>
        <Text variant="h2" style={{ fontSize: 17 }}>
          {session.title}
        </Text>
        {session.description ? <Text variant="body2">{session.description}</Text> : null}
      </View>
      <View style={styles.sessionStats}>
        {session.distanceKm ? <Stat label="Distance" {...sessionDistance(session.sport, session.distanceKm)} style={styles.flex} /> : null}
        {session.durationMin ? <Stat label="Durée" value={formatHoursMinutes(session.durationMin * 60)} style={styles.flex} /> : null}
        {session.paceSecPerKm ? <Stat label="Allure" value={formatPace(session.paceSecPerKm)} unit="/km" style={styles.flex} /> : null}
        {session.exercisesCount ? <Stat label="Exercices" value={String(session.exercisesCount)} style={styles.flex} /> : null}
      </View>
      {session.status === 'planned' ? (
        <View style={styles.sessionActions}>
          <Button label="Passer" variant="secondary" onPress={onSkip} style={styles.flex} />
          <Button label="Voir" onPress={onOpen} style={styles.flex} />
        </View>
      ) : (
        <Button label="Voir la séance" variant="secondary" fullWidth onPress={onOpen} style={styles.detailButton} />
      )}
    </Card>
  );
}

/** Séance déjà réalisée : saisie dans l'app ou importée de Strava. */
function ActivityCard({ activity, onPress }: { activity: Activity; onPress?: () => void }) {
  const { colors } = useTheme();
  const running = activity.sport === 'running';
  const meta = running
    ? [activity.distanceKm ? `${formatDecimal(activity.distanceKm)} km` : null, formatClock(activity.durationSec), activity.paceSecPerKm ? `${formatPace(activity.paceSecPerKm)} /km` : null]
    : [formatHoursMinutes(activity.durationSec), activity.setsCount ? `${activity.setsCount} séries` : null];

  return (
    <Card onPress={onPress} accessibilityLabel={`${activity.title}, séance réalisée`}>
      <View style={styles.activityRow}>
        <View style={[styles.activityTile, { backgroundColor: colors.accentSoft }]}>
          <Icon name={running ? 'route' : 'dumbbell'} size={19} color={colors.accentInk} strokeWidth={1.9} />
        </View>
        <View style={styles.flex}>
          <Text variant="h3" numberOfLines={1}>
            {activity.title}
          </Text>
          <Text variant="small" tabular numberOfLines={1}>
            {meta.filter(Boolean).join(' · ')}
          </Text>
        </View>
        {activity.fromStrava ? <Chip label="Strava" tone="strava" badge /> : <Chip label="Réalisée" tone="success" badge />}
      </View>
    </Card>
  );
}

/** Vélo, natation… importé de Strava : même carte qu'une sortie, sans page de détail. */
function OtherActivityCard({ activity }: { activity: OtherActivity }) {
  const { colors } = useTheme();
  return (
    <Card accessibilityLabel={`${activity.title}, ${activity.sportLabel}, importée de Strava`}>
      <View style={styles.activityRow}>
        <View style={[styles.activityTile, { backgroundColor: colors.accentSoft }]}>
          <Icon name={otherSportIcon(activity.family)} size={19} color={colors.accentInk} strokeWidth={1.9} />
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
    </Card>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 4, paddingBottom: 16 },
  dayHeader: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12 },
  activityRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  activityTile: { width: 40, height: 40, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  sessionList: { gap: 12 },
  choice: { gap: 10, padding: 10, borderRadius: radius.xl, borderWidth: 1 },
  choiceHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 4 },
  prepa: { marginBottom: 10 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  sessionTitle: { gap: 2, marginTop: 10 },
  sessionStats: { flexDirection: 'row', gap: 8, marginTop: 14 },
  sessionActions: { flexDirection: 'row', gap: 8, marginTop: 16 },
  monthStats: { flexDirection: 'row', gap: 8, marginTop: 12 },
  detailButton: { marginTop: 16 },
});

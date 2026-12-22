import { useLocalSearchParams, useRouter } from 'expo-router';
import { StyleSheet, useWindowDimensions } from 'react-native';

import { BackBar, Card, Chip, Screen, Section, StateView } from '@/components/ui';
import { blocksToSegments, describeBlocks } from '@/features/athlete/run-blocks';
import { useCoachRunDetail } from '@/features/coach/queries';
import { DeclaredForm } from '@/features/prepas/prepa-badges';
import { PlannedVsDone } from '@/features/sessions/planned-vs-done';
import { SessionPreview } from '@/features/sessions/session-preview';
import { SessionPartsCard, StepPhasesCard, StepRepsCard, StepTimelineCard } from '@/features/sessions/step-comparison';
import { CoachFeedbackCard } from '@/features/sessions/coach-feedback';
import { RunDetailBody, RunHero } from '@/features/sessions/run-detail-body';
import { layout } from '@/theme/tokens';

export default function CoachRunDetailScreen() {
  const { id, runId } = useLocalSearchParams<{ id: string; runId: string }>();
  const { width } = useWindowDimensions();
  const router = useRouter();
  const { data, loading, error, refetch } = useCoachRunDetail(id, runId);

  if (!data) {
    return (
      <Screen>
        <BackBar />
        <StateView loading={loading} error={error} onRetry={refetch} />
      </Screen>
    );
  }

  const { run, snapshot } = data;
  const contentWidth = width - layout.gutter * 2;
  // Ce que le coach avait demandé, bloc par bloc : à lire avant le « Déroulé réalisé » plus bas.
  const plannedBlocks = snapshot?.runBlocks?.length ? snapshot.runBlocks : null;
  // La montre a découpé la séance en tours : le déroulé se lit en diagramme, étape par étape.
  const chart = run.comparison;

  return (
    <Screen>
      <BackBar />

      <Section style={styles.tight}>
        <RunHero run={run}>
          {run.fromStrava ? <Chip label="Strava" tone="strava" /> : null}
          <Chip label={snapshot ? 'Séance planifiée' : 'Sortie libre'} tone={snapshot ? 'violet' : 'neutral'} icon={snapshot ? 'user' : 'route'} />
        </RunHero>
      </Section>

      {snapshot?.context ? (
        <Section style={styles.tight}>
          <DeclaredForm context={snapshot.context} done />
        </Section>
      ) : null}

      {run.session ? (
        <Section style={styles.tight}>
          <SessionPartsCard session={run.session} onOpen={(part) => router.push({ pathname: '/pro/athletes/[id]/sortie/[runId]', params: { id, runId: part } })} />
        </Section>
      ) : null}

      {snapshot ? (
        <Section style={styles.tight}>
          {/* Séance courue en plusieurs sorties : c'est la séance entière qui se compare au prévu. */}
          <PlannedVsDone snapshot={snapshot} run={run.session?.planned ? { ...run, distanceKm: run.session.distanceKm, durationSec: run.session.durationSec, paceSecPerKm: run.session.paceSecPerKm } : run} />
        </Section>
      ) : null}

      {plannedBlocks && !chart ? (
        <Section style={styles.tight}>
          <Card>
            <SessionPreview blocks={describeBlocks(plannedBlocks)} segments={blocksToSegments(plannedBlocks)} width={contentWidth - 32} title="Déroulé prévu" />
          </Card>
        </Section>
      ) : null}

      <RunDetailBody
        run={run}
        chartWidth={contentWidth - 32}
        hideBlocks={Boolean(chart)}
        comparisonCard={
          chart ? (
            <>
              <Section style={styles.tight}>
                <StepTimelineCard chart={chart} width={contentWidth - 32} />
              </Section>
              {chart.reps.length > 1 ? (
                <Section style={styles.tight}>
                  <StepRepsCard chart={chart} width={contentWidth - 32} />
                </Section>
              ) : null}
              {chart.rows.length ? (
                <Section style={styles.tight}>
                  <StepPhasesCard chart={chart} />
                </Section>
              ) : null}
            </>
          ) : null
        }
        feedbackCard={
          <CoachFeedbackCard feedback={run.coachFeedback} editable={{ athleteId: id, kind: 'run', sessionId: runId, onSaved: refetch }} />
        }
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 },
  tight: { paddingBottom: 12 },
});

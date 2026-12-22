import { useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Card, Chip, Icon, Text } from '@/components/ui';
import type { SessionView, StepChart, StepView } from '@/features/athlete/step-comparison';
import { formatPace } from '@/lib/format';
import { useTheme } from '@/theme/theme-provider';
import { radius } from '@/theme/tokens';

// Prévu / réalisé en diagrammes. Les mêmes dessins que sur le web :
// la frise et les écarts pour le coach, les barres doubles pour l'athlète.

const PLOT_HEIGHT = 160;
const HEADROOM = 36;
const GUTTER = 38;

const clamp = (value: number) => Math.max(0, Math.min(1, value));
const peakOf = (step: StepView) => clamp(Math.max(step.doneLevel, step.plannedLevel ?? 0));
const labelOf = (step: StepView) =>
  `${step.title} : prévu ${step.plannedLabel}, réalisé ${step.doneLabel}${step.status === 'ok' ? ', dans la cible' : step.status === 'off' ? ', hors cible' : ''}`;

/** L'étape affichée dans le bloc gris : celle qu'on a touchée, sinon le premier écart. */
function useSelection(chart: StepChart, pool: StepView[]) {
  const [picked, setPicked] = useState<string | undefined>();
  const selected = pool.find((step) => step.key === picked) ?? pool.find((step) => step.key === chart.focusKey) ?? pool[0];
  return [selected, setPicked] as const;
}

function Dot({ off, size = 10 }: { off?: boolean; size?: number }) {
  const { colors } = useTheme();
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        borderWidth: 1.5,
        backgroundColor: off ? colors.warning : colors.success,
        borderColor: off ? colors.warningInk : colors.successInk,
      }}
    />
  );
}

function LegendItem({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View style={styles.legendItem}>
      {children}
      <Text variant="caption">{label}</Text>
    </View>
  );
}

/** Point vert ou orange posé au-dessus d'une barre, avec l'écart chiffré quand il y a la place. */
function Mark({ step, bottom, showGap }: { step: StepView; bottom: number; showGap: boolean }) {
  if (step.status !== 'ok' && step.status !== 'off') return null;
  const off = step.status === 'off';
  return (
    <View style={[styles.mark, { bottom }]} pointerEvents="none">
      {off && showGap ? (
        <Text variant="caption" color="warningInk" tabular numberOfLines={1} style={styles.gap}>
          {step.gapLabel}
        </Text>
      ) : null}
      <Dot off={off} />
    </View>
  );
}

function StatusChip({ step }: { step: StepView }) {
  if (step.status === 'ok') return <Chip label="Dans la cible" tone="success" />;
  if (step.status === 'off') return <Chip label="Hors cible" tone="warning" />;
  return null;
}

function Fact({ label, value, tone }: { label: string; value: string; tone?: 'warningInk' | 'successInk' }) {
  return (
    <View style={styles.fact}>
      <Text variant="overline">{label}</Text>
      <Text variant="h3" color={tone} tabular>
        {value}
      </Text>
    </View>
  );
}

/** Frise du coach : une barre par étape (largeur = durée, hauteur = vitesse), la cible en trait violet. */
export function StepTimelineCard({ chart, width }: { chart: StepChart; width: number }) {
  const { colors, ramp } = useTheme();
  const [selected, pick] = useSelection(chart, chart.steps);
  const plotWidth = width - GUTTER;
  const showGaps = chart.repShare * plotWidth >= 26;

  return (
    <Card>
      <View style={styles.header}>
        <Text variant="sectionTitle">Déroulé : prévu et réalisé</Text>
        {chart.verdict ? <Chip label={chart.verdict.label} tone={chart.verdict.ok ? 'success' : 'warning'} /> : null}
      </View>

      <View style={styles.legend}>
        <LegendItem label="Allure de course">
          <View style={[styles.key, { backgroundColor: colors.accentInk }]} />
        </LegendItem>
        <LegendItem label="Allure calme">
          <View style={[styles.key, { backgroundColor: ramp[0], borderWidth: 1, borderColor: ramp[1] }]} />
        </LegendItem>
        <LegendItem label="Allure prévue">
          <View style={[styles.keyLine, { backgroundColor: colors.violetInk }]} />
        </LegendItem>
        <LegendItem label="Dans la cible">
          <Dot />
        </LegendItem>
        <LegendItem label="Hors cible">
          <Dot off />
        </LegendItem>
      </View>

      <View style={{ paddingLeft: GUTTER }}>
        <View style={[styles.plot, { borderBottomColor: colors.borderStrong }]}>
          {chart.grid.map((line) => (
            <View key={line.label} style={[styles.gridLine, { bottom: line.level * PLOT_HEIGHT, borderTopColor: colors.border }]}>
              <Text variant="caption" color="text3" tabular style={styles.gridLabel}>
                {line.label}
              </Text>
            </View>
          ))}
          <View style={styles.bars}>
            {chart.steps.map((step) => {
              const on = selected.key === step.key;
              return (
                <Pressable
                  key={step.key}
                  onPress={() => pick(step.key)}
                  accessibilityRole="button"
                  accessibilityLabel={labelOf(step)}
                  accessibilityState={{ selected: on }}
                  style={[styles.column, { flexGrow: Math.max(1, step.seconds) }]}>
                  <View
                    style={[
                      styles.bar,
                      { height: Math.max(4, clamp(step.doneLevel) * PLOT_HEIGHT), backgroundColor: step.calm ? ramp[0] : colors.accentInk },
                      step.calm ? { borderWidth: 1, borderBottomWidth: 0, borderColor: ramp[1] } : null,
                      on ? { borderWidth: 2, borderBottomWidth: 0, borderColor: colors.ink } : null,
                    ]}
                  />
                  {step.plannedLevel ? (
                    <View style={[styles.target, { bottom: clamp(step.plannedLevel) * PLOT_HEIGHT - 1.5, backgroundColor: colors.violetInk }]} />
                  ) : null}
                  {step.kind === 'effort' ? <Mark step={step} bottom={peakOf(step) * PLOT_HEIGHT + 8} showGap={showGaps} /> : null}
                </Pressable>
              );
            })}
          </View>
        </View>

        <View style={styles.strip}>
          {chart.phases.map((phase, index) => (
            <View key={index} style={[styles.phase, { flexGrow: Math.max(1, phase.seconds), backgroundColor: colors.subtle }]}>
              <Text variant="caption" numberOfLines={1} style={styles.tiny}>
                {phase.label}
              </Text>
            </View>
          ))}
        </View>
        <View style={styles.axis}>
          {chart.ticks.map((tick, index) => (
            <Text
              key={tick.label}
              variant="caption"
              color="text3"
              tabular
              numberOfLines={1}
              style={[styles.tick, index === 0 ? { left: 0, textAlign: 'left' } : { left: tick.at * plotWidth - 30 }]}>
              {tick.label}
            </Text>
          ))}
        </View>
      </View>

      <View style={[styles.detail, { backgroundColor: colors.subtle }]}>
        <View style={styles.header}>
          <Text variant="h3">{selected.title}</Text>
          <StatusChip step={selected} />
        </View>
        <View style={styles.facts}>
          <Fact label="Prévu" value={selected.plannedLabel} />
          <Fact label="Réalisé" value={selected.doneLabel} />
          {selected.gapLabel ? (
            <Fact label="Écart" value={`${selected.gapLabel}/km`} tone={selected.status === 'off' ? 'warningInk' : selected.status === 'ok' ? 'successInk' : undefined} />
          ) : null}
          {selected.heartRate ? <Fact label="FC moyenne" value={`${selected.heartRate} bpm`} /> : null}
        </View>
      </View>
    </Card>
  );
}

/** Séance courue en plusieurs sorties : la liste des sorties, chacune ouvrable. */
export function SessionPartsCard({ session, onOpen }: { session: SessionView; onOpen: (id: string) => void }) {
  const { colors } = useTheme();
  return (
    <Card>
      <Text variant="sectionTitle">Séance en {session.parts.length} sorties</Text>
      <Text variant="small" style={styles.partsNote}>
        La montre a été arrêtée entre les parties : elles sont lues ensemble pour comparer au prévu.
      </Text>
      {session.parts.map((part) => (
        <Pressable
          key={part.id}
          disabled={part.current}
          onPress={() => onOpen(part.id)}
          accessibilityRole={part.current ? undefined : 'button'}
          accessibilityLabel={`${part.label}, ${part.detail}${part.current ? ', cette sortie' : ', ouvrir'}`}
          style={[styles.partRow, { borderTopColor: colors.border }]}>
          <View style={styles.partText}>
            <Text variant="h3">{part.label}</Text>
            <Text variant="small" tabular>
              {part.detail}
            </Text>
          </View>
          {part.current ? <Chip label="Cette sortie" /> : <Icon name="chevronRight" size={18} color={colors.text3} />}
        </Pressable>
      ))}
    </Card>
  );
}

const REPS_HEIGHT = 120;
const REP_MIN_WIDTH = 38;

/** Les répétitions une à une, centrées sur la cible : au-dessus plus vite, en dessous plus lent. */
export function StepRepsCard({ chart, width }: { chart: StepChart; width: number }) {
  const { colors } = useTheme();
  if (chart.reps.length < 2) return null;
  const inner = Math.max(width, chart.reps.length * REP_MIN_WIDTH);
  const band = (chart.tolerance / chart.gapRange) * REPS_HEIGHT;

  return (
    <Card>
      <Text variant="sectionTitle">Les {chart.reps.length} répétitions</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} scrollEnabled={inner > width} style={styles.repsScroll}>
        <View style={{ width: inner }}>
          <View style={{ height: REPS_HEIGHT }}>
            <View style={[styles.band, { top: (REPS_HEIGHT - band) / 2, height: band, backgroundColor: colors.successSoft }]} />
            <View style={[styles.center, { top: REPS_HEIGHT / 2 - 1, backgroundColor: colors.violetInk }]} />
            <Text variant="caption" color="text3" style={[styles.tiny, styles.sideUp]}>
              Plus vite
            </Text>
            <Text variant="caption" color="text3" style={[styles.tiny, styles.sideDown]}>
              Plus lent
            </Text>
            <View style={styles.repsRow}>
              {chart.reps.map((step) => {
                // Écart positif = plus lent = sous la ligne.
                const ratio = Math.max(-1, Math.min(1, (step.gap ?? 0) / chart.gapRange));
                return (
                  <View key={step.key} style={styles.repCell}>
                    <View style={{ position: 'absolute', top: REPS_HEIGHT / 2 + ratio * (REPS_HEIGHT / 2) * 0.92 - 6 }}>
                      <Dot off={step.status === 'off'} size={12} />
                    </View>
                  </View>
                );
              })}
            </View>
          </View>
          <View style={[styles.repsTable, { borderTopColor: colors.border }]}>
            {chart.reps.map((step) => (
              <View
                key={step.key}
                style={styles.repCell}
                accessible
                accessibilityLabel={`Répétition ${step.rep} : ${step.donePace ? formatPace(step.donePace) : ''} au kilomètre, ${step.gapSentence ?? ''}`}>
                <Text variant="overline">{step.rep}</Text>
                <Text variant="caption" color="ink" tabular style={styles.repPace}>
                  {step.donePace ? formatPace(step.donePace) : '—'}
                </Text>
                <Text variant="caption" color={step.status === 'off' ? 'warningInk' : 'text2'} tabular style={styles.tiny}>
                  {step.gapLabel}
                </Text>
                {step.heartRate ? (
                  <Text variant="caption" color="text3" tabular style={styles.tiny}>
                    {step.heartRate}
                  </Text>
                ) : null}
              </View>
            ))}
          </View>
        </View>
      </ScrollView>
      <View style={styles.legend}>
        <LegendItem label="Allure prévue">
          <View style={[styles.keyLine, { backgroundColor: colors.violetInk }]} />
        </LegendItem>
        <LegendItem label={`Cible à ± ${chart.tolerance} s/km`}>
          <View style={[styles.key, { backgroundColor: colors.successSoft, borderWidth: 1, borderColor: colors.success }]} />
        </LegendItem>
        {chart.reps.some((step) => step.heartRate) ? <Text variant="caption">Dernière ligne : FC moyenne</Text> : null}
      </View>
    </Card>
  );
}

/** Le tableau du coach : une ligne par phase. */
export function StepPhasesCard({ chart }: { chart: StepChart }) {
  const { colors } = useTheme();
  if (!chart.rows.length) return null;
  return (
    <Card>
      <Text variant="sectionTitle">Phase par phase</Text>
      {chart.rows.map((row, index) => (
        <View key={row.label} style={[styles.phaseRow, index ? { borderTopWidth: 1, borderTopColor: colors.border } : null]}>
          <View style={styles.header}>
            <Text variant="h3">{row.label}</Text>
            {row.gap ? (
              <Chip label={row.gap} tone={row.status === 'ok' ? 'success' : row.status === 'off' ? 'warning' : 'neutral'} />
            ) : row.status === 'missed' ? (
              <Chip label="Pas fait" tone="warning" />
            ) : null}
          </View>
          <Text variant="small" tabular>
            Prévu : {row.planned}
          </Text>
          <Text variant="small" color="ink" tabular>
            Réalisé : {row.done}
          </Text>
        </View>
      ))}
    </Card>
  );
}

const PAIR_MIN_WIDTH = 30;

/** Vue de l'athlète : pour chaque étape, la barre prévue (violet) à côté de la barre réalisée (bleu). */
export function StepPairsCard({ chart, width, byCoach }: { chart: StepChart; width: number; byCoach?: boolean }) {
  const { colors } = useTheme();
  const [selected, pick] = useSelection(chart, chart.pairs);
  if (!chart.pairs.length) return null;
  const inner = Math.max(width, chart.pairs.length * PAIR_MIN_WIDTH);
  const showGaps = inner / chart.pairs.length >= 28;

  return (
    <Card>
      <Text variant="sectionTitle">Prévu et réalisé</Text>
      <View style={styles.legend}>
        <LegendItem label={byCoach ? 'Prévu par ton coach' : 'Prévu'}>
          <View style={[styles.key, { backgroundColor: colors.violet }]} />
        </LegendItem>
        <LegendItem label="Réalisé">
          <View style={[styles.key, { backgroundColor: colors.accentInk }]} />
        </LegendItem>
        <LegendItem label="Dans la cible">
          <Dot />
        </LegendItem>
        <LegendItem label="Hors cible, écart en s/km">
          <Dot off />
        </LegendItem>
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} scrollEnabled={inner > width}>
        <View style={{ width: inner }}>
          <View style={[styles.plot, { borderBottomColor: colors.borderStrong }]}>
            <View style={styles.bars}>
              {chart.pairs.map((step) => {
                const on = selected.key === step.key;
                return (
                  <Pressable
                    key={step.key}
                    onPress={() => pick(step.key)}
                    accessibilityRole="button"
                    accessibilityLabel={labelOf(step)}
                    accessibilityState={{ selected: on }}
                    style={styles.group}>
                    <View style={[styles.pair, on ? { backgroundColor: colors.subtle } : null]}>
                      <View style={[styles.pairBar, { height: Math.max(4, clamp(step.plannedLevel ?? 0) * PLOT_HEIGHT), backgroundColor: colors.violet }]} />
                      <View
                        style={[
                          styles.pairBar,
                          { height: step.status === 'missed' ? 0 : Math.max(4, clamp(step.doneLevel) * PLOT_HEIGHT), backgroundColor: colors.accentInk },
                        ]}
                      />
                    </View>
                    <Mark step={step} bottom={peakOf(step) * PLOT_HEIGHT + 8} showGap={showGaps} />
                  </Pressable>
                );
              })}
            </View>
          </View>
          <View style={styles.names}>
            {chart.pairs.map((step) => (
              <Text
                key={step.key}
                variant="caption"
                color={selected.key === step.key ? 'ink' : 'text3'}
                tabular
                numberOfLines={1}
                style={[styles.tiny, styles.name]}>
                {step.short}
              </Text>
            ))}
          </View>
        </View>
      </ScrollView>

      <View style={[styles.detail, { backgroundColor: colors.subtle }]}>
        <View style={styles.header}>
          <Text variant="h3">{selected.title}</Text>
          <StatusChip step={selected} />
        </View>
        <View style={styles.facts}>
          <Fact label="Prévu" value={selected.plannedLabel} />
          <Fact label="Réalisé" value={selected.doneLabel} />
        </View>
        {selected.gapSentence ? (
          <Text variant="small" style={styles.sentence}>
            {selected.gapSentence}
          </Text>
        ) : null}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' },
  legend: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, rowGap: 6, marginTop: 10 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  key: { width: 12, height: 12, borderRadius: 3 },
  keyLine: { width: 16, height: 3, borderRadius: 2 },
  plot: { height: PLOT_HEIGHT, marginTop: HEADROOM + 6, borderBottomWidth: 1 },
  gridLine: { position: 'absolute', left: 0, right: 0, borderTopWidth: 1, borderStyle: 'dashed' },
  gridLabel: { position: 'absolute', left: -GUTTER, top: -8, width: GUTTER - 6, textAlign: 'right', fontSize: 11 },
  bars: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, flexDirection: 'row' },
  column: { flexBasis: 0, minWidth: 3, height: PLOT_HEIGHT },
  bar: { position: 'absolute', left: 1, right: 1, bottom: 0, borderTopLeftRadius: 4, borderTopRightRadius: 4 },
  target: { position: 'absolute', left: -1, right: -1, height: 3, borderRadius: 2 },
  mark: { position: 'absolute', left: -24, right: -24, alignItems: 'center', gap: 3 },
  gap: { fontSize: 11, lineHeight: 14, fontFamily: 'Poppins_600SemiBold' },
  tiny: { fontSize: 11, lineHeight: 15 },
  strip: { flexDirection: 'row', gap: 2, marginTop: 8 },
  phase: { flexBasis: 0, minWidth: 0, paddingHorizontal: 4, paddingVertical: 3, borderRadius: 6, alignItems: 'center' },
  axis: { height: 18, marginTop: 6 },
  tick: { position: 'absolute', width: 60, textAlign: 'center', fontSize: 11 },
  detail: { marginTop: 14, padding: 12, borderRadius: radius.md },
  facts: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 24, rowGap: 8, marginTop: 8 },
  fact: { gap: 2 },
  sentence: { marginTop: 8 },
  repsScroll: { marginTop: 12 },
  band: { position: 'absolute', left: 0, right: 0, borderRadius: 4 },
  center: { position: 'absolute', left: 0, right: 0, height: 2 },
  sideUp: { position: 'absolute', left: 0, top: 0 },
  sideDown: { position: 'absolute', left: 0, bottom: 0 },
  repsRow: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, flexDirection: 'row' },
  repsTable: { flexDirection: 'row', marginTop: 8, paddingTop: 8, borderTopWidth: 1 },
  repCell: { flex: 1, alignItems: 'center', gap: 2 },
  repPace: { fontFamily: 'Poppins_600SemiBold', fontSize: 13 },
  phaseRow: { paddingVertical: 10, gap: 2 },
  partsNote: { marginTop: 4, marginBottom: 10 },
  partRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, borderTopWidth: 1 },
  partText: { flex: 1, gap: 2 },
  group: { flex: 1, height: PLOT_HEIGHT, alignItems: 'center' },
  pair: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'center',
    gap: 2,
    width: '100%',
    maxWidth: 52,
    height: PLOT_HEIGHT,
    paddingHorizontal: 3,
    borderTopLeftRadius: 6,
    borderTopRightRadius: 6,
  },
  pairBar: { flex: 1, borderTopLeftRadius: 4, borderTopRightRadius: 4 },
  names: { flexDirection: 'row', marginTop: 6 },
  name: { flex: 1, textAlign: 'center' },
});

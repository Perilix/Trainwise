import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Modal, Platform, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';

import { BackBar, Button, Card, ChoicePill, Field, FormError, Icon, IconButton, Screen, Section, StateView, Text, useToast } from '@/components/ui';
import { tintOf } from '@/features/coach/group-colors';
import { useTemplates, type TemplateRow } from '@/features/coach/templates';
import { DAY_LABELS, DAY_NAMES, PREPA_COLORS, SPORT_FILTERS, WEEK_TYPES, subtypeLabel, type SportKey } from '@/features/prepas/prepas';
import { SessionTypeCard, SportTile, SubtypeChip } from '@/features/prepas/session-type-card';
import { templateMeta, usePrepa, usePrepaActions } from '@/features/prepas/queries';
import type { ApiPrepa, ApiWeekType } from '@/lib/api-types';
import { useTheme } from '@/theme/theme-provider';
import { layout, radius } from '@/theme/tokens';

/** Une séance posée dans la grille : ce qu'il faut pour l'afficher et l'enregistrer. */
type Slot = { id: string; name: string; meta: string; sport: SportKey; sessionType?: string };
/** Une semaine en cours d'édition : son type et une séance au plus par jour. */
type Week = { type: ApiWeekType | null; days: (Slot | null)[] };

const emptyWeek = (): Week => ({ type: null, days: Array.from({ length: 7 }, () => null) });

/**
 * Éditeur de prépa sur téléphone : pas de glisser-déposer, tout se fait au
 * toucher. Un jour vide ouvre la bibliothèque ; les flèches d'une séance
 * l'échangent avec le jour voisin.
 */
export default function PrepaEditorScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { data: prepa, loading, error, refetch } = usePrepa(id);

  // Le formulaire ne se monte qu'une fois la prépa chargée : il s'initialise avec elle, sans effet de synchronisation.
  if (id && !prepa) {
    return (
      <Screen>
        <BackBar title="Prépa" />
        <StateView loading={loading} error={error} onRetry={refetch} />
      </Screen>
    );
  }
  return <PrepaForm key={id ?? 'nouvelle'} id={id} initial={prepa ?? null} />;
}

const toDraft = (prepa: ApiPrepa): Week[] =>
  prepa.weeks.map((week) => {
    const draft = { ...emptyWeek(), type: week.type };
    for (const session of week.sessions) {
      if (session.template && !draft.days[session.day]) draft.days[session.day] = { id: session.template._id, name: session.template.name, meta: templateMeta(session.template), sport: session.template.sport, sessionType: session.template.sessionType };
    }
    return draft;
  });

function PrepaForm({ id, initial }: { id?: string; initial: ApiPrepa | null }) {
  const router = useRouter();
  const { colors } = useTheme();
  const toast = useToast();
  const { data: groups } = useTemplates();
  const { savePrepa } = usePrepaActions();

  const [name, setName] = useState(() => initial?.name ?? '');
  const [description, setDescription] = useState(() => initial?.description ?? '');
  const [color, setColor] = useState<string>(() => initial?.color ?? 'bleu');
  const [sport, setSport] = useState<SportKey | 'all'>('all');
  const { width } = useWindowDimensions();
  const [weeks, setWeeks] = useState<Week[]>(() => (initial ? toDraft(initial) : [emptyWeek(), emptyWeek(), emptyWeek(), emptyWeek()]));
  const [picker, setPicker] = useState<{ week: number; day: number } | null>(null);
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const updateWeek = (index: number, change: (week: Week) => Week) => setWeeks((list) => list.map((week, position) => (position === index ? change(week) : week)));
  const setDay = (week: number, day: number, slot: Slot | null) => updateWeek(week, (item) => ({ ...item, days: item.days.map((current, index) => (index === day ? slot : current)) }));

  /** Échange la séance avec le jour voisin : c'est le « déplacer » du téléphone. */
  const move = (week: number, day: number, delta: -1 | 1) =>
    updateWeek(week, (item) => {
      const target = day + delta;
      if (target < 0 || target > 6) return item;
      const days = [...item.days];
      [days[day], days[target]] = [days[target], days[day]];
      return { ...item, days };
    });

  const duplicateWeek = (index: number) => {
    if (weeks.length >= 52) return toast.error('Une prépa ne dépasse pas 52 semaines.');
    setWeeks((list) => [...list.slice(0, index + 1), { type: list[index].type, days: [...list[index].days] }, ...list.slice(index + 1)]);
  };

  const pick = (row: TemplateRow) => {
    if (picker) setDay(picker.week, picker.day, { id: row.id, name: row.name, meta: row.meta, sport: row.sport, sessionType: row.sessionType });
    setPicker(null);
  };

  const total = weeks.reduce((sum, week) => sum + week.days.filter(Boolean).length, 0);

  const submit = async () => {
    if (!name.trim()) return setSaveError('Donnez un nom à la prépa.');
    setSaving(true);
    setSaveError(null);
    try {
      await savePrepa(id, {
        name: name.trim(),
        description: description.trim(),
        color,
        weeks: weeks.map((week) => ({ type: week.type, sessions: week.days.flatMap((slot, day) => (slot ? [{ day, template: slot.id }] : [])) })),
      });
      toast.success(`« ${name.trim()} » enregistrée`);
      router.back();
    } catch (reason) {
      setSaveError(reason instanceof Error ? reason.message : 'Enregistrement impossible.');
      setSaving(false);
    }
  };

  const needle = search.trim().toLowerCase();
  const choices = (groups ?? []).flatMap((group) => group.templates).filter((row) => (sport === 'all' || row.sport === sport) && (!needle || row.name.toLowerCase().includes(needle)));

  return (
    <Screen
      footer={
        <View style={styles.footer}>
          <FormError message={saveError} />
          <Button label={saving ? 'Enregistrement…' : `Enregistrer · ${total} séance${total > 1 ? 's' : ''}`} fullWidth disabled={saving} onPress={submit} />
        </View>
      }>
      <BackBar title={id ? 'Modifier la prépa' : 'Nouvelle prépa'} />

      <Section style={styles.fields}>
        <Field label="Nom" placeholder="Prépa 10 km" maxLength={80} value={name} onChangeText={setName} />
        <Field label="Description (facultatif)" placeholder="Objectif, public, particularités" maxLength={500} value={description} onChangeText={setDescription} />
        <View style={styles.colorField}>
          <Text variant="caption" color="ink">
            Couleur dans le planning de l’athlète
          </Text>
          <View accessibilityRole="radiogroup" accessibilityLabel="Couleur dans le planning de l’athlète" style={styles.swatches}>
            {PREPA_COLORS.map((option) => {
              // Les ronds sont ceux d'un groupe : mêmes teintes, dans les deux thèmes.
              const tint = tintOf(option.value);
              const on = color === option.value;
              return (
                <Pressable
                  key={option.value}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on }}
                  accessibilityLabel={option.label}
                  onPress={() => setColor(option.value)}
                  style={[styles.swatch, { backgroundColor: tint.soft, borderColor: on ? tint.ink : 'transparent' }]}>
                  {on ? <Icon name="check" size={16} color={tint.ink} strokeWidth={2.5} /> : null}
                </Pressable>
              );
            })}
          </View>
        </View>
      </Section>

      <Section style={styles.weeks}>
        {weeks.map((week, w) => (
          <Card key={w} padding={0}>
            <View style={styles.weekHead}>
              <Text variant="h3" style={styles.flex}>
                Semaine {w + 1}
              </Text>
              <IconButton icon="copy" size={36} accessibilityLabel={`Dupliquer la semaine ${w + 1}`} onPress={() => duplicateWeek(w)} />
              <IconButton icon="trash" size={36} accessibilityLabel={`Supprimer la semaine ${w + 1}`} onPress={() => setWeeks((list) => list.filter((_, index) => index !== w))} />
            </View>
            <View accessibilityRole="radiogroup" accessibilityLabel={`Type de la semaine ${w + 1}`} style={styles.types}>
              {WEEK_TYPES.map((type) => (
                <ChoicePill
                  key={type.value}
                  role="radio"
                  label={type.label}
                  selected={week.type === type.value}
                  onPress={() => updateWeek(w, (item) => ({ ...item, type: item.type === type.value ? null : type.value }))}
                />
              ))}
            </View>
            {week.days.map((slot, d) => (
              <View key={d} style={[styles.day, { borderTopColor: colors.border }]}>
                <Text variant="overline" style={styles.dayLabel}>
                  {DAY_LABELS[d]}
                </Text>
                {slot ? (
                  <>
                    <SportTile sport={slot.sport} sessionType={slot.sessionType} size={32} />
                    <View style={styles.slotText}>
                      <Text variant="h3" numberOfLines={1}>
                        {slot.name}
                      </Text>
                      <SubtypeChip sport={slot.sport} sessionType={slot.sessionType} />
                    </View>
                    {d > 0 ? <IconButton icon="chevronUp" size={36} accessibilityLabel={`Déplacer ${slot.name} au ${DAY_NAMES[d - 1]}`} onPress={() => move(w, d, -1)} /> : null}
                    {d < 6 ? <IconButton icon="chevronDown" size={36} accessibilityLabel={`Déplacer ${slot.name} au ${DAY_NAMES[d + 1]}`} onPress={() => move(w, d, 1)} /> : null}
                    <IconButton icon="x" size={36} accessibilityLabel={`Retirer ${slot.name} du ${DAY_NAMES[d]}`} onPress={() => setDay(w, d, null)} />
                  </>
                ) : (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Ajouter une séance le ${DAY_NAMES[d]} de la semaine ${w + 1}`}
                    onPress={() => {
                      setSearch('');
                      setPicker({ week: w, day: d });
                    }}
                    style={[styles.add, { borderColor: colors.borderStrong }]}>
                    <Icon name="plus" size={16} color={colors.text2} strokeWidth={2} />
                    <Text variant="small">Ajouter une séance</Text>
                  </Pressable>
                )}
              </View>
            ))}
          </Card>
        ))}
        <Button label="Ajouter une semaine" icon="plus" variant="secondary" onPress={() => setWeeks((list) => [...list, emptyWeek()])} />
      </Section>

      <Modal visible={picker !== null} animationType="slide" presentationStyle={Platform.OS === 'ios' ? 'pageSheet' : 'fullScreen'} onRequestClose={() => setPicker(null)}>
        <View style={[styles.sheet, { backgroundColor: colors.bg }]}>
          <View style={styles.sheetHead}>
            <Text variant="h2" style={styles.flex}>
              {picker ? `Séance du ${DAY_NAMES[picker.day]}, semaine ${picker.week + 1}` : ''}
            </Text>
            <IconButton icon="x" size={40} accessibilityLabel="Fermer" onPress={() => setPicker(null)} />
          </View>
          <View accessibilityRole="radiogroup" accessibilityLabel="Filtrer par sport" style={styles.sports}>
            {SPORT_FILTERS.map((option) => (
              <ChoicePill key={option.value} role="radio" label={option.label} selected={sport === option.value} onPress={() => setSport(option.value)} />
            ))}
          </View>
          <Field icon="search" placeholder="Rechercher une séance" accessibilityLabel="Rechercher une séance" value={search} onChangeText={setSearch} />
          <ScrollView contentContainerStyle={styles.choices} keyboardShouldPersistTaps="handled">
            {choices.map((row) => (
              <Card key={row.id} onPress={() => pick(row)} accessibilityLabel={`${row.name}, ${subtypeLabel(row.sport, row.sessionType)}, ${row.meta}`}>
                <SessionTypeCard name={row.name} sport={row.sport} sessionType={row.sessionType} meta={row.meta} segments={row.segments} profileWidth={Math.min(width, 640) - layout.gutter * 2 - 34} />
              </Card>
            ))}
            {!choices.length ? <Text variant="body2">{groups ? 'Aucune séance type ne correspond.' : 'Chargement…'}</Text> : null}
          </ScrollView>
        </View>
      </Modal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  fields: { gap: 12, paddingBottom: 18 },
  colorField: { gap: 8 },
  swatches: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  swatch: { width: 38, height: 38, borderRadius: 19, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  slotText: { flex: 1, gap: 3, alignItems: 'flex-start' },
  sports: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  weeks: { gap: 12 },
  weekHead: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingLeft: 14, paddingRight: 6, paddingTop: 8 },
  types: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingHorizontal: 14, paddingBottom: 12, paddingTop: 4 },
  day: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 56, paddingLeft: 14, paddingRight: 6, paddingVertical: 6, borderTopWidth: 1 },
  dayLabel: { width: 32 },
  add: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, height: 44, paddingHorizontal: 12, marginRight: 8, borderRadius: radius.md, borderWidth: 1, borderStyle: 'dashed' },
  footer: { gap: 8, paddingHorizontal: layout.gutter, paddingTop: 12, paddingBottom: 8 },
  sheet: { flex: 1, padding: layout.gutter, gap: 12 },
  sheetHead: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 8 },
  choices: { gap: 8, paddingBottom: 32 },
});

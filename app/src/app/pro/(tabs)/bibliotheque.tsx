import { useFocusEffect, useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';

import { Button, Card, ChoicePill, Field, Icon, Screen, Section, StateView, Text, type IconName } from '@/components/ui';
import { useSpace } from '@/features/auth/session';
import { TemplateItem } from '@/features/coach/template-item';
import { useTemplates, type TemplateRow } from '@/features/coach/templates';
import { usePrepas } from '@/features/prepas/queries';
import { MainAppBar } from '@/features/shell/main-app-bar';
import { useTheme } from '@/theme/theme-provider';
import { layout, radius } from '@/theme/tokens';

type SportFilter = 'all' | TemplateRow['sport'];

const FILTERS: { value: SportFilter; label: string }[] = [
  { value: 'all', label: 'Toutes' },
  { value: 'running', label: 'Course' },
  { value: 'strength', label: 'Muscu' },
  { value: 'bike', label: 'Vélo' },
  { value: 'swim', label: 'Natation' },
];

/** Raccourci vers une autre bibliothèque (prépas, exercices) ; `tint` = couleur de l'espace. */
function Shortcut({ icon, label, detail, tint, wide, onPress }: { icon: IconName; label: string; detail: string; tint?: string | null; wide: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  const tile = (
    <View style={[styles.shortcutTile, { backgroundColor: tint ?? colors.subtle }]}>
      <Icon name={icon} size={18} color={tint ? '#FFFFFF' : colors.primary} />
    </View>
  );
  const text = (
    <View style={styles.shortcutText}>
      <Text variant="h3" numberOfLines={1}>
        {label}
      </Text>
      <Text variant="caption" numberOfLines={1}>
        {detail}
      </Text>
    </View>
  );
  const chevron = <Icon name="chevronRight" size={18} color={colors.text3} />;

  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${label}. ${detail}`} onPress={onPress} style={styles.shortcut}>
      <Card padding={12} style={wide ? styles.shortcutWide : styles.shortcutCard}>
        {wide ? (
          <>
            {tile}
            {text}
            {chevron}
          </>
        ) : (
          <>
            <View style={styles.shortcutTop}>
              {tile}
              {chevron}
            </View>
            {text}
          </>
        )}
      </Card>
    </Pressable>
  );
}

function prepaCount(count: number | undefined) {
  if (count === undefined) return 'Plans d’entraînement';
  if (count === 0) return 'Aucun plan pour l’instant';
  return count === 1 ? '1 plan d’entraînement' : `${count} plans d’entraînement`;
}

export default function LibraryScreen() {
  const router = useRouter();
  const { hasFeature, color: spaceColor } = useSpace();
  const withPrepas = hasFeature('prepas');
  const prepas = usePrepas(withPrepas);
  const { width } = useWindowDimensions();
  const { data, loading, error, refetch } = useTemplates();
  const [sport, setSport] = useState<SportFilter>('all');
  const [search, setSearch] = useState('');

  // Les séances types peuvent être modifiées depuis le web entre deux visites.
  useFocusEffect(refetch);
  useFocusEffect(prepas.refetch);

  const needle = search.trim().toLowerCase();
  const filtering = needle.length > 0 || sport !== 'all';
  const groups = (data ?? [])
    .map((group) => ({ ...group, templates: group.templates.filter((row) => (sport === 'all' || row.sport === sport) && (!needle || row.name.toLowerCase().includes(needle))) }))
    .filter((group) => group.templates.length > 0);
  const profileWidth = width - layout.gutter * 2 - 32 - 48;

  return (
    <Screen tabs>
      <MainAppBar />
      <Section style={styles.heading}>
        <View style={styles.titleRow}>
          <Text variant="h1">Bibliothèque</Text>
          <Button label="Nouvelle" icon="plus" size="sm" onPress={() => router.push('/pro/seance-type/editeur')} />
        </View>
        <View style={styles.shortcuts}>
          {withPrepas ? (
            <Shortcut icon="calendar" label="Prépas" detail={prepaCount(prepas.data?.length)} tint={spaceColor} wide={false} onPress={() => router.push('/pro/prepas')} />
          ) : null}
          <Shortcut icon="dumbbell" label="Exercices" detail="Catalogue de muscu" wide={!withPrepas} onPress={() => router.push('/pro/exercices')} />
        </View>
      </Section>

      <Section style={styles.filters}>
        <Text variant="sectionTitle">Séances types</Text>
        {/* Cinq sports : des pastilles qui passent à la ligne plutôt qu'un sélecteur écrasé. */}
        <View accessibilityRole="radiogroup" style={styles.pills}>
          {FILTERS.map((option) => (
            <ChoicePill key={option.value} role="radio" label={option.label} selected={sport === option.value} onPress={() => setSport(option.value)} />
          ))}
        </View>
        <Field icon="search" placeholder="Rechercher une séance" accessibilityLabel="Rechercher une séance" value={search} onChangeText={setSearch} />
      </Section>

      {data ? (
        groups.length ? (
          groups.map((group) => (
            <Section key={group.label} style={styles.group}>
              <Text variant="sectionTitle" style={styles.groupLabel}>
                {group.label}
              </Text>
              <Card padding={0} style={styles.list}>
                {group.templates.map((row, index) => (
                  <TemplateItem
                    key={row.id}
                    row={row}
                    divided={index > 0}
                    profileWidth={profileWidth}
                    onPress={() => router.push({ pathname: '/pro/seance-type/[id]', params: { id: row.id } })}
                  />
                ))}
              </Card>
            </Section>
          ))
        ) : (
          <Section>
            <Card>
              <Text variant="body2">
                {filtering ? 'Aucune séance ne correspond à ces filtres.' : 'Aucune séance type pour l’instant. Créez votre première séance avec « Nouvelle ».'}
              </Text>
            </Card>
          </Section>
        )
      ) : (
        <StateView loading={loading} error={error} onRetry={refetch} />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  heading: { gap: 14, paddingTop: 4, paddingBottom: 18 },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  filters: { gap: 10, paddingBottom: 18 },
  group: { paddingBottom: 16 },
  groupLabel: { marginBottom: 8 },
  list: { paddingHorizontal: 16 },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  shortcuts: { flexDirection: 'row', alignItems: 'stretch', gap: 10 },
  shortcut: { flex: 1, minWidth: 0 },
  shortcutCard: { flex: 1, gap: 10 },
  shortcutWide: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  shortcutTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  shortcutTile: { width: 36, height: 36, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  shortcutText: { flex: 1, minWidth: 0 },
});

import { useRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, TextInput, View, type TextInputInstance, type TextInputProps } from 'react-native';

import { Icon, Text, type IconName } from '@/components/ui';
import { useTheme } from '@/theme/theme-provider';
import { radius } from '@/theme/tokens';
import { fontFamily } from '@/theme/typography';

/** Titre de bloc d'un écran de mise en route. */
export function BlockTitle({ children }: { children: string }) {
  return (
    <Text variant="sectionTitle" style={styles.blockTitle}>
      {children}
    </Text>
  );
}

/** Carte pleine à bord fin, sans marge intérieure : les lignes posent la leur. */
export function Sheet({ children }: { children: ReactNode }) {
  const { colors } = useTheme();
  return <View style={[styles.sheet, { backgroundColor: colors.surface, borderColor: colors.border }]}>{children}</View>;
}

function CheckMark({ selected }: { selected: boolean }) {
  const { colors } = useTheme();
  if (!selected) return <View style={[styles.checkOff, { borderColor: colors.borderStrong }]} />;
  return (
    <View style={[styles.checkOn, { backgroundColor: colors.primary }]}>
      <Icon name="check" size={14} color={colors.onPrimary} />
    </View>
  );
}

/** Grande carte à cocher d'un sport. */
export function SportCard({ icon, title, hint, selected, onPress }: { icon: IconName; title: string; hint: string; selected: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: selected }}
      accessibilityLabel={title}
      onPress={onPress}
      style={[styles.sportCard, { backgroundColor: colors.surface, borderColor: selected ? colors.primary : colors.border }]}>
      <View style={[styles.tile, { backgroundColor: colors.subtle }]}>
        <Icon name={icon} size={24} color={colors.ink} />
      </View>
      <View style={styles.flex}>
        <Text variant="h3">{title}</Text>
        <Text variant="small">{hint}</Text>
      </View>
      <CheckMark selected={selected} />
    </Pressable>
  );
}

type Choice<T extends string> = { value: T; label: string; hint?: string };

/** Choix unique en lignes, chacune avec son explication. */
export function RadioRows<T extends string>({ options, value, onChange }: { options: readonly Choice<T>[]; value: T | ''; onChange: (value: T) => void }) {
  const { colors } = useTheme();
  return (
    <Sheet>
      <View accessibilityRole="radiogroup">
        {options.map((option, index) => (
          <Pressable
            key={option.value}
            accessibilityRole="radio"
            accessibilityState={{ selected: value === option.value }}
            onPress={() => onChange(option.value)}
            style={[styles.radioRow, index > 0 && { borderTopWidth: 1, borderTopColor: colors.border }]}>
            <View style={styles.flex}>
              <Text variant="h3">{option.label}</Text>
              {option.hint ? <Text variant="small">{option.hint}</Text> : null}
            </View>
            <CheckMark selected={value === option.value} />
          </Pressable>
        ))}
      </View>
    </Sheet>
  );
}

/** Pastilles à coins doux : un ou plusieurs choix selon `role`. */
export function OptionChips<T extends string>({
  options,
  selected,
  onToggle,
  role = 'checkbox',
}: {
  options: readonly Choice<T>[];
  selected: readonly string[];
  onToggle: (value: T) => void;
  role?: 'radio' | 'checkbox';
}) {
  const { colors } = useTheme();
  return (
    <View accessibilityRole={role === 'radio' ? 'radiogroup' : undefined} style={styles.chips}>
      {options.map((option) => {
        const on = selected.includes(option.value);
        return (
          <Pressable
            key={option.value}
            accessibilityRole={role}
            accessibilityState={role === 'radio' ? { selected: on } : { checked: on }}
            onPress={() => onToggle(option.value)}
            style={[styles.chip, { backgroundColor: on ? colors.primary : colors.surface, borderColor: on ? colors.primary : colors.border }]}>
            <Text style={{ fontSize: 14, lineHeight: 20, fontFamily: on ? fontFamily.semibold : fontFamily.medium, color: on ? colors.onPrimary : colors.ink }}>{option.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Compteur moins / plus pour un nombre de séances. */
export function Stepper({ label, hint, value, min = 1, max = 14, onChange }: { label: string; hint: string; value: number; min?: number; max?: number; onChange: (value: number) => void }) {
  const { colors } = useTheme();
  const button = (icon: IconName, next: number, name: string) => {
    const disabled = next < min || next > max;
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={name}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={() => onChange(next)}
        style={({ pressed }) => [styles.stepButton, { backgroundColor: colors.subtle, opacity: disabled ? 0.4 : 1 }, pressed && styles.pressed]}>
        <Icon name={icon} size={20} color={colors.ink} />
      </Pressable>
    );
  };
  return (
    <Sheet>
      <View style={styles.stepper}>
        <View style={styles.flex}>
          <Text variant="h3">{label}</Text>
          <Text variant="small">{hint}</Text>
        </View>
        {button('minus', value - 1, 'Une de moins')}
        <Text accessibilityLabel={`${value}`} style={[styles.stepValue, { color: colors.ink }]}>
          {value}
        </Text>
        {button('plus', value + 1, 'Une de plus')}
      </View>
    </Sheet>
  );
}

/** Ligne « libellé, valeur, unité » : la saisie se fait à droite, dans la ligne. */
export function ValueRow({ label, unit, first, wide, ...input }: TextInputProps & { label: string; unit?: string; first?: boolean; wide?: boolean }) {
  const { colors } = useTheme();
  const ref = useRef<TextInputInstance>(null);
  return (
    <Pressable accessible={false} onPress={() => ref.current?.focus()} style={[styles.valueRow, !first && { borderTopWidth: 1, borderTopColor: colors.border }]}>
      <Text style={[styles.valueLabel, { color: colors.ink }]}>{label}</Text>
      <TextInput
        ref={ref}
        accessibilityLabel={unit ? `${label}, en ${unit}` : label}
        placeholderTextColor={colors.text3}
        selectionColor={colors.accent}
        {...input}
        style={[styles.valueInput, wide && styles.flex, { color: colors.ink }]}
      />
      {unit ? <Text style={[styles.valueUnit, { color: colors.text3 }]}>{unit}</Text> : null}
    </Pressable>
  );
}

/** Date en trois cases, jour / mois / année : pas de format à deviner. */
export function DateRow({ label, day, month, year, onChange }: { label: string; day: string; month: string; year: string; onChange: (part: 'day' | 'month' | 'year', value: string) => void }) {
  const { colors } = useTheme();
  const monthRef = useRef<TextInputInstance>(null);
  const yearRef = useRef<TextInputInstance>(null);
  const digits = (value: string) => value.replace(/\D/g, '');
  const box = { color: colors.ink, backgroundColor: colors.subtle };
  const slash = <Text style={{ color: colors.text3 }}>/</Text>;
  return (
    <View style={[styles.valueRow, { borderTopWidth: 1, borderTopColor: colors.border }]}>
      <Text style={[styles.valueLabel, { color: colors.ink }]}>{label}</Text>
      <View style={styles.dateParts}>
        <TextInput
          accessibilityLabel="Jour"
          placeholder="JJ"
          placeholderTextColor={colors.text3}
          keyboardType="number-pad"
          maxLength={2}
          value={day}
          onChangeText={(text) => {
            const next = digits(text);
            onChange('day', next);
            if (next.length === 2) monthRef.current?.focus();
          }}
          style={[styles.dateBox, box]}
        />
        {slash}
        <TextInput
          ref={monthRef}
          accessibilityLabel="Mois"
          placeholder="MM"
          placeholderTextColor={colors.text3}
          keyboardType="number-pad"
          maxLength={2}
          value={month}
          onChangeText={(text) => {
            const next = digits(text);
            onChange('month', next);
            if (next.length === 2) yearRef.current?.focus();
          }}
          style={[styles.dateBox, box]}
        />
        {slash}
        <TextInput
          ref={yearRef}
          accessibilityLabel="Année"
          placeholder="AAAA"
          placeholderTextColor={colors.text3}
          keyboardType="number-pad"
          maxLength={4}
          value={year}
          onChangeText={(text) => onChange('year', digits(text))}
          style={[styles.dateBox, styles.dateYear, box]}
        />
      </View>
    </View>
  );
}

/** Lien d'aide qui déplie son explication sur place. */
export function HelpLink({ label, children }: { label: string; children: string }) {
  const [open, setOpen] = useState(false);
  return (
    <View style={styles.help}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} hitSlop={10} onPress={() => setOpen((value) => !value)}>
        <Text color="accentInk" style={styles.helpLabel}>
          {label}
        </Text>
      </Pressable>
      {open ? (
        <Text variant="small" style={styles.helpText}>
          {children}
        </Text>
      ) : null}
    </View>
  );
}

/** Les sept jours en pastilles rondes. */
export function DayDots({ days, labels, selected, onToggle }: { days: readonly string[]; labels: readonly string[]; selected: readonly string[]; onToggle: (day: string) => void }) {
  const { colors } = useTheme();
  return (
    <View style={styles.days}>
      {days.map((day, index) => {
        const on = selected.includes(day);
        return (
          <Pressable
            key={day}
            accessibilityRole="checkbox"
            accessibilityLabel={day}
            accessibilityState={{ checked: on }}
            onPress={() => onToggle(day)}
            style={[styles.day, { backgroundColor: on ? colors.primary : colors.surface, borderColor: on ? colors.primary : colors.border }]}>
            <Text style={{ fontSize: 14, lineHeight: 20, fontFamily: fontFamily.semibold, color: on ? colors.onPrimary : colors.ink }}>{labels[index]}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Ligne d'icône, titre et sous-titre (accueil, objectif du récapitulatif). */
export function InfoRow({ icon, title, hint, first }: { icon: IconName; title: string; hint: string; first?: boolean }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.infoRow, !first && { borderTopWidth: 1, borderTopColor: colors.border }]}>
      <View style={[styles.infoTile, { backgroundColor: colors.subtle }]}>
        <Icon name={icon} size={22} color={colors.ink} />
      </View>
      <View style={styles.flex}>
        <Text variant="h3" numberOfLines={1}>
          {title}
        </Text>
        <Text variant="small">{hint}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pressed: { transform: [{ scale: 0.94 }] },
  blockTitle: { marginTop: 26, marginBottom: 12 },
  sheet: { borderWidth: 1, borderRadius: radius.lg, overflow: 'hidden' },
  checkOff: { width: 22, height: 22, borderRadius: radius.pill, borderWidth: 1.5 },
  checkOn: { width: 24, height: 24, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  sportCard: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 14, borderWidth: 1.5, borderRadius: radius.lg, marginBottom: 10 },
  tile: { width: 46, height: 46, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  radioRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 13, paddingHorizontal: 16, minHeight: 44 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 44, paddingHorizontal: 15, justifyContent: 'center', borderWidth: 1, borderRadius: radius.md },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, paddingLeft: 16, paddingRight: 14 },
  stepButton: { width: 44, height: 44, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  stepValue: { fontFamily: fontFamily.display, fontSize: 30, lineHeight: 36, minWidth: 34, textAlign: 'center', fontVariant: ['tabular-nums'] },
  valueRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 52, paddingHorizontal: 16 },
  valueLabel: { fontFamily: fontFamily.regular, fontSize: 15, lineHeight: 20, marginRight: 'auto' },
  valueInput: { fontFamily: fontFamily.semibold, fontSize: 15, textAlign: 'right', minWidth: 64, paddingVertical: 14 },
  valueUnit: { fontFamily: fontFamily.regular, fontSize: 15, lineHeight: 20 },
  dateParts: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dateBox: { fontFamily: fontFamily.semibold, fontSize: 15, textAlign: 'center', width: 46, height: 38, borderRadius: radius.sm, paddingVertical: 0 },
  dateYear: { width: 64 },
  help: { marginTop: 14 },
  helpLabel: { fontFamily: fontFamily.semibold, fontSize: 14, lineHeight: 20 },
  helpText: { marginTop: 6 },
  days: { flexDirection: 'row', justifyContent: 'space-between' },
  day: { width: 44, height: 44, borderRadius: radius.pill, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  infoRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14, paddingHorizontal: 16 },
  infoTile: { width: 44, height: 44, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
});

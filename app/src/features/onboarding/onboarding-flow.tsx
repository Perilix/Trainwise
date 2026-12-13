import { useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SvgXml } from 'react-native-svg';

import { BRAND, Button, FormError, Icon, IconButton, Segmented, Text, type IconName } from '@/components/ui';
import { useAthleteActions, type CompetitionPayload, type OnboardingPatch } from '@/features/athlete/queries';
import { useSession } from '@/features/auth/session';
import { parseDecimal } from '@/lib/format';
import { useTheme } from '@/theme/theme-provider';
import { layout, radius } from '@/theme/tokens';
import { fontFamily } from '@/theme/typography';

import { GuidedTour, TOUR_STEPS } from './guided-tour';
import { APP_TOUR } from './onboarding';
import { BlockTitle, DateRow, DayDots, HelpLink, InfoRow, OptionChips, RadioRows, Sheet, SportCard, Stepper, ValueRow } from './onboarding-parts';

type Sport = 'running' | 'bike' | 'swim' | 'fitness';

const SPORTS: {
  value: Sport;
  icon: IconName;
  label: string;
  hint: string;
  unit: [string, string];
}[] = [
  {
    value: 'running',
    icon: 'route',
    label: 'Course à pied',
    hint: 'Route, trail, piste',
    unit: ['sortie', 'sorties'],
  },
  {
    value: 'bike',
    icon: 'bike',
    label: 'Vélo',
    hint: 'Route, gravel, VTT, home trainer',
    unit: ['sortie', 'sorties'],
  },
  {
    value: 'swim',
    icon: 'swim',
    label: 'Natation',
    hint: 'Bassin ou eau libre',
    unit: ['séance', 'séances'],
  },
  {
    value: 'fitness',
    icon: 'dumbbell',
    label: 'Musculation',
    hint: 'Renforcement, force, préparation physique',
    unit: ['séance', 'séances'],
  },
];

const LEVELS = [
  { value: 'debutant', label: 'Débutant', hint: 'Je cours de temps en temps' },
  {
    value: 'intermediaire',
    label: 'Intermédiaire',
    hint: 'Régulièrement depuis un ou deux ans',
  },
  {
    value: 'confirme',
    label: 'Confirmé',
    hint: 'Je m’entraîne de façon structurée',
  },
  { value: 'expert', label: 'Expert', hint: 'Compétition, gros volume' },
] as const;

const CYCLING_TYPES = [
  { value: 'route', label: 'Route' },
  { value: 'gravel', label: 'Gravel' },
  { value: 'vtt', label: 'VTT' },
  { value: 'home_trainer', label: 'Home trainer' },
] as const;

const SWIMMING_PLACES = [
  { value: 'bassin_25', label: 'Bassin 25 m' },
  { value: 'bassin_50', label: 'Bassin 50 m' },
  { value: 'eau_libre', label: 'Eau libre' },
] as const;

const STRENGTH_GOALS = [
  { value: 'force', label: 'Force' },
  { value: 'hypertrophie', label: 'Hypertrophie' },
  { value: 'endurance_musculaire', label: 'Endurance musculaire' },
  { value: 'remise_en_forme', label: 'Remise en forme' },
  { value: 'renfo_sport', label: 'Renfo pour mon sport' },
  { value: 'calisthenie', label: 'Calisthénie' },
] as const;

const DAYS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'] as const;
const DAY_INITIALS = ['L', 'M', 'M', 'J', 'V', 'S', 'D'] as const;

const TIMES = [
  { value: 'matin', label: 'Matin' },
  { value: 'midi', label: 'Midi' },
  { value: 'soir', label: 'Soir' },
  { value: 'flexible', label: 'Variable' },
] as const;

const GOAL_SPORTS = [
  { value: 'running', label: 'Course' },
  { value: 'bike', label: 'Vélo' },
  { value: 'swim', label: 'Natation' },
  { value: 'triathlon', label: 'Triathlon' },
] as const;
type GoalSport = (typeof GOAL_SPORTS)[number]['value'];

const RUN_FORMATS = [
  { value: '5km', label: '5 km' },
  { value: '10km', label: '10 km' },
  { value: 'semi_marathon', label: 'Semi' },
  { value: 'marathon', label: 'Marathon' },
  { value: 'trail', label: 'Trail' },
  { value: 'autre', label: 'Autre' },
] as const;

const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

const ALL_STEPS = ['welcome', 'sport', 'running', 'bike', 'swim', 'fitness', 'days', 'body', 'goal', 'done'] as const;
type Step = (typeof ALL_STEPS)[number];

const toggle = <T extends string>(list: T[], value: T) => (list.includes(value) ? list.filter((item) => item !== value) : [...list, value]);

/** Nombre saisi, s'il tient dans les bornes acceptées par le serveur. */
function inRange(text: string, min: number, max: number) {
  const value = parseDecimal(text);
  return value !== undefined && value >= min && value <= max ? value : undefined;
}

/** « 1:45 » en secondes pour 100 m. */
function paceSeconds(text: string) {
  const match = /^(\d{1,2})\s*[:'.,]\s*(\d{2})$/.exec(text.trim());
  if (!match || Number(match[2]) > 59) return undefined;
  const seconds = Number(match[1]) * 60 + Number(match[2]);
  return seconds >= 50 && seconds <= 300 ? seconds : undefined;
}

function parseDate(day: string, month: string, year: string) {
  const [d, m, y] = [Number(day), Number(month), Number(year)];
  if (!d || !m || year.length !== 4) return undefined;
  const date = new Date(y, m - 1, d, 9, 0, 0);
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d ? date : undefined;
}

/**
 * Mise en route au premier lancement : les sports pratiqués, le rythme et les
 * repères de chacun, la semaine type et le prochain objectif, puis la visite de l'app.
 */
export function OnboardingFlow() {
  const { colors, scheme } = useTheme();
  const insets = useSafeAreaInsets();
  const { user } = useSession();
  const { completeOnboarding, markTourSeen } = useAthleteActions();

  const [index, setIndex] = useState(0);
  const [skipped, setSkipped] = useState<Step[]>([]);
  const [tour, setTour] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [sports, setSports] = useState<Sport[]>(['running']);
  const [level, setLevel] = useState<(typeof LEVELS)[number]['value'] | ''>('');
  const [frequency, setFrequency] = useState(3);
  const [cyclingTypes, setCyclingTypes] = useState<string[]>([]);
  const [cyclingFrequency, setCyclingFrequency] = useState(2);
  const [ftp, setFtp] = useState('');
  const [swimmingPlaces, setSwimmingPlaces] = useState<string[]>([]);
  const [swimmingFrequency, setSwimmingFrequency] = useState(2);
  const [css, setCss] = useState('');
  const [strengthGoal, setStrengthGoal] = useState('');
  const [strengthFrequency, setStrengthFrequency] = useState(2);
  const [days, setDays] = useState<string[]>([]);
  const [time, setTime] = useState<(typeof TIMES)[number]['value']>('flexible');
  const [vma, setVma] = useState('');
  const [fcmax, setFcmax] = useState('');
  const [height, setHeight] = useState('');
  const [weight, setWeight] = useState('');
  const [goalSportChoice, setGoalSportChoice] = useState<GoalSport | null>(null);
  const [runFormat, setRunFormat] = useState<string>('10km');
  const [raceName, setRaceName] = useState('');
  const [raceDate, setRaceDate] = useState({ day: '', month: '', year: '' });

  // Un écran par sport coché, dans l'ordre de la liste.
  const steps = ALL_STEPS.filter((key) => !SPORTS.some((sport) => sport.value === key) || sports.includes(key as Sport));
  const numbered: Step[] = steps.filter((key) => key !== 'welcome' && key !== 'done');

  if (tour) return <GuidedTour steps={TOUR_STEPS} onDone={() => markTourSeen(APP_TOUR)} />;

  const step: Step = steps[Math.min(index, steps.length - 1)];
  const kept = (key: Step) => steps.includes(key) && !skipped.includes(key);

  const endurance = sports.filter((sport) => sport !== 'fitness');
  const goalSport: GoalSport = goalSportChoice ?? (endurance.length > 1 ? 'triathlon' : (endurance[0] ?? 'running'));
  const raceDay = parseDate(raceDate.day, raceDate.month, raceDate.year);
  const hasRace = kept('goal') && Boolean(raceName.trim()) && Boolean(raceDay);

  const frequencies: Record<Sport, number> = {
    running: frequency,
    bike: cyclingFrequency,
    swim: swimmingFrequency,
    fitness: strengthFrequency,
  };
  const practiced = SPORTS.filter((sport) => kept(sport.value));
  const totalSessions = practiced.reduce((sum, sport) => sum + frequencies[sport.value], 0);

  /** Ce qui empêche de quitter l'écran courant par « Continuer ». */
  const problem = (): string | null => {
    const bad = (text: string, ok: unknown) => Boolean(text.trim()) && ok === undefined;
    if (step === 'sport' && !sports.length) return 'Coche au moins un sport.';
    if (step === 'bike' && bad(ftp, inRange(ftp, 50, 600))) return 'La FTP doit être un nombre entre 50 et 600 watts.';
    if (step === 'swim' && bad(css, paceSeconds(css))) return 'L’allure aux 100 m s’écrit comme 1:45, entre 0:50 et 5:00.';
    if (step === 'body') {
      if (bad(vma, inRange(vma, 8, 25))) return 'La VMA doit être un nombre entre 8 et 25 km/h.';
      if (bad(fcmax, inRange(fcmax, 120, 230))) return 'La FC max doit être un nombre entre 120 et 230.';
      if (bad(height, inRange(height, 120, 230))) return 'La taille doit être un nombre entre 120 et 230 cm.';
      if (bad(weight, inRange(weight, 30, 200))) return 'Le poids doit être un nombre entre 30 et 200 kg.';
    }
    if (step === 'goal') {
      const typed = raceDate.day || raceDate.month || raceDate.year;
      if (raceName.trim() && !typed) return 'Ajoute la date de l’épreuve, ou touche « Pas d’objectif pour l’instant ».';
      if (typed && !raceDay) return 'La date n’existe pas : jour, mois, puis année sur quatre chiffres.';
      if (raceDay && !raceName.trim()) return 'Donne un nom à l’épreuve.';
    }
    return null;
  };

  /** Tout ce qui a été renseigné sur les écrans gardés. Un écran passé n'enregistre rien. */
  const patch = (): OnboardingPatch => {
    const rounded = (value: number | undefined) => (value === undefined ? undefined : Math.round(value));
    const body = kept('body');
    return {
      disciplines: kept('sport') ? sports : undefined,
      ...(kept('running') ? { runningLevel: level || undefined, weeklyFrequency: frequency } : null),
      ...(kept('bike')
        ? {
            cyclingTypes,
            cyclingFrequency,
            ftp: rounded(inRange(ftp, 50, 600)),
          }
        : null),
      ...(kept('swim') ? { swimmingPlaces, swimmingFrequency, css: paceSeconds(css) } : null),
      ...(kept('fitness') ? { strengthGoal: strengthGoal || undefined, strengthFrequency } : null),
      ...(kept('days') ? { availableDays: days, preferredTime: time } : null),
      ...(body
        ? {
            vma: sports.includes('running') ? inRange(vma, 8, 25) : undefined,
            fcmax: rounded(inRange(fcmax, 120, 230)),
            height: rounded(inRange(height, 120, 230)),
            weight: inRange(weight, 30, 200),
          }
        : null),
    };
  };

  const competition = (): CompetitionPayload | undefined => {
    if (!hasRace || !raceDay) return undefined;
    const discipline = goalSport === 'running' ? runFormat : goalSport === 'bike' ? 'velo' : goalSport === 'swim' ? 'natation' : 'triathlon';
    return {
      name: raceName.trim(),
      date: raceDay.toISOString(),
      discipline,
      priority: 'A',
    };
  };

  const save = async (later: boolean, withTour = true) => {
    setSaving(true);
    setError(null);
    try {
      await completeOnboarding(later ? {} : patch(), later ? undefined : competition(), !later && !withTour ? APP_TOUR : undefined);
      // L'assistant disparaît avec `hasCompletedOnboarding` : on enchaîne sur la visite.
      if (!later && withTour) setTour(true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Enregistrement impossible.');
      setSaving(false);
    }
  };

  const go = (target: number) => {
    setError(null);
    setIndex(Math.max(0, Math.min(target, steps.length - 1)));
  };

  const next = () => {
    const message = problem();
    if (message) return setError(message);
    setSkipped((current) => current.filter((key) => key !== step));
    go(index + 1);
  };

  const skip = () => {
    setSkipped((current) => (current.includes(step) ? current : [...current, step]));
    go(index + 1);
  };

  const firstName = user?.firstName?.trim();
  const sessionsHint =
    days.length && totalSessions > days.length
      ? `${days.length} jour${days.length > 1 ? 's' : ''} coché${days.length > 1 ? 's' : ''} pour ${totalSessions} séances par semaine : certaines journées en auront deux.`
      : null;

  const content: Record<Step, { title: string; text: string; body?: ReactNode }> = {
    welcome: {
      title: firstName ? `Bienvenue, ${firstName} !` : 'Bienvenue !',
      text: 'Quelques questions pour que ton planning et tes allures te correspondent.',
      body: (
        <View style={styles.afterIntro}>
          <Sheet>
            <InfoRow first icon="activity" title="Tes sports" hint="Course, vélo, natation, musculation" />
            <InfoRow icon="calendar" title="Ton rythme" hint="Tes jours et ton nombre de séances" />
            <InfoRow icon="gauge" title="Tes repères" hint="Allures, fréquence cardiaque, puissance" />
          </Sheet>
          <Text variant="small" style={styles.note}>
            Deux minutes, et tout reste modifiable ensuite dans ton profil.
          </Text>
        </View>
      ),
    },
    sport: {
      title: 'Tes sports',
      text: 'Coche tout ce que tu fais, même de temps en temps.',
      body: (
        <View style={styles.afterIntro}>
          {SPORTS.map((sport) => (
            <SportCard
              key={sport.value}
              icon={sport.icon}
              title={sport.label}
              hint={sport.hint}
              selected={sports.includes(sport.value)}
              onPress={() => {
                setError(null);
                setSports((current) => toggle(current, sport.value));
              }}
            />
          ))}
        </View>
      ),
    },
    running: {
      title: 'Course à pied',
      text: 'Ton niveau et ton rythme actuels, pas ceux que tu vises.',
      body: (
        <>
          <BlockTitle>Niveau</BlockTitle>
          <RadioRows options={LEVELS} value={level} onChange={setLevel} />
          <BlockTitle>Rythme</BlockTitle>
          <Stepper label="Sorties par semaine" hint="en moyenne" value={frequency} onChange={setFrequency} />
        </>
      ),
    },
    bike: {
      title: 'Vélo',
      text: 'Ce que tu roules et à quelle fréquence.',
      body: (
        <>
          <BlockTitle>Pratique</BlockTitle>
          <OptionChips options={CYCLING_TYPES} selected={cyclingTypes} onToggle={(value) => setCyclingTypes((current) => toggle(current, value))} />
          <BlockTitle>Rythme</BlockTitle>
          <Stepper label="Sorties par semaine" hint="en moyenne" value={cyclingFrequency} onChange={setCyclingFrequency} />
          <BlockTitle>Repère · optionnel</BlockTitle>
          <Sheet>
            <ValueRow first label="FTP" unit="W" placeholder="—" keyboardType="number-pad" maxLength={3} value={ftp} onChangeText={setFtp} />
          </Sheet>
          <HelpLink label="Je ne connais pas ma FTP">
            La FTP est la puissance que tu peux tenir environ une heure. Sans capteur de puissance, laisse vide : tes séances se feront à la fréquence cardiaque ou au ressenti.
          </HelpLink>
        </>
      ),
    },
    swim: {
      title: 'Natation',
      text: 'Où tu nages et à quelle fréquence.',
      body: (
        <>
          <BlockTitle>Où nages-tu ?</BlockTitle>
          <OptionChips options={SWIMMING_PLACES} selected={swimmingPlaces} onToggle={(value) => setSwimmingPlaces((current) => toggle(current, value))} />
          <BlockTitle>Rythme</BlockTitle>
          <Stepper label="Séances par semaine" hint="en moyenne" value={swimmingFrequency} onChange={setSwimmingFrequency} />
          <BlockTitle>Repère · optionnel</BlockTitle>
          <Sheet>
            <ValueRow first label="Allure aux 100 m" unit="/100 m" placeholder="—" keyboardType="numbers-and-punctuation" maxLength={5} value={css} onChangeText={setCss} />
          </Sheet>
          <HelpLink label="Je ne connais pas mon allure">
            Nage un 400 m à fond, récupère vraiment, puis un 200 m à fond. Ton allure seuil aux 100 m vaut le temps du 400 moins celui du 200, divisé par deux. Sinon laisse vide.
          </HelpLink>
        </>
      ),
    },
    fitness: {
      title: 'Musculation',
      text: 'Ton objectif principal et ton rythme.',
      body: (
        <>
          <BlockTitle>Objectif</BlockTitle>
          <OptionChips role="radio" options={STRENGTH_GOALS} selected={[strengthGoal]} onToggle={setStrengthGoal} />
          <BlockTitle>Rythme</BlockTitle>
          <Stepper label="Séances par semaine" hint="en moyenne" value={strengthFrequency} onChange={setStrengthFrequency} />
        </>
      ),
    },
    days: {
      title: 'Ta semaine',
      text: 'Les jours où tu peux t’entraîner. Ton coach s’en sert pour placer tes séances.',
      body: (
        <>
          <BlockTitle>Jours disponibles</BlockTitle>
          <DayDots days={DAYS} labels={DAY_INITIALS} selected={days} onToggle={(day) => setDays((current) => toggle(current, day))} />
          <BlockTitle>Moment préféré</BlockTitle>
          <Segmented options={TIMES} value={time} onChange={setTime} />
          {sessionsHint ? (
            <Text variant="small" style={styles.note}>
              {sessionsHint}
            </Text>
          ) : null}
        </>
      ),
    },
    body: {
      title: 'Tes repères',
      text: 'Ils servent à calculer tes allures et tes zones. Laisse vide ce que tu ne connais pas.',
      body: (
        <>
          <BlockTitle>{sports.includes('running') ? 'Course et cardio' : 'Cardio'}</BlockTitle>
          <Sheet>
            {sports.includes('running') ? <ValueRow first label="VMA" unit="km/h" placeholder="—" keyboardType="decimal-pad" maxLength={5} value={vma} onChangeText={setVma} /> : null}
            <ValueRow first={!sports.includes('running')} label="FC max" unit="bpm" placeholder="—" keyboardType="number-pad" maxLength={3} value={fcmax} onChangeText={setFcmax} />
          </Sheet>
          <BlockTitle>Morphologie</BlockTitle>
          <Sheet>
            <ValueRow first label="Taille" unit="cm" placeholder="—" keyboardType="number-pad" maxLength={3} value={height} onChangeText={setHeight} />
            <ValueRow label="Poids" unit="kg" placeholder="—" keyboardType="decimal-pad" maxLength={5} value={weight} onChangeText={setWeight} />
          </Sheet>
          {sports.includes('running') ? (
            <HelpLink label="Comment estimer ma VMA ?">
              Sur une piste, cours la plus grande distance possible en 6 minutes. La distance en mètres divisée par 100 donne ta VMA : 1 650 m font 16,5 km/h. Pour la FC max, à défaut de test : 220
              moins ton âge.
            </HelpLink>
          ) : (
            <HelpLink label="Comment estimer ma FC max ?">À défaut de test à l’effort, compte 220 moins ton âge. C’est une estimation : ton coach l’affinera avec tes séances.</HelpLink>
          )}
        </>
      ),
    },
    goal: {
      title: 'Ton prochain objectif',
      text: 'Il s’affichera avec son compte à rebours. Tu pourras en ajouter d’autres.',
      body: (
        <>
          <BlockTitle>Sport</BlockTitle>
          <OptionChips role="radio" options={GOAL_SPORTS} selected={[goalSport]} onToggle={setGoalSportChoice} />
          {goalSport === 'running' ? (
            <>
              <BlockTitle>Format</BlockTitle>
              <OptionChips role="radio" options={RUN_FORMATS} selected={[runFormat]} onToggle={setRunFormat} />
            </>
          ) : null}
          <BlockTitle>Épreuve</BlockTitle>
          <Sheet>
            <ValueRow first wide label="Nom" placeholder="Nom de l’épreuve" autoCapitalize="sentences" maxLength={80} value={raceName} onChangeText={setRaceName} />
            <DateRow label="Date" {...raceDate} onChange={(part, value) => setRaceDate((current) => ({ ...current, [part]: value }))} />
          </Sheet>
          <Pressable accessibilityRole="button" hitSlop={10} onPress={skip} style={styles.noGoal}>
            <Text color="accentInk" style={styles.link}>
              Pas d’objectif pour l’instant
            </Text>
          </Pressable>
        </>
      ),
    },
    done: {
      title: firstName ? `Tout est prêt, ${firstName}` : 'Tout est prêt',
      text: practiced.length || hasRace ? 'Ton profil est en place. On te montre l’app en six écrans ?' : 'Tu pourras compléter ton profil plus tard. On te montre l’app en six écrans ?',
      body: (
        <View style={styles.afterIntro}>
          {practiced.length ? (
            <View style={[styles.recap, { backgroundColor: colors.brand }]}>
              <View pointerEvents="none" style={styles.watermark}>
                <SvgXml xml={BRAND.glyph.replace('fill="#00A6FB"', 'fill="#FFFFFF"')} width={170} height={170} />
              </View>
              <Text variant="overline" style={{ color: colors.highlight }}>
                {`Ton profil · ${practiced.length} sport${practiced.length > 1 ? 's' : ''}`}
              </Text>
              <Text variant="h1" style={[styles.recapTitle, { color: colors.onBrand }]}>
                {`${totalSessions} séance${totalSessions > 1 ? 's' : ''} par semaine`}
              </Text>
              {practiced.map((sport) => (
                <View key={sport.value} style={styles.recapLine}>
                  <Icon name={sport.icon} size={20} color={colors.onBrand} />
                  <Text style={[styles.recapSport, { color: colors.onBrand }]}>{sport.label}</Text>
                  <Text variant="body" style={styles.recapCount}>
                    {`${frequencies[sport.value]} ${sport.unit[frequencies[sport.value] > 1 ? 1 : 0]}`}
                  </Text>
                </View>
              ))}
            </View>
          ) : null}
          {hasRace && raceDay ? (
            <View style={styles.recapGoal}>
              <Sheet>
                <InfoRow first icon="flag" title={raceName.trim()} hint={`${raceDay.getDate()} ${MONTHS[raceDay.getMonth()]} ${raceDay.getFullYear()}${countdown(raceDay)}`} />
              </Sheet>
            </View>
          ) : null}
        </View>
      ),
    },
  };

  const current = content[step];
  const position = numbered.indexOf(step);
  const edge = step === 'welcome' || step === 'done';

  return (
    <Modal visible transparent={false} animationType="slide" statusBarTranslucent onRequestClose={() => (index > 0 && !saving ? go(index - 1) : undefined)}>
      <View style={[styles.backdrop, { backgroundColor: colors.bg }]}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={[styles.screen, { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 16 }]}>
          {edge ? null : (
            <View style={styles.header}>
              <View style={[styles.back, position === 0 && styles.hidden]} pointerEvents={position === 0 ? 'none' : 'auto'}>
                <IconButton icon="chevronLeft" size={44} glass accessibilityLabel="Étape précédente" onPress={() => go(index - 1)} />
              </View>
              <View
                accessibilityRole="progressbar"
                accessibilityValue={{
                  min: 0,
                  max: numbered.length,
                  now: position + 1,
                }}
                style={styles.progress}
              >
                {numbered.map((key, barIndex) => (
                  <View
                    key={key}
                    style={[
                      styles.progressBar,
                      {
                        backgroundColor: barIndex <= position ? colors.accent : colors.subtle,
                      },
                    ]}
                  />
                ))}
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel="Passer cette étape" hitSlop={12} onPress={skip} style={styles.skip}>
                <Text color="text2" style={styles.skipLabel}>
                  Passer
                </Text>
              </Pressable>
            </View>
          )}

          <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            {step === 'welcome' ? <SvgXml xml={scheme === 'dark' ? BRAND.logoDark : BRAND.logoLight} width={104} height={49} accessibilityLabel="Trainwise" style={styles.logo} /> : null}
            {step === 'done' ? <View style={styles.doneTop} /> : null}
            {edge ? null : (
              <Text variant="overline" color="accentInk" style={styles.stepLabel}>
                {`Étape ${position + 1} sur ${numbered.length}`}
              </Text>
            )}
            <Text variant="display" accessibilityRole="header">
              {current.title}
            </Text>
            <Text variant="body2" style={styles.intro}>
              {current.text}
            </Text>
            <View key={step}>{current.body}</View>
          </ScrollView>

          <FormError message={error} style={styles.error} />

          <Button
            label={saving ? 'Enregistrement…' : step === 'welcome' ? 'Commencer' : step === 'done' ? 'Découvrir l’app' : step === 'goal' ? 'Terminer' : 'Continuer'}
            icon="arrowRight"
            iconPosition="trailing"
            fullWidth
            disabled={saving}
            onPress={step === 'done' ? () => save(false) : next}
          />
          {step === 'welcome' ? <Button label="Plus tard" variant="ghost" size="sm" disabled={saving} onPress={() => save(true)} style={styles.ghost} /> : null}
          {step === 'done' ? (
            <View style={styles.doneActions}>
              <Button label="Modifier" variant="ghost" size="sm" disabled={saving} onPress={() => go(index - 1)} />
              <Button label="Aller directement à l’accueil" variant="ghost" size="sm" disabled={saving} onPress={() => save(false, false)} />
            </View>
          ) : null}
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

/** « · dans 26 semaines », ou rien si la date est passée. */
function countdown(date: Date) {
  const days = Math.round((date.getTime() - Date.now()) / 86_400_000);
  if (days < 0) return '';
  if (days < 14) return ` · dans ${Math.max(days, 1)} jour${days > 1 ? 's' : ''}`;
  return ` · dans ${Math.round(days / 7)} semaines`;
}

const styles = StyleSheet.create({
  backdrop: { flex: 1 },
  screen: {
    flex: 1,
    paddingHorizontal: layout.gutter,
    width: '100%',
    maxWidth: 520,
    alignSelf: 'center',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 22,
  },
  back: { width: 44, height: 44 },
  hidden: { opacity: 0 },
  progress: { flex: 1, flexDirection: 'row', gap: 4 },
  progressBar: { flex: 1, height: 4, borderRadius: radius.pill },
  skip: {
    minWidth: 52,
    height: 44,
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  skipLabel: { fontFamily: fontFamily.semibold, fontSize: 14, lineHeight: 20 },
  content: { paddingBottom: 24 },
  logo: { marginTop: 24, marginBottom: 40 },
  doneTop: { height: 36 },
  stepLabel: { marginBottom: 8 },
  intro: { marginTop: 8 },
  afterIntro: { marginTop: 24 },
  note: { marginTop: 12 },
  link: { fontFamily: fontFamily.semibold, fontSize: 14, lineHeight: 20 },
  noGoal: { marginTop: 14, alignSelf: 'flex-start' },
  error: { marginBottom: 8 },
  ghost: { marginTop: 6 },
  doneActions: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 6,
  },
  recap: {
    borderRadius: radius.xl,
    paddingTop: 20,
    paddingHorizontal: 18,
    paddingBottom: 8,
    overflow: 'hidden',
  },
  watermark: { position: 'absolute', right: -20, bottom: -30, opacity: 0.08 },
  recapTitle: { marginTop: 8, marginBottom: 14 },
  recapLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 11,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.14)',
  },
  recapSport: {
    flex: 1,
    fontFamily: fontFamily.regular,
    fontSize: 15,
    lineHeight: 20,
  },
  recapCount: { color: 'rgba(255,255,255,0.7)' },
  recapGoal: { marginTop: 12 },
});

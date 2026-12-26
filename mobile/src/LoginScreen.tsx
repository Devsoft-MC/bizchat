import { StatusBar } from 'expo-status-bar';
import { ArrowRight, Building2, Check, ChevronDown, Eye, EyeOff, Megaphone, MessagesSquare, Search, ShieldCheck, Video } from 'lucide-react-native';
import { useState } from 'react';
import { Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ApiError, login, selectLoginCompany } from './api';
import { DIAL_CODES } from './dial-codes';
import { useTheme } from './theme';
import type { Company, LoginCompany } from './types';
import { Badge, brand, fonts, GradientButton, Initials, Logo, Panel, SoftButton, ThemeButton, type Tone } from './ui';

const features = [
  { label: 'Social Media Studio', icon: Megaphone, color: '#60A5FA' },
  { label: 'Team Chat & Groups', icon: MessagesSquare, color: '#A78BFA' },
  { label: 'Audio, Video & Meetings', icon: Video, color: brand.mint },
  { label: 'Separate organization workspaces', icon: Building2, color: '#60A5FA' },
];
const roleNames = { super_admin: 'Super Admin', company_admin: 'Organization Admin', user: 'Team member' } as const;
const cardTones: Tone[] = ['blue', 'violet', 'teal'];

export default function LoginScreen({ company, onAuthenticated, onCancel }: {
  company: Company | null; onAuthenticated: (token: string, remember: boolean) => Promise<void>; onCancel?: () => void;
}) {
  const { theme } = useTheme();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const split = Platform.OS === 'web' && width >= 900;
  const [identifier, setIdentifier] = useState('');
  const [dialCode, setDialCode] = useState('+91');
  const [choosingCode, setChoosingCode] = useState(false);
  const [usernameOnly, setUsernameOnly] = useState(false);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [remember, setRemember] = useState(true);
  const [focused, setFocused] = useState('');
  const [selection, setSelection] = useState<{ token: string; companies: LoginCompany[] } | null>(null);
  const [query, setQuery] = useState('');
  const [openingId, setOpeningId] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  // Numbers sign in as a mobile number with a country code. Anything else is a username.
  const looksLikeNumber = /^\+?\d[\d\s()-]*$/.test(identifier.trim());
  // A number typed with a country code we do not list is sent exactly as typed.
  const mobile = looksLikeNumber && !usernameOnly && !identifier.trim().startsWith('+');

  function changeIdentifier(value: string) {
    setError('');
    const digits = value.replace(/[\s()-]/g, '');
    const typed = /^\+\d+$/.test(digits)
      ? DIAL_CODES.filter(({ code }) => digits.startsWith(code) && digits.length > code.length).sort((a, b) => b.code.length - a.code.length)[0]
      : undefined;
    if (typed) setDialCode(typed.code);
    setIdentifier(typed ? digits.slice(typed.code.length) : value);
    if (!value) setUsernameOnly(false);
  }

  async function submit() {
    if (submitting) return;
    if (!identifier.trim() || password.length < 8) {
      setError('Enter your username or mobile number, and your password.');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      const session = await login({ loginMethod: mobile ? 'mobile' : 'username', dialCode, password,
        identifier: identifier.trim().startsWith('+') ? identifier.replace(/[\s()-]/g, '') : identifier });
      if (session.requiresCompanySelection) {
        setQuery('');
        setSelection({ token: session.selectionToken, companies: session.companies });
      } else await onAuthenticated(session.token, remember);
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : 'Unable to connect to the communication server.');
    } finally {
      setSubmitting(false);
    }
  }

  async function openWorkspace(choice: LoginCompany) {
    if (!selection || openingId) return;
    setOpeningId(choice.id);
    setError('');
    try {
      const session = await selectLoginCompany(selection.token, choice.id);
      await onAuthenticated(session.token, remember);
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : 'The organization could not be opened.');
    } finally {
      setOpeningId('');
    }
  }

  const alert = error ? <View accessibilityRole="alert" style={styles.error}><Text style={styles.errorText}>{error}</Text></View> : null;
  const field = (name: string) => [styles.input, { backgroundColor: theme.page, borderColor: focused === name ? theme.accent : theme.border }];
  const focus = (name: string) => ({ onFocus: () => setFocused(name), onBlur: () => setFocused('') });

  if (selection) {
    const visible = selection.companies.filter(({ name }) => name.toLowerCase().includes(query.trim().toLowerCase()));
    return <View style={[styles.flex, { backgroundColor: theme.page }]}>
      <View style={[styles.selectBar, { backgroundColor: theme.surface, borderColor: theme.border, paddingTop: insets.top + 10 }]}>
        <Logo />
        <Text style={[styles.barTitle, { color: theme.text }]}>NexoChat</Text>
        <ThemeButton />
      </View>
      <ScrollView contentContainerStyle={[styles.selectPage, split && styles.selectPageWide]} keyboardShouldPersistTaps="handled">
        <View style={styles.selectInner}>
          <View style={[styles.selectHead, split && styles.selectHeadWide]}>
            <View style={split && styles.flex}>
              <Text style={[styles.eyebrow, { color: theme.accent }]}>{selection.companies.length} organizations available</Text>
              <Text accessibilityRole="header" style={[styles.selectTitle, { color: theme.text }]}>Select your organization</Text>
              <Text style={[styles.copy, { color: theme.muted }]}>Each organization has its own separate workspace. Choose one to continue.</Text>
            </View>
            <View style={[styles.input, styles.search, split && styles.searchWide, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <Search size={17} color={theme.muted} />
              <TextInput accessibilityLabel="Search organizations" value={query} onChangeText={setQuery} placeholder="Search your organizations"
                placeholderTextColor={theme.muted} style={[styles.inputText, { color: theme.text }]} />
            </View>
          </View>
          {alert}
          <View style={[styles.cards, split && styles.cardsWide]}>
            {visible.map((choice, index) => <Panel key={choice.id} style={split ? styles.cardWide : undefined}>
              <View style={styles.cardTop}>
                <Initials name={choice.name} tone={cardTones[index % cardTones.length]} size={46} />
                {!split ? <View style={styles.flex}><CardText choice={choice} /></View> : <View style={styles.flex} />}
                <Badge label="Active" tone="teal" />
              </View>
              {split ? <CardText choice={choice} /> : null}
              {index === 0 ? <GradientButton label={`Open ${choice.name}`} loading={openingId === choice.id} disabled={Boolean(openingId)} onPress={() => void openWorkspace(choice)} style={styles.cardButton} />
                : <SoftButton label={openingId === choice.id ? 'Opening…' : `Open ${choice.name}`} disabled={Boolean(openingId)} onPress={() => void openWorkspace(choice)} style={styles.cardButton} />}
            </Panel>)}
            {!visible.length ? <Text style={[styles.copy, { color: theme.muted }]}>No matching organizations.</Text> : null}
          </View>
          <View style={styles.selectFooter}>
            <SoftButton label="Use a different account" disabled={Boolean(openingId)} onPress={() => { setSelection(null); setPassword(''); setError(''); }} />
            {onCancel ? <SoftButton label="Keep current organization" disabled={Boolean(openingId)} onPress={onCancel} /> : null}
          </View>
        </View>
      </ScrollView>
    </View>;
  }

  const form = <Panel style={[styles.form, split && styles.formWide]}>
    <Text accessibilityRole="header" style={[styles.formTitle, { color: theme.text }]}>{onCancel ? 'Switch organization' : 'Welcome back'}</Text>
    <Text style={[styles.copy, { color: theme.muted }]}>{onCancel ? 'Sign in to the organization you want to open.'
      : company?.name ? `Sign in to continue to ${company.name}.` : 'Sign in to your organization workspace.'}</Text>

    <Text style={[styles.label, { color: theme.text }]}>Username or mobile number</Text>
    <View style={field('identifier')}>
      {mobile ? <Pressable key="code" accessibilityRole="button" accessibilityLabel={`Country code ${dialCode}`} accessibilityState={{ expanded: choosingCode }}
        onPress={() => setChoosingCode(!choosingCode)} style={[styles.code, { borderColor: theme.border }]}>
        <Text style={[styles.codeText, { color: theme.text }]}>{dialCode}</Text>
        <ChevronDown size={14} color={theme.muted} />
      </Pressable> : null}
      <TextInput key="identifier" accessibilityLabel="Username or mobile number" value={identifier} onChangeText={changeIdentifier} {...focus('identifier')}
        autoCapitalize="none" autoCorrect={false} autoComplete="username" maxLength={80} placeholder="Your username or mobile number" placeholderTextColor={theme.muted}
        onSubmitEditing={() => void submit()} style={[styles.inputText, { color: theme.text }]} />
    </View>
    {mobile && choosingCode ? <ScrollView nestedScrollEnabled style={[styles.codeMenu, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      {DIAL_CODES.map(({ country, code }) => <Pressable key={code} accessibilityRole="button" onPress={() => { setDialCode(code); setChoosingCode(false); }}
        style={[styles.codeOption, code === dialCode && { backgroundColor: theme.surfaceAlt }]}>
        <Text style={[styles.copy, { color: theme.text }]}>{country}</Text>
        <Text style={[styles.codeText, { color: theme.accent }]}>{code}</Text>
      </Pressable>)}
    </ScrollView> : null}
    {looksLikeNumber ? <Pressable accessibilityRole="button" onPress={() => { setUsernameOnly(!usernameOnly); setChoosingCode(false); }} style={styles.hint}>
      <Text style={[styles.small, { color: theme.accent }]}>{usernameOnly ? 'This is a mobile number' : 'This is a username, not a mobile number'}</Text>
    </Pressable> : null}

    <View style={styles.passwordRow}>
      <Text style={[styles.label, { color: theme.text }]}>Password</Text>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: showHelp }} onPress={() => setShowHelp(!showHelp)} hitSlop={12}>
        <Text style={[styles.small, { color: theme.accent }]}>Forgot password?</Text>
      </Pressable>
    </View>
    <View style={field('password')}>
      <TextInput accessibilityLabel="Password" value={password} onChangeText={(value) => { setPassword(value); setError(''); }} {...focus('password')}
        secureTextEntry={!showPassword} autoCapitalize="none" autoCorrect={false} autoComplete="current-password" onSubmitEditing={() => void submit()}
        style={[styles.inputText, { color: theme.text }]} />
      <Pressable accessibilityRole="button" accessibilityLabel={showPassword ? 'Hide password' : 'Show password'} onPress={() => setShowPassword(!showPassword)} style={styles.eye}>
        {showPassword ? <EyeOff size={18} color={theme.muted} /> : <Eye size={18} color={theme.muted} />}
      </Pressable>
    </View>
    {showHelp ? <Text style={[styles.copy, styles.help, { color: theme.muted }]}>Ask your Organization Admin to reset your password.</Text> : null}

    <Pressable accessibilityRole="checkbox" accessibilityLabel="Remember me on this device" aria-checked={remember} accessibilityState={{ checked: remember }}
      onPress={() => setRemember(!remember)} style={styles.remember}>
      <View style={[styles.checkbox, { borderColor: remember ? theme.accent : theme.muted, backgroundColor: remember ? theme.accent : 'transparent' }]}>
        {remember ? <Check size={13} strokeWidth={3} color={theme.onAccent} /> : null}
      </View>
      <Text style={[styles.copy, { color: theme.muted }]}>Remember me on this device</Text>
    </Pressable>
    {alert}
    <GradientButton label="Sign in" icon={ArrowRight} loading={submitting} onPress={() => void submit()} />
    {onCancel ? <SoftButton label="Keep current organization" disabled={submitting} onPress={onCancel} style={styles.keep} /> : null}
    <View style={[styles.secure, { borderColor: theme.border }]}>
      <ShieldCheck size={16} color={theme.id === 'dark' ? brand.mint : '#0F766E'} />
      <Text style={[styles.small, { color: theme.id === 'dark' ? brand.mint : '#0F766E' }]}>Your workspace is private to your organization</Text>
    </View>
  </Panel>;
  const footer = <Text style={[styles.small, styles.footer, { color: theme.muted }]}>Provided by Nexovant Solutions. Contact your Organization Admin for access.</Text>;
  const identity = <View style={styles.identity}>
    <Logo size={42} />
    <View style={styles.flex}>
      <Text style={styles.brandName}>NexoChat</Text>
      <Text style={styles.brandBy}>by Nexovant Solutions</Text>
    </View>
    {!split ? <ThemeButton onDark /> : null}
  </View>;

  if (split) {
    return <View style={[styles.split, { backgroundColor: theme.page }]}>
      <ScrollView style={styles.story} contentContainerStyle={styles.storyContent}>
        {identity}
        <View style={styles.storyBody}>
          <Text style={styles.storyEyebrow}>ONE WORKSPACE FOR YOUR ORGANIZATION</Text>
          <Text style={styles.storyTitle}>Create. Connect. Collaborate. Publish.</Text>
          <Text style={styles.storyCopy}>Plan and approve social media posts, message your team, and meet, all in one place.</Text>
          <Image accessibilityLabel="" source={require('../assets/login-network.jpg')} resizeMode="cover" style={styles.art} />
          <View style={styles.features}>
            {features.map(({ label, icon: Icon, color }) => <View key={label} style={styles.feature}>
              <Icon size={16} color={color} /><Text style={styles.featureText}>{label}</Text>
            </View>)}
          </View>
        </View>
        <Text style={styles.storyFooter}>Nexovant Solutions</Text>
      </ScrollView>
      <ScrollView style={styles.flex} contentContainerStyle={styles.stage} keyboardShouldPersistTaps="handled">
        <View style={styles.stageTop}><ThemeButton /></View>
        {form}
        {footer}
      </ScrollView>
    </View>;
  }
  return <KeyboardAvoidingView style={[styles.flex, { backgroundColor: theme.page }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <StatusBar style="light" />
    <ScrollView contentContainerStyle={styles.mobilePage} keyboardShouldPersistTaps="handled">
      <View style={[styles.hero, { paddingTop: insets.top + 18 }]}>
        {identity}
        <Text style={styles.heroTitle}>Create. Connect. Collaborate. Publish.</Text>
        <Text style={styles.storyCopy}>Social publishing and team workspace.</Text>
      </View>
      <View style={styles.mobileForm}>{form}{footer}</View>
    </ScrollView>
  </KeyboardAvoidingView>;
}

function CardText({ choice }: { choice: LoginCompany }) {
  const { theme } = useTheme();
  return <>
    <Text style={[styles.cardName, { color: theme.text }]}>{choice.name}</Text>
    <Text style={[styles.copy, { color: theme.muted }]}>{roleNames[choice.role]}{choice.studioEnabled ? ' · Studio enabled' : ''}</Text>
  </>;
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  split: { flex: 1, flexDirection: 'row' },
  story: { flex: 1, backgroundColor: brand.navy },
  storyContent: { flexGrow: 1, padding: 24, justifyContent: 'space-between', gap: 24 },
  storyBody: { width: '100%', maxWidth: 512, alignSelf: 'center' },
  storyEyebrow: { color: brand.mint, fontFamily: fonts.semibold, fontSize: 12, letterSpacing: 0.8 },
  storyTitle: { color: brand.navyText, fontFamily: fonts.heading, fontSize: 30, lineHeight: 38, marginTop: 10 },
  storyCopy: { color: '#CBD5E1', fontFamily: fonts.body, fontSize: 14, lineHeight: 21, marginTop: 6 },
  storyFooter: { color: brand.navyMuted, fontFamily: fonts.body, fontSize: 13 },
  art: { width: '100%', height: 280, borderRadius: 16, borderWidth: 1, borderColor: brand.navyLine, marginTop: 18, marginBottom: 14 },
  features: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  feature: { flexGrow: 1, flexBasis: '46%', minHeight: 44, borderWidth: 1, borderColor: brand.navyLine, backgroundColor: brand.navySurface, borderRadius: 11, paddingHorizontal: 13, flexDirection: 'row', alignItems: 'center', gap: 9 },
  featureText: { color: '#E2E8F0', fontFamily: fonts.medium, fontSize: 13, flexShrink: 1 },
  identity: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  brandName: { color: brand.navyText, fontFamily: fonts.heading, fontSize: 19 },
  brandBy: { color: brand.mint, fontFamily: fonts.medium, fontSize: 12, marginTop: 1 },
  stage: { flexGrow: 1, padding: 24, alignItems: 'center', justifyContent: 'space-between', gap: 20 },
  stageTop: { alignSelf: 'stretch', alignItems: 'flex-end' },
  mobilePage: { flexGrow: 1 },
  hero: { backgroundColor: brand.navy, paddingHorizontal: 18, paddingBottom: 34 },
  heroTitle: { color: brand.navyText, fontFamily: fonts.heading, fontSize: 24, lineHeight: 31, marginTop: 20 },
  mobileForm: { paddingHorizontal: 16, paddingBottom: 28, marginTop: -16, gap: 18, width: '100%', maxWidth: 480, alignSelf: 'center' },
  form: { width: '100%', padding: 18 },
  formWide: { maxWidth: 448, padding: 26 },
  formTitle: { fontFamily: fonts.heading, fontSize: 22, lineHeight: 30 },
  copy: { fontFamily: fonts.body, fontSize: 14, lineHeight: 21 },
  small: { fontFamily: fonts.medium, fontSize: 13, lineHeight: 18 },
  label: { fontFamily: fonts.semibold, fontSize: 13, marginTop: 16, marginBottom: 7 },
  input: { minHeight: 48, borderWidth: 1, borderRadius: 11, flexDirection: 'row', alignItems: 'center' },
  inputText: { flex: 1, minWidth: 0, minHeight: 46, paddingHorizontal: 13, fontFamily: fonts.body, fontSize: 16 },
  code: { minHeight: 46, paddingHorizontal: 12, borderRightWidth: 1, flexDirection: 'row', alignItems: 'center', gap: 5 },
  codeText: { fontFamily: fonts.semibold, fontSize: 14 },
  codeMenu: { borderWidth: 1, borderRadius: 11, marginTop: 6, maxHeight: 220 },
  codeOption: { minHeight: 44, paddingHorizontal: 13, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  hint: { minHeight: 36, justifyContent: 'center', alignSelf: 'flex-start' },
  passwordRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' },
  eye: { width: 46, height: 46, alignItems: 'center', justifyContent: 'center' },
  help: { marginTop: 8 },
  remember: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10, marginVertical: 4 },
  checkbox: { width: 20, height: 20, borderRadius: 5, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  keep: { marginTop: 10 },
  secure: { borderTopWidth: 1, marginTop: 18, paddingTop: 14, flexDirection: 'row', alignItems: 'center', gap: 8 },
  footer: { textAlign: 'center' },
  error: { backgroundColor: '#FEE2E2', borderRadius: 9, padding: 12, marginBottom: 12 },
  errorText: { color: '#991B1B', fontFamily: fonts.medium, fontSize: 13, lineHeight: 19 },
  selectBar: { flexDirection: 'row', alignItems: 'center', gap: 11, borderBottomWidth: 1, paddingHorizontal: 18, paddingBottom: 10 },
  barTitle: { flex: 1, fontFamily: fonts.heading, fontSize: 18 },
  selectPage: { padding: 16, flexGrow: 1 },
  selectPageWide: { justifyContent: 'center', padding: 32 },
  selectInner: { width: '100%', maxWidth: 850, alignSelf: 'center' },
  selectHead: { gap: 14, marginBottom: 18 },
  selectHeadWide: { flexDirection: 'row', alignItems: 'flex-end' },
  eyebrow: { fontFamily: fonts.semibold, fontSize: 13 },
  selectTitle: { fontFamily: fonts.heading, fontSize: 27, lineHeight: 36 },
  search: { paddingLeft: 13 },
  searchWide: { width: 290 },
  cards: { gap: 14 },
  cardsWide: { flexDirection: 'row', flexWrap: 'wrap', gap: 18 },
  cardWide: { width: 270 },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12 },
  cardName: { fontFamily: fonts.heading, fontSize: 16, lineHeight: 23 },
  cardButton: { marginTop: 14 },
  selectFooter: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 10, marginTop: 26 },
});

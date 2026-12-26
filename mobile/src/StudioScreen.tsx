import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ArrowLeft, CalendarDays, ClipboardCheck, House, Menu, MessageSquare, Plus, Send, Share2, SquarePen, Users, type LucideIcon } from 'lucide-react-native';
import { getStudioAccess, getStudioCompanies, getStudioMembers, previewStudioTranslation, setStudioEnabled, setStudioRole, type StudioCompany, type StudioMember, type StudioRole, type StudioTranslationProvider, type StudioTranslationResult } from './api';
import { useTheme } from './theme';
import StudioPosts, { type StudioMediaKind } from './StudioPosts';
import StudioLanguages from './StudioLanguages';
import StudioSocialAccounts from './StudioSocialAccounts';
import StudioPostDestinations from './StudioPostDestinations';
import StudioHome, { type TeamShortcut } from './StudioHome';

const roleLabels = { editor: 'Editor', approver: 'Approver' } as const;
const studioRoles = ['editor', 'approver'] as const;
type StudioAccess = Awaited<ReturnType<typeof getStudioAccess>>;
const primaryNav = [
  { id: 'home', label: 'Home', icon: House },
  { id: 'plan', label: 'Plan', icon: CalendarDays },
  { id: 'create', label: 'Create', icon: SquarePen },
  { id: 'publish', label: 'Publish', icon: Send },
] as const;
const secondaryNav = [
  { id: 'review', label: 'Review queue', icon: ClipboardCheck },
  { id: 'accounts', label: 'Social accounts', icon: Share2 },
  { id: 'members', label: 'Studio roles', icon: Users },
] as const;
type Section = typeof primaryNav[number]['id'] | typeof secondaryNav[number]['id'] | 'more';
const titles: Record<Section, string> = {
  home: 'Studio home', plan: 'Plan', create: 'Create', publish: 'Publish',
  review: 'Review queue', accounts: 'Social accounts', members: 'Studio roles', more: 'More',
};

export default function StudioScreen({ token, onBack, onTeam, onCreateOrganization }: {
  token: string; onBack: () => void; onTeam: (shortcut?: TeamShortcut) => void; onCreateOrganization?: () => void;
}) {
  const { theme } = useTheme();
  const wide = useWindowDimensions().width >= 900;
  const scroll = useRef<ScrollView>(null);
  const [section, setSection] = useState<Section>('home');
  const [startNew, setStartNew] = useState<StudioMediaKind | null>(null);
  const [access, setAccess] = useState<StudioAccess | null>(null);
  const [companies, setCompanies] = useState<StudioCompany[]>([]);
  const [members, setMembers] = useState<StudioMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [destinationRevision, setDestinationRevision] = useState(0);
  const [companyQuery, setCompanyQuery] = useState('');
  const [companyFilter, setCompanyFilter] = useState<'All' | 'Studio enabled' | 'Team only'>('All');

  useEffect(() => {
    let active = true;
    setAccess(null);
    setLoading(true);
    setError('');
    async function load() {
      try {
        const studio = await getStudioAccess(token);
        const organisations = studio.canManageCompanies ? (await getStudioCompanies(token)).companies : [];
        const team = studio.canManageMembers ? (await getStudioMembers(token)).members : [];
        if (active) {
          setAccess(studio);
          setCompanies(organisations);
          setMembers(team);
        }
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : 'Unable to load Studio.');
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => { active = false; };
  }, [token, refresh]);

  async function updateCompany(id: string, enabled: boolean) {
    setSaving(true);
    setError('');
    try {
      const { company } = await setStudioEnabled(token, id, enabled);
      setCompanies((items) => items.map((item) => item.id === id ? { ...item, ...company } : item));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to update Studio access.');
    } finally {
      setSaving(false);
    }
  }

  async function updateMember(member: StudioMember, role: StudioRole, grant: boolean) {
    setSaving(true);
    setError('');
    try {
      const { member: updated } = await setStudioRole(token, member.id, role, grant);
      setMembers((items) => items.map((item) => item.id === updated.id ? updated : item));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to update Studio roles.');
    } finally {
      setSaving(false);
    }
  }

  const card = [styles.card, { backgroundColor: theme.surface, borderColor: theme.border }];
  const workspace = Boolean(access?.company.enabled && !access.canManageCompanies);
  const canEdit = Boolean(access?.canManageMembers || access?.roles.includes('editor'));
  const canReview = Boolean(access?.canManageMembers || access?.roles.includes('approver'));
  const canReadPosts = Boolean(access?.translationProviders);
  const destinationSection = section === 'create' || section === 'review' || section === 'plan' || section === 'publish' ? section : null;
  const secondaryItems = secondaryNav.filter(({ id }) => id !== 'members' || access?.canManageMembers);
  const workspaceName = access?.company.name || 'Nexochat';
  const visibleCompanies = companies.filter((company) =>
    (companyFilter === 'All' || company.enabled === (companyFilter === 'Studio enabled'))
    && [company.name, company.slug, company.admin_name].filter(Boolean).join(' ').toLowerCase().includes(companyQuery.trim().toLowerCase()));

  function navigate(next: Section, newPost: StudioMediaKind | null = null) {
    setStartNew(newPost);
    setSection(next);
    scroll.current?.scrollTo({ y: 0, animated: false });
  }

  function navButton(label: string, Icon: LucideIcon, onPress: () => void, selected = false, compact = false) {
    const color = selected ? theme.accent : theme.text;
    return (
      <Pressable key={label} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected }}
        onPress={onPress} style={({ pressed }) => [
          styles.navButton, compact && styles.compactNav,
          { backgroundColor: selected ? theme.surfaceAlt : 'transparent', opacity: pressed ? 0.65 : 1 },
        ]}>
        <Icon size={18} color={color} />
        <Text numberOfLines={1} style={[styles.navLabel, { color }]}>{label}</Text>
      </Pressable>
    );
  }

  function newPostButton() {
    return <Pressable accessibilityRole="button" onPress={() => navigate('create', 'any')}
      style={[styles.newPost, { backgroundColor: theme.accent }]}>
      <Plus size={17} color={theme.onAccent} />
      <Text style={[styles.navLabel, { color: theme.onAccent }]}>New post</Text>
    </Pressable>;
  }

  return (
    <SafeAreaView style={[styles.page, { backgroundColor: theme.page }]}>
      <View style={[styles.topBar, { backgroundColor: theme.surface, borderColor: theme.border }]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back to workspace" onPress={onBack} style={styles.backButton}>
          <ArrowLeft size={20} color={theme.accent} />
        </Pressable>
        <Image source={require('../assets/icon.png')} style={styles.logo} />
        <View style={styles.label}>
          <Text numberOfLines={1} style={[styles.name, { color: theme.text }]}>{workspaceName}</Text>
          <Text style={[styles.navLabel, { color: theme.accent }]}>Studio</Text>
        </View>
        {workspace && !wide && section === 'home' && Platform.OS === 'web' && canEdit ? newPostButton() : null}
      </View>
      <View style={styles.workspace}>
      {workspace && wide ? (
        <ScrollView key="studio-sidebar" style={[styles.sidebar, { backgroundColor: theme.surface, borderColor: theme.border }]} contentContainerStyle={styles.sidebarContent}>
          {primaryNav.map(({ id, label, icon }) => navButton(label, icon, () => navigate(id), section === id))}
          <View style={[styles.navDivider, { borderColor: theme.border }]} />
          {secondaryItems.map(({ id, label, icon }) => navButton(label, icon, () => navigate(id), section === id))}
          <View style={[styles.navDivider, { borderColor: theme.border }]} />
          {navButton('Team', MessageSquare, () => onTeam())}
        </ScrollView>
      ) : null}
      <ScrollView key="studio-main" ref={scroll} style={styles.main} contentContainerStyle={[styles.content, wide && styles.wideContent]}>
        <View style={styles.headingRow}>
          <Text accessibilityRole="header" style={[styles.heading, { color: theme.headerText }]}>
            {workspace ? titles[section] : access?.canManageCompanies ? 'Organisations' : 'Social Media Studio'}
          </Text>
          {workspace && wide && section === 'home' && Platform.OS === 'web' && canEdit ? newPostButton() : null}
        </View>
        {loading ? <ActivityIndicator color={theme.accent} /> : null}
        {error ? (
          <View style={card}>
            <Text accessibilityRole="alert" style={{ color: theme.text }}>{error}</Text>
            <Pressable accessibilityRole="button" onPress={() => setRefresh((value) => value + 1)} style={styles.link}>
              <Text style={{ color: theme.accent }}>Reload Studio</Text>
            </Pressable>
          </View>
        ) : null}
        {access?.canManageCompanies ? (
          <>
            <View style={[card, styles.row]}>
              <View style={styles.label}>
                <Text style={[styles.name, { color: theme.text }]}>{companies.length} active organizations</Text>
                <Text style={{ color: theme.muted }}>{companies.filter((company) => company.enabled).length} with Studio enabled</Text>
              </View>
              {onCreateOrganization ? navButton('Create organization', Plus, onCreateOrganization) : null}
            </View>
            <TextInput accessibilityLabel="Search organizations" placeholder="Search by name, slug, or administrator"
              placeholderTextColor={theme.muted} value={companyQuery} onChangeText={setCompanyQuery}
              style={[styles.search, { backgroundColor: theme.surface, borderColor: theme.border, color: theme.text }]} />
            <View style={styles.filters}>
              {(['All', 'Studio enabled', 'Team only'] as const).map((filter) => navButton(filter, Users, () => setCompanyFilter(filter), companyFilter === filter))}
            </View>
            {!visibleCompanies.length ? <Text style={{ color: theme.muted }}>No matching organizations.</Text> : null}
            {visibleCompanies.map((company) => (
              <View key={company.id} style={[card, styles.row]}>
                <View style={styles.label}>
                  <Text style={[styles.name, { color: theme.text }]}>{company.name}</Text>
                  <Text style={{ color: theme.muted }}>{company.slug} · {company.enabled ? 'Enabled' : 'Disabled'}</Text>
                  <Text style={{ color: theme.muted }}>{[company.timezone, company.staff_count !== undefined ? `${company.staff_count} active staff` : null, company.admin_name].filter(Boolean).join(' · ')}</Text>
                </View>
                <Switch accessibilityLabel={`Enable Studio for ${company.name}`} disabled={saving} value={company.enabled} onValueChange={(value) => void updateCompany(company.id, value)} />
              </View>
            ))}
          </>
        ) : null}
        {workspace && section === 'home' && access ? (
          <StudioHome token={token} userId={access.userId} canReadPosts={canReadPosts}
            canCreate={canEdit} canReview={access.canReview} canReviewPosts={canReview}
            timezone={access.company.timezone} wide={wide} onOpen={(next) => navigate(next)}
            onCreate={(media) => navigate('create', media)} onTeam={onTeam} />
        ) : null}
        {workspace && section === 'more' ? (
          <View style={card}>
            {secondaryItems.map(({ id, label, icon }) => navButton(label, icon, () => navigate(id)))}
            {navButton('Team', MessageSquare, () => onTeam())}
          </View>
        ) : null}
        {workspace && section === 'accounts' && access ? (
          <StudioSocialAccounts key={token} token={token} canManage={access.canManageMembers} members={members} />
        ) : null}
        {access?.translationProviders && (section === 'create' || (section === 'review' && canReview)) ? (
          <StudioPosts key={`posts:${section}`} token={token} userId={access.userId} companyAdmin={access.canManageMembers}
            canEdit={section === 'create' && canEdit}
            canReview={canReview}
            startNew={startNew}
            reviewOnly={section === 'review'}
            canTranslate={access.translationProviders.openai} languages={access.translationLanguages}
            onDestinationAdded={() => setDestinationRevision((value) => value + 1)} />
        ) : null}
        {workspace && destinationSection && access ? (
          <StudioPostDestinations key={`destinations:${destinationSection}`} token={token} userId={access.userId} section={destinationSection}
            admin={access.canManageMembers} revision={destinationRevision} timezone={access.company.timezone} />
        ) : null}
        {access?.canManageMembers && section === 'members' ? (
          <>
            <Text style={{ color: theme.muted }}>{access.company.name} · Studio roles for active members</Text>
            {members.map((member) => {
              const name = [member.first_name, member.last_name].filter(Boolean).join(' ');
              return (
                <View key={member.id} style={card}>
                  <Text style={[styles.name, { color: theme.text }]}>{name}</Text>
                  <Text style={{ color: theme.muted }}>{member.username || member.mobile_number}</Text>
                  {studioRoles.map((role) => (
                    <View key={role} style={styles.row}>
                      <Text style={{ color: theme.text }}>{roleLabels[role]}</Text>
                      <Switch accessibilityLabel={`${roleLabels[role]} role for ${name}`} disabled={saving} value={member.roles.includes(role)} onValueChange={(value) => void updateMember(member, role, value)} />
                    </View>
                  ))}
                </View>
              );
            })}
          </>
        ) : null}
        {access && !access.canManageCompanies && !workspace ? (
          <View style={card}>
            <Text style={[styles.name, { color: theme.text }]}>{access.company.name}</Text>
            <Text style={{ color: theme.muted }}>Studio is disabled for this organisation.</Text>
          </View>
        ) : null}
        {access?.translationProviders && section === 'create' ? (
          <TranslationPreview token={token} providers={access.translationProviders} languages={access.translationLanguages} />
        ) : null}
      </ScrollView>
      </View>
      {workspace && !wide ? (
        <View style={[styles.bottomNav, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          {primaryNav.map(({ id, label, icon }) => navButton(label, icon, () => navigate(id), section === id, true))}
          {navButton('More', Menu, () => navigate('more'), secondaryItems.some(({ id }) => id === section) || section === 'more', true)}
        </View>
      ) : null}
    </SafeAreaView>
  );
}

const providerNames = { openai: 'OpenAI', mayura: 'Sarvam Mayura' };
const providerIds = ['openai', 'mayura'] as const;

function TranslationPreview({ token, providers, languages }: {
  token: string;
  providers: Record<StudioTranslationProvider, boolean>;
  languages: Record<string, string>;
}) {
  const { theme } = useTheme();
  const [caption, setCaption] = useState('');
  const [target, setTarget] = useState('en');
  const [results, setResults] = useState<StudioTranslationResult[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const configured = providerIds.filter((provider) => providers[provider]);
  const disabled = submitting || !caption.trim() || !configured.length;

  async function translate() {
    if (disabled) return;
    setSubmitting(true);
    setResults([]);
    setError('');
    try {
      const preview = await previewStudioTranslation(token, caption, target);
      setResults(preview.results);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to translate the caption.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      <Text accessibilityRole="header" style={[styles.name, { color: theme.text }]}>Caption translation</Text>
      <Text style={{ color: theme.muted }}>
        {configured.length
          ? `Translate captions for review using ${configured.map((provider) => providerNames[provider]).join(' and ')}. The source language is detected automatically.`
          : 'Ask your administrator to configure the translation providers.'}
      </Text>
      <StudioLanguages options={languages} value={target} disabled={submitting} onChange={(value) => { setTarget(value); setResults([]); setError(''); }} />
      <TextInput
        accessibilityLabel="Caption to translate"
        placeholder="Paste a caption"
        placeholderTextColor={theme.muted}
        value={caption}
        onChangeText={(value) => { setCaption(value); setResults([]); setError(''); }}
        maxLength={4000}
        editable={!submitting}
        multiline
        style={[styles.caption, { borderColor: theme.border, color: theme.text, backgroundColor: theme.page }]}
      />
      <Text style={{ color: theme.muted }}>{caption.length}/4000</Text>
      <Pressable accessibilityRole="button" accessibilityState={{ disabled, busy: submitting }} disabled={disabled} onPress={() => void translate()} style={[styles.action, { backgroundColor: disabled ? theme.surfaceAlt : theme.accent }]}>
        <Text style={{ color: disabled ? theme.muted : theme.onAccent }}>
          {submitting ? 'Translating…' : configured.length === 2 ? 'Compare translations' : 'Translate caption'}
        </Text>
      </Pressable>
      {error ? <Text accessibilityRole="alert" style={{ color: theme.text }}>{error}</Text> : null}
      <View accessibilityLiveRegion="polite" style={styles.results}>
        {results.map((result) => (
          <View key={result.provider} style={[styles.card, styles.result, { borderColor: theme.border }]}>
            <Text style={[styles.name, { color: theme.text }]}>{providerNames[result.provider]}</Text>
            {result.status === 'ok' ? (
              <Text selectable style={{ color: theme.text }}>{result.translation}</Text>
            ) : (
              <Text style={{ color: theme.muted }}>{result.status === 'unconfigured' ? 'Provider is not configured.' : result.status === 'unsupported' ? 'This provider does not support this target language or text length.' : 'Translation unavailable. Try again.'}</Text>
            )}
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  topBar: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 60, paddingHorizontal: 12, borderBottomWidth: 1 },
  logo: { width: 28, height: 28, borderRadius: 6 },
  backButton: { minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center' },
  workspace: { flex: 1, flexDirection: 'row' },
  sidebar: { width: 222, flexGrow: 0, borderRightWidth: 1 },
  sidebarContent: { padding: 12, gap: 4 },
  main: { flex: 1 },
  content: { width: '100%', alignSelf: 'center', padding: 16, gap: 16 },
  wideContent: { maxWidth: 1280, padding: 24 },
  headingRow: { flexDirection: 'row', gap: 12, alignItems: 'center', justifyContent: 'space-between' },
  heading: { fontSize: 28, fontWeight: '700' },
  navButton: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 10, borderRadius: 8 },
  navLabel: { fontSize: 13, fontWeight: '600' },
  navDivider: { borderTopWidth: 1, marginVertical: 8 },
  bottomNav: { flexDirection: 'row', borderTopWidth: 1, padding: 4 },
  compactNav: { flex: 1, flexDirection: 'column', justifyContent: 'center', gap: 3, minHeight: 52, paddingHorizontal: 1 },
  newPost: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, paddingHorizontal: 12, borderRadius: 8 },
  search: { minHeight: 44, borderRadius: 10, borderWidth: 1, paddingHorizontal: 12 },
  filters: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  link: { alignSelf: 'flex-start', justifyContent: 'center', minHeight: 44 },
  card: { borderWidth: 1, borderRadius: 14, padding: 14, gap: 6 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 44 },
  label: { flex: 1, gap: 4 },
  name: { fontSize: 16, fontWeight: '600' },
  caption: { minHeight: 120, borderWidth: 1, borderRadius: 10, padding: 12, textAlignVertical: 'top' },
  action: { alignSelf: 'flex-start', justifyContent: 'center', minHeight: 44, borderRadius: 10, paddingHorizontal: 14 },
  results: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  result: { flexGrow: 1, flexBasis: 235 },
});

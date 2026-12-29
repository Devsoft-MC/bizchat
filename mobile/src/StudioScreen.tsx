import { StoryComposer } from './StudioStories';
import MobileDashboard from './MobileDashboard';
import StudioBar, { workspaceTabs } from './StudioBar';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Bell, Building2, CalendarClock, CalendarDays, ChevronsUpDown, ClipboardCheck, FileText, FolderOpen, History, House, LogOut, Menu, MessageSquare, Phone, Plus, Send, Settings, Share2, ShieldCheck, SquarePen, UserCog, UserPlus, Users, UsersRound, Video, type LucideIcon } from 'lucide-react-native';
import { getStudioAccess, getStudioMembers, previewStudioTranslation, setStudioRole, type StudioMember, type StudioRole, type StudioTranslationProvider, type StudioTranslationResult } from './api';
import { useTheme } from './theme';
import StudioPosts, { type StudioMediaKind } from './StudioPosts';
import StudioLanguages from './StudioLanguages';
import StudioSocialAccounts from './StudioSocialAccounts';
import StudioPostDestinations, { type PublishView } from './StudioPostDestinations';
import StudioHome, { type TeamShortcut } from './StudioHome';
import AdminOverview from './AdminOverview';
import WorkspaceSearch from './WorkspaceSearch';
import type { User } from './types';
import { fonts, GradientButton, Initials, initialsOf, Logo, ThemeButton } from './ui';

const roleLabels = { editor: 'Editor', approver: 'Approver' } as const;
const studioRoles = ['editor', 'approver'] as const;
type StudioAccess = Awaited<ReturnType<typeof getStudioAccess>>;
export type WorkspaceSection = 'story' | 'content' | 'home' | 'plan' | 'create' | 'review' | 'publish' | 'accounts' | 'members' | 'admin' | 'users' | 'departments' | 'more';
const titles: Record<WorkspaceSection, string> = {
  story: 'Create Story', content: 'My Content', home: 'Home', plan: 'Plan', create: 'Create', publish: 'Publish', review: 'Content review',
  accounts: 'Social accounts', members: 'Roles & permissions', admin: 'Admin overview', users: 'Users', departments: 'Departments', more: 'More',
};
type NavItem = { label: string; icon: LucideIcon; onPress: () => void; selected?: boolean; count?: number };

// The signed-in workspace: Home, content, and administration share one navigation.
export default function StudioScreen({ token, user, initialSection = 'home', initialMedia, unread, renderUsers, renderDepartments, onAddEmployee, onTeam, onOpenConversation, onSwitchOrganization, onLogout }: {
  token: string; user: User; initialSection?: WorkspaceSection; initialMedia?: StudioMediaKind | null; unread: number;
  renderUsers: () => React.ReactNode; renderDepartments: () => React.ReactNode; onAddEmployee: () => void;
  onTeam: (shortcut?: TeamShortcut) => void; onOpenConversation: (conversationId: string) => void;
  onSwitchOrganization: () => void; onLogout: () => Promise<void>;
}) {
  const { theme } = useTheme();
  const { width } = useWindowDimensions();
  const wide = width >= 900;
  const insets = useSafeAreaInsets();
  const scroll = useRef<ScrollView>(null);
  const [section, setSection] = useState<WorkspaceSection>(initialSection);
  const [startNew, setStartNew] = useState<StudioMediaKind | null>(initialMedia ?? null);
  const [access, setAccess] = useState<StudioAccess | null>(null);
  const [publishView, setPublishView] = useState<PublishView>('Ready to publish');
  const [members, setMembers] = useState<StudioMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [destinationRevision, setDestinationRevision] = useState(0);

  useEffect(() => {
    let active = true;
    setAccess(null);
    setLoading(true);
    setError('');
    async function load() {
      try {
        const studio = await getStudioAccess(token);
        const team = studio.canManageMembers ? (await getStudioMembers(token)).members : [];
        if (active) {
          setAccess(studio);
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

  const contentDetail = section === 'publish' || section === 'review' || (section === 'create' && !startNew);
  const inContent = section === 'content' || contentDetail;
  const landing: WorkspaceSection = access?.canAccessWorkspace ? 'home' : 'admin';
  useEffect(() => {
    if (Platform.OS !== 'android' || section === landing) return undefined;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => { navigate(contentDetail && !wide ? 'content' : landing); return true; });
    return () => subscription.remove();
  }, [section, landing, contentDetail, wide]);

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
  const isAdmin = user.role === 'company_admin';
  const workspace = Boolean(access?.canAccessWorkspace);
  const canEdit = Boolean(access?.canCreate);
  const canReviewPosts = Boolean(access?.canManageMembers || access?.roles.includes('approver'));
  const canReadPosts = Boolean(access?.translationProviders);
  const canCreateHere = canEdit && Platform.OS === 'web';
  const destinationSection = section === 'create' || section === 'review' || section === 'plan' || section === 'publish' ? section : null;
  const workspaceName = access?.company.name || 'NexoChat';
  const fullName = [user.first_name, user.last_name].filter(Boolean).join(' ');
  const roleLabel = isAdmin ? 'Organization Admin' : access?.roles.includes('approver') ? 'Approver' : access?.roles.includes('editor') ? 'Editor' : access?.canPublish ? 'Publisher' : 'Team member';

  function navigate(next: WorkspaceSection, newPost: StudioMediaKind | null = null, view: PublishView = 'Ready to publish') {
    setStartNew(newPost);
    setPublishView(view);
    setSection(next);
    scroll.current?.scrollTo({ y: 0, animated: false });
  }
  const go = (label: string, icon: LucideIcon, next: WorkspaceSection): NavItem => ({ label, icon, onPress: () => navigate(next), selected: section === next && !(next === 'create' && startNew) });
  const publish = (label: string, icon: LucideIcon, view: PublishView): NavItem => ({ label, icon, onPress: () => navigate('publish', null, view), selected: section === 'publish' && publishView === view });
  const team = (label: string, icon: LucideIcon, shortcut: TeamShortcut, count?: number): NavItem => ({ label, icon, onPress: () => onTeam(shortcut), count });

  const contentGroups: { title: string; items: NavItem[] }[] = workspace ? [
    { title: 'Plan', items: [go('Content calendar', CalendarDays, 'plan')] },
    ...(canReadPosts || canEdit || access?.canReview ? [{ title: 'Create', items: [
      ...(canCreateHere ? [{ label: 'New post', icon: SquarePen, onPress: () => navigate('create', 'any'), selected: section === 'create' && Boolean(startNew) }, go('New Story', SquarePen, 'story')] : []),
      go(canEdit ? 'My drafts' : 'Posts', FileText, 'create'),
      ...(access?.canReview ? [go('Content review', ClipboardCheck, 'review')] : []),
    ] }] : []),
    { title: 'Publish', items: [
      publish('Ready to publish', Send, 'Ready to publish'), publish('Scheduled posts', CalendarClock, 'Scheduled'), publish('Ads', Send, 'Ads'), publish('Publishing history', History, 'Publication history'),
      ...(!isAdmin ? [go('Social accounts', Share2, 'accounts')] : []),
    ] },
  ] : [];
  const teamGroup = { title: 'Team', items: [
    team('Chats', MessageSquare, 'chats', unread), team('Group chats', UsersRound, 'groups'), team('People', Users, 'people'), team('Calls', Phone, 'calls'), team('Meetings', Video, 'meetings'),
  ] };
  const adminGroups = isAdmin ? [{ title: 'Admin', items: [
    go('Admin overview', ShieldCheck, 'admin'), go('Users', UserCog, 'users'), go('Departments', Building2, 'departments'),
    ...(access?.canManageMembers ? [go('Roles & permissions', ShieldCheck, 'members'), go('Social accounts', Share2, 'accounts')] : []),
  ] }] : [];
  const accountItems: NavItem[] = [
    { label: 'Settings', icon: Settings, onPress: () => onTeam('settings') },
    { label: 'Sign out', icon: LogOut, onPress: () => void onLogout() },
  ];
  const bottomItems: NavItem[] = [
    team('Team', MessageSquare, 'chats', unread),
    ...(isAdmin ? [{ ...go('Admin', ShieldCheck, 'admin'), selected: ['admin', 'users', 'departments', 'members', 'accounts'].includes(section) }] : []),
    go('More', Menu, 'more'),
  ];

  function navButton({ label, icon: Icon, onPress, selected = false, count }: NavItem, compact = false) {
    const color = selected ? theme.accent : compact ? theme.muted : theme.text;
    return (
      <Pressable key={label} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected }}
        onPress={onPress} style={({ pressed }) => [
          styles.navButton, compact && styles.compactNav,
          { backgroundColor: selected && !compact ? theme.headerRaised : 'transparent', opacity: pressed ? 0.65 : 1 },
        ]}>
        <View>
          <Icon size={compact ? 20 : 17} color={color} />
          {compact && count ? <View style={styles.dot} /> : null}
        </View>
        <Text numberOfLines={1} style={[styles.navLabel, compact ? styles.compactLabel : styles.flex, { color }]}>{label}</Text>
        {!compact && count ? <Text accessibilityLabel={`${count} unread`} style={[styles.count, { color: theme.accent, backgroundColor: theme.avatar }]}>{count > 99 ? '99+' : count}</Text> : null}
      </Pressable>
    );
  }
  const navGroups = (groups: { title: string; items: NavItem[] }[]) => groups.map(({ title, items }) => <View key={title} style={styles.navGroup}>
    <Text style={[styles.navGroupTitle, { color: theme.muted }]}>{title}</Text>
    {items.map((item) => navButton(item))}
  </View>);
  const iconButton = (label: string, Icon: LucideIcon, onPress: () => void, count = 0) => (
    <Pressable accessibilityRole="button" accessibilityLabel={count ? `${label}, ${count} unread` : label} onPress={onPress}
      style={({ pressed }) => [styles.iconButton, { borderColor: theme.border, backgroundColor: theme.surface, opacity: pressed ? 0.7 : 1 }]}>
      <Icon size={18} color={theme.text} />
      {count ? <View style={styles.iconBadge}><Text style={styles.iconBadgeText}>{count > 99 ? '99+' : count}</Text></View> : null}
    </Pressable>
  );
  const switcher = <Pressable accessibilityRole="button" accessibilityLabel="Switch organization" onPress={onSwitchOrganization}
    style={({ pressed }) => [styles.switcher, wide && { borderWidth: 1, borderColor: theme.border, paddingHorizontal: 10 }, !wide && {flex:1,maxWidth:'100%'}, { opacity: pressed ? 0.7 : 1 }]}>
    {wide ? <Initials name={workspaceName} size={28} /> : <Logo size={34} />}
    <Text numberOfLines={1} style={[styles.workspaceName, { color: theme.text }]}>{workspaceName}</Text>
    <ChevronsUpDown size={15} color={theme.muted} />
  </Pressable>;

  function openDestinationVersions() {
    setDestinationRevision((value) => value + 1);
    if (Platform.OS === 'web') {
      setTimeout(() => document.getElementById('studio-destination-versions')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
    }
  }

  return (
    <View style={[styles.page, { backgroundColor: theme.page }]}>
      <View style={styles.workspace}>
      {wide ? (
        <View style={[styles.sidebar, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <View style={[styles.brand, { borderColor: theme.border }]}><Logo size={32} /><Text style={[styles.brandName, { color: theme.text }]}>NexoChat</Text></View>
          <ScrollView key="studio-sidebar" contentContainerStyle={styles.sidebarContent}>
            {workspace && navButton(go('Home', House, 'home'))}
            {workspace && navButton(go('My Content', FolderOpen, 'content'))}
            {access ? navGroups([...contentGroups, teamGroup, ...adminGroups]) : null}
          </ScrollView>
          <View style={[styles.sidebarFooter, { borderColor: theme.border }]}>{accountItems.map((item) => navButton(item))}</View>
        </View>
      ) : null}
      <View style={styles.main}>
      <View style={[styles.topBar, { backgroundColor: theme.surface, borderColor: theme.border, paddingTop: insets.top + 9 }]}>
        {switcher}
        {wide && workspace ? <WorkspaceSearch token={token} canReadPosts={canReadPosts} onOpenPosts={() => navigate('create')} onOpenConversation={onOpenConversation} /> : null}
        {wide ? <View style={styles.flex} /> : null}
        {wide ? iconButton('Open chats', MessageSquare, () => onTeam('chats')) : null}
        {wide ? iconButton('Open calls', Phone, () => onTeam('calls')) : null}
        {iconButton('Open notifications', Bell, () => onTeam('inbox'), unread)}
        {wide && <ThemeButton />}
        {wide ? <Pressable accessibilityRole="button" accessibilityLabel={`Profile and settings for ${fullName}`} onPress={() => onTeam('settings')}
          style={[styles.avatar, { backgroundColor: theme.accent }]}><Text style={[styles.avatarText, { color: theme.onAccent }]}>{initialsOf(fullName)}</Text></Pressable> : null}
      </View>
      <ScrollView key="studio-main" ref={scroll} style={styles.main} keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.content, wide && styles.wideContent]}>
        {!wide && workspace && (contentDetail || section === 'admin') && (
          <Pressable accessibilityRole="button" style={{alignSelf:'flex-start',paddingVertical:10}}
            onPress={()=>navigate(contentDetail ? 'content' : 'more')}>
            <Text style={{color:theme.accent}}>{contentDetail ? '‹ My Content' : '‹ More'}</Text>
          </Pressable>
        )}
        {section !== 'home' && section !== 'users' && (wide || section !== 'publish') ? <View style={styles.headingRow}>
          <Text accessibilityRole="header" style={[styles.heading, { color: theme.text }]}>{!wide && section === 'create' && !startNew ? 'Drafts' : titles[section]}</Text>
          {section === 'admin' && wide ? <GradientButton label="Add employee" icon={UserPlus} onPress={onAddEmployee} /> : null}
        </View> : null}
        {loading ? <ActivityIndicator color={theme.accent} /> : null}
        {error ? (
          <View style={card}>
            <Text accessibilityRole="alert" style={{ color: theme.text }}>{error}</Text>
            <Pressable accessibilityRole="button" onPress={() => setRefresh((value) => value + 1)} style={styles.link}>
              <Text style={{ color: theme.accent }}>Reload Studio</Text>
            </Pressable>
          </View>
        ) : null}
        {workspace && section === 'home' && access && !wide && (
          <MobileDashboard token={token} user={user} unread={unread} canReadPosts={canReadPosts} canReviewPosts={canReviewPosts}
            timezone={access.company.timezone} onOpen={(next, view) => navigate(next, null, view)} onTeam={onTeam} />
        )}
        {workspace && section === 'home' && access && wide ? (
          <StudioHome token={token} user={user} companyName={workspaceName} roleLabel={roleLabel} canReadPosts={canReadPosts}
            canCreate={canEdit} canReview={access.canReview} canReviewPosts={canReviewPosts}
            timezone={access.company.timezone} wide={width >= 1180} onOpen={(next, view) => navigate(next, null, view)}
            onCreate={(media) => navigate('create', media)} onTeam={onTeam} onOpenConversation={onOpenConversation} />
        ) : null}
        {access && !workspace && section === 'home' ? (
          <View style={card}><Text style={{ color: theme.muted }}>Social Media Studio is turned off for this organization. Team chat, calls, and meetings are still available.</Text></View>
        ) : null}
        {isAdmin && section === 'admin' && access ? (
          <AdminOverview token={token} studio={access.canManageMembers} wide={wide} onOpen={(next) => navigate(next)} />
        ) : null}
        {isAdmin && section === 'users' ? renderUsers() : null}
        {isAdmin && section === 'departments' ? renderDepartments() : null}
        {workspace && section === 'content' && <View style={card}>
          {canEdit && navButton(go('Drafts', FileText, 'create'))}
          {(access?.canReview || canEdit) && navButton(go('Review', ClipboardCheck, 'review'))}
          {navButton(publish('Approved', Send, 'Ready to publish'))}
          {navButton(publish('Published', History, 'Publication history'))}
          {navButton(publish('Ads', Share2, 'Ads'))}
          {navButton(publish('Publishing issues', ClipboardCheck, 'Needs attention'))}
        </View>}
        {section === 'more' && workspace && !wide ? (
          <View style={card}>
            <View style={{flexDirection:'row', gap:12, alignItems:'center', paddingVertical:10}}>
              <Initials name={fullName} size={42} />
              <View style={styles.flex}><Text style={{fontFamily:fonts.semibold, color:theme.text}}>{fullName}</Text>
                <Text style={{color:theme.muted}}>{roleLabel} · {workspaceName}</Text></View>
            </View>
            {isAdmin ? navButton(go('Administration', ShieldCheck, 'admin')) : navButton(go('Social accounts', Share2, 'accounts'))}
            {accountItems.map(item => navButton(item))}
          </View>
        ) : section === 'more' ? (
          <View style={card}>
            {navGroups([...contentGroups, ...adminGroups, { title: 'Account', items: accountItems }])}
          </View>
        ) : null}
        {workspace && section === 'accounts' && access ? (
          <StudioSocialAccounts key={token} token={token} canManage={access.canManageMembers} members={members} />
        ) : null}
        {access?.translationProviders && (section === 'create' || (section === 'review' && canReviewPosts)) ? (
          <StudioPosts key={`posts:${section}:${startNew ?? ''}`} token={token} userId={access.userId} companyAdmin={access.canManageMembers}
            canEdit={section === 'create' && canEdit}
            canReview={canReviewPosts}
            draftsOnly={!wide && section === 'create'} startNew={startNew}
            reviewOnly={section === 'review'}
            canTranslate={access.translationProviders.openai} languages={access.translationLanguages}
            onDestinationAdded={openDestinationVersions} />
        ) : null}
        {canCreateHere && access && section === 'story' && <StoryComposer token={token} userId={access.userId}
          admin={access.canManageMembers} onDone={draft => navigate(draft ? 'create' : 'review')} />}
        {workspace && destinationSection && access ? (
          <StudioPostDestinations key={`destinations:${destinationSection}:${publishView}`} mobile={!wide} onMeetings={() => onTeam('meetings')} initialView={publishView} token={token} userId={access.userId} section={destinationSection}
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
        {access?.translationProviders && section === 'create' ? (
          <TranslationPreview token={token} providers={access.translationProviders} languages={access.translationLanguages} />
        ) : null}
      </ScrollView>
      </View>
      </View>
      {!wide && workspace ? (
        <StudioBar active={section === 'home' ? 'Home' : section === 'plan' ? 'Plan' : inContent ? 'My Content' : section === 'story' || section === 'create' ? 'Create' : 'More'}
          unread={unread} canCreate={canCreateHere} onChoose={item => {
            if (item === 'Team' || item === 'Meeting') onTeam(item === 'Team' ? 'chats' : 'schedule');
            else if (item === 'Story') navigate('story');
            else if (item === 'Video' || item === 'Post') navigate('create', item === 'Video' ? 'video' : 'image');
            else navigate(workspaceTabs[item]);
          }}/>
      ) : !wide ? (
        <View style={[styles.bottomNav, { backgroundColor: theme.surface, borderColor: theme.border, paddingBottom: Math.max(insets.bottom, 4) }]}>
          {bottomItems.map((item) => navButton(item, true))}
        </View>
      ) : null}
    </View>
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
  flex: { flex: 1, minWidth: 0 },
  topBar: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 64, paddingHorizontal: 14, paddingBottom: 9, borderBottomWidth: 1, zIndex: 10 },
  switcher: { minHeight: 44, borderRadius: 11, flexDirection: 'row', alignItems: 'center', gap: 9, maxWidth: 260 },
  workspaceName: { fontFamily: fonts.heading, fontSize: 15, flexShrink: 1 },
  iconButton: { width: 44, height: 44, borderWidth: 1, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  iconBadge: { position: 'absolute', top: -6, right: -6, minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 4, backgroundColor: '#B91C1C', alignItems: 'center', justifyContent: 'center' },
  iconBadgeText: { color: '#FFFFFF', fontFamily: fonts.semibold, fontSize: 11 },
  avatar: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontFamily: fonts.semibold, fontSize: 14 },
  workspace: { flex: 1, flexDirection: 'row' },
  sidebar: { width: 236, borderRightWidth: 1 },
  brand: { minHeight: 64, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 10, borderBottomWidth: 1 },
  brandName: { fontFamily: fonts.heading, fontSize: 18 },
  sidebarContent: { padding: 12 },
  sidebarFooter: { borderTopWidth: 1, padding: 8 },
  navGroup: { marginTop: 9 },
  navGroupTitle: { fontFamily: fonts.semibold, fontSize: 12, paddingHorizontal: 12, marginBottom: 3 },
  main: { flex: 1, minWidth: 0 },
  content: { width: '100%', padding: 16, paddingBottom: 28, gap: 16 },
  wideContent: { maxWidth: 1400, padding: 24 },
  headingRow: { flexDirection: 'row', gap: 12, alignItems: 'center', justifyContent: 'space-between' },
  heading: { fontFamily: fonts.heading, fontSize: 24, lineHeight: 32 },
  navButton: { minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: 11, paddingHorizontal: 12, borderRadius: 9 },
  navLabel: { fontFamily: fonts.medium, fontSize: 14 },
  count: { fontFamily: fonts.semibold, fontSize: 11, borderRadius: 10, overflow: 'hidden', paddingHorizontal: 7, paddingVertical: 2 },
  bottomNav: { flexDirection: 'row', borderTopWidth: 1, padding: 4 },
  compactNav: { flex: 1, flexDirection: 'column', justifyContent: 'center', gap: 4, minHeight: 54, paddingHorizontal: 1 },
  compactLabel: { fontSize: 12 },
  dot: { position: 'absolute', top: -3, right: -5, width: 9, height: 9, borderRadius: 5, backgroundColor: '#B91C1C' },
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

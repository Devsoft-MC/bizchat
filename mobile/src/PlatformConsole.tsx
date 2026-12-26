import { StatusBar } from 'expo-status-bar';
import { Activity, Building2, LogOut, MessageSquare, Plus, Repeat, Search, SlidersHorizontal, Users, type LucideIcon } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getStudioCompanies, setCompanyStatus, setStudioEnabled, type StudioCompany } from './api';
import { useTheme } from './theme';
import { Badge, brand, fonts, GradientButton, Initials, Logo, Panel, PanelHeader, SoftButton, StatCard, ThemeButton, type Tone } from './ui';

export type PlatformSection = 'organizations' | 'provisioning' | 'studio' | 'usage';
const sections: { id: PlatformSection; label: string; title: string; icon: LucideIcon }[] = [
  { id: 'organizations', label: 'Organizations', title: 'Customer organizations', icon: Building2 },
  { id: 'provisioning', label: 'New organization', title: 'Create an organization', icon: Plus },
  { id: 'studio', label: 'Studio access', title: 'Studio access', icon: SlidersHorizontal },
  { id: 'usage', label: 'Usage', title: 'Platform usage', icon: Activity },
];
const filters = ['All', 'Active', 'Suspended', 'Studio enabled', 'Team only'] as const;
const tones: Tone[] = ['blue', 'violet', 'teal'];

export default function PlatformConsole({ token, initialSection = 'organizations', renderCreate, onTeam, onStaff, onSwitchOrganization, onLogout }: {
  token: string; initialSection?: PlatformSection; renderCreate: (onCreated: () => void) => React.ReactNode;
  onTeam: () => void; onStaff: () => void; onSwitchOrganization: () => void; onLogout: () => Promise<void>;
}) {
  const { theme } = useTheme();
  const wide = useWindowDimensions().width >= 900;
  const insets = useSafeAreaInsets();
  const scroll = useRef<ScrollView>(null);
  const [section, setSection] = useState(initialSection);
  const [companies, setCompanies] = useState<StudioCompany[]>();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<typeof filters[number]>('All');
  const [confirming, setConfirming] = useState('');
  const [saving, setSaving] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    let active = true;
    setError('');
    getStudioCompanies(token).then((result) => { if (active) setCompanies(result.companies); })
      .catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : 'Unable to load organizations.'); });
    return () => { active = false; };
  }, [token, refresh]);

  function open(next: PlatformSection) {
    setSection(next);
    setConfirming('');
    setNotice('');
    setQuery('');
    setFilter('All');
    scroll.current?.scrollTo({ y: 0, animated: false });
  }

  async function save(company: StudioCompany, action: () => Promise<{ company: Partial<StudioCompany> }>) {
    setSaving(company.id);
    setError('');
    setNotice('');
    try {
      const { company: updated } = await action();
      setCompanies((items) => items?.map((item) => item.id === company.id ? { ...item, ...updated } : item));
      setConfirming('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to update the organization.');
    } finally {
      setSaving('');
    }
  }

  // The platform's own company is where the Super Admin signs in, not a customer.
  const customers = companies?.filter((company) => !company.is_platform) ?? [];
  const isActive = (company: StudioCompany) => company.status === 'active';
  const visible = customers.filter((company) => (filter === 'All'
    || (filter === 'Active' && isActive(company)) || (filter === 'Suspended' && !isActive(company))
    || (filter === 'Studio enabled' && company.enabled) || (filter === 'Team only' && !company.enabled))
    && [company.name, company.slug, company.admin_name].filter(Boolean).join(' ').toLowerCase().includes(query.trim().toLowerCase()));

  function nav(label: string, Icon: LucideIcon, onPress: () => void, selected = false) {
    return <Pressable key={label} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected }} onPress={onPress}
      style={({ pressed }) => [styles.nav, !wide && styles.navTab, { backgroundColor: selected ? brand.royal : 'transparent', opacity: pressed ? 0.7 : 1 }]}>
      <Icon size={17} color={selected ? '#FFFFFF' : '#CBD5E1'} />
      <Text style={[styles.navText, { color: selected ? '#FFFFFF' : '#CBD5E1' }]}>{label}</Text>
    </Pressable>;
  }
  const workspaceNav = [nav('Team chat', MessageSquare, onTeam), nav('Staff accounts', Users, onStaff)];
  const sessionNav = [nav('Switch organization', Repeat, onSwitchOrganization), nav('Sign out', LogOut, () => void onLogout())];

  function companyRow(company: StudioCompany, index: number) {
    const active = isActive(company);
    const busy = saving === company.id;
    return <View key={company.id} style={[styles.company, { borderColor: theme.border }]}>
      <View style={styles.companyTop}>
        <Initials name={company.name} tone={active ? tones[index % tones.length] : 'red'} />
        <View style={styles.flex}>
          <Text style={[styles.name, { color: theme.text }]}>{company.name}</Text>
          <Text style={[styles.copy, { color: theme.muted }]}>{[company.slug, company.country, company.admin_name ? `Admin: ${company.admin_name}` : 'No active admin'].filter(Boolean).join(' · ')}</Text>
        </View>
        {section === 'usage' ? null : section === 'studio' ? <Switch accessibilityLabel={`Enable Studio for ${company.name}`} disabled={busy || !active} value={company.enabled}
          onValueChange={(enabled) => void save(company, () => setStudioEnabled(token, company.id, enabled))} />
          : <View style={[styles.badges, wide && styles.badgesWide]}>
            <Badge label={active ? 'Active' : 'Suspended'} tone={active ? 'teal' : 'red'} />
            <Badge label={company.enabled ? 'Studio on' : 'Team only'} tone={company.enabled ? 'violet' : 'neutral'} />
          </View>}
        {section === 'organizations' && wide ? statusButton(company, active, busy) : null}
      </View>
      {section === 'usage' ? <View style={styles.usage}>
        {([['Active staff', company.staff_count], ['Departments', company.department_count], ['Studio posts', company.post_count]] as const).map(([label, value]) =>
          <Text key={label} style={[styles.copy, { color: theme.muted }]}><Text style={[styles.name, { color: theme.text }]}>{value ?? 0}</Text> {label}</Text>)}
      </View> : null}
      {section === 'organizations' && !wide && confirming !== company.id ? statusButton(company, active, busy) : null}
      {confirming === company.id ? <View style={[styles.confirm, { backgroundColor: theme.surfaceAlt }]}>
        <Text style={[styles.copy, styles.flexText, { color: theme.text }]}>Suspend {company.name}? Everyone there is signed out and can’t sign in until you activate it again. Their data is kept.</Text>
        <View style={styles.wrap}>
          <SoftButton label="Cancel" disabled={busy} onPress={() => setConfirming('')} />
          <SoftButton label={busy ? 'Suspending…' : 'Suspend organization'} tone="red" disabled={busy} onPress={() => void save(company, () => setCompanyStatus(token, company.id, 'suspended'))} />
        </View>
      </View> : null}
    </View>;
  }
  function statusButton(company: StudioCompany, active: boolean, busy: boolean) {
    return <SoftButton label={active ? 'Suspend' : busy ? 'Activating…' : 'Activate'} accessibilityLabel={`${active ? 'Suspend' : 'Activate'} ${company.name}`} disabled={busy}
      onPress={() => active ? setConfirming(company.id) : void save(company, () => setCompanyStatus(token, company.id, 'active'))} />;
  }

  return <View style={[styles.flex, wide && styles.horizontal, { backgroundColor: theme.page }]}>
    <StatusBar style="light" />
    {wide ? <ScrollView style={styles.sidebar} contentContainerStyle={styles.sidebarContent}>
      <View style={styles.identity}><Logo size={36} /><View style={styles.flex}>
        <Text style={styles.platform}>Nexovant Platform</Text><Text style={styles.level}>Super Admin</Text>
      </View></View>
      {sections.map(({ id, label, icon }) => nav(label, icon, () => open(id), section === id))}
      <Text style={styles.navGroup}>My workspace</Text>
      {workspaceNav}
      <View style={styles.flex} />
      {sessionNav}
    </ScrollView> : <View style={[styles.mobileHead, { paddingTop: insets.top + 10 }]}>
      <View style={styles.companyTop}><Logo size={34} /><Text style={[styles.platform, styles.flex]}>Nexovant Super Admin</Text><ThemeButton onDark /></View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabs}>
        {sections.map(({ id, label, icon }) => nav(label, icon, () => open(id), section === id))}{workspaceNav}{sessionNav}
      </ScrollView>
    </View>}
    <View style={styles.flex}>
      {wide ? <View style={[styles.topBar, { backgroundColor: theme.surface, borderColor: theme.border }]}>
        <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>{sections.find(({ id }) => id === section)!.title}</Text>
        <ThemeButton />
        <GradientButton label="Create organization" icon={Plus} onPress={() => open('provisioning')} />
      </View> : null}
      <ScrollView ref={scroll} keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 28 }]}>
        {!wide ? <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>{sections.find(({ id }) => id === section)!.title}</Text> : null}
        {notice ? <Text accessibilityLiveRegion="polite" style={[styles.copy, { color: theme.text }]}>{notice}</Text> : null}
        {error ? <Panel>
          <Text accessibilityRole="alert" style={[styles.copy, { color: theme.text }]}>{error}</Text>
          <SoftButton label="Reload organizations" onPress={() => setRefresh((value) => value + 1)} style={styles.reload} />
        </Panel> : null}
        {section === 'provisioning' ? <Panel>{renderCreate(() => {
          setRefresh((value) => value + 1);
          open('organizations');
          setNotice('Organization created. Share the sign-in details with its administrator privately.');
        })}</Panel> : !companies ? (error ? null : <ActivityIndicator accessibilityLabel="Loading organizations" color={theme.accent} />) : <>
          <View style={styles.wrap}>
            {(section === 'usage' ? [
              ['Active staff', customers.reduce((sum, { staff_count: count }) => sum + (count ?? 0), 0), 'neutral'],
              ['Departments', customers.reduce((sum, { department_count: count }) => sum + (count ?? 0), 0), 'blue'],
              ['Studio posts', customers.reduce((sum, { post_count: count }) => sum + (count ?? 0), 0), 'violet'],
            ] as const : [
              ['Total organizations', customers.length, 'neutral'], ['Active', customers.filter(isActive).length, 'teal'],
              ['Suspended', customers.filter((company) => !isActive(company)).length, 'red'], ['Studio enabled', customers.filter(({ enabled }) => enabled).length, 'violet'],
            ] as const).map(([label, value, tone]) => <StatCard key={label} label={label} value={value} tone={tone} style={!wide && styles.halfStat} />)}
          </View>
          <Panel>
            <PanelHeader title="Organizations" right={<Text style={[styles.copy, { color: theme.muted }]}>Showing {visible.length} of {customers.length}</Text>} />
            <View style={[styles.search, { backgroundColor: theme.page, borderColor: theme.border }]}>
              <Search size={17} color={theme.muted} />
              <TextInput accessibilityLabel="Search organizations" placeholder="Search by name, code, or administrator" placeholderTextColor={theme.muted}
                value={query} onChangeText={setQuery} style={[styles.searchText, { color: theme.text }]} />
            </View>
            <View style={[styles.wrap, styles.filters]}>{filters.map((item) => <SoftButton key={item} label={item} tone={filter === item ? 'blue' : undefined} onPress={() => setFilter(item)} />)}</View>
            {visible.map(companyRow)}
            {!visible.length ? <Text style={[styles.copy, { color: theme.muted }]}>{customers.length ? 'No matching organizations.' : 'No customer organizations yet.'}</Text> : null}
          </Panel>
          {!wide && section === 'organizations' ? <GradientButton label="Create organization" icon={Plus} onPress={() => open('provisioning')} /> : null}
        </>}
      </ScrollView>
    </View>
  </View>;
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  flexText: { flexGrow: 1, flexShrink: 1, flexBasis: 260 },
  horizontal: { flexDirection: 'row' },
  sidebar: { width: 256, flexGrow: 0, backgroundColor: brand.navy },
  sidebarContent: { flexGrow: 1, padding: 12, gap: 4 },
  identity: { flexDirection: 'row', alignItems: 'center', gap: 11, padding: 6, marginBottom: 14 },
  platform: { color: brand.navyText, fontFamily: fonts.heading, fontSize: 16 },
  level: { color: brand.mint, fontFamily: fonts.medium, fontSize: 12, marginTop: 1 },
  nav: { minHeight: 44, borderRadius: 9, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 10 },
  navTab: { backgroundColor: brand.navySurface },
  navText: { fontFamily: fonts.medium, fontSize: 14 },
  navGroup: { color: brand.navyMuted, fontFamily: fonts.semibold, fontSize: 12, marginTop: 18, marginBottom: 4, paddingHorizontal: 12 },
  mobileHead: { backgroundColor: brand.navy, paddingHorizontal: 14 },
  tabs: { gap: 6, paddingVertical: 10 },
  topBar: { minHeight: 64, paddingHorizontal: 24, paddingVertical: 9, borderBottomWidth: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  title: { flexGrow: 1, fontFamily: fonts.heading, fontSize: 19, lineHeight: 27 },
  content: { width: '100%', maxWidth: 1240, padding: 16, gap: 16 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  halfStat: { flexBasis: 140 },
  reload: { alignSelf: 'flex-start', marginTop: 10 },
  search: { minHeight: 46, borderWidth: 1, borderRadius: 11, paddingLeft: 13, flexDirection: 'row', alignItems: 'center' },
  searchText: { flex: 1, minWidth: 0, minHeight: 44, paddingHorizontal: 11, fontFamily: fonts.body, fontSize: 15 },
  filters: { marginVertical: 12 },
  company: { borderTopWidth: 1, paddingVertical: 12, gap: 10 },
  companyTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  badges: { gap: 5 },
  badgesWide: { flexDirection: 'row', gap: 14, marginRight: 10 },
  usage: { flexDirection: 'row', flexWrap: 'wrap', gap: 20, paddingLeft: 52 },
  confirm: { borderRadius: 11, padding: 14, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12 },
  name: { fontFamily: fonts.semibold, fontSize: 14, lineHeight: 20 },
  copy: { fontFamily: fonts.body, fontSize: 13, lineHeight: 19 },
});

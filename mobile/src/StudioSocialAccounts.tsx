import { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, Switch, Text, TextInput, useWindowDimensions, View } from 'react-native';
import {
  completeStudioInstagramConnection, createStudioSocialAccount, disconnectStudioInstagram, getStudioSocialAccounts, removeStudioSocialAccount,
  setStudioSocialAccountRole, startStudioInstagramConnection, studioPlatformLabels,
  type StudioAccountRole, type StudioMember, type StudioPlatform, type StudioSocialAccount,
} from './api';
import { useTheme } from './theme';

const roles = { editor: 'Editor', approver: 'Approver', publisher: 'Publisher' } as const;
const roleKeys = Object.keys(roles) as StudioAccountRole[];
const platformKeys = Object.keys(studioPlatformLabels) as StudioPlatform[];

export default function StudioSocialAccounts({ token, canManage, members }: {
  token: string; canManage: boolean; members: StudioMember[];
}) {
  const { theme } = useTheme();
  const wide = useWindowDimensions().width >= 1050;
  const [accounts, setAccounts] = useState<StudioSocialAccount[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [removeId, setRemoveId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [platform, setPlatform] = useState<StudioPlatform>('instagram');
  const [displayName, setDisplayName] = useState('');
  const [handle, setHandle] = useState('');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<StudioPlatform | ''>('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [instagramAvailable, setInstagramAvailable] = useState(false);
  const [connectionMessage, setConnectionMessage] = useState('');

  useEffect(() => {
    if (Platform.OS !== 'web' || window.location.pathname !== '/instagram-connect') return;
    const { searchParams } = new URL(window.location.href);
    window.history.replaceState(null, '', '/');
    const code = searchParams.get('code');
    const state = searchParams.get('state');
    if (!canManage || searchParams.has('error') || !code || !state) {
      setConnectionMessage('Instagram authorization did not complete. Start again from the account in Studio.');
      return;
    }
    setSaving(true);
    completeStudioInstagramConnection(token, code, state)
      .then(({ username }) => {
        setConnectionMessage(`Connected @${username} for automatic publishing.`);
        setRetry((value) => value + 1);
      })
      .catch((cause: unknown) => setConnectionMessage(cause instanceof Error ? cause.message : 'Unable to connect Instagram.'))
      .finally(() => setSaving(false));
  }, [canManage, token]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    getStudioSocialAccounts(token)
      .then(({ accounts: items, instagramAvailable: available }) => {
        if (active) {
          setAccounts(items);
          setInstagramAvailable(Boolean(available));
        }
      })
      .catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : 'Unable to load social accounts.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [token, retry]);

  async function connectInstagram(account: StudioSocialAccount) {
    setSaving(true);
    setConnectionMessage('');
    try {
      const { url } = await startStudioInstagramConnection(token, account.id);
      window.location.assign(url);
    } catch (cause) {
      setConnectionMessage(cause instanceof Error ? cause.message : 'Unable to start Instagram login.');
      setSaving(false);
    }
  }

  async function disconnectInstagram(account: StudioSocialAccount) {
    if (!window.confirm(`Disconnect @${account.handle}? Automatic posts require a connection.`)) return;
    setSaving(true);
    try {
      await disconnectStudioInstagram(token, account.id);
      setConnectionMessage(`Disconnected @${account.handle}.`);
      setRetry((value) => value + 1);
    } catch (cause) {
      setConnectionMessage(cause instanceof Error ? cause.message : 'Unable to disconnect Instagram.');
    } finally {
      setSaving(false);
    }
  }

  async function addAccount() {
    setSaving(true);
    setError('');
    try {
      const { account } = await createStudioSocialAccount(token, { platform, displayName, handle });
      setAccounts((items) => [...items, account]);
      setSelectedId(account.id);
      setSearch('');
      setDisplayName('');
      setHandle('');
      setAdding(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to add the social account.');
    } finally {
      setSaving(false);
    }
  }

  async function removeAccount(account: StudioSocialAccount) {
    setSaving(true);
    setConnectionMessage('');
    try {
      await removeStudioSocialAccount(token, account.id);
      setAccounts((items) => items.filter(({ id }) => id !== account.id));
      if (selectedId === account.id) setSelectedId(null);
      if (filter === account.platform && !accounts.some(({ id, platform }) => id !== account.id && platform === filter)) setFilter('');
      setRemoveId(null);
      setConnectionMessage(`Removed @${account.handle} from Studio.`);
    } catch (cause) {
      setConnectionMessage(cause instanceof Error ? cause.message : 'Unable to remove the social account.');
    } finally {
      setSaving(false);
    }
  }

  async function updateRole(account: StudioSocialAccount, memberId: string, role: StudioAccountRole, granted: boolean) {
    setSaving(true);
    setError('');
    try {
      await setStudioSocialAccountRole(token, account.id, memberId, role, granted);
      setAccounts((items) => items.map((item) => {
        if (item.id !== account.id) return item;
        const grants = item.grants.filter((grant) => grant.userId !== memberId || grant.role !== role);
        if (granted) grants.push({ userId: memberId, role });
        return { ...item, grants };
      }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to update account permissions.');
    } finally {
      setSaving(false);
    }
  }

  const card = [styles.card, { backgroundColor: theme.surface, borderColor: theme.border }];
  const input = [styles.input, { backgroundColor: theme.page, borderColor: theme.border, color: theme.text }];
  const selected = accounts.find((account) => account.id === selectedId);
  const visibleAccounts = accounts.filter(({ platform }) => !filter || filter === platform);
  const platforms = platformKeys.filter((key) => accounts.some(({ platform }) => platform === key));
  const visibleMembers = members.filter((member) => [member.first_name, member.last_name, member.username, member.mobile_number]
    .filter(Boolean).join(' ').toLowerCase().includes(search.trim().toLowerCase()));
  return (
    <View style={styles.section}>
      <View style={styles.row}>
        <View>
          <Text accessibilityRole="header" style={[styles.heading, { color: theme.headerText }]}>Publishing accounts</Text>
          <Text style={{ color: theme.muted }}>{accounts.length} {accounts.length === 1 ? 'account' : 'accounts'}</Text>
        </View>
        {canManage ? (
          <Pressable accessibilityRole="button" disabled={saving || loading} onPress={() => setAdding(!adding)} style={styles.action}>
            <Text style={{ color: theme.accent }}>{adding ? 'Cancel' : 'Add account'}</Text>
          </Pressable>
        ) : null}
      </View>
      {loading ? <ActivityIndicator color={theme.accent} /> : null}
      {connectionMessage ? <Text accessibilityLiveRegion="polite" style={{ color: theme.text }}>{connectionMessage}</Text> : null}
      {error ? (
        <View style={card}>
          <Text accessibilityRole="alert" style={{ color: theme.text }}>{error}</Text>
          <Pressable accessibilityRole="button" disabled={saving || loading} onPress={() => setRetry((value) => value + 1)} style={styles.action}>
            <Text style={{ color: theme.accent }}>Reload accounts</Text>
          </Pressable>
        </View>
      ) : null}
      {adding ? (
        <View style={card}>
          <Text style={[styles.label, { color: theme.text }]}>Platform</Text>
          <View style={styles.platforms}>{platformKeys.map((key) => (
            <Pressable key={key} accessibilityRole="radio" accessibilityState={{ checked: platform === key, disabled: saving }}
              disabled={saving} onPress={() => setPlatform(key)}
              style={[styles.option, { borderColor: theme.border, backgroundColor: platform === key ? theme.surfaceAlt : theme.surface }]}>
              <Text style={{ color: platform === key ? theme.accent : theme.text }}>{studioPlatformLabels[key]}</Text>
            </Pressable>
          ))}</View>
          <Text style={[styles.label, { color: theme.text }]}>Account name</Text>
          <TextInput accessibilityLabel="Account name" value={displayName} onChangeText={setDisplayName} editable={!saving} maxLength={100} style={input} />
          <Text style={[styles.label, { color: theme.text }]}>Handle or page ID</Text>
          <TextInput accessibilityLabel="Handle or page ID" value={handle} onChangeText={setHandle} editable={!saving} maxLength={101}
            autoCapitalize="none" autoCorrect={false} placeholder="@yourhandle" placeholderTextColor={theme.muted} style={input} />
          <Pressable accessibilityRole="button" accessibilityState={{ disabled: saving || !displayName.trim() || !handle.trim() }}
            disabled={saving || !displayName.trim() || !handle.trim()} onPress={() => void addAccount()}
            style={[styles.save, { backgroundColor: theme.accent, opacity: saving || !displayName.trim() || !handle.trim() ? 0.55 : 1 }]}>
            <Text style={{ color: theme.onAccent }}>{saving ? 'Saving…' : 'Save account'}</Text>
          </Pressable>
        </View>
      ) : null}
      {!loading && !error && !accounts.length ? <Text style={{ color: theme.muted }}>{canManage ? 'Add a social account to assign staff access.' : 'You have no assigned social accounts.'}</Text> : null}
      {platforms.length > 1 ? <View style={styles.platforms}>{(['', ...platforms] as const).map((value) => (
        <Pressable key={value} accessibilityRole="button" accessibilityState={{ selected: filter === value }} onPress={() => setFilter(value)}
          style={[styles.option, { borderColor: filter === value ? theme.accent : theme.border, backgroundColor: filter === value ? theme.surfaceAlt : theme.surface }]}>
          <Text style={{ color: theme.text }}>{value ? studioPlatformLabels[value] : 'All platforms'}</Text>
        </Pressable>
      ))}</View> : null}
      <View style={[styles.section, wide && styles.accountGrid]}>
      {visibleAccounts.map((account) => (
        <View key={account.id} style={[card, wide && styles.accountColumn]}>
          <Text style={[styles.label, { color: theme.text }]}>{account.display_name}</Text>
          <Text style={{ color: theme.muted }}>{studioPlatformLabels[account.platform]} · @{account.handle}</Text>
          <Text style={{ color: theme.muted }}>
            {account.connection_status === 'connected' ? 'Automatic publishing connected'
              : account.connection_status === 'expired' ? 'Instagram reconnection required' : 'Manual publishing'}
            {canManage ? ` · ${new Set(account.grants.map(({ userId }) => userId)).size} assigned staff` : ''}
          </Text>
          {canManage && Platform.OS === 'web' && account.platform === 'instagram' && (instagramAvailable || account.connection_status) ? (
            <>
              {instagramAvailable ? <Pressable accessibilityRole="button" disabled={saving || loading} onPress={() => void connectInstagram(account)} style={styles.action}>
                <Text style={{ color: theme.accent }}>{account.connection_status ? 'Reconnect Instagram' : 'Connect Instagram'}</Text>
              </Pressable> : null}
              {account.connection_status ? (
                <Pressable accessibilityRole="button" disabled={saving || loading} onPress={() => void disconnectInstagram(account)} style={styles.action}>
                  <Text style={{ color: theme.accent }}>Disconnect Instagram</Text>
                </Pressable>
              ) : null}
            </>
          ) : null}
          {canManage ? (
            <Pressable accessibilityRole="button" accessibilityLabel={`Manage staff access for ${account.display_name}`}
              accessibilityState={{ expanded: selectedId === account.id }} onPress={() => {
                setSelectedId(selectedId === account.id ? null : account.id);
                setSearch('');
              }} style={styles.action}>
              <Text style={{ color: theme.accent }}>{selectedId === account.id ? 'Hide staff access' : 'Manage staff access'}</Text>
            </Pressable>
          ) : <Text style={{ color: theme.text }}>{account.grants.map(({ role }) => roles[role]).join(' · ')}</Text>}
          {canManage && removeId !== account.id ? (
            <Pressable accessibilityRole="button" accessibilityLabel={`Remove @${account.handle} from Studio`}
              disabled={saving || loading} onPress={() => setRemoveId(account.id)} style={styles.action}>
              <Text style={{ color: theme.accent }}>Remove account</Text>
            </Pressable>
          ) : null}
          {canManage && removeId === account.id ? <>
            <Text style={{ color: theme.text }}>Remove @{account.handle} from Studio? This cancels its schedules and deletes its Studio versions, staff access, and publishing history. Original drafts and posts already live on {studioPlatformLabels[account.platform]} stay in place.</Text>
            <View style={styles.row}>
              <Pressable accessibilityRole="button" disabled={saving} onPress={() => void removeAccount(account)} style={styles.action}>
                <Text style={{ color: theme.accent }}>Confirm removal</Text>
              </Pressable>
              <Pressable accessibilityRole="button" disabled={saving} onPress={() => setRemoveId(null)} style={styles.action}>
                <Text style={{ color: theme.accent }}>Keep account</Text>
              </Pressable>
            </View>
          </> : null}
        </View>
      ))}
      </View>
      {canManage && selected ? (
        <View style={card}>
          <Text accessibilityRole="header" style={[styles.heading, { color: theme.headerText }]}>Staff access · {selected.display_name}</Text>
          <TextInput accessibilityLabel="Find staff member" placeholder="Search for a team member" placeholderTextColor={theme.muted}
            value={search} onChangeText={setSearch} style={input} />
          {!visibleMembers.length ? <Text style={{ color: theme.muted }}>No matching team members.</Text> : null}
          {visibleMembers.map((member) => {
            const name = [member.first_name, member.last_name].filter(Boolean).join(' ');
            return (
              <View key={member.id} style={[styles.member, { borderColor: theme.border }]}>
                <Text style={[styles.label, { color: theme.text }]}>{name}</Text>
                <Text style={{ color: theme.muted }}>{member.username || member.mobile_number}</Text>
                {roleKeys.map((role) => (
                  <View key={role} style={styles.row}>
                    <Text style={{ color: theme.text }}>{roles[role]}</Text>
                    <Switch accessibilityLabel={`${roles[role]} for ${name} on ${selected.display_name}`} disabled={saving}
                      value={selected.grants.some((grant) => grant.userId === member.id && grant.role === role)}
                      onValueChange={(granted) => void updateRole(selected, member.id, role, granted)} />
                  </View>
                ))}
              </View>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 12 },
  card: { borderWidth: 1, borderRadius: 12, padding: 14, gap: 8 },
  heading: { fontSize: 18, fontWeight: '700', flexShrink: 1 },
  label: { fontSize: 14, fontWeight: '700' },
  row: { flexDirection: 'row', gap: 12, alignItems: 'center', justifyContent: 'space-between' },
  platforms: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  option: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, minHeight: 44, justifyContent: 'center' },
  action: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  input: { borderWidth: 1, borderRadius: 8, minHeight: 44, paddingHorizontal: 12 },
  save: { minHeight: 44, borderRadius: 8, justifyContent: 'center', alignItems: 'center' },
  member: { borderTopWidth: 1, paddingTop: 10, gap: 4 },
  accountGrid: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start' },
  accountColumn: { flexBasis: '46%', flexGrow: 1 },
});

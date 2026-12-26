import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Switch, Text, View } from 'react-native';
import {
  getStudioAccess, getStudioMembers, getStudioSocialAccounts, setStudioRole, setStudioSocialAccountRole,
  studioPlatformLabels, type StudioAccountRole, type StudioMember, type StudioRole, type StudioSocialAccount,
} from './api';
import { useTheme } from './theme';

const accountRoles = ['editor', 'approver', 'publisher'] as const;
const labels = { editor: 'Editor', approver: 'Approver', publisher: 'Publisher' };

export default function StudioMemberAccess({ token, userId }: { token: string; userId: string }) {
  const { theme } = useTheme();
  const [state, setState] = useState<{ member: StudioMember; accounts: StudioSocialAccount[] }>();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const access = await getStudioAccess(token);
        if (!active || !access.canManageMembers) return;
        const [{ members }, { accounts }] = await Promise.all([getStudioMembers(token), getStudioSocialAccounts(token)]);
        const member = members.find(({ id }) => id === userId);
        if (active && member) setState({ member, accounts });
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : 'Unable to load Studio access.');
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => { active = false; };
  }, [token, userId]);

  async function save(update: () => Promise<void>) {
    setSaving(true);
    setError('');
    try {
      await update();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to update permissions.');
    } finally {
      setSaving(false);
    }
  }

  function workspaceRole(role: StudioRole, granted: boolean) {
    void save(async () => {
      const { member } = await setStudioRole(token, userId, role, granted);
      setState((previous) => previous && { ...previous, member });
    });
  }

  function accountRole(accountId: string, role: StudioAccountRole, granted: boolean) {
    void save(async () => {
      await setStudioSocialAccountRole(token, accountId, userId, role, granted);
      setState((previous) => previous && { ...previous, accounts: previous.accounts.map((account) => {
        if (account.id !== accountId) return account;
        const grants = account.grants.filter((grant) => grant.userId !== userId || grant.role !== role);
        return { ...account, grants: granted ? [...grants, { userId, role }] : grants };
      }) });
    });
  }

  if (loading) return <ActivityIndicator accessibilityLabel="Loading Studio permissions" color={theme.accent} />;
  if (!state) return error ? <Text accessibilityRole="alert" style={{ color: theme.muted }}>{error}</Text> : null;

  return <View style={[styles.panel, { backgroundColor: theme.surface, borderColor: theme.border }]}>
    <Text accessibilityRole="header" style={[styles.title, { color: theme.headerText }]}>Studio permissions</Text>
    {error ? <Text accessibilityRole="alert" style={{ color: theme.text }}>{error}</Text> : null}
    {(['editor', 'approver'] as const).map((role) => <View key={role} style={styles.row}>
      <Text style={{ color: theme.text }}>{labels[role]}</Text>
      <Switch accessibilityLabel={`Studio ${labels[role]}`} disabled={saving} value={state.member.roles.includes(role)}
        onValueChange={(granted) => workspaceRole(role, granted)} />
    </View>)}
    <Text accessibilityRole="header" style={[styles.title, { color: theme.headerText }]}>Social account access</Text>
    {!state.accounts.length ? <Text style={{ color: theme.muted }}>No social accounts have been added.</Text> : null}
    {state.accounts.map((account) => <View key={account.id} style={[styles.account, { borderColor: theme.border }]}>
      <Text style={{ color: theme.text }}>{account.display_name} · @{account.handle}</Text>
      <Text style={{ color: theme.muted }}>{studioPlatformLabels[account.platform]}</Text>
      {accountRoles.map((role) => <View key={role} style={styles.row}>
        <Text style={{ color: theme.text }}>{labels[role]}</Text>
        <Switch accessibilityLabel={`${labels[role]} on ${account.display_name}`} disabled={saving}
          value={account.grants.some((grant) => grant.userId === userId && grant.role === role)}
          onValueChange={(granted) => accountRole(account.id, role, granted)} />
      </View>)}
    </View>)}
  </View>;
}

const styles = StyleSheet.create({
  panel: { borderWidth: 1, borderRadius: 12, padding: 14, gap: 8 },
  title: { fontSize: 16, fontWeight: '700' },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8, minHeight: 44 },
  account: { borderTopWidth: StyleSheet.hairlineWidth, paddingVertical: 8, gap: 4 },
});

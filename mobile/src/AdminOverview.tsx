import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { ChevronRight } from 'lucide-react-native';
import { getDepartments, getStudioPostDestinations, getStudioPosts, getStudioSocialAccounts, getUsers, studioPlatformLabels, type StudioSocialAccount } from './api';
import { useTheme } from './theme';
import type { Department, User } from './types';
import { Badge, fonts, Panel, PanelHeader, SoftButton, StatCard } from './ui';

export type AdminSection = 'users' | 'departments' | 'members' | 'accounts' | 'review';

export default function AdminOverview({ token, studio, wide, onOpen }: {
  token: string; studio: boolean; wide: boolean; onOpen: (section: AdminSection) => void;
}) {
  const { theme } = useTheme();
  const [data, setData] = useState<{ users: User[]; departments: Department[]; accounts: StudioSocialAccount[]; pending: number | string }>();
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    setError('');
    Promise.all([
      getUsers(token), getDepartments(token),
      studio ? getStudioSocialAccounts(token) : { accounts: [] },
      studio && wide ? getStudioPosts(token) : { posts: [], hasMore: false },
      studio && wide ? getStudioPostDestinations(token) : { destinations: [] },
    ]).then(([users, departments, { accounts }, { posts, hasMore }, { destinations }]) => {
      const pending = posts.filter((post) => !post.destination_mode && post.status === 'in_review').length
        + destinations.filter(({ status }) => status === 'in_review').length;
      if (active) setData({ users, departments, accounts, pending: hasMore ? `${pending}+` : pending });
    }).catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : 'Unable to load the overview.'); });
    return () => { active = false; };
  }, [token, studio, retry, wide]);

  if (error) return <Panel>
    <Text accessibilityRole="alert" style={[styles.copy, { color: theme.text }]}>{error}</Text>
    <SoftButton label="Try again" onPress={() => setRetry((value) => value + 1)} style={styles.start} />
  </Panel>;
  if (!data) return <ActivityIndicator accessibilityLabel="Loading overview" color={theme.accent} />;
  const employees = data.users.filter(({ status }) => status === 'active');
  const departments = data.departments.filter(({ status }) => status === 'active');
  const links = [
    { label: 'Employees', section: 'users' as const },
    { label: 'Departments', section: 'departments' as const },
    ...(studio ? [{ label: 'Roles & permissions', section: 'members' as const }, { label: 'Social accounts', section: 'accounts' as const }] : []),
  ];

  if (!wide) {
    const counts: Partial<Record<AdminSection, number>> = {users: employees.length, departments: departments.length, accounts: data.accounts.length};
    return <Panel>
      {links.map(({label, section}, index) => <Pressable key={section} accessibilityRole="button" accessibilityLabel={label}
        onPress={() => onOpen(section)} style={[styles.row, index > 0 && styles.divided, {borderColor:theme.border}]}>
        <Text style={[styles.name, {color:theme.text}]}>{label}</Text>
        {counts[section] !== undefined && <Text style={{color:theme.muted}}>{counts[section]}</Text>}
        <ChevronRight size={18} color={theme.muted}/>
      </Pressable>)}
    </Panel>;
  }
  return <View style={styles.page}>
    <View style={styles.wrap}>
      <StatCard label="Active employees" value={employees.length} tone="neutral" onPress={() => onOpen('users')} />
      <StatCard label="Departments" value={departments.length} tone="blue" onPress={() => onOpen('departments')} />
      {studio ? <StatCard label="Social accounts" value={data.accounts.length} tone="violet" onPress={() => onOpen('accounts')} /> : null}
      {studio ? <StatCard label="Pending approvals" value={data.pending} tone="teal" onPress={() => onOpen('review')} /> : null}
    </View>
    <View style={[styles.columns, wide && styles.columnsWide]}>
      <Panel style={wide && styles.column}>
        <PanelHeader title="Departments & teams" action="Manage departments" onAction={() => onOpen('departments')} />
        {departments.map((department) => {
          const members = employees.filter((user) => user.department_ids?.includes(department.id)).length;
          return <View key={department.id} style={[styles.row, styles.divided, { borderColor: theme.border }]}>
            <Text style={[styles.name, { color: theme.text }]}>{department.name}</Text>
            <Text style={[styles.copy, { color: theme.muted }]}>{members} {members === 1 ? 'member' : 'members'}</Text>
          </View>;
        })}
        {!departments.length ? <Text style={[styles.copy, { color: theme.muted }]}>No departments yet.</Text> : null}
      </Panel>
      {studio ? <Panel style={wide && styles.column}>
        <PanelHeader title="Social accounts" action="Manage accounts" onAction={() => onOpen('accounts')} />
        {data.accounts.map((account) => <View key={account.id} style={[styles.row, styles.divided, { borderColor: theme.border }]}>
          <View style={styles.flex}>
            <Text style={[styles.name, { color: theme.text }]}>@{account.handle}</Text>
            <Text style={[styles.copy, { color: theme.muted }]}>{studioPlatformLabels[account.platform]} · {account.display_name}</Text>
          </View>
          <Badge label={account.connection_status === 'connected' ? 'Connected' : account.connection_status === 'expired' ? 'Reconnect' : 'Manual posting'} tone="neutral" />
        </View>)}
        {!data.accounts.length ? <Text style={[styles.copy, { color: theme.muted }]}>No social accounts added yet.</Text> : null}
      </Panel> : <Panel style={wide && styles.column}>
        <PanelHeader title="Social Media Studio" />
        <Text style={[styles.copy, { color: theme.muted }]}>Studio is not enabled for this organization. Contact Nexovant Solutions to turn it on.</Text>
      </Panel>}
    </View>
  </View>;
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  page: { gap: 18 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  columns: { gap: 16 },
  columnsWide: { flexDirection: 'row', alignItems: 'flex-start' },
  column: { flex: 1 },
  row: { minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingVertical: 7 },
  divided: { borderTopWidth: 1 },
  name: { fontFamily: fonts.medium, fontSize: 14, lineHeight: 20, flexShrink: 1 },
  copy: { fontFamily: fonts.body, fontSize: 13, lineHeight: 19 },
  start: { alignSelf: 'flex-start', marginTop: 10 },
});

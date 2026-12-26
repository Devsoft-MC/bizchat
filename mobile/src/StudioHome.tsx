import { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { CalendarDays, ClipboardCheck, FileText, ImagePlus, MessageSquare, Phone, Send, Upload, Video, type LucideIcon } from 'lucide-react-native';
import { getConversations, getStudioPostDestinations, getStudioPosts, type StudioPost, type StudioPostDestination } from './api';
import { useTheme } from './theme';
import type { StudioMediaKind } from './StudioPosts';

export type TeamShortcut = 'chats' | 'people' | 'calls' | 'meetings' | 'schedule';

export default function StudioHome({ token, userId, canReadPosts, canCreate, canReview, canReviewPosts, timezone, wide, onOpen, onCreate, onTeam }: {
  token: string;
  userId: string;
  canReadPosts: boolean;
  canCreate: boolean;
  canReview: boolean;
  canReviewPosts: boolean;
  timezone: string;
  wide: boolean;
  onOpen: (section: 'create' | 'review' | 'plan' | 'publish') => void;
  onCreate: (media: StudioMediaKind) => void;
  onTeam: (shortcut: TeamShortcut) => void;
}) {
  const { theme } = useTheme();
  const [data, setData] = useState<{ posts: StudioPost[]; destinations: StudioPostDestination[] }>();
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [teamSummary, setTeamSummary] = useState<{ chats: number; unread: number }>();

  useEffect(() => {
    let active = true;
    setError('');
    Promise.all([
      canReadPosts ? getStudioPosts(token) : Promise.resolve({ posts: [] }),
      getStudioPostDestinations(token),
    ]).then(([{ posts }, { destinations }]) => {
      if (active) setData({ posts, destinations });
    }).catch((cause: unknown) => {
      if (active) setError(cause instanceof Error ? cause.message : 'Unable to load Studio activity.');
    });
    return () => { active = false; };
  }, [token, canReadPosts, retry]);

  useEffect(() => {
    let active = true;
    getConversations(token).then((items) => {
      if (active && Array.isArray(items)) setTeamSummary({
        chats: items.length, unread: items.reduce((count, item) => count + Number(item.unread_count || 0), 0),
      });
    }).catch(() => {});
    return () => { active = false; };
  }, [token]);

  if (error) {
    return <View style={styles.empty}>
      <Text accessibilityRole="alert" style={{ color: theme.text }}>{error}</Text>
      <Pressable accessibilityRole="button" onPress={() => setRetry((value) => value + 1)}>
        <Text style={{ color: theme.accent }}>Retry activity</Text>
      </Pressable>
    </View>;
  }
  if (!data) return <ActivityIndicator accessibilityLabel="Loading Studio activity" color={theme.accent} />;

  const drafts = data.posts.filter((post) => post.created_by === userId && post.status === 'draft' && !post.destination_mode);
  const ownVersions = [...data.posts.filter((post) => !post.destination_mode), ...data.destinations].filter((item) => item.created_by === userId);
  const changes = ownVersions.filter(({ status }) => status === 'changes_requested');
  const reviews = [
    ...data.posts.filter((post) => canReviewPosts && !post.destination_mode && post.status === 'in_review'),
    ...data.destinations.filter((item) => item.can_approve && item.status === 'in_review'),
  ];
  const approved = data.destinations.filter((item) => item.status === 'approved')
    .sort((left, right) => (right.updated_at || '').localeCompare(left.updated_at || ''));
  const scheduled = data.destinations.filter((item) => item.status === 'approved' && item.scheduled_at && Date.parse(item.scheduled_at) > Date.now())
    .sort((a, b) => Date.parse(a.scheduled_at!) - Date.parse(b.scheduled_at!));
  const ready = data.destinations.filter((item) => item.status === 'approved' && !item.scheduled_at);
  let dateFormat: Intl.DateTimeFormat;
  try {
    dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short', timeZone: timezone });
  } catch {
    dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  }
  const cards = [
    ...(canReadPosts ? [{
      id: 'create' as const, title: 'My drafts', link: 'Open drafts', icon: FileText,
      empty: 'Your recent drafts will appear here.',
      rows: [...drafts, ...data.destinations.filter((item) => item.created_by === userId && item.status === 'draft')]
        .map((post) => ({ id: post.id, title: post.caption || post.media_name, detail: 'account_id' in post ? `Draft · @${post.handle}` : 'Draft' })),
    }] : []),
    ...(canReview ? [{ id: 'review' as const, title: 'Pending approvals', link: 'Open review queue', icon: ClipboardCheck,
      empty: 'Nothing is awaiting your review.', rows: reviews.map((post) => ({ id: post.id, title: post.caption || post.media_name, detail: 'account_id' in post ? post.display_name : 'Studio post' })) }] : []),
    ...(canCreate ? [{ id: 'create' as const, title: 'Changes requested', link: 'Open drafts and revisions', icon: FileText,
      empty: 'No changes have been requested on your content.', rows: changes.map((post) => ({ id: post.id, title: post.caption || post.media_name, detail: post.review_note || 'Changes requested' })) }] : []),
    { id: 'plan' as const, title: 'Upcoming schedule', link: 'Open calendar', icon: CalendarDays,
      empty: 'No upcoming posts.', rows: scheduled.map((post) => ({ id: post.id, title: post.caption || post.media_name, detail: `${dateFormat.format(new Date(post.scheduled_at!))} · @${post.handle}` })) },
    { id: 'publish' as const, title: 'Ready to publish', link: 'Open publishing queue', icon: Send,
      empty: 'No approved posts are waiting to be published.', rows: ready.map((post) => ({ id: post.id, title: post.caption || post.media_name, detail: `@${post.handle}` })) },
    { id: 'publish' as const, title: 'Recently approved', link: 'Open approved content', icon: ClipboardCheck,
      empty: 'No approved content is available.', rows: approved.map((post) => ({ id: post.id, title: post.caption || post.media_name, detail: `@${post.handle}` })) },
  ];

  function shortcut(label: string, Icon: LucideIcon, action: () => void) {
    return <Pressable key={label} accessibilityRole="button" onPress={action}
      style={[styles.shortcut, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      <Icon color={theme.accent} size={17} />
      <Text style={{ color: theme.text }}>{label}</Text>
    </Pressable>;
  }

  return <>
    {canCreate && Platform.OS === 'web' ? <View style={styles.summary}>
      {shortcut('New image post', ImagePlus, () => onCreate('image'))}
      {shortcut('New reel', Video, () => onCreate('video'))}
      {shortcut('Upload content', Upload, () => onCreate('any'))}
      {shortcut('My drafts', FileText, () => onOpen('create'))}
    </View> : null}
    <View style={styles.summary}>
      {cards.filter(({ title }) => ['My drafts', 'Pending approvals', 'Upcoming schedule', 'Ready to publish'].includes(title)).map(({ id, title, rows }) => (
        <Pressable key={title} accessibilityRole="button"
          accessibilityLabel={`${rows.length} ${title === 'My drafts' ? 'recent drafts' : title.toLowerCase()}`}
          onPress={() => onOpen(id)} style={[styles.stat, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <Text style={{ color: theme.muted }}>{title === 'My drafts' ? 'Recent drafts' : title}</Text>
          <Text style={[styles.count, { color: theme.headerText }]}>{rows.length}</Text>
        </Pressable>
      ))}
    </View>
    <View style={[styles.grid, wide && styles.wideGrid]}>
    {cards.map(({ id, title, link, icon: Icon, rows, empty }) => (
      <View key={title} style={[styles.card, wide && styles.wideCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
        <View style={styles.cardHeader}>
          <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>{title}</Text>
          <Pressable accessibilityRole="button" style={styles.link} onPress={() => onOpen(id)}>
            <Text style={{ color: theme.accent }}>{link}</Text>
          </Pressable>
        </View>
        {rows.length ? rows.slice(0, 2).map((row) => <ActivityRow key={row.id} icon={Icon} title={row.title} detail={row.detail} />)
          : <Text style={[styles.empty, { color: theme.muted }]}>{empty}</Text>}
      </View>
    ))}
    </View>
    <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      <View style={styles.cardHeader}>
        <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>Team communication</Text>
        {teamSummary ? <Text style={{ color: theme.muted }}>{teamSummary.chats} chats · {teamSummary.unread} unread</Text> : null}
      </View>
      <View style={styles.summary}>
        {shortcut('Open chats', MessageSquare, () => onTeam('chats'))}
        {shortcut('Start chat', MessageSquare, () => onTeam('people'))}
        {shortcut('Call history', Phone, () => onTeam('calls'))}
        {shortcut('Meetings', CalendarDays, () => onTeam('meetings'))}
        {shortcut('Schedule meeting', CalendarDays, () => onTeam('schedule'))}
      </View>
    </View>
  </>;
}

function ActivityRow({ icon: Icon, title, detail }: { icon: LucideIcon; title: string; detail: string }) {
  const { theme } = useTheme();
  return <View style={[styles.row, { borderColor: theme.border }]}>
    <View style={[styles.icon, { backgroundColor: theme.surfaceAlt }]}><Icon size={18} color={theme.accent} /></View>
    <View style={styles.rowText}>
      <Text numberOfLines={2} style={[styles.itemTitle, { color: theme.text }]}>{title}</Text>
      <Text style={[styles.detail, { color: theme.muted }]}>{detail}</Text>
    </View>
  </View>;
}

const styles = StyleSheet.create({
  grid: { gap: 16 },
  wideGrid: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start' },
  card: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 16, paddingBottom: 8 },
  wideCard: { flexBasis: '47%', flexGrow: 1 },
  summary: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  stat: { flexBasis: '46%', flexGrow: 1, borderWidth: 1, borderRadius: 10, padding: 12, gap: 6 },
  count: { fontSize: 21, fontWeight: '700' },
  shortcut: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8 },
  cardHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, minHeight: 52 },
  title: { fontSize: 16, fontWeight: '700', flexShrink: 1 },
  link: { minHeight: 44, justifyContent: 'center' },
  empty: { paddingVertical: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 62, paddingVertical: 10, borderTopWidth: StyleSheet.hairlineWidth },
  icon: { width: 38, height: 38, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  rowText: { flex: 1, gap: 3 },
  itemTitle: { fontWeight: '600' },
  detail: { fontSize: 12 },
});

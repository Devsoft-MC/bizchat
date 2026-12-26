import { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { CalendarCheck, CalendarDays, ClipboardCheck, FileText, History, ImagePlus, MessageSquare, Phone, Plus, Send, Upload, Video, type LucideIcon } from 'lucide-react-native';
import { getConversations, getMeetings, getStudioPostDestinations, getStudioPosts, studioPlatformLabels, type StudioPost, type StudioPostDestination } from './api';
import type { StudioMediaKind } from './StudioPosts';
import type { PublishView } from './StudioPostDestinations';
import { useTheme } from './theme';
import type { ConversationSummary, Meeting, User } from './types';
import { Badge, fonts, GradientButton, Initials, Panel, PanelHeader, SoftButton, StatCard, useTone, type Tone } from './ui';

export type TeamShortcut = 'chats' | 'groups' | 'people' | 'calls' | 'meetings' | 'schedule' | 'settings' | 'inbox';
export type ContentSection = 'create' | 'review' | 'plan' | 'publish';

const statusLabels = {
  draft: ['Draft saved', 'neutral'], in_review: ['Waiting for approval', 'violet'], changes_requested: ['Changes requested', 'amber'],
  approved: ['Approved', 'teal'], published_manually: ['Published', 'blue'], published: ['Published', 'blue'],
} as const satisfies Record<StudioPostDestination['status'], readonly [string, Tone]>;

export function conversationName(item: ConversationSummary) {
  return item.conversation_type === 'group' ? item.group_name || item.title || 'Group'
    : [item.participant_first_name, item.participant_last_name].filter(Boolean).join(' ') || item.title || 'Chat';
}

function dateParts(timezone: string, options: Intl.DateTimeFormatOptions) {
  try {
    return new Intl.DateTimeFormat(undefined, { ...options, timeZone: timezone });
  } catch {
    return new Intl.DateTimeFormat(undefined, options);
  }
}

function timeAgo(value: string) {
  const minutes = Math.max(0, Math.round((Date.now() - Date.parse(value)) / 60_000));
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)} h ago`;
  return new Date(value).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

export default function StudioHome({ token, user, companyName, roleLabel, canReadPosts, canCreate, canReview, canReviewPosts, timezone, wide, onOpen, onCreate, onTeam, onOpenConversation }: {
  token: string;
  user: User;
  companyName: string;
  roleLabel: string;
  canReadPosts: boolean;
  canCreate: boolean;
  canReview: boolean;
  canReviewPosts: boolean;
  timezone: string;
  wide: boolean;
  onOpen: (section: ContentSection, view?: PublishView) => void;
  onCreate: (media: StudioMediaKind) => void;
  onTeam: (shortcut: TeamShortcut) => void;
  onOpenConversation: (conversationId: string) => void;
}) {
  const { theme } = useTheme();
  const violet = useTone('violet');
  const [data, setData] = useState<{ posts: StudioPost[]; hasMore: boolean; destinations: StudioPostDestination[] }>();
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [meetings, setMeetings] = useState<Meeting[]>([]);

  useEffect(() => {
    let active = true;
    setError('');
    Promise.all([
      canReadPosts ? getStudioPosts(token) : Promise.resolve({ posts: [], hasMore: false }),
      getStudioPostDestinations(token),
    ]).then(([{ posts, hasMore }, { destinations }]) => {
      if (active) setData({ posts, hasMore, destinations });
    }).catch((cause: unknown) => {
      if (active) setError(cause instanceof Error ? cause.message : 'Unable to load Studio activity.');
    });
    return () => { active = false; };
  }, [token, canReadPosts, retry]);

  useEffect(() => {
    let active = true;
    const load = () => {
      getConversations(token).then((items) => { if (active && Array.isArray(items)) setConversations(items); }).catch(() => {});
      getMeetings(token).then((items) => { if (active && Array.isArray(items)) setMeetings(items); }).catch(() => {});
    };
    load();
    const timer = setInterval(load, 30_000);
    return () => { active = false; clearInterval(timer); };
  }, [token]);

  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const posts = data?.posts ?? [];
  const destinations = data?.destinations ?? [];
  // A post sent to social accounts is tracked by its account versions, not the original.
  const items = [...posts.filter((post) => !post.destination_mode).map((post) => ({ ...post, updated: post.cursor_time, where: 'Not assigned to an account' })),
    ...destinations.map((item) => ({ ...item, updated: item.updated_at || '', where: `${studioPlatformLabels[item.platform]} · @${item.handle}` }))];
  const title = (item: { caption: string; media_name: string }) => item.caption.trim() || item.media_name;
  const mine = items.filter((item) => item.created_by === user.id);
  const drafts = mine.filter(({ status }) => status === 'draft');
  const changes = mine.filter(({ status }) => status === 'changes_requested');
  const reviews = [
    ...posts.filter((post) => canReviewPosts && !post.destination_mode && post.status === 'in_review'),
    ...destinations.filter((item) => item.can_approve && item.status === 'in_review'),
  ];
  const scheduled = destinations.filter((item) => item.status === 'approved' && item.scheduled_at)
    .sort((a, b) => Date.parse(a.scheduled_at!) - Date.parse(b.scheduled_at!));
  const upcoming = scheduled.filter((item) => Date.parse(item.scheduled_at!) > Date.now());
  const ready = destinations.filter((item) => item.status === 'approved' && !item.scheduled_at);
  const activity = items.filter(({ updated }) => updated).sort((a, b) => Date.parse(b.updated) - Date.parse(a.updated)).slice(0, 5);

  // Posts load one page at a time, so older ones may not be counted.
  const count = (value: number) => data?.hasMore ? `${value}+` : value;

  const dayKey = dateParts(timezone, { year: 'numeric', month: '2-digit', day: '2-digit' });
  const dayName = dateParts(timezone, { weekday: 'short', day: 'numeric' });
  const time = dateParts(timezone, { hour: 'numeric', minute: '2-digit' });
  const week = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(Date.now() + index * 86_400_000);
    return { key: dayKey.format(date), name: dayName.format(date), posts: scheduled.filter((item) => dayKey.format(new Date(item.scheduled_at!)) === dayKey.format(date)) };
  });
  const recentChats = conversations.filter((item) => item.conversation_type === 'direct' && item.last_message_id).slice(0, 4);
  const groups = conversations.filter((item) => item.conversation_type === 'group').slice(0, 5);
  const unread = conversations.reduce((count, item) => count + Number(item.unread_count || 0), 0);
  const nextMeetings = meetings.filter((meeting) => meeting.status === 'scheduled' && Date.parse(meeting.starts_at) > Date.now())
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at)).slice(0, 2);
  const notices: { text: string; tone: Tone; open: () => void }[] = [
    ...(unread ? [{ text: `${unread} unread ${unread === 1 ? 'message' : 'messages'}`, tone: 'blue' as const, open: () => onTeam('inbox') }] : []),
    ...(reviews.length ? [{ text: `${reviews.length} ${reviews.length === 1 ? 'post needs' : 'posts need'} your approval`, tone: 'violet' as const, open: () => onOpen('review') }] : []),
    ...(changes.length ? [{ text: `Changes requested on ${changes.length} of your ${changes.length === 1 ? 'post' : 'posts'}`, tone: 'amber' as const, open: () => onOpen('create') }] : []),
    ...nextMeetings.map((meeting) => ({
      text: `${meeting.title} · ${new Date(meeting.starts_at).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' })}`,
      tone: 'teal' as const, open: () => onTeam('meetings'),
    })),
  ];
  const webCreate = canCreate && Platform.OS === 'web';

  return <View style={[styles.page, wide && styles.pageWide]}>
    <View style={[styles.main, wide && styles.mainWide]}>
      <View style={[styles.hero, wide && styles.heroWide]}>
        <View style={wide && styles.flex}>
          <View style={styles.role}><Badge label={`${roleLabel} · ${companyName}`} tone="violet" /></View>
          <Text accessibilityRole="header" style={[styles.greeting, wide && styles.greetingWide, { color: theme.text }]}>{greeting}, {user.first_name}</Text>
          {wide ? <Text style={[styles.copy, { color: theme.muted }]}>Your social publishing, approvals, and team in one place.</Text> : null}
        </View>
        {webCreate ? <GradientButton label="Create post" icon={Plus} onPress={() => onCreate('any')} /> : null}
      </View>
      {webCreate ? <View style={styles.wrap}>
        <SoftButton label="New image post" icon={ImagePlus} onPress={() => onCreate('image')} />
        <SoftButton label="New reel" icon={Video} onPress={() => onCreate('video')} />
        <SoftButton label="Upload content" icon={Upload} onPress={() => onCreate('any')} />
      </View> : null}

      {error ? <Panel>
        <Text accessibilityRole="alert" style={[styles.copy, { color: theme.text }]}>{error}</Text>
        <SoftButton label="Retry activity" onPress={() => setRetry((value) => value + 1)} style={styles.retry} />
      </Panel> : !data ? <ActivityIndicator accessibilityLabel="Loading Studio activity" color={theme.accent} /> : <>
        <View style={styles.wrap}>
          {canCreate ? <StatCard label="My drafts" value={count(drafts.length)} tone="blue" icon={FileText} onPress={() => onOpen('create')} style={styles.stat} /> : null}
          {canReview ? <StatCard label="Pending approvals" value={count(reviews.length)} tone="violet" icon={ClipboardCheck} note={reviews.length ? 'Needs review' : undefined} onPress={() => onOpen('review')} style={styles.stat} /> : null}
          <StatCard label="Scheduled posts" value={upcoming.length} tone="teal" icon={CalendarCheck} onPress={() => onOpen('publish', 'Scheduled')} style={styles.stat} />
          <StatCard label="Ready to publish" value={ready.length} tone="amber" icon={Send} onPress={() => onOpen('publish', 'Ready to publish')} style={styles.stat} />
        </View>

        <Panel>
          <PanelHeader title="Next 7 days" action="View calendar" onAction={() => onOpen('plan')} />
          {wide ? <View style={styles.week}>
            {week.map((day, index) => <View key={day.key} style={[styles.day, { backgroundColor: theme.page, borderColor: index === 0 ? violet.color : theme.border }]}>
              <Text style={[styles.dayName, { color: index === 0 ? violet.color : theme.muted }]}>{index === 0 ? 'Today' : day.name}</Text>
              {day.posts.slice(0, 2).map((post) => <Pressable key={post.id} accessibilityRole="button" onPress={() => onOpen('plan')} style={[styles.dayPost, { backgroundColor: theme.avatar }]}>
                <Text numberOfLines={2} style={[styles.dayText, { color: theme.text }]}>{title(post)}</Text>
                <Text style={[styles.dayText, { color: theme.accent }]}>{time.format(new Date(post.scheduled_at!))}</Text>
              </Pressable>)}
              {day.posts.length > 2 ? <Text style={[styles.dayText, { color: theme.muted }]}>+{day.posts.length - 2} more</Text> : null}
              {!day.posts.length ? <Text style={[styles.dayText, { color: theme.muted }]}>No posts</Text> : null}
            </View>)}
          </View> : week.some((day) => day.posts.length) ? week.flatMap((day, index) => day.posts.map((post) => <Row key={post.id} icon={CalendarDays} tone="blue"
            title={title(post)} detail={`${index === 0 ? 'Today' : day.name} · ${time.format(new Date(post.scheduled_at!))} · @${post.handle}`} onPress={() => onOpen('plan')} />))
            : <Text style={[styles.copy, { color: theme.muted }]}>No posts are scheduled for the next 7 days.</Text>}
        </Panel>

        <Panel>
          <PanelHeader title="Recent content activity" />
          {activity.map((item) => {
            const [label, tone] = statusLabels[item.status];
            const published = item.status === 'published' || item.status === 'published_manually';
            const section: ContentSection = item.status === 'in_review' && canReview ? 'review' : item.status === 'approved' || published ? 'publish' : 'create';
            const view = published ? 'Publication history' : item.status === 'approved' && 'scheduled_at' in item && item.scheduled_at ? 'Scheduled' : undefined;
            return <Row key={item.id} icon={published ? History : FileText} tone={tone} title={title(item)}
              detail={`${label} · ${timeAgo(item.updated)} · ${item.where}`} onPress={() => onOpen(section, view)} />;
          })}
          {!activity.length ? <Text style={[styles.copy, { color: theme.muted }]}>{canCreate ? 'Nothing yet. Create your first post to get started.' : 'Nothing yet.'}</Text> : null}
        </Panel>
      </>}
    </View>

    <View style={[styles.side, wide && styles.sideWide]}>
      <Panel>
        <PanelHeader title="Team communication" action="All chats" onAction={() => onTeam('chats')} />
        <View style={styles.wrap}>
          <SoftButton label="Start chat" icon={MessageSquare} tone="blue" onPress={() => onTeam('people')} style={styles.grow} />
          <SoftButton label="Calls" icon={Phone} tone="teal" onPress={() => onTeam('calls')} style={styles.grow} />
          <SoftButton label="Schedule meeting" icon={CalendarDays} tone="violet" onPress={() => onTeam('schedule')} style={styles.grow} />
        </View>
        <Text style={[styles.section, { color: theme.muted }]}>Recent chats</Text>
        {recentChats.map((chat) => <Pressable key={chat.id} accessibilityRole="button" accessibilityLabel={`Open chat with ${conversationName(chat)}`} onPress={() => onOpenConversation(chat.id)}
          style={({ pressed }) => [styles.chat, { backgroundColor: theme.page, borderColor: theme.border, opacity: pressed ? 0.7 : 1 }]}>
          <Initials name={conversationName(chat)} size={36} />
          <View style={styles.flex}>
            <Text numberOfLines={1} style={[styles.rowTitle, { color: theme.text }]}>{conversationName(chat)}</Text>
            <Text numberOfLines={1} style={[styles.detail, { color: theme.muted }]}>{chat.last_message_content || (chat.last_message_type === 'audio' ? 'Voice message' : 'Attachment')}</Text>
          </View>
          {Number(chat.unread_count) ? <Badge label={String(chat.unread_count)} tone="blue" /> : null}
        </Pressable>)}
        {!recentChats.length ? <Text style={[styles.copy, { color: theme.muted }]}>No chats yet.</Text> : null}
        {groups.length ? <>
          <Text style={[styles.section, { color: theme.muted }]}>Group chats</Text>
          <View style={styles.wrap}>{groups.map((group) => <SoftButton key={group.id} label={conversationName(group)} onPress={() => onOpenConversation(group.id)} />)}</View>
        </> : null}
      </Panel>
      <Panel>
        <PanelHeader title="Notifications" right={unread ? <Badge label={`${unread} unread`} tone="red" /> : undefined} />
        {notices.map(({ text, tone, open }) => <SoftButton key={text} label={text} tone={tone} onPress={open} style={styles.notice} />)}
        {!notices.length ? <Text style={[styles.copy, { color: theme.muted }]}>You’re all caught up.</Text> : null}
      </Panel>
    </View>
  </View>;
}

function Row({ icon: Icon, tone, title, detail, onPress }: { icon: LucideIcon; tone: Tone; title: string; detail: string; onPress: () => void }) {
  const { theme } = useTheme();
  const { color, soft } = useTone(tone);
  return <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.row, { borderColor: theme.border, opacity: pressed ? 0.7 : 1 }]}>
    <View style={[styles.icon, { backgroundColor: soft }]}><Icon size={17} color={color} /></View>
    <View style={styles.flex}>
      <Text numberOfLines={1} style={[styles.rowTitle, { color: theme.text }]}>{title}</Text>
      <Text style={[styles.detail, { color: theme.muted }]}>{detail}</Text>
    </View>
  </Pressable>;
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  page: { gap: 16 },
  pageWide: { flexDirection: 'row', alignItems: 'flex-start', gap: 22 },
  main: { gap: 16 },
  mainWide: { flex: 1, minWidth: 0, gap: 20 },
  side: { gap: 16 },
  sideWide: { width: 330 },
  hero: { gap: 14 },
  heroWide: { flexDirection: 'row', alignItems: 'center' },
  role: { flexDirection: 'row' },
  greeting: { fontFamily: fonts.heading, fontSize: 22, lineHeight: 30, marginTop: 6 },
  greetingWide: { fontSize: 28, lineHeight: 38 },
  copy: { fontFamily: fonts.body, fontSize: 14, lineHeight: 21 },
  retry: { alignSelf: 'flex-start', marginTop: 10 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  grow: { flexGrow: 1 },
  stat: { flexBasis: 140 },
  week: { flexDirection: 'row', gap: 8 },
  day: { flex: 1, minWidth: 0, minHeight: 124, borderWidth: 1, borderRadius: 11, padding: 8, gap: 6 },
  dayName: { fontFamily: fonts.semibold, fontSize: 12 },
  dayPost: { borderRadius: 7, padding: 6, gap: 2 },
  dayText: { fontFamily: fonts.medium, fontSize: 11, lineHeight: 15 },
  section: { fontFamily: fonts.semibold, fontSize: 12, marginTop: 16, marginBottom: 8 },
  chat: { minHeight: 56, borderWidth: 1, borderRadius: 11, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8 },
  notice: { justifyContent: 'flex-start', marginBottom: 8, paddingVertical: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, paddingVertical: 9, borderTopWidth: 1 },
  icon: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  rowTitle: { fontFamily: fonts.medium, fontSize: 14, lineHeight: 20 },
  detail: { fontFamily: fonts.body, fontSize: 12, lineHeight: 18 },
});

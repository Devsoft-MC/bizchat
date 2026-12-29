import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { CheckCircle2, ChevronRight, CircleAlert, ClipboardCheck, MessageSquare, PencilLine, PhoneMissed, type LucideIcon } from 'lucide-react-native';
import { getCallHistory, getMeetings, getStudioPostDestinations, getStudioPosts, studioPlatformLabels, type StudioPostDestination } from './api';
import type { Meeting, User } from './types';
import type { ContentSection, TeamShortcut } from './StudioHome';
import type { PublishView } from './StudioPostDestinations';
import { useTheme } from './theme';
import { fonts, Panel, PanelHeader, SoftButton, useTone, type Tone } from './ui';

export function needsAttention(post: StudioPostDestination) {
  return post.publish_state === 'failed' || post.ad_delivery?.state === 'needs_review'
    || (post.reel_preparation === 'failed' && !post.published_at && post.promotion_mode !== 'paid');
}

export function upcomingItems(posts: StudioPostDestination[], meetings: Meeting[], userId: string, now: number) {
  const storySlots = new Map<string, StudioPostDestination[]>();
  const schedule = posts.flatMap(post => {
    const pending = post.status === 'in_review';
    const time = pending ? post.review_plan?.scheduledAt : post.status === 'approved' ? post.scheduled_at : null;
    if (!time || Date.parse(time) <= now || needsAttention(post)) return [];
    if (post.review_plan?.storyId) {
      const key = [post.review_plan.storyId, Date.parse(time), post.status].join('/');
      const slot = storySlots.get(key) ?? [];
      slot.push(post);
      storySlots.set(key, slot);
      return [];
    }
    const kind = post.media_type === 'video/mp4' ? post.platform === 'instagram' ? 'Reel' : 'video' : 'post';
    const mode = post.review_plan?.mode ?? post.promotion_mode;
    const promotion = mode === 'paid' ? 'Paid' : mode === 'both' ? 'Organic + paid' : 'Organic';
    return [{ id: post.id, time, title: studioPlatformLabels[post.platform] + ' ' + kind,
      detail: promotion + ' · ' + (pending ? 'Pending approval' : 'Scheduled'), post }];
  });
  for (const slot of storySlots.values()) {
    const post = slot[0];
    const pending = post.status === 'in_review';
    const time = pending ? post.review_plan!.scheduledAt! : post.scheduled_at!;
    const label = slot.length > 1 ? slot.length + ' Stories' : 'Story';
    schedule.push({ id: post.id, time, title: (slot.length > 1 ? label + ' · ' + studioPlatformLabels[post.platform] : studioPlatformLabels[post.platform] + ' Story'),
      detail: post.display_name + ' · ' + (pending ? 'Pending approval' : 'Scheduled'), post });
  }
  const events = meetings.filter(m => m.status === 'scheduled' && Date.parse(m.starts_at) > now
    && !m.participants?.some(p => p.id === userId && p.status === 'declined'))
    .map(m => ({ id: m.id, time: m.starts_at, title: m.title, detail: 'Meeting · ' + m.duration_minutes + ' min', post: null }));
  return [...schedule, ...events].sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
}

function Row({ icon: Icon, label, count, tone, detail, time, onPress }: {
  icon?: LucideIcon; label: string; count?: number; tone: Tone; detail?: string; time?: string; onPress: () => void;
}) {
  const { theme } = useTheme();
  const { color, soft } = useTone(tone);
  return <Pressable accessibilityRole="button" accessibilityLabel={[time, label, detail, count].filter(Boolean).join(', ')}
    onPress={onPress} style={({ pressed }) => [styles.row, { borderColor: theme.border, opacity: pressed ? 0.65 : 1 }]}>
    {time ? <Text style={{ color: theme.text, width: 76, fontFamily: fonts.semibold, fontSize: 13 }}>{time}</Text>
      : Icon && <View style={[styles.icon, { backgroundColor: soft }]}><Icon size={18} color={color} /></View>}
    <View style={{ flex: 1, gap: 3 }}>
      <Text style={{ color: theme.text, fontFamily: fonts.medium }}>{label}</Text>
      {detail && <Text style={{ color: theme.muted, fontSize: 12 }}>{detail}</Text>}
    </View>
    {!!count && <Text style={{ color, fontFamily: fonts.semibold }}>{count}</Text>}
    <ChevronRight size={16} color={theme.muted} />
  </Pressable>;
}

type Props = {
  token: string; user: User; timezone: string; unread: number; canReadPosts: boolean; canReviewPosts: boolean;
  onOpen: (section: ContentSection, view?: PublishView) => void; onTeam: (shortcut: TeamShortcut) => void;
};

// The account list is complete, but legacy standalone drafts and reviews are paginated.
async function standaloneActions(token: string) {
  const posts = [];
  let page = await getStudioPosts(token);
  while (true) {
    posts.push(...page.posts.filter(p => !p.destination_mode && (p.status === 'in_review' || p.status === 'changes_requested')));
    if (!page.hasMore || !page.posts.length) return posts;
    page = await getStudioPosts(token, page.posts[page.posts.length - 1]);
  }
}

async function loadActivity({ token, canReadPosts }: Props) {
  const [destinations, posts, meetings, calls] = await Promise.allSettled([
    getStudioPostDestinations(token), canReadPosts ? standaloneActions(token) : Promise.resolve([]),
    getMeetings(token), getCallHistory(token),
  ]);
  return {
    posts: posts.status === 'fulfilled' ? posts.value : [],
    items: destinations.status === 'fulfilled' ? destinations.value.destinations : [],
    meetings: meetings.status === 'fulfilled' ? meetings.value : [],
    calls: calls.status === 'fulfilled' ? calls.value : [],
    incomplete: [destinations, posts, meetings, calls].some(r => r.status === 'rejected'),
    now: new Date(),
  };
}

export default function MobileDashboard(props: Props) {
  const { theme } = useTheme();
  const { token, user, timezone, unread, canReadPosts, canReviewPosts, onOpen, onTeam } = props;
  const [data, setData] = useState<Awaited<ReturnType<typeof loadActivity>>>();
  const [revision, refresh] = useState(0);
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function update() {
      const next = await loadActivity(props);
      if (active) {
        setData(next);
        timer = setTimeout(update, 60000);
      }
    }
    void update();
    return () => { active = false; clearTimeout(timer); };
  }, [token, canReadPosts, revision]);
  if (!data) return <ActivityIndicator color={theme.accent} />;
  const { now, items, posts, calls, meetings } = data;
  const local = (options: Intl.DateTimeFormatOptions) => {
    try { return new Intl.DateTimeFormat(undefined, { ...options, timeZone: timezone }); }
    catch { return new Intl.DateTimeFormat(undefined, options); }
  };
  const hour = Number(local({ hour: '2-digit', hourCycle: 'h23', numberingSystem: 'latn' }).format(now));
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const date = local({ dateStyle: 'full' });
  const time = local({ hour: 'numeric', minute: '2-digit' });
  const today = (value: string) => date.format(new Date(value)) === date.format(now);
  const agenda = upcomingItems(items, meetings, user.id, now.getTime()).filter(item => today(item.time));
  const missed = calls.filter(c => today(c.created_at) && c.created_by !== user.id &&
    (c.participant_status === 'missed' || (!c.participant_status && c.status === 'missed'))).length;
  const countSets = (rows: StudioPostDestination[]) =>
    new Set(rows.map(p => p.review_plan?.storyId ?? p.id)).size;
  const reviews = posts.filter(p => canReviewPosts && p.status === 'in_review').length
    + countSets(items.filter(p => p.can_approve && p.status === 'in_review'));
  const requested = (p: { status: string; created_by?: string | null }) => p.status === 'changes_requested'
    && (p.created_by === user.id || user.role === 'company_admin');
  const changes = posts.filter(requested).length + countSets(items.filter(requested));
  const failed = countSets(items.filter(needsAttention));
  const actions = reviews + changes + failed;
  return <View style={{ gap: 16 }}>
    <View style={{ gap: 5, paddingVertical: 4 }}>
      <Text accessibilityRole="header" style={{ color: theme.text, fontFamily: fonts.heading, fontSize: 23 }}>{greeting}, {user.first_name}</Text>
      <Text style={{ color: theme.muted, fontFamily: fonts.body }}>{date.format(now)}</Text>
    </View>
    {data.incomplete && <SoftButton label="Some updates unavailable · Retry" onPress={() => refresh(v => v + 1)} />}
    {!!actions && <Panel>
      <PanelHeader title="Action required" />
      {!!reviews && <Row label="Pending approvals" count={reviews} icon={ClipboardCheck} tone="violet" onPress={() => onOpen('review')} />}
      {!!changes && <Row label="Changes requested" count={changes} icon={PencilLine} tone="amber" onPress={() => onOpen('create')} />}
      {!!failed && <Row label="Publishing issues" count={failed} icon={CircleAlert} tone="red" onPress={() => onOpen('publish', 'Needs attention')} />}
    </Panel>}
    {!!agenda.length && <Panel>
      <PanelHeader title="Today" action="View Plan" onAction={() => onOpen('plan')} />
      {agenda.map(event => <Row key={event.id} time={time.format(new Date(event.time))} label={event.title} detail={event.detail}
        tone="blue" onPress={() => event.post ? onOpen('plan') : onTeam('meetings')} />)}
    </Panel>}
    {!!(unread || missed) && <Panel>
      <PanelHeader title="Team updates" />
      {!!unread && <Row label="Unread messages" count={unread} tone="blue" icon={MessageSquare} onPress={() => onTeam('inbox')} />}
      {!!missed && <Row label="Missed calls today" count={missed} tone="red" icon={PhoneMissed} onPress={() => onTeam('calls')} />}
    </Panel>}
    {!data.incomplete && !actions && !agenda.length && !unread && !missed && <View style={styles.empty}>
      <CheckCircle2 size={46} color={theme.accent} />
      <Text style={{ color: theme.text, fontFamily: fonts.heading, fontSize: 20 }}>You're all caught up</Text>
      <Text style={{ color: theme.muted, textAlign: 'center' }}>No pending actions or upcoming activities today.</Text>
      <SoftButton label="View Plan" onPress={() => onOpen('plan')} />
    </View>}
  </View>;
}

const styles = StyleSheet.create({
  empty: { paddingVertical: 58, gap: 14, alignItems: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 58, borderTopWidth: StyleSheet.hairlineWidth, paddingVertical: 10 },
  icon: { width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
});

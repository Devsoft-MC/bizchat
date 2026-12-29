import MetaDelivery from './MetaDelivery';
import { StoryReview } from './StudioStories';
import MobilePlan from './MobilePlan';
import { needsAttention } from './MobileDashboard';
import StudioPlan, { organicPlan, budget, planProblem } from './StudioPlan';
import { decideDestination, type ReviewPlan } from './api';
import { createElement, useEffect, useState } from 'react';
import { Alert, FlatList, Image, Modal, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { ChevronDown } from 'lucide-react-native';
import {
  approveStudioPaidPromotionBrief, downloadStudioDestinationMedia, getStudioPaidAudienceEstimate, getStudioPaidPromotionAccounts, getStudioPaidPromotionBrief, getStudioPostDestinations,
  createStudioPausedBoost, getStudioInstagramMinimumBudget, getStudioPausedBoost, prepareStudioInstagramAd, revokeStudioPaidPromotionApproval,
  getStudioSocialAccounts, loadStudioDestinationMedia, saveStudioPaidPromotionBrief, searchStudioPaidPromotionLocations,
  studioAccountLabel, studioPlatformLabels, updateStudioDestinationBatch, updateStudioPostDestination,
  type StudioAccountRole, type StudioDestinationAction, type StudioMetaAdsAccount, type StudioMetaAdsLocation, type StudioPaidPromotionApproval,
  type StudioPausedBoost, type StudioPostDestination, type StudioSocialAccount,
} from './api';
import { useTheme } from './theme';
import StudioCalendar from './StudioCalendar';
import { campaignCountries } from './campaign-countries';

const labels = {
  draft: 'Draft', in_review: 'In review', changes_requested: 'Changes requested',
  approved: 'Approved', published_manually: 'Published manually', published: 'Published',
};

const views = ['Needs attention', 'Ads', 'All versions', 'Needs review', 'Ready to publish', 'Scheduled', 'Content calendar', 'Publication history'] as const;
type DestinationView = typeof views[number];
export type PublishView = 'Needs attention' | 'Ads' | 'Ready to publish' | 'Scheduled' | 'Publication history';
const workspaceViews = {
  create: ['All versions'],
  review: ['Needs review'],
  plan: ['Content calendar'],
  publish: ['Ready to publish', 'Scheduled', 'Ads', 'Publication history'],
} as const satisfies Record<string, readonly DestinationView[]>;

function localInput(date: Date) {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16).replace('T', ' ');
}

const postingTimeLabel = 'Posting time (YYYY-MM-DD HH:mm)';

function readPostingTime(input: string) {
  const value = input.trim();
  const date = new Date(value.replace(' ', 'T'));
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(value) || !Number.isFinite(date.getTime())
      || localInput(date) !== value || date.getTime() <= Date.now()) {
    throw new Error('Enter a valid future time in YYYY-MM-DD HH:mm format.');
  }
  return date.toISOString();
}

function readCampaignTime(input: string) {
  const value = input.trim();
  const date = new Date(value.replace(' ', 'T'));
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(value) || !Number.isFinite(date.getTime()) || localInput(date) !== value) {
    throw new Error('Enter a valid date and time in YYYY-MM-DD HH:mm format.');
  }
  return date.toISOString();
}

type PaidPromotionForm = {
  objective: 'awareness' | 'traffic' | 'engagement' | 'leads' | 'sales';
  countryCode: string;
  areaName: string;
  radiusKm: string;
  budget: string;
  currency: 'INR' | 'USD' | 'GBP' | 'EUR';
  callToAction: 'learn_more' | 'shop_now' | 'sign_up' | 'contact_us' | 'send_message';
  startsAt: string;
  endsAt: string;
  adAccountId: string;
};
const blankPromotionBrief: PaidPromotionForm = {
  objective: 'awareness', countryCode: '', areaName: '', radiusKm: '', budget: '', currency: 'INR',
  callToAction: 'learn_more', startsAt: '', endsAt: '', adAccountId: '',
};

type Choice<T extends string> = { value: T; label: string };

const objectiveChoices: Choice<PaidPromotionForm['objective']>[] = [
  { value: 'awareness', label: 'Awareness' }, { value: 'traffic', label: 'Traffic' },
  { value: 'engagement', label: 'Engagement' }, { value: 'leads', label: 'Leads' }, { value: 'sales', label: 'Sales' },
];
const currencyChoices: Choice<PaidPromotionForm['currency']>[] = [
  { value: 'INR', label: 'Indian rupee (INR)' }, { value: 'USD', label: 'US dollar (USD)' },
  { value: 'GBP', label: 'British pound (GBP)' }, { value: 'EUR', label: 'Euro (EUR)' },
];
const callToActionChoices: Choice<PaidPromotionForm['callToAction']>[] = [
  { value: 'learn_more', label: 'Learn more' }, { value: 'shop_now', label: 'Shop now' },
  { value: 'sign_up', label: 'Sign up' }, { value: 'contact_us', label: 'Contact us' }, { value: 'send_message', label: 'Send message' },
];
const radiusChoices = [{ value: '', label: 'No radius' }, ...Array.from({ length: 80 }, (_, index) => ({
  value: String(index + 1), label: `${index + 1} km`,
}))];

function CampaignChoice<T extends string>({ label, value, choices, onChange, disabled, searchable = false }: {
  label: string; value: T; choices: readonly Choice<T>[]; onChange: (value: T) => void; disabled: boolean; searchable?: boolean;
}) {
  const { theme } = useTheme();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const selected = choices.find((choice) => choice.value === value);
  const search = query.trim().toLowerCase();
  const visible = search ? choices.filter((choice) => choice.label.toLowerCase().includes(search) || choice.value.toLowerCase() === search) : choices;
  const fieldColors = { backgroundColor: theme.page, borderColor: theme.border, color: theme.text };
  return <View style={styles.field}>
    <Text style={{ color: theme.text }}>{label}</Text>
    <Pressable accessibilityRole="button" accessibilityLabel={`${label}: ${selected?.label ?? (value || 'Select')}`}
      accessibilityState={{ expanded: open, disabled }} disabled={disabled} style={[styles.input, styles.choice, fieldColors]}
      onPress={() => { setQuery(''); setOpen(true); }}>
      <Text style={[styles.choiceLabel, { color: selected ? theme.text : theme.muted }]}>{selected?.label ?? (value || 'Select')}</Text>
      <ChevronDown size={16} color={theme.muted} />
    </Pressable>
    {open ? <Modal transparent visible onRequestClose={() => setOpen(false)}>
      <View style={styles.pickerOverlay}>
        <View accessibilityViewIsModal style={[styles.picker, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>{label}</Text>
          {searchable ? <TextInput accessibilityLabel={`Search ${label.toLowerCase()}`} placeholder="Search by name" value={query}
            onChangeText={setQuery} autoCorrect={false} style={[styles.input, fieldColors]} /> : null}
          <FlatList data={visible} keyExtractor={(choice) => choice.value} style={styles.choiceList} keyboardShouldPersistTaps="handled"
            ListEmptyComponent={<Text style={{ color: theme.muted }}>No matches.</Text>}
            renderItem={({ item }) => <Pressable accessibilityRole="radio" accessibilityState={{ checked: item.value === value }}
              style={[styles.choiceOption, { borderColor: theme.border }]} onPress={() => { onChange(item.value); setOpen(false); }}>
              <Text style={{ color: item.value === value ? theme.accent : theme.text }}>{item.label}</Text>
            </Pressable>} />
          <Pressable accessibilityRole="button" style={[styles.button, { borderColor: theme.border }]} onPress={() => setOpen(false)}>
            <Text style={{ color: theme.accent }}>Close</Text>
          </Pressable>
        </View>
      </View>
    </Modal> : null}
  </View>;
}

function CampaignTime({ label, value, minimum, onChange, disabled }: {
  label: string; value: string; minimum: string; onChange: (value: string) => void; disabled: boolean;
}) {
  const { theme } = useTheme();
  const colors = { backgroundColor: theme.page, borderColor: theme.border, color: theme.text };
  return <View style={styles.field}>
    <Text style={{ color: theme.text }}>{label}</Text>
    {Platform.OS === 'web' ? createElement('input', {
      type: 'datetime-local', 'aria-label': label, value: value.replace(' ', 'T'), min: minimum.replace(' ', 'T'), disabled,
      onChange: (event) => onChange(event.currentTarget.value.replace('T', ' ')),
      style: { ...colors, width: '100%', minWidth: 0, maxWidth: '100%', boxSizing: 'border-box', borderRadius: 8,
        borderStyle: 'solid', borderWidth: 1, font: 'inherit', fontSize: 16, minHeight: 44, padding: '0 10px' },
    }) : <TextInput accessibilityLabel={label} placeholder="YYYY-MM-DD HH:mm" value={value} editable={!disabled}
      onChangeText={onChange} maxLength={16} style={[styles.input, colors]} />}
  </View>;
}

function PostingTimeInput({ value, onChange, disabled }: {
  value: string; onChange: (value: string) => void; disabled: boolean;
}) {
  const { theme } = useTheme();
  const style = { backgroundColor: theme.page, borderColor: theme.border, color: theme.text };
  return <View style={styles.section}>
    <Text style={{ color: theme.text }}>Posting date and time</Text>
    <Text style={{ color: theme.muted }}>Device time zone ({Intl.DateTimeFormat().resolvedOptions().timeZone})</Text>
    {Platform.OS === 'web' ? createElement('input', {
      type: 'datetime-local', 'aria-label': 'Posting date and time', value: value.replace(' ', 'T'), disabled,
      onChange: (event) => onChange(event.currentTarget.value.replace('T', ' ')),
      style: { ...style, borderRadius: 8, borderStyle: 'solid', borderWidth: 1, font: 'inherit', minHeight: 44, padding: '0 10px' },
    }) : <TextInput accessibilityLabel={postingTimeLabel} placeholder="YYYY-MM-DD HH:mm" value={value}
      onChangeText={onChange} maxLength={16} editable={!disabled} style={[styles.input, style]} />}
  </View>;
}

export default function StudioPostDestinations({ token, userId, admin, revision, timezone, section, initialView, mobile, onMeetings }: {
  mobile: boolean; onMeetings: () => void;
  token: string; userId: string; admin: boolean; revision: number; timezone: string;
  section: keyof typeof workspaceViews;
  initialView?: PublishView;
}) {
  const { theme } = useTheme();
  const [items, setItems] = useState<StudioPostDestination[]>([]);
  const [accounts, setAccounts] = useState<StudioSocialAccount[]>([]);
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const availableViews: readonly DestinationView[] = workspaceViews[section];
  const [view, setView] = useState<DestinationView>(section === 'publish' && initialView ? initialView : availableViews[0]);
  const [accountId, setAccountId] = useState('');
  const [openPost, setOpenPost] = useState('');
  const [calendarDestination, setCalendarDestination] = useState('');
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    Promise.all([getStudioPostDestinations(token), getStudioSocialAccounts(token)])
      .then(([posts, social]) => {
        if (active) { setItems(posts.destinations); setAccounts(social.accounts); }
      }).catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : 'Unable to load posts.');
      }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [token, revision, refresh]);

  const hasActivePublishing = items.some(({ status, auto_publish, publish_state, scheduled_at, reel_preparation, ad_delivery }) =>
    (ad_delivery && ['queued','processing','video'].includes(ad_delivery.state)) ||
    reel_preparation === 'queued' || reel_preparation === 'preparing'
    || (status === 'approved' && auto_publish && publish_state !== 'failed' && Boolean(scheduled_at)));
  useEffect(() => {
    if (!hasActivePublishing) return;
    let active = true;
    const timer = setInterval(() => {
      void getStudioPostDestinations(token).then(({ destinations }) => {
        if (active) setItems(destinations);
      }).catch(() => {});
    }, 12_000);
    return () => { active = false; clearInterval(timer); };
  }, [hasActivePublishing, token, refresh, revision]);

  let dateFormat: Intl.DateTimeFormat;
  const dateOptions = { dateStyle: 'medium', timeStyle: 'short' } as const;
  try {
    dateFormat = new Intl.DateTimeFormat(undefined, { ...dateOptions, timeZone: timezone });
  } catch {
    dateFormat = new Intl.DateTimeFormat(undefined, dateOptions);
  }
  const accountItems = items.filter((item) => !accountId || item.account_id === accountId);
  const visible = accountItems.filter((item) => {
    const published = item.status === 'published_manually' || item.status === 'published';
    if (section === 'create') return mobile ? ['draft','changes_requested'].includes(item.status) : !published;
    if (view === 'Ads') return !!item.has_meta_ad || !!item.ad_delivery || (item.status === 'approved' && item.promotion_mode === 'paid');
    if (view === 'Needs attention') return needsAttention(item);
    if (view === 'Needs review') return item.status === 'in_review';
    if (view === 'Ready to publish') return item.status === 'approved' && !item.scheduled_at && (!mobile || item.promotion_mode !== 'paid');
    if (view === 'Scheduled') return item.status === 'approved' && Boolean(item.scheduled_at);
    if (view === 'Publication history') return published;
    return true;
  });
  if (view === 'Scheduled') visible.sort((a, b) => Date.parse(a.scheduled_at!) - Date.parse(b.scheduled_at!));
  if (view === 'Publication history') visible.sort((a, b) => Date.parse(b.published_at!) - Date.parse(a.published_at!));

  const groupId = (item: StudioPostDestination) => view === 'Ads' ? item.id : item.review_plan?.storyId ?? item.post_id;
  const firstStory = (item: StudioPostDestination, index: number, list: StudioPostDestination[]) =>
    !item.review_plan?.storyId || list.findIndex(other => groupId(other) === groupId(item)) === index;
  const grouped = section === 'review' || section === 'publish';
  const groups = new Map<string, StudioPostDestination[]>();
  for (const item of grouped ? visible : []) {
    const existing = groups.get(groupId(item));
    if (existing) existing.push(item);
    else groups.set(groupId(item), [item]);
  }
  function can(item: StudioPostDestination, role: StudioAccountRole) {
    return admin || Boolean(accounts.find(({ id }) => id === item.account_id)?.grants
      .some((grant) => grant.userId === userId && grant.role === role));
  }
  function reload() {
    setRefresh((value) => value + 1);
  }
  function card(item: StudioPostDestination) {
    if (item.review_plan?.storyId) {
      const stories = items.filter(other => groupId(other) === groupId(item))
        .sort((a,b) => a.review_plan!.position! - b.review_plan!.position!);
      return <StoryReview key={groupId(item)+stories.map(s=>s.version).join('-')} items={stories}
        token={token} canEdit={can(item,'editor')} canReview={can(item,'approver')} onUpdated={reload}
        preview={story => <ReviewMedia token={token} item={story} />} />;
    }
    return <DestinationCard key={`${item.id}:${item.version}`} item={item} token={token} admin={admin} dateFormat={dateFormat}
      facebookPages={accounts.filter(({ platform, connection_status }) => platform === 'facebook' && connection_status === 'connected')}
      can={(role) => can(item, role)} onUpdated={reload} />;
  }
  const calendarItem = accountItems.find(({ id, status, scheduled_at }) =>
    id === calendarDestination && (mobile || status === 'published_manually' || status === 'published' || (status === 'approved' && scheduled_at)));
  const detail = accountItems.filter(item => groupId(item) === openPost);
  const detailItems = (mobile || view === 'Ads') && grouped ? visible.filter(item => groupId(item) === openPost) : section === 'review' ? detail.filter(({ status }) => status !== 'draft')
    : detail.filter(({ status }) => status === 'approved' || status === 'published_manually' || status === 'published');
  const batchItems = detailItems.filter(item => !item.review_plan?.storyId).filter((item) => section === 'review'
    ? item.status === 'in_review' && can(item, 'approver')
    : !item.ad_delivery && item.status === 'approved' && item.promotion_mode !== 'paid' && can(item, 'publisher') && item.can_auto_publish && item.publish_state !== 'processing'
      && (view === 'Scheduled' ? Boolean(item.scheduled_at) : !item.scheduled_at));

  if (mobile && section === 'plan') return <View style={styles.section}>
    {error && <Text accessibilityRole="alert" style={{ color: theme.text }}>{error}</Text>}
    {error && <Pressable accessibilityRole="button" onPress={reload}><Text style={{color:theme.accent}}>Retry</Text></Pressable>}
    {calendarItem ? <>
      <Pressable accessibilityRole="button" style={styles.button} onPress={()=>setCalendarDestination('')}>
        <Text style={{color:theme.accent}}>Back to Plan</Text>
      </Pressable>
      {card(calendarItem)}
    </> : <>
      {accounts.length > 1 && <CampaignChoice label="Social account" value={accountId} disabled={loading}
        choices={[{value:'',label:'All accounts'}, ...accounts.map(a=>({value:a.id,label:a.display_name+' · '+studioPlatformLabels[a.platform]}))]}
        onChange={setAccountId}/>}
      <MobilePlan token={token} userId={userId} posts={accountItems} timezone={dateFormat.resolvedOptions().timeZone}
        onPost={setCalendarDestination} onMeetings={onMeetings} reload={reload}/>
    </>}
  </View>;
  const selectedAd = view === 'Ads' && detailItems[0];
  if (selectedAd && admin && (selectedAd.has_meta_ad || selectedAd.ad_delivery?.ad_id)) {
    return <View style={styles.section}>
      <Pressable accessibilityRole="button" onPress={()=>setOpenPost('')} style={{minHeight:40,justifyContent:'center'}}>
        <Text style={{color:theme.accent}}>‹ Back to Ads</Text>
      </Pressable>
      <View style={[styles.card, {backgroundColor:theme.surface,borderColor:theme.border}]}>
        <Text style={[styles.title,{color:theme.text}]}>{studioAccountLabel(selectedAd)}</Text>
        <Text selectable numberOfLines={2} style={{color:theme.muted}}>{selectedAd.media_name}</Text>
        {selectedAd.ad_delivery?.state==='needs_review' && <Text style={{color:theme.text}}>Check Ads Manager before retrying.</Text>}
        <MetaDelivery key={selectedAd.id} token={token} id={selectedAd.id} dates={dateFormat}/>
        {Platform.OS==='web' && <ReviewMedia key={'media'+selectedAd.id} token={token} item={selectedAd} collapsed/>}
      </View>
    </View>;
  }
  const mobileTitle = view === 'Ready to publish' ? 'Approved' : view === 'Publication history' ? 'Published' : view;
  return (
    <View nativeID="studio-destination-versions" style={styles.section}>
      <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>
        {section === 'publish' ? (mobile ? mobileTitle : 'Publishing queue') : view === 'All versions' ? 'Posts by social account' : view}
      </Text>
      {!mobile && availableViews.length > 1 ? <View style={styles.actions}>
        {availableViews.map((label) => (
          <Pressable key={label} accessibilityRole="button" accessibilityState={{ selected: view === label }}
            style={[styles.button, { borderColor: view === label ? theme.accent : theme.border }]} onPress={() => { setView(label); setOpenPost(''); }}>
            <Text style={{ color: theme.accent }}>{label}</Text>
          </Pressable>
        ))}
      </View> : null}
      {accounts.length > 1 ? (
        <View style={styles.actions}>
          {[{ id: '', label: 'All accounts' }, ...accounts.map((account) => ({
            id: account.id, label: `${studioPlatformLabels[account.platform]} · @${account.handle}`,
          }))].map(({ id, label }) => (
            <Pressable key={id} accessibilityRole="button" accessibilityState={{ selected: accountId === id }}
              style={[styles.button, { borderColor: accountId === id ? theme.accent : theme.border }]} onPress={() => { setAccountId(id); setOpenPost(''); setCalendarDestination(''); }}>
              <Text style={{ color: theme.accent }}>{label}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      <Pressable accessibilityRole="button" disabled={loading} onPress={reload} style={styles.button}>
        <Text style={{ color: theme.accent }}>Refresh posts</Text>
      </Pressable>
      {error ? <Text accessibilityRole="alert" style={{ color: theme.text }}>{error}</Text> : null}
      {loading ? <Text style={{ color: theme.muted }}>Loading posts…</Text> : null}
      {!error && view === 'Content calendar' ? (
        <>
          <View style={calendarItem ? styles.hidden : undefined}>
            <StudioCalendar items={accountItems} timezone={dateFormat.resolvedOptions().timeZone} onOpen={setCalendarDestination} />
          </View>
          {calendarItem ? <>
          <Pressable accessibilityRole="button" style={styles.button} onPress={() => setCalendarDestination('')}>
            <Text style={{ color: theme.accent }}>Back to calendar</Text>
          </Pressable>
          {card(calendarItem)}
          </> : null}
        </>
      ) : null}
      {view !== 'Content calendar' && !visible.length && !detailItems.length && !loading && !error ? <Text style={{ color: theme.muted }}>No posts in this view.</Text> : null}
      {!grouped && view !== 'Content calendar' ? visible.filter(firstStory).map(card) : null}
      {grouped && !detailItems.length ? [...groups].map(([postId, group]) => (
        <Pressable key={postId} accessibilityRole="button" accessibilityLabel={`Open ${section === 'review' ? 'review' : 'publication'} for ${group[0].media_name}`}
          onPress={() => setOpenPost(postId)} style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <Text numberOfLines={2} style={[styles.title, { color: theme.text }]}>{group[0].review_plan?.storyId ? 'Story set · ' + group[0].review_plan.count + ' items' : group[0].source_caption || group[0].caption || group[0].media_name}</Text>
          {view === 'Ads' && group[0].caption && <Text numberOfLines={1} style={{color:theme.muted}}>{group[0].media_name}</Text>}
          <Text style={{ color: theme.muted }}>{[...new Set(group.map(studioAccountLabel))].join(' · ')}</Text>
        </Pressable>
      )) : null}
      {grouped && detailItems.length ? (
        <View style={styles.section}>
          <Pressable accessibilityRole="button" onPress={() => setOpenPost('')} style={styles.button}>
            <Text style={{ color: theme.accent }}>{section === 'review' ? 'Back to review queue' : mobile ? 'Back to '+mobileTitle : 'Back to publishing queue'}</Text>
          </Pressable>
          <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>
            {detailItems[0].review_plan?.storyId ? 'Story review' : detailItems[0].source_caption || detailItems[0].media_name}
          </Text>
          {Platform.OS === 'web' && section === 'review' && !detailItems[0].review_plan?.storyId ? <ReviewMedia key={detailItems[0].id} token={token} item={detailItems[0]} /> : null}
          {batchItems.length > 1 && batchItems.length <= 10 && section === 'publish' && view !== 'Publication history' ? (
            <BatchDestinationActions key={batchItems.map(({ id, version }) => `${id}:${version}`).join(',')}
              token={token} postId={openPost} items={batchItems} onUpdated={reload} />
          ) : null}
          {detailItems.filter(firstStory).map(card)}
        </View>
      ) : null}
    </View>
  );
}

function ReviewMedia({ token, item, collapsed=false }: { token: string; item: StudioPostDestination; collapsed?:boolean }) {
  const { theme } = useTheme();
  const [opened, setOpened] = useState(!collapsed);
  const [result, setResult] = useState<{ url?: string; error?: string }>({});
  useEffect(() => {
    if (!opened) return;
    const controller = new AbortController();
    let url: string | undefined;
    loadStudioDestinationMedia(token, item, controller.signal).then((blob) => {
      if (controller.signal.aborted) return;
      url = URL.createObjectURL(blob);
      setResult({ url });
    }).catch(() => {
      if (!controller.signal.aborted) setResult({ error: 'Unable to load the shared media.' });
    });
    return () => { controller.abort(); if (url) URL.revokeObjectURL(url); };
  }, [opened, token, item]);
  return <View style={styles.section}>
    <Pressable accessibilityRole="button" accessibilityState={{ expanded: opened }} onPress={() => { setResult({}); setOpened(!opened); }}
      style={[styles.button, { borderColor: theme.border }]}>
      <Text style={{ color: theme.accent }}>{collapsed ? (opened ? 'Hide original media' : 'Preview original media') : opened ? 'Hide shared preview' : 'Preview shared media'}</Text>
    </Pressable>
    {opened && result.url ? item.media_type === 'video/mp4'
      ? createElement('video', { src: result.url, controls: true, playsInline: true, 'aria-label': item.media_name, style: { width: '100%', maxHeight: 340 } })
      : <Image accessibilityLabel={item.media_name} source={{ uri: result.url }} resizeMode="contain" style={{ width: '100%', height: 240 }} />
      : opened ? <Text accessibilityLiveRegion="polite" style={{ color: theme.muted }}>{result.error || 'Loading media…'}</Text> : null}
  </View>;
}

function BatchDestinationActions({ token, postId, items, onUpdated }: {
  token: string; postId: string; items: StudioPostDestination[]; onUpdated: () => void;
}) {
  const { theme } = useTheme();
  const [input, setInput] = useState('');
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function apply() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await updateStudioDestinationBatch(token, postId, items, { action: 'schedule', scheduledAt: readPostingTime(input), autoPublish: true });
      setOpen(false);
      onUpdated();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to update the selected posts.');
    } finally {
      setBusy(false);
    }
  }

  return <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
    <Text style={{ color: theme.text }}>{items.map(studioAccountLabel).join(', ')}</Text>
    <Pressable accessibilityRole="button" disabled={busy} onPress={() => setOpen(!open)}
      style={[styles.button, { borderColor: theme.accent }]}>
      <Text style={{ color: theme.accent }}>{`Schedule ${items.length} posts`}</Text>
    </Pressable>
    {open ? <>
      <PostingTimeInput value={input} onChange={setInput} disabled={busy} />
      <Pressable accessibilityRole="button" disabled={!input.trim() || busy} onPress={() => void apply()}
        style={[styles.button, { borderColor: theme.accent, opacity: !input.trim() || busy ? 0.5 : 1 }]}>
        <Text style={{ color: theme.accent }}>Confirm schedule</Text>
      </Pressable>
    </> : null}
    {error ? <Text accessibilityRole="alert" style={{ color: theme.text }}>{error}</Text> : null}
  </View>;
}

function DestinationCard({ item, token, admin, can, onUpdated, dateFormat, facebookPages }: {
  item: StudioPostDestination; token: string; admin: boolean; can: (role: StudioAccountRole) => boolean; onUpdated: () => void;
  dateFormat: Intl.DateTimeFormat; facebookPages: StudioSocialAccount[];
}) {
  const { theme } = useTheme();
  const [input, setInput] = useState('');
  const [form, setForm] = useState<'caption' | 'note' | 'link' | 'schedule' | 'paid'>();
  const [paidBrief, setPaidBrief] = useState<PaidPromotionForm>(blankPromotionBrief);
  const [savedPaidBrief, setSavedPaidBrief] = useState<PaidPromotionForm | null>(null);
  const [paidAccounts, setPaidAccounts] = useState<StudioMetaAdsAccount[]>([]);
  const [locationResults, setLocationResults] = useState<StudioMetaAdsLocation[]>([]);
  const [selectedLocation, setSelectedLocation] = useState<StudioMetaAdsLocation | null>(null);
  const [paidApproval, setPaidApproval] = useState<StudioPaidPromotionApproval | null>(null);
  const [audienceEstimate, setAudienceEstimate] = useState<{ lower: number; upper: number } | null>();
  const [pausedBoost, setPausedBoost] = useState<StudioPausedBoost | null>(null);
  const [testAccountId, setTestAccountId] = useState<string | null>(null);
  const [storyId, setStoryId] = useState('');
  const [pageAccountId, setPageAccountId] = useState('');
  const [ordinaryAd, setOrdinaryAd] = useState(false);
  const [approvalReason, setApprovalReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [copied, setCopied] = useState(false);
  const editable = can('editor') && ['draft', 'changes_requested'].includes(item.status);
  const reviewable = can('approver') && item.status === 'in_review';
  const hasAd = Boolean(item.has_meta_ad || item.ad_delivery?.ad_id || pausedBoost?.ad_id);
  const publishable = item.status === 'approved' && !item.ad_delivery && (can('publisher') || (item.review_plan && can('approver'))) && item.publish_state !== 'processing';
  const organic = item.promotion_mode !== 'paid';
  const canChoosePromotionMode = !hasAd && !item.review_plan && item.promotion_mode != null && publishable && !item.scheduled_at && !item.published_at && !item.publish_sent;
  const autoScheduled = item.auto_publish && Boolean(item.scheduled_at);
  const platform = studioPlatformLabels[item.platform];
  const instagramReel = item.platform === 'instagram' && item.media_type === 'video/mp4';
  const [plan,setPlan]=useState<ReviewPlan>(item.review_plan ?? organicPlan);
  const [copy,setCopy]=useState(item.caption);
  const [ordinary,setOrdinary]=useState(false);
  const spending=plan.mode!=='organic';
  const manualReview=reviewable && !spending && !item.can_auto_publish;
  const decide=()=>void run(async ()=>{
    const problem=planProblem(plan,instagramReel);
    if (problem) throw new Error(problem);
    await decideDestination(token,item,reviewable?'approve':'submit',copy,plan,manualReview);
  });
  const preparingReel = item.reel_preparation === 'queued' || item.reel_preparation === 'preparing';
  const format = item.media_type === 'video/mp4' ? (instagramReel ? 'Reel' : 'Video') : 'Photo';
  const pilotPlatform = item.platform === 'facebook' || instagramReel;
  const canPrepareBoost = admin && pilotPlatform && paidBrief === savedPaidBrief
    && paidBrief.objective === 'awareness' && testAccountId === paidBrief.adAccountId
    && paidApproval?.approved_version === item.version;
  const retryTime = item.publish_error && item.publish_state === 'processing' && item.publish_next_at
    ? dateFormat.format(new Date(item.publish_next_at)) : null;

  async function run(action: () => Promise<unknown>, update = true) {
    if (busy) return;
    setBusy(true);
    setMessage('');
    try {
      await action();
      if (update) onUpdated();
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : `Unable to update the post for ${studioAccountLabel(item)}.`);
    } finally {
      setBusy(false);
    }
  }

  const apply = (action: StudioDestinationAction) => void run(() => updateStudioPostDestination(token, item, action));
  async function refreshPausedBoost() {
    const result = await getStudioPausedBoost(token, item.id);
    setPausedBoost(result.boost);
    setTestAccountId(result.testAccountId);
  }
  async function openPaidBrief() {
    await run(async () => {
      setAudienceEstimate(undefined);
      setPausedBoost(null);
      setTestAccountId(null);
      setStoryId('');
      setPageAccountId(facebookPages.length === 1 ? facebookPages[0].id : '');
      setOrdinaryAd(false);
      const result = await getStudioPaidPromotionBrief(token, item.id);
      const brief = result.brief;
      setPaidApproval(result.approval);
      const { accounts } = await getStudioPaidPromotionAccounts(token, item.id);
      setPaidAccounts(accounts);
      setLocationResults([]);
      setSelectedLocation(brief?.location_key && brief.location_type && brief.location_name && brief.location_country_code
        ? { key: brief.location_key, type: brief.location_type, name: brief.location_name,
          countryCode: brief.location_country_code, countryName: brief.location_country_name,
          region: brief.location_region }
        : null);
      const formValues: PaidPromotionForm = brief ? {
        objective: brief.objective,
        countryCode: brief.country_code,
        areaName: brief.area_name,
        radiusKm: brief.radius_km?.toString() ?? '',
        budget: (Number(brief.budget_minor) / 100).toFixed(2),
        currency: brief.currency,
        callToAction: brief.call_to_action,
        startsAt: localInput(new Date(brief.starts_at)),
        endsAt: localInput(new Date(brief.ends_at)),
        adAccountId: brief.ad_account_id ?? '',
      } : blankPromotionBrief;
      setPaidBrief(formValues);
      setSavedPaidBrief(brief ? formValues : null);
      setForm('paid');
      if (admin && pilotPlatform) await refreshPausedBoost();
    }, false);
  }
  function preparePausedBoost() {
    if (!canPrepareBoost || !ordinaryAd || !/^\d{1,40}_\d{1,40}$/.test(storyId.trim())) return;
    const confirm = () => void run(async () => {
      try {
        const { boost } = await createStudioPausedBoost(token, item.id, item.version, storyId.trim());
        setPausedBoost(boost);
      } catch (cause) {
        await refreshPausedBoost().catch(() => {});
        throw cause;
      }
    }, false);
    const prompt = `Use Facebook post ${storyId.trim()} as it appears on the Page and create a paused campaign in Meta test account ${testAccountId}?`;
    if (Platform.OS === 'web') {
      if (window.confirm(prompt)) confirm();
    } else {
      Alert.alert('Create paused Facebook boost', prompt, [
        { text: 'Cancel', style: 'cancel' }, { text: 'Create paused boost', onPress: confirm },
      ]);
    }
  }
  function useMetaMinimum() {
    return void run(async () => {
      const start = readCampaignTime(paidBrief.startsAt);
      const { budgetMinor, currency } = await getStudioInstagramMinimumBudget(token, item.id, paidBrief.adAccountId);
      if (!currencyChoices.some(({ value }) => value === currency)) throw new Error('The ad account currency is unavailable in Studio.');
      setPaidBrief({ ...paidBrief, currency: currency as PaidPromotionForm['currency'],
        budget: (budgetMinor / 100).toFixed(2), endsAt: localInput(new Date(Date.parse(start) + 86_400_000)) });
    }, false);
  }
  function prepareInstagramAd(continueSetup = false) {
    if (!canPrepareBoost || (!continueSetup && (!pageAccountId || !ordinaryAd))) return;
    const confirm = () => void run(async () => {
      try {
        const { boost } = await prepareStudioInstagramAd(token, item.id, item.version, continueSetup ? undefined : pageAccountId);
        setPausedBoost(boost);
      } catch (cause) {
        await refreshPausedBoost().catch(() => {});
        throw cause;
      }
    }, false);
    if (continueSetup) {
      confirm();
      return;
    }
    const prompt = `Upload the approved video to Meta and prepare a paused Instagram Reels ad with the approved ${paidBrief.currency} ${paidBrief.budget} budget?`;
    if (Platform.OS === 'web') {
      if (window.confirm(prompt)) confirm();
    } else {
      Alert.alert('Prepare paused Instagram ad', prompt, [
        { text: 'Cancel', style: 'cancel' }, { text: 'Upload test video', onPress: confirm },
      ]);
    }
  }
  async function savePaidBrief() {
    if (!paidBrief.countryCode || !paidBrief.areaName.trim()) throw new Error('Select a country and enter a city or region.');
    const startsAt = readCampaignTime(paidBrief.startsAt);
    const endsAt = readCampaignTime(paidBrief.endsAt);
    if (Date.parse(startsAt) <= Date.now()) throw new Error('Choose a future campaign start.');
    const duration = Date.parse(endsAt) - Date.parse(startsAt);
    if (duration <= 0 || duration > 90 * 24 * 60 * 60 * 1000) throw new Error('Choose an end after the start and within 90 days.');
    const budgetMinor = Math.round(Number(paidBrief.budget) * 100);
    if (!Number.isSafeInteger(budgetMinor) || budgetMinor < 100 || budgetMinor > 5_000_000_000) {
      throw new Error(`Enter a budget between 1 and 50,000,000 ${paidBrief.currency}.`);
    }
    await run(async () => {
      await saveStudioPaidPromotionBrief(token, item.id, {
        version: item.version,
        objective: paidBrief.objective,
        countryCode: paidBrief.countryCode,
        areaName: paidBrief.areaName,
        radiusKm: paidBrief.radiusKm.trim() ? Number(paidBrief.radiusKm) : null,
        budgetMinor,
        currency: paidBrief.currency,
        callToAction: paidBrief.callToAction,
        startsAt,
        endsAt,
        adAccountId: selectedLocation ? paidBrief.adAccountId : null,
        location: selectedLocation,
      });
      setPaidApproval(null);
      setForm(undefined);
    });
  }
  async function recordPaidApproval() {
    const confirm = () => void run(async () => {
      const { approval } = await approveStudioPaidPromotionBrief(token, item.id, item.version);
      setPaidApproval(approval);
      setMessage('Internal budget approval recorded for this exact brief version. No ad was submitted and no charge was authorized.');
    });
    const prompt = 'Record internal approval of the exact plan and proposed maximum budget? This does not create an ad or authorize a Meta charge.';
    if (Platform.OS === 'web') {
      if (window.confirm(prompt)) confirm();
    } else {
      Alert.alert('Approve paid promotion plan', prompt, [
        { text: 'Cancel', style: 'cancel' }, { text: 'Record approval', onPress: confirm },
      ]);
    }
  }
  async function revokePaidApproval() {
    if (approvalReason.trim().length < 5) { setMessage('Enter a reason of at least 5 characters to revoke approval.'); return; }
    await run(async () => {
      await revokeStudioPaidPromotionApproval(token, item.id, approvalReason.trim());
      setPaidApproval(null);
      setApprovalReason('');
      setMessage('Internal approval revoked. No ad was submitted and no charge was authorized.');
    });
  }
  async function findPaidLocations() {
    if (!paidBrief.adAccountId || paidBrief.countryCode.length !== 2 || paidBrief.areaName.trim().length < 2) {
      setMessage('Select an ad account and a country, then enter at least two letters of a city or region.');
      return;
    }
    await run(async () => {
      const { locations } = await searchStudioPaidPromotionLocations(token, item.id, {
                adAccountId: paidBrief.adAccountId, countryCode: paidBrief.countryCode, query: paidBrief.areaName.trim(),
      });
      setLocationResults(locations);
      if (selectedLocation && !locations.some(({ key, type }) => key === selectedLocation.key && type === selectedLocation.type)) {
        setSelectedLocation(null);
      }
      setMessage(locations.length ? 'Choose a location result returned by Meta.' : 'Meta returned no matching target locations.');
    }, false);
  }
  function saveSchedule() {
    try {
      apply({ action: 'schedule', scheduledAt: readPostingTime(input), autoPublish: true });
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : 'Invalid posting time.');
    }
  }
  const inputLabel = form === 'caption' ? `${platform} caption`
    : form === 'note' ? 'Review note' : 'Live post URL';
  const action = (label: string, onPress: () => void, disabled = busy) => (
    <Pressable accessibilityRole="button" disabled={disabled} style={[styles.button, { borderColor: theme.border, opacity: disabled ? 0.5 : 1 }]} onPress={onPress}>
      <Text style={{ color: theme.accent }}>{label}</Text>
    </Pressable>
  );
  return (
    <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      <Text style={[styles.title, { color: theme.text }]}>{studioAccountLabel(item)} · {item.publish_state === 'failed' ? 'Publishing failed' : hasAd && item.status==='approved' ? 'Content approved' : labels[item.status]}</Text>
      <Text style={{ color: theme.muted }}>{item.display_name} · {format} · {item.media_name}</Text>
      {editable || reviewable ? <>
        <TextInput accessibilityLabel="Post caption" multiline maxLength={2200} editable={!busy} value={copy} onChangeText={setCopy}
          style={{color:theme.text,backgroundColor:theme.surfaceAlt,padding:12,borderRadius:8,minHeight:72}}/>
        <StudioPlan token={token} accountId={item.account_id} reel={instagramReel} plan={plan}
          change={p=>{setPlan(p);setOrdinary(false);}} disabled={busy}/>
        {manualReview && <Text style={{color:theme.muted}}>Automatic posting is unavailable. Connect the account or choose On approval and post manually.</Text>}
        {reviewable && spending && (admin ? <>
          <Text style={{color:theme.muted}}>Approval authorizes Meta to spend up to {budget(plan)} on this Reel.</Text>
          <Pressable accessibilityRole="checkbox" accessibilityState={{checked:ordinary}} onPress={()=>setOrdinary(!ordinary)}>
            <Text style={{color:theme.accent}}>{ordinary?'☑':'☐'} This ad is outside Meta special ad categories.</Text>
          </Pressable>
        </> : <Text style={{color:theme.muted}}>A company administrator must authorize promotion spending.</Text>)}
      </> : <Text selectable style={{ color: theme.text, textAlign: item.caption_align }}>{item.caption || 'No caption'}</Text>}
      {hasAd && (admin ? <MetaDelivery token={token} id={item.id} dates={dateFormat} />
        : <Text style={{color:theme.muted}}>A company administrator can check delivery in Meta.</Text>)}
      {item.ad_delivery && (!hasAd || item.ad_delivery.state==='needs_review') && <Text selectable style={{color:theme.text}}>
        {budget(plan)} · {item.ad_delivery.state==='activated'?'Ad activated · Check delivery in Meta':
          item.ad_delivery.state==='needs_review'?'Check Ads Manager before retrying':
          item.ad_delivery.state==='queued' && plan.mode==='both'?'Waiting for organic publication':'Preparing ad'}
        {item.ad_delivery.campaign_id ? ' · Campaign '+item.ad_delivery.campaign_id : ''}
      </Text>}
      {item.review_note ? <Text selectable style={{ color: theme.muted }}>Review note: {item.review_note}</Text> : null}
      {item.scheduled_at ? <Text style={{ color: theme.muted }}>{item.auto_publish ? 'Automatic posting planned for' : 'Planned for'} {dateFormat.format(new Date(item.scheduled_at))}</Text> : null}
      {preparingReel ? <Text accessibilityLiveRegion="polite" style={{ color: theme.muted }}>
        {autoScheduled ? 'Studio is preparing the Reel. It will publish once the video is ready and the scheduled time has arrived.' : 'Studio is preparing the video for Instagram.'}
      </Text> : null}
      {item.reel_preparation === 'ready' && organic && publishable && !autoScheduled ? <Text style={{ color: theme.muted }}>Reel ready to schedule.</Text> : null}
      {item.reel_error && item.reel_error !== item.publish_error && item.status !== 'published'
        ? <Text accessibilityRole="alert" style={{ color: theme.text }}>{item.reel_error}</Text> : null}
      {item.publish_state === 'processing' ? <Text style={{ color: theme.muted }}>{retryTime ? `Next check ${retryTime}`
        : item.publish_sent ? `Confirming publication on ${platform}…` : item.media_prepared ? `${platform} is preparing the ${format.toLowerCase()}…`
          : `Uploading to ${platform}…`}</Text> : null}
      {item.publish_error ? <Text accessibilityRole="alert" style={{ color: theme.text }}>{item.publish_error}</Text> : null}
      {item.published_at ? <Text style={{ color: theme.muted }}>{item.status === 'published' ? 'Published' : 'Recorded'} on {dateFormat.format(new Date(item.published_at))}</Text> : null}
      {item.live_url ? <Text selectable style={{ color: theme.accent }}>{item.live_url}</Text> : null}
      {canChoosePromotionMode ? <View style={styles.section}>
        <Text style={{ color: theme.text }}>Choose publishing route</Text>
        <View style={styles.actions}>
          {action(organic ? 'Organic selected' : 'Use organic posting', () => apply({ action: 'set_promotion_mode', promotionMode: 'organic' }), busy || organic || Boolean(form))}
          {action(!organic ? 'Paid promotion selected' : 'Choose paid promotion', () => apply({ action: 'set_promotion_mode', promotionMode: 'paid' }), busy || !organic || Boolean(form))}
        </View>
      </View> : null}
      {publishable && !organic && !hasAd ? <Text style={{ color: theme.muted }}>
        Paid promotion selected. Review the campaign brief to check setup progress.
      </Text> : null}
      {publishable && !organic && !hasAd ? action('Configure paid campaign brief', () => void openPaidBrief(), busy || Boolean(form)) : null}
      {publishable && organic && !item.can_auto_publish && item.platform === 'instagram' ? <Text style={{ color: theme.muted }}>Connect Instagram in Social accounts to schedule automatic posting.</Text> : null}
      {publishable && organic && item.platform === 'facebook' && item.media_type === 'video/mp4' ? <Text style={{ color: theme.muted }}>Facebook automatic posting supports photos. Use Post manually for videos.</Text> : null}
      {publishable && autoScheduled ? <Text style={{ color: theme.muted }}>Cancel the automatic schedule before posting manually.</Text> : null}
      {publishable && item.publish_state === 'failed' && item.publish_sent ? <Text style={{ color: theme.muted }}>Check the published posts on {platform} before posting manually.</Text> : null}
      <View style={styles.actions}>
        {Platform.OS === 'web' && form !== 'link' ? action('Download media', () => void run(() => downloadStudioDestinationMedia(token, item), false)) : null}
        {editable ? action(`Submit ${platform} post for review`,decide,busy||Boolean(form)) : null}
        {reviewable ? action((manualReview ? `Approve for manual posting on ${platform}` : plan.scheduledAt ? `Approve & Schedule on ${platform}` : `Approve & Publish on ${platform}`)+
          (spending?' · Authorize '+budget(plan):''),decide,busy||Boolean(form)||(manualReview&&!!plan.scheduledAt)||(spending&&(!admin||!ordinary))) : null}
        {reviewable ? action('Request changes', () => { setForm('note'); setInput(''); }) : null}
        {publishable && organic && !autoScheduled ? action('Post manually', () => { setForm('link'); setInput(''); setCopied(false); }, busy || Boolean(form)) : null}
        {publishable && organic && item.can_auto_publish && item.reel_preparation !== 'failed' ? action(autoScheduled ? 'Reschedule post' : 'Schedule post', () => {
          setForm('schedule');
          setInput(item.scheduled_at && Date.parse(item.scheduled_at) > Date.now() ? localInput(new Date(item.scheduled_at)) : '');
        }, busy || Boolean(form)) : null}
        {publishable && organic && item.scheduled_at ? action('Cancel schedule', () => apply({ action: 'cancel_schedule' }), busy || Boolean(form)) : null}
      </View>
      {form ? (
        <View style={styles.section}>
          {form === 'link' ? <>
            <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>Publish manually to {studioAccountLabel(item)}</Text>
            {Platform.OS === 'web' ? action('Download approved media', () => void run(() => downloadStudioDestinationMedia(token, item), false)) : null}
            {Platform.OS === 'web' && item.caption && typeof navigator !== 'undefined' && navigator.clipboard ? action(copied ? 'Caption copied' : 'Copy approved caption',
              () => void run(async () => { await navigator.clipboard.writeText(item.caption); setCopied(true); }, false)) : null}
            <Text style={{ color: theme.muted }}>Upload the approved media and caption on {studioPlatformLabels[item.platform]}, then paste the published post link.</Text>
          </> : null}
          {form === 'schedule' ? <>
            <Text style={{ color: theme.muted }}>This will publish as a {format.toLowerCase()} on {platform}.</Text>
            <PostingTimeInput value={input} onChange={setInput} disabled={busy} />
            </> : form === 'paid' ? <>
              <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>Paid campaign planning brief</Text>
              <Text style={{ color: theme.muted }}>This is a planning brief. A selected Meta location and account can be checked, but saving or internal approval does not create or submit an ad and cannot spend money.</Text>
              <CampaignChoice label="Objective" value={paidBrief.objective} choices={objectiveChoices} disabled={busy}
                onChange={(objective) => setPaidBrief({ ...paidBrief, objective })} />
              {paidAccounts.length ? <CampaignChoice label="Meta ad account" value={paidBrief.adAccountId} disabled={busy}
                choices={[{ value: '', label: 'No account (planning only)' }, ...paidAccounts.map((account) => ({
                  value: account.ad_account_id, label: `${account.name}${account.currency ? ` · ${account.currency}` : ''}`,
                }))]} onChange={(adAccountId) => {
                  setPaidBrief({ ...paidBrief, adAccountId }); setSelectedLocation(null); setLocationResults([]);
                }} /> : <Text style={{ color: theme.muted }}>A Meta ad account is needed for verified targeting. You can save a planning brief without one.</Text>}
              <CampaignChoice label="Country" value={paidBrief.countryCode} choices={campaignCountries} searchable disabled={busy}
                onChange={(countryCode) => {
                  if (countryCode === paidBrief.countryCode) return;
                  setPaidBrief({ ...paidBrief, countryCode, areaName: '' });
                  setSelectedLocation(null); setLocationResults([]);
                }} />
              <Text style={{ color: theme.text }}>City or region</Text>
              <TextInput accessibilityLabel="City or region" value={paidBrief.areaName} onChangeText={(areaName) => {
                setPaidBrief({ ...paidBrief, areaName }); setSelectedLocation(null); setLocationResults([]);
              }} editable={!busy} maxLength={120} style={[styles.input, { backgroundColor: theme.page, color: theme.text, borderColor: theme.border }]} />
              {paidBrief.adAccountId ? action('Search Meta target locations', () => void findPaidLocations(),
                busy || !paidBrief.countryCode || paidBrief.areaName.trim().length < 2) : null}
              {locationResults.map((location) => {
                const selected = selectedLocation?.key === location.key && selectedLocation.type === location.type;
                return action(`${selected ? 'Selected · ' : ''}${location.name}${location.region ? ` · ${location.region}` : ''} · ${location.countryName || location.countryCode} (${location.type})`, () => {
                  setSelectedLocation(location);
                  setPaidBrief({ ...paidBrief, areaName: location.name, countryCode: location.countryCode });
                }, busy);
              })}
              {selectedLocation ? <Text accessibilityLiveRegion="polite" style={{ color: theme.text }}>
                Meta target selected: {selectedLocation.name}{selectedLocation.region ? ` · ${selectedLocation.region}` : ''} · {selectedLocation.countryName || selectedLocation.countryCode}.
              </Text> : <Text style={{ color: theme.muted }}>A typed city or region is saved as a planning note. Select a Meta result for verified targeting.</Text>}
              <CampaignChoice label="Planning radius" value={paidBrief.radiusKm} choices={radiusChoices} disabled={busy}
                onChange={(radiusKm) => setPaidBrief({ ...paidBrief, radiusKm })} />
              <CampaignChoice label="Currency" value={paidBrief.currency} choices={currencyChoices} disabled={busy}
                onChange={(currency) => setPaidBrief({ ...paidBrief, currency })} />
              <Text style={{ color: theme.text }}>Total budget ({paidBrief.currency})</Text>
              <TextInput accessibilityLabel="Total budget" value={paidBrief.budget} onChangeText={(budget) => setPaidBrief({ ...paidBrief, budget: budget.replace(/[^0-9.]/g, '').slice(0, 12) })} editable={!busy} keyboardType="decimal-pad" maxLength={12} style={[styles.input, { backgroundColor: theme.page, color: theme.text, borderColor: theme.border }]} />
              <CampaignChoice label="Call to action" value={paidBrief.callToAction} choices={callToActionChoices} disabled={busy}
                onChange={(callToAction) => setPaidBrief({ ...paidBrief, callToAction })} />
              <Text style={{ color: theme.muted }}>Times use your device time zone ({Intl.DateTimeFormat().resolvedOptions().timeZone}).</Text>
              <CampaignTime label="Campaign start" value={paidBrief.startsAt} minimum={localInput(new Date(Date.now() + 60_000))} disabled={busy}
                onChange={(startsAt) => setPaidBrief({ ...paidBrief, startsAt, endsAt: paidBrief.endsAt > startsAt ? paidBrief.endsAt : '' })} />
              <CampaignTime label="Campaign end" value={paidBrief.endsAt} minimum={paidBrief.startsAt || localInput(new Date(Date.now() + 60_000))} disabled={busy}
                onChange={(endsAt) => setPaidBrief({ ...paidBrief, endsAt })} />
              {admin && instagramReel && paidBrief.objective === 'awareness' && paidBrief.adAccountId
                ? action('Use Meta minimum for 24 hours', useMetaMinimum, busy || !paidBrief.startsAt) : null}
              {paidBrief === savedPaidBrief && selectedLocation && (item.platform === 'facebook' || item.platform === 'instagram')
                && paidAccounts.some(({ ad_account_id }) => ad_account_id === paidBrief.adAccountId) ? <View style={styles.field}>
                  {action('Estimate Meta audience', () => void run(async () => {
                    setAudienceEstimate(undefined);
                    const { estimate } = await getStudioPaidAudienceEstimate(token, item.id, item.version);
                    setAudienceEstimate(estimate);
                  }, false))}
                  {audienceEstimate !== undefined ? <Text accessibilityLiveRegion="polite" style={{ color: theme.text }}>
                    {audienceEstimate
                      ? `Meta estimates ${audienceEstimate.lower.toLocaleString()}–${audienceEstimate.upper.toLocaleString()} monthly active people for this audience. Actual reach will vary.`
                      : 'Meta has no audience estimate for these settings.'}
                  </Text> : null}
                </View> : null}
              <View style={[styles.approval, { borderColor: theme.border }]}>
                <Text style={[styles.title, { color: theme.text }]}>Internal budget approval</Text>
                <Text style={{ color: theme.muted }}>This records an internal acknowledgement of the saved plan only. It does not create an ad or authorize a Meta charge.</Text>
                {paidApproval ? <>
                  <Text accessibilityLiveRegion="polite" style={{ color: theme.text }}>
                    Approved for brief version {paidApproval.approved_version} on {dateFormat.format(new Date(paidApproval.approved_at))}.
                  </Text>
                  {admin ? <>
                    <TextInput accessibilityLabel="Reason for revoking budget approval" value={approvalReason}
                      onChangeText={setApprovalReason} editable={!busy} maxLength={500} placeholder="Reason to revoke this approval"
                      placeholderTextColor={theme.muted} style={[styles.input, { backgroundColor: theme.page, color: theme.text, borderColor: theme.border }]} />
                    {action('Revoke internal approval', () => void revokePaidApproval(), busy || approvalReason.trim().length < 5)}
                  </> : null}
                </> : admin && paidBrief === savedPaidBrief && selectedLocation && Date.parse(paidBrief.startsAt.replace(' ', 'T')) > Date.now()
                  && paidAccounts.some(({ ad_account_id }) => ad_account_id === paidBrief.adAccountId) ? <Pressable accessibilityRole="button" disabled={busy}
                  onPress={recordPaidApproval} style={[styles.button, { borderColor: theme.accent, opacity: busy ? 0.5 : 1 }]}>
                  <Text style={{ color: theme.accent }}>Approve exact saved plan and proposed maximum budget</Text>
                </Pressable> : <Text style={{ color: theme.muted }}>An organization admin can approve a saved brief with a verified Meta location, an active ad account and a future start.</Text>}
              </View>
              {admin && pilotPlatform && (pausedBoost || canPrepareBoost) ? <View style={[styles.approval, { borderColor: theme.border }]}>
                <Text style={[styles.title, { color: theme.text }]}>{instagramReel ? 'Instagram Reels ad setup' : 'Facebook boost setup'}</Text>
                {pausedBoost ? <>
                  <Text accessibilityLiveRegion="polite" style={{ color: theme.text }}>
                    {pausedBoost.state === 'created_paused' ? 'Created in Meta. See delivery above.'
                      : pausedBoost.state === 'processing_video' ? 'Video uploaded. Check when Meta finishes processing it to create the paused ad.'
                      : pausedBoost.state === 'needs_review' ? 'Setup did not finish. Check the Meta ad account before creating another ad.'
                        : 'Setup is in progress or awaiting reconciliation.'}
                  </Text>
                  <Text selectable style={{ color: theme.muted }}>Setup reference {pausedBoost.id} · Meta account {pausedBoost.ad_account_id}</Text>
                  {pausedBoost.campaign_id ? <Text selectable style={{ color: theme.muted }}>Campaign ID {pausedBoost.campaign_id}</Text> : null}
                  {pausedBoost.state === 'processing_video' ? action('Check video and create paused ad', () => prepareInstagramAd(true), busy || !canPrepareBoost)
                    : pausedBoost.state !== 'created_paused' ? action('Refresh setup status', () => void run(refreshPausedBoost, false)) : null}
                </> : <>
                  {instagramReel ? <>
                    <Text style={{ color: theme.muted }}>Uses the approved MP4 and caption for a 24-hour Instagram Reels Awareness test without a call-to-action button.</Text>
                    {facebookPages.length ? <CampaignChoice label="Linked Facebook Page" value={pageAccountId} disabled={busy}
                      choices={facebookPages.map(({ id, display_name }) => ({ value: id, label: display_name }))}
                      onChange={setPageAccountId} /> : <Text style={{ color: theme.muted }}>Connect the linked Facebook Page in Social accounts first.</Text>}
                  </> : <>
                  <Text style={{ color: theme.muted }}>Use a published post from the connected Facebook Page. The ad uses the post’s existing creative and call to action.</Text>
                  <TextInput accessibilityLabel="Facebook Page post ID" value={storyId} onChangeText={setStoryId}
                    editable={!busy} maxLength={81} placeholder="PageID_PostID" placeholderTextColor={theme.muted}
                    style={[styles.input, { backgroundColor: theme.page, color: theme.text, borderColor: theme.border }]} />
                  </>}
                  <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: ordinaryAd, disabled: busy }}
                    disabled={busy} onPress={() => setOrdinaryAd(!ordinaryAd)} style={[styles.button, { borderColor: theme.border }]}>
                    <Text style={{ color: theme.text }}>{ordinaryAd ? '✓ ' : ''}This ad is outside Meta’s Special Ad Categories.</Text>
                  </Pressable>
                  {instagramReel ? action('Upload video for paused ad', () => prepareInstagramAd(), busy || !ordinaryAd || !pageAccountId)
                    : action('Create paused boost in Meta', preparePausedBoost, busy || !ordinaryAd || !/^\d{1,40}_\d{1,40}$/.test(storyId.trim()))}
                </>}
              </View> : null}
          </> : <>
            <Text style={{ color: theme.text }}>{inputLabel}</Text>
            <TextInput accessibilityLabel={inputLabel}
              value={input} onChangeText={setInput} editable={!busy} multiline={form === 'caption' || form === 'note'}
              maxLength={form === 'caption' ? 2200 : form === 'note' ? 1000 : 2048}
              autoCapitalize={form === 'link' ? 'none' : 'sentences'}
              style={[styles.input, { backgroundColor: theme.page, color: theme.text, borderColor: theme.border }, form === 'caption' && { textAlign: item.caption_align }]} />
          </>}
          <View style={styles.actions}>
            {action(form === 'schedule' ? 'Confirm schedule' : form === 'paid' ? 'Save planning brief' : form === 'link' ? 'Save published link' : 'Save', () => form === 'schedule' ? saveSchedule() : form === 'paid' ? void savePaidBrief().catch((cause: unknown) => setMessage(cause instanceof Error ? cause.message : 'Unable to save paid brief.')) : apply(form === 'caption' ? { action: 'edit', caption: input }
              : form === 'note' ? { action: 'request_changes', note: input }
                : { action: 'publish_manually', liveUrl: input }), busy || (form !== 'caption' && form !== 'paid' && !input.trim()))}
            {action('Cancel', () => setForm(undefined))}
          </View>
        </View>
      ) : null}
      {message ? <Text accessibilityRole="alert" style={{ color: theme.text }}>{message}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  hidden: { display: 'none' },
  section: { gap: 10, minWidth: 0 },
  field: { gap: 6, minWidth: 0 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  card: { borderWidth: 1, borderRadius: 12, padding: 14, gap: 10 },
  title: { fontSize: 16, fontWeight: '700' },
  button: { alignSelf: 'flex-start', maxWidth: '100%', borderWidth: 1, borderColor: 'transparent', borderRadius: 8, minHeight: 44, paddingHorizontal: 10, justifyContent: 'center' },
  input: { borderWidth: 1, borderRadius: 8, padding: 10, minHeight: 44, minWidth: 0, fontSize: 16 },
  choice: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  choiceLabel: { flex: 1, minWidth: 0 },
  pickerOverlay: { flex: 1, padding: 16, backgroundColor: '#0008', justifyContent: 'center', alignItems: 'center' },
  picker: { width: '100%', maxWidth: 440, maxHeight: '85%', minHeight: 0, borderWidth: 1, borderRadius: 12, padding: 14, gap: 10 },
  choiceList: { flexGrow: 0, flexShrink: 1, maxHeight: 300 },
  choiceOption: { minHeight: 44, paddingHorizontal: 8, justifyContent: 'center', borderBottomWidth: StyleSheet.hairlineWidth },
  approval: { borderWidth: 1, borderRadius: 8, padding: 12, gap: 8 },
});

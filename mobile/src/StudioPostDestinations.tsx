import { useEffect, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import {
  downloadStudioDestinationMedia, getStudioPostDestinations, getStudioSocialAccounts, studioPlatformLabels, updateStudioPostDestination,
  type StudioAccountRole, type StudioDestinationAction, type StudioPostDestination, type StudioSocialAccount,
} from './api';
import { useTheme } from './theme';

const labels = {
  draft: 'Draft', in_review: 'In review', changes_requested: 'Changes requested',
  approved: 'Approved', published_manually: 'Published manually',
};

const views = ['All versions', 'Ready to publish', 'Content calendar', 'Publication history'] as const;

function localInput(date: Date) {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16).replace('T', ' ');
}

export default function StudioPostDestinations({ token, userId, admin, revision, timezone }: {
  token: string; userId: string; admin: boolean; revision: number; timezone: string;
}) {
  const { theme } = useTheme();
  const [items, setItems] = useState<StudioPostDestination[]>([]);
  const [accounts, setAccounts] = useState<StudioSocialAccount[]>([]);
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [view, setView] = useState<typeof views[number]>('All versions');
  const [accountId, setAccountId] = useState('');
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    Promise.all([getStudioPostDestinations(token), getStudioSocialAccounts(token)])
      .then(([posts, social]) => {
        if (active) { setItems(posts.destinations); setAccounts(social.accounts); }
      }).catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : 'Unable to load destination versions.');
      }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [token, revision, refresh]);

  let dateFormat: Intl.DateTimeFormat;
  const dateOptions = { dateStyle: 'medium', timeStyle: 'short' } as const;
  try {
    dateFormat = new Intl.DateTimeFormat(undefined, { ...dateOptions, timeZone: timezone });
  } catch {
    dateFormat = new Intl.DateTimeFormat(undefined, dateOptions);
  }
  const visible = items.filter((item) => {
    if (accountId && item.account_id !== accountId) return false;
    if (view === 'Ready to publish') return item.status === 'approved' && !item.scheduled_at;
    if (view === 'Content calendar') return item.status === 'approved' && Boolean(item.scheduled_at);
    if (view === 'Publication history') return item.status === 'published_manually';
    return true;
  });
  if (view === 'Content calendar') visible.sort((a, b) => Date.parse(a.scheduled_at!) - Date.parse(b.scheduled_at!));
  if (view === 'Publication history') visible.sort((a, b) => Date.parse(b.published_at!) - Date.parse(a.published_at!));

  return (
    <View style={styles.section}>
      <Text accessibilityRole="header" style={[styles.title, { color: theme.headerText }]}>Destination versions</Text>
      <View style={styles.actions}>
        {views.map((label) => (
          <Pressable key={label} accessibilityRole="button" accessibilityState={{ selected: view === label }}
            style={[styles.button, { borderColor: view === label ? theme.accent : theme.border }]} onPress={() => setView(label)}>
            <Text style={{ color: theme.accent }}>{label}</Text>
          </Pressable>
        ))}
      </View>
      {accounts.length > 1 ? (
        <View style={styles.actions}>
          {[{ id: '', label: 'All accounts' }, ...accounts.map((account) => ({
            id: account.id, label: `${studioPlatformLabels[account.platform]} · @${account.handle}`,
          }))].map(({ id, label }) => (
            <Pressable key={id} accessibilityRole="button" accessibilityState={{ selected: accountId === id }}
              style={[styles.button, { borderColor: accountId === id ? theme.accent : theme.border }]} onPress={() => setAccountId(id)}>
              <Text style={{ color: theme.accent }}>{label}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      {view === 'Content calendar' ? <Text style={{ color: theme.muted }}>Posting times in {dateFormat.resolvedOptions().timeZone}</Text> : null}
      <Pressable accessibilityRole="button" disabled={loading} onPress={() => setRefresh((value) => value + 1)} style={styles.button}>
        <Text style={{ color: theme.accent }}>Refresh destinations</Text>
      </Pressable>
      {error ? <Text accessibilityRole="alert" style={{ color: theme.text }}>{error}</Text> : null}
      {loading ? <Text style={{ color: theme.muted }}>Loading destinations…</Text> : null}
      {!visible.length && !loading && !error ? <Text style={{ color: theme.muted }}>No destinations in this view.</Text> : null}
      {visible.map((item) => (
        <DestinationCard key={`${item.id}:${item.version}`} item={item} token={token} dateFormat={dateFormat}
          can={(role) => admin || Boolean(accounts.find(({ id }) => id === item.account_id)?.grants.some((grant) => grant.userId === userId && grant.role === role))}
          onUpdated={() => setRefresh((value) => value + 1)} />
      ))}
    </View>
  );
}

function DestinationCard({ item, token, can, onUpdated, dateFormat }: {
  item: StudioPostDestination; token: string; can: (role: StudioAccountRole) => boolean; onUpdated: () => void;
  dateFormat: Intl.DateTimeFormat;
}) {
  const { theme } = useTheme();
  const [input, setInput] = useState('');
  const [form, setForm] = useState<'caption' | 'note' | 'link' | 'schedule'>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const editable = can('editor') && ['draft', 'changes_requested'].includes(item.status);
  const reviewable = can('approver') && item.status === 'in_review';
  const publishable = can('publisher') && item.status === 'approved';

  async function run(action: () => Promise<unknown>, update = true) {
    if (busy) return;
    setBusy(true);
    setMessage('');
    try {
      await action();
      if (update) onUpdated();
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : 'Unable to update this destination.');
    } finally {
      setBusy(false);
    }
  }

  const apply = (action: StudioDestinationAction) => void run(() => updateStudioPostDestination(token, item, action));
  function saveSchedule() {
    const value = input.trim();
    const date = new Date(value.replace(' ', 'T'));
    if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(value) || !Number.isFinite(date.getTime())
        || localInput(date) !== value || date.getTime() <= Date.now()) {
      setMessage('Enter a valid future time in YYYY-MM-DD HH:mm format.');
      return;
    }
    apply({ action: 'schedule', scheduledAt: date.toISOString() });
  }
  const inputLabel = form === 'caption' ? 'Destination caption'
    : form === 'note' ? 'Review note' : form === 'schedule' ? 'Posting time (YYYY-MM-DD HH:mm)' : 'Live post URL';
  const action = (label: string, onPress: () => void, disabled = busy) => (
    <Pressable accessibilityRole="button" disabled={disabled} style={[styles.button, { borderColor: theme.border, opacity: disabled ? 0.5 : 1 }]} onPress={onPress}>
      <Text style={{ color: theme.accent }}>{label}</Text>
    </Pressable>
  );

  return (
    <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      <Text style={[styles.title, { color: theme.headerText }]}>{item.display_name} · {labels[item.status]}</Text>
      <Text style={{ color: theme.muted }}>{studioPlatformLabels[item.platform]} · @{item.handle} · {item.media_name}</Text>
      <Text selectable style={{ color: theme.text }}>{item.caption || 'No caption'}</Text>
      {item.review_note ? <Text selectable style={{ color: theme.muted }}>Review note: {item.review_note}</Text> : null}
      {item.scheduled_at ? <Text style={{ color: theme.muted }}>Planned for {dateFormat.format(new Date(item.scheduled_at))}</Text> : null}
      {item.published_at ? <Text style={{ color: theme.muted }}>Recorded on {dateFormat.format(new Date(item.published_at))}</Text> : null}
      {item.live_url ? <Text selectable style={{ color: theme.accent }}>{item.live_url}</Text> : null}
      {publishable ? <Text style={{ color: theme.muted }}>Use the caption and media to post on this account, then record the live link here.</Text> : null}
      <View style={styles.actions}>
        {Platform.OS === 'web' ? action('Download media', () => void run(() => downloadStudioDestinationMedia(token, item), false)) : null}
        {editable ? action('Edit caption', () => { setForm('caption'); setInput(item.caption); }) : null}
        {editable ? action('Submit destination', () => apply({ action: 'submit' }), busy || Boolean(form)) : null}
        {reviewable ? action('Approve destination', () => apply({ action: 'approve' }), busy || Boolean(form)) : null}
        {reviewable ? action('Request changes', () => { setForm('note'); setInput(''); }) : null}
        {publishable ? action(item.scheduled_at ? 'Reschedule' : 'Schedule manual posting', () => {
          setForm('schedule');
          setInput(item.scheduled_at ? localInput(new Date(item.scheduled_at)) : '');
        }) : null}
        {publishable && item.scheduled_at ? action('Cancel schedule', () => apply({ action: 'cancel_schedule' }), busy || Boolean(form)) : null}
        {publishable ? action('Record manual publication', () => { setForm('link'); setInput(''); }) : null}
      </View>
      {form ? (
        <View style={styles.section}>
          <Text style={{ color: theme.text }}>{inputLabel}</Text>
          {form === 'schedule' ? <Text style={{ color: theme.muted }}>Enter the time in your device time zone ({Intl.DateTimeFormat().resolvedOptions().timeZone}).</Text> : null}
          <TextInput accessibilityLabel={inputLabel}
            value={input} onChangeText={setInput} editable={!busy} multiline={form === 'caption' || form === 'note'}
            maxLength={form === 'caption' ? 2200 : form === 'note' ? 1000 : form === 'schedule' ? 16 : 2048}
            autoCapitalize={form === 'link' || form === 'schedule' ? 'none' : 'sentences'}
            style={[styles.input, { backgroundColor: theme.page, color: theme.text, borderColor: theme.border }]} />
          <View style={styles.actions}>
            {action('Save', () => form === 'schedule' ? saveSchedule() : apply(form === 'caption' ? { action: 'edit', caption: input }
              : form === 'note' ? { action: 'request_changes', note: input }
                : { action: 'publish_manually', liveUrl: input }), busy || (form !== 'caption' && !input.trim()))}
            {action('Cancel', () => setForm(undefined))}
          </View>
        </View>
      ) : null}
      {message ? <Text accessibilityRole="alert" style={{ color: theme.text }}>{message}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 10 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  card: { borderWidth: 1, borderRadius: 12, padding: 14, gap: 10 },
  title: { fontSize: 16, fontWeight: '700' },
  button: { alignSelf: 'flex-start', borderWidth: 1, borderColor: 'transparent', borderRadius: 8, minHeight: 44, paddingHorizontal: 10, justifyContent: 'center' },
  input: { borderWidth: 1, borderRadius: 8, padding: 10, minHeight: 44 },
});

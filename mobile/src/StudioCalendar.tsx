import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { StudioPostDestination } from './api';
import { useTheme } from './theme';

const dayMs = 86_400_000;
const modes = ['Agenda', 'Week', 'Month'] as const;
type Mode = typeof modes[number];
type Entry = { item: StudioPostDestination; date: Date };

function dateKey(date: Date, timezone: string) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

function dayDate(key: string) {
  return new Date(`${key}T00:00:00Z`);
}

function daysAfter(date: Date, offset: number) {
  return new Date(date.getTime() + offset * dayMs);
}

function monday(date: Date) {
  return daysAfter(date, -((date.getUTCDay() + 6) % 7));
}

const dayHeading = new Intl.DateTimeFormat(undefined, { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' });
const monthHeading = new Intl.DateTimeFormat(undefined, { timeZone: 'UTC', month: 'long', year: 'numeric' });

export default function StudioCalendar({ items, timezone, onOpen }: {
  items: StudioPostDestination[]; timezone: string; onOpen: (id: string) => void;
}) {
  const { theme } = useTheme();
  const todayKey = dateKey(new Date(), timezone);
  const [mode, setMode] = useState<Mode>('Agenda');
  const [anchor, setAnchor] = useState(todayKey);
  const [selected, setSelected] = useState(todayKey);
  const [status, setStatus] = useState<'All' | 'Scheduled' | 'Published'>('All');
  const anchorDate = dayDate(anchor);
  const monthStart = new Date(Date.UTC(anchorDate.getUTCFullYear(), anchorDate.getUTCMonth(), 1));
  const nextMonth = new Date(Date.UTC(anchorDate.getUTCFullYear(), anchorDate.getUTCMonth() + 1, 1));
  const first = mode === 'Month' ? monday(monthStart) : monday(anchorDate);
  const length = mode === 'Month' ? Math.ceil((nextMonth.getTime() - first.getTime()) / dayMs / 7) * 7 : 7;
  const timeFormat = new Intl.DateTimeFormat(undefined, { timeZone: timezone, timeStyle: 'short' });
  const byDay = new Map<string, Entry[]>();

  for (const item of items) {
    const published = item.status === 'published_manually' || item.status === 'published';
    if (published ? status === 'Scheduled' : status === 'Published') continue;
    const timestamp = published ? item.published_at : item.status === 'approved' ? item.scheduled_at : null;
    if (!timestamp) continue;
    const date = new Date(timestamp);
    const key = dateKey(date, timezone);
    const entry = { item, date };
    const existing = byDay.get(key);
    if (existing) existing.push(entry);
    else byDay.set(key, [entry]);
  }
  for (const entries of byDay.values()) entries.sort((a, b) => a.date.getTime() - b.date.getTime());

  function move(direction: number) {
    const next = mode === 'Month'
      ? new Date(Date.UTC(anchorDate.getUTCFullYear(), anchorDate.getUTCMonth() + direction, 1))
      : daysAfter(anchorDate, direction * 7);
    const key = dateKey(next, 'UTC');
    setAnchor(key);
    setSelected(key);
  }

  function button(label: string, onPress: () => void, active = false) {
    return <Pressable key={label} accessibilityRole="button" accessibilityState={{ selected: active }} onPress={onPress}
      style={[styles.button, { borderColor: active ? theme.accent : theme.border, backgroundColor: active ? theme.surfaceAlt : theme.surface }]}>
      <Text style={{ color: theme.accent }}>{label}</Text>
    </Pressable>;
  }

  function dayEntries(key: string) {
    const entries = byDay.get(key) ?? [];
    return <View key={key} style={[styles.dayGroup, { borderColor: theme.border, backgroundColor: theme.surface }]}>
      <Text style={[styles.dayTitle, { color: theme.headerText }]}>{dayHeading.format(dayDate(key))}</Text>
      {entries.length ? entries.map(({ item, date }) => (
        <Pressable key={item.id} accessibilityRole="button" onPress={() => onOpen(item.id)} style={[styles.event, { borderColor: theme.border }]}>
          <Text numberOfLines={2} style={[styles.dayTitle, { color: theme.text }]}>{item.source_caption || item.caption || item.media_name}</Text>
          <Text style={{ color: theme.muted }}>{timeFormat.format(date)} · @{item.handle} · {item.status === 'approved' ? 'Scheduled' : 'Published manually'}</Text>
        </Pressable>
      )) : <Text style={{ color: theme.muted }}>No posts for this day.</Text>}
    </View>;
  }

  const days = Array.from({ length }, (_, index) => daysAfter(first, index));
  const agendaKeys = days.map((date) => dateKey(date, 'UTC')).filter((key) => byDay.has(key));
  return <View style={styles.section}>
    <View style={styles.controls}>
      {modes.map((item) => button(item, () => { setMode(item); setSelected(anchor); }, mode === item))}
    </View>
    <View style={styles.controls}>
      {button('Previous period', () => move(-1))}
      {button('Today', () => { setAnchor(todayKey); setSelected(todayKey); })}
      {button('Next period', () => move(1))}
    </View>
    <Text accessibilityRole="header" style={[styles.dayTitle, { color: theme.headerText }]}>
      {mode === 'Month' ? monthHeading.format(monthStart) : `${dayHeading.format(first)} – ${dayHeading.format(daysAfter(first, 6))}`}
    </Text>
    <Text style={{ color: theme.muted }}>Posting times in {timezone}</Text>
    <View style={styles.controls}>
      {(['All', 'Scheduled', 'Published'] as const).map((item) => button(item, () => setStatus(item), status === item))}
    </View>
    {mode === 'Agenda' ? agendaKeys.length ? agendaKeys.map(dayEntries)
      : <Text style={{ color: theme.muted }}>No posts in this period.</Text> : <>
      <View style={[styles.grid, { borderColor: theme.border }]}>
        {days.slice(0, 7).map((date) => <View key={date.toISOString()} style={styles.day}>
          <Text style={{ color: theme.muted }}>{date.toLocaleDateString(undefined, { weekday: 'short', timeZone: 'UTC' })}</Text>
        </View>)}
        {days.map((date) => {
          const key = dateKey(date, 'UTC');
          const count = byDay.get(key)?.length ?? 0;
          return <Pressable key={key} accessibilityRole="button" accessibilityLabel={`${dayHeading.format(date)}, ${count} posts`}
            accessibilityState={{ selected: selected === key }} onPress={() => setSelected(key)}
            style={[styles.day, styles.dateCell, { borderColor: theme.border, backgroundColor: selected === key ? theme.surfaceAlt : theme.surface }]}>
            <Text style={{ color: mode === 'Month' && date.getUTCMonth() !== anchorDate.getUTCMonth() ? theme.muted : theme.text }}>{date.getUTCDate()}</Text>
            {count ? <Text style={{ color: theme.accent, fontSize: 11 }}>{count}</Text> : null}
          </Pressable>;
        })}
      </View>
      {dayEntries(selected)}
    </>}
  </View>;
}

const styles = StyleSheet.create({
  section: { gap: 12 },
  controls: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  button: { minHeight: 44, justifyContent: 'center', borderWidth: 1, borderRadius: 8, paddingHorizontal: 10 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', borderWidth: 1, borderRadius: 10, overflow: 'hidden' },
  day: { width: '14.28%', minHeight: 36, alignItems: 'center', justifyContent: 'center' },
  dateCell: { minHeight: 50, borderTopWidth: StyleSheet.hairlineWidth, gap: 2 },
  dayGroup: { borderWidth: 1, borderRadius: 12, padding: 12, gap: 8 },
  dayTitle: { fontSize: 15, fontWeight: '600' },
  event: { borderTopWidth: StyleSheet.hairlineWidth, minHeight: 50, paddingVertical: 8, gap: 4 },
});

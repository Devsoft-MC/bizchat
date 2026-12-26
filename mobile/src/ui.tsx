import { LinearGradient } from 'expo-linear-gradient';
import { Moon, Sun, type LucideIcon } from 'lucide-react-native';
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { useTheme } from './theme';

// Loaded in App.tsx. Until then the platform font is used.
export const fonts = {
  heading: 'PlusJakartaSans_700Bold', body: 'Inter_400Regular', medium: 'Inter_500Medium', semibold: 'Inter_600SemiBold',
} as const;

export const brand = {
  navy: '#0B1120', navySurface: '#111827', navyLine: '#1E293B', navyText: '#F8FAFC', navyMuted: '#94A3B8',
  royal: '#2563EB', violet: '#7C3AED', mint: '#5EEAD4',
} as const;
const gradient = [brand.royal, brand.violet] as const;

export type Tone = 'blue' | 'violet' | 'teal' | 'red' | 'amber' | 'neutral';

export function useTone(tone: Tone) {
  const { theme } = useTheme();
  const light = {
    blue: ['#1D4ED8', '#EFF6FF'], violet: ['#6D28D9', '#F5F3FF'], teal: ['#0F766E', '#CCFBF1'],
    red: ['#B91C1C', '#FEE2E2'], amber: ['#92400E', '#FEF3C7'],
  } as const;
  const dark = {
    blue: ['#93C5FD', '#1E3A8A66'], violet: ['#C4B5FD', '#4C1D9566'], teal: ['#5EEAD4', '#134E4A80'],
    red: ['#FCA5A5', '#7F1D1D80'], amber: ['#FCD34D', '#78350F80'],
  } as const;
  if (tone === 'neutral') return { color: theme.text, soft: theme.surfaceAlt };
  const [color, soft] = (theme.id === 'dark' ? dark : light)[tone];
  return { color, soft };
}

export function initialsOf(name?: string | null) {
  return (name || '').split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || 'N';
}

export function Logo({ size = 34 }: { size?: number }) {
  return <Image accessibilityIgnoresInvertColors source={require('../assets/icon.png')} style={{ width: size, height: size, borderRadius: size * 0.26 }} />;
}

export function GradientButton({ label, icon: Icon, onPress, loading = false, disabled = false, style }: {
  label: string; icon?: LucideIcon; onPress: () => void; loading?: boolean; disabled?: boolean; style?: StyleProp<ViewStyle>;
}) {
  const blocked = loading || disabled;
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: blocked, busy: loading }}
    disabled={blocked} onPress={onPress} style={({ pressed }) => [{ opacity: blocked ? 0.6 : pressed ? 0.85 : 1 }, style]}>
    <LinearGradient colors={gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.button}>
      {loading ? <ActivityIndicator color="#FFFFFF" /> : <>
        {Icon ? <Icon size={17} color="#FFFFFF" /> : null}
        <Text style={styles.buttonText}>{label}</Text>
      </>}
    </LinearGradient>
  </Pressable>;
}

export function SoftButton({ label, accessibilityLabel, icon: Icon, tone, onPress, disabled = false, style }: {
  label: string; accessibilityLabel?: string; icon?: LucideIcon; tone?: Tone; onPress: () => void; disabled?: boolean; style?: StyleProp<ViewStyle>;
}) {
  const { theme } = useTheme();
  const { color, soft } = useTone(tone ?? 'neutral');
  return <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? label} disabled={disabled} onPress={onPress}
    style={({ pressed }) => [styles.softButton, {
      backgroundColor: tone ? soft : theme.surface, borderColor: tone ? soft : theme.border, opacity: disabled ? 0.5 : pressed ? 0.7 : 1,
    }, style]}>
    {Icon ? <Icon size={16} color={color} /> : null}
    <Text style={[styles.softText, { color }]}>{label}</Text>
  </Pressable>;
}

export function Badge({ label, tone }: { label: string; tone: Tone }) {
  const { color, soft } = useTone(tone);
  return <View style={[styles.badge, { backgroundColor: soft }]}><Text style={[styles.badgeText, { color }]}>{label}</Text></View>;
}

export function Initials({ name, tone = 'blue', size = 40 }: { name?: string | null; tone?: Tone; size?: number }) {
  const { color, soft } = useTone(tone);
  return <View style={{ width: size, height: size, borderRadius: size * 0.28, backgroundColor: soft, alignItems: 'center', justifyContent: 'center' }}>
    <Text style={{ color, fontFamily: fonts.semibold, fontSize: size * 0.36 }}>{initialsOf(name)}</Text>
  </View>;
}

export function Panel({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  const { theme } = useTheme();
  return <View style={[styles.panel, { backgroundColor: theme.surface, borderColor: theme.border }, style]}>{children}</View>;
}

export function PanelHeader({ title, action, onAction, right }: { title: string; action?: string; onAction?: () => void; right?: React.ReactNode }) {
  const { theme } = useTheme();
  return <View style={styles.panelHeader}>
    <Text accessibilityRole="header" style={[styles.panelTitle, { color: theme.text }]}>{title}</Text>
    {action && onAction ? <Pressable accessibilityRole="button" accessibilityLabel={action} onPress={onAction} style={styles.panelAction}>
      <Text style={{ color: theme.accent, fontFamily: fonts.medium, fontSize: 13 }}>{action} →</Text>
    </Pressable> : right}
  </View>;
}

export function StatCard({ label, value, tone, icon: Icon, note, onPress, style }: {
  label: string; value: number | string; tone: Tone; icon?: LucideIcon; note?: string; onPress?: () => void; style?: StyleProp<ViewStyle>;
}) {
  const { theme } = useTheme();
  const { color, soft } = useTone(tone);
  return <Pressable accessibilityRole={onPress ? 'button' : undefined} accessibilityLabel={`${value} ${label}`} disabled={!onPress} onPress={onPress}
    style={({ pressed }) => [styles.stat, { backgroundColor: theme.surface, borderColor: theme.border, opacity: pressed ? 0.8 : 1 }, style]}>
    {Icon ? <View style={styles.statTop}>
      <View style={[styles.statIcon, { backgroundColor: soft }]}><Icon size={18} color={color} /></View>
      {note ? <Text style={[styles.statNote, { color }]}>{note}</Text> : null}
    </View> : null}
    <Text style={[styles.statValue, { color: Icon ? theme.text : color }]}>{value}</Text>
    <Text style={[styles.statLabel, { color: theme.muted }]}>{label}</Text>
  </Pressable>;
}

export function ThemeButton({ onDark = false }: { onDark?: boolean }) {
  const { theme, setTheme } = useTheme();
  const dark = theme.id === 'dark';
  const color = onDark ? brand.navyText : theme.text;
  const Icon = dark ? Sun : Moon;
  return <Pressable accessibilityRole="button" accessibilityLabel={dark ? 'Use light mode' : 'Use dark mode'} onPress={() => setTheme(dark ? 'enterprise' : 'dark')}
    style={({ pressed }) => [styles.themeButton, { borderColor: onDark ? brand.navyLine : theme.border, backgroundColor: onDark ? brand.navySurface : theme.surface, opacity: pressed ? 0.7 : 1 }]}>
    <Icon size={18} color={color} />
  </Pressable>;
}

const styles = StyleSheet.create({
  button: { minHeight: 46, borderRadius: 10, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  buttonText: { color: '#FFFFFF', fontFamily: fonts.semibold, fontSize: 14 },
  softButton: { minHeight: 44, borderRadius: 9, borderWidth: 1, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 },
  softText: { fontFamily: fonts.medium, fontSize: 13 },
  badge: { borderRadius: 20, paddingHorizontal: 9, paddingVertical: 3, alignSelf: 'center' },
  badgeText: { fontFamily: fonts.medium, fontSize: 12 },
  panel: { borderWidth: 1, borderRadius: 14, padding: 16, shadowColor: '#0F172A', shadowOpacity: 0.05, shadowRadius: 10, shadowOffset: { width: 0, height: 3 } },
  panelHeader: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  panelTitle: { fontFamily: fonts.heading, fontSize: 17, flexShrink: 1 },
  panelAction: { minHeight: 44, justifyContent: 'center' },
  stat: { borderWidth: 1, borderRadius: 14, padding: 16, flexGrow: 1, flexBasis: 150, shadowColor: '#0F172A', shadowOpacity: 0.05, shadowRadius: 10, shadowOffset: { width: 0, height: 3 } },
  statTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6, marginBottom: 10 },
  statIcon: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  statNote: { fontFamily: fonts.medium, fontSize: 12 },
  statValue: { fontFamily: fonts.heading, fontSize: 25, lineHeight: 32 },
  statLabel: { fontFamily: fonts.medium, fontSize: 13, marginTop: 3 },
  themeButton: { width: 44, height: 44, borderRadius: 10, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
});

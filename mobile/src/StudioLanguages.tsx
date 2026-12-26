import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from './theme';

export default function StudioLanguages({ options, value, onChange, disabled }: {
  options: Record<string, string>;
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
}) {
  const { theme } = useTheme();
  return <View accessibilityRole="radiogroup" accessibilityLabel="Target language" style={styles.picker}>
    <Text style={{ color: theme.text, width: '100%' }}>Target language</Text>
    {Object.entries(options).map(([id, label]) => (
      <Pressable key={id} accessibilityRole="radio" accessibilityState={{ checked: id === value, disabled }} disabled={disabled}
        onPress={() => onChange(id)} style={[styles.option, { borderColor: id === value ? theme.accent : theme.border, backgroundColor: id === value ? theme.accent : theme.surface }]}>
        <Text style={{ color: id === value ? theme.onAccent : theme.text }}>{label}</Text>
      </Pressable>
    ))}
  </View>;
}

const styles = StyleSheet.create({
  picker: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  option: { paddingHorizontal: 10, minHeight: 38, justifyContent: 'center', borderWidth: 1, borderRadius: 8 },
});

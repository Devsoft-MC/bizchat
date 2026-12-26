import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { getDepartments, saveDepartment } from './api';
import { useTheme } from './theme';
import type { Department } from './types';

export default function DepartmentManagement({ token, onChange }: { token: string; onChange: () => void }) {
  const { theme } = useTheme();
  const [departments, setDepartments] = useState<Department[]>([]);
  const [editing, setEditing] = useState<Department | 'new' | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState<Department['status']>('active');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    setError('');
    setLoading(true);
    getDepartments(token).then((items) => { if (active) setDepartments(items); })
      .catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : 'Unable to load departments.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [token, revision]);

  function open(value: Department | 'new') {
    setEditing(value);
    setName(value === 'new' ? '' : value.name);
    setDescription(value === 'new' ? '' : value.description ?? '');
    setStatus(value === 'new' ? 'active' : value.status);
    setError('');
  }

  async function save() {
    if (!editing || saving || name.trim().length < 2) return;
    setSaving(true);
    setError('');
    try {
      const { department } = await saveDepartment(token, {
        name: name.trim(), description: description.trim() || null, status,
      }, editing === 'new' ? undefined : editing.id);
      setDepartments((items) => [...items.filter(({ id }) => id !== department.id), department]
        .sort((a, b) => a.name.localeCompare(b.name)));
      setEditing(null);
      onChange();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to save department.');
    } finally {
      setSaving(false);
    }
  }

  const input = [styles.input, { color: theme.text, backgroundColor: theme.page, borderColor: theme.border }];
  const button = (label: string, action: () => void, disabled = saving) => <Pressable accessibilityRole="button"
    disabled={disabled} onPress={action} style={[styles.button, { borderColor: theme.border, opacity: disabled ? 0.5 : 1 }]}>
    <Text style={{ color: theme.accent }}>{label}</Text>
  </Pressable>;

  return <View style={[styles.section, styles.panel, { backgroundColor: theme.surface, borderColor: theme.border }]}>
    <View style={styles.row}>
      <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>Manage departments</Text>
      {!editing ? button('Add department', () => open('new'), saving || loading) : null}
    </View>
    {error ? <Text accessibilityRole="alert" style={{ color: theme.text }}>{error}</Text> : null}
    {error && !editing ? button('Reload departments', () => setRevision((value) => value + 1)) : null}
    {editing ? <View style={styles.section}>
      <Text style={{ color: theme.text }}>Department name</Text>
      <TextInput accessibilityLabel="Department name" value={name} onChangeText={setName} editable={!saving} maxLength={150} style={input} />
      <Text style={{ color: theme.text }}>Description</Text>
      <TextInput accessibilityLabel="Department description" value={description} onChangeText={setDescription}
        editable={!saving} maxLength={1000} multiline style={input} />
      {editing !== 'new' ? <View style={styles.row}>
        <Text style={{ color: theme.text }}>{status === 'active' ? 'Active' : 'Inactive'}</Text>
        {button(status === 'active' ? 'Make inactive' : 'Make active', () => setStatus(status === 'active' ? 'inactive' : 'active'))}
      </View> : null}
      <View style={styles.row}>
        {button('Cancel department edit', () => { setEditing(null); setError(''); })}
        {button('Save department', () => void save(), saving || name.trim().length < 2)}
      </View>
    </View> : null}
    {loading ? <ActivityIndicator color={theme.accent} /> : null}
    {!loading && !error && !departments.length ? <Text style={{ color: theme.muted }}>No departments yet.</Text> : null}
    {departments.map((item) => <View key={item.id} style={[styles.row, styles.item, { borderColor: theme.border }]}>
      <View style={styles.label}>
        <Text style={[styles.title, { color: theme.text }]}>{item.name}</Text>
        <Text style={{ color: theme.muted }}>{item.status === 'active' ? 'Active' : 'Inactive'}{item.description ? ` · ${item.description}` : ''}</Text>
      </View>
      {button(`Edit ${item.name}`, () => open(item))}
    </View>)}
  </View>;
}

const styles = StyleSheet.create({
  section: { gap: 10 },
  panel: { borderWidth: 1, borderRadius: 12, padding: 14 },
  title: { fontSize: 15, fontWeight: '700' },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  label: { flex: 1, gap: 3, minWidth: 110 },
  item: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 8 },
  button: { borderWidth: 1, borderRadius: 8, minHeight: 44, paddingHorizontal: 10, justifyContent: 'center' },
  input: { minHeight: 44, borderRadius: 8, borderWidth: 1, padding: 10 },
});

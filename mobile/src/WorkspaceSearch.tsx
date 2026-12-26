import { Search } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { getConversations, getDirectoryUsers, getOrCreateDirectConversation, getStudioPosts } from './api';
import { conversationName } from './StudioHome';
import { useTheme } from './theme';
import { fonts } from './ui';

type Result = { key: string; kind: 'Post' | 'Group' | 'Person'; text: string; id: string };

export default function WorkspaceSearch({ token, canReadPosts, onOpenPosts, onOpenConversation }: {
  token: string; canReadPosts: boolean; onOpenPosts: () => void; onOpenConversation: (conversationId: string) => void;
}) {
  const { theme } = useTheme();
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<Result[]>();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const closing = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(closing.current), []);

  async function load() {
    clearTimeout(closing.current);
    setOpen(true);
    setError('');
    const [people, chats, posts] = await Promise.allSettled([
      getDirectoryUsers(token), getConversations(token), canReadPosts ? getStudioPosts(token) : Promise.resolve({ posts: [] }),
    ]);
    setItems([
      ...(people.status === 'fulfilled' ? people.value.map((person) => ({ key: `p${person.id}`, kind: 'Person' as const, id: person.id, text: [person.first_name, person.last_name].filter(Boolean).join(' ') })) : []),
      ...(chats.status === 'fulfilled' ? chats.value.filter((chat) => chat.conversation_type === 'group').map((chat) => ({ key: `c${chat.id}`, kind: 'Group' as const, id: chat.id, text: conversationName(chat) })) : []),
      ...(posts.status === 'fulfilled' ? posts.value.posts.map((post) => ({ key: `s${post.id}`, kind: 'Post' as const, id: post.id, text: post.caption.trim() || post.media_name })) : []),
    ]);
  }

  async function select(result: Result) {
    try {
      if (result.kind === 'Post') onOpenPosts();
      else onOpenConversation(result.kind === 'Group' ? result.id : (await getOrCreateDirectConversation(token, result.id)).id);
      setOpen(false);
      setQuery('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to open the chat.');
    }
  }

  const text = query.trim().toLowerCase();
  const results = text ? items?.filter((item) => item.text.toLowerCase().includes(text)).slice(0, 8) : [];
  return <View style={styles.wrap}>
    <View style={[styles.box, { backgroundColor: theme.page, borderColor: theme.border }]}>
      <Search size={17} color={theme.muted} />
      <TextInput accessibilityLabel="Search posts, groups, and people" placeholder="Search posts, groups, people…" placeholderTextColor={theme.muted} value={query}
        onChangeText={setQuery} onFocus={() => void load()} onBlur={() => { closing.current = setTimeout(() => setOpen(false), 200); }} style={[styles.input, { color: theme.text }]} />
    </View>
    {open && text ? <View style={[styles.menu, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      {error ? <Text accessibilityRole="alert" style={[styles.empty, { color: theme.text }]}>{error}</Text> : null}
      {results?.map((result) => <Pressable key={result.key} accessibilityRole="button" onPress={() => void select(result)} style={({ pressed }) => [styles.result, pressed && { backgroundColor: theme.surfaceAlt }]}>
        <Text numberOfLines={1} style={[styles.text, { color: theme.text }]}>{result.text}</Text>
        <Text style={[styles.kind, { color: theme.muted }]}>{result.kind}</Text>
      </Pressable>)}
      {!results?.length ? <Text style={[styles.empty, { color: theme.muted }]}>{items ? 'No results.' : 'Searching…'}</Text> : null}
    </View> : null}
  </View>;
}

const styles = StyleSheet.create({
  wrap: { flex: 1, maxWidth: 340, zIndex: 20 },
  box: { minHeight: 44, borderWidth: 1, borderRadius: 11, paddingLeft: 13, flexDirection: 'row', alignItems: 'center' },
  input: { flex: 1, minWidth: 0, minHeight: 42, paddingHorizontal: 10, fontFamily: fonts.body, fontSize: 14 },
  menu: { position: 'absolute', top: 50, left: 0, right: 0, borderWidth: 1, borderRadius: 11, paddingVertical: 6, shadowColor: '#0F172A', shadowOpacity: 0.14, shadowRadius: 18, shadowOffset: { width: 0, height: 8 } },
  result: { minHeight: 44, paddingHorizontal: 13, flexDirection: 'row', alignItems: 'center', gap: 10 },
  text: { flex: 1, fontFamily: fonts.medium, fontSize: 14 },
  kind: { fontFamily: fonts.body, fontSize: 12 },
  empty: { padding: 13, fontFamily: fonts.body, fontSize: 13 },
});

import * as DocumentPicker from 'expo-document-picker';
import { createElement, useEffect, useState } from 'react';
import { Image, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import {
  addStudioPostDestination, getStudioPosts, getStudioSocialAccounts, loadStudioMedia, previewStudioTranslation, reviewStudioPost,
  saveStudioPost, studioPlatformLabels, submitStudioPost, type StudioPost, type StudioSocialAccount,
} from './api';
import { useTheme } from './theme';
import StudioClipConversion from './StudioClipConversion';
import StudioLanguages from './StudioLanguages';

const statusLabels = { draft: 'Draft', in_review: 'In review', changes_requested: 'Changes requested', approved: 'Approved' };

export default function StudioPosts({ token, userId, companyAdmin, canEdit, canReview, canTranslate, languages, onDestinationAdded }: {
  token: string;
  userId: string;
  companyAdmin: boolean;
  canEdit: boolean;
  canReview: boolean;
  canTranslate: boolean;
  languages: Record<string, string>;
  onDestinationAdded: () => void;
}) {
  const { theme } = useTheme();
  const [posts, setPosts] = useState<StudioPost[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [editing, setEditing] = useState<StudioPost | 'new' | null>(null);
  const [file, setFile] = useState<File>();
  const [caption, setCaption] = useState('');
  const [translation, setTranslation] = useState('');
  const [target, setTarget] = useState('en');
  const [preview, setPreview] = useState<string | null>(null);
  const [review, setReview] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [pending, setPending] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [targets, setTargets] = useState<StudioSocialAccount[]>([]);
  const [choosing, setChoosing] = useState<string | null>(null);

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    let active = true;
    getStudioPosts(token).then((page) => {
      if (active) { setPosts(page.posts); setHasMore(page.hasMore); }
    }).catch((cause) => {
      if (active) setError(cause instanceof Error ? cause.message : 'Unable to load Studio posts.');
    }).finally(() => { if (active) setPending(false); });
    return () => { active = false; };
  }, [token]);

  async function chooseDestination(post: StudioPost) {
    await run(async () => {
      const { accounts } = await getStudioSocialAccounts(token);
      setTargets(accounts.filter((account) => companyAdmin || account.grants.some((grant) => grant.userId === userId && grant.role === 'editor')));
      setChoosing(post.id);
    });
  }

  async function run(action: () => Promise<void>) {
    if (pending) return;
    setPending(true);
    setError('');
    setNotice('');
    try {
      await action();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to update Studio posts.');
    } finally {
      setPending(false);
    }
  }

  async function loadPage(before?: StudioPost) {
    const page = await getStudioPosts(token, before);
    if (!before) { setReview(null); setPreview(null); }
    setPosts((previous) => before ? [...previous, ...page.posts.filter((post) => !previous.some(({ id }) => id === post.id))] : page.posts);
    setHasMore(page.hasMore);
  }

  function edit(post: StudioPost | 'new' | null) {
    setEditing(post);
    setCaption(post && post !== 'new' ? post.caption : '');
    setFile(undefined);
    setTranslation('');
  }

  function updatePost(post: StudioPost) {
    setPosts((items) => [post, ...items.filter(({ id }) => id !== post.id)]);
  }

  function action(label: string, onPress: () => void, disabled = pending) {
    return <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={onPress} style={[styles.button, { borderColor: theme.border, opacity: disabled ? 0.5 : 1 }]}>
      <Text style={{ color: theme.accent }}>{label}</Text>
    </Pressable>;
  }

  const inputStyle = [styles.input, { color: theme.text, borderColor: theme.border, backgroundColor: theme.page }];
  const card = [styles.card, { backgroundColor: theme.surface, borderColor: theme.border }];
  const targetName = languages[target] || 'English';
  const videoSource = file ? (/\.mp4$/i.test(file.name) ? file : undefined)
    : editing && editing !== 'new' && editing.media_type === 'video/mp4' ? editing.id : undefined;
  if (Platform.OS !== 'web') return <View style={card}><Text style={{ color: theme.text }}>Open Nexochat in a web browser to upload and review Studio posts.</Text></View>;

  return (
    <View style={card}>
      <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>Studio posts</Text>
      <Text style={{ color: theme.muted }}>Create a draft with a photo or video, then add a version for each social account you want to publish to.</Text>
      <View style={styles.actions}>
        {canEdit && !editing ? action('Create post', () => edit('new')) : null}
        {action('Refresh posts', () => void run(() => loadPage()))}
      </View>
      {editing ? (
        <View style={card}>
          <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>{editing === 'new' ? 'Create post' : 'Edit post'}</Text>
          <Text style={{ color: theme.muted }}>{file?.name || (editing !== 'new' ? editing.media_name : 'JPEG, PNG or MP4, up to 25 MB')}</Text>
          {action(file || editing !== 'new' ? 'Replace media' : 'Choose photo or video', () => void run(async () => {
            const selected = await DocumentPicker.getDocumentAsync({ type: ['image/jpeg', 'image/png', 'video/mp4'], multiple: false, base64: false });
            if (selected.canceled) return;
            const chosen = selected.assets[0].file;
            if (!chosen) throw new Error('The selected file could not be read.');
            if (chosen.size > 25 * 1024 * 1024) throw new Error('Choose a file up to 25 MB.');
            setFile(chosen);
          }))}
          <TextInput accessibilityLabel="Post caption" placeholder="Write the shared caption" placeholderTextColor={theme.muted} value={caption} multiline maxLength={2200} editable={!pending} onChangeText={(text) => { setCaption(text); setTranslation(''); }} style={inputStyle} />
          {canTranslate ? <StudioLanguages options={languages} value={target} disabled={pending} onChange={(value) => { setTarget(value); setTranslation(''); }} /> : null}
          {canTranslate && caption.trim() ? action(`Translate caption to ${targetName}`, () => void run(async () => {
            const { results } = await previewStudioTranslation(token, caption, target);
            const result = results.find((item) => item.provider === 'openai' && item.status === 'ok');
            if (result?.status !== 'ok') throw new Error('Translation is unavailable. Try again.');
            setTranslation(result.translation);
          })) : null}
          {translation ? <View style={card}>
            <Text selectable style={{ color: theme.text }}>{translation}</Text>
            {action('Use translated caption', () => { setCaption(translation); setTranslation(''); }, pending || translation.length > 2200)}
          </View> : null}
          {canTranslate ? <StudioClipConversion key={file ? `${file.name}:${file.lastModified}:${file.size}` : 'saved'} token={token}
            videoSource={videoSource} target={target} language={targetName} caption={caption} useCaption={(value) => { setCaption(value); setTranslation(''); }} /> : null}
          <View style={styles.actions}>
            {action(editing === 'new' ? 'Save draft' : 'Save changes', () => void run(async () => {
              const { post } = await saveStudioPost(token, caption, file, editing === 'new' ? undefined : editing.id);
              updatePost(post);
              edit(null);
              setNotice('Draft saved.');
            }), pending || (editing === 'new' && !file))}
            {action('Cancel', () => edit(null))}
          </View>
        </View>
      ) : null}
      {error ? <Text accessibilityRole="alert" style={{ color: theme.text }}>{error}</Text> : null}
      {notice ? <Text accessibilityLiveRegion="polite" style={{ color: theme.text }}>{notice}</Text> : null}
      {!posts.length && !pending && !error ? <Text style={{ color: theme.muted }}>No Studio posts yet.</Text> : null}
      {posts.map((post) => {
        const ownsDraft = canEdit && (companyAdmin || post.created_by === userId);
        const editable = ownsDraft && !post.destination_mode && ['draft', 'changes_requested'].includes(post.status);
        return (
          <View key={post.id} style={card}>
            <Text style={[styles.title, { color: theme.text }]}>{post.media_name} · {post.destination_mode ? 'Source for destination versions' : statusLabels[post.status]}</Text>
            {post.caption ? <Text selectable style={{ color: theme.text }}>{post.caption}</Text> : null}
            {post.review_note ? <Text selectable style={{ color: theme.muted }}>Review note: {post.review_note}</Text> : null}
            {preview === post.id ? <StudioMedia key={post.cursor_time} token={token} post={post} /> : null}
            <View style={styles.actions}>
              {action(preview === post.id ? 'Hide preview' : 'Preview media', () => setPreview(preview === post.id ? null : post.id))}
              {editable ? action('Edit', () => edit(post), pending || Boolean(editing)) : null}
              {ownsDraft && post.status === 'draft' ? action('Add destination', () => void chooseDestination(post), pending || Boolean(editing)) : null}
              {editable ? action('Submit for review', () => void run(async () => {
                updatePost((await submitStudioPost(token, post.id)).post);
                setNotice('Post submitted for review.');
              }), pending || Boolean(editing)) : null}
              {canReview && post.status === 'in_review' && review !== post.id ? action('Review post', () => { setPreview(post.id); setReview(post.id); setNote(''); }) : null}
            </View>
            {choosing === post.id ? (
              <View style={card}>
                <Text style={{ color: theme.muted }}>Choose an account. Adding a destination fixes the shared source media for review.</Text>
                {!targets.length ? <Text style={{ color: theme.muted }}>You have no editable social accounts.</Text> : null}
                {targets.map((account) => (
                  <View key={account.id}>
                    {action(`${studioPlatformLabels[account.platform]} · @${account.handle}`, () => void run(async () => {
                      await addStudioPostDestination(token, post.id, account.id, post.caption);
                      updatePost({ ...post, destination_mode: true });
                      onDestinationAdded();
                      setNotice(`Destination draft added for @${account.handle}.`);
                    }))}
                  </View>
                ))}
                {action('Done', () => setChoosing(null))}
              </View>
            ) : null}
            {review === post.id && post.status === 'in_review' ? <View style={styles.actions}>
              <TextInput accessibilityLabel="Review note" placeholder="What needs to change?" placeholderTextColor={theme.muted} value={note} maxLength={1000} multiline editable={!pending} onChangeText={setNote} style={[inputStyle, { width: '100%' }]} />
              {action('Approve post', () => void run(async () => {
                updatePost((await reviewStudioPost(token, post, 'approved')).post);
                setReview(null);
                setNotice('Post approved.');
              }))}
              {action('Request changes', () => void run(async () => {
                updatePost((await reviewStudioPost(token, post, 'changes_requested', note)).post);
                setReview(null);
                setNotice('Post returned for changes.');
              }), pending || !note.trim())}
              {action('Cancel review', () => setReview(null))}
            </View> : null}
          </View>
        );
      })}
      {hasMore ? action('Load more posts', () => void run(() => loadPage(posts.at(-1)))) : null}
      {pending ? <Text accessibilityLiveRegion="polite" style={{ color: theme.muted }}>Working…</Text> : null}
    </View>
  );
}

function StudioMedia({ token, post }: { token: string; post: StudioPost }) {
  const { theme } = useTheme();
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    let objectUrl: string | undefined;
    loadStudioMedia(token, post.id, controller.signal).then((blob) => {
      if (controller.signal.aborted) return;
      objectUrl = URL.createObjectURL(blob);
      setUrl(objectUrl);
    }).catch(() => { if (!controller.signal.aborted) setError('The media preview could not be loaded.'); });
    return () => { controller.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [post.id, token]);

  if (!url || error) return <Text style={{ color: theme.muted }}>{error || 'Loading media…'}</Text>;
  return post.media_type === 'video/mp4'
    ? createElement('video', { src: url, controls: true, playsInline: true, 'aria-label': post.media_name, style: { width: '100%', maxHeight: 480 }, onError: () => setError('This video could not be played.') })
    : <Image accessibilityLabel={post.media_name} source={{ uri: url }} resizeMode="contain" style={{ width: '100%', height: 300 }} onError={() => setError('This photo could not be opened.')} />;
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 14, padding: 14, gap: 8 },
  title: { fontSize: 16, fontWeight: '600' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  button: { alignSelf: 'flex-start', justifyContent: 'center', minHeight: 44, borderRadius: 10, borderWidth: 1, paddingHorizontal: 12 },
  input: { minHeight: 88, borderWidth: 1, borderRadius: 10, padding: 12, textAlignVertical: 'top' },
});

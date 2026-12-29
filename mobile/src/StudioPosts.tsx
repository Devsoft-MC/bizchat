import StudioPlan, { organicPlan, planProblem } from './StudioPlan';
import type { ReviewPlan } from './api';
import * as DocumentPicker from 'expo-document-picker';
import { createElement, useEffect, useState } from 'react';
import { Image, Platform, Pressable, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { AlignCenter, AlignJustify, AlignLeft, AlignRight, ArrowLeft, Eye, ImagePlus } from 'lucide-react-native';
import {
  addStudioPostDestination, getStudioPosts, getStudioSocialAccounts, loadStudioMedia, previewStudioTranslation, removeStudioDraft, reviewStudioPost,
  saveStudioPost, studioAccountLabel, studioPlatformLabels, type CaptionAlign, type StudioPost, type StudioSocialAccount,
} from './api';
import { useTheme } from './theme';
import StudioClipConversion from './StudioClipConversion';
import StudioLanguages from './StudioLanguages';

export type StudioMediaKind = 'image' | 'video' | 'any';
const mediaKinds = {
  image: { types: ['image/jpeg', 'image/png'], hint: 'JPEG or PNG, up to 25 MB', choose: 'Choose photo' },
  video: { types: ['video/mp4'], hint: 'MP4, up to 25 MB', choose: 'Choose video' },
  any: { types: ['image/jpeg', 'image/png', 'video/mp4'], hint: 'JPEG, PNG or MP4, up to 25 MB', choose: 'Choose photo or video' },
};
const alignments: { value: CaptionAlign; label: string; icon: typeof AlignLeft }[] = [
  { value: 'left', label: 'Align left', icon: AlignLeft }, { value: 'center', label: 'Centre', icon: AlignCenter },
  { value: 'right', label: 'Align right', icon: AlignRight }, { value: 'justify', label: 'Justify', icon: AlignJustify },
];
const statusLabels = { draft: 'Draft', in_review: 'In review', changes_requested: 'Changes requested', approved: 'Approved' };

export default function StudioPosts({ token, userId, companyAdmin, canEdit, canReview, canTranslate, languages, onDestinationAdded, startNew = null, draftsOnly = false, reviewOnly = false }: {
  token: string;
  userId: string;
  companyAdmin: boolean;
  canEdit: boolean;
  canReview: boolean;
  canTranslate: boolean;
  languages: Record<string, string>;
  onDestinationAdded: () => void;
  startNew?: StudioMediaKind | null;
  reviewOnly?: boolean;
  draftsOnly?: boolean;
}) {
  const { theme } = useTheme();
  const wideEditor = useWindowDimensions().width >= 1100;
  const [posts, setPosts] = useState<StudioPost[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [editing, setEditing] = useState<StudioPost | 'new' | null>(startNew && canEdit ? 'new' : null);
  const [mediaKind, setMediaKind] = useState<StudioMediaKind>(startNew ?? 'any');
  const [file, setFile] = useState<File>();
  const [caption, setCaption] = useState('');
  const [align, setAlign] = useState<CaptionAlign>('left');
  const [translation, setTranslation] = useState('');
  const [target, setTarget] = useState('en');
  const [preview, setPreview] = useState<string | null>(null);
  const [review, setReview] = useState<string | null>(null);
  const [confirmRemoval, setConfirmRemoval] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [pending, setPending] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [targets, setTargets] = useState<StudioSocialAccount[]>([]);
  const [choosing, setChoosing] = useState<string | null>(null);
  const [editorAccounts, setEditorAccounts] = useState<StudioSocialAccount[]>([]);
  const [accountError, setAccountError] = useState('');
  const [accountsLoading, setAccountsLoading] = useState(false);
  const [accountRevision, setAccountRevision] = useState(0);
  const [plans,setPlans] = useState<Record<string,ReviewPlan>>({});
  const [selectedAccounts, setSelectedAccounts] = useState<string[]>([]);
  const [customCaptions, setCustomCaptions] = useState<Record<string, string>>({});
  const [activeAccount, setActiveAccount] = useState('');
  const [showEditorPreview, setShowEditorPreview] = useState(false);
  const editorOpen = Boolean(editing);

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    let active = true;
    getStudioPosts(token, undefined, reviewOnly ? undefined : 'create').then((page) => {
      if (active) { setPosts(page.posts); setHasMore(page.hasMore); }
    }).catch((cause) => {
      if (active) setError(cause instanceof Error ? cause.message : 'Unable to load Studio posts.');
    }).finally(() => { if (active) setPending(false); });
    return () => { active = false; };
  }, [token, reviewOnly]);

  useEffect(() => {
    if (!editorOpen || Platform.OS !== 'web') return;
    let active = true;
    setAccountsLoading(true);
    setAccountError('');
    getStudioSocialAccounts(token).then(({ accounts }) => {
      if (active) setEditorAccounts(accounts.filter((account) => companyAdmin
        || account.grants.some((grant) => grant.userId === userId && grant.role === 'editor')));
    }).catch((cause: unknown) => {
      if (active) setAccountError(cause instanceof Error ? cause.message : 'Unable to load social accounts.');
    }).finally(() => { if (active) setAccountsLoading(false); });
    return () => { active = false; };
  }, [editorOpen, companyAdmin, userId, token, accountRevision]);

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
    const page = await getStudioPosts(token, before, reviewOnly ? undefined : 'create');
    if (!before) { setReview(null); setPreview(null); setConfirmRemoval(null); }
    setPosts((previous) => before ? [...previous, ...page.posts.filter((post) => !previous.some(({ id }) => id === post.id))] : page.posts);
    setHasMore(page.hasMore);
  }

  function edit(post: StudioPost | 'new' | null) {
    setEditing(post);
    setConfirmRemoval(null);
    setMediaKind('any');
    setCaption(post && post !== 'new' ? post.caption : '');
    setAlign((post && post !== 'new' && post.caption_align) || 'left');
    setFile(undefined);
    setTranslation('');
    setError('');
    setSelectedAccounts([]);
    setPlans({});
    setCustomCaptions({});
    setActiveAccount('');
    setShowEditorPreview(false);
  }

  function updatePost(post: StudioPost) {
    setPosts((items) => [post, ...items.filter(({ id }) => id !== post.id)]);
  }

  function removeDraft(post: StudioPost) {
    void run(async () => {
      await removeStudioDraft(token, post);
      setPosts((items) => items.filter(({ id }) => id !== post.id));
      setConfirmRemoval(null);
      if (editing !== 'new' && editing?.id === post.id) edit(null);
      if (preview === post.id) setPreview(null);
      if (choosing === post.id) setChoosing(null);
      onDestinationAdded();
      setNotice('Draft removed.');
    });
  }

  function action(label: string, onPress: () => void, disabled = pending, primary = false) {
    return <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={onPress} style={[styles.button, {
      borderColor: primary ? theme.accent : theme.border, backgroundColor: primary ? theme.accent : 'transparent', opacity: disabled ? 0.5 : 1,
    }]}>
      <Text style={{ color: primary ? theme.onAccent : theme.accent }}>{label}</Text>
    </Pressable>;
  }

  const inputStyle = [styles.input, { color: theme.text, borderColor: theme.border, backgroundColor: theme.page }];
  const card = [styles.card, { backgroundColor: theme.surface, borderColor: theme.border }];
  const targetName = languages[target] || 'English';
  const visiblePosts = reviewOnly ? posts.filter((post) => post.status === 'in_review')
    : draftsOnly ? posts.filter(p => p.destination_mode ? p.draft_destinations_only : ['draft','changes_requested'].includes(p.status)) : posts;
  const videoSource = file ? (/\.mp4$/i.test(file.name) ? file : undefined)
    : editing && editing !== 'new' && editing.media_type === 'video/mp4' ? editing.id : undefined;
  if (Platform.OS !== 'web') return <View style={card}><Text style={{ color: theme.text }}>Open Nexochat in a web browser to upload and review Studio posts.</Text></View>;

  if (editing) {
    const draft = editing === 'new' ? undefined : editing;
    const account = editorAccounts.find(({ id }) => id === activeAccount);
    const selected = editorAccounts.filter(({ id }) => selectedAccounts.includes(id));
    const accountNames = selected.map(studioAccountLabel).join(', ');
    const editorCaption = activeAccount ? customCaptions[activeAccount] ?? caption : caption;
    const captionLabel = account ? `Caption for ${studioAccountLabel(account)}` : 'Post caption';
    const mediaName = file?.name || draft?.media_name;
    const cannotSave = pending || !mediaName || Boolean(selectedAccounts.length && (accountsLoading || accountError));
    function changeCaption(value: string) {
      if (activeAccount) setCustomCaptions((items) => ({ ...items, [activeAccount]: value }));
      else setCaption(value);
      setTranslation('');
    }
    function selectAccount(id: string) {
      if (selectedAccounts.includes(id)) {
        setSelectedAccounts(selectedAccounts.filter((value) => value !== id));
        if (activeAccount === id) setActiveAccount('');
      } else {
        setSelectedAccounts([...selectedAccounts, id]);
        setActiveAccount(id);
      }
      setTranslation('');
    }
    function save(submit: boolean) {
      void run(async () => {
        for (const id of selectedAccounts) {
          const problem = planProblem(plans[id] ?? organicPlan, Boolean(videoSource && editorAccounts.find(a=>a.id===id)?.platform==='instagram'));
          if (problem) throw new Error(problem);
        }
        const destinationBatch = selectedAccounts.length ? {
          destinations: selectedAccounts.map((accountId) => ({ accountId, plan: plans[accountId] ?? organicPlan, caption: customCaptions[accountId] ?? caption })),
          submit, version: draft?.cursor_time,
        } : undefined;
        const { post } = await saveStudioPost(token, caption, align, file, draft?.id, destinationBatch);
        updatePost(destinationBatch ? { ...post, draft_destinations_only: !submit } : post);
        edit(null);
        if (destinationBatch) onDestinationAdded();
        setNotice(submit ? `Submitted for review · ${accountNames}` : destinationBatch ? `Drafts saved · ${accountNames}` : 'Draft saved.');
      });
    }
    const mediaPreview = (
      <View style={[card, wideEditor && styles.previewColumn]}>
        <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>
          {account ? `${studioPlatformLabels[account.platform]} preview` : 'Post preview'}
        </Text>
        {account ? <Text style={{ color: theme.muted }}>@{account.handle}</Text> : null}
        {file ? <SelectedStudioMedia key={`${file.name}:${file.lastModified}:${file.size}`} file={file} />
          : draft ? <StudioMedia key={draft.cursor_time} token={token} post={draft} />
            : <View style={[styles.previewPlaceholder, { backgroundColor: theme.surfaceAlt }]}><ImagePlus color={theme.muted} size={28} /><Text style={{ color: theme.muted }}>Choose media to preview it.</Text></View>}
        {editorCaption ? <Text selectable style={[styles.previewCaption, { color: theme.text, textAlign: align }]}>{editorCaption}</Text> : null}
      </View>
    );
    return (
      <View style={styles.editor}>
        <View style={styles.editorHeader}>
          <Pressable accessibilityRole="button" accessibilityLabel="Back to drafts" disabled={pending} onPress={() => edit(null)} style={styles.iconButton}>
            <ArrowLeft size={20} color={theme.accent} />
          </Pressable>
          <View style={styles.editorHeading}>
            <Text accessibilityRole="header" style={[styles.editorTitle, { color: theme.text }]}>{draft ? 'Edit draft' : 'New post'}</Text>
            <Text style={{ color: theme.muted }}>{selectedAccounts.length === 1 ? studioPlatformLabels[selected[0]?.platform] : `${selectedAccounts.length} accounts`}</Text>
          </View>
          {!wideEditor ? <Pressable accessibilityRole="button" accessibilityState={{ expanded: showEditorPreview }}
            accessibilityLabel={showEditorPreview ? 'Hide post preview' : 'Show post preview'} onPress={() => setShowEditorPreview(!showEditorPreview)} style={styles.iconButton}>
            <Eye size={20} color={theme.accent} />
          </Pressable> : null}
        </View>
        {error ? <Text accessibilityRole="alert" style={{ color: theme.text }}>{error}</Text> : null}
        {showEditorPreview && !wideEditor ? mediaPreview : null}
        <View style={wideEditor ? styles.editorColumns : styles.editor}>
          <View style={[styles.editor, wideEditor && styles.editorFields]}>
            <View style={card}>
              <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>Shared media</Text>
              <Text style={{ color: theme.muted }}>{mediaName || mediaKinds[mediaKind].hint}</Text>
              {action(mediaName ? 'Replace media' : mediaKinds[mediaKind].choose, () => void run(async () => {
                const selected = await DocumentPicker.getDocumentAsync({ type: mediaKinds[mediaKind].types, multiple: false, base64: false });
                if (selected.canceled) return;
                const chosen = selected.assets[0].file;
                if (!chosen) throw new Error('The selected file could not be read.');
                if (chosen.size > 25 * 1024 * 1024) throw new Error('Choose a file up to 25 MB.');
                setFile(chosen);
              }))}
            </View>
            <View style={card}>
              <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>Where to post</Text>
              {accountsLoading ? <Text style={{ color: theme.muted }}>Loading social accounts…</Text> : null}
              {accountError ? <>
                <Text accessibilityRole="alert" style={{ color: theme.text }}>{accountError}</Text>
                {action('Retry social accounts', () => setAccountRevision((value) => value + 1))}
              </> : null}
              {!accountsLoading && !accountError && !editorAccounts.length ? <Text style={{ color: theme.muted }}>No editable social accounts. You can still save a shared draft.</Text> : null}
              {editorAccounts.map(({ id, platform, handle, display_name }) => {
                const selected = selectedAccounts.includes(id);
                const disabled = pending || (!selected && selectedAccounts.length >= 10);
                return <Pressable key={id} accessibilityRole="checkbox" accessibilityLabel={`${studioPlatformLabels[platform]} @${handle}`}
                  accessibilityState={{ checked: selected, disabled }} disabled={disabled} onPress={() => selectAccount(id)}
                  style={[styles.account, { backgroundColor: selected ? theme.surfaceAlt : theme.surface, borderColor: selected ? theme.accent : theme.border, opacity: disabled ? 0.5 : 1 }]}>
                  <Text style={{ color: theme.accent }}>{selected ? '✓' : '○'}</Text>
                  <View style={styles.editorHeading}>
                    <Text style={[styles.title, { color: theme.text }]}>{display_name}</Text>
                    <Text style={{ color: theme.muted }}>{studioPlatformLabels[platform]} · @{handle}</Text>
                  </View>
                </Pressable>;
              })}
              {selected.map(a=>
                <View key={a.id} style={{gap:8}}>
                  <Text style={{color:theme.text,fontWeight:'600'}}>{studioAccountLabel(a)}</Text>
                  <StudioPlan token={token} accountId={a.id} reel={Boolean(videoSource && a.platform==='instagram')}
                    plan={plans[a.id] ?? organicPlan} disabled={pending}
                    change={plan=>setPlans(prev=>({...prev,[a.id]:plan}))} />
                </View>)}
              {videoSource && editorAccounts.some(({ id, platform }) => platform === 'instagram' && selectedAccounts.includes(id))
                ? <Text style={{ color: theme.muted }}>Studio will prepare this video as an Instagram Reel after submission.</Text> : null}
            </View>
            <View style={card}>
              <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>{selectedAccounts.length ? 'Captions by account' : 'Caption'}</Text>
              {selectedAccounts.length ? <View style={styles.actions}>
                {[{ id: '', label: 'Shared caption' }, ...selected.map(a => ({ id: a.id, label: studioAccountLabel(a) }))].map(({ id, label }) => (
                  <Pressable key={id} accessibilityRole="button" accessibilityState={{ selected: activeAccount === id }} onPress={() => { setActiveAccount(id); setTranslation(''); }}
                    disabled={pending} style={[styles.button, { borderColor: activeAccount === id ? theme.accent : theme.border, backgroundColor: activeAccount === id ? theme.surfaceAlt : theme.surface }]}>
                    <Text style={{ color: theme.text }}>{label}</Text>
                  </Pressable>
                ))}
              </View> : null}
              <View style={styles.captionHeader}>
                <Text style={{ color: theme.text }}>{captionLabel}</Text>
                <Text style={{ color: theme.muted }}>{editorCaption.length} / 2,200</Text>
              </View>
              <View accessibilityRole="radiogroup" accessibilityLabel="Caption alignment" style={styles.actions}>
                {alignments.map(({ value, label, icon: Icon }) => <Pressable key={value} accessibilityRole="radio" accessibilityLabel={label} aria-checked={align === value}
                  accessibilityState={{ checked: align === value }} disabled={pending} onPress={() => setAlign(value)}
                  style={[styles.iconButton, styles.alignButton, { borderColor: align === value ? theme.accent : theme.border, backgroundColor: align === value ? theme.surfaceAlt : theme.surface }]}>
                  <Icon size={18} color={align === value ? theme.accent : theme.text} />
                </Pressable>)}
              </View>
              <TextInput accessibilityLabel={captionLabel} placeholder="Write a caption" placeholderTextColor={theme.muted}
                value={editorCaption} multiline maxLength={2200} editable={!pending} onChangeText={changeCaption} style={[inputStyle, { textAlign: align }]} />
              {align !== 'left' ? <Text style={{ color: theme.muted }}>Alignment shows inside NexoChat only. Instagram, YouTube, and other platforms display captions as plain, left-aligned text.</Text> : null}
              {canTranslate ? <StudioLanguages options={languages} value={target} disabled={pending} onChange={(value) => { setTarget(value); setTranslation(''); }} /> : null}
              {canTranslate && editorCaption.trim() ? action(`Translate caption to ${targetName}`, () => void run(async () => {
                const { results } = await previewStudioTranslation(token, editorCaption, target);
                const result = results.find((item) => item.provider === 'openai' && item.status === 'ok');
                if (result?.status !== 'ok') throw new Error('Translation is unavailable. Try again.');
                setTranslation(result.translation);
              })) : null}
              {translation ? <View style={card}>
                <Text selectable style={{ color: theme.text }}>{translation}</Text>
                {action('Use translated caption', () => changeCaption(translation), pending || translation.length > 2200)}
              </View> : null}
              {canTranslate ? <StudioClipConversion key={file ? `${file.name}:${file.lastModified}:${file.size}` : 'saved'} token={token}
                videoSource={videoSource} target={target} language={targetName} caption={editorCaption} useCaption={changeCaption} /> : null}
            </View>
          </View>
          {wideEditor ? mediaPreview : null}
        </View>
        <View style={[styles.actions, styles.editorActions]}>
          {draft && confirmRemoval !== draft.id ? action('Remove draft', () => setConfirmRemoval(draft.id)) : null}
          {draft && confirmRemoval === draft.id ? <View style={styles.removalConfirmation}>
            <Text style={{ color: theme.text }}>Remove this draft permanently from Studio?</Text>
            <View style={styles.actions}>
              {action('Confirm removal', () => removeDraft(draft))}
              {action('Keep draft', () => setConfirmRemoval(null))}
            </View>
          </View> : null}
          {action(selectedAccounts.length > 1 ? 'Save drafts' : 'Save draft', () => save(false), cannotSave, !selectedAccounts.length)}
          {selectedAccounts.length ? action('Submit for review', () => save(true), cannotSave, true) : null}
        </View>
      </View>
    );
  }

  return (
    <View style={card}>
      <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>{reviewOnly ? 'Posts awaiting review' : 'Studio posts'}</Text>
      {!reviewOnly ? <Text style={{ color: theme.muted }}>Choose a photo or video, select accounts, and submit your posting plan for review.</Text> : null}
      <View style={styles.actions}>
        {canEdit && !editing ? action('Create post', () => edit('new')) : null}
        {action('Refresh posts', () => void run(() => loadPage()))}
      </View>
      {error ? <Text accessibilityRole="alert" style={{ color: theme.text }}>{error}</Text> : null}
      {notice ? <Text accessibilityLiveRegion="polite" style={{ color: theme.text }}>{notice}</Text> : null}
      {!visiblePosts.length && !pending && !error ? <Text style={{ color: theme.muted }}>{reviewOnly ? 'No posts awaiting review on this page.' : 'No Studio posts yet.'}</Text> : null}
      {visiblePosts.map((post) => {
        const ownsDraft = canEdit && (companyAdmin || post.created_by === userId);
        const editable = ownsDraft && !post.destination_mode && ['draft', 'changes_requested'].includes(post.status);
        const removable = editable || (ownsDraft && post.status === 'draft' && post.destination_mode && post.draft_destinations_only);
        return (
          <View key={post.id} style={card}>
            <Text style={[styles.title, { color: theme.text }]}>{post.media_name} · {post.destination_mode ? 'Shared media' : statusLabels[post.status]}</Text>
            {post.caption ? <Text selectable style={{ color: theme.text, textAlign: post.caption_align }}>{post.caption}</Text> : null}
            {post.review_note ? <Text selectable style={{ color: theme.muted }}>Review note: {post.review_note}</Text> : null}
            {preview === post.id ? <StudioMedia key={post.cursor_time} token={token} post={post} /> : null}
            <View style={styles.actions}>
              {action(preview === post.id ? 'Hide preview' : 'Preview media', () => setPreview(preview === post.id ? null : post.id))}
              {editable ? action('Edit & choose accounts', () => edit(post), pending || Boolean(editing)) : null}
              {ownsDraft && post.status === 'draft'
                ? action(post.destination_mode ? 'View posts by account' : 'Choose social account', () => post.destination_mode
                  ? onDestinationAdded()
                  : void chooseDestination(post), pending || Boolean(editing))
                : null}
              {canReview && post.status === 'in_review' && review !== post.id ? action('Review post', () => { setPreview(post.id); setReview(post.id); setNote(''); }) : null}
              {removable && confirmRemoval !== post.id ? action('Remove draft', () => setConfirmRemoval(post.id)) : null}
            </View>
            {removable && confirmRemoval === post.id ? <>
              <Text style={{ color: theme.text }}>Remove this draft and all related account drafts from Studio?</Text>
              <View style={styles.actions}>
                {action('Confirm removal', () => removeDraft(post))}
                {action('Keep draft', () => setConfirmRemoval(null))}
              </View>
            </> : null}
            {choosing === post.id ? (
              <View style={card}>
                <Text style={{ color: theme.muted }}>Choose a social account. Once selected, the media is locked for review.</Text>
                {!targets.length ? <Text style={{ color: theme.muted }}>You have no editable social accounts.</Text> : null}
                {targets.map((account) => (
                  <View key={account.id}>
                    {action(`${studioPlatformLabels[account.platform]} · @${account.handle}`, () => void run(async () => {
                      await addStudioPostDestination(token, post.id, account.id, post.caption);
                      updatePost({ ...post, destination_mode: true, draft_destinations_only: !post.destination_mode || post.draft_destinations_only });
                      onDestinationAdded();
                      setNotice(`Draft added for ${studioAccountLabel(account)}.`);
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

function SelectedStudioMedia({ file }: { file: File }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    const objectUrl = URL.createObjectURL(file);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [file]);
  return url ? <StudioMediaPreview url={url} name={file.name} video={file.type === 'video/mp4' || /\.mp4$/i.test(file.name)} /> : null;
}

function StudioMediaPreview({ url, name, video }: { url: string; name: string; video: boolean }) {
  const { theme } = useTheme();
  const [error, setError] = useState('');
  if (error) return <Text style={{ color: theme.muted }}>{error}</Text>;
  return video
    ? createElement('video', { src: url, controls: true, playsInline: true, 'aria-label': name, style: { width: '100%', maxHeight: 480 }, onError: () => setError('This video could not be played.') })
    : <Image accessibilityLabel={name} source={{ uri: url }} resizeMode="contain" style={{ width: '100%', height: 300 }} onError={() => setError('This photo could not be opened.')} />;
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
  return <StudioMediaPreview url={url} name={post.media_name} video={post.media_type === 'video/mp4'} />;
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 14, padding: 14, gap: 8 },
  title: { fontSize: 16, fontWeight: '600' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  button: { alignSelf: 'flex-start', justifyContent: 'center', minHeight: 44, borderRadius: 10, borderWidth: 1, paddingHorizontal: 12 },
  input: { minHeight: 88, borderWidth: 1, borderRadius: 10, padding: 12, textAlignVertical: 'top' },
  editor: { gap: 14 },
  editorHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  editorHeading: { flex: 1, gap: 3 },
  editorTitle: { fontSize: 21, fontWeight: '700' },
  iconButton: { minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center' },
  alignButton: { borderWidth: 1, borderRadius: 8 },
  editorColumns: { flexDirection: 'row', gap: 18, alignItems: 'flex-start' },
  editorFields: { flex: 3, minWidth: 0 },
  previewColumn: { flex: 2, minWidth: 0 },
  previewPlaceholder: { minHeight: 160, alignItems: 'center', justifyContent: 'center', gap: 10, borderRadius: 10 },
  previewCaption: { paddingVertical: 8, lineHeight: 20 },
  account: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderRadius: 8, padding: 10 },
  captionHeader: { flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 },
  editorActions: { justifyContent: 'flex-end' },
  removalConfirmation: { flexBasis: '100%', gap: 8 },
});

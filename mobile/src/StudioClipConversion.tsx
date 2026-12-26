import * as DocumentPicker from 'expo-document-picker';
import { createElement, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { previewStudioTranslation, requestStudioVoice, transcribeStudioClip } from './api';
import { useTheme } from './theme';

export default function StudioClipConversion({ token, videoSource, target, language, caption, useCaption }: {
  token: string;
  videoSource?: File | string;
  target: string;
  language: string;
  caption: string;
  useCaption: (value: string) => void;
}) {
  const { theme } = useTheme();
  const [clip, setClip] = useState<File>();
  const [transcript, setTranscript] = useState('');
  const [script, setScript] = useState('');
  const [scriptLanguage, setScriptLanguage] = useState(target);
  const [wave, setWave] = useState<Blob>();
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const source = clip ?? videoSource;

  useEffect(() => {
    if (!wave) { setUrl(''); return; }
    const objectUrl = URL.createObjectURL(wave);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [wave]);

  function changeTranscript(value: string) {
    setTranscript(value);
    changeScript('');
  }

  function changeScript(value: string) {
    setScript(value);
    setScriptLanguage(target);
    setWave(undefined);
  }

  async function run(label: string, action: () => Promise<void>) {
    setError('');
    setBusy(label);
    try { await action(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Audio conversion failed.'); }
    finally { setBusy(''); }
  }

  function action(label: string, onPress: () => void, disabled = false) {
    const inactive = Boolean(busy) || disabled;
    return <Pressable accessibilityRole="button" accessibilityState={{ disabled: inactive }} disabled={inactive} onPress={onPress}
      style={[styles.button, { borderColor: theme.border, opacity: inactive ? 0.5 : 1 }]}>
      <Text style={{ color: theme.accent }}>{label}</Text>
    </Pressable>;
  }

  const input = [styles.input, { color: theme.text, borderColor: theme.border, backgroundColor: theme.page }];
  const validScript = scriptLanguage === target && Boolean(script.trim());
  return <View style={[styles.card, { borderColor: theme.border }]}>
    <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>Audio conversion</Text>
    <Text style={{ color: theme.muted }}>Transcribe an uploaded clip, translate the speech into {language}, then generate a separate WAV voice track.</Text>
    <View style={styles.actions}>
      {action(clip ? 'Replace audio source' : 'Choose audio or video', () => void run('Opening file picker…', async () => {
        const result = await DocumentPicker.getDocumentAsync({ type: ['audio/*', 'video/mp4', 'video/webm', '.m4a', '.flac', '.mpga'], base64: false });
        if (result.canceled) return;
        const asset = result.assets[0];
        if (asset.uri.startsWith('blob:')) URL.revokeObjectURL(asset.uri);
        if (!asset.file?.size) throw new Error('The selected clip is empty or could not be read.');
        if (asset.file.size > 25_000_000) throw new Error('Choose an audio or video file up to 25 MB.');
        setClip(asset.file);
        changeTranscript('');
      }))}
      {clip && videoSource ? action('Use post video', () => { setClip(undefined); changeTranscript(''); }) : null}
      {action('Transcribe speech', () => void run('Transcribing speech…', async () => {
        if (source) changeTranscript((await transcribeStudioClip(token, source)).text);
      }), !source)}
    </View>
    {clip ? <Text style={{ color: theme.muted }}>{clip.name}</Text> : videoSource ? <Text style={{ color: theme.muted }}>Audio source: post video</Text> : null}
    {transcript ? <>
      <TextInput accessibilityLabel="Transcript in the original language" value={transcript} editable={!busy} multiline onChangeText={changeTranscript} style={input} />
      {transcript.trim().length > 4000 ? <Text style={{ color: theme.muted }}>Shorten the transcript to 4,000 characters or fewer, or translate it in sections.</Text> : null}
      {action(`Translate transcript to ${language}`, () => void run('Translating transcript…', async () => {
        const { results } = await previewStudioTranslation(token, transcript, target);
        const result = results.find((item) => item.provider === 'openai' && item.status === 'ok');
        if (result?.status !== 'ok') throw new Error('Translation is unavailable. Try again.');
        changeScript(result.translation);
      }), !transcript.trim() || transcript.trim().length > 4000)}
    </> : null}
    {caption.trim() ? action('Use current caption as voice script', () => changeScript(caption)) : null}
    {script ? <>
      <TextInput accessibilityLabel="Translated text and voice script" value={script} editable={!busy} multiline onChangeText={changeScript} style={input} />
      {!validScript ? <Text style={{ color: theme.muted }}>Translate again or edit the script for the selected target language.</Text> : null}
      {script.trim().length > 2200 ? <Text style={{ color: theme.muted }}>Shorten the script to 2,200 characters or fewer to generate a voice track or use it as a caption.</Text> : null}
      <View style={styles.actions}>
        {action('Use text as caption', () => useCaption(script), !validScript || script.trim().length > 2200)}
        {action('Generate AI voice track', () => void run('Generating voice track…', async () => {
          setWave(await requestStudioVoice(token, script, target));
        }), !validScript || script.trim().length > 2200)}
      </View>
      <Text style={{ color: theme.muted }}>This track uses an AI-generated voice. Review pronunciation and timing before adding it to the video.</Text>
    </> : null}
    {wave && url && validScript ? <View style={styles.track}>
      {createElement('audio', { controls: true, src: url, 'aria-label': `${language} AI-generated voice track` })}
      {createElement('a', { href: url, download: `studio-ai-voice-${target}.wav`, style: { color: theme.accent } }, 'Download AI voice track (WAV)')}
      <Text style={{ color: theme.muted }}>Download the track before leaving the editor.</Text>
    </View> : null}
    {busy ? <Text accessibilityLiveRegion="polite" style={{ color: theme.muted }}>{busy}</Text> : null}
    {error ? <Text accessibilityRole="alert" style={{ color: theme.text }}>{error}</Text> : null}
  </View>;
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 12, padding: 12, gap: 8 },
  title: { fontSize: 16, fontWeight: '600' },
  input: { minHeight: 88, borderRadius: 8, borderWidth: 1, padding: 10, textAlignVertical: 'top' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  button: { alignSelf: 'flex-start', justifyContent: 'center', minHeight: 44, borderRadius: 8, borderWidth: 1, paddingHorizontal: 10 },
  track: { gap: 8 },
});

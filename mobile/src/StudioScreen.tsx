import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { getStudioAccess, getStudioCompanies, getStudioMembers, previewStudioTranslation, setStudioEnabled, setStudioRole, type StudioCompany, type StudioMember, type StudioRole, type StudioTranslationProvider, type StudioTranslationResult } from './api';
import { useTheme } from './theme';
import StudioPosts from './StudioPosts';
import StudioLanguages from './StudioLanguages';
import StudioSocialAccounts from './StudioSocialAccounts';
import StudioPostDestinations from './StudioPostDestinations';

const roleLabels = { editor: 'Editor', approver: 'Approver' } as const;
const studioRoles = ['editor', 'approver'] as const;
type StudioAccess = Awaited<ReturnType<typeof getStudioAccess>>;

export default function StudioScreen({ token, onBack }: { token: string; onBack: () => void }) {
  const { theme } = useTheme();
  const [access, setAccess] = useState<StudioAccess | null>(null);
  const [companies, setCompanies] = useState<StudioCompany[]>([]);
  const [members, setMembers] = useState<StudioMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [destinationRevision, setDestinationRevision] = useState(0);

  useEffect(() => {
    let active = true;
    setAccess(null);
    setLoading(true);
    setError('');
    async function load() {
      try {
        const studio = await getStudioAccess(token);
        const organisations = studio.canManageCompanies ? (await getStudioCompanies(token)).companies : [];
        const team = studio.canManageMembers ? (await getStudioMembers(token)).members : [];
        if (active) {
          setAccess(studio);
          setCompanies(organisations);
          setMembers(team);
        }
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : 'Unable to load Studio.');
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => { active = false; };
  }, [token, refresh]);

  async function updateCompany(id: string, enabled: boolean) {
    setSaving(true);
    setError('');
    try {
      const { company } = await setStudioEnabled(token, id, enabled);
      setCompanies((items) => items.map((item) => item.id === id ? company : item));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to update Studio access.');
    } finally {
      setSaving(false);
    }
  }

  async function updateMember(member: StudioMember, role: StudioRole, grant: boolean) {
    setSaving(true);
    setError('');
    try {
      const { member: updated } = await setStudioRole(token, member.id, role, grant);
      setMembers((items) => items.map((item) => item.id === updated.id ? updated : item));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to update Studio roles.');
    } finally {
      setSaving(false);
    }
  }

  const card = [styles.card, { backgroundColor: theme.surface, borderColor: theme.border }];
  return (
    <SafeAreaView style={[styles.page, { backgroundColor: theme.page }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <Pressable accessibilityRole="button" onPress={onBack} style={styles.link}>
          <Text style={{ color: theme.accent }}>‹ Back</Text>
        </Pressable>
        <Text accessibilityRole="header" style={[styles.heading, { color: theme.headerText }]}>Social Media Studio</Text>
        {loading ? <ActivityIndicator color={theme.accent} /> : null}
        {error ? (
          <View style={card}>
            <Text accessibilityRole="alert" style={{ color: theme.text }}>{error}</Text>
            <Pressable accessibilityRole="button" onPress={() => setRefresh((value) => value + 1)} style={styles.link}>
              <Text style={{ color: theme.accent }}>Reload Studio</Text>
            </Pressable>
          </View>
        ) : null}
        {access?.canManageCompanies ? (
          <>
            <Text style={{ color: theme.muted }}>Enable Studio for each organisation.</Text>
            {companies.map((company) => (
              <View key={company.id} style={[card, styles.row]}>
                <View style={styles.label}>
                  <Text style={[styles.name, { color: theme.text }]}>{company.name}</Text>
                  <Text style={{ color: theme.muted }}>{company.slug} · {company.enabled ? 'Enabled' : 'Disabled'}</Text>
                </View>
                <Switch accessibilityLabel={`Enable Studio for ${company.name}`} disabled={saving} value={company.enabled} onValueChange={(value) => void updateCompany(company.id, value)} />
              </View>
            ))}
          </>
        ) : null}
        {access?.company.enabled && !access.canManageCompanies ? (
          <StudioSocialAccounts key={token} token={token} canManage={access.canManageMembers} members={members} />
        ) : null}
        {access?.translationProviders ? (
          <StudioPosts key={token} token={token} userId={access.userId} companyAdmin={access.canManageMembers}
            canEdit={access.canManageMembers || access.roles.includes('editor')}
            canReview={access.canManageMembers || access.roles.includes('approver')}
            canTranslate={access.translationProviders.openai} languages={access.translationLanguages}
            onDestinationAdded={() => setDestinationRevision((value) => value + 1)} />
        ) : null}
        {access?.company.enabled && !access.canManageCompanies ? (
          <StudioPostDestinations key={token} token={token} userId={access.userId}
            admin={access.canManageMembers} revision={destinationRevision} timezone={access.company.timezone} />
        ) : null}
        {access?.canManageMembers ? (
          <>
            <Text style={{ color: theme.muted }}>{access.company.name} · Studio roles for active members</Text>
            {members.map((member) => {
              const name = [member.first_name, member.last_name].filter(Boolean).join(' ');
              return (
                <View key={member.id} style={card}>
                  <Text style={[styles.name, { color: theme.text }]}>{name}</Text>
                  <Text style={{ color: theme.muted }}>{member.username || member.mobile_number}</Text>
                  {studioRoles.map((role) => (
                    <View key={role} style={styles.row}>
                      <Text style={{ color: theme.text }}>{roleLabels[role]}</Text>
                      <Switch accessibilityLabel={`${roleLabels[role]} role for ${name}`} disabled={saving} value={member.roles.includes(role)} onValueChange={(value) => void updateMember(member, role, value)} />
                    </View>
                  ))}
                </View>
              );
            })}
          </>
        ) : null}
        {access && !access.canManageCompanies && !access.canManageMembers ? (
          <View style={card}>
            <Text style={[styles.name, { color: theme.text }]}>{access.company.name}</Text>
            <Text style={{ color: theme.muted }}>{!access.company.enabled
              ? 'Studio is disabled for this organisation.'
              : access.roles.length ? access.roles.map((role) => roleLabels[role]).join(', ') : 'Post permissions are managed separately from social account access.'}</Text>
          </View>
        ) : null}
        {access?.translationProviders ? (
          <TranslationPreview token={token} providers={access.translationProviders} languages={access.translationLanguages} />
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const providerNames = { openai: 'OpenAI', mayura: 'Sarvam Mayura' };
const providerIds = ['openai', 'mayura'] as const;

function TranslationPreview({ token, providers, languages }: {
  token: string;
  providers: Record<StudioTranslationProvider, boolean>;
  languages: Record<string, string>;
}) {
  const { theme } = useTheme();
  const [caption, setCaption] = useState('');
  const [target, setTarget] = useState('en');
  const [results, setResults] = useState<StudioTranslationResult[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const configured = providerIds.filter((provider) => providers[provider]);
  const disabled = submitting || !caption.trim() || !configured.length;

  async function translate() {
    if (disabled) return;
    setSubmitting(true);
    setResults([]);
    setError('');
    try {
      const preview = await previewStudioTranslation(token, caption, target);
      setResults(preview.results);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to translate the caption.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      <Text accessibilityRole="header" style={[styles.name, { color: theme.text }]}>Caption translation</Text>
      <Text style={{ color: theme.muted }}>
        {configured.length
          ? `Translate captions for review using ${configured.map((provider) => providerNames[provider]).join(' and ')}. The source language is detected automatically.`
          : 'Ask your administrator to configure the translation providers.'}
      </Text>
      <StudioLanguages options={languages} value={target} disabled={submitting} onChange={(value) => { setTarget(value); setResults([]); setError(''); }} />
      <TextInput
        accessibilityLabel="Caption to translate"
        placeholder="Paste a caption"
        placeholderTextColor={theme.muted}
        value={caption}
        onChangeText={(value) => { setCaption(value); setResults([]); setError(''); }}
        maxLength={4000}
        editable={!submitting}
        multiline
        style={[styles.caption, { borderColor: theme.border, color: theme.text, backgroundColor: theme.page }]}
      />
      <Text style={{ color: theme.muted }}>{caption.length}/4000</Text>
      <Pressable accessibilityRole="button" accessibilityState={{ disabled, busy: submitting }} disabled={disabled} onPress={() => void translate()} style={[styles.action, { backgroundColor: disabled ? theme.surfaceAlt : theme.accent }]}>
        <Text style={{ color: disabled ? theme.muted : theme.onAccent }}>
          {submitting ? 'Translating…' : configured.length === 2 ? 'Compare translations' : 'Translate caption'}
        </Text>
      </Pressable>
      {error ? <Text accessibilityRole="alert" style={{ color: theme.text }}>{error}</Text> : null}
      <View accessibilityLiveRegion="polite" style={styles.results}>
        {results.map((result) => (
          <View key={result.provider} style={[styles.card, styles.result, { borderColor: theme.border }]}>
            <Text style={[styles.name, { color: theme.text }]}>{providerNames[result.provider]}</Text>
            {result.status === 'ok' ? (
              <Text selectable style={{ color: theme.text }}>{result.translation}</Text>
            ) : (
              <Text style={{ color: theme.muted }}>{result.status === 'unconfigured' ? 'Provider is not configured.' : result.status === 'unsupported' ? 'This provider does not support this target language or text length.' : 'Translation unavailable. Try again.'}</Text>
            )}
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  content: { width: '100%', maxWidth: 760, alignSelf: 'center', padding: 20, gap: 12 },
  heading: { fontSize: 28, fontWeight: '700' },
  link: { alignSelf: 'flex-start', justifyContent: 'center', minHeight: 44 },
  card: { borderWidth: 1, borderRadius: 14, padding: 14, gap: 6 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 44 },
  label: { flex: 1, gap: 4 },
  name: { fontSize: 16, fontWeight: '600' },
  caption: { minHeight: 120, borderWidth: 1, borderRadius: 10, padding: 12, textAlignVertical: 'top' },
  action: { alignSelf: 'flex-start', justifyContent: 'center', minHeight: 44, borderRadius: 10, paddingHorizontal: 14 },
  results: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  result: { flexGrow: 1, flexBasis: 235 },
});

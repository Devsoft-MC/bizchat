import { StatusBar } from 'expo-status-bar';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import * as Notifications from 'expo-notifications';
import { RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, setIsAudioActiveAsync, useAudioPlayer, useAudioPlayerStatus, useAudioRecorder, useAudioRecorderState } from 'expo-audio';
import {
  AudioLines,
  BriefcaseBusiness,
  Building2,
  Bell,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  EyeOff,
  FileText,
  Forward,
  KeyRound,
  LogOut,
  Mail,
  MessageCircle,
  Mic,
  Moon,
  Paperclip,
  Pause,
  Pencil,
  Play,
  Phone,
  PhoneIncoming,
  PhoneOutgoing,
  PhoneOff,
  RefreshCw,
  Search,
  Settings,
  Send,
  ShieldCheck,
  Square,
  Sun,
  Trash2,
  UserPlus,
  Users,
  UserX,
  Video,
  X,
} from 'lucide-react-native';
import { cloneElement, isValidElement, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import CallRoom from './src/CallRoom';
import StudioScreen from './src/StudioScreen';
import DepartmentManagement from './src/DepartmentManagement';
import StudioMemberAccess from './src/StudioMemberAccess';
import type { TeamShortcut } from './src/StudioHome';
import { getStudioAccess, getStudioSocialAccounts, linkAccount, removeProfilePhoto, updateUserStatus } from './src/api';
import { IncomingRingtone, RINGTONE_OPTIONS, RingtonePreview, stopCallToneAudio, type RingtoneId } from './src/CallTone';
import { ApiError, changeUserPassword, createCompany, createGroupConversation, createMeeting, createUser, deleteConversationMessage, deleteMeeting, deleteUser, downloadConversationAttachment, endCall, forwardConversationMessage, getCall, getCallHistory, getCallSession, getConversationAttachmentAudioSource, getConversationMessages, getConversations, getCurrentCompany, getCurrentUser, getDepartments, getDirectoryUsers, getIncomingCall, getMeetings, getOrCreateDirectConversation, getProfilePhotoUrl, getUsers, loadProfilePhotoBlob, login, markConversationDelivered, markConversationRead, respondToCall, selectLoginCompany, sendConversationMessage, startCall, switchCompany, updateMeeting, updateUser, updateUserRole, uploadConversationAttachment, uploadConversationAttachmentFromUri, uploadProfilePhoto, uploadProfilePhotoFromUri } from './src/api';
import { dismissConversationNotifications, registerNativePushToken, unregisterNativePushToken } from './src/push-notifications';
import { connectRealtime } from './src/realtime';
import { abandonRecordingAudioFocus, requestRecordingAudioFocus } from './src/recording-audio-focus';
import { sessionStorage } from './src/session-storage';
import { ThemeProvider, themePalettes, useTheme, type ThemeId } from './src/theme';
import { disableWebPushNotifications, enableWebPushNotifications, getWebPushState, refreshWebPushSubscription, webPushSubscriptionKnown, type WebPushState } from './src/web-push';
import type { Call, CallSession, CallType, ChatMessage, Company, ConversationSummary, Department, DirectoryUser, GroupConversation, LoginCompany, LoginInput, Meeting, NewCompanyInput, User, UserEditForm, UserForm } from './src/types';

const SESSION_KEY = 'bizchat_admin_token';
const LAST_COMPANY_KEY = 'bizchat_last_company';
const RINGTONE_KEY = 'devchat_ringtone';
const CLASSIC_FONT = Platform.select({ ios: 'Georgia', android: 'serif', web: 'Georgia' });
type PendingDeepLink = {
  companyId?: string;
  companyName?: string;
  conversationId?: string;
  callId?: string;
  meetingId?: string;
  type?: string;
};
// Asks for the other organization's password, then resolves with its session token.
type CompanySwitchHandler = (companyId: string, companyName?: string | null, pendingDeepLink?: PendingDeepLink) => Promise<string>;
type CompanySwitchRequest = {
  companyId: string;
  companyName?: string | null;
  deepLink?: PendingDeepLink;
  resolve: (token: string) => void;
  reject: (error: Error) => void;
};
function localDateValue(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}
function emptyMeetingForm() {
  const startsAt = new Date();
  startsAt.setSeconds(0, 0);
  startsAt.setMinutes(Math.floor(startsAt.getMinutes() / 30) * 30 + 30);
  return {
    title: '',
    date: localDateValue(startsAt),
    time: `${String(startsAt.getHours()).padStart(2, '0')}:${String(startsAt.getMinutes()).padStart(2, '0')}`,
    duration: '30',
    notes: '',
    joinUrl: '',
    participantIds: [] as string[],
  };
}
const DIAL_CODES = [
  { country: 'Saudi Arabia', code: '+966' },
  { country: 'India', code: '+91' },
  { country: 'United Arab Emirates', code: '+971' },
  { country: 'Bahrain', code: '+973' },
  { country: 'Kuwait', code: '+965' },
  { country: 'Oman', code: '+968' },
  { country: 'Qatar', code: '+974' },
  { country: 'United Kingdom', code: '+44' },
  { country: 'United States / Canada', code: '+1' },
  { country: 'Egypt', code: '+20' },
  { country: 'Pakistan', code: '+92' },
  { country: 'Philippines', code: '+63' },
];

function companyInitials(name?: string) {
  if (!name) return 'C';
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
}

function unreadCountLabel(count?: number | null) {
  const unreadCount = Number(count || 0);
  if (unreadCount <= 0) return '';
  return unreadCount > 99 ? '(99+)' : `(${unreadCount})`;
}

function formatFileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function extensionForMimeType(mimeType?: string) {
  if (!mimeType) return 'png';
  if (mimeType.includes('jpeg') || mimeType.includes('jpg')) return 'jpg';
  if (mimeType.includes('webp')) return 'webp';
  if (mimeType.includes('gif')) return 'gif';
  if (mimeType.includes('bmp')) return 'bmp';
  return 'png';
}

function pastedFileName(file: File | Blob, fallbackPrefix = 'pasted-screenshot') {
  const namedFile = file as File;
  if (namedFile.name) return namedFile.name;
  return `${fallbackPrefix}-${Date.now()}.${extensionForMimeType(file.type)}`;
}

function fileFromClipboardData(clipboardData?: DataTransfer | null) {
  const fileFromFiles = clipboardData?.files?.[0];
  if (fileFromFiles) return fileFromFiles;

  const items = Array.from(clipboardData?.items ?? []);
  for (const item of items) {
    if (item.kind !== 'file' || !item.type.startsWith('image/')) continue;
    const file = item.getAsFile();
    if (file) return file;
  }
  return null;
}

function mimeTypeForPickedFile(name?: string | null, mimeType?: string | null) {
  if (mimeType) return mimeType;
  const extension = name?.split('.').pop()?.toLowerCase();
  if (extension === 'jpg' || extension === 'jpeg') return 'image/jpeg';
  if (extension === 'png') return 'image/png';
  if (extension === 'webp') return 'image/webp';
  if (extension === 'pdf') return 'application/pdf';
  if (extension === 'txt') return 'text/plain';
  if (extension === 'csv') return 'text/csv';
  if (extension === 'doc') return 'application/msword';
  if (extension === 'docx') return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  if (extension === 'xls') return 'application/vnd.ms-excel';
  if (extension === 'xlsx') return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  return 'application/octet-stream';
}

function formatAudioTime(seconds: number) {
  const safeSeconds = Math.max(0, Math.floor(seconds || 0));
  return `${Math.floor(safeSeconds / 60)}:${String(safeSeconds % 60).padStart(2, '0')}`;
}

function formatLastSeen(value?: string | null) {
  if (!value) return 'Last seen unavailable';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Last seen unavailable';
  const now = new Date();
  const today = date.toDateString() === now.toDateString();
  const yesterdayDate = new Date(now);
  yesterdayDate.setDate(now.getDate() - 1);
  const yesterday = date.toDateString() === yesterdayDate.toDateString();
  const time = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  if (today) return `Last seen today at ${time}`;
  if (yesterday) return `Last seen yesterday at ${time}`;
  return `Last seen ${date.toLocaleDateString([], { day: 'numeric', month: 'short' })} at ${time}`;
}

function notificationDeepLink(data: Notifications.NotificationContent['data'] | Record<string, unknown>): PendingDeepLink | null {
  const companyId = typeof data?.companyId === 'string' ? data.companyId : undefined;
  const companyName = typeof data?.companyName === 'string' ? data.companyName : undefined;
  const conversationId = typeof data?.conversationId === 'string' ? data.conversationId : undefined;
  const callId = typeof data?.callId === 'string' ? data.callId : undefined;
  const meetingId = typeof data?.meetingId === 'string' ? data.meetingId : undefined;
  const type = typeof data?.type === 'string' ? data.type : undefined;
  if (!companyId && !conversationId && !callId && !meetingId) return null;
  return { companyId, companyName, conversationId, callId, meetingId, type };
}

function initialWebNotificationDeepLink() {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return null;
  const search = new URLSearchParams(window.location.search);
  if (search.get('chattoNotification') !== '1') return null;
  const deepLink = notificationDeepLink(Object.fromEntries(search.entries()));
  ['chattoNotification', 'companyId', 'companyName', 'conversationId', 'callId', 'meetingId', 'type', 'notificationAction'].forEach((key) => search.delete(key));
  const cleanUrl = `${window.location.pathname}${search.toString() ? `?${search}` : ''}${window.location.hash}`;
  window.history.replaceState({}, '', cleanUrl);
  return deepLink;
}

const emptyForm: UserForm = {
  firstName: '',
  lastName: '',
  employeeCode: '',
  jobTitle: '',
  mobileNumber: '',
  username: '',
  loginMethod: 'mobile',
  dialCode: '+91',
  countryCode: '',
  timezone: '',
  email: '',
  password: '',
  role: 'user',
  departmentIds: [],
};

type FieldName = keyof Pick<
  UserForm,
  'firstName' | 'lastName' | 'employeeCode' | 'jobTitle' | 'mobileNumber' | 'username' | 'countryCode' | 'timezone' | 'email' | 'password'
>;

export default function App() {
  return <ThemeProvider><AppContent /></ThemeProvider>;
}

function AppContent() {
  const { theme } = useTheme();
  const [token, setToken] = useState<string | null>(null);
  const [lastCompany, setLastCompany] = useState<Company | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [switchingOrganization, setSwitchingOrganization] = useState(false);
  const [pendingDeepLink, setPendingDeepLink] = useState<PendingDeepLink | null>(initialWebNotificationDeepLink);
  const [companySwitch, setCompanySwitch] = useState<CompanySwitchRequest | null>(null);

  useEffect(() => {
    async function restoreSession() {
      const [savedToken, savedCompany] = await Promise.all([
        sessionStorage.getItem(SESSION_KEY),
        sessionStorage.getItem(LAST_COMPANY_KEY),
      ]);
      if (savedCompany) {
        try {
          const parsedCompany = JSON.parse(savedCompany) as Company;
          if (parsedCompany?.name) setLastCompany(parsedCompany);
        } catch {
          await sessionStorage.removeItem(LAST_COMPANY_KEY);
        }
      }
      if (savedToken) {
        try {
          const [, currentCompany] = await Promise.all([
            getCurrentUser(savedToken),
            getCurrentCompany(savedToken),
          ]);
          setLastCompany(currentCompany);
          await sessionStorage.setItem(LAST_COMPANY_KEY, JSON.stringify(currentCompany));
          setToken(savedToken);
        } catch {
          await sessionStorage.removeItem(SESSION_KEY);
        }
      }
      setCheckingSession(false);
    }
    restoreSession();
  }, []);

  async function handleAuthenticated(accessToken: string, deepLink?: PendingDeepLink) {
    await sessionStorage.setItem(SESSION_KEY, accessToken);
    try {
      const company = await getCurrentCompany(accessToken);
      setLastCompany(company);
      await sessionStorage.setItem(LAST_COMPANY_KEY, JSON.stringify(company));
    } catch {
      // Company branding is helpful, but it should never prevent a valid sign-in.
    }
    // The new session is already in the right company, so the link must not ask to switch again.
    if (deepLink) setPendingDeepLink({ ...deepLink, companyId: undefined });
    setToken(accessToken);
  }

  const requestCompanySwitch: CompanySwitchHandler = (companyId, companyName, deepLink) => new Promise((resolve, reject) => {
    companySwitch?.reject(new ApiError('Organization switch cancelled.', 0, 'switch_cancelled'));
    setCompanySwitch({ companyId, companyName, deepLink, resolve, reject });
  });

  function cancelCompanySwitch(error = new ApiError('Organization switch cancelled.', 0, 'switch_cancelled')) {
    companySwitch?.reject(error);
    setCompanySwitch(null);
  }

  async function confirmCompanySwitch(password: string) {
    if (!token || !companySwitch) return;
    try {
      const session = await switchCompany(token, companySwitch.companyId, password);
      await handleAuthenticated(session.token, companySwitch.deepLink);
      companySwitch.resolve(session.token);
      setCompanySwitch(null);
    } catch (switchError) {
      if (!(switchError instanceof ApiError) || switchError.status !== 401) throw switchError;
      cancelCompanySwitch(switchError);
      await handleLogout();
    }
  }

  async function handleLogout() {
    if (token) {
      await Promise.allSettled([
        unregisterNativePushToken(token),
        disableWebPushNotifications(token),
      ]);
    }
    await sessionStorage.removeItem(SESSION_KEY);
    cancelCompanySwitch();
    setSwitchingOrganization(false);
    setToken(null);
  }

  useEffect(() => {
    if (!token) return;
    registerNativePushToken(token).catch(() => {});
    refreshWebPushSubscription(token).catch(() => {});
  }, [token]);

  useEffect(() => {
    if (Platform.OS !== 'web' || !('serviceWorker' in navigator)) return undefined;
    const handleServiceWorkerMessage = (event: MessageEvent) => {
      if (event.data?.type !== 'CHATTO_NOTIFICATION_OPEN') return;
      const deepLink = notificationDeepLink(event.data.data || {});
      if (deepLink) setPendingDeepLink(deepLink);
    };
    navigator.serviceWorker.addEventListener('message', handleServiceWorkerMessage);
    return () => navigator.serviceWorker.removeEventListener('message', handleServiceWorkerMessage);
  }, []);

  useEffect(() => {
    if (!token || Platform.OS === 'web') return undefined;
    const subscription = Notifications.addNotificationResponseReceivedListener((response) => {
      const deepLink = notificationDeepLink(response.notification.request.content.data);
      if (deepLink) setPendingDeepLink(deepLink);
    });
    return () => subscription.remove();
  }, [token]);

  if (checkingSession) return <LoadingScreen />;

  return (
    <SafeAreaProvider style={[styles.safeArea, { backgroundColor: theme.page }]}>
      <StatusBar style={theme.id === 'midnight' ? 'dark' : 'light'} />
      {token && !switchingOrganization ? (
        <AdminApp token={token} pendingDeepLink={pendingDeepLink} onPendingDeepLinkHandled={() => setPendingDeepLink(null)}
          onRequestCompanySwitch={requestCompanySwitch} onSwitchOrganization={() => setSwitchingOrganization(true)} onLogout={handleLogout} />
      ) : (
        <LoginScreen company={lastCompany} onCancel={token ? () => setSwitchingOrganization(false) : undefined}
          onAuthenticated={async (accessToken) => {
            // Lets this device keep receiving the previous organization's alerts. Sign-in works without it.
            if (token) await linkAccount(accessToken, token).catch(() => {});
            await handleAuthenticated(accessToken);
            setSwitchingOrganization(false);
          }} />
      )}
      {token && companySwitch ? (
        <CompanyPasswordPrompt key={companySwitch.companyId} companyName={companySwitch.companyName}
          onSubmit={confirmCompanySwitch} onCancel={() => cancelCompanySwitch()} />
      ) : null}
    </SafeAreaProvider>
  );
}

function CompanyPasswordPrompt({ companyName, onSubmit, onCancel }: {
  companyName?: string | null; onSubmit: (password: string) => Promise<void>; onCancel: () => void;
}) {
  const { theme } = useTheme();
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  async function submit() {
    if (submitting) return;
    if (!password) {
      setError('Enter your password.');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      await onSubmit(password);
    } catch (submitError) {
      setPassword('');
      setError(submitError instanceof ApiError ? submitError.message : 'The organization could not be opened.');
      setSubmitting(false);
    }
  }

  return (
    <Modal visible transparent animationType="fade" onRequestClose={() => { if (!submitting) onCancel(); }}>
      <KeyboardAvoidingView style={styles.forwardModalBackdrop} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={[styles.forwardModalCard, styles.companySwitchCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <Text accessibilityRole="header" style={[styles.forwardModalTitle, { color: theme.text }]}>Open {companyName || 'another organization'}</Text>
          <Text style={{ color: theme.muted }}>Enter the password you use for {companyName || 'that organization'} to continue.</Text>
          <Field label="Organization password" value={password} onChangeText={setPassword} secureTextEntry autoFocus
            autoCapitalize="none" editable={!submitting} onSubmitEditing={() => void submit()} />
          {error ? <FeedbackMessage type="error" message={error} /> : null}
          <PrimaryButton label="Continue" loading={submitting} onPress={() => void submit()} />
          <Pressable accessibilityRole="button" disabled={submitting} onPress={onCancel} style={styles.backToLoginButton}>
            <Text style={[styles.backToLoginText, { color: theme.accent }]}>Stay in current organization</Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function AdminApp({ token, pendingDeepLink, onPendingDeepLinkHandled, onRequestCompanySwitch, onSwitchOrganization, onLogout }: {
  token: string; pendingDeepLink: PendingDeepLink | null; onPendingDeepLinkHandled: () => void;
  onRequestCompanySwitch: CompanySwitchHandler; onSwitchOrganization: () => void; onLogout: () => Promise<void>;
}) {
  const [screen, setScreen] = useState<'users' | 'people' | 'create' | 'company' | 'edit' | 'password' | 'studio'>('users');
  const [selectedUser, setSelectedUser] = useState<User | null>(null);
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [checkingRole, setCheckingRole] = useState(true);
  const [organizationReturn, setOrganizationReturn] = useState<'users' | 'studio'>('users');
  const [teamView, setTeamView] = useState<TeamShortcut>('chats');

  function openTeam(view: TeamShortcut = 'chats') {
    setTeamView(view);
    setScreen('people');
  }

  function openStudio() {
    setTeamView('chats');
    setScreen('studio');
  }

  useEffect(() => {
    getCurrentUser(token)
      .then(setCurrentUser)
      .catch(async (error) => {
        if (error instanceof ApiError && error.status === 401) await onLogout();
      })
      .finally(() => setCheckingRole(false));
  }, [token, onLogout]);

  useEffect(() => {
    const presenceSocket = connectRealtime(token);
    return () => { presenceSocket.disconnect(); };
  }, [token]);

  useEffect(() => {
    if (pendingDeepLink) openTeam();
  }, [pendingDeepLink]);

  useEffect(() => {
    if (Platform.OS !== 'android' || screen === 'users') return undefined;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      setScreen(screen === 'password' ? 'edit' : 'users');
      return true;
    });
    return () => subscription.remove();
  }, [screen]);

  if (checkingRole || !currentUser) return <LoadingScreen />;

  if (screen === 'studio') {
    return <StudioScreen key={token} token={token} onBack={() => setScreen('users')} onTeam={openTeam}
      onCreateOrganization={currentUser.role === 'super_admin' ? () => { setOrganizationReturn('studio'); setScreen('company'); } : undefined} />;
  }

  if (currentUser.role === 'user') {
    return <PeopleDirectoryScreen token={token} initialView={teamView} pendingDeepLink={pendingDeepLink} onPendingDeepLinkHandled={onPendingDeepLinkHandled} onRequestCompanySwitch={onRequestCompanySwitch} onSwitchOrganization={onSwitchOrganization} onOpenStudio={openStudio} onLogout={onLogout} />;
  }

  if (screen === 'create') {
    return <CreateUserScreen token={token} onCreated={() => setScreen('users')} onBack={() => setScreen('users')} onLogout={onLogout} />;
  }
  if (screen === 'company' && currentUser.role === 'super_admin') {
    return <CreateCompanyScreen token={token} onCreated={() => setScreen('studio')} onBack={() => setScreen(organizationReturn)} onLogout={onLogout} />;
  }
  if (screen === 'people') {
    return <PeopleDirectoryScreen token={token} initialView={teamView} pendingDeepLink={pendingDeepLink} onPendingDeepLinkHandled={onPendingDeepLinkHandled} onRequestCompanySwitch={onRequestCompanySwitch} onSwitchOrganization={onSwitchOrganization} onBack={() => setScreen('users')} onManageUsers={() => setScreen('users')} onOpenStudio={openStudio} onLogout={onLogout} />;
  }
  if (screen === 'edit' && selectedUser) {
    return <EditUserScreen token={token} user={selectedUser} canChangeStatus={currentUser.id !== selectedUser.id && selectedUser.role !== 'super_admin'}
      onStatusChanged={setSelectedUser} onSaved={(user) => { setSelectedUser(user); setScreen('users'); }} onPassword={() => setScreen('password')} onBack={() => setScreen('users')} onLogout={onLogout} />;
  }
  if (screen === 'password' && selectedUser) {
    return <ChangePasswordScreen token={token} user={selectedUser} onBack={() => setScreen('edit')} onDone={() => setScreen('edit')} onLogout={onLogout} />;
  }
  return (
    <UserListScreen
      token={token}
      onCreate={() => setScreen('create')}
      onOpenCompany={currentUser.role === 'super_admin' ? () => { setOrganizationReturn('users'); setScreen('company'); } : undefined}
      onOpenStudio={openStudio}
      onPeople={() => openTeam()}
      onEdit={(user) => { setSelectedUser(user); setScreen('edit'); }}
      onSwitchOrganization={onSwitchOrganization}
      onLogout={onLogout}
    />
  );
}

function LoadingScreen() {
  const { theme } = useTheme();
  return (
    <SafeAreaView style={[styles.safeArea, styles.centered, { backgroundColor: theme.page }]}>
      <View style={[styles.brandMark, { backgroundColor: theme.accent }]}>
        <Text style={styles.brandMarkText}>C</Text>
      </View>
      <ActivityIndicator color={theme.accent} style={styles.loadingSpinner} />
    </SafeAreaView>
  );
}

function LoginScreen({ company, onAuthenticated, onCancel }: { company: Company | null; onAuthenticated: (token: string) => Promise<void>; onCancel?: () => void }) {
  const { theme } = useTheme();
  const { width } = useWindowDimensions();
  const isWideLogin = Platform.OS === 'web' && width >= 860;
  const [values, setValues] = useState<LoginInput>({
    loginMethod: 'mobile',
    dialCode: '+91',
    identifier: '',
    password: '',
  });
  const [companySelection, setCompanySelection] = useState<{ token: string; companies: LoginCompany[] } | null>(null);
  const [companyQuery, setCompanyQuery] = useState('');
  const [showPasswordHelp, setShowPasswordHelp] = useState(false);
  const [selectingCompanyId, setSelectingCompanyId] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  async function handleLogin() {
    if (!values.identifier.trim() || values.password.length < 8) {
      setError(values.loginMethod === 'mobile'
        ? 'Enter your mobile number and password.'
        : 'Enter your username and password.');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      const session = await login(values);
      if (session.requiresCompanySelection) {
        setCompanyQuery('');
        setCompanySelection({ token: session.selectionToken, companies: session.companies });
      } else {
        await onAuthenticated(session.token);
      }
    } catch (loginError) {
      setError(loginError instanceof ApiError ? loginError.message : 'Unable to connect to the communication server.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCompanySelection(company: LoginCompany) {
    if (!companySelection) return;
    setSelectingCompanyId(company.id);
    setError('');
    try {
      const session = await selectLoginCompany(companySelection.token, company.id);
      await onAuthenticated(session.token);
    } catch (selectionError) {
      setError(selectionError instanceof ApiError ? selectionError.message : 'The company could not be opened.');
    } finally {
      setSelectingCompanyId(null);
    }
  }

  if (companySelection) {
    return (
      <ScrollView contentContainerStyle={[styles.loginPage, { backgroundColor: theme.header }]} keyboardShouldPersistTaps="handled">
        <View style={[styles.loginInner, styles.loginPanel, { backgroundColor: theme.surface }]}>
          <View style={styles.loginHeading}>
            <Text accessibilityRole="header" style={[styles.screenTitle, { color: theme.headerText }]}>Choose an organization</Text>
            <Text style={[styles.screenSubtitle, { color: theme.muted }]}>{companySelection.companies.length} available workspaces</Text>
          </View>
          {companySelection.companies.length > 3 ? <Field label="Find an organization" value={companyQuery} onChangeText={setCompanyQuery} /> : null}
          <View style={styles.companyChoiceList}>
            {companySelection.companies.filter(({ name }) => name.toLowerCase().includes(companyQuery.trim().toLowerCase())).map((company) => (
              <Pressable
                key={company.id}
                accessibilityRole="button"
                accessibilityLabel={`Continue with ${company.name}`}
                disabled={Boolean(selectingCompanyId)}
                onPress={() => handleCompanySelection(company)}
                style={({ pressed }) => [styles.companyChoiceCard, { backgroundColor: theme.surface, borderColor: theme.border }, pressed && styles.pressed, selectingCompanyId && styles.disabled]}
              >
                <View style={[styles.companyChoiceIcon, { backgroundColor: theme.avatar }]}><Text style={[styles.companyChoiceInitials, { color: theme.accent }]}>{companyInitials(company.name)}</Text></View>
                <View style={styles.flex}>
                  <Text style={[styles.companyChoiceName, { color: theme.text }]}>{company.name}</Text>
                  <Text style={[styles.companyChoiceRole, { color: theme.muted }]}>{company.role === 'super_admin' ? 'Super Admin' : company.role === 'company_admin' ? 'Company Admin' : 'User'}</Text>
                </View>
                {selectingCompanyId === company.id ? <ActivityIndicator size="small" color={theme.accent} /> : <Text style={[styles.companyChoiceArrow, { color: theme.accent }]}>›</Text>}
              </Pressable>
            ))}
          </View>
          {error ? <FeedbackMessage type="error" message={error} /> : null}
          <Pressable accessibilityRole="button" onPress={() => { setCompanySelection(null); setValues({ ...values, password: '' }); setError(''); }} style={({ pressed }) => [styles.backToLoginButton, pressed && styles.pressed]}>
            <Text style={[styles.backToLoginText, { color: theme.accent }]}>Sign in with a different account</Text>
          </Pressable>
          {onCancel ? <Pressable accessibilityRole="button" disabled={Boolean(selectingCompanyId)} onPress={onCancel} style={styles.backToLoginButton}>
            <Text style={[styles.backToLoginText, { color: theme.accent }]}>Keep current organization</Text>
          </Pressable> : null}
        </View>
      </ScrollView>
    );
  }

  const brandName = company?.name ?? 'Company';

  const loginForm = (
    <View style={[styles.loginPanel, isWideLogin && styles.loginPanelWide, { backgroundColor: theme.surface }]}>
            <View style={styles.loginHeading}>
              <Text accessibilityRole="header" style={[styles.screenTitle, { color: theme.headerText }]}>{onCancel ? 'Switch organization' : 'Sign in to Nexochat'}</Text>
              <Text style={[styles.screenSubtitle, { color: theme.muted }]}>{onCancel ? 'Sign in to the organization you want to open.' : 'Open your Team and Studio workspace.'}</Text>
            </View>
            <View style={styles.segmentedControl}>
              <Segment label="Mobile number" selected={values.loginMethod === 'mobile'} onPress={() => {
                if (values.loginMethod !== 'mobile') setValues({ ...values, loginMethod: 'mobile', identifier: '' });
                setError('');
              }} />
              <Segment label="Username" selected={values.loginMethod === 'username'} onPress={() => {
                if (values.loginMethod !== 'username') setValues({ ...values, loginMethod: 'username', identifier: '' });
                setError('');
              }} />
            </View>
            {values.loginMethod === 'mobile' ? (
              <PhoneIdentityField label="Mobile number" dialCode={values.dialCode} onDialCodeChange={(dialCode) => setValues({ ...values, dialCode })} value={values.identifier} onChangeText={(identifier) => setValues({ ...values, identifier })} />
            ) : (
              <Field label="Username" autoCapitalize="none" autoCorrect={false} maxLength={80} value={values.identifier} onChangeText={(identifier) => setValues({ ...values, identifier })} />
            )}
            <Field label="Password" value={values.password} onChangeText={(password) => setValues({ ...values, password })} secureTextEntry={!showPassword} autoCapitalize="none" rightAction={<IconButton label={showPassword ? 'Hide password' : 'Show password'} onPress={() => setShowPassword(!showPassword)} icon={showPassword ? <EyeOff size={19} color={theme.muted} /> : <Eye size={19} color={theme.muted} />} />} />
            {error ? <FeedbackMessage type="error" message={error} /> : null}
            <Pressable accessibilityRole="button" accessibilityState={{ expanded: showPasswordHelp }}
              onPress={() => setShowPasswordHelp(!showPasswordHelp)} style={styles.backToLoginButton}>
              <Text style={[styles.backToLoginText, { color: theme.accent }]}>Forgot password?</Text>
            </Pressable>
            {showPasswordHelp ? <Text style={{ color: theme.muted }}>Ask your workspace administrator to reset your password.</Text> : null}
            <PrimaryButton label="Sign in" loading={submitting} onPress={handleLogin} />
            {onCancel ? <Pressable accessibilityRole="button" disabled={submitting} onPress={onCancel} style={styles.backToLoginButton}>
              <Text style={[styles.backToLoginText, { color: theme.accent }]}>Keep current organization</Text>
            </Pressable> : null}
    </View>
  );

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={[styles.loginPage, isWideLogin && styles.loginPageWide, { backgroundColor: theme.header }]} keyboardShouldPersistTaps="handled">
        {isWideLogin ? (
          <View style={[styles.loginSplitShell, { backgroundColor: theme.page }]}>
            <View style={[styles.loginStoryPanel, { backgroundColor: theme.header }]}>
              <View style={styles.loginStoryBrand}>
                <View style={[styles.brandMark, { backgroundColor: theme.accent }]}><Text style={styles.brandMarkText}>{companyInitials(brandName)}</Text></View>
                <View style={styles.flex}>
                  <Text style={[styles.loginStoryCompany, { color: theme.headerText }]}>{brandName}</Text>
                  <Text style={[styles.productLabel, { color: theme.headerMuted }]}>Nexochat workspace</Text>
                </View>
              </View>
              <View style={styles.loginStoryCopy}>
                <Text style={[styles.loginStoryTitle, { color: theme.headerText }]}>One workspace for everyone you work with.</Text>
                <Text style={[styles.loginStoryText, { color: theme.headerMuted }]}>Chat, call, and share files securely with your company in one focused place.</Text>
              </View>
              <View style={[styles.loginTrustPill, { backgroundColor: theme.headerRaised }]}>
                <View style={[styles.loginTrustDot, { backgroundColor: theme.accent }]} />
                <Text style={[styles.loginTrustText, { color: theme.headerText }]}>Private company communication</Text>
              </View>
            </View>
            <View style={[styles.loginFormStage, { backgroundColor: theme.page }]}>{loginForm}</View>
          </View>
        ) : (
          <View style={styles.loginInner}>
            <View style={styles.loginHero}>
              <View style={[styles.brandMark, { backgroundColor: theme.accent }]}><Text style={styles.brandMarkText}>{companyInitials(brandName)}</Text></View>
              <View style={styles.flex}>
                <Text style={[styles.companyName, { color: theme.headerText }]}>{brandName}</Text>
                <Text style={[styles.productLabel, { color: theme.headerMuted }]}>Nexochat workspace</Text>
              </View>
            </View>
            {loginForm}
          </View>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function PeopleDirectoryScreen({ token, initialView, pendingDeepLink, onPendingDeepLinkHandled, onRequestCompanySwitch, onSwitchOrganization, onBack, onManageUsers, onOpenStudio, onLogout }: { token: string; initialView: TeamShortcut; pendingDeepLink: PendingDeepLink | null; onPendingDeepLinkHandled: () => void; onRequestCompanySwitch: CompanySwitchHandler; onSwitchOrganization: () => void; onBack?: () => void; onManageUsers?: () => void; onOpenStudio?: () => void; onLogout: () => Promise<void> }) {
  const { theme } = useTheme();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const isDesktopWorkspace = Platform.OS === 'web' && width >= 900;
  const [workspaceTab, setWorkspaceTab] = useState<'chats' | 'calendar' | 'calls' | 'settings'>(
    initialView === 'calls' ? 'calls' : initialView === 'meetings' || initialView === 'schedule' ? 'calendar' : 'chats');
  const [chatFilter, setChatFilter] = useState<'direct' | 'groups'>('direct');
  const [showDirectory, setShowDirectory] = useState(initialView === 'people');
  const [directoryQuery, setDirectoryQuery] = useState('');
  const [onlineOnly, setOnlineOnly] = useState(false);
  const [chatQuery, setChatQuery] = useState('');
  const [showMeetingForm, setShowMeetingForm] = useState(initialView === 'schedule');
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [meetingForm, setMeetingForm] = useState(emptyMeetingForm);
  const [editingMeetingId, setEditingMeetingId] = useState<string | null>(null);
  const [meetingParticipantSearch, setMeetingParticipantSearch] = useState('');
  const [meetingNotice, setMeetingNotice] = useState('');
  const [callHistory, setCallHistory] = useState<Call[]>([]);
  const [callFilter, setCallFilter] = useState<'All calls' | 'Missed' | 'Outgoing'>('All calls');
  const [loadingCalls, setLoadingCalls] = useState(false);
  const [selectedPerson, setSelectedPerson] = useState<DirectoryUser | null>(null);
  const [selectedGroup, setSelectedGroup] = useState<GroupConversation | null>(null);
  const [showCreateGroup, setShowCreateGroup] = useState(false);
  const [showInbox, setShowInbox] = useState(false);
  const [ringtone, setRingtone] = useState<RingtoneId>('classic');
  const [company, setCompany] = useState<Company | null>(null);
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [people, setPeople] = useState<DirectoryUser[]>([]);
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [error, setError] = useState('');
  const [incomingCall, setIncomingCall] = useState<Call | null>(null);
  const [callSession, setCallSession] = useState<CallSession | null>(null);
  const [callBusy, setCallBusy] = useState(false);
  const [answeringCallId, setAnsweringCallId] = useState<string | null>(null);
  const notificationSnapshot = useRef<Map<string, string | null>>(new Map());
  const notifiedMessageIds = useRef<Set<string>>(new Set());
  const notificationInitialized = useRef(false);
  const dismissedCallIds = useRef<Set<string>>(new Set());

  const unreadTotal = conversations.reduce((total, item) => total + Number(item.unread_count || 0), 0);
  const groupConversations = conversations.filter((conversation) => conversation.conversation_type === 'group');
  const unreadByPersonId = useMemo(() => new Map(
    conversations
      .filter((conversation) => conversation.conversation_type === 'direct' && conversation.participant_id)
      .map((conversation) => [conversation.participant_id!, Number(conversation.unread_count || 0)]),
  ), [conversations]);
  const unreadByConversationId = useMemo(() => new Map(
    conversations.map((conversation) => [conversation.id, Number(conversation.unread_count || 0)]),
  ), [conversations]);
  const sortedPeople = useMemo(() => {
    const recentChatRank = new Map(
      conversations
        .filter((conversation) => conversation.conversation_type === 'direct' && conversation.last_message_at && conversation.participant_id)
        .map((conversation, index) => [conversation.participant_id, index]),
    );

    return people
      .map((person, originalIndex) => ({ person, originalIndex }))
      .sort((left, right) => {
        const leftRank = recentChatRank.get(left.person.id);
        const rightRank = recentChatRank.get(right.person.id);
        if (leftRank !== undefined && rightRank !== undefined) return leftRank - rightRank;
        if (leftRank !== undefined) return -1;
        if (rightRank !== undefined) return 1;
        return left.originalIndex - right.originalIndex;
      })
      .map(({ person }) => person);
  }, [people, conversations]);
  const directoryPeople = sortedPeople.filter((person) => (!onlineOnly || person.is_online)
    && [person.first_name, person.last_name, person.job_title, ...(person.department_names ?? [])].filter(Boolean)
      .join(' ').toLowerCase().includes(directoryQuery.trim().toLowerCase()));
  const meetingCandidates = useMemo(() => sortedPeople.filter((person) => person.id !== currentUser?.id), [sortedPeople, currentUser?.id]);
  const filteredMeetingCandidates = useMemo(() => {
    const query = meetingParticipantSearch.trim().toLowerCase();
    if (!query) return meetingCandidates;
    return meetingCandidates.filter((person) => [person.first_name, person.last_name, person.job_title, ...(person.department_names || [])]
      .filter(Boolean).join(' ').toLowerCase().includes(query));
  }, [meetingCandidates, meetingParticipantSearch]);

  function selectConversation(conversation: ConversationSummary) {
    setShowInbox(false);
    setShowCreateGroup(false);
    setIncomingCall(null);
    if (conversation.conversation_type === 'group') {
      setSelectedPerson(null);
      setSelectedGroup({
        id: conversation.id,
        group_id: conversation.group_id!,
        conversation_type: 'group',
        title: conversation.title || conversation.group_name || 'Group',
        group_name: conversation.group_name || conversation.title || 'Group',
        group_description: conversation.group_description,
        member_count: conversation.member_count,
        created_at: conversation.created_at,
        last_message_at: conversation.last_message_at,
      });
    } else if (conversation.participant_id && conversation.participant_first_name) {
      setSelectedGroup(null);
      setSelectedPerson({
        id: conversation.participant_id,
        first_name: conversation.participant_first_name,
        last_name: conversation.participant_last_name,
        job_title: conversation.participant_job_title,
        profile_photo_url: conversation.participant_profile_photo_url,
        department_names: [],
        is_online: Boolean(conversation.participant_is_online),
        last_seen_at: conversation.participant_last_seen_at,
      });
    }
  }

  async function openConversationById(accessToken: string, conversationId: string, fallbackCall?: Call) {
    const items = await getConversations(accessToken);
    if (accessToken === token) setConversations(items);
    const conversation = items.find((item) => item.id === conversationId);
    if (conversation) {
      selectConversation(conversation);
      return;
    }
    if (fallbackCall?.group_id) {
      setSelectedPerson(null);
      setSelectedGroup({
        id: fallbackCall.conversation_id,
        group_id: fallbackCall.group_id,
        conversation_type: 'group',
        title: fallbackCall.group_name || 'Group',
        group_name: fallbackCall.group_name || 'Group',
        group_description: null,
        member_count: fallbackCall.participant_ids?.length || 2,
        created_at: fallbackCall.created_at,
        last_message_at: null,
      });
      return;
    }
    if (fallbackCall?.created_by) {
      setSelectedGroup(null);
      setSelectedPerson({
        id: fallbackCall.created_by,
        first_name: fallbackCall.caller_first_name || 'Colleague',
        last_name: fallbackCall.caller_last_name || null,
        job_title: null,
        profile_photo_url: null,
        department_names: [],
        is_online: false,
        last_seen_at: null,
      });
    }
  }

  function inAnotherCompany(companyId?: string) {
    return Boolean(companyId && currentUser?.company_id && companyId !== currentUser.company_id);
  }

  async function switchToCompanyIfNeeded(companyId?: string, companyName?: string | null, deepLink?: PendingDeepLink) {
    return companyId && inAnotherCompany(companyId) ? onRequestCompanySwitch(companyId, companyName, deepLink) : token;
  }

  async function loadNotifications() {
    try {
      const items = await getConversations(token);
      await Promise.allSettled(items
        .filter((item) => item.last_message_id && notificationSnapshot.current.get(item.id) !== item.last_message_id)
        .map((item) => markConversationDelivered(token, item.id)));
      if (notificationInitialized.current && Platform.OS === 'web' && !webPushSubscriptionKnown() && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        items.forEach((item) => {
          const lastMessageId = item.last_message_id;
          const previousMessageId = notificationSnapshot.current.get(item.id);
          const isNewUnreadMessage = item.unread_count > 0
            && lastMessageId
            && previousMessageId !== item.last_message_id
            && !notifiedMessageIds.current.has(lastMessageId)
            && selectedPerson?.id !== item.participant_id
            && selectedGroup?.id !== item.id;
          if (isNewUnreadMessage) {
            const senderName = item.conversation_type === 'group'
              ? item.group_name || item.title || 'Group'
              : [item.participant_first_name, item.participant_last_name].filter(Boolean).join(' ');
            const body = item.last_message_type === 'text'
              ? item.last_message_content || 'New message'
              : item.last_message_type === 'audio' ? 'Sent a voice message' : 'Sent an attachment';
            new Notification(senderName, { body, tag: `bizchat-${item.id}` });
            notifiedMessageIds.current.add(lastMessageId);
          }
        });
      }
      items.forEach((item) => notificationSnapshot.current.set(item.id, item.last_message_id));
      notificationInitialized.current = true;
      setConversations(items);
    } catch (notificationError) {
      if (notificationError instanceof ApiError && notificationError.status === 401) await onLogout();
    }
  }

  async function loadPeople(showRefresh = false) {
    if (showRefresh) setRefreshing(true);
    else setLoading(true);
    setError('');
    try {
      const [companyResult, peopleResult, currentUserResult] = await Promise.all([
        getCurrentCompany(token),
        getDirectoryUsers(token),
        getCurrentUser(token),
      ]);
      setCompany(companyResult);
      setPeople(peopleResult);
      setCurrentUser(currentUserResult);
    } catch (loadError) {
      if (loadError instanceof ApiError && loadError.status === 401) await onLogout();
      else setError(loadError instanceof ApiError ? loadError.message : 'People could not be loaded.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  async function changeProfilePhoto() {
    if (uploadingPhoto) return;
    const result = await DocumentPicker.getDocumentAsync({ type: ['image/jpeg', 'image/png', 'image/webp'], multiple: false, copyToCacheDirectory: true });
    if (result.canceled || !result.assets[0]) return;
    const asset = result.assets[0];
    if (asset.size && asset.size > 3 * 1024 * 1024) {
      setError('Profile photos must be 3 MB or smaller.');
      return;
    }
    setUploadingPhoto(true);
    setError('');
    try {
      const updated = Platform.OS === 'web' && asset.file
        ? await uploadProfilePhoto(token, asset.file, asset.name || 'profile-photo.jpg')
        : await uploadProfilePhotoFromUri(token, asset.uri, asset.name || 'profile-photo.jpg', asset.mimeType || 'image/jpeg');
      setCurrentUser((current) => current ? { ...current, profile_photo_url: updated.profile_photo_url } : current);
    } catch (photoError) {
      if (photoError instanceof ApiError && photoError.status === 401) await onLogout();
      else setError(photoError instanceof ApiError ? photoError.message : 'The profile photo could not be uploaded.');
    } finally {
      setUploadingPhoto(false);
    }
  }

  async function loadMeetingsList(accessToken = token) {
    try {
      setMeetings(await getMeetings(accessToken));
    } catch (meetingError) {
      if (meetingError instanceof ApiError && meetingError.status === 401) await onLogout();
      else setError(meetingError instanceof ApiError ? meetingError.message : 'Meetings could not be loaded.');
    }
  }

  useEffect(() => {
    if (workspaceTab === 'calendar') void loadMeetingsList();
  }, [workspaceTab, token]);

  function resetMeetingEditor() {
    setMeetingForm(emptyMeetingForm());
    setEditingMeetingId(null);
    setMeetingParticipantSearch('');
    setShowMeetingForm(false);
  }

  function openMeetingEditor(meeting: Meeting) {
    if (meeting.organizer_id !== currentUser?.id) return;
    const startsAt = new Date(meeting.starts_at);
    setMeetingForm({
      title: meeting.title,
      date: localDateValue(startsAt),
      time: `${String(startsAt.getHours()).padStart(2, '0')}:${String(startsAt.getMinutes()).padStart(2, '0')}`,
      duration: String(meeting.duration_minutes),
      notes: meeting.notes || '',
      joinUrl: meeting.join_url || '',
      participantIds: meeting.participants.map((participant) => participant.id),
    });
    setEditingMeetingId(meeting.id);
    setMeetingParticipantSearch('');
    setMeetingNotice('');
    setError('');
    setShowMeetingForm(true);
  }

  async function saveMeeting() {
    const title = meetingForm.title.trim();
    const durationMinutes = Number(meetingForm.duration);
    const startsAt = new Date(`${meetingForm.date}T${meetingForm.time}:00`);
    const participantIds = meetingForm.participantIds;
    const joinUrl = meetingForm.joinUrl.trim();
    const participants = sortedPeople
      .filter((person) => meetingForm.participantIds.includes(person.id))
      .map((person) => person.id);
    if (title.length < 2) {
      setError('Enter a meeting title.');
      return;
    }
    if (Number.isNaN(startsAt.getTime())) {
      setError('Enter a valid meeting date and time.');
      return;
    }
    if (!Number.isFinite(durationMinutes) || durationMinutes < 5 || durationMinutes > 480) {
      setError('Meeting duration must be between 5 and 480 minutes.');
      return;
    }
    if (participants.length === 0) {
      setError('Select at least one participant.');
      return;
    }
    if (joinUrl && !/^https:\/\//i.test(joinUrl)) {
      setError('Enter an HTTPS meeting link.');
      return;
    }
    try {
      const saved = editingMeetingId ? await updateMeeting(token, editingMeetingId, {
        title,
        startsAt: startsAt.toISOString(),
        durationMinutes,
        notes: meetingForm.notes.trim(),
        joinUrl: joinUrl || null,
        participantIds,
      }) : await createMeeting(token, {
        title,
        startsAt: startsAt.toISOString(),
        durationMinutes,
        notes: meetingForm.notes.trim(),
        joinUrl: joinUrl || null,
        participantIds,
      });
      setMeetings((current) => [...current.filter((meeting) => meeting.id !== saved.id), saved]
        .sort((left, right) => left.starts_at.localeCompare(right.starts_at)));
      const wasEditing = Boolean(editingMeetingId);
      resetMeetingEditor();
      setMeetingNotice(`Meeting ${wasEditing ? 'updated' : 'created'} and ${participants.length} participant${participants.length === 1 ? '' : 's'} notified.`);
      setError('');
    } catch (meetingError) {
      if (meetingError instanceof ApiError && meetingError.status === 401) await onLogout();
      else setError(meetingError instanceof ApiError ? meetingError.message : `The meeting could not be ${editingMeetingId ? 'updated' : 'created'}.`);
    }
  }

  function toggleMeetingParticipant(participantId: string) {
    setMeetingForm((current) => ({
      ...current,
      participantIds: current.participantIds.includes(participantId)
        ? current.participantIds.filter((id) => id !== participantId)
        : [...current.participantIds, participantId],
    }));
  }

  function toggleVisibleMeetingParticipants() {
    const visibleIds = filteredMeetingCandidates.map((person) => person.id);
    const allVisibleSelected = visibleIds.length > 0 && visibleIds.every((id) => meetingForm.participantIds.includes(id));
    setMeetingForm((current) => ({
      ...current,
      participantIds: allVisibleSelected
        ? current.participantIds.filter((id) => !visibleIds.includes(id))
        : [...new Set([...current.participantIds, ...visibleIds])],
    }));
  }

  async function removeMeeting(meetingId: string) {
    try {
      await deleteMeeting(token, meetingId);
      setMeetings((current) => current.filter((meeting) => meeting.id !== meetingId));
      setMeetingNotice('Meeting removed.');
      setError('');
    } catch (meetingError) {
      if (meetingError instanceof ApiError && meetingError.status === 401) await onLogout();
      else setError(meetingError instanceof ApiError ? meetingError.message : 'The meeting could not be removed.');
    }
  }

  async function loadCallHistory() {
    setLoadingCalls(true);
    setError('');
    try {
      setCallHistory(await getCallHistory(token));
    } catch (historyError) {
      if (historyError instanceof ApiError && historyError.status === 401) await onLogout();
      else setError(historyError instanceof ApiError ? historyError.message : 'Previous calls could not be loaded.');
    } finally {
      setLoadingCalls(false);
    }
  }

  useEffect(() => {
    if (workspaceTab === 'calls') void loadCallHistory();
  }, [workspaceTab, token]);

  useEffect(() => {
    if (Platform.OS !== 'android') return undefined;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (callSession || incomingCall) return true;
      if (selectedPerson) {
        setSelectedPerson(null);
        void loadNotifications();
        return true;
      }
      if (selectedGroup) {
        setSelectedGroup(null);
        void loadNotifications();
        return true;
      }
      if (showCreateGroup) {
        setShowCreateGroup(false);
        return true;
      }
      if (showInbox) {
        setShowInbox(false);
        return true;
      }
      if (showDirectory) {
        setShowDirectory(false);
        return true;
      }
      if (showMeetingForm) {
        setShowMeetingForm(false);
        return true;
      }
      if (onBack) {
        onBack();
        return true;
      }
      return false;
    });
    return () => subscription.remove();
  }, [callSession, incomingCall, onBack, selectedGroup, selectedPerson, showCreateGroup, showDirectory, showInbox, showMeetingForm]);

  useEffect(() => {
    loadPeople();
  }, [token]);

  useEffect(() => {
    sessionStorage.getItem(RINGTONE_KEY).then((saved) => {
      if (saved && RINGTONE_OPTIONS.some((option) => option.id === saved)) setRingtone(saved as RingtoneId);
    }).catch(() => {});
  }, []);

  function changeRingtone(next: RingtoneId) {
    setRingtone(next);
    sessionStorage.setItem(RINGTONE_KEY, next).catch(() => {});
  }

  useEffect(() => {
    loadNotifications();
    const interval = setInterval(loadNotifications, 5000);
    return () => clearInterval(interval);
  }, [token, selectedPerson?.id, selectedGroup?.id]);

  useEffect(() => {
    if (!pendingDeepLink || (pendingDeepLink.companyId && !currentUser)) return;
    let active = true;
    async function openPendingDeepLink() {
      let handled = false;
      try {
        let activeToken = token;
        if (pendingDeepLink?.companyId) {
          activeToken = await switchToCompanyIfNeeded(pendingDeepLink.companyId, pendingDeepLink.companyName, pendingDeepLink);
          if (activeToken !== token) return;
        }
        if (pendingDeepLink?.conversationId) {
          await openConversationById(activeToken, pendingDeepLink.conversationId);
        } else if (pendingDeepLink?.callId) {
          const call = await getCall(activeToken, pendingDeepLink.callId);
          if (call.conversation_id) await openConversationById(activeToken, call.conversation_id, call);
        } else if (pendingDeepLink?.meetingId) {
          setShowDirectory(false);
          setWorkspaceTab('calendar');
          await loadMeetingsList(activeToken);
        }
        handled = true;
      } catch (deepLinkError) {
        if (deepLinkError instanceof ApiError && deepLinkError.status === 401) await onLogout();
        handled = true;
      } finally {
        if (active && handled) onPendingDeepLinkHandled();
      }
    }
    void openPendingDeepLink();
    return () => { active = false; };
  }, [pendingDeepLink, token, currentUser?.company_id]);

  async function refreshIncomingCall() {
    try {
      const call = await getIncomingCall(token);
      if (!callSession) setIncomingCall(call && dismissedCallIds.current.has(call.id) ? null : call);
    } catch (callError) {
      if (callError instanceof ApiError && callError.status === 401) await onLogout();
    }
  }

  useEffect(() => {
    refreshIncomingCall();
    const interval = setInterval(refreshIncomingCall, 3000);
    const socket = connectRealtime(token);
    socket.on('call:incoming', () => refreshIncomingCall());
    socket.on('message:new', () => loadNotifications());
    socket.on('meeting:created', (meeting) => {
      setMeetings((current) => [...current.filter((item) => item.id !== meeting.id), meeting]
        .sort((left, right) => left.starts_at.localeCompare(right.starts_at)));
      const organizerName = [meeting.organizer_first_name, meeting.organizer_last_name].filter(Boolean).join(' ') || 'A colleague';
      setMeetingNotice(`${organizerName} invited you to ${meeting.title}.`);
      if (Platform.OS === 'web' && !webPushSubscriptionKnown() && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        new Notification(company?.name || 'Nexochat', { body: `${organizerName} invited you to ${meeting.title}`, tag: `meeting-${meeting.id}` });
      }
    });
    socket.on('meeting:updated', (meeting) => {
      setMeetings((current) => [...current.filter((item) => item.id !== meeting.id), meeting]
        .sort((left, right) => left.starts_at.localeCompare(right.starts_at)));
      const organizerName = [meeting.organizer_first_name, meeting.organizer_last_name].filter(Boolean).join(' ') || 'A colleague';
      setMeetingNotice(`${organizerName} updated ${meeting.title}.`);
      if (Platform.OS === 'web' && !webPushSubscriptionKnown() && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        new Notification(company?.name || 'Nexochat', { body: `${organizerName} updated ${meeting.title}`, tag: `meeting-${meeting.id}` });
      }
    });
    socket.on('presence:update', ({ userId, isOnline, lastSeenAt }) => {
      setPeople((current) => current.map((person) => person.id === userId
        ? { ...person, is_online: isOnline, last_seen_at: lastSeenAt }
        : person));
      setSelectedPerson((current) => current?.id === userId
        ? { ...current, is_online: isOnline, last_seen_at: lastSeenAt }
        : current);
    });
    socket.on('call:updated', (call) => {
      if (incomingCall?.id === call.id && call.status !== 'ringing') setIncomingCall(null);
      setCallSession((current) => {
        if (!current || current.call.id !== call.id) return current;
        if (!['ringing', 'ongoing'].includes(call.status)) return null;
        return { ...current, call: { ...current.call, ...call } };
      });
    });
    return () => { clearInterval(interval); socket.disconnect(); };
  }, [token, incomingCall?.id, callSession?.call.id, company?.name]);

  useEffect(() => {
    if (!callSession) return undefined;
    const interval = setInterval(async () => {
      try {
        const call = await getCall(token, callSession.call.id);
        setCallSession((current) => {
          if (!current || current.call.id !== call.id) return current;
          if (!['ringing', 'ongoing'].includes(call.status)) return null;
          return { ...current, call: { ...current.call, ...call } };
        });
      } catch { /* LiveKit handles transient media reconnects independently. */ }
    }, 2500);
    return () => clearInterval(interval);
  }, [callSession?.call.id, token]);

  async function beginCall(callType: CallType, conversationId: string, person: DirectoryUser) {
    setCallBusy(true);
    setError('');
    let createdCallId: string | null = null;
    try {
      const call = await startCall(token, conversationId, person.id, callType);
      createdCallId = call.id;
      const displayName = [person.first_name, person.last_name].filter(Boolean).join(' ');
      setCallSession(await getCallSession(token, call.id, displayName, person.profile_photo_url));
      setSelectedPerson(null);
    } catch (callError) {
      if (createdCallId) await endCall(token, createdCallId, 'failed').catch(() => {});
      setError(callError instanceof ApiError ? callError.message : 'The call could not be started.');
    } finally {
      setCallBusy(false);
    }
  }

  async function beginGroupCall(callType: CallType, conversationId: string, group: GroupConversation) {
    setCallBusy(true);
    setError('');
    let createdCallId: string | null = null;
    try {
      const call = await startCall(token, conversationId, undefined, callType);
      createdCallId = call.id;
      setCallSession(await getCallSession(token, call.id, group.group_name));
      setSelectedGroup(null);
    } catch (callError) {
      if (createdCallId) await endCall(token, createdCallId, 'failed').catch(() => {});
      setError(callError instanceof ApiError ? callError.message : 'The group call could not be started.');
    } finally {
      setCallBusy(false);
    }
  }

  async function answerIncomingCall() {
    if (!incomingCall) return;
    setCallBusy(true);
    const answeredCall = incomingCall;
    const callId = answeredCall.id;
    setAnsweringCallId(callId);
    let activeToken = token;
    try {
      activeToken = await switchToCompanyIfNeeded(answeredCall.company_id, answeredCall.company_name);
      const call = await respondToCall(activeToken, callId, 'accept');
      await Promise.race([
        stopCallToneAudio().catch(() => {}),
        new Promise((resolve) => setTimeout(resolve, 400)),
      ]);
      const displayName = answeredCall.group_name || [answeredCall.caller_first_name, answeredCall.caller_last_name].filter(Boolean).join(' ');
      setCallSession(await getCallSession(activeToken, call.id, displayName, answeredCall.caller_profile_photo_url));
      setIncomingCall(null);
      setSelectedPerson(null);
      setSelectedGroup(null);
    } catch (callError) {
      if (callError instanceof ApiError && callError.code === 'switch_cancelled') dismissedCallIds.current.add(callId);
      else await endCall(activeToken, callId, 'failed').catch(() => {});
      setIncomingCall(null);
      setError(callError instanceof ApiError ? callError.message : 'The call could not be answered.');
    } finally {
      setAnsweringCallId(null);
      setCallBusy(false);
    }
  }

  async function declineIncomingCall() {
    if (!incomingCall) return;
    setCallBusy(true);
    const declinedCall = incomingCall;
    const callId = declinedCall.id;
    setIncomingCall(null);
    try {
      // Linked accounts can decline from any organization without switching to it.
      dismissedCallIds.current.add(callId);
      await respondToCall(token, callId, 'decline');
      stopCallToneAudio().catch(() => {});
    } finally {
      setCallBusy(false);
    }
  }

  async function messageIncomingCall() {
    if (!incomingCall) return;
    setCallBusy(true);
    const call = incomingCall;
    const deepLink = { companyId: call.company_id, conversationId: call.conversation_id, type: 'incoming_call_message' };
    setIncomingCall(null);
    try {
      await stopCallToneAudio().catch(() => {});
      if (inAnotherCompany(call.company_id)) {
        dismissedCallIds.current.add(call.id);
        await switchToCompanyIfNeeded(call.company_id, call.company_name, deepLink);
        return;
      }
      await openConversationById(token, call.conversation_id, call);
    } catch (messageError) {
      setError(messageError instanceof ApiError ? messageError.message : 'The caller chat could not be opened.');
    } finally {
      setCallBusy(false);
    }
  }

  async function leaveCall() {
    if (!callSession) return;
    const callId = callSession.call.id;
    setCallSession(null);
    await endCall(token, callId, 'completed').catch(() => {});
  }

  if (callSession) return <CallRoom session={callSession} onEnd={leaveCall} avatar={<ProfileAvatar token={token} photoUrl={callSession.displayPhotoUrl} initials={companyInitials(callSession.displayName)} size={116} />} />;

  if (incomingCall) {
    return <IncomingCallScreen token={token} call={incomingCall} callerPhotoUrl={incomingCall.caller_profile_photo_url || people.find((person) => person.id === incomingCall.created_by)?.profile_photo_url} busy={callBusy} preserveAudioSession={answeringCallId === incomingCall.id} ringtone={ringtone} onAnswer={answerIncomingCall} onDecline={declineIncomingCall} onMessage={messageIncomingCall} />;
  }

  if (selectedPerson) {
    return <DirectChatScreen key={selectedPerson.id} token={token} person={selectedPerson} callBusy={callBusy} conversations={conversations}
      onSelectConversation={selectConversation} onStartCall={(callType, conversationId) => beginCall(callType, conversationId, selectedPerson)}
      onBack={() => { setSelectedPerson(null); loadNotifications(); }} onLogout={onLogout} />;
  }

  if (selectedGroup) {
    return <DirectChatScreen key={selectedGroup.id} token={token} group={selectedGroup} callBusy={callBusy} conversations={conversations}
      onSelectConversation={selectConversation} onStartCall={(callType, conversationId) => beginGroupCall(callType, conversationId, selectedGroup)}
      onBack={() => { setSelectedGroup(null); loadNotifications(); }} onLogout={onLogout} />;
  }

  if (showCreateGroup) {
    return <CreateGroupScreen token={token} people={people} onCreated={(group) => { setShowCreateGroup(false); setSelectedGroup(group); loadNotifications(); }} onBack={() => setShowCreateGroup(false)} onLogout={onLogout} />;
  }

  if (showInbox) {
    return <ConversationInboxScreen token={token} conversations={conversations} userId={currentUser?.id}
      onSelect={selectConversation} onRefresh={loadNotifications} onOpenActivity={(tab) => {
        setShowInbox(false);
        setShowDirectory(false);
        setWorkspaceTab(tab);
      }} onBack={() => setShowInbox(false)} />;
  }

  const visibleConversations = conversations.filter((item) => (chatFilter === 'groups' ? item.conversation_type === 'group' : item.conversation_type === 'direct')
    && [item.title, item.group_name, item.participant_first_name, item.participant_last_name].filter(Boolean)
      .join(' ').toLowerCase().includes(chatQuery.trim().toLowerCase()));
  const isMissedCall = (call: Call) => call.created_by !== currentUser?.id && (call.status === 'missed' || call.participant_status === 'missed');
  const visibleCalls = callHistory.filter((call) => callFilter === 'All calls'
    || (callFilter === 'Missed' ? isMissedCall(call) : call.created_by === currentUser?.id));
  const navColor = (active: boolean) => active ? (isDesktopWorkspace ? theme.headerText : theme.accent) : (isDesktopWorkspace ? theme.headerMuted : theme.muted);

  function navButton(key: 'chats' | 'people' | 'calendar' | 'calls' | 'settings' | 'admin' | 'logout', compact = false) {
    const active = showDirectory ? key === 'people' : key === workspaceTab;
    const label = key === 'admin' ? 'Admin' : key === 'logout' ? 'Log out' : key[0].toUpperCase() + key.slice(1);
    const icon = key === 'chats' ? <MessageCircle size={compact ? 21 : 18} color={navColor(active)} />
      : key === 'people' ? <Users size={compact ? 21 : 18} color={navColor(active)} />
      : key === 'calendar' ? <CalendarDays size={compact ? 21 : 18} color={navColor(active)} />
      : key === 'calls' ? <Phone size={compact ? 21 : 18} color={navColor(active)} />
      : key === 'settings' ? <Settings size={compact ? 21 : 18} color={navColor(active)} />
      : key === 'admin' ? <ShieldCheck size={compact ? 21 : 18} color={navColor(false)} />
      : <LogOut size={compact ? 21 : 18} color={navColor(false)} />;
    const action = key === 'chats' || key === 'calendar' || key === 'calls' || key === 'settings' ? () => { setShowDirectory(false); setWorkspaceTab(key); }
      : key === 'people' ? () => { setWorkspaceTab('chats'); setShowDirectory(true); }
      : key === 'admin' ? onBack
      : onLogout;
    return (
      <Pressable key={key} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: active }} onPress={action} style={({ pressed }) => [compact ? styles.workspaceBottomItem : styles.workspaceSideItem, active && (compact ? { borderTopColor: theme.accent } : { backgroundColor: theme.headerRaised }), pressed && styles.pressed]}>
        <View style={styles.notificationButtonWrap}>{icon}</View>
        <Text style={[compact ? styles.workspaceBottomLabel : styles.workspaceSideLabel, { color: navColor(active) }]}>{label}</Text>
      </Pressable>
    );
  }

  const headerTitle = showDirectory ? 'People & groups' : workspaceTab === 'chats' ? 'Chats' : workspaceTab === 'calendar' ? 'Calendar' : workspaceTab === 'calls' ? 'Calls' : 'Settings';
  const headerSubtitle = showDirectory ? `${people.length} active colleagues`
    : workspaceTab === 'chats' ? `${conversations.length} conversations`
    : workspaceTab === 'calendar' ? `${meetings.length} scheduled meeting${meetings.length === 1 ? '' : 's'}`
    : workspaceTab === 'calls' ? `${callHistory.length} previous call${callHistory.length === 1 ? '' : 's'}`
    : 'Preferences';

  return (
    <View style={[styles.workspaceShell, { backgroundColor: theme.page }]}>
      {isDesktopWorkspace ? (
        <View style={[styles.workspaceSidebar, { backgroundColor: theme.header, paddingTop: Math.max(insets.top, 0) + 22 }]}>
          <Pressable accessibilityRole="button" accessibilityLabel="Switch organization" onPress={onSwitchOrganization} style={styles.workspaceBrand}>
            <View style={[styles.workspaceBrandMark, { backgroundColor: theme.accent }]}><Text style={[styles.workspaceBrandMarkText, { color: theme.onAccent }]}>{companyInitials(company?.name)}</Text></View>
            <View style={styles.flex}><Text numberOfLines={1} style={[styles.workspaceBrandName, { color: theme.headerText }]}>{company?.name ?? 'Nexochat'}</Text><Text style={[styles.workspaceBrandSub, { color: theme.headerMuted }]}>Nexochat workspace</Text></View>
          </Pressable>
          <View style={styles.workspaceSideNav}>{navButton('chats')}{navButton('people')}{navButton('calendar')}{navButton('calls')}{navButton('settings')}{onBack ? navButton('admin') : null}</View>
          <View style={styles.workspaceSideFooter}>{navButton('logout')}</View>
        </View>
      ) : null}
      <View style={styles.workspaceMain}>
        <ScreenHeader>
          <View style={styles.headerIdentity}>
            <Pressable accessibilityRole="button" accessibilityLabel="Change profile photo" disabled={uploadingPhoto || !currentUser} onPress={changeProfilePhoto} style={({ pressed }) => [styles.profilePhotoButton, pressed && styles.pressed]}>
              {uploadingPhoto ? <ActivityIndicator size="small" color={theme.headerText} /> : <ProfileAvatar token={token} photoUrl={currentUser?.profile_photo_url} initials={companyInitials(currentUser ? [currentUser.first_name, currentUser.last_name].filter(Boolean).join(' ') : company?.name)} size={38} />}
            </Pressable>
            <View><Text style={[styles.headerCompany, { color: theme.headerText }]}>{headerTitle}</Text><Text style={[styles.headerSection, { color: theme.headerMuted }]}>{headerSubtitle}</Text></View>
          </View>
          <View style={styles.headerActions}>
            {!isDesktopWorkspace && workspaceTab === 'settings' ? <IconButton label="Switch organization"
              onPress={onSwitchOrganization} icon={<Building2 size={20} color={theme.accent} />} /> : null}
            {showDirectory ? <IconButton label="Back to chats" onPress={() => setShowDirectory(false)} icon={<X size={20} color="#ffffff" />} dark /> : <IconButton label="Start new chat" onPress={() => setShowDirectory(true)} icon={<UserPlus size={20} color="#ffffff" />} dark />}
            {workspaceTab === 'chats' ? <IconButton label="Create group" onPress={() => setShowCreateGroup(true)} icon={<Users size={20} color="#ffffff" />} dark /> : null}
            <View style={styles.notificationButtonWrap}>
              <IconButton label="Open notifications" onPress={() => setShowInbox(true)} icon={<Bell size={20} color="#ffffff" />} dark />
              {unreadTotal > 0 ? <View style={styles.notificationBadge}><Text style={styles.notificationBadgeText}>{unreadTotal > 99 ? '99+' : unreadTotal}</Text></View> : null}
            </View>
          </View>
        </ScreenHeader>
        <ScrollView contentContainerStyle={[styles.workspaceContent, !isDesktopWorkspace && { paddingBottom: 110 }, { backgroundColor: theme.page }]}>
          <View style={styles.listInner}>
            {error ? <FeedbackMessage type="error" message={error} /> : null}
            {workspaceTab === 'chats' && !showDirectory ? (
              <>
                <Field label="Search chats" value={chatQuery} onChangeText={setChatQuery} placeholder="Person or group name" />
                <View style={[styles.workspaceSegmented, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                  <Pressable accessibilityRole="tab" accessibilityState={{ selected: chatFilter === 'direct' }} onPress={() => setChatFilter('direct')} style={[styles.workspaceSegment, chatFilter === 'direct' && { borderBottomColor: theme.accent }]}><Text style={[styles.workspaceSegmentText, { color: chatFilter === 'direct' ? theme.accent : theme.muted }]}>Direct</Text></Pressable>
                  <Pressable accessibilityRole="tab" accessibilityState={{ selected: chatFilter === 'groups' }} onPress={() => setChatFilter('groups')} style={[styles.workspaceSegment, chatFilter === 'groups' && { borderBottomColor: theme.accent }]}><Text style={[styles.workspaceSegmentText, { color: chatFilter === 'groups' ? theme.accent : theme.muted }]}>Groups</Text></Pressable>
                </View>
                {visibleConversations.length === 0 ? (
                  <View style={[styles.emptyState, { backgroundColor: theme.surface, borderColor: theme.border }]}><MessageCircle size={30} color={theme.muted} /><Text style={[styles.emptyTitle, { color: theme.text }]}>{chatQuery.trim() ? 'No matching chats' : `No ${chatFilter === 'groups' ? 'group chats' : 'direct chats'} yet`}</Text><Text style={[styles.emptyText, { color: theme.muted }]}>{chatQuery.trim() ? 'Try a different name.' : chatFilter === 'groups' ? 'Create a group to start a team conversation.' : 'Choose a colleague in People to begin.'}</Text></View>
                ) : <View style={styles.workspaceConversationList}>{visibleConversations.map((item) => {
                  const fullName = item.conversation_type === 'group' ? item.group_name || item.title || 'Group' : [item.participant_first_name, item.participant_last_name].filter(Boolean).join(' ');
                  const preview = item.last_message_type === 'text' ? item.last_message_content || 'New message' : item.last_message_type === 'audio' ? 'Voice message' : item.last_message_type ? 'Attachment' : 'Conversation started';
                  return <Pressable key={item.id} accessibilityRole="button" accessibilityLabel={`Open conversation with ${fullName}`} onPress={() => selectConversation(item)} style={({ pressed }) => [styles.workspaceConversationCard, { backgroundColor: theme.surface, borderColor: theme.border }, item.unread_count > 0 && { backgroundColor: theme.surfaceAlt }, pressed && styles.pressed]}>
                    {item.conversation_type === 'group' ? <View style={[styles.userAvatar, styles.workspaceSquareAvatar, { backgroundColor: theme.avatar }]}><Text style={[styles.userAvatarText, { color: theme.accent }]}>{companyInitials(fullName)}</Text></View> : <ProfileAvatar token={token} photoUrl={item.participant_profile_photo_url} initials={companyInitials(fullName)} />}
                    <View style={styles.userIdentity}><View style={styles.userNameRow}><Text style={[styles.userName, { color: theme.text }]}>{fullName}</Text>{item.unread_count > 0 ? <Text style={[styles.userUnreadCount, { color: theme.accent }]}>{unreadCountLabel(item.unread_count)}</Text> : null}</View><Text numberOfLines={1} style={[styles.inboxPreview, { color: theme.muted }]}>{preview}</Text></View>
                    <View style={styles.inboxMeta}>{item.last_message_at ? <Text style={[styles.inboxTime, { color: theme.muted }]}>{new Date(item.last_message_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</Text> : null}{item.unread_count > 0 ? <View style={[styles.inboxUnreadBadge, { backgroundColor: theme.accent }]}><Text style={styles.inboxUnreadText}>{item.unread_count}</Text></View> : null}</View>
                  </Pressable>;
                })}</View>}
              </>
            ) : showDirectory ? (
              <>
                <Field label="Search people" value={directoryQuery} onChangeText={setDirectoryQuery} placeholder="Name, role, or department" />
                <View style={styles.segmentedControl}>
                  <Segment label="All colleagues" selected={!onlineOnly} onPress={() => setOnlineOnly(false)} />
                  <Segment label="Online" selected={onlineOnly} onPress={() => setOnlineOnly(true)} />
                </View>
                <Pressable accessibilityRole="button" accessibilityLabel="Refresh people" disabled={refreshing} onPress={() => loadPeople(true)} style={({ pressed }) => [styles.refreshButton, pressed && styles.pressed]}>{refreshing ? <ActivityIndicator size="small" color={theme.accent} /> : <RefreshCw size={16} color={theme.accent} />}<Text style={[styles.refreshText, { color: theme.accent }]}>Refresh</Text></Pressable>
                {loading ? <ActivityIndicator color={theme.accent} style={styles.listLoader} /> : directoryPeople.length === 0 ? <View style={[styles.emptyState, { backgroundColor: theme.surface, borderColor: theme.border }]}><Users size={30} color={theme.muted} /><Text style={[styles.emptyTitle, { color: theme.text }]}>{people.length ? 'No matching colleagues' : 'No colleagues available'}</Text><Text style={[styles.emptyText, { color: theme.muted }]}>{people.length ? 'Try a different search or filter.' : 'Active colleagues will appear here.'}</Text></View> : <View style={styles.workspaceConversationList}>{directoryPeople.map((person) => {
                  const fullName = [person.first_name, person.last_name].filter(Boolean).join(' '); const unreadCount = unreadByPersonId.get(person.id) || 0;
                  return <Pressable key={person.id} accessibilityRole="button" accessibilityLabel={`Chat with ${fullName}${unreadCount > 0 ? `, ${unreadCount} unread messages` : ''}`} onPress={() => setSelectedPerson(person)} style={({ pressed }) => [styles.workspaceConversationCard, { backgroundColor: theme.surface, borderColor: theme.border }, pressed && styles.pressed]}><ProfileAvatar token={token} photoUrl={person.profile_photo_url} initials={companyInitials(fullName)} /><View style={styles.userIdentity}><View style={styles.userNameRow}><Text style={[styles.userName, { color: theme.text }, person.is_online && styles.userNameOnline]}>{fullName}</Text>{unreadCount > 0 ? <Text style={[styles.userUnreadCount, { color: theme.accent }]}>{unreadCountLabel(unreadCount)}</Text> : null}</View><Text style={[styles.userMeta, { color: theme.muted }, person.is_online && styles.presenceOnlineText]}>{person.is_online ? 'Online' : formatLastSeen(person.last_seen_at)}</Text><Text style={[styles.userMeta, { color: theme.muted }]}>{person.job_title || person.department_names?.join(', ') || 'Colleague'}</Text></View><ChevronRight size={18} color={theme.muted} /></Pressable>;
                })}</View>}
              </>
            ) : workspaceTab === 'calendar' ? (
              <>
                {meetingNotice ? <FeedbackMessage type="success" message={meetingNotice} /> : null}
                <View style={styles.workspaceSectionHead}>
                  <View style={styles.flex}><Text style={[styles.screenTitle, { color: theme.headerText }]}>Upcoming meetings</Text><Text style={[styles.screenSubtitle, { color: theme.muted }]}>Schedule and review meetings saved for this workspace.</Text></View>
                  <Pressable accessibilityRole="button" accessibilityLabel="Schedule new meeting" onPress={() => { if (showMeetingForm && !editingMeetingId) resetMeetingEditor(); else { setMeetingForm(emptyMeetingForm()); setEditingMeetingId(null); setShowMeetingForm(true); setMeetingParticipantSearch(''); } setMeetingNotice(''); setError(''); }} style={({ pressed }) => [styles.compactPrimaryButton, { backgroundColor: theme.accent }, pressed && styles.pressed]}><CalendarDays size={16} color={theme.onAccent} /><Text style={[styles.compactPrimaryText, { color: theme.onAccent }]}>New meeting</Text></Pressable>
                </View>
                {showMeetingForm ? <View style={[styles.meetingFormCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                  <Text style={[styles.meetingFormTitle, { color: theme.text }]}>{editingMeetingId ? 'Edit meeting' : 'Schedule meeting'}</Text>
                  <Text style={[styles.inputLabel, { color: theme.text }]}>Meeting title</Text>
                  <TextInput accessibilityLabel="Meeting title" value={meetingForm.title} onChangeText={(title) => setMeetingForm({ ...meetingForm, title })} placeholder="e.g. Team standup" placeholderTextColor={theme.muted} style={[styles.meetingInput, { backgroundColor: theme.surface, borderColor: theme.border, color: theme.text }]} />
                  <View style={styles.meetingFieldRow}>
                    <View style={styles.flex}><Text style={[styles.inputLabel, { color: theme.text }]}>Date</Text><TextInput accessibilityLabel="Meeting date" value={meetingForm.date} onChangeText={(date) => setMeetingForm({ ...meetingForm, date })} placeholder="YYYY-MM-DD" placeholderTextColor={theme.muted} style={[styles.meetingInput, { backgroundColor: theme.surface, borderColor: theme.border, color: theme.text }]} /></View>
                    <View style={styles.flex}><Text style={[styles.inputLabel, { color: theme.text }]}>Time</Text><TextInput accessibilityLabel="Meeting time" value={meetingForm.time} onChangeText={(time) => setMeetingForm({ ...meetingForm, time })} placeholder="HH:MM" placeholderTextColor={theme.muted} style={[styles.meetingInput, { backgroundColor: theme.surface, borderColor: theme.border, color: theme.text }]} /></View>
                    <View style={styles.flex}><Text style={[styles.inputLabel, { color: theme.text }]}>Duration</Text><TextInput accessibilityLabel="Meeting duration in minutes" value={meetingForm.duration} onChangeText={(duration) => setMeetingForm({ ...meetingForm, duration })} keyboardType="number-pad" placeholder="30" placeholderTextColor={theme.muted} style={[styles.meetingInput, { backgroundColor: theme.surface, borderColor: theme.border, color: theme.text }]} /></View>
                  </View>
                  <View style={styles.meetingParticipantsHeader}>
                    <View style={styles.flex}><Text style={[styles.inputLabel, { color: theme.text }]}>Participants</Text><Text style={[styles.meetingParticipantsHint, { color: theme.muted }]}>Select one or more colleagues · {meetingForm.participantIds.length} selected</Text></View>
                    {filteredMeetingCandidates.length > 0 ? <Pressable accessibilityRole="button" accessibilityLabel="Toggle all visible meeting participants" onPress={toggleVisibleMeetingParticipants} style={({ pressed }) => [styles.meetingParticipantAction, pressed && styles.pressed]}><Text style={[styles.meetingParticipantActionText, { color: theme.accent }]}>{filteredMeetingCandidates.every((person) => meetingForm.participantIds.includes(person.id)) ? 'Clear visible' : 'Select visible'}</Text></Pressable> : null}
                  </View>
                  <View style={[styles.meetingParticipantSearch, { backgroundColor: theme.surface, borderColor: theme.border }]}><Search size={17} color={theme.muted} /><TextInput accessibilityLabel="Search meeting participants" value={meetingParticipantSearch} onChangeText={setMeetingParticipantSearch} placeholder="Search by name, job title, or department" placeholderTextColor={theme.muted} autoCapitalize="none" style={[styles.meetingParticipantSearchInput, { color: theme.text }]} />{meetingParticipantSearch ? <Pressable accessibilityRole="button" accessibilityLabel="Clear participant search" onPress={() => setMeetingParticipantSearch('')}><X size={17} color={theme.muted} /></Pressable> : null}</View>
                  {meetingCandidates.length === 0 ? <View style={[styles.meetingParticipantsEmpty, { backgroundColor: theme.surfaceAlt }]}><Users size={18} color={theme.muted} /><Text style={[styles.meetingParticipantsHint, { color: theme.muted }]}>No colleagues are available to invite.</Text></View> : filteredMeetingCandidates.length === 0 ? <View style={[styles.meetingParticipantsEmpty, { backgroundColor: theme.surfaceAlt }]}><Search size={18} color={theme.muted} /><Text style={[styles.meetingParticipantsHint, { color: theme.muted }]}>No participants match “{meetingParticipantSearch.trim()}”.</Text></View> : <View style={styles.meetingParticipantList}>{filteredMeetingCandidates.map((person) => {
                    const fullName = [person.first_name, person.last_name].filter(Boolean).join(' ');
                    const selected = meetingForm.participantIds.includes(person.id);
                    return <Pressable key={person.id} accessibilityRole="checkbox" accessibilityState={{ checked: selected }} accessibilityLabel={`${selected ? 'Remove' : 'Add'} ${fullName} ${selected ? 'from' : 'to'} meeting`} onPress={() => toggleMeetingParticipant(person.id)} style={({ pressed }) => [styles.meetingParticipantOption, { backgroundColor: selected ? theme.surfaceAlt : theme.surface, borderColor: selected ? theme.accent : theme.border }, pressed && styles.pressed]}><View style={[styles.meetingParticipantCheck, { backgroundColor: selected ? theme.accent : theme.surface, borderColor: selected ? theme.accent : theme.border }]}>{selected ? <Check size={13} color={theme.onAccent} /> : null}</View><View style={styles.flex}><Text numberOfLines={1} style={[styles.meetingParticipantName, { color: theme.text }]}>{fullName}</Text><Text numberOfLines={1} style={[styles.meetingParticipantsHint, { color: theme.muted }]}>{person.job_title || person.department_names?.join(', ') || 'Colleague'}</Text></View></Pressable>;
                  })}</View>}
                  <Text style={[styles.inputLabel, { color: theme.text }]}>Notes (optional)</Text>
                  <TextInput accessibilityLabel="Meeting notes" value={meetingForm.notes} onChangeText={(notes) => setMeetingForm({ ...meetingForm, notes })} placeholder="Agenda or joining details" placeholderTextColor={theme.muted} multiline style={[styles.meetingInput, styles.meetingNotesInput, { backgroundColor: theme.surface, borderColor: theme.border, color: theme.text }]} />
                  <Text style={[styles.inputLabel, { color: theme.text }]}>Meeting link (optional)</Text>
                  <TextInput accessibilityLabel="Meeting link" value={meetingForm.joinUrl} onChangeText={(joinUrl) => setMeetingForm({ ...meetingForm, joinUrl })}
                    placeholder="https://…" autoCapitalize="none" keyboardType="url" maxLength={2048} placeholderTextColor={theme.muted}
                    style={[styles.meetingInput, { backgroundColor: theme.surface, borderColor: theme.border, color: theme.text }]} />
                  <View style={styles.meetingFormActions}><Pressable accessibilityRole="button" onPress={resetMeetingEditor} style={({ pressed }) => [styles.compactSecondaryButton, { backgroundColor: theme.surfaceAlt, borderColor: theme.border }, pressed && styles.pressed]}><Text style={[styles.compactSecondaryText, { color: theme.accent }]}>Cancel</Text></Pressable><Pressable accessibilityRole="button" accessibilityLabel={editingMeetingId ? 'Update meeting' : 'Save meeting'} onPress={saveMeeting} style={({ pressed }) => [styles.compactPrimaryButton, { backgroundColor: theme.accent }, pressed && styles.pressed]}><Check size={16} color={theme.onAccent} /><Text style={[styles.compactPrimaryText, { color: theme.onAccent }]}>{editingMeetingId ? 'Update' : 'Schedule'}</Text></Pressable></View>
                </View> : null}
                {meetings.length === 0 ? <View style={[styles.emptyState, { backgroundColor: theme.surface, borderColor: theme.border }]}><CalendarDays size={31} color={theme.muted} /><Text style={[styles.emptyTitle, { color: theme.text }]}>No meetings scheduled</Text><Text style={[styles.emptyText, { color: theme.muted }]}>Tap New meeting to add the first meeting to your calendar.</Text></View> : <View style={styles.workspaceConversationList}>{meetings.map((meeting) => {
                  const startsAt = new Date(meeting.starts_at);
                  const organizerName = [meeting.organizer_first_name, meeting.organizer_last_name].filter(Boolean).join(' ');
                  const editable = meeting.organizer_id === currentUser?.id;
                  const joinLink = meeting.join_url;
                  return <View key={meeting.id} style={[styles.meetingCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                    <Pressable accessibilityRole={editable ? 'button' : undefined} accessibilityLabel={editable ? `Edit meeting ${meeting.title}` : undefined}
                      disabled={!editable} onPress={() => openMeetingEditor(meeting)} style={({ pressed }) => [styles.meetingCardEditArea, pressed && styles.pressed]}>
                      <View style={[styles.meetingDateBlock, { backgroundColor: theme.surfaceAlt }]}>
                        <Text style={[styles.meetingDay, { color: theme.accent }]}>{startsAt.toLocaleDateString([], { day: '2-digit' })}</Text>
                        <Text style={[styles.meetingMonth, { color: theme.muted }]}>{startsAt.toLocaleDateString([], { month: 'short' }).toUpperCase()}</Text>
                      </View>
                      <View style={styles.userIdentity}>
                        <Text style={[styles.userName, { color: theme.text }]}>{meeting.title}</Text>
                        <Text style={[styles.userMeta, { color: theme.muted }]}>{startsAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · {meeting.duration_minutes} min{!editable ? ` · By ${organizerName}` : ''}</Text>
                        {meeting.participants?.length ? <View style={styles.meetingParticipantSummary}>
                          <Users size={13} color={theme.muted} />
                          <Text numberOfLines={1} style={[styles.userMeta, styles.flex, { color: theme.muted }]}>With {meeting.participants.map((participant) => [participant.first_name, participant.last_name].filter(Boolean).join(' ')).join(', ')}</Text>
                        </View> : null}
                        {meeting.notes ? <Text numberOfLines={2} style={[styles.inboxPreview, { color: theme.muted }]}>{meeting.notes}</Text> : null}
                      </View>
                      {editable ? <Pencil size={17} color={theme.accent} /> : null}
                    </Pressable>
                    {joinLink && /^https:\/\//i.test(joinLink) ? <IconButton label={`Join room for ${meeting.title}`}
                      onPress={() => Linking.openURL(joinLink).catch(() => setError('The meeting link could not be opened.'))}
                      icon={<Video size={18} color={theme.accent} />} /> : null}
                    {editable ? <IconButton label={`Remove meeting ${meeting.title}`} onPress={() => removeMeeting(meeting.id)} icon={<X size={17} color={theme.muted} />} /> : null}
                  </View>;
                })}</View>}
              </>
            ) : workspaceTab === 'calls' ? (
              <>
                <View style={styles.workspaceSectionHead}><View style={styles.flex}><Text style={[styles.screenTitle, { color: theme.headerText }]}>Recent calls</Text><Text style={[styles.screenSubtitle, { color: theme.muted }]}>Audio and video call activity for your account.</Text></View><Pressable accessibilityRole="button" accessibilityLabel="Refresh call history" disabled={loadingCalls} onPress={loadCallHistory} style={({ pressed }) => [styles.refreshButton, styles.callsRefreshButton, pressed && styles.pressed]}>{loadingCalls ? <ActivityIndicator size="small" color={theme.accent} /> : <RefreshCw size={16} color={theme.accent} />}<Text style={[styles.refreshText, { color: theme.accent }]}>Refresh</Text></Pressable></View>
                <View style={styles.callSummaryRow}><View style={[styles.callSummaryCard, { backgroundColor: theme.surface, borderColor: theme.border }]}><Text style={[styles.callSummaryNumber, { color: theme.text }]}>{callHistory.length}</Text><Text style={[styles.callSummaryLabel, { color: theme.muted }]}>Total</Text></View><View style={[styles.callSummaryCard, { backgroundColor: theme.surface, borderColor: theme.border }]}><Text style={[styles.callSummaryNumber, { color: theme.accent }]}>{callHistory.filter((call) => call.created_by === currentUser?.id).length}</Text><Text style={[styles.callSummaryLabel, { color: theme.muted }]}>Outgoing</Text></View><View style={[styles.callSummaryCard, { backgroundColor: theme.surface, borderColor: theme.border }]}><Text style={[styles.callSummaryNumber, { color: '#D14343' }]}>{callHistory.filter(isMissedCall).length}</Text><Text style={[styles.callSummaryLabel, { color: theme.muted }]}>Missed</Text></View></View>
                <View style={styles.segmentedControl}>{(['All calls', 'Missed', 'Outgoing'] as const).map((filter) =>
                  <Segment key={filter} label={filter} selected={callFilter === filter} onPress={() => setCallFilter(filter)} />
                )}</View>
                {loadingCalls && callHistory.length === 0 ? <ActivityIndicator color={theme.accent} style={styles.listLoader} /> : visibleCalls.length === 0 ? <View style={[styles.emptyState, { backgroundColor: theme.surface, borderColor: theme.border }]}><Phone size={31} color={theme.muted} /><Text style={[styles.emptyTitle, { color: theme.text }]}>{callHistory.length ? 'No calls match this filter' : 'No previous calls'}</Text><Text style={[styles.emptyText, { color: theme.muted }]}>{callHistory.length ? 'Choose another call history filter.' : 'Completed and missed calls will appear here.'}</Text></View> : <View style={styles.workspaceConversationList}>{visibleCalls.map((call) => {
                  const conversation = conversations.find((item) => item.id === call.conversation_id);
                  const outgoing = call.created_by === currentUser?.id;
                  const displayName = conversation?.conversation_type === 'group' ? conversation.group_name || conversation.title || 'Group call' : conversation ? [conversation.participant_first_name, conversation.participant_last_name].filter(Boolean).join(' ') : outgoing ? 'Outgoing call' : [call.caller_first_name, call.caller_last_name].filter(Boolean).join(' ') || 'Incoming call';
                  const endedAt = call.ended_at ? new Date(call.ended_at) : null; const startedAt = call.started_at ? new Date(call.started_at) : null; const durationSeconds = startedAt && endedAt ? Math.max(0, Math.round((endedAt.getTime() - startedAt.getTime()) / 1000)) : 0;
                  const missed = isMissedCall(call);
                  return <Pressable key={call.id} accessibilityRole={conversation ? 'button' : undefined} accessibilityLabel={conversation ? `Open chat with ${displayName}` : undefined} disabled={!conversation} onPress={() => conversation && selectConversation(conversation)} style={({ pressed }) => [styles.callHistoryCard, { backgroundColor: theme.surface, borderColor: theme.border }, pressed && styles.pressed]}><View style={[styles.callHistoryIcon, { backgroundColor: missed ? '#FCEAEA' : theme.surfaceAlt }]}>{missed ? <PhoneOff size={19} color="#D14343" /> : outgoing ? <PhoneOutgoing size={19} color={theme.accent} /> : <PhoneIncoming size={19} color={theme.accent} />}</View><View style={styles.userIdentity}><Text style={[styles.userName, { color: theme.text }]}>{displayName}</Text><Text style={[styles.userMeta, { color: missed ? '#D14343' : theme.muted }]}>{outgoing ? 'Outgoing' : 'Incoming'} · {call.call_type === 'video' ? 'Video' : 'Audio'}{durationSeconds ? ` · ${Math.floor(durationSeconds / 60)}m ${durationSeconds % 60}s` : ''}</Text><Text style={[styles.userMeta, { color: theme.muted }]}>{new Date(call.created_at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</Text></View>{call.call_type === 'video' ? <Video size={18} color={theme.muted} /> : <Phone size={18} color={theme.muted} />}</Pressable>;
                })}</View>}
              </>
            ) : (
              <SettingsPanel token={token} user={currentUser} company={company} ringtone={ringtone} uploadingPhoto={uploadingPhoto}
                onChangeProfilePhoto={changeProfilePhoto} onRingtoneChange={changeRingtone} onManageUsers={onManageUsers} onOpenStudio={onOpenStudio} onLogout={onLogout}
                onPhotoRemoved={() => setCurrentUser((user) => user ? { ...user, profile_photo_url: null } : user)} />
            )}
          </View>
        </ScrollView>
        {!isDesktopWorkspace ? <View style={[styles.workspaceBottomNav, { backgroundColor: theme.surface, borderTopColor: theme.border, paddingBottom: Math.max(insets.bottom, 8) }]}>{navButton('chats', true)}{navButton('people', true)}{navButton('calendar', true)}{navButton('calls', true)}{navButton('settings', true)}</View> : null}
      </View>
    </View>
  );
}

function CreateGroupScreen({ token, people, onCreated, onBack, onLogout }: { token: string; people: DirectoryUser[]; onCreated: (group: GroupConversation) => void; onBack: () => void; onLogout: () => Promise<void> }) {
  const { theme } = useTheme();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [memberIds, setMemberIds] = useState<string[]>([]);
  const [memberQuery, setMemberQuery] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const matchingPeople = people.filter((person) => [person.first_name, person.last_name, person.job_title, ...(person.department_names ?? [])]
    .filter(Boolean).join(' ').toLowerCase().includes(memberQuery.trim().toLowerCase()));

  function toggleMember(userId: string) {
    setMemberIds((current) => current.includes(userId) ? current.filter((id) => id !== userId) : [...current, userId]);
  }

  async function handleCreate() {
    if (name.trim().length < 2) {
      setError('Enter a group name with at least 2 characters.');
      return;
    }
    if (!memberIds.length) {
      setError('Select at least one colleague.');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      onCreated(await createGroupConversation(token, name.trim(), memberIds, description.trim()));
    } catch (createError) {
      setError(createError instanceof ApiError ? createError.message : 'The group could not be created.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <View style={styles.flex}>
      <ScreenHeader>
        <View style={styles.headerIdentity}>
          <IconButton label="Back to people" onPress={onBack} icon={<ChevronLeft size={21} color="#ffffff" />} dark />
          <View><Text style={[styles.headerCompany, { color: theme.headerText }]}>Create group</Text><Text style={[styles.headerSection, { color: theme.headerMuted }]}>Group chat and calling</Text></View>
        </View>
        <IconButton label="Sign out" onPress={onLogout} icon={<LogOut size={20} color="#ffffff" />} dark />
      </ScreenHeader>
      <ScrollView contentContainerStyle={styles.formPage} keyboardShouldPersistTaps="handled">
        <View style={styles.formInner}>
          <Field label="Group name" value={name} onChangeText={setName} icon={<Users size={18} color="#6E5058" />} />
          <Text style={styles.inputLabel}>Description (optional)</Text>
          <TextInput accessibilityLabel="Group description" value={description} onChangeText={setDescription} placeholder="What is this group for?" placeholderTextColor="#89939d" multiline maxLength={500} style={styles.descriptionInput} />
          <Text style={styles.inputLabel}>Members · {memberIds.length} selected</Text>
          <Field label="Find group members" value={memberQuery} onChangeText={setMemberQuery} placeholder="Name, role, or department" />
          <View style={styles.groupMemberList}>
            {!matchingPeople.length ? <Text style={{ color: theme.muted }}>No matching colleagues.</Text> : null}
            {matchingPeople.map((person) => {
              const fullName = [person.first_name, person.last_name].filter(Boolean).join(' ');
              const selected = memberIds.includes(person.id);
              return (
                <Pressable key={person.id} accessibilityRole="checkbox" accessibilityState={{ checked: selected }} accessibilityLabel={`Add ${fullName} to group`} onPress={() => toggleMember(person.id)} style={({ pressed }) => [styles.groupMemberCard, selected && styles.groupMemberCardSelected, pressed && styles.pressed]}>
                  <ProfileAvatar token={token} photoUrl={person.profile_photo_url} initials={companyInitials(fullName)} />
                  <View style={styles.flex}><Text style={styles.userName}>{fullName}</Text><Text style={styles.userMeta}>{person.job_title || person.department_names?.join(', ') || 'Colleague'}</Text></View>
                  <View style={[styles.memberCheck, selected && styles.memberCheckSelected]}>{selected ? <Check size={15} color="#ffffff" /> : null}</View>
                </Pressable>
              );
            })}
          </View>
          {error ? <FeedbackMessage type="error" message={error} /> : null}
          <PrimaryButton label={`Create group with ${memberIds.length + 1} members`} loading={submitting} onPress={handleCreate} />
        </View>
      </ScrollView>
    </View>
  );
}

function IncomingCallScreen({ token, call, callerPhotoUrl, busy, preserveAudioSession, ringtone, onAnswer, onDecline, onMessage }: { token: string; call: Call; callerPhotoUrl?: string | null; busy: boolean; preserveAudioSession: boolean; ringtone: RingtoneId; onAnswer: () => void; onDecline: () => void; onMessage: () => void }) {
  const { theme } = useTheme();
  const callerName = [call.caller_first_name, call.caller_last_name].filter(Boolean).join(' ') || 'Colleague';
  const callName = call.group_name || callerName;
  const callKind = `${call.call_type === 'video' ? 'Video' : 'Voice'} Call`;
  const sourceLine = call.group_id ? `${callerName} · Group` : call.company_name ? `${call.company_name} · Nexochat` : 'Nexochat';
  return (
    <View style={[styles.incomingCallPage, { backgroundColor: theme.page }]}>
      <IncomingRingtone preserveAudioSession={preserveAudioSession} ringtone={ringtone} />
      <View pointerEvents="none" style={[styles.incomingCallGlowTop, { backgroundColor: theme.avatar }]} />
      <View pointerEvents="none" style={[styles.incomingCallGlowBottom, { backgroundColor: theme.surfaceAlt }]} />
      <View style={[styles.incomingCallPill, { backgroundColor: theme.header, borderColor: theme.headerRaised }]}>
        <Phone size={16} color={theme.accent} />
        <Text style={[styles.incomingCallPillText, { color: theme.headerText }]}>Incoming {callKind}</Text>
      </View>
      <View style={styles.incomingCallAvatarStage}>
        <View style={[styles.incomingCallRing, styles.incomingCallRingOuter, { borderColor: theme.border }]} />
        <View style={[styles.incomingCallRing, styles.incomingCallRingMiddle, { borderColor: theme.accent }]} />
        <View style={[styles.incomingCallRing, styles.incomingCallRingInner, { borderColor: theme.accent }]} />
        <View style={[styles.incomingCallAvatar, { backgroundColor: theme.avatar, borderColor: theme.surface }]}><ProfileAvatar token={token} photoUrl={callerPhotoUrl} initials={companyInitials(callName)} size={116} /></View>
      </View>
      {call.company_name ? <Text style={[styles.incomingCallCompany, { color: theme.accent }]}>{call.company_name}</Text> : null}
      <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.incomingCallName, { color: theme.text }]}>{callName}</Text>
      <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.incomingCallType, { color: theme.muted }]}>{sourceLine}</Text>
      <View style={[styles.incomingCallTypePill, { backgroundColor: theme.surfaceAlt, borderColor: theme.border }]}><Text style={[styles.incomingCallTypePillText, { color: theme.accent }]}>{callKind}</Text></View>
      <Text style={[styles.incomingCallHint, { color: theme.muted }]}>Tap to respond</Text>
      <View style={[styles.incomingCallActions, { backgroundColor: theme.surface, borderColor: theme.border }]}>
        <View style={styles.incomingCallActionItem}>
          <Pressable accessibilityLabel="Decline call" disabled={busy} onPress={onDecline} style={[styles.incomingCallButton, styles.declineCallButton]}>
            <PhoneOff size={31} color="#ffffff" />
          </Pressable>
          <Text style={[styles.incomingCallActionLabel, { color: theme.text }]}>Decline</Text>
        </View>
        <View style={styles.incomingCallActionItem}>
          <Pressable accessibilityLabel="Message caller" disabled={busy} onPress={onMessage} style={[styles.incomingCallButton, styles.messageCallButton, { backgroundColor: theme.accent, borderColor: theme.accentPressed }]}>
            <MessageCircle size={28} color="#ffffff" />
          </Pressable>
          <Text style={[styles.incomingCallActionLabel, { color: theme.text }]}>Message</Text>
        </View>
        <View style={styles.incomingCallActionItem}>
          <Pressable accessibilityLabel="Answer call" disabled={busy} onPress={onAnswer} style={[styles.incomingCallButton, styles.answerCallButton]}>
            {busy ? <ActivityIndicator color="#ffffff" /> : call.call_type === 'video' ? <Video size={31} color="#ffffff" /> : <Phone size={31} color="#ffffff" />}
          </Pressable>
          <Text style={[styles.incomingCallActionLabel, { color: theme.text }]}>Accept</Text>
        </View>
      </View>
    </View>
  );
}

function SettingsPanel({ token, user, company, ringtone, uploadingPhoto, onChangeProfilePhoto, onRingtoneChange, onManageUsers, onOpenStudio, onLogout, onPhotoRemoved }: {
  token: string; user: User | null; company: Company | null; ringtone: RingtoneId; uploadingPhoto: boolean;
  onChangeProfilePhoto: () => Promise<void>; onRingtoneChange: (ringtone: RingtoneId) => void; onManageUsers?: () => void;
  onOpenStudio?: () => void; onLogout: () => Promise<void>; onPhotoRemoved: () => void;
}) {
  const [studioAccessToken, setStudioAccessToken] = useState<string | null>(null);
  const showStudioEntry = Boolean(onOpenStudio);
  useEffect(() => {
    if (!showStudioEntry) return;
    let active = true;
    getStudioAccess(token)
      .then(async ({ roles, company, canManageMembers }) => {
        const canOpen = canManageMembers || roles.length > 0
          || (company.enabled && (await getStudioSocialAccounts(token)).accounts.length > 0);
        if (active) setStudioAccessToken(canOpen ? token : null);
      })
      .catch(() => { if (active) setStudioAccessToken(null); });
    return () => { active = false; };
  }, [token, showStudioEntry]);
  const { selection, theme, setTheme } = useTheme();
  const [section, setSection] = useState<'menu' | 'appearance' | 'notifications' | 'ringtones'>('menu');
  const [previewingRingtone, setPreviewingRingtone] = useState<RingtoneId | null>(null);
  const [webPushState, setWebPushState] = useState<WebPushState | null>(null);
  const [updatingWebPush, setUpdatingWebPush] = useState(false);
  const [webPushError, setWebPushError] = useState('');
  const [photoRemoval, setPhotoRemoval] = useState<'idle' | 'confirm' | 'working'>('idle');
  const [photoError, setPhotoError] = useState('');
  const options: Array<{ id: ThemeId; name: string; description: string; colors: string[] }> = [
    { id: 'system', name: 'System default', description: 'Follow this device appearance', colors: [themePalettes.midnight.header, themePalettes.midnight.accent, '#FFFFFF'] },
    ...Object.values(themePalettes).map((palette) => ({ id: palette.id, name: palette.name, description: palette.description, colors: [palette.header, palette.accent, palette.surface] })),
  ];

  useEffect(() => {
    if (!previewingRingtone) return undefined;
    const timeout = setTimeout(() => setPreviewingRingtone(null), 2500);
    return () => clearTimeout(timeout);
  }, [previewingRingtone]);

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    getWebPushState(token).then(setWebPushState).catch((pushError) => {
      setWebPushState({ status: 'unconfigured', title: 'Notification status unavailable', description: pushError instanceof Error ? pushError.message : 'The notification server could not be reached.' });
    });
  }, [token]);

  async function turnOnWebPush() {
    setUpdatingWebPush(true);
    setWebPushError('');
    try {
      setWebPushState(await enableWebPushNotifications(token));
    } catch (pushError) {
      setWebPushError(pushError instanceof Error ? pushError.message : 'Background notifications could not be enabled.');
      setWebPushState(await getWebPushState(token).catch(() => webPushState));
    } finally {
      setUpdatingWebPush(false);
    }
  }

  async function turnOffWebPush() {
    setUpdatingWebPush(true);
    setWebPushError('');
    try {
      await disableWebPushNotifications(token);
      setWebPushState(await getWebPushState(token));
    } catch (pushError) {
      setWebPushError(pushError instanceof Error ? pushError.message : 'Background notifications could not be disabled.');
    } finally {
      setUpdatingWebPush(false);
    }
  }

  function goBack() {
    setPreviewingRingtone(null);
    setSection('menu');
  }

  async function removePhoto() {
    setPhotoRemoval('working');
    setPhotoError('');
    try {
      await removeProfilePhoto(token);
      onPhotoRemoved();
    } catch (cause) {
      setPhotoError(cause instanceof Error ? cause.message : 'Unable to remove the profile photo.');
    } finally {
      setPhotoRemoval('idle');
    }
  }

  const fullName = [user?.first_name, user?.last_name].filter(Boolean).join(' ');

  return (
    <View style={styles.listInner}>
          {section !== 'menu' ? <Pressable accessibilityRole="button" accessibilityLabel="Back to settings" onPress={goBack} style={({ pressed }) => [styles.settingsBackButton, pressed && styles.pressed]}><ChevronLeft size={18} color={theme.accent} /><Text style={[styles.compactSecondaryText, { color: theme.accent }]}>Settings</Text></Pressable> : null}
          {section === 'menu' ? (
            <>
              <View style={styles.settingsTitleRow}>
                <View style={[styles.settingsIcon, { backgroundColor: theme.avatar }]}><Settings size={24} color={theme.accent} /></View>
                <View style={styles.flex}>
                  <Text accessibilityRole="header" style={[styles.screenTitle, { color: theme.headerText }]}>Profile &amp; settings</Text>
                  <Text style={[styles.screenSubtitle, { color: theme.muted }]}>{company?.name || 'Workspace preferences'}</Text>
                </View>
              </View>
              <View style={styles.settingsMenu}>
                <Pressable accessibilityRole="button" accessibilityLabel="Upload or change profile photo" disabled={uploadingPhoto || photoRemoval !== 'idle'} onPress={onChangeProfilePhoto} style={({ pressed }) => [styles.settingsMenuCard, { backgroundColor: theme.surface, borderColor: theme.border }, pressed && styles.pressed]}>
                  {uploadingPhoto ? <ActivityIndicator size="small" color={theme.accent} /> : <ProfileAvatar token={token} photoUrl={user?.profile_photo_url} initials={companyInitials(fullName)} />}
                  <View style={styles.flex}><Text style={[styles.themeName, { color: theme.text }]}>{fullName || 'Profile photo'}</Text><Text style={[styles.themeDescription, { color: theme.muted }]}>{uploadingPhoto ? 'Uploading your photo…' : [user?.username ? `@${user.username}` : user?.mobile_number, 'Change profile photo'].filter(Boolean).join(' · ')}</Text></View>
                  <ChevronRight size={21} color={theme.muted} />
                </Pressable>
                {photoError ? <FeedbackMessage type="error" message={photoError} /> : null}
                {user?.profile_photo_url ? <View style={styles.titleActions}>
                  {photoRemoval === 'confirm' ? <Pressable accessibilityRole="button" onPress={() => setPhotoRemoval('idle')} style={styles.secondaryButton}>
                    <Text style={styles.secondaryButtonText}>Keep photo</Text>
                  </Pressable> : null}
                  <Pressable accessibilityRole="button" disabled={uploadingPhoto || photoRemoval === 'working'}
                    onPress={() => photoRemoval === 'confirm' ? void removePhoto() : setPhotoRemoval('confirm')} style={styles.secondaryButton}>
                    <Text style={styles.secondaryButtonText}>{photoRemoval === 'confirm' ? 'Confirm remove photo' : photoRemoval === 'working' ? 'Removing…' : 'Remove profile photo'}</Text>
                  </Pressable>
                </View> : null}
                {onManageUsers ? <Pressable accessibilityRole="button" accessibilityLabel="Open user management" onPress={onManageUsers} style={({ pressed }) => [styles.settingsMenuCard, { backgroundColor: theme.surface, borderColor: theme.border }, pressed && styles.pressed]}>
                  <View style={[styles.settingsIcon, { backgroundColor: theme.avatar }]}><ShieldCheck size={24} color={theme.accent} /></View>
                  <View style={styles.flex}><Text style={[styles.themeName, { color: theme.text }]}>User management</Text><Text style={[styles.themeDescription, { color: theme.muted }]}>Assign admins, edit details, or delete users</Text></View>
                  <ChevronRight size={21} color={theme.muted} />
                </Pressable> : null}
                {onOpenStudio && studioAccessToken === token ? (
                  <Pressable accessibilityRole="button" onPress={onOpenStudio} style={({ pressed }) => [styles.settingsMenuCard, { backgroundColor: theme.surface, borderColor: theme.border }, pressed && styles.pressed]}>
                    <View style={[styles.settingsIcon, { backgroundColor: theme.avatar }]}><FileText size={24} color={theme.accent} /></View>
                    <Text style={[styles.themeName, { color: theme.text }]}>Social Media Studio</Text>
                  </Pressable>
                ) : null}
                <Pressable accessibilityRole="button" accessibilityLabel="Open appearance settings" onPress={() => setSection('appearance')} style={({ pressed }) => [styles.settingsMenuCard, { backgroundColor: theme.surface, borderColor: theme.border }, pressed && styles.pressed]}>
                  <View style={[styles.settingsIcon, { backgroundColor: theme.avatar }]}><Settings size={24} color={theme.accent} /></View>
                  <View style={styles.flex}><Text style={[styles.themeName, { color: theme.text }]}>Appearance</Text><Text style={[styles.themeDescription, { color: theme.muted }]}>Theme, colours, and display style</Text></View>
                  <ChevronRight size={21} color={theme.muted} />
                </Pressable>
                {Platform.OS === 'web' ? <Pressable accessibilityRole="button" accessibilityLabel="Open background notification settings" onPress={() => setSection('notifications')} style={({ pressed }) => [styles.settingsMenuCard, { backgroundColor: theme.surface, borderColor: theme.border }, pressed && styles.pressed]}>
                  <View style={[styles.settingsIcon, { backgroundColor: theme.avatar }]}><Bell size={24} color={theme.accent} /></View>
                  <View style={styles.flex}><Text style={[styles.themeName, { color: theme.text }]}>Background notifications</Text><Text style={[styles.themeDescription, { color: theme.muted }]}>{webPushState?.title || 'Checking this device…'}</Text></View>
                  <ChevronRight size={21} color={theme.muted} />
                </Pressable> : null}
                <Pressable accessibilityRole="button" accessibilityLabel="Open ringtone settings" onPress={() => setSection('ringtones')} style={({ pressed }) => [styles.settingsMenuCard, { backgroundColor: theme.surface, borderColor: theme.border }, pressed && styles.pressed]}>
                  <View style={[styles.settingsIcon, { backgroundColor: theme.avatar }]}><Bell size={24} color={theme.accent} /></View>
                  <View style={styles.flex}><Text style={[styles.themeName, { color: theme.text }]}>Ringtones</Text><Text style={[styles.themeDescription, { color: theme.muted }]}>Incoming call sound: {RINGTONE_OPTIONS.find((option) => option.id === ringtone)?.name}</Text></View>
                  <ChevronRight size={21} color={theme.muted} />
                </Pressable>
                <Pressable accessibilityRole="button" accessibilityLabel="Sign out" onPress={onLogout} style={({ pressed }) => [styles.settingsMenuCard, { backgroundColor: theme.surface, borderColor: theme.border }, pressed && styles.pressed]}>
                  <View style={[styles.settingsIcon, { backgroundColor: theme.surfaceAlt }]}><LogOut size={24} color={theme.muted} /></View>
                  <View style={styles.flex}><Text style={[styles.themeName, { color: theme.text }]}>Sign out</Text><Text style={[styles.themeDescription, { color: theme.muted }]}>Leave this company workspace</Text></View>
                  <ChevronRight size={21} color={theme.muted} />
                </Pressable>
              </View>
            </>
          ) : section === 'appearance' ? (
            <>
              <View style={styles.settingsTitleRow}>
                <View style={[styles.settingsIcon, { backgroundColor: theme.avatar }]}><Settings size={24} color={theme.accent} /></View>
                <View style={styles.flex}><Text style={[styles.screenTitle, { color: theme.headerText }]}>Appearance</Text><Text style={[styles.screenSubtitle, { color: theme.muted }]}>Choose the look that feels best. Changes apply immediately and stay on this device.</Text></View>
              </View>
              <View accessibilityRole="radiogroup" style={styles.themeGrid}>
                {options.map((option) => {
                  const selected = selection === option.id;
                  return <Pressable key={option.id} accessibilityRole="radio" accessibilityState={{ selected }} accessibilityLabel={`Use ${option.name} theme`} onPress={() => setTheme(option.id)} style={({ pressed }) => [styles.themeCard, { backgroundColor: theme.surface, borderColor: selected ? theme.accent : theme.border }, selected && styles.themeCardSelected, pressed && styles.pressed]}><View style={styles.themeSwatches}>{option.colors.map((color) => <View key={color} style={[styles.themeSwatch, { backgroundColor: color }]} />)}</View><View style={styles.themeCardText}><Text style={[styles.themeName, { color: theme.text }]}>{option.name}</Text><Text style={[styles.themeDescription, { color: theme.muted }]}>{option.description}</Text></View><View style={[styles.themeRadio, { borderColor: selected ? theme.accent : theme.border }, selected && { backgroundColor: theme.accent }]}>{selected ? <Check size={14} color={theme.onAccent} strokeWidth={3} /> : null}</View></Pressable>;
                })}
              </View>
              <Text style={[styles.settingsNote, { color: theme.muted }]}>Online status and sent, delivered, and read indicators keep their semantic colours in every theme.</Text>
            </>
          ) : section === 'notifications' ? (
            <>
              <View style={styles.settingsTitleRow}>
                <View style={[styles.settingsIcon, { backgroundColor: theme.avatar }]}><Bell size={24} color={theme.accent} /></View>
                <View style={styles.flex}><Text style={[styles.screenTitle, { color: theme.headerText }]}>Background notifications</Text><Text style={[styles.screenSubtitle, { color: theme.muted }]}>Receive message and incoming-call alerts when Nexochat is closed or in the background.</Text></View>
              </View>
              <View style={[styles.settingsMenuCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                <View style={[styles.settingsIcon, { backgroundColor: webPushState?.status === 'enabled' ? theme.avatar : theme.surfaceAlt }]}><Bell size={24} color={webPushState?.status === 'enabled' ? theme.accent : theme.muted} /></View>
                <View style={styles.flex}><Text style={[styles.themeName, { color: theme.text }]}>{webPushState?.title || 'Checking this device…'}</Text><Text style={[styles.themeDescription, { color: theme.muted }]}>{webPushState?.description || 'Reading notification permission and subscription status.'}</Text></View>
              </View>
              {webPushError ? <FeedbackMessage type="error" message={webPushError} /> : null}
              {webPushState?.status === 'enabled'
                ? <Pressable accessibilityRole="button" accessibilityLabel="Turn off background notifications" disabled={updatingWebPush} onPress={turnOffWebPush} style={({ pressed }) => [styles.compactSecondaryButton, { backgroundColor: theme.surface, borderColor: theme.border, marginTop: 16 }, pressed && styles.pressed]}>{updatingWebPush ? <ActivityIndicator size="small" color={theme.accent} /> : <Text style={[styles.compactSecondaryText, { color: theme.accent }]}>Turn off on this device</Text>}</Pressable>
                : webPushState?.status === 'available'
                  ? <Pressable accessibilityRole="button" accessibilityLabel="Enable background notifications" disabled={updatingWebPush} onPress={turnOnWebPush} style={({ pressed }) => [styles.compactPrimaryButton, { backgroundColor: theme.accent, marginTop: 16 }, pressed && styles.pressed]}>{updatingWebPush ? <ActivityIndicator size="small" color={theme.onAccent} /> : <><Bell size={17} color={theme.onAccent} /><Text style={[styles.compactPrimaryText, { color: theme.onAccent }]}>Enable message and call alerts</Text></>}</Pressable>
                  : null}
              <Text style={[styles.settingsNote, { color: theme.muted }]}>On iPhone, Nexochat must be opened from its Home Screen icon. iOS controls the notification sound and does not allow a web link to show the native CallKit screen.</Text>
            </>
          ) : (
            <>
              {previewingRingtone ? <RingtonePreview ringtone={previewingRingtone} /> : null}
              <View style={styles.settingsTitleRow}>
                <View style={[styles.settingsIcon, { backgroundColor: theme.avatar }]}><Bell size={24} color={theme.accent} /></View>
                <View style={styles.flex}><Text style={[styles.screenTitle, { color: theme.headerText }]}>Ringtones</Text><Text style={[styles.screenSubtitle, { color: theme.muted }]}>Choose the sound used while Nexochat is open. Tap a ringtone to select and preview it.</Text></View>
              </View>
              <View accessibilityRole="radiogroup" style={styles.themeGrid}>
                {RINGTONE_OPTIONS.map((option) => {
                  const selected = ringtone === option.id;
                  return <Pressable key={option.id} accessibilityRole="radio" accessibilityState={{ selected }} accessibilityLabel={`Use ${option.name} ringtone`} onPress={() => { onRingtoneChange(option.id); setPreviewingRingtone(null); if (option.id !== 'silent') setTimeout(() => setPreviewingRingtone(option.id), 0); }} style={({ pressed }) => [styles.themeCard, { backgroundColor: theme.surface, borderColor: selected ? theme.accent : theme.border }, selected && styles.themeCardSelected, pressed && styles.pressed]}><View style={[styles.ringtonePlayIcon, { backgroundColor: theme.avatar }]}>{option.id === 'silent' ? <Bell size={20} color={theme.muted} /> : <Play size={20} color={theme.accent} fill={theme.accent} />}</View><View style={styles.themeCardText}><Text style={[styles.themeName, { color: theme.text }]}>{option.name}</Text><Text style={[styles.themeDescription, { color: theme.muted }]}>{option.description}</Text></View><View style={[styles.themeRadio, { borderColor: selected ? theme.accent : theme.border }, selected && { backgroundColor: theme.accent }]}>{selected ? <Check size={14} color={theme.onAccent} strokeWidth={3} /> : null}</View></Pressable>;
                })}
              </View>
              <Text style={[styles.settingsNote, { color: theme.muted }]}>This controls the in-app ringtone. Locked-screen notification sounds are managed separately by the phone.</Text>
            </>
          )}
    </View>
  );
}

function ConversationInboxScreen({ token, conversations, userId, onSelect, onRefresh, onOpenActivity, onBack }: {
  token: string; conversations: ConversationSummary[]; userId?: string;
  onSelect: (conversation: ConversationSummary) => void; onRefresh: () => Promise<void>;
  onOpenActivity: (tab: 'calendar' | 'calls') => void; onBack: () => void;
}) {
  const { theme } = useTheme();
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [error, setError] = useState('');
  const [meetingInvites, setMeetingInvites] = useState<Meeting[]>([]);
  const [missedCalls, setMissedCalls] = useState<Call[]>([]);
  useEffect(() => {
    let active = true;
    Promise.allSettled([getMeetings(token), getCallHistory(token)]).then(([meetings, calls]) => {
      if (!active) return;
      if (meetings.status === 'fulfilled') setMeetingInvites(meetings.value.filter((item) => item.status === 'scheduled'
        && item.participants?.some((participant) => participant.id === userId && participant.status === 'invited')).slice(0, 5));
      if (calls.status === 'fulfilled') setMissedCalls(calls.value.filter((item) =>
        item.created_by !== userId && (item.participant_status === 'missed' || item.status === 'missed')).slice(0, 5));
    });
    return () => { active = false; };
  }, [token, userId]);
  const unread = conversations.filter((item) => Number(item.unread_count) > 0);
  const recentConversations = [...conversations]
    .filter((conversation) => (conversation.last_message_id || conversation.last_message_at) && (!unreadOnly || Number(conversation.unread_count) > 0))
    .sort((left, right) => (right.last_message_at || '').localeCompare(left.last_message_at || ''));

  async function markAllRead() {
    if (clearing || !unread.length) return;
    setClearing(true);
    setError('');
    try {
      const results = await Promise.allSettled(unread.map(({ id }) => markConversationRead(token, id)));
      for (const [index, result] of results.entries()) {
        if (result.status === 'fulfilled') await dismissConversationNotifications(unread[index].id).catch(() => {});
      }
      if (results.some(({ status }) => status === 'rejected')) setError('Some conversations could not be marked as read. Try again.');
      await onRefresh();
    } finally {
      setClearing(false);
    }
  }

  return (
    <View style={[styles.flex, { backgroundColor: theme.page }]}>
      <ScreenHeader>
        <View style={styles.headerIdentity}>
          <IconButton label="Back to people" onPress={onBack} icon={<ChevronLeft size={21} color="#ffffff" />} dark />
          <View><Text style={[styles.headerCompany, { color: theme.headerText }]}>Notifications</Text><Text style={[styles.headerSection, { color: theme.headerMuted }]}>Latest workspace activity</Text></View>
        </View>
      </ScreenHeader>
      <ScrollView contentContainerStyle={[styles.listPage, { backgroundColor: theme.page }]}>
        <View style={styles.listInner}>
          <View style={styles.listTitleRow}>
            <Text accessibilityRole="header" style={[styles.screenTitle, { color: theme.headerText }]}>Notifications</Text>
            <Pressable accessibilityRole="button" disabled={clearing || !unread.length} onPress={() => void markAllRead()}
              style={[styles.compactSecondaryButton, { backgroundColor: theme.surface, borderColor: theme.border, opacity: clearing || !unread.length ? 0.5 : 1 }]}>
              <Text style={[styles.compactSecondaryText, { color: theme.accent }]}>{clearing ? 'Marking messages…' : 'Mark all messages as read'}</Text>
            </Pressable>
          </View>
          <View style={styles.segmentedControl}>
            <Segment label="All activity" selected={!unreadOnly} onPress={() => setUnreadOnly(false)} />
            <Segment label={`Unread messages (${unread.length})`} selected={unreadOnly} onPress={() => setUnreadOnly(true)} />
          </View>
          {error ? <FeedbackMessage type="error" message={error} /> : null}
          {!unreadOnly ? <>
            {meetingInvites.map((item) => (
              <Pressable key={item.id} accessibilityRole="button" onPress={() => onOpenActivity('calendar')}
                style={[styles.inboxCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                <CalendarDays size={22} color={theme.accent} />
                <View style={styles.userIdentity}>
                  <Text style={[styles.userName, { color: theme.text }]}>Meeting invitation · {item.title}</Text>
                  <Text style={[styles.inboxPreview, { color: theme.muted }]}>{new Date(item.starts_at).toLocaleString()}</Text>
                </View>
                <ChevronRight size={18} color={theme.accent} />
              </Pressable>
            ))}
            {missedCalls.map((item) => (
              <Pressable key={item.id} accessibilityRole="button" onPress={() => onOpenActivity('calls')}
                style={[styles.inboxCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                <PhoneOff size={22} color={theme.accent} />
                <View style={styles.userIdentity}>
                  <Text style={[styles.userName, { color: theme.text }]}>Missed {item.call_type} call</Text>
                  <Text style={[styles.inboxPreview, { color: theme.muted }]}>{[item.caller_first_name, item.caller_last_name].filter(Boolean).join(' ')} · {new Date(item.created_at).toLocaleString()}</Text>
                </View>
                <ChevronRight size={18} color={theme.accent} />
              </Pressable>
            ))}
          </> : null}
          {recentConversations.length === 0 ? (
            <View style={[styles.emptyState, { backgroundColor: theme.surface, borderColor: theme.border }]}><MessageCircle size={30} color={theme.muted} /><Text style={[styles.emptyTitle, { color: theme.text }]}>{unreadOnly ? 'No unread messages' : 'No recent messages'}</Text><Text style={[styles.emptyText, { color: theme.muted }]}>New chat messages will appear here.</Text></View>
          ) : (
            <View style={styles.userList}>
              {recentConversations.map((item) => {
                const fullName = item.conversation_type === 'group'
                  ? item.group_name || item.title || 'Group'
                  : [item.participant_first_name, item.participant_last_name].filter(Boolean).join(' ');
                const preview = item.last_message_type === 'text'
                  ? item.last_message_content || 'New message'
                  : item.last_message_type === 'audio' ? 'Voice message' : item.last_message_type ? 'Attachment' : 'Conversation started';
                return (
                  <Pressable key={item.id} accessibilityRole="button" accessibilityLabel={`Open conversation with ${fullName}`} onPress={() => onSelect(item)} style={({ pressed }) => [styles.inboxCard, { backgroundColor: item.unread_count > 0 ? theme.surfaceAlt : theme.surface, borderColor: theme.border }, pressed && styles.pressed]}>
                    {item.conversation_type === 'group'
                      ? <View style={[styles.userAvatar, { backgroundColor: theme.avatar }]}><Text style={[styles.userAvatarText, { color: theme.accent }]}>{companyInitials(fullName)}</Text></View>
                      : <ProfileAvatar token={token} photoUrl={item.participant_profile_photo_url} initials={companyInitials(fullName)} />}
                    <View style={styles.userIdentity}>
                      <View style={styles.userNameRow}>
                        <Text style={[styles.userName, { color: theme.text }]}>{fullName}</Text>
                        {item.unread_count > 0 ? <Text style={[styles.userUnreadCount, { color: theme.accent }]}>{unreadCountLabel(item.unread_count)}</Text> : null}
                      </View>
                      <Text numberOfLines={1} style={[styles.inboxPreview, { color: theme.muted }]}>{preview}</Text>
                    </View>
                    <View style={styles.inboxMeta}>
                      {item.last_message_at ? <Text style={[styles.inboxTime, { color: theme.muted }]}>{new Date(item.last_message_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</Text> : null}
                      {item.unread_count > 0 ? <View style={[styles.inboxUnreadBadge, { backgroundColor: theme.accent }]}><Text style={styles.inboxUnreadText}>{item.unread_count}</Text></View> : null}
                    </View>
                  </Pressable>
                );
              })}
            </View>
          )}
        </View>
      </ScrollView>
    </View>
  );
}

function VoiceMessagePlayer({ token, conversationId, attachment, mine, onSelect }: { token: string; conversationId: string; attachment: NonNullable<ChatMessage['attachments']>[number]; mine: boolean; onSelect?: () => void }) {
  const authenticatedSource = useMemo(
    () => getConversationAttachmentAudioSource(token, conversationId, attachment.id),
    [token, conversationId, attachment.id],
  );
  const [source, setSource] = useState<{ uri: string; headers?: Record<string, string> } | null>(
    Platform.OS === 'web' ? null : authenticatedSource,
  );
  const player = useAudioPlayer(source, { updateInterval: 250 });
  const status = useAudioPlayerStatus(player);

  useEffect(() => {
    if (Platform.OS !== 'web') {
      setSource(authenticatedSource);
      return undefined;
    }

    let active = true;
    let objectUrl: string | null = null;
    setSource(null);
    downloadConversationAttachment(token, conversationId, attachment.id)
      .then((blob) => {
        objectUrl = URL.createObjectURL(blob);
        if (active) setSource({ uri: objectUrl });
        else URL.revokeObjectURL(objectUrl);
      })
      .catch(() => {});

    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [authenticatedSource, token, conversationId, attachment.id]);

  async function togglePlayback() {
    if (status.playing) {
      player.pause();
      return;
    }
    if (!source) return;
    await setIsAudioActiveAsync(true);
    if (status.didJustFinish || (status.duration > 0 && status.currentTime >= status.duration - 0.2)) {
      await player.seekTo(0);
    }
    player.play();
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={onSelect ? 'Select voice message' : status.playing ? 'Pause voice message' : 'Play voice message'}
      onPress={onSelect || togglePlayback}
      disabled={!source && !onSelect}
      style={[styles.voiceMessageCard, mine && styles.voiceMessageCardMine]}
    >
      <View style={[styles.voicePlayButton, mine && styles.voicePlayButtonMine]}>
        {!source || status.isBuffering ? <ActivityIndicator size="small" color={mine ? '#ffffff' : '#146A5A'} /> : status.playing ? <Pause size={17} color={mine ? '#ffffff' : '#146A5A'} fill={mine ? '#ffffff' : '#146A5A'} /> : <Play size={17} color={mine ? '#ffffff' : '#146A5A'} fill={mine ? '#ffffff' : '#146A5A'} />}
      </View>
      <View style={styles.voiceMessageIdentity}>
        <View style={styles.voiceWaveform}>
          {[8, 15, 11, 20, 13, 24, 10, 18, 12, 21, 9, 16].map((height, index) => (
            <View key={index} style={[styles.voiceWaveBar, { height }, mine && styles.voiceWaveBarMine]} />
          ))}
        </View>
        <Text style={[styles.voiceDuration, mine && styles.voiceDurationMine]}>
          {formatAudioTime(status.currentTime)} / {formatAudioTime(status.duration)}
        </Text>
      </View>
      <AudioLines size={18} color={mine ? '#cce8dd' : '#52616c'} />
    </Pressable>
  );
}

function DirectChatScreen({ token, person, group, callBusy, conversations, onSelectConversation, onStartCall, onBack, onLogout }: {
  token: string; person?: DirectoryUser; group?: GroupConversation; callBusy: boolean; conversations: ConversationSummary[];
  onSelectConversation: (item: ConversationSummary) => void;
  onStartCall: (callType: CallType, conversationId: string) => void; onBack: () => void; onLogout: () => Promise<void>;
}) {
  const { theme } = useTheme();
  const { width } = useWindowDimensions();
  const wideChat = Platform.OS === 'web' && width >= 960;
  const [chatRail, setChatRail] = useState<'direct' | 'group'>(group ? 'group' : 'direct');
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendingVoice, setSendingVoice] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const [recipientOnline, setRecipientOnline] = useState(Boolean(person?.is_online));
  const [recipientLastSeen, setRecipientLastSeen] = useState<string | null>(person?.last_seen_at ?? null);
  const [selectedMessageIds, setSelectedMessageIds] = useState<Set<string>>(new Set());
  const [forwardTargets, setForwardTargets] = useState<ConversationSummary[]>([]);
  const [showForwardPicker, setShowForwardPicker] = useState(false);
  const [messageActionBusy, setMessageActionBusy] = useState(false);
  const messageListRef = useRef<ScrollView>(null);
  const audioRecorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recorderState = useAudioRecorderState(audioRecorder, 250);
  const fullName = group?.group_name || (person ? [person.first_name, person.last_name].filter(Boolean).join(' ') : 'Conversation');
  const chatSubtitle = group ? `${group.member_count} members` : recipientOnline ? 'Online' : formatLastSeen(recipientLastSeen);
  const selectedMessages = messages.filter((message) => selectedMessageIds.has(message.id));
  const selectionMode = selectedMessageIds.size > 0;
  const canDeleteSelected = selectedMessages.length > 0 && selectedMessages.every((message) => message.sender_id === currentUser?.id);

  async function handleApiError(apiError: unknown, fallback: string) {
    if (apiError instanceof ApiError && apiError.status === 401) await onLogout();
    else setError(apiError instanceof ApiError ? apiError.message : fallback);
  }

  async function loadMessages(id: string, showRefresh = false) {
    if (showRefresh) setRefreshing(true);
    try {
      const result = await getConversationMessages(token, id);
      setMessages(result);
      await markConversationDelivered(token, id).catch(() => {});
      await markConversationRead(token, id)
        .then(() => dismissConversationNotifications(id))
        .catch(() => {});
    } catch (loadError) {
      await handleApiError(loadError, 'Messages could not be loaded.');
    } finally {
      setRefreshing(false);
    }
  }

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    const conversationPromise = group
      ? Promise.resolve(group)
      : person ? getOrCreateDirectConversation(token, person.id) : Promise.reject(new Error('Conversation not found'));
    Promise.all([getCurrentUser(token), conversationPromise])
      .then(async ([user, conversation]) => {
        if (!active) return;
        setCurrentUser(user);
        setConversationId(conversation.id);
        const result = await getConversationMessages(token, conversation.id);
        if (active) {
          setMessages(result);
          await markConversationDelivered(token, conversation.id).catch(() => {});
          await markConversationRead(token, conversation.id)
            .then(() => dismissConversationNotifications(conversation.id))
            .catch(() => {});
        }
      })
      .catch((loadError) => handleApiError(loadError, 'The conversation could not be opened.'))
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [token, person?.id, group?.id]);

  useEffect(() => {
    setRecipientOnline(Boolean(person?.is_online));
    setRecipientLastSeen(person?.last_seen_at ?? null);
  }, [person?.id, person?.is_online, person?.last_seen_at]);

  useEffect(() => {
    if (!conversationId) return undefined;
    const socket = connectRealtime(token);
    socket.on('message:new', (update) => {
      if (update.conversationId === conversationId) void loadMessages(conversationId);
    });
    socket.on('message:status', (update) => {
      if (update.conversationId === conversationId) void loadMessages(conversationId);
    });
    socket.on('message:deleted', (update) => {
      if (update.conversationId !== conversationId || !update.messageId) return;
      const deletedMessageId = update.messageId;
      setMessages((current) => current.filter((message) => message.id !== deletedMessageId));
      setSelectedMessageIds((current) => {
        const next = new Set(current);
        next.delete(deletedMessageId);
        return next;
      });
    });
    socket.on('presence:update', ({ userId, isOnline, lastSeenAt }) => {
      if (userId !== person?.id) return;
      setRecipientOnline(isOnline);
      setRecipientLastSeen(lastSeenAt);
    });
    return () => { socket.disconnect(); };
  }, [conversationId, person?.id, token]);

  useEffect(() => {
    if (!conversationId) return undefined;
    const interval = setInterval(() => loadMessages(conversationId), 5000);
    return () => clearInterval(interval);
  }, [conversationId, token]);

  useEffect(() => {
    if (Platform.OS !== 'web' || !conversationId || typeof document === 'undefined') return undefined;
    const handlePaste = (event: ClipboardEvent) => handleClipboardPaste(event);
    document.addEventListener('paste', handlePaste, true);
    return () => document.removeEventListener('paste', handlePaste, true);
  }, [conversationId, token, uploading]);

  function handleClipboardPaste(event: ClipboardEvent, pasteTextIntoDraft = false) {
    const file = fileFromClipboardData(event.clipboardData);
    if (file) {
      event.preventDefault();
      event.stopPropagation();
      void handleUpload(file, pastedFileName(file));
      return;
    }
    if (!pasteTextIntoDraft) return;
    const text = event.clipboardData?.getData('text/plain');
    if (!text) return;
    event.preventDefault();
    event.stopPropagation();
    setDraft((current) => `${current}${text}`);
  }

  function handleInputPaste(event: unknown) {
    const clipboardEvent = ((event as { nativeEvent?: ClipboardEvent }).nativeEvent || event) as ClipboardEvent;
    handleClipboardPaste(clipboardEvent, true);
  }

  useEffect(() => {
    if (Platform.OS !== 'android') return undefined;
    const showSubscription = Keyboard.addListener('keyboardDidShow', (event) => {
      setKeyboardHeight(event.endCoordinates.height);
      setTimeout(() => messageListRef.current?.scrollToEnd({ animated: true }), 50);
    });
    const hideSubscription = Keyboard.addListener('keyboardDidHide', () => setKeyboardHeight(0));
    return () => {
      showSubscription.remove();
      hideSubscription.remove();
    };
  }, []);

  async function handleSend() {
    const content = draft.trim();
    if (!content || !conversationId || sending) return;
    setSending(true);
    setError('');
    try {
      const message = await sendConversationMessage(token, conversationId, content);
      setMessages((current) => current.some((item) => item.id === message.id) ? current : [...current, message]);
      setDraft('');
    } catch (sendError) {
      await handleApiError(sendError, 'The message could not be sent.');
    } finally {
      setSending(false);
    }
  }

  async function handleUpload(file: Blob, fileName: string) {
    if (!conversationId || uploading) return;
    if (file.size > 10 * 1024 * 1024) return setError('Files must be 10 MB or smaller.');
    setUploading(true);
    setError('');
    try {
      const message = await uploadConversationAttachment(token, conversationId, file, fileName);
      setMessages((current) => current.some((item) => item.id === message.id) ? current : [...current, message]);
    } catch (uploadError) {
      await handleApiError(uploadError, 'The attachment could not be uploaded.');
    } finally {
      setUploading(false);
    }
  }

  async function startVoiceRecording() {
    if (!conversationId || sendingVoice || uploading) return;
    setError('');
    try {
      const permission = await requestRecordingPermissionsAsync();
      if (!permission.granted) {
        setError('Microphone permission is required to send a voice message.');
        return;
      }
      await setAudioModeAsync({
        playsInSilentMode: true,
        allowsRecording: true,
        interruptionMode: 'doNotMix',
        shouldPlayInBackground: false,
        shouldRouteThroughEarpiece: false,
      });
      if (!(await requestRecordingAudioFocus())) {
        throw new Error('Android denied recording audio focus');
      }
      await audioRecorder.prepareToRecordAsync();
      audioRecorder.record();
    } catch {
      await abandonRecordingAudioFocus().catch(() => {});
      await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false, interruptionMode: 'mixWithOthers' }).catch(() => {});
      setError('Voice recording could not be started.');
    }
  }

  async function finishVoiceRecording(sendRecording: boolean) {
    if (!recorderState.isRecording || sendingVoice) return;
    const durationMillis = recorderState.durationMillis;
    setSendingVoice(true);
    setError('');
    try {
      await audioRecorder.stop();
      await abandonRecordingAudioFocus().catch(() => {});
      await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false, interruptionMode: 'mixWithOthers' });
      if (!sendRecording) return;
      if (durationMillis < 500) {
        setError('Hold the recording a little longer before sending.');
        return;
      }
      if (!audioRecorder.uri) throw new Error('Recording file is unavailable');
      const extensionMatch = audioRecorder.uri.match(/\.(m4a|aac|mp3|ogg|wav|webm|3gp)(?:\?|$)/i);
      const extension = extensionMatch?.[1]?.toLowerCase() || (Platform.OS === 'web' ? 'webm' : 'm4a');
      const fileName = `voice-message-${Date.now()}.${extension}`;
      if (Platform.OS === 'web') {
        const response = await fetch(audioRecorder.uri);
        await handleUpload(await response.blob(), fileName);
      } else {
        const mimeType = extension === '3gp' ? 'audio/3gpp' : extension === 'mp3' ? 'audio/mpeg' : extension === 'ogg' ? 'audio/ogg' : extension === 'wav' ? 'audio/wav' : 'audio/mp4';
        const message = await uploadConversationAttachmentFromUri(token, conversationId!, audioRecorder.uri, fileName, mimeType);
        setMessages((current) => current.some((item) => item.id === message.id) ? current : [...current, message]);
      }
    } catch (voiceError) {
      await abandonRecordingAudioFocus().catch(() => {});
      await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false, interruptionMode: 'mixWithOthers' }).catch(() => {});
      await handleApiError(voiceError, 'The voice message could not be sent.');
    } finally {
      setSendingVoice(false);
    }
  }

  function handlePickAttachment() {
    if (Platform.OS !== 'web') {
      DocumentPicker.getDocumentAsync({
        type: ['image/*', 'application/pdf', 'text/plain', 'text/csv', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
        copyToCacheDirectory: true,
      }).then(async (result) => {
        if (result.canceled) return;
        const asset = result.assets[0];
        if (!asset?.uri) return;
        if (asset.size && asset.size > 10 * 1024 * 1024) {
          setError('Files must be 10 MB or smaller.');
          return;
        }
        const message = await uploadConversationAttachmentFromUri(
          token,
          conversationId!,
          asset.uri,
          asset.name || `attachment-${Date.now()}`,
          mimeTypeForPickedFile(asset.name, asset.mimeType),
        );
        setMessages((current) => current.some((item) => item.id === message.id) ? current : [...current, message]);
      }).catch((pickError) => {
        void handleApiError(pickError, 'The selected file could not be attached.');
      });
      return;
    }
    if (typeof document === 'undefined') return;
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*,.pdf,.txt,.csv,.doc,.docx,.xls,.xlsx';
    input.onchange = () => {
      const file = input.files?.[0];
      if (file) handleUpload(file, file.name);
    };
    input.click();
  }

  async function handleDownload(attachmentId: string, fileName: string) {
    if (!conversationId || Platform.OS !== 'web' || typeof document === 'undefined') return;
    setError('');
    try {
      const blob = await downloadConversationAttachment(token, conversationId, attachmentId);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = fileName;
      link.click();
      URL.revokeObjectURL(url);
    } catch (downloadError) {
      await handleApiError(downloadError, 'The attachment could not be downloaded.');
    }
  }

  function toggleMessageSelection(messageId: string) {
    setSelectedMessageIds((current) => {
      const next = new Set(current);
      if (next.has(messageId)) next.delete(messageId);
      else next.add(messageId);
      return next;
    });
  }

  async function openForwardPicker() {
    if (!selectionMode || messageActionBusy) return;
    setMessageActionBusy(true);
    setError('');
    try {
      const conversations = await getConversations(token);
      setForwardTargets(conversations.filter((conversation) => conversation.id !== conversationId));
      setShowForwardPicker(true);
    } catch (forwardError) {
      await handleApiError(forwardError, 'Conversations could not be loaded for forwarding.');
    } finally {
      setMessageActionBusy(false);
    }
  }

  async function forwardSelectedMessages(targetConversationId: string) {
    if (!conversationId || !selectedMessages.length || messageActionBusy) return;
    setMessageActionBusy(true);
    setError('');
    try {
      for (const message of selectedMessages) {
        await forwardConversationMessage(token, conversationId, message.id, targetConversationId);
      }
      setSelectedMessageIds(new Set());
      setShowForwardPicker(false);
    } catch (forwardError) {
      await handleApiError(forwardError, 'The selected messages could not be forwarded.');
    } finally {
      setMessageActionBusy(false);
    }
  }

  function confirmDeleteSelectedMessages() {
    if (!conversationId || !canDeleteSelected || messageActionBusy) return;
    Alert.alert(
      'Delete selected messages?',
      `Delete ${selectedMessages.length} selected message${selectedMessages.length === 1 ? '' : 's'} for everyone in this conversation?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            setMessageActionBusy(true);
            setError('');
            Promise.all(selectedMessages.map((message) => deleteConversationMessage(token, conversationId, message.id)))
              .then(() => {
                const deletedIds = new Set(selectedMessages.map((message) => message.id));
                setMessages((current) => current.filter((message) => !deletedIds.has(message.id)));
                setSelectedMessageIds(new Set());
              })
              .catch((deleteError) => handleApiError(deleteError, 'The selected messages could not be deleted.'))
              .finally(() => setMessageActionBusy(false));
          },
        },
      ],
    );
  }

  function forwardTargetName(item: ConversationSummary) {
    return item.conversation_type === 'group'
      ? item.group_name || item.title || 'Group'
      : [item.participant_first_name, item.participant_last_name].filter(Boolean).join(' ') || 'Conversation';
  }

  return (
    <View style={[styles.workspaceShell, { backgroundColor: theme.page }]}>
    {wideChat ? <ScrollView style={[styles.chatSideRail, { backgroundColor: theme.surface, borderColor: theme.border }]}
      contentContainerStyle={styles.chatSideContent}>
      <Text accessibilityRole="header" style={[styles.userName, { color: theme.headerText }]}>Team chats</Text>
      <View style={styles.segmentedControl}>
        <Segment label="Direct" selected={chatRail === 'direct'} onPress={() => setChatRail('direct')} />
        <Segment label="Groups" selected={chatRail === 'group'} onPress={() => setChatRail('group')} />
      </View>
      {conversations.filter((item) => item.conversation_type === chatRail).map((item) => {
        const active = item.id === conversationId;
        return <Pressable key={item.id} accessibilityRole="button" accessibilityState={{ selected: active }}
          disabled={sending || sendingVoice || uploading || recorderState.isRecording}
          onPress={() => { if (!active) onSelectConversation(item); }}
          style={[styles.chatRailItem, { borderColor: theme.border, backgroundColor: active ? theme.surfaceAlt : theme.surface }]}>
          <Text numberOfLines={1} style={[styles.userName, { color: theme.text }]}>{forwardTargetName(item)}</Text>
          <Text numberOfLines={1} style={[styles.inboxPreview, { color: theme.muted }]}>
            {item.last_message_type === 'audio' ? 'Voice message' : item.last_message_content || (item.last_message_type ? 'Attachment' : 'Conversation started')}
          </Text>
        </Pressable>;
      })}
    </ScrollView> : null}
    <View style={[styles.flex, { backgroundColor: theme.page }]}>
      <ScreenHeader>
        <View style={styles.headerIdentity}>
          <IconButton label="Back to people" onPress={onBack} icon={<ChevronLeft size={21} color="#ffffff" />} dark />
          {group
            ? <View style={[styles.chatHeaderAvatar, { backgroundColor: theme.avatar }]}><Text style={[styles.userAvatarText, { color: theme.accent }]}>{companyInitials(fullName)}</Text></View>
            : <ProfileAvatar token={token} photoUrl={person?.profile_photo_url} initials={companyInitials(fullName)} size={38} />}
          <View style={[styles.flex, !group && styles.chatPresenceCard, !group && { backgroundColor: theme.headerRaised }]}>
            <Text style={[styles.headerCompany, { color: theme.headerText }, !group && recipientOnline && styles.chatReceiverNameOnline]}>{fullName}</Text>
            <Text style={[styles.headerSection, { color: theme.headerMuted }, !group && recipientOnline && styles.presenceOnlineText]}>{chatSubtitle}</Text>
          </View>
        </View>
        <View style={styles.headerActions}>
          <IconButton label={`Audio call ${fullName}`} disabled={callBusy || !conversationId} onPress={() => { if (conversationId) onStartCall('audio', conversationId); }} icon={<Phone size={19} color="#ffffff" />} dark />
          <IconButton label={`Video call ${fullName}`} disabled={callBusy || !conversationId} onPress={() => { if (conversationId) onStartCall('video', conversationId); }} icon={<Video size={20} color="#ffffff" />} dark />
          <IconButton label="Sign out" onPress={onLogout} icon={<LogOut size={20} color="#ffffff" />} dark />
        </View>
      </ScreenHeader>

      {selectionMode ? (
        <View style={[styles.messageSelectionToolbar, { backgroundColor: theme.surface, borderBottomColor: theme.border }]}>
          <Pressable accessibilityRole="button" accessibilityLabel="Cancel message selection" onPress={() => setSelectedMessageIds(new Set())} style={styles.messageSelectionAction}>
            <X size={20} color={theme.text} />
          </Pressable>
          <Text style={[styles.messageSelectionCount, { color: theme.text }]}>{selectedMessageIds.size} selected</Text>
          <View style={styles.flex} />
          <Pressable accessibilityRole="button" accessibilityLabel="Forward selected messages" disabled={messageActionBusy} onPress={openForwardPicker} style={[styles.messageSelectionAction, messageActionBusy && styles.disabled]}>
            {messageActionBusy ? <ActivityIndicator size="small" color={theme.accent} /> : <Forward size={20} color={theme.accent} />}
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={canDeleteSelected ? 'Delete selected messages' : 'Only your own messages can be deleted'} disabled={!canDeleteSelected || messageActionBusy} onPress={confirmDeleteSelectedMessages} style={[styles.messageSelectionAction, (!canDeleteSelected || messageActionBusy) && styles.disabled]}>
            <Trash2 size={20} color={canDeleteSelected ? '#b83229' : theme.muted} />
          </Pressable>
        </View>
      ) : null}

      <Modal visible={showForwardPicker} transparent animationType="fade" onRequestClose={() => setShowForwardPicker(false)}>
        <View style={styles.forwardModalBackdrop}>
          <View style={[styles.forwardModalCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <View style={styles.forwardModalHeader}>
              <View style={styles.flex}>
                <Text style={[styles.forwardModalTitle, { color: theme.text }]}>Forward to</Text>
                <Text style={[styles.forwardModalSubtitle, { color: theme.muted }]}>{selectedMessageIds.size} selected</Text>
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel="Close forward list" onPress={() => setShowForwardPicker(false)} style={styles.messageSelectionAction}><X size={20} color={theme.text} /></Pressable>
            </View>
            <ScrollView style={styles.forwardTargetList}>
              {forwardTargets.length ? forwardTargets.map((item) => (
                <Pressable key={item.id} accessibilityRole="button" accessibilityLabel={`Forward to ${forwardTargetName(item)}`} disabled={messageActionBusy} onPress={() => forwardSelectedMessages(item.id)} style={({ pressed }) => [styles.forwardTarget, { borderBottomColor: theme.border }, pressed && styles.pressed]}>
                  <View style={[styles.userAvatar, { backgroundColor: theme.avatar }]}><Text style={[styles.userAvatarText, { color: theme.accent }]}>{companyInitials(forwardTargetName(item))}</Text></View>
                  <Text style={[styles.forwardTargetName, { color: theme.text }]} numberOfLines={1}>{forwardTargetName(item)}</Text>
                  {messageActionBusy ? <ActivityIndicator size="small" color={theme.accent} /> : <Forward size={18} color={theme.accent} />}
                </Pressable>
              )) : <Text style={[styles.forwardEmpty, { color: theme.muted }]}>No other conversations are available.</Text>}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {error ? <View style={[styles.chatFeedback, { backgroundColor: theme.page }]}><FeedbackMessage type="error" message={error} /></View> : null}
      {loading ? <View style={[styles.flex, styles.centered]}><ActivityIndicator color={theme.accent} /></View> : (
        <View style={[styles.chatContent, { backgroundColor: theme.page }]}>
          <ScrollView
            ref={messageListRef}
            style={styles.messageScroller}
            contentContainerStyle={[
              styles.messageList,
              { backgroundColor: theme.page },
              messages.length === 0 && styles.emptyMessageList,
              Platform.OS === 'android' && { paddingBottom: keyboardHeight ? keyboardHeight + 118 : 118 },
            ]}
            onContentSizeChange={() => messageListRef.current?.scrollToEnd({ animated: true })}
          >
            {messages.length === 0 ? (
              <View style={styles.emptyChat}>
                <MessageCircle size={34} color="#7b8791" />
                <Text style={styles.emptyTitle}>Start your conversation</Text>
                <Text style={styles.emptyText}>{group ? `Send the first message to ${group.group_name}.` : `Send the first message to ${person?.first_name || 'your colleague'}.`}</Text>
              </View>
            ) : messages.map((message) => {
              const mine = message.sender_id === currentUser?.id;
              const selected = selectedMessageIds.has(message.id);
              const receipts = group && mine ? message.group_receipts : null;
              const readers = receipts?.readBy ?? [];
              const receiptLabel = readers.length ? `Read by ${readers.slice(0, 2).join(', ')}${readers.length > 2 ? ` +${readers.length - 2}` : ''}`
                : receipts?.total ? `Delivered to ${receipts.delivered}/${receipts.total}` : '';
              return (
                <View key={message.id} style={[styles.messageRow, mine ? styles.messageRowMine : styles.messageRowTheirs]}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${selected ? 'Deselect' : 'Select'} message`}
                    accessibilityState={{ selected }}
                    delayLongPress={300}
                    onLongPress={() => toggleMessageSelection(message.id)}
                    onPress={() => { if (selectionMode) toggleMessageSelection(message.id); }}
                    style={[styles.messageBubble, mine ? [styles.messageBubbleMine, { backgroundColor: theme.accent }] : [styles.messageBubbleTheirs, { backgroundColor: theme.surface, borderColor: theme.border }], selected && styles.messageBubbleSelected]}
                  >
                    {group && !mine ? <Text style={[styles.messageSender, { color: theme.accent }]}>{[message.sender_first_name, message.sender_last_name].filter(Boolean).join(' ')}</Text> : null}
                    {message.metadata?.forwardedFromMessageId ? <Text style={[styles.forwardedLabel, { color: mine ? theme.onAccent : theme.muted }]}>Forwarded</Text> : null}
                    {message.content ? <Text style={[styles.messageText, { color: mine ? theme.onAccent : theme.text }]}>{message.content}</Text> : null}
                    {message.attachments?.map((attachment) => attachment.mime_type?.startsWith('audio/') ? (
                      <VoiceMessagePlayer key={attachment.id} token={token} conversationId={conversationId!} attachment={attachment} mine={mine} onSelect={selectionMode ? () => toggleMessageSelection(message.id) : undefined} />
                    ) : (
                      <Pressable key={attachment.id} accessibilityRole="button" accessibilityLabel={selectionMode ? 'Select attachment message' : `Download ${attachment.file_name}`} onPress={selectionMode ? () => toggleMessageSelection(message.id) : () => handleDownload(attachment.id, attachment.file_name)} style={[styles.attachmentCard, mine && styles.attachmentCardMine]}>
                        {attachment.mime_type?.startsWith('image/') ? <Paperclip size={17} color={mine ? '#ffffff' : '#146A5A'} /> : <FileText size={17} color={mine ? '#ffffff' : '#146A5A'} />}
                        <View style={styles.attachmentIdentity}><Text numberOfLines={1} style={[styles.attachmentName, mine && styles.attachmentNameMine]}>{attachment.file_name}</Text><Text style={[styles.attachmentSize, mine && styles.attachmentSizeMine]}>{formatFileSize(Number(attachment.file_size))}</Text></View>
                        <Download size={16} color={mine ? '#ffffff' : '#52616c'} />
                      </Pressable>
                    ))}
                    <View style={styles.messageMetaRow}>
                      <Text style={[styles.messageTime, mine && styles.messageTimeMine]}>{new Date(message.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</Text>
                      {mine ? (
                        <Text
                          accessibilityLabel={`Message ${message.delivery_status || 'sent'}`}
                          style={[styles.messageTicks, message.delivery_status === 'read' ? styles.messageTicksRead : styles.messageTicksPending]}
                        >{message.delivery_status === 'sent' || !message.delivery_status ? '✓ Sent' : message.delivery_status === 'read' ? '✓✓ Read' : '✓✓ Delivered'}</Text>
                      ) : null}
                    </View>
                    {receiptLabel ? <Text style={[styles.messageTime, { color: theme.onAccent }]}>{receiptLabel}</Text> : null}
                  </Pressable>
                </View>
              );
            })}
          </ScrollView>
          <Pressable accessibilityRole="button" accessibilityLabel="Refresh messages" disabled={refreshing || !conversationId} onPress={() => conversationId && loadMessages(conversationId, true)} style={({ pressed }) => [styles.chatRefresh, { backgroundColor: theme.page }, pressed && styles.pressed]}>
            {refreshing ? <ActivityIndicator size="small" color={theme.accent} /> : <RefreshCw size={14} color={theme.accent} />}
            <Text style={[styles.refreshText, { color: theme.accent }]}>Refresh</Text>
          </Pressable>
          <KeyboardAvoidingView
            style={[
              styles.chatComposerArea,
              { backgroundColor: theme.surface },
              Platform.OS === 'android' && { bottom: keyboardHeight ? keyboardHeight : 0, paddingBottom: keyboardHeight ? 8 : 34 },
            ]}
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          >
            <View style={[styles.composer, { backgroundColor: theme.surface, borderTopColor: theme.border }]}>
              <Pressable accessibilityRole="button" accessibilityLabel={recorderState.isRecording ? 'Cancel voice recording' : 'Attach file'} disabled={uploading || sendingVoice || !conversationId} onPress={recorderState.isRecording ? () => finishVoiceRecording(false) : handlePickAttachment} style={({ pressed }) => [styles.attachButton, { backgroundColor: theme.surfaceAlt, borderColor: theme.border }, (uploading || sendingVoice) && styles.disabled, pressed && styles.pressed]}>
                {uploading ? <ActivityIndicator size="small" color={theme.accent} /> : recorderState.isRecording ? <X size={20} color="#a32d25" /> : <Paperclip size={20} color={theme.accent} />}
              </Pressable>
              {recorderState.isRecording ? (
                <View style={styles.recordingStatus}>
                  <View style={styles.recordingDot} />
                  <View style={styles.flex}><Text style={styles.recordingTitle}>Recording voice message</Text><Text style={styles.recordingHint}>Tap stop to send · {formatAudioTime(recorderState.durationMillis / 1000)}</Text></View>
                </View>
              ) : (
                <TextInput
                  accessibilityLabel="Message"
                  value={draft}
                  onChangeText={setDraft}
                  onFocus={() => {
                    if (Platform.OS === 'android' && !keyboardHeight) setKeyboardHeight(320);
                    setTimeout(() => messageListRef.current?.scrollToEnd({ animated: true }), 80);
                  }}
                  placeholder="Write a message"
                  placeholderTextColor={theme.muted}
                  multiline
                  maxLength={4000}
                  style={[styles.composerInput, { backgroundColor: theme.surface, borderColor: theme.border, color: theme.text }]}
                  {...(Platform.OS === 'web' ? { onPaste: handleInputPaste } : {})}
                />
              )}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={recorderState.isRecording ? 'Stop and send voice message' : draft.trim() ? 'Send message' : 'Record voice message'}
                disabled={sending || sendingVoice || uploading || !conversationId}
                onPress={recorderState.isRecording ? () => finishVoiceRecording(true) : draft.trim() ? handleSend : startVoiceRecording}
                style={({ pressed }) => [styles.sendButton, { backgroundColor: pressed ? theme.accentPressed : theme.accent }, (sending || sendingVoice || uploading || !conversationId) && styles.disabled, recorderState.isRecording && styles.recordingStopButton]}
              >
                {sending || sendingVoice ? <ActivityIndicator size="small" color="#ffffff" /> : recorderState.isRecording ? <Square size={17} color="#ffffff" fill="#ffffff" /> : draft.trim() ? <Send size={19} color="#ffffff" /> : <Mic size={20} color="#ffffff" />}
              </Pressable>
            </View>
          </KeyboardAvoidingView>
        </View>
      )}
    </View>
    </View>
  );
}

function UserListScreen({
  token,
  onCreate,
  onOpenCompany,
  onOpenStudio,
  onPeople,
  onEdit,
  onSwitchOrganization,
  onLogout,
}: {
  token: string;
  onCreate: () => void;
  onOpenCompany?: () => void;
  onOpenStudio: () => void;
  onPeople: () => void;
  onEdit: (user: User) => void;
  onSwitchOrganization: () => void;
  onLogout: () => Promise<void>;
}) {
  const { selection, theme, setTheme } = useTheme();
  const [company, setCompany] = useState<Company | null>(null);
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [staffQuery, setStaffQuery] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState('');
  const [managingDepartments, setManagingDepartments] = useState(false);
  const [error, setError] = useState('');
  const darkMode = selection === 'dark' || (selection === 'system' && theme.id === 'dark');
  const staffDepartments = [...new Set(users.flatMap((user) => user.department_names ?? []))].sort();
  const visibleUsers = users.filter((user) => (!departmentFilter || user.department_names?.includes(departmentFilter))
    && [user.first_name, user.last_name, user.username, user.mobile_number, user.job_title].filter(Boolean).join(' ')
      .toLowerCase().includes(staffQuery.trim().toLowerCase()));

  async function loadUsers(showRefresh = false) {
    if (showRefresh) setRefreshing(true);
    else setLoading(true);
    setError('');
    try {
      const [companyResult, currentUserResult, userResults] = await Promise.all([
        getCurrentCompany(token),
        getCurrentUser(token),
        getUsers(token),
      ]);
      setCompany(companyResult);
      setCurrentUser(currentUserResult);
      setUsers(userResults);
    } catch (loadError) {
      if (loadError instanceof ApiError && loadError.status === 401) await onLogout();
      else setError(loadError instanceof ApiError ? loadError.message : 'Users could not be loaded.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  useEffect(() => {
    loadUsers();
  }, [token]);

  async function handleRoleChange(user: User) {
    const nextRole = user.role === 'company_admin' ? 'user' : 'company_admin';
    setUpdatingId(user.id);
    setError('');
    try {
      const updated = await updateUserRole(token, user.id, nextRole);
      setUsers((current) => current.map((item) => (
        item.id === user.id ? { ...item, role: updated.role } : item
      )));
    } catch (roleError) {
      if (roleError instanceof ApiError && roleError.status === 401) await onLogout();
      else setError(roleError instanceof ApiError ? roleError.message : 'The administrator role could not be updated.');
    } finally {
      setUpdatingId(null);
    }
  }

  async function handleDeleteUser(user: User) {
    setUpdatingId(user.id);
    setError('');
    try {
      await deleteUser(token, user.id);
      setUsers((current) => current.filter((item) => item.id !== user.id));
      setPendingDeleteId(null);
    } catch (deleteError) {
      if (deleteError instanceof ApiError && deleteError.status === 401) await onLogout();
      else setError(deleteError instanceof ApiError ? deleteError.message : 'The user could not be deleted.');
    } finally {
      setUpdatingId(null);
    }
  }

  return (
    <View style={[styles.flex, { backgroundColor: theme.page }]}>
      <ScreenHeader>
        <View style={styles.headerIdentity}>
          <View style={styles.smallBrandMark}>
            <Text style={styles.smallBrandMarkText}>{companyInitials(company?.name)}</Text>
          </View>
          <View>
            <Text style={[styles.headerCompany, { color: theme.headerText }]}>{company?.name ?? 'Nexochat'}</Text>
            <Text style={[styles.headerSection, { color: theme.headerMuted }]}>User administration</Text>
          </View>
        </View>
        <View style={styles.headerActions}>
          <IconButton label="Switch organization" onPress={onSwitchOrganization} icon={<Building2 size={20} color={theme.accent} />} />
          <IconButton label={darkMode ? 'Use light mode' : 'Use dark mode'} onPress={() => setTheme(darkMode ? 'midnight' : 'dark')} icon={darkMode ? <Sun size={20} color="#ffffff" /> : <Moon size={20} color="#ffffff" />} dark />
          <IconButton label="Sign out" onPress={onLogout} icon={<LogOut size={20} color="#ffffff" />} dark />
        </View>
      </ScreenHeader>
      <ScrollView contentContainerStyle={[styles.listPage, { backgroundColor: theme.page }]}>
        <View style={styles.listInner}>
          <View style={styles.listTitleRow}>
            <View style={styles.flex}>
              <Text style={[styles.screenTitle, { color: theme.headerText }]}>Users</Text>
              <Text style={[styles.screenSubtitle, { color: theme.muted }]}>{visibleUsers.length} of {users.length} accounts in this company</Text>
            </View>
            <View style={styles.titleActions}>
              {onOpenCompany ? (
                <Pressable accessibilityRole="button" onPress={onOpenCompany} style={({ pressed }) => [styles.compactSecondaryButton, { backgroundColor: theme.surfaceAlt, borderColor: theme.border }, pressed && styles.pressed]}>
                  <Building2 size={17} color={theme.accent} />
                  <Text style={[styles.compactSecondaryText, { color: theme.accent }]}>Open company</Text>
                </Pressable>
              ) : null}
              <Pressable accessibilityRole="button" onPress={onOpenStudio} style={({ pressed }) => [styles.compactSecondaryButton, { backgroundColor: theme.surfaceAlt, borderColor: theme.border }, pressed && styles.pressed]}>
                <FileText size={17} color={theme.accent} />
                <Text style={[styles.compactSecondaryText, { color: theme.accent }]}>Social Media Studio</Text>
              </Pressable>
              <Pressable accessibilityRole="button" onPress={onPeople} style={({ pressed }) => [styles.compactSecondaryButton, { backgroundColor: theme.surfaceAlt, borderColor: theme.border }, pressed && styles.pressed]}>
                <MessageCircle size={17} color={theme.accent} />
                <Text style={[styles.compactSecondaryText, { color: theme.accent }]}>People</Text>
              </Pressable>
              <Pressable accessibilityRole="button" onPress={onCreate} style={({ pressed }) => [styles.compactPrimaryButton, { backgroundColor: theme.accent }, pressed && styles.primaryButtonPressed]}>
                <UserPlus size={17} color={theme.onAccent} />
                <Text style={[styles.compactPrimaryText, { color: theme.onAccent }]}>Add user</Text>
              </Pressable>
            </View>
          </View>

          {error ? <FeedbackMessage type="error" message={error} /> : null}
          <View style={styles.listTitleRow}>
            <Pressable accessibilityRole="button" accessibilityState={{ expanded: managingDepartments }} onPress={() => setManagingDepartments(!managingDepartments)}
              style={[styles.compactSecondaryButton, { backgroundColor: theme.surfaceAlt, borderColor: theme.border }]}>
              <Text style={[styles.compactSecondaryText, { color: theme.accent }]}>{managingDepartments ? 'Hide departments' : 'Manage departments'}</Text>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="Refresh users" disabled={refreshing}
              onPress={() => loadUsers(true)} style={({ pressed }) => [styles.refreshButton, pressed && styles.pressed]}>
              {refreshing ? <ActivityIndicator size="small" color={theme.accent} /> : <RefreshCw size={16} color={theme.accent} />}
              <Text style={[styles.refreshText, { color: theme.accent }]}>Refresh</Text>
            </Pressable>
          </View>
          {managingDepartments ? <DepartmentManagement token={token} onChange={() => void loadUsers(true)} /> : null}
          <Field label="Search staff" value={staffQuery} onChangeText={setStaffQuery} placeholder="Name, username, mobile, or job title" />
          {staffDepartments.length ? <View style={[styles.titleActions, { justifyContent: 'flex-start' }]}>
            {['', ...staffDepartments].map((name) => <Segment key={name} label={name || 'All departments'}
              selected={departmentFilter === name} onPress={() => setDepartmentFilter(name)} />)}
          </View> : null}

          {loading ? (
            <ActivityIndicator color={theme.accent} style={styles.listLoader} />
          ) : visibleUsers.length === 0 ? (
            <View style={[styles.emptyState, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <Users size={30} color={theme.muted} />
              <Text style={[styles.emptyTitle, { color: theme.text }]}>{users.length ? 'No matching staff' : 'No users yet'}</Text>
              <Text style={[styles.emptyText, { color: theme.muted }]}>{users.length ? 'Try another name or department.' : 'Create the first employee account for this company.'}</Text>
            </View>
          ) : (
            <View style={styles.userList}>
              {visibleUsers.map((user) => {
                const isCurrentUser = user.id === currentUser?.id;
                const isActive = user.status === 'active';
                const fullName = [user.first_name, user.last_name].filter(Boolean).join(' ');
                return (
                  <View key={user.id} style={[styles.userCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                    <View style={styles.userCardTop}>
                      <ProfileAvatar token={token} photoUrl={user.profile_photo_url} initials={companyInitials(fullName)} />
                      <View style={styles.userIdentity}>
                        <Text style={[styles.userName, { color: theme.text }]}>{fullName}</Text>
                        <Text style={[styles.userMeta, { color: theme.muted }]}>{user.job_title || user.mobile_number || `@${user.username}`}</Text>
                      </View>
                      <View style={[styles.statusBadge, isActive ? styles.statusBadgeActive : styles.statusBadgeInactive]}>
                        <Text style={[styles.statusText, isActive ? styles.statusTextActive : styles.statusTextInactive]}>{user.status}</Text>
                      </View>
                    </View>

                    <View style={[styles.userDetails, { borderTopColor: theme.border }]}>
                      {user.job_title ? <Text style={[styles.userDetailText, { color: theme.muted }]}>{user.mobile_number || `@${user.username}`}</Text> : null}
                      <Text style={[styles.userDetailText, { color: theme.muted }]}>{user.department_names?.length ? user.department_names.join(', ') : 'No department'}</Text>
                      <Text style={[styles.userDetailText, { color: theme.muted }]}>{user.role === 'company_admin' ? 'Company admin' : user.role === 'super_admin' ? 'Super admin' : 'User'}</Text>
                    </View>

                    <View style={styles.cardActions}>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`View or edit ${fullName}`}
                        onPress={() => onEdit(user)}
                        style={({ pressed }) => [styles.statusAction, styles.editAction, { backgroundColor: theme.surfaceAlt, borderColor: theme.border }, pressed && styles.pressed]}
                      >
                        <Pencil size={16} color={theme.accent} />
                        <Text style={[styles.editActionText, { color: theme.accent }]}>View / Edit</Text>
                      </Pressable>
                      {!isCurrentUser && user.role !== 'super_admin' ? <Pressable accessibilityRole="button" accessibilityLabel={user.role === 'company_admin' ? `Remove admin role from ${fullName}` : `Assign ${fullName} as admin`} disabled={updatingId === user.id} onPress={() => handleRoleChange(user)} style={({ pressed }) => [styles.statusAction, { backgroundColor: theme.surfaceAlt, borderColor: theme.border }, updatingId === user.id && styles.disabled, pressed && styles.pressed]}>{updatingId === user.id ? <ActivityIndicator size="small" color={theme.accent} /> : <ShieldCheck size={16} color={theme.accent} />}<Text style={[styles.statusActionText, { color: theme.accent }]}>{user.role === 'company_admin' ? 'Remove admin' : 'Make admin'}</Text></Pressable> : null}
                      {!isCurrentUser && user.role !== 'super_admin' ? <Pressable accessibilityRole="button" accessibilityLabel={`Delete user ${fullName}`} disabled={updatingId === user.id} onPress={() => setPendingDeleteId(user.id)} style={({ pressed }) => [styles.statusAction, styles.statusActionSuspend, updatingId === user.id && styles.disabled, pressed && styles.pressed]}><UserX size={16} color="#a32d25" /><Text style={[styles.statusActionText, styles.statusActionTextSuspend]}>Delete</Text></Pressable> : null}
                    </View>
                    {pendingDeleteId === user.id ? <View style={[styles.deleteUserConfirmation, { backgroundColor: theme.surfaceAlt, borderColor: theme.border }]}><View style={styles.flex}><Text style={[styles.deleteUserTitle, { color: theme.text }]}>Delete {fullName}?</Text><Text style={[styles.deleteUserText, { color: theme.muted }]}>The account will lose access immediately. Existing chat and call history will be preserved.</Text></View><View style={styles.deleteUserActions}><Pressable accessibilityRole="button" accessibilityLabel="Cancel user deletion" onPress={() => setPendingDeleteId(null)} style={({ pressed }) => [styles.compactSecondaryButton, { backgroundColor: theme.surface, borderColor: theme.border }, pressed && styles.pressed]}><Text style={[styles.compactSecondaryText, { color: theme.accent }]}>Cancel</Text></Pressable><Pressable accessibilityRole="button" accessibilityLabel={`Confirm delete user ${fullName}`} disabled={updatingId === user.id} onPress={() => handleDeleteUser(user)} style={({ pressed }) => [styles.compactPrimaryButton, { backgroundColor: '#A32D25' }, pressed && styles.pressed]}>{updatingId === user.id ? <ActivityIndicator size="small" color="#ffffff" /> : <UserX size={16} color="#ffffff" />}<Text style={styles.compactPrimaryText}>Delete user</Text></Pressable></View></View> : null}
                  </View>
                );
              })}
            </View>
          )}
        </View>
      </ScrollView>
    </View>
  );
}

function EditUserScreen({
  token,
  user,
  canChangeStatus,
  onStatusChanged,
  onSaved,
  onPassword,
  onBack,
  onLogout,
}: {
  token: string;
  user: User;
  canChangeStatus: boolean;
  onStatusChanged: (user: User) => void;
  onSaved: (user: User) => void;
  onPassword: () => void;
  onBack: () => void;
  onLogout: () => Promise<void>;
}) {
  const { theme } = useTheme();
  const [form, setForm] = useState<UserEditForm>({
    firstName: user.first_name,
    lastName: user.last_name ?? '',
    employeeCode: user.employee_code ?? '',
    jobTitle: user.job_title ?? '',
    mobileNumber: user.mobile_number ?? '',
    countryCode: user.country_code ?? '',
    timezone: user.timezone ?? '',
    email: user.email ?? '',
    role: user.role === 'user' ? 'user' : 'company_admin',
    departmentIds: user.department_ids ?? [],
  });
  const [company, setCompany] = useState<Company | null>(null);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<FieldName, string>>>({});
  const [confirmStatus, setConfirmStatus] = useState(false);
  const [statusBusy, setStatusBusy] = useState(false);

  useEffect(() => {
    Promise.all([getDepartments(token), getCurrentCompany(token)])
      .then(([items, currentCompany]) => {
        setDepartments(items.filter((department) => department.status === 'active'));
        setCompany(currentCompany);
      })
      .catch(async (loadError) => {
        if (loadError instanceof ApiError && loadError.status === 401) await onLogout();
        else setError(loadError instanceof ApiError ? loadError.message : 'User details could not be loaded.');
      })
      .finally(() => setLoading(false));
  }, [token, onLogout]);

  function updateField(field: FieldName, value: string) {
    setForm((current) => ({ ...current, [field]: value }));
    if (fieldErrors[field]) setFieldErrors((current) => ({ ...current, [field]: undefined }));
  }

  function toggleDepartment(id: string) {
    setForm((current) => ({
      ...current,
      departmentIds: current.departmentIds.includes(id)
        ? current.departmentIds.filter((departmentId) => departmentId !== id)
        : [...current.departmentIds, id],
    }));
  }

  function validateEditForm() {
    const nextErrors: Partial<Record<FieldName, string>> = {};
    if (!form.firstName.trim()) nextErrors.firstName = 'First name is required.';
    if (user.mobile_number && !/^\+[1-9]\d{6,14}$/.test(form.mobileNumber.trim().replace(/[\s().-]/g, ''))) {
      nextErrors.mobileNumber = 'Use international format, for example +966536547919.';
    }
    if (form.countryCode.trim() && !/^[A-Za-z]{2}$/.test(form.countryCode.trim())) nextErrors.countryCode = 'Use a two-letter code such as IN or SA.';
    if (form.timezone.trim() && !/^[A-Za-z_]+(?:\/[A-Za-z0-9_+\-]+)+$/.test(form.timezone.trim())) nextErrors.timezone = 'Use a timezone such as Asia/Kolkata.';
    if (form.email.trim() && !/^\S+@\S+\.\S+$/.test(form.email.trim())) nextErrors.email = 'Enter a valid email address.';
    setFieldErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  }

  async function handleSave() {
    setError('');
    if (!validateEditForm()) return;
    setSubmitting(true);
    try {
      const updated = await updateUser(token, user.id, form, user.role);
      onSaved({ ...user, ...updated, department_ids: form.departmentIds, department_names: departments.filter((item) => form.departmentIds.includes(item.id)).map((item) => item.name) });
    } catch (saveError) {
      if (saveError instanceof ApiError && saveError.status === 401) await onLogout();
      else setError(saveError instanceof ApiError ? saveError.message : 'The user details could not be saved.');
    } finally {
      setSubmitting(false);
    }
  }

  async function changeStatus() {
    if (statusBusy || !canChangeStatus) return;
    setStatusBusy(true);
    setError('');
    try {
      const updated = await updateUserStatus(token, user.id, user.status === 'active' ? 'suspended' : 'active');
      onStatusChanged({ ...user, status: updated.status });
      setConfirmStatus(false);
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) await onLogout();
      else setError(cause instanceof Error ? cause.message : 'Unable to update account status.');
    } finally {
      setStatusBusy(false);
    }
  }

  const fullName = [user.first_name, user.last_name].filter(Boolean).join(' ');

  return (
    <View style={styles.flex}>
      <ScreenHeader>
        <View style={styles.headerIdentity}>
          <View style={styles.smallBrandMark}><Text style={styles.smallBrandMarkText}>{companyInitials(company?.name)}</Text></View>
          <View><Text style={[styles.headerCompany, { color: theme.headerText }]}>{company?.name ?? 'Nexochat'}</Text><Text style={[styles.headerSection, { color: theme.headerMuted }]}>User administration</Text></View>
        </View>
        <View style={styles.headerActions}>
          <IconButton label="Back to users" onPress={onBack} icon={<ChevronLeft size={21} color="#ffffff" />} dark />
          <IconButton label="Sign out" onPress={onLogout} icon={<LogOut size={20} color="#ffffff" />} dark />
        </View>
      </ScreenHeader>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.formPage} keyboardShouldPersistTaps="handled">
          <View style={styles.formInner}>
            <View style={styles.titleRow}><View style={styles.flex}><Text style={[styles.screenTitle, { color: theme.headerText }]}>User details</Text><Text style={styles.screenSubtitle}>View and update {fullName}'s account information.</Text></View></View>
            {error ? <FeedbackMessage type="error" message={error} /> : null}
            {loading ? <ActivityIndicator color="#146A5A" style={styles.listLoader} /> : (
              <>
                <SectionLabel icon={<Pencil size={17} color="#146A5A" />} label="Employee details" />
                <View style={styles.twoColumnRow}>
                  <View style={styles.column}><Field label="First name *" value={form.firstName} onChangeText={(value) => updateField('firstName', value)} error={fieldErrors.firstName} /></View>
                  <View style={styles.column}><Field label="Last name" value={form.lastName} onChangeText={(value) => updateField('lastName', value)} /></View>
                </View>
                <View style={styles.twoColumnRow}>
                  <View style={styles.column}><Field label="Employee code" value={form.employeeCode} onChangeText={(value) => updateField('employeeCode', value)} autoCapitalize="characters" /></View>
                  <View style={styles.column}><Field label="Job title" value={form.jobTitle} onChangeText={(value) => updateField('jobTitle', value)} icon={<BriefcaseBusiness size={18} color="#6E5058" />} /></View>
                </View>
                {user.mobile_number ? (
                  <Field label="Mobile number with country code *" value={form.mobileNumber} onChangeText={(value) => updateField('mobileNumber', value)} keyboardType="phone-pad" error={fieldErrors.mobileNumber} icon={<Phone size={18} color="#6E5058" />} />
                ) : (
                  <View style={styles.fieldGroup}><Text style={styles.inputLabel}>Username</Text><View style={styles.readOnlyValue}><Text style={styles.readOnlyValueText}>@{user.username}</Text></View></View>
                )}
                <View style={styles.twoColumnRow}>
                  <View style={styles.column}><Field label="Work country code" value={form.countryCode} onChangeText={(value) => updateField('countryCode', value)} placeholder="IN" autoCapitalize="characters" maxLength={2} error={fieldErrors.countryCode} /></View>
                  <View style={styles.column}><Field label="Work timezone" value={form.timezone} onChangeText={(value) => updateField('timezone', value)} placeholder="Asia/Kolkata" autoCapitalize="none" error={fieldErrors.timezone} /></View>
                </View>
                <Field label="Email" value={form.email} onChangeText={(value) => updateField('email', value)} keyboardType="email-address" autoCapitalize="none" error={fieldErrors.email} icon={<Mail size={18} color="#6E5058" />} />

                <SectionLabel icon={<ShieldCheck size={17} color="#146A5A" />} label="Access" />
                <Text style={styles.inputLabel}>Role</Text>
                {user.role === 'super_admin' ? <View style={styles.readOnlyValue}><Text style={styles.readOnlyValueText}>Super admin</Text></View> : (
                  <View style={styles.segmentedControl}>
                    <Segment label="User" selected={form.role === 'user'} onPress={() => setForm({ ...form, role: 'user' })} />
                    <Segment label="Company admin" selected={form.role === 'company_admin'} onPress={() => setForm({ ...form, role: 'company_admin' })} />
                  </View>
                )}
                <Text style={styles.inputLabel}>Departments</Text>
                <View style={styles.departmentGrid}>
                  {departments.map((department) => {
                    const selected = form.departmentIds.includes(department.id);
                    return <Pressable key={department.id} accessibilityRole="checkbox" accessibilityState={{ checked: selected }} onPress={() => toggleDepartment(department.id)} style={[styles.departmentOption, selected && styles.departmentOptionSelected]}><View style={[styles.checkbox, selected && styles.checkboxSelected]}>{selected ? <Check size={14} strokeWidth={3} color="#ffffff" /> : null}</View><Text style={[styles.departmentText, selected && styles.departmentTextSelected]}>{department.name}</Text></Pressable>;
                  })}
                </View>

                <View style={styles.passwordShortcut}>
                  <View style={styles.flex}><Text style={styles.passwordShortcutTitle}>Account password</Text><Text style={styles.passwordShortcutText}>Set a new password for this user.</Text></View>
                  <Pressable accessibilityRole="button" onPress={onPassword} style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]}><KeyRound size={16} color="#146A5A" /><Text style={styles.secondaryButtonText}>Change password</Text></Pressable>
                </View>
                {user.status === 'active' && user.role !== 'super_admin' ? <StudioMemberAccess token={token} userId={user.id} /> : null}
                {canChangeStatus ? <View style={styles.passwordShortcut}>
                  <View style={styles.flex}>
                    <Text style={styles.passwordShortcutTitle}>Account status · {user.status}</Text>
                    <Text style={styles.passwordShortcutText}>{confirmStatus && user.status === 'active' ? 'A suspended user cannot sign in or use Studio.' : 'Manage this user’s access to the organization.'}</Text>
                  </View>
                  {confirmStatus ? <View style={styles.titleActions}>
                    <Pressable accessibilityRole="button" disabled={statusBusy} onPress={() => setConfirmStatus(false)} style={styles.secondaryButton}>
                      <Text style={styles.secondaryButtonText}>Cancel</Text>
                    </Pressable>
                    <Pressable accessibilityRole="button" disabled={statusBusy} onPress={() => void changeStatus()} style={styles.secondaryButton}>
                      <Text style={styles.secondaryButtonText}>{user.status === 'active' ? 'Confirm suspend' : 'Confirm activate'}</Text>
                    </Pressable>
                  </View> : <Pressable accessibilityRole="button" onPress={() => setConfirmStatus(true)} style={styles.secondaryButton}>
                    <Text style={styles.secondaryButtonText}>{user.status === 'active' ? 'Suspend user' : 'Activate user'}</Text>
                  </Pressable>}
                </View> : null}
                <View style={styles.footerActions}><PrimaryButton label="Save changes" loading={submitting} onPress={handleSave} icon={<Check size={19} color="#ffffff" />} /></View>
              </>
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

function ChangePasswordScreen({ token, user, onBack, onDone, onLogout }: { token: string; user: User; onBack: () => void; onDone: () => void; onLogout: () => Promise<void> }) {
  const { theme } = useTheme();
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const fullName = [user.first_name, user.last_name].filter(Boolean).join(' ');

  async function handleChangePassword() {
    setError('');
    if (newPassword.length < 8) return setError('Password must contain at least 8 characters.');
    if (newPassword !== confirmPassword) return setError('The passwords do not match.');
    setSubmitting(true);
    try {
      await changeUserPassword(token, user.id, newPassword);
      onDone();
    } catch (passwordError) {
      if (passwordError instanceof ApiError && passwordError.status === 401) await onLogout();
      else setError(passwordError instanceof ApiError ? passwordError.message : 'The password could not be changed.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <View style={styles.flex}>
      <ScreenHeader>
        <View style={styles.headerIdentity}><View style={styles.smallBrandMark}><KeyRound size={18} color="#202830" /></View><View><Text style={[styles.headerCompany, { color: theme.headerText }]}>Nexochat</Text><Text style={[styles.headerSection, { color: theme.headerMuted }]}>Password management</Text></View></View>
        <View style={styles.headerActions}><IconButton label="Back to user details" onPress={onBack} icon={<ChevronLeft size={21} color="#ffffff" />} dark /><IconButton label="Sign out" onPress={onLogout} icon={<LogOut size={20} color="#ffffff" />} dark /></View>
      </ScreenHeader>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.formPage} keyboardShouldPersistTaps="handled"><View style={styles.passwordForm}>
          <View style={styles.titleRow}><View style={styles.flex}><Text style={[styles.screenTitle, { color: theme.headerText }]}>Change password</Text><Text style={styles.screenSubtitle}>Set a new sign-in password for {fullName}.</Text></View></View>
          {error ? <FeedbackMessage type="error" message={error} /> : null}
          <Field label="New password *" value={newPassword} onChangeText={setNewPassword} secureTextEntry={!showPassword} autoCapitalize="none" rightAction={<IconButton label={showPassword ? 'Hide password' : 'Show password'} onPress={() => setShowPassword(!showPassword)} icon={showPassword ? <EyeOff size={19} color="#4d5964" /> : <Eye size={19} color="#4d5964" />} />} />
          <Field label="Confirm new password *" value={confirmPassword} onChangeText={setConfirmPassword} secureTextEntry={!showPassword} autoCapitalize="none" />
          <Text style={styles.passwordHint}>Use at least 8 characters. The new password takes effect immediately.</Text>
          <View style={styles.footerActions}><PrimaryButton label="Update password" loading={submitting} onPress={handleChangePassword} icon={<KeyRound size={18} color="#ffffff" />} /></View>
        </View></ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

function CreateCompanyScreen({ token, onCreated, onBack, onLogout }: {
  token: string;
  onCreated: () => void;
  onBack: () => void;
  onLogout: () => Promise<void>;
}) {
  const { theme } = useTheme();
  const [form, setForm] = useState<NewCompanyInput>({
    name: '', slug: '', country: '', timezone: 'Asia/Riyadh', departments: [], studioEnabled: false,
    admin: { firstName: '', lastName: '', loginMethod: 'mobile', dialCode: '+966', mobileNumber: '', username: '', email: '', password: '' },
  });
  const [departmentText, setDepartmentText] = useState('Management');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  function updateCompany(field: keyof Omit<NewCompanyInput, 'admin' | 'departments' | 'studioEnabled'>, value: string) {
    setForm((current) => ({ ...current, [field]: value }));
  }
  function updateAdmin(field: keyof NewCompanyInput['admin'], value: string) {
    setForm((current) => ({ ...current, admin: { ...current.admin, [field]: value } }));
  }

  async function handleCreateCompany() {
    const admin = form.admin;
    const validIdentity = admin.loginMethod === 'mobile'
      ? /^\d{6,14}$/.test(admin.mobileNumber.replace(/\D/g, '').replace(/^0+/, ''))
      : /^[A-Za-z0-9._-]{3,50}$/.test(admin.username.trim());
    if (!form.name.trim() || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(form.slug.trim()) || !form.timezone.trim() || !admin.firstName.trim() || !validIdentity || admin.password.length < 8) {
      setError('Complete the company, first admin login, and temporary password fields. The slug must use lowercase letters, numbers, or hyphens.');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      await createCompany(token, {
        ...form,
        departments: departmentText.split(',').map((item) => item.trim()).filter(Boolean),
      });
      onCreated();
    } catch (createError) {
      if (createError instanceof ApiError && createError.status === 401) await onLogout();
      else setError(createError instanceof ApiError ? createError.message : 'The company could not be opened.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <View style={styles.flex}>
      <ScreenHeader>
        <View style={styles.headerIdentity}><View style={styles.smallBrandMark}><Building2 size={20} color="#202830" /></View><View><Text style={[styles.headerCompany, { color: theme.headerText }]}>Nexochat</Text><Text style={[styles.headerSection, { color: theme.headerMuted }]}>Company administration</Text></View></View>
        <View style={styles.headerActions}><IconButton label="Back to users" onPress={onBack} icon={<ChevronLeft size={21} color="#ffffff" />} dark /><IconButton label="Sign out" onPress={onLogout} icon={<LogOut size={20} color="#ffffff" />} dark /></View>
      </ScreenHeader>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.formPage} keyboardShouldPersistTaps="handled"><View style={styles.formInner}>
          <View style={styles.titleRow}><View style={styles.flex}><Text style={[styles.screenTitle, { color: theme.headerText }]}>Open new company</Text><Text style={styles.screenSubtitle}>Create the company and its first Company Admin in one secure step.</Text></View></View>
          {error ? <FeedbackMessage type="error" message={error} /> : null}
          <SectionLabel icon={<Building2 size={17} color="#146A5A" />} label="Company details" />
          <View style={styles.twoColumnRow}><View style={styles.column}><Field label="Company name *" value={form.name} onChangeText={(name) => { updateCompany('name', name); if (!form.slug) updateCompany('slug', name.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')); }} /></View><View style={styles.column}><Field label="Company slug *" value={form.slug} onChangeText={(value) => updateCompany('slug', value.toLowerCase())} autoCapitalize="none" placeholder="acme-trading" /></View></View>
          <View style={styles.twoColumnRow}><View style={styles.column}><Field label="Country" value={form.country} onChangeText={(value) => updateCompany('country', value)} /></View><View style={styles.column}><Field label="Timezone *" value={form.timezone} onChangeText={(value) => updateCompany('timezone', value)} autoCapitalize="none" placeholder="Asia/Riyadh" /></View></View>
          <Field label="Initial departments (comma separated)" value={departmentText} onChangeText={setDepartmentText} placeholder="Management, Sales, Operations" />

          <SectionLabel icon={<ShieldCheck size={17} color="#146A5A" />} label="First Company Admin" />
          <View style={styles.twoColumnRow}><View style={styles.column}><Field label="First name *" value={form.admin.firstName} onChangeText={(value) => updateAdmin('firstName', value)} /></View><View style={styles.column}><Field label="Last name" value={form.admin.lastName} onChangeText={(value) => updateAdmin('lastName', value)} /></View></View>
          <Text style={styles.inputLabel}>Admin login method</Text>
          <View style={styles.segmentedControl}><Segment label="Mobile number" selected={form.admin.loginMethod === 'mobile'} onPress={() => setForm({ ...form, admin: { ...form.admin, loginMethod: 'mobile', username: '' } })} /><Segment label="Username" selected={form.admin.loginMethod === 'username'} onPress={() => setForm({ ...form, admin: { ...form.admin, loginMethod: 'username', mobileNumber: '' } })} /></View>
          {form.admin.loginMethod === 'mobile' ? <PhoneIdentityField label="Admin mobile number *" dialCode={form.admin.dialCode} onDialCodeChange={(value) => updateAdmin('dialCode', value)} value={form.admin.mobileNumber} onChangeText={(value) => updateAdmin('mobileNumber', value)} /> : <Field label="Admin username *" value={form.admin.username} onChangeText={(value) => updateAdmin('username', value)} autoCapitalize="none" icon={<Users size={18} color="#6E5058" />} />}
          <Field label="Admin email" value={form.admin.email} onChangeText={(value) => updateAdmin('email', value)} keyboardType="email-address" autoCapitalize="none" icon={<Mail size={18} color="#6E5058" />} />
          <Field label="Temporary password *" value={form.admin.password} onChangeText={(value) => updateAdmin('password', value)} secureTextEntry={!showPassword} autoCapitalize="none" rightAction={<IconButton label={showPassword ? 'Hide password' : 'Show password'} onPress={() => setShowPassword(!showPassword)} icon={showPassword ? <EyeOff size={19} color="#4d5964" /> : <Eye size={19} color="#4d5964" />} />} />
          <View style={styles.passwordShortcut}>
            <View style={styles.flex}>
              <Text style={styles.passwordShortcutTitle}>Enable Social Media Studio</Text>
              <Text style={styles.passwordShortcutText}>Allow the organization to use Studio alongside Team chat, calls, and meetings.</Text>
            </View>
            <Switch accessibilityLabel="Enable Social Media Studio" disabled={submitting} value={Boolean(form.studioEnabled)}
              onValueChange={(studioEnabled) => setForm((current) => ({ ...current, studioEnabled }))} />
          </View>
          <View style={styles.footerActions}><PrimaryButton label="Create organization" loading={submitting} onPress={handleCreateCompany} icon={<Building2 size={19} color="#ffffff" />} /></View>
        </View></ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

function CreateUserScreen({
  token,
  onCreated,
  onBack,
  onLogout,
}: {
  token: string;
  onCreated: () => void;
  onBack: () => void;
  onLogout: () => Promise<void>;
}) {
  const { theme } = useTheme();
  const [form, setForm] = useState<UserForm>(emptyForm);
  const [company, setCompany] = useState<Company | null>(null);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [loadingDepartments, setLoadingDepartments] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<FieldName, string>>>({});

  useEffect(() => {
    Promise.all([getDepartments(token), getCurrentCompany(token)])
      .then(([items, currentCompany]) => {
        setDepartments(items.filter((department) => department.status === 'active'));
        setCompany(currentCompany);
        setForm((current) => ({ ...current, timezone: current.timezone || currentCompany.timezone }));
      })
      .catch((loadError) => {
        if (loadError instanceof ApiError && loadError.status === 401) onLogout();
        else setError('Departments could not be loaded. Pull back and try again.');
      })
      .finally(() => setLoadingDepartments(false));
  }, [token, onLogout]);

  const selectedDepartmentNames = useMemo(
    () => departments.filter((item) => form.departmentIds.includes(item.id)).map((item) => item.name),
    [departments, form.departmentIds],
  );

  function updateField(field: FieldName, value: string) {
    setForm((current) => ({ ...current, [field]: value }));
    if (fieldErrors[field]) setFieldErrors((current) => ({ ...current, [field]: undefined }));
    setSuccess('');
  }

  function toggleDepartment(id: string) {
    setForm((current) => ({
      ...current,
      departmentIds: current.departmentIds.includes(id)
        ? current.departmentIds.filter((departmentId) => departmentId !== id)
        : [...current.departmentIds, id],
    }));
  }

  function validateForm() {
    const nextErrors: Partial<Record<FieldName, string>> = {};
    if (!form.firstName.trim()) nextErrors.firstName = 'First name is required.';
    if (form.loginMethod === 'mobile' && !/^\d{6,14}$/.test(form.mobileNumber.replace(/\D/g, '').replace(/^0+/, ''))) {
      nextErrors.mobileNumber = 'Enter a valid mobile number.';
    }
    if (form.loginMethod === 'username' && !/^[A-Za-z0-9._-]{3,50}$/.test(form.username.trim())) {
      nextErrors.username = 'Use 3–50 letters, numbers, dots, underscores, or hyphens.';
    }
    if (form.countryCode.trim() && !/^[A-Za-z]{2}$/.test(form.countryCode.trim())) {
      nextErrors.countryCode = 'Use a two-letter code such as IN or SA.';
    }
    if (form.timezone.trim() && !/^[A-Za-z_]+(?:\/[A-Za-z0-9_+\-]+)+$/.test(form.timezone.trim())) {
      nextErrors.timezone = 'Use a timezone such as Asia/Kolkata.';
    }
    if (form.email.trim() && !/^\S+@\S+\.\S+$/.test(form.email.trim())) nextErrors.email = 'Enter a valid email address.';
    if (form.password.length < 8) nextErrors.password = 'Password must contain at least 8 characters.';
    setFieldErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  }

  async function handleCreateUser() {
    setError('');
    setSuccess('');
    if (!validateForm()) return;

    setSubmitting(true);
    try {
      const user = await createUser(token, form);
      setSuccess(`${user.first_name} was added successfully${selectedDepartmentNames.length ? ` to ${selectedDepartmentNames.join(', ')}` : ''}.`);
      setForm({ ...emptyForm, timezone: company?.timezone ?? '' });
      setShowPassword(false);
      onCreated();
    } catch (createError) {
      if (createError instanceof ApiError && createError.status === 401) {
        await onLogout();
        return;
      }
      setError(createError instanceof ApiError ? createError.message : 'The employee could not be created.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <View style={styles.flex}>
      <ScreenHeader>
        <View style={styles.headerIdentity}>
          <View style={styles.smallBrandMark}>
            <Text style={styles.smallBrandMarkText}>{companyInitials(company?.name)}</Text>
          </View>
          <View>
            <Text style={[styles.headerCompany, { color: theme.headerText }]}>{company?.name ?? 'Nexochat'}</Text>
            <Text style={[styles.headerSection, { color: theme.headerMuted }]}>User administration</Text>
          </View>
        </View>
        <View style={styles.headerActions}>
          <IconButton label="View users" onPress={onBack} icon={<Users size={20} color="#ffffff" />} dark />
          <IconButton label="Sign out" onPress={onLogout} icon={<LogOut size={20} color="#ffffff" />} dark />
        </View>
      </ScreenHeader>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.formPage} keyboardShouldPersistTaps="handled">
          <View style={styles.formInner}>
            <View style={styles.titleRow}>
              <View style={styles.flex}>
                <Text style={[styles.screenTitle, { color: theme.headerText }]}>Create user</Text>
                <Text style={styles.screenSubtitle}>Add an employee and assign their access.</Text>
              </View>
            </View>

            {success ? <FeedbackMessage type="success" message={success} /> : null}
            {error ? <FeedbackMessage type="error" message={error} /> : null}

            <SectionLabel icon={<UserPlus size={17} color="#146A5A" />} label="Employee details" />
            <View style={styles.twoColumnRow}>
              <View style={styles.column}>
                <Field label="First name *" value={form.firstName} onChangeText={(value) => updateField('firstName', value)} error={fieldErrors.firstName} />
              </View>
              <View style={styles.column}>
                <Field label="Last name" value={form.lastName} onChangeText={(value) => updateField('lastName', value)} />
              </View>
            </View>
            <View style={styles.twoColumnRow}>
              <View style={styles.column}>
                <Field label="Employee code" value={form.employeeCode} onChangeText={(value) => updateField('employeeCode', value)} autoCapitalize="characters" />
              </View>
              <View style={styles.column}>
                <Field label="Job title" value={form.jobTitle} onChangeText={(value) => updateField('jobTitle', value)} icon={<BriefcaseBusiness size={18} color="#6E5058" />} />
              </View>
            </View>
            <Text style={styles.inputLabel}>Login method</Text>
            <View style={styles.segmentedControl}>
              <Segment label="Mobile number" selected={form.loginMethod === 'mobile'} onPress={() => setForm({ ...form, loginMethod: 'mobile', username: '' })} />
              <Segment label="Username" selected={form.loginMethod === 'username'} onPress={() => setForm({ ...form, loginMethod: 'username', mobileNumber: '' })} />
            </View>
            {form.loginMethod === 'mobile' ? (
              <PhoneIdentityField
                label="Mobile number *"
                dialCode={form.dialCode}
                onDialCodeChange={(dialCode) => setForm({ ...form, dialCode })}
                value={form.mobileNumber}
                onChangeText={(value) => updateField('mobileNumber', value)}
                error={fieldErrors.mobileNumber}
              />
            ) : (
              <Field
                label="Username *"
                value={form.username}
                onChangeText={(value) => updateField('username', value)}
                autoCapitalize="none"
                error={fieldErrors.username}
                icon={<Users size={18} color="#6E5058" />}
              />
            )}
            <View style={styles.twoColumnRow}>
              <View style={styles.column}>
                <Field
                  label="Work country code"
                  value={form.countryCode}
                  onChangeText={(value) => updateField('countryCode', value)}
                  placeholder="IN"
                  autoCapitalize="characters"
                  maxLength={2}
                  error={fieldErrors.countryCode}
                />
              </View>
              <View style={styles.column}>
                <Field
                  label="Work timezone"
                  value={form.timezone}
                  onChangeText={(value) => updateField('timezone', value)}
                  placeholder="Asia/Kolkata"
                  autoCapitalize="none"
                  error={fieldErrors.timezone}
                />
              </View>
            </View>
            <Field
              label="Email"
              value={form.email}
              onChangeText={(value) => updateField('email', value)}
              keyboardType="email-address"
              autoCapitalize="none"
              error={fieldErrors.email}
              icon={<Mail size={18} color="#6E5058" />}
            />

            <SectionLabel icon={<ShieldCheck size={17} color="#146A5A" />} label="Access" />
            <Text style={styles.inputLabel}>Role</Text>
            <View style={styles.segmentedControl}>
              <Segment label="User" selected={form.role === 'user'} onPress={() => setForm({ ...form, role: 'user' })} />
              <Segment label="Company admin" selected={form.role === 'company_admin'} onPress={() => setForm({ ...form, role: 'company_admin' })} />
            </View>

            <Text style={styles.inputLabel}>Departments</Text>
            {loadingDepartments ? (
              <ActivityIndicator color="#146A5A" style={styles.departmentLoader} />
            ) : (
              <View style={styles.departmentGrid}>
                {departments.map((department) => {
                  const selected = form.departmentIds.includes(department.id);
                  return (
                    <Pressable
                      key={department.id}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: selected }}
                      onPress={() => toggleDepartment(department.id)}
                      style={[styles.departmentOption, selected && styles.departmentOptionSelected]}
                    >
                      <View style={[styles.checkbox, selected && styles.checkboxSelected]}>
                        {selected ? <Check size={14} strokeWidth={3} color="#ffffff" /> : null}
                      </View>
                      <Text style={[styles.departmentText, selected && styles.departmentTextSelected]}>{department.name}</Text>
                    </Pressable>
                  );
                })}
              </View>
            )}

            <Field
              label="Temporary password *"
              value={form.password}
              onChangeText={(value) => updateField('password', value)}
              secureTextEntry={!showPassword}
              autoCapitalize="none"
              error={fieldErrors.password}
              rightAction={
                <IconButton
                  label={showPassword ? 'Hide password' : 'Show password'}
                  onPress={() => setShowPassword(!showPassword)}
                  icon={showPassword ? <EyeOff size={19} color="#4d5964" /> : <Eye size={19} color="#4d5964" />}
                />
              }
            />

            <View style={styles.footerActions}>
              <PrimaryButton label="Create user" loading={submitting} onPress={handleCreateUser} icon={<UserPlus size={19} color="#ffffff" />} />
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

type FieldProps = React.ComponentProps<typeof TextInput> & {
  label: string;
  error?: string;
  icon?: React.ReactNode;
  rightAction?: React.ReactNode;
};

function PhoneIdentityField({ label, dialCode, onDialCodeChange, value, onChangeText, error }: {
  label: string;
  dialCode: string;
  onDialCodeChange: (value: string) => void;
  value: string;
  onChangeText: (value: string) => void;
  error?: string;
}) {
  const { theme } = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <View style={styles.fieldGroup}>
      <Text style={[styles.inputLabel, { color: theme.text }]}>{label}</Text>
      <View style={[styles.phoneInputRow, { backgroundColor: theme.surface, borderColor: theme.border }, error && styles.inputShellError]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Select country calling code" onPress={() => setOpen(!open)} style={[styles.dialCodeButton, { borderRightColor: theme.border }]}>
          <Text style={[styles.dialCodeText, { color: theme.text }]}>{dialCode}</Text>
          <Text style={[styles.dialCodeChevron, { color: theme.muted }]}>{open ? '▲' : '▼'}</Text>
        </Pressable>
        <TextInput accessibilityLabel={label.replace(' *', '')} value={value} onChangeText={onChangeText} keyboardType="phone-pad" placeholder="53 654 7919" placeholderTextColor={theme.muted} style={[styles.phoneNumberInput, { color: theme.text }]} />
      </View>
      {open ? (
        <View style={[styles.dialCodeMenu, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          {DIAL_CODES.map((item) => (
            <Pressable key={`${item.country}-${item.code}`} onPress={() => { onDialCodeChange(item.code); setOpen(false); }} style={[styles.dialCodeOption, { borderBottomColor: theme.border }, item.code === dialCode && { backgroundColor: theme.surfaceAlt }]}>
              <Text style={[styles.dialCodeCountry, { color: theme.text }]}>{item.country}</Text><Text style={[styles.dialCodeOptionCode, { color: theme.accent }]}>{item.code}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      {error ? <Text style={styles.fieldError}>{error}</Text> : null}
    </View>
  );
}

function Field({ label, error, icon, rightAction, style: _style, ...inputProps }: FieldProps) {
  const { theme } = useTheme();
  return (
    <View style={styles.fieldGroup}>
      <Text style={[styles.inputLabel, { color: theme.text }]}>{label}</Text>
      <View style={[styles.inputShell, { backgroundColor: theme.surface, borderColor: theme.border }, error && styles.inputShellError]}>
        {icon}
        <TextInput
          {...inputProps}
          accessibilityLabel={label.replace(' *', '')}
          placeholderTextColor={theme.muted}
          style={[styles.input, { color: theme.text }, icon ? styles.inputWithIcon : null]}
        />
        {rightAction}
      </View>
      {error ? <Text style={styles.fieldError}>{error}</Text> : null}
    </View>
  );
}

function SectionLabel({ icon, label }: { icon: React.ReactNode; label: string }) {
  return (
    <View style={styles.sectionLabel}>
      {icon}
      <Text style={styles.sectionLabelText}>{label}</Text>
    </View>
  );
}

function ProfileAvatar({ token, photoUrl, initials, size = 42 }: { token: string; photoUrl?: string | null; initials: string; size?: number }) {
  const { theme } = useTheme();
  const [resolvedPhotoUrl, setResolvedPhotoUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
    setResolvedPhotoUrl(null);
    if (!photoUrl) {
      return undefined;
    }
    let active = true;
    let objectUrl: string | null = null;
    if (Platform.OS === 'web') {
      loadProfilePhotoBlob(token, photoUrl)
        .then((blob) => {
          if (!active) return;
          objectUrl = URL.createObjectURL(blob);
          setResolvedPhotoUrl(objectUrl);
        })
        .catch(() => active && setFailed(true));
    } else if (FileSystem.cacheDirectory) {
      const sourceName = photoUrl.split('/').pop()?.replace(/[^a-zA-Z0-9._-]/g, '') || 'profile-photo.jpg';
      FileSystem.downloadAsync(
        getProfilePhotoUrl(photoUrl),
        `${FileSystem.cacheDirectory}bizchat-${sourceName}`,
        { headers: { Authorization: `Bearer ${token}` } },
      )
        .then((result) => active && setResolvedPhotoUrl(result.uri))
        .catch(() => active && setFailed(true));
    } else {
      setFailed(true);
    }
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [photoUrl, token]);

  if (resolvedPhotoUrl && !failed) {
    return <Image accessibilityLabel="Profile photo" source={{ uri: resolvedPhotoUrl }} onError={() => setFailed(true)} style={{ width: size, height: size, borderRadius: size / 2 }} />;
  }
  return (
    <View style={[styles.userAvatar, { width: size, height: size, borderRadius: size / 2, backgroundColor: theme.avatar }]}>
      <Text style={[styles.userAvatarText, { color: theme.accent }]}>{initials}</Text>
    </View>
  );
}

function Segment({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="radio" accessibilityState={{ selected }} onPress={onPress} style={[styles.segment, selected && styles.segmentSelected]}>
      <Text style={[styles.segmentText, selected && styles.segmentTextSelected]}>{label}</Text>
    </Pressable>
  );
}

function ScreenHeader({ children }: { children: React.ReactNode }) {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.appHeader, { backgroundColor: theme.header, borderBottomColor: theme.border, borderBottomWidth: StyleSheet.hairlineWidth, paddingTop: Math.max(insets.top, 0) + 10 }]}>
      {children}
    </View>
  );
}

function IconButton({ label, icon, onPress, dark = false, disabled = false }: { label: string; icon: React.ReactNode; onPress: () => void | Promise<void>; dark?: boolean; disabled?: boolean }) {
  const { theme } = useTheme();
  const headerIcon = dark && isValidElement<{ color?: string }>(icon)
    ? cloneElement(icon, { color: theme.headerText })
    : icon;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={onPress} style={({ pressed }) => [styles.iconButton, dark && [styles.iconButtonDark, { borderColor: theme.border }], disabled && styles.disabled, pressed && styles.pressed]}>
      {headerIcon}
    </Pressable>
  );
}

function PrimaryButton({ label, loading, onPress, icon }: { label: string; loading: boolean; onPress: () => void; icon?: React.ReactNode }) {
  const { theme } = useTheme();
  return (
    <Pressable accessibilityRole="button" disabled={loading} onPress={onPress} style={({ pressed }) => [styles.primaryButton, { backgroundColor: pressed ? theme.accentPressed : theme.accent }, loading && styles.disabled]}>
      {loading ? <ActivityIndicator color={theme.onAccent} /> : <>{icon}<Text style={[styles.primaryButtonText, { color: theme.onAccent }]}>{label}</Text></>}
    </Pressable>
  );
}

function FeedbackMessage({ type, message }: { type: 'success' | 'error'; message: string }) {
  return (
    <View accessibilityRole="alert" style={[styles.feedback, type === 'success' ? styles.feedbackSuccess : styles.feedbackError]}>
      <Text style={[styles.feedbackText, type === 'success' ? styles.feedbackTextSuccess : styles.feedbackTextError]}>{message}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#FDF6E8' },
  flex: { flex: 1 },
  centered: { alignItems: 'center', justifyContent: 'center' },
  incomingCallPage: { flex: 1, alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 24, paddingTop: 50, paddingBottom: 30, overflow: 'hidden' },
  incomingCallGlowTop: { position: 'absolute', top: -140, left: -90, width: 500, height: 500, borderRadius: 250, opacity: 0.72 },
  incomingCallGlowBottom: { position: 'absolute', bottom: -190, right: -120, width: 450, height: 450, borderRadius: 225, opacity: 0.8 },
  incomingCallPill: { minHeight: 42, maxWidth: '100%', borderRadius: 21, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', gap: 9, borderWidth: 1 },
  incomingCallPillText: { fontFamily: CLASSIC_FONT, fontSize: 15, fontWeight: '500' },
  incomingCallAvatarStage: { width: 196, height: 196, alignItems: 'center', justifyContent: 'center', marginTop: 24 },
  incomingCallRing: { position: 'absolute', borderWidth: 1, opacity: 0.55 },
  incomingCallRingOuter: { width: 206, height: 206, borderRadius: 103 },
  incomingCallRingMiddle: { width: 168, height: 168, borderRadius: 84, borderColor: 'rgba(224, 255, 252, 0.42)' },
  incomingCallRingInner: { width: 140, height: 140, borderRadius: 70, borderWidth: 2, borderColor: 'rgba(224, 255, 252, 0.52)' },
  incomingCallAvatar: { width: 124, height: 124, borderRadius: 62, alignItems: 'center', justifyContent: 'center', borderWidth: 4, overflow: 'hidden' },
  incomingCallOnlineDot: { position: 'absolute', right: 40, bottom: 53, width: 28, height: 28, borderRadius: 14, backgroundColor: '#20d875', borderWidth: 5, borderColor: '#061314' },
  incomingCallCompany: { fontSize: 11, fontWeight: '600', marginTop: 10, letterSpacing: 0.8, textTransform: 'uppercase' },
  incomingCallName: { fontFamily: CLASSIC_FONT, fontSize: 23, lineHeight: 29, fontWeight: '500', marginTop: 6, textAlign: 'center', width: '100%' },
  incomingCallType: { fontSize: 13, lineHeight: 18, marginTop: 5, textAlign: 'center', width: '100%' },
  incomingCallTypePill: { minHeight: 38, borderRadius: 18, paddingHorizontal: 20, alignItems: 'center', justifyContent: 'center', borderWidth: 1, marginTop: 16 },
  incomingCallTypePillText: { fontFamily: CLASSIC_FONT, fontSize: 14, fontWeight: '500' },
  incomingCallHint: { fontSize: 13, marginTop: 20, marginBottom: 0 },
  incomingCallActions: { width: '100%', maxWidth: 390, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, marginTop: 18, borderRadius: 24, borderWidth: 1, paddingHorizontal: 10, paddingTop: 18, paddingBottom: 14 },
  incomingCallActionItem: { width: 90, alignItems: 'center' },
  incomingCallButton: { width: 68, height: 68, borderRadius: 34, alignItems: 'center', justifyContent: 'center', shadowColor: '#000000', shadowOpacity: 0.14, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 6 },
  declineCallButton: { backgroundColor: '#ff3434' },
  messageCallButton: { borderWidth: 1 },
  answerCallButton: { backgroundColor: '#16d65b' },
  incomingCallActionLabel: { fontSize: 12, fontWeight: '500', marginTop: 9 },
  loadingSpinner: { marginTop: 20 },
  loginPage: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: 22, paddingVertical: 40 },
  loginPageWide: { paddingHorizontal: 0, paddingVertical: 0, minHeight: '100%' },
  loginInner: { width: '100%', maxWidth: 440, alignSelf: 'center' },
  loginHero: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 8, marginBottom: 22 },
  loginPanel: { borderRadius: 24, paddingHorizontal: 22, paddingVertical: 28, shadowColor: '#000000', shadowOpacity: 0.16, shadowRadius: 24, shadowOffset: { width: 0, height: 12 }, elevation: 8 },
  loginPanelWide: { width: '100%', maxWidth: 430, borderRadius: 18, paddingHorizontal: 34, paddingVertical: 36, shadowOpacity: 0.08 },
  loginSplitShell: { flex: 1, minHeight: '100%', flexDirection: 'row', backgroundColor: '#FFFAF1' },
  loginStoryPanel: { width: '46%', minHeight: '100%', paddingHorizontal: 58, paddingTop: 54, paddingBottom: 42, justifyContent: 'space-between' },
  loginStoryBrand: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  loginStoryCompany: { fontSize: 20, fontWeight: '800' },
  loginStoryCopy: { width: '100%', maxWidth: 510 },
  loginStoryTitle: { fontSize: 46, lineHeight: 53, fontWeight: '800', letterSpacing: -1.2 },
  loginStoryText: { maxWidth: 450, fontSize: 17, lineHeight: 27, marginTop: 20 },
  loginTrustPill: { alignSelf: 'flex-start', minHeight: 42, borderRadius: 21, paddingHorizontal: 17, flexDirection: 'row', alignItems: 'center', gap: 10 },
  loginTrustDot: { width: 9, height: 9, borderRadius: 5 },
  loginTrustText: { fontSize: 13, fontWeight: '700' },
  loginFormStage: { flex: 1, minHeight: '100%', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 50, paddingVertical: 46 },
  loginBrandRow: { flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 48 },
  brandMark: { width: 54, height: 54, borderRadius: 8, backgroundColor: '#146A5A', alignItems: 'center', justifyContent: 'center' },
  brandMarkText: { color: '#ffffff', fontSize: 20, fontWeight: '800', letterSpacing: 0 },
  companyName: { color: '#2C1820', fontSize: 17, fontWeight: '700', letterSpacing: 0 },
  productLabel: { color: '#6E5058', fontSize: 13, marginTop: 3, letterSpacing: 0 },
  companyCodeHelp: { color: '#6E5058', fontSize: 12, lineHeight: 18, marginTop: -8, marginBottom: 18 },
  loginHeading: { marginBottom: 26 },
  screenTitle: { color: '#2C1820', fontSize: 25, lineHeight: 31, fontWeight: '700', letterSpacing: 0 },
  screenSubtitle: { color: '#6E5058', fontSize: 14, lineHeight: 20, marginTop: 5, letterSpacing: 0 },
  fieldGroup: { marginBottom: 16 },
  inputLabel: { color: '#35414c', fontSize: 13, lineHeight: 18, fontWeight: '600', marginBottom: 7, letterSpacing: 0 },
  inputShell: { minHeight: 48, borderWidth: 1, borderColor: '#E2C9C5', borderRadius: 7, backgroundColor: '#FFFAF1', paddingHorizontal: 13, flexDirection: 'row', alignItems: 'center' },
  inputShellError: { borderColor: '#b42318' },
  input: { flex: 1, minWidth: 0, height: 46, color: '#2C1820', fontSize: 15, paddingVertical: 0, letterSpacing: 0 },
  inputWithIcon: { paddingLeft: 10 },
  companyChoiceList: { gap: 10, marginBottom: 18 },
  companyChoiceCard: { minHeight: 68, borderWidth: 1, borderColor: '#E2C9C5', borderRadius: 8, backgroundColor: '#FFFAF1', paddingHorizontal: 13, paddingVertical: 11, flexDirection: 'row', alignItems: 'center', gap: 11 },
  companyChoiceIcon: { width: 40, height: 40, borderRadius: 8, backgroundColor: '#eef8f4', alignItems: 'center', justifyContent: 'center' },
  companyChoiceInitials: { color: '#146A5A', fontSize: 14, fontWeight: '800' },
  companyChoiceName: { color: '#2C1820', fontSize: 15, fontWeight: '700' },
  companyChoiceRole: { color: '#6E5058', fontSize: 12, marginTop: 3 },
  companyChoiceArrow: { color: '#146A5A', fontSize: 28, lineHeight: 30 },
  companySwitchCard: { padding: 18, gap: 14 },
  backToLoginButton: { minHeight: 42, alignItems: 'center', justifyContent: 'center' },
  backToLoginText: { color: '#146A5A', fontSize: 13, fontWeight: '700' },
  phoneInputRow: { minHeight: 48, borderWidth: 1, borderColor: '#E2C9C5', borderRadius: 7, backgroundColor: '#FFFAF1', flexDirection: 'row', alignItems: 'center' },
  dialCodeButton: { minHeight: 46, minWidth: 88, borderRightWidth: 1, borderRightColor: '#E2C9C5', paddingHorizontal: 12, flexDirection: 'row', gap: 7, alignItems: 'center', justifyContent: 'center' },
  dialCodeText: { color: '#2C1820', fontSize: 15, fontWeight: '700' },
  dialCodeChevron: { color: '#6E5058', fontSize: 9 },
  phoneNumberInput: { flex: 1, minWidth: 0, height: 46, color: '#2C1820', fontSize: 15, paddingHorizontal: 13, paddingVertical: 0 },
  dialCodeMenu: { borderWidth: 1, borderColor: '#E2C9C5', borderRadius: 7, backgroundColor: '#FFFAF1', marginTop: 5, overflow: 'hidden' },
  dialCodeOption: { minHeight: 40, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: 1, borderBottomColor: '#F3E7DD' },
  dialCodeOptionSelected: { backgroundColor: '#eef8f4' },
  dialCodeCountry: { color: '#35414c', fontSize: 13 },
  dialCodeOptionCode: { color: '#146A5A', fontSize: 13, fontWeight: '700' },
  fieldError: { color: '#b42318', fontSize: 12, marginTop: 5, letterSpacing: 0 },
  iconButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  iconButtonDark: { borderWidth: 1, borderColor: '#57616a', borderRadius: 7 },
  pressed: { opacity: 0.65 },
  primaryButton: { minHeight: 50, borderRadius: 7, backgroundColor: '#146A5A', flexDirection: 'row', gap: 9, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18 },
  primaryButtonPressed: { backgroundColor: '#0e654b' },
  primaryButtonText: { color: '#ffffff', fontSize: 15, fontWeight: '700', letterSpacing: 0 },
  disabled: { opacity: 0.65 },
  feedback: { borderLeftWidth: 4, borderRadius: 5, paddingHorizontal: 13, paddingVertical: 11, marginBottom: 18 },
  feedbackSuccess: { backgroundColor: '#e9f7f0', borderLeftColor: '#146A5A' },
  feedbackError: { backgroundColor: '#fff0ee', borderLeftColor: '#b42318' },
  feedbackText: { fontSize: 13, lineHeight: 19, fontWeight: '500', letterSpacing: 0 },
  feedbackTextSuccess: { color: '#095b40' },
  feedbackTextError: { color: '#912018' },
  workspaceShell: { flex: 1, flexDirection: 'row' },
  workspaceMain: { flex: 1, minWidth: 0 },
  workspaceSidebar: { width: 232, paddingHorizontal: 14, paddingBottom: 18 },
  chatSideRail: { width: 248, flexGrow: 0, borderRightWidth: 1 },
  chatSideContent: { padding: 14, gap: 10 },
  chatRailItem: { minHeight: 58, justifyContent: 'center', borderWidth: 1, borderRadius: 8, padding: 10, gap: 3 },
  workspaceBrand: { minHeight: 58, flexDirection: 'row', alignItems: 'center', gap: 11, paddingHorizontal: 8, paddingBottom: 18, borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.10)' },
  workspaceBrandMark: { width: 38, height: 38, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  workspaceBrandMarkText: { fontSize: 13, fontWeight: '900' },
  workspaceBrandName: { fontSize: 14, fontWeight: '800' },
  workspaceBrandSub: { fontSize: 10, marginTop: 2 },
  workspaceSideNav: { gap: 5, paddingTop: 18 },
  workspaceSideFooter: { marginTop: 'auto' },
  workspaceSideItem: { minHeight: 44, borderRadius: 9, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 11 },
  workspaceSideLabel: { fontSize: 13, fontWeight: '700' },
  workspaceContent: { flexGrow: 1, paddingHorizontal: 20, paddingTop: 24, paddingBottom: 48 },
  workspaceSegmented: { height: 48, borderWidth: 1, borderRadius: 12, flexDirection: 'row', marginBottom: 16, overflow: 'hidden' },
  workspaceSegment: { flex: 1, borderBottomWidth: 3, borderBottomColor: 'transparent', alignItems: 'center', justifyContent: 'center' },
  workspaceSegmentText: { fontSize: 13, fontWeight: '800' },
  workspaceConversationList: { gap: 8 },
  workspaceConversationCard: { minHeight: 72, borderWidth: 1, borderRadius: 13, paddingHorizontal: 14, paddingVertical: 11, flexDirection: 'row', alignItems: 'center', gap: 12 },
  workspaceSquareAvatar: { borderRadius: 10 },
  workspaceBottomNav: { position: 'absolute', left: 0, right: 0, bottom: 0, minHeight: 68, borderTopWidth: 1, flexDirection: 'row', paddingTop: 7, paddingHorizontal: 4 },
  workspaceBottomItem: { flex: 1, minHeight: 54, borderTopWidth: 2, borderTopColor: 'transparent', alignItems: 'center', justifyContent: 'center', gap: 3 },
  workspaceBottomLabel: { fontSize: 10, fontWeight: '700' },
  workspaceNavBadge: { position: 'absolute', top: -8, right: -12, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center' },
  workspaceNavBadgeText: { color: '#ffffff', fontSize: 8, fontWeight: '900' },
  workspaceSectionHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 14, marginBottom: 20 },
  meetingFormCard: { borderWidth: 1, borderRadius: 16, padding: 18, marginBottom: 18 },
  meetingFormTitle: { fontSize: 18, fontWeight: '800', marginBottom: 18 },
  meetingFieldRow: { flexDirection: Platform.OS === 'web' ? 'row' : 'column', gap: Platform.OS === 'web' ? 12 : 0 },
  meetingInput: { minHeight: 46, borderWidth: 1, borderRadius: 10, paddingHorizontal: 13, fontSize: 14, marginBottom: 16 },
  meetingNotesInput: { minHeight: 82, paddingTop: 12, textAlignVertical: 'top' },
  meetingParticipantsHeader: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 10 },
  meetingParticipantsHint: { fontSize: 11, lineHeight: 16 },
  meetingParticipantAction: { minHeight: 34, justifyContent: 'center', paddingHorizontal: 6 },
  meetingParticipantActionText: { fontSize: 12, fontWeight: '800' },
  meetingParticipantSearch: { minHeight: 46, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 9, marginBottom: 10 },
  meetingParticipantSearchInput: { flex: 1, minWidth: 0, minHeight: 42, fontSize: 14, outlineStyle: 'none' } as any,
  meetingParticipantList: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 18 },
  meetingParticipantOption: { width: Platform.OS === 'web' ? '48%' : '100%', minHeight: 54, borderWidth: 1, borderRadius: 11, paddingHorizontal: 11, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', gap: 9 },
  meetingParticipantCheck: { width: 22, height: 22, borderWidth: 1, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  meetingParticipantName: { fontSize: 13, fontWeight: '800' },
  meetingParticipantsEmpty: { minHeight: 52, borderRadius: 10, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 9, marginBottom: 18 },
  meetingParticipantSummary: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 3 },
  meetingFormActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10 },
  meetingCard: { minHeight: 82, borderWidth: 1, borderRadius: 14, paddingHorizontal: 13, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', gap: 13 },
  meetingCardEditArea: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 13 },
  meetingDateBlock: { width: 52, height: 56, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  meetingDay: { fontSize: 20, lineHeight: 23, fontWeight: '900' },
  meetingMonth: { fontSize: 9, fontWeight: '800', marginTop: 1 },
  callsRefreshButton: { marginBottom: 0, alignSelf: 'center' },
  callSummaryRow: { flexDirection: 'row', gap: 10, marginBottom: 18 },
  callSummaryCard: { flex: 1, minHeight: 76, borderWidth: 1, borderRadius: 14, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  callSummaryNumber: { fontSize: 22, fontWeight: '900' },
  callSummaryLabel: { fontSize: 10, fontWeight: '700', marginTop: 3 },
  callHistoryCard: { minHeight: 78, borderWidth: 1, borderRadius: 14, paddingHorizontal: 13, paddingVertical: 11, flexDirection: 'row', alignItems: 'center', gap: 12 },
  callHistoryIcon: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  appHeader: { minHeight: 70, backgroundColor: '#202830', paddingHorizontal: 18, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headerIdentity: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 11 },
  profilePhotoButton: { width: 42, height: 42, borderRadius: 21, borderWidth: 2, borderColor: '#FFFFFF55', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  notificationButtonWrap: { position: 'relative' },
  notificationBadge: { position: 'absolute', top: -5, right: -5, minWidth: 19, height: 19, borderRadius: 10, backgroundColor: '#d13c32', borderWidth: 2, borderColor: '#202830', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 3 },
  notificationBadgeText: { color: '#ffffff', fontSize: 9, fontWeight: '800' },
  smallBrandMark: { width: 38, height: 38, borderRadius: 7, backgroundColor: '#E9D7D9', alignItems: 'center', justifyContent: 'center' },
  smallBrandMarkText: { color: '#681A33', fontSize: 14, fontWeight: '800', letterSpacing: 0 },
  headerCompany: { color: '#ffffff', fontSize: 14, fontWeight: '700', letterSpacing: 0 },
  headerSection: { color: '#b8c1c8', fontSize: 11, marginTop: 2, letterSpacing: 0 },
  listPage: { paddingHorizontal: 18, paddingTop: 24, paddingBottom: 44 },
  listInner: { width: '100%', maxWidth: 720, alignSelf: 'center' },
  listTitleRow: { alignItems: 'stretch', gap: 12, marginBottom: 18 },
  titleActions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-start', gap: 8 },
  compactPrimaryButton: { minHeight: 42, borderRadius: 7, backgroundColor: '#146A5A', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, paddingHorizontal: 14 },
  compactPrimaryText: { color: '#ffffff', fontSize: 13, fontWeight: '700' },
  compactSecondaryButton: { minHeight: 42, borderWidth: 1, borderColor: '#9bcbb7', borderRadius: 7, backgroundColor: '#eef8f4', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, paddingHorizontal: 14 },
  compactSecondaryText: { color: '#146A5A', fontSize: 13, fontWeight: '700' },
  refreshButton: { alignSelf: 'flex-end', minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 9, marginBottom: 12 },
  refreshText: { color: '#146A5A', fontSize: 13, fontWeight: '600' },
  listLoader: { marginVertical: 50 },
  emptyState: { alignItems: 'center', borderWidth: 1, borderColor: '#E2C9C5', borderRadius: 8, backgroundColor: '#FFFAF1', paddingHorizontal: 24, paddingVertical: 42 },
  emptyTitle: { color: '#681A33', fontSize: 16, fontWeight: '700', marginTop: 12 },
  emptyText: { color: '#6E5058', fontSize: 13, textAlign: 'center', marginTop: 5 },
  userList: { gap: 12 },
  settingsTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 13, marginBottom: 24 },
  settingsBackButton: { alignSelf: 'flex-start', minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 5, marginBottom: 12 },
  settingsIcon: { width: 48, height: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  settingsMenu: { gap: 12 },
  settingsMenuCard: { minHeight: 82, borderWidth: 1, borderRadius: 16, paddingHorizontal: 15, paddingVertical: 13, flexDirection: 'row', alignItems: 'center', gap: 13 },
  themeGrid: { gap: 12 },
  themeCard: { minHeight: 84, borderWidth: 1, borderRadius: 16, paddingHorizontal: 15, paddingVertical: 13, flexDirection: 'row', alignItems: 'center', gap: 13 },
  themeCardSelected: { borderWidth: 2 },
  themeSwatches: { width: 54, height: 54, borderRadius: 14, overflow: 'hidden', flexDirection: 'row' },
  themeSwatch: { flex: 1 },
  themeCardText: { flex: 1, minWidth: 0 },
  themeName: { fontSize: 15, fontWeight: '800' },
  themeDescription: { fontSize: 12, marginTop: 4 },
  ringtonePlayIcon: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  themeRadio: { width: 24, height: 24, borderRadius: 12, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  settingsNote: { fontSize: 12, lineHeight: 18, marginTop: 20, paddingHorizontal: 4 },
  groupSection: { marginBottom: 18 },
  groupList: { gap: 9 },
  groupCard: { minHeight: 66, borderWidth: 1, borderColor: '#b8ddcd', borderRadius: 16, backgroundColor: '#f0f9f5', paddingHorizontal: 13, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', gap: 11 },
  groupMemberList: { gap: 9, marginBottom: 20 },
  groupMemberCard: { minHeight: 66, borderWidth: 1, borderColor: '#E2C9C5', borderRadius: 8, backgroundColor: '#FFFAF1', paddingHorizontal: 13, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', gap: 11 },
  groupMemberCardSelected: { borderColor: '#146A5A', backgroundColor: '#eef8f4' },
  memberCheck: { width: 23, height: 23, borderWidth: 1, borderColor: '#aab3ba', borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  memberCheckSelected: { borderColor: '#146A5A', backgroundColor: '#146A5A' },
  descriptionInput: { minHeight: 92, borderWidth: 1, borderColor: '#E2C9C5', borderRadius: 7, backgroundColor: '#FFFAF1', color: '#2C1820', fontSize: 15, paddingHorizontal: 13, paddingTop: 12, paddingBottom: 12, marginBottom: 18, textAlignVertical: 'top' },
  userCard: { borderWidth: 1, borderColor: '#E2C9C5', borderRadius: 16, backgroundColor: '#FFFAF1', padding: 15 },
  inboxCard: { minHeight: 68, borderWidth: 1, borderColor: '#E2C9C5', borderRadius: 16, backgroundColor: '#FFFAF1', paddingHorizontal: 13, paddingVertical: 11, flexDirection: 'row', alignItems: 'center', gap: 11 },
  inboxCardUnread: { borderColor: '#9bcbb7', backgroundColor: '#f0f9f5' },
  inboxPreview: { color: '#6E5058', fontSize: 12, marginTop: 4 },
  inboxMeta: { alignItems: 'flex-end', gap: 7 },
  inboxTime: { color: '#89939d', fontSize: 9 },
  inboxUnreadBadge: { minWidth: 21, height: 21, borderRadius: 11, backgroundColor: '#146A5A', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5 },
  inboxUnreadText: { color: '#ffffff', fontSize: 10, fontWeight: '800' },
  userCardTop: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  userAvatar: { width: 42, height: 42, borderRadius: 21, backgroundColor: '#e2f1eb', alignItems: 'center', justifyContent: 'center' },
  userAvatarText: { color: '#146A5A', fontSize: 13, fontWeight: '800' },
  userIdentity: { flex: 1, minWidth: 0 },
  userNameRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 4 },
  userName: { color: '#1e2a33', fontSize: 15, fontWeight: '700' },
  userUnreadCount: { fontSize: 15, fontWeight: '800' },
  userNameOnline: { color: '#169b62' },
  userMeta: { color: '#6E5058', fontSize: 12, marginTop: 3 },
  presenceOnlineText: { color: '#169b62' },
  statusBadge: { borderRadius: 999, paddingHorizontal: 9, paddingVertical: 5 },
  statusBadgeActive: { backgroundColor: '#e7f6ef' },
  statusBadgeInactive: { backgroundColor: '#fcebea' },
  statusText: { fontSize: 10, fontWeight: '800', textTransform: 'uppercase' },
  statusTextActive: { color: '#146A5A' },
  statusTextInactive: { color: '#a32d25' },
  userDetails: { borderTopWidth: 1, borderTopColor: '#F3E7DD', marginTop: 13, paddingTop: 11, gap: 5 },
  userDetailText: { color: '#5d6973', fontSize: 12 },
  statusAction: { alignSelf: 'flex-end', minHeight: 36, borderRadius: 6, borderWidth: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, paddingHorizontal: 11, marginTop: 12 },
  cardActions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', gap: 8 },
  editAction: { borderColor: '#bfd3dc', backgroundColor: '#f1f7f9' },
  editActionText: { color: '#315f75', fontSize: 12, fontWeight: '700' },
  statusActionSuspend: { borderColor: '#edc1bd', backgroundColor: '#fff5f4' },
  statusActionActivate: { borderColor: '#b8ddcd', backgroundColor: '#eef8f4' },
  statusActionText: { fontSize: 12, fontWeight: '700' },
  statusActionTextSuspend: { color: '#a32d25' },
  statusActionTextActivate: { color: '#146A5A' },
  deleteUserConfirmation: { borderWidth: 1, borderRadius: 12, padding: 12, marginTop: 12, gap: 10 },
  deleteUserTitle: { fontSize: 13, fontWeight: '800' },
  deleteUserText: { fontSize: 11, lineHeight: 16, marginTop: 3 },
  deleteUserActions: { flexDirection: 'row', justifyContent: 'flex-end', flexWrap: 'wrap', gap: 8 },
  chatComingSoon: { borderColor: '#d4dbe0', backgroundColor: '#f7f9fa' },
  chatComingSoonText: { color: '#6E5058', fontSize: 12, fontWeight: '700' },
  chatAction: { borderColor: '#9bcbb7', backgroundColor: '#eef8f4' },
  chatActionText: { color: '#146A5A', fontSize: 12, fontWeight: '700' },
  chatHeaderAvatar: { width: 38, height: 38, borderRadius: 19, backgroundColor: '#e2f1eb', alignItems: 'center', justifyContent: 'center' },
  chatPresenceCard: { backgroundColor: '#FFFAF1', borderRadius: 7, paddingHorizontal: 10, paddingVertical: 5 },
  chatReceiverName: { color: '#111111' },
  chatReceiverNameOnline: { color: '#169b62' },
  chatPresenceText: { color: '#4f5962' },
  chatFeedback: { paddingHorizontal: 16, paddingTop: 14, backgroundColor: '#FDF6E8' },
  chatContent: { flex: 1, position: 'relative', backgroundColor: '#FDF6E8' },
  messageScroller: { flex: 1 },
  messageList: { flexGrow: 1, paddingHorizontal: 16, paddingTop: 18, paddingBottom: 12, backgroundColor: '#FDF6E8' },
  emptyMessageList: { justifyContent: 'center' },
  emptyChat: { alignItems: 'center', alignSelf: 'center', maxWidth: 300, padding: 24 },
  messageRow: { width: '100%', marginBottom: 9 },
  messageRowMine: { alignItems: 'flex-end' },
  messageRowTheirs: { alignItems: 'flex-start' },
  messageBubble: { maxWidth: '82%', borderRadius: 14, paddingHorizontal: 13, paddingTop: 9, paddingBottom: 7 },
  messageBubbleMine: { backgroundColor: '#146A5A', borderBottomRightRadius: 4 },
  messageBubbleTheirs: { backgroundColor: '#FFFAF1', borderWidth: 1, borderColor: '#E2C9C5', borderBottomLeftRadius: 4 },
  messageBubbleSelected: { borderWidth: 3, borderColor: '#f0b429', transform: [{ scale: 0.98 }] },
  messageSelectionToolbar: { minHeight: 52, borderBottomWidth: 1, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 8 },
  messageSelectionAction: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  messageSelectionCount: { fontSize: 14, fontWeight: '800' },
  forwardModalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.52)', alignItems: 'center', justifyContent: 'center', padding: 20 },
  forwardModalCard: { width: '100%', maxWidth: 480, maxHeight: '75%', borderWidth: 1, borderRadius: 16, overflow: 'hidden' },
  forwardModalHeader: { minHeight: 66, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center' },
  forwardModalTitle: { fontSize: 18, fontWeight: '800' },
  forwardModalSubtitle: { fontSize: 11, marginTop: 2 },
  forwardTargetList: { borderTopWidth: 1, borderTopColor: '#E2C9C5' },
  forwardTarget: { minHeight: 62, paddingHorizontal: 14, borderBottomWidth: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  forwardTargetName: { flex: 1, fontSize: 14, fontWeight: '700' },
  forwardEmpty: { padding: 24, textAlign: 'center', fontSize: 13 },
  forwardedLabel: { fontSize: 10, fontStyle: 'italic', fontWeight: '700', marginBottom: 3 },
  messageSender: { color: '#146A5A', fontSize: 11, fontWeight: '800', marginBottom: 4 },
  messageText: { color: '#2C1820', fontSize: 15, lineHeight: 21 },
  messageTextMine: { color: '#ffffff' },
  messageMetaRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 4, marginTop: 4 },
  messageTime: { color: '#7b8791', fontSize: 9, textAlign: 'right' },
  messageTimeMine: { color: '#cce8dd' },
  messageTicks: { fontSize: 13, lineHeight: 14, fontWeight: '800' },
  messageTicksPending: { color: '#f3c13a' },
  messageTicksRead: { color: '#46e08f' },
  attachmentCard: { minWidth: 210, maxWidth: 300, borderWidth: 1, borderColor: '#cfe0d9', borderRadius: 9, backgroundColor: '#f4faf7', paddingHorizontal: 10, paddingVertical: 9, marginTop: 2, flexDirection: 'row', alignItems: 'center', gap: 9 },
  attachmentCardMine: { borderColor: '#62a991', backgroundColor: '#0f6b50' },
  attachmentIdentity: { flex: 1, minWidth: 0 },
  attachmentName: { color: '#2C1820', fontSize: 12, fontWeight: '700' },
  attachmentNameMine: { color: '#ffffff' },
  attachmentSize: { color: '#71808a', fontSize: 9, marginTop: 3 },
  attachmentSizeMine: { color: '#cce8dd' },
  voiceMessageCard: { minWidth: 235, maxWidth: 310, borderWidth: 1, borderColor: '#cfe0d9', borderRadius: 12, backgroundColor: '#f4faf7', paddingHorizontal: 10, paddingVertical: 9, marginTop: 2, flexDirection: 'row', alignItems: 'center', gap: 9 },
  voiceMessageCardMine: { borderColor: '#62a991', backgroundColor: '#0f6b50' },
  voicePlayButton: { width: 34, height: 34, borderRadius: 17, borderWidth: 1, borderColor: '#9bcbb7', backgroundColor: '#FFFAF1', alignItems: 'center', justifyContent: 'center' },
  voicePlayButtonMine: { borderColor: '#8dc8b4', backgroundColor: '#146A5A' },
  voiceMessageIdentity: { flex: 1, minWidth: 0 },
  voiceWaveform: { height: 25, flexDirection: 'row', alignItems: 'center', gap: 3 },
  voiceWaveBar: { width: 3, borderRadius: 2, backgroundColor: '#5ba98d' },
  voiceWaveBarMine: { backgroundColor: '#bde5d6' },
  voiceDuration: { color: '#61717c', fontSize: 9, marginTop: 2 },
  voiceDurationMine: { color: '#cce8dd' },
  chatRefresh: { minHeight: 32, paddingHorizontal: 16, backgroundColor: '#FDF6E8', flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 6 },
  chatComposerArea: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: '#FFFAF1', paddingBottom: Platform.OS === 'android' ? 34 : 0 },
  composer: { minHeight: 66, borderTopWidth: 1, borderTopColor: '#E2C9C5', backgroundColor: '#FFFAF1', paddingHorizontal: 12, paddingVertical: 9, flexDirection: 'row', alignItems: 'flex-end', gap: 9 },
  composerInput: { flex: 1, maxHeight: 110, minHeight: 46, borderWidth: 1, borderColor: '#E2C9C5', borderRadius: 22, color: '#2C1820', fontSize: 15, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 10 },
  recordingStatus: { flex: 1, minHeight: 46, borderWidth: 1, borderColor: '#efc4c0', borderRadius: 22, backgroundColor: '#fff5f4', paddingHorizontal: 15, flexDirection: 'row', alignItems: 'center', gap: 10 },
  recordingDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: '#c73c33' },
  recordingTitle: { color: '#7f2620', fontSize: 13, fontWeight: '700' },
  recordingHint: { color: '#9c5b56', fontSize: 9, marginTop: 2 },
  attachButton: { width: 42, height: 46, borderRadius: 21, borderWidth: 1, borderColor: '#b8ddcd', backgroundColor: '#eef8f4', alignItems: 'center', justifyContent: 'center' },
  sendButton: { width: 46, height: 46, borderRadius: 23, backgroundColor: '#146A5A', alignItems: 'center', justifyContent: 'center' },
  recordingStopButton: { backgroundColor: '#b83229' },
  formPage: { paddingHorizontal: 18, paddingTop: 24, paddingBottom: 44 },
  formInner: { width: '100%', maxWidth: 620, alignSelf: 'center' },
  titleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginBottom: 24 },
  sectionLabel: { flexDirection: 'row', alignItems: 'center', gap: 8, borderBottomWidth: 1, borderBottomColor: '#E2C9C5', paddingBottom: 9, marginTop: 8, marginBottom: 17 },
  sectionLabelText: { color: '#681A33', fontSize: 14, fontWeight: '700', letterSpacing: 0 },
  twoColumnRow: { flexDirection: Platform.OS === 'web' ? 'row' : 'column', gap: Platform.OS === 'web' ? 12 : 0 },
  column: { flex: 1, minWidth: 0 },
  segmentedControl: { height: 44, borderWidth: 1, borderColor: '#E2C9C5', borderRadius: 7, backgroundColor: '#F3E7DD', padding: 3, flexDirection: 'row', marginBottom: 18 },
  segment: { flex: 1, borderRadius: 5, alignItems: 'center', justifyContent: 'center' },
  segmentSelected: { backgroundColor: '#FFFAF1', borderWidth: 1, borderColor: '#E2C9C5' },
  segmentText: { color: '#68737d', fontSize: 13, fontWeight: '600', letterSpacing: 0 },
  segmentTextSelected: { color: '#146A5A' },
  departmentLoader: { marginVertical: 18 },
  departmentGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 9, marginBottom: 20 },
  departmentOption: { width: '48%', minHeight: 46, borderWidth: 1, borderColor: '#E2C9C5', borderRadius: 7, backgroundColor: '#FFFAF1', paddingHorizontal: 11, flexDirection: 'row', alignItems: 'center', gap: 9 },
  departmentOptionSelected: { borderColor: '#146A5A', backgroundColor: '#eef8f4' },
  checkbox: { width: 20, height: 20, borderWidth: 1, borderColor: '#aab3ba', borderRadius: 4, alignItems: 'center', justifyContent: 'center' },
  checkboxSelected: { borderColor: '#146A5A', backgroundColor: '#146A5A' },
  departmentText: { flex: 1, color: '#3c4852', fontSize: 13, fontWeight: '500', letterSpacing: 0 },
  departmentTextSelected: { color: '#095b40', fontWeight: '700' },
  readOnlyValue: { minHeight: 44, borderWidth: 1, borderColor: '#E2C9C5', borderRadius: 7, backgroundColor: '#FDF6E8', justifyContent: 'center', paddingHorizontal: 13, marginBottom: 18 },
  readOnlyValueText: { color: '#4c5963', fontSize: 13, fontWeight: '600' },
  passwordShortcut: { borderWidth: 1, borderColor: '#E2C9C5', borderRadius: 8, backgroundColor: '#FFFAF1', padding: 14, flexDirection: Platform.OS === 'web' ? 'row' : 'column', alignItems: Platform.OS === 'web' ? 'center' : 'stretch', gap: 12, marginTop: 4, marginBottom: 16 },
  passwordShortcutTitle: { color: '#681A33', fontSize: 14, fontWeight: '700' },
  passwordShortcutText: { color: '#6E5058', fontSize: 12, marginTop: 4 },
  secondaryButton: { minHeight: 40, borderWidth: 1, borderColor: '#9bcbb7', borderRadius: 7, backgroundColor: '#eef8f4', paddingHorizontal: 13, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 },
  secondaryButtonText: { color: '#146A5A', fontSize: 12, fontWeight: '700' },
  passwordForm: { width: '100%', maxWidth: 500, alignSelf: 'center' },
  passwordHint: { color: '#6E5058', fontSize: 12, lineHeight: 18, marginTop: -4, marginBottom: 16 },
  footerActions: { marginTop: 8 },
});

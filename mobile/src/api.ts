import { Platform } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import type { Call, CallSession, CallType, ChatMessage, Company, ConversationSummary, Department, DeviceType, DirectConversation, DirectoryUser, GroupConversation, LoginCompany, LoginInput, Meeting, NewCompanyInput, User, UserEditForm, UserForm } from './types';

const productionApiUrl = 'https://chatto.nexovantsolutions.com/api';

const defaultApiUrl = Platform.OS === 'web'
  ? '/api'
  : productionApiUrl;

const API_URL = (process.env.EXPO_PUBLIC_API_URL || defaultApiUrl).replace(/\/$/, '');

export function getProfilePhotoUrl(profilePhotoUrl: string) {
  if (/^https?:\/\//i.test(profilePhotoUrl)) return profilePhotoUrl;
  return `${API_URL}${profilePhotoUrl.startsWith('/') ? profilePhotoUrl : `/${profilePhotoUrl}`}`;
}

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public code?: string,
    public details?: Array<{ field: string; message: string }>,
  ) {
    super(message);
  }
}

type NativeUploadFile = {
  uri: string;
  name: string;
  type: string;
};

function mimeTypeFromFileName(fileName: string, fallback = 'application/octet-stream') {
  const extension = fileName.split('.').pop()?.toLowerCase();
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
  if (extension === 'm4a') return 'audio/mp4';
  if (extension === 'mp3') return 'audio/mpeg';
  if (extension === 'ogg') return 'audio/ogg';
  if (extension === 'wav') return 'audio/wav';
  if (extension === 'webm') return 'audio/webm';
  if (extension === '3gp') return 'audio/3gpp';
  return fallback;
}

function appendFile(form: FormData, fieldName: string, file: Blob | NativeUploadFile, fileName?: string) {
  if ('uri' in file) {
    form.append(fieldName, file as unknown as Blob);
    return;
  }
  form.append(fieldName, file, fileName);
}

async function apiRequest<T>(path: string, options: RequestInit = {}, token?: string): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      ...options,
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        ...options.headers,
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    });
  } catch {
    throw new ApiError('Cannot reach the communication server. Check your connection and try again.', 0, 'network_error');
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const details = Array.isArray(data?.error?.details) ? data.error.details : undefined;
    const detailMessage = details?.length
      ? ` ${details.map((detail: { field?: string; message?: string }) => `${detail.field || 'request'}: ${detail.message || 'Invalid value'}`).join('; ')}`
      : '';
    throw new ApiError(
      `${data?.error?.message || 'The request could not be completed.'}${detailMessage}`,
      response.status,
      data?.error?.code,
      details,
    );
  }
  return data as T;
}

export async function login(input: LoginInput) {
  return apiRequest<
    | { requiresCompanySelection: false; token: string; user: User }
    | { requiresCompanySelection: true; selectionToken: string; expiresIn: string; companies: LoginCompany[] }
  >('/auth/login', {
    method: 'POST',
    body: JSON.stringify({
      identifier: input.loginMethod === 'mobile'
        ? `${input.dialCode}${input.identifier.replace(/\D/g, '').replace(/^0+/, '')}`
        : input.identifier.trim().toLowerCase(),
      password: input.password,
    }),
  });
}

export async function selectLoginCompany(selectionToken: string, companyId: string) {
  return apiRequest<{ token: string; user: User }>('/auth/select-company', {
    method: 'POST',
    body: JSON.stringify({ selectionToken, companyId }),
  });
}

export async function switchCompany(token: string, companyId: string, password: string) {
  return apiRequest<{ token: string; user: User }>('/auth/switch-company', {
    method: 'POST',
    body: JSON.stringify({ companyId, password }),
  }, token);
}

export async function linkAccount(token: string, otherToken: string) {
  return apiRequest<{ linked: boolean }>('/auth/link-account', {
    method: 'POST',
    body: JSON.stringify({ otherToken }),
  }, token);
}

export async function getCurrentUser(token: string) {
  const result = await apiRequest<{ user: User }>('/auth/me', {}, token);
  return result.user;
}

export async function registerPushToken(token: string, pushToken: string, deviceType: DeviceType, deviceName?: string) {
  return apiRequest<{ device: { id: string } }>('/devices/push-token', {
    method: 'POST',
    body: JSON.stringify({ pushToken, deviceType, deviceName }),
  }, token);
}

export async function unregisterPushToken(token: string, pushToken: string) {
  return apiRequest<{ revoked: boolean }>('/devices/push-token', {
    method: 'DELETE',
    body: JSON.stringify({ pushToken }),
  }, token);
}

export async function getWebPushConfig(token: string) {
  return apiRequest<{ enabled: boolean; publicKey: string | null }>('/devices/web-push-config', {}, token);
}

export async function getIncomingCall(token: string) {
  const result = await apiRequest<{ call: Call | null }>('/calls/incoming', {}, token);
  return result.call;
}

export async function getCallHistory(token: string) {
  const result = await apiRequest<{ calls: Call[] }>('/calls/history', {}, token);
  return result.calls;
}

export async function getMeetings(token: string) {
  const result = await apiRequest<{ meetings: Meeting[] }>('/meetings', {}, token);
  return result.meetings;
}

export async function createMeeting(token: string, input: { title: string; startsAt: string; durationMinutes: number; notes: string; joinUrl?: string | null; participantIds: string[] }) {
  const result = await apiRequest<{ meeting: Meeting }>('/meetings', {
    method: 'POST',
    body: JSON.stringify(input),
  }, token);
  return result.meeting;
}

export async function updateMeeting(token: string, meetingId: string, input: { title: string; startsAt: string; durationMinutes: number; notes: string; joinUrl?: string | null; participantIds: string[] }) {
  const result = await apiRequest<{ meeting: Meeting }>(`/meetings/${meetingId}`, {
    method: 'PUT',
    body: JSON.stringify(input),
  }, token);
  return result.meeting;
}

export async function deleteMeeting(token: string, meetingId: string) {
  return apiRequest<{ deleted: boolean }>(`/meetings/${meetingId}`, { method: 'DELETE' }, token);
}

export async function getCall(token: string, callId: string) {
  const result = await apiRequest<{ call: Call }>(`/calls/${callId}`, {}, token);
  return result.call;
}

export async function startCall(token: string, conversationId: string, participantId: string | undefined, callType: CallType) {
  const result = await apiRequest<{ call: Call }>('/calls', {
    method: 'POST',
    body: JSON.stringify({ conversationId, ...(participantId ? { participantId } : {}), callType }),
  }, token);
  return result.call;
}

export async function respondToCall(token: string, callId: string, action: 'accept' | 'decline' | 'busy') {
  const result = await apiRequest<{ call: Call }>(`/calls/${callId}/respond`, {
    method: 'POST',
    body: JSON.stringify({ action }),
  }, token);
  return result.call;
}

export async function getCallSession(token: string, callId: string, displayName: string, displayPhotoUrl?: string | null): Promise<CallSession> {
  const result = await apiRequest<{ call: Call; livekit: CallSession['livekit'] }>(`/calls/${callId}/token`, {
    method: 'POST',
  }, token);
  return { ...result, displayName, displayPhotoUrl };
}

export async function endCall(token: string, callId: string, reason: 'completed' | 'cancelled' | 'failed' | 'unanswered' = 'completed') {
  const result = await apiRequest<{ call: Call }>(`/calls/${callId}/end`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  }, token);
  return result.call;
}

export async function getDepartments(token: string) {
  const result = await apiRequest<{ departments: Department[] }>('/departments', {}, token);
  return result.departments;
}

export function saveDepartment(token: string, input: Pick<Department, 'name' | 'description' | 'status'>, id?: string) {
  return apiRequest<{ department: Department }>(id ? `/departments/${id}` : '/departments', {
    method: id ? 'PATCH' : 'POST',
    body: JSON.stringify(id ? input : { name: input.name, description: input.description ?? undefined }),
  }, token);
}

export function removeProfilePhoto(token: string) {
  return apiRequest<{ user: { id: string; profile_photo_url: null } }>('/users/me/photo', { method: 'DELETE' }, token);
}

export async function getCurrentCompany(token: string) {
  const result = await apiRequest<{ company: Company }>('/companies/current', {}, token);
  return result.company;
}

export type StudioRole = 'editor' | 'approver';
export type StudioAccountRole = StudioRole | 'publisher';
export const studioPlatformLabels = {
  instagram: 'Instagram', youtube: 'YouTube', facebook: 'Facebook', linkedin: 'LinkedIn', tiktok: 'TikTok', x: 'X',
} as const;
export type StudioPlatform = keyof typeof studioPlatformLabels;
export function studioAccountLabel({ platform, handle }: { platform: StudioPlatform; handle: string }) {
  return `${studioPlatformLabels[platform]} · @${handle.replace(/^@/, '')}`;
}
export type StudioPublishingPlatform = 'instagram' | 'facebook';
export type StudioSocialAccount = {
  id: string;
  platform: StudioPlatform;
  display_name: string;
  handle: string;
  connection_status?: 'connected' | 'expired' | null;
  grants: Array<{ userId: string; role: StudioAccountRole }>;
};

export function getStudioSocialAccounts(token: string) {
  return apiRequest<{ accounts: StudioSocialAccount[]; instagramAvailable?: boolean; facebookAvailable?: boolean }>('/studio/social-accounts', {}, token);
}

export function startStudioPublishingConnection(token: string, accountId: string, platform: StudioPublishingPlatform) {
  return apiRequest<{ url: string }>(`/studio/social-accounts/${accountId}/${platform}/connect`, { method: 'POST' }, token);
}

export function completeStudioPublishingConnection(token: string, platform: StudioPublishingPlatform, code: string, state: string) {
  return apiRequest<{ username: string }>(`/studio/${platform}/complete`, {
    method: 'POST', body: JSON.stringify({ code, state }),
  }, token);
}

export function disconnectStudioPublishing(token: string, accountId: string, platform: StudioPublishingPlatform) {
  return apiRequest<void>(`/studio/social-accounts/${accountId}/${platform}`, { method: 'DELETE' }, token);
}

export function createStudioSocialAccount(token: string, input: { platform: StudioPlatform; displayName: string; handle: string }) {
  return apiRequest<{ account: StudioSocialAccount }>('/studio/social-accounts', {
    method: 'POST', body: JSON.stringify(input),
  }, token);
}

export function removeStudioSocialAccount(token: string, accountId: string) {
  return apiRequest<void>(`/studio/social-accounts/${accountId}`, { method: 'DELETE' }, token);
}

export function setStudioSocialAccountRole(token: string, accountId: string, userId: string, role: StudioAccountRole, granted: boolean) {
  return apiRequest<{ accountId: string; userId: string; role: StudioAccountRole; granted: boolean }>(
    `/studio/social-accounts/${accountId}/members/${userId}`, {
      method: 'PUT', body: JSON.stringify({ role, granted }),
    }, token,
  );
}

export type StudioMetaAdsAccount = {
  ad_account_id: string;
  name: string;
  account_status: number | null;
  currency: string | null;
  timezone_name: string | null;
  business_id: string | null;
  business_name: string | null;
  selected: boolean;
  last_seen_at: string | null;
};
export type StudioMetaAdsState = {
  configured: boolean;
  connection: { connected: boolean; expired: boolean; permissions: string[]; expiresAt: string | null; connectedAt: string | null };
  accounts: StudioMetaAdsAccount[];
};

export function getStudioMetaAds(token: string) {
  return apiRequest<StudioMetaAdsState>('/studio/meta-ads', {}, token);
}

export type StudioCampaignReportPeriod = 'last_7d' | 'last_30d' | 'last_90d';
export type StudioCampaignReport = {
  id: string;
  name: string;
  currency: string | null;
  impressions: string | null;
  reach: string | null;
  clicks: string | null;
  spend: string | null;
};

export function getStudioCampaignReport(token: string, accountId: string, period: StudioCampaignReportPeriod, after?: string) {
  const query = new URLSearchParams({ period, ...(after ? { after } : {}) });
  return apiRequest<{ campaigns: StudioCampaignReport[]; next: string | null }>(
    `/studio/meta-ads/accounts/${accountId}/insights?${query}`, {}, token);
}

export function startStudioMetaAdsConnection(token: string) {
  return apiRequest<{ url: string }>('/studio/meta-ads/connect', { method: 'POST' }, token);
}

export function completeStudioMetaAdsConnection(token: string, code: string, state: string) {
  return apiRequest<{ connected: boolean; accountsFound: number; permissions: string[] }>('/studio/meta-ads/complete', {
    method: 'POST', body: JSON.stringify({ code, state }),
  }, token);
}

export function selectStudioMetaAdsAccount(token: string, adAccountId: string, selected: boolean) {
  return apiRequest<{ ad_account_id: string; selected: boolean }>(`/studio/meta-ads/accounts/${adAccountId}`, {
    method: 'PUT', body: JSON.stringify({ selected }),
  }, token);
}

export function refreshStudioMetaAdsAccounts(token: string) {
  return apiRequest<{ accountsFound: number }>('/studio/meta-ads/refresh', { method: 'POST' }, token);
}

export function disconnectStudioMetaAds(token: string) {
  return apiRequest<void>('/studio/meta-ads', { method: 'DELETE' }, token);
}

export type StudioTranslationProvider = 'openai' | 'mayura';
export type StudioTranslationResult =
  | { provider: StudioTranslationProvider; status: 'ok'; model: string; translation: string }
  | { provider: StudioTranslationProvider; status: 'unconfigured' | 'unavailable' | 'unsupported' };
export type StudioCompany = { id: string; name: string; slug?: string; enabled: boolean; timezone?: string; country?: string | null;
  status?: 'active' | 'inactive' | 'suspended'; is_platform?: boolean; staff_count?: number; department_count?: number; post_count?: number; admin_name?: string | null };
export type StudioMember = {
  id: string;
  first_name: string;
  last_name: string | null;
  username: string | null;
  mobile_number: string | null;
  roles: StudioRole[];
};

export function getStudioAccess(token: string) {
  return apiRequest<StudioAccess>('/studio', {}, token);
}

export type StudioAccess = {
    company: StudioCompany & { timezone: string };
    userId: string;
    roles: StudioRole[];
    canManageCompanies: boolean;
    canManageMembers: boolean;
    canAccessWorkspace: boolean;
    canCreate: boolean;
    canReview: boolean;
    canPublish: boolean;
    translationLanguages: Record<string, string>;
    translationProviders: Record<StudioTranslationProvider, boolean> | null;
};

export type CaptionAlign = 'left' | 'center' | 'right' | 'justify';
export type StudioPost = {
  caption_align?: CaptionAlign;
  id: string;
  created_by: string | null;
  caption: string;
  media_name: string;
  media_type: 'image/jpeg' | 'image/png' | 'video/mp4';
  status: 'draft' | 'in_review' | 'changes_requested' | 'approved';
  review_note: string | null;
  cursor_time: string;
  destination_mode?: boolean;
  draft_destinations_only?: boolean;
};

export type ReviewPlan = {
  storyId?: string; position?: number; count?: number;
  mode: 'organic' | 'paid' | 'both'; scheduledAt: string | null;
  account?: string; page?: string; budgetMinor?: number; currency?: string;
  location?: StudioMetaAdsLocation; query?: string;
};
export function promotionOptions(token: string, accountId: string, countryCode: string, query: string) {
  return apiRequest<{ pages: {id:string;name:string}[]; account:string; budgetMinor:number; currency:string; locations:StudioMetaAdsLocation[] }>(
    '/studio/post-destinations/promotion-options', { method:'POST',body:JSON.stringify({accountId,countryCode,query}) },token);
}
export function decideDestination(token:string, item:StudioPostDestination, action:'submit'|'approve', caption:string, plan:ReviewPlan, manual=false) {
  return apiRequest<{id:string}>(`/studio/post-destinations/${item.id}/review`, {
    method:'POST',body:JSON.stringify({action,caption,version:item.version,plan,manual:manual||undefined,
      ...(action==='approve' && plan.mode!=='organic' ? {authorizeMinor:plan.budgetMinor,outsideSpecialCategories:true} : {})}),
  },token);
}

export type StudioPostDestination = {
  review_plan?: ReviewPlan | null;
  has_meta_ad?: boolean;
  ad_delivery?: {state:string;ad_id?:string;campaign_id?:string;endsAt?:string} | null;
  caption_align?: CaptionAlign;
  id: string;
  post_id: string;
  account_id: string;
  platform: StudioPlatform;
  display_name: string;
  handle: string;
  caption: string;
  source_caption?: string;
  created_by?: string | null;
  updated_at?: string;
  can_approve?: boolean;
  media_name: string;
  media_type: StudioPost['media_type'];
  status: StudioPost['status'] | 'published_manually' | 'published';
  version: number;
  promotion_mode?: 'organic' | 'paid';
  review_note: string | null;
  live_url: string | null;
  scheduled_at: string | null;
  published_at: string | null;
  auto_publish?: boolean;
  can_auto_publish?: boolean;
  publish_state?: 'processing' | 'failed' | null;
  publish_error?: string | null;
  publish_next_at?: string | null;
  media_prepared?: boolean;
  publish_sent?: boolean;
  reel_preparation?: 'queued' | 'preparing' | 'ready' | 'failed' | null;
  reel_error?: string | null;
};

export type StudioDestinationAction =
  | { action: 'edit'; caption: string }
  | { action: 'submit' | 'approve' }
  | { action: 'request_changes'; note: string }
  | { action: 'set_promotion_mode'; promotionMode: 'organic' | 'paid' }
  | { action: 'schedule'; scheduledAt: string; autoPublish?: boolean }
  | { action: 'cancel_schedule' | 'publish_now' }
  | { action: 'publish_manually'; liveUrl: string };

export type StudioPaidPromotionBrief = {
  objective: 'awareness' | 'traffic' | 'engagement' | 'leads' | 'sales';
  country_code: string;
  area_name: string;
  radius_km: number | null;
  budget_minor: number | string;
  currency: 'INR' | 'USD' | 'GBP' | 'EUR';
  call_to_action: 'learn_more' | 'shop_now' | 'sign_up' | 'contact_us' | 'send_message';
  starts_at: string;
  ends_at: string;
  ad_account_id: string | null;
  location_key: string | null;
  location_type: 'city' | 'region' | null;
  location_name: string | null;
  location_country_code: string | null;
  location_country_name: string | null;
  location_region: string | null;
};
export type StudioMetaAdsLocation = {
  key: string; type: 'city' | 'region'; name: string; countryCode: string; countryName: string | null; region: string | null;
};
export type StudioPaidPromotionApproval = {
  id: string; approved_by: string | null; approved_at: string; approved_version: number;
  snapshot: Record<string, string | number | null>;
};

export type StudioPausedBoost = {
  id: string;
  state: 'creating' | 'processing_video' | 'created_paused' | 'needs_review';
  ad_account_id: string;
  story_id: string | null;
  video_id?: string | null;
  campaign_id: string | null;
  ad_id: string | null;
};

export type AdDimension = 'daily' | 'age' | 'gender' | 'region';
export type AdReport = {
  dimension: AdDimension;
  partial: boolean;
  rows: {label: string; reach: number | null; impressions: number | null}[];
};
export function getAdReport(token: string, destinationId: string, dimension: AdDimension) {
  return apiRequest<{ report: AdReport }>(
    `/studio/post-destinations/${destinationId}/paid-promotion/ad-review?dimension=${dimension}`, {}, token);
}

export type StudioMetaAdReview = {
  clicks: number | null;
  reactions: number | null;
  comments: number | null;
  shares: number | null;
  videoViews: number | null;
  campaignId: string;
  adId: string;
  checkedAt: string;
  startsAt: string | null;
  endsAt: string | null;
  budgetMinor: number | null;
  remainingMinor: number | null;
  currency: string | null;
  spend: number | null;
  reach: number | null;
  impressions: number | null;
  configuredStatus: string | null;
  effectiveStatus: string | null;
  previewUrl: string | null;
};

export function getStudioMetaAdReview(token: string, destinationId: string) {
  return apiRequest<{ review: StudioMetaAdReview }>(
    `/studio/post-destinations/${destinationId}/paid-promotion/ad-review`, {}, token);
}

export function getStudioPostDestinations(token: string) {
  return apiRequest<{ destinations: StudioPostDestination[] }>('/studio/post-destinations', {}, token);
}

export function addStudioPostDestination(token: string, postId: string, accountId: string, caption: string) {
  return apiRequest<{ id: string }>('/studio/post-destinations', {
    method: 'POST', body: JSON.stringify({ postId, accountId, caption }),
  }, token);
}

export function updateStudioPostDestination(token: string, destination: StudioPostDestination, action: StudioDestinationAction) {
  return apiRequest<{ id: string }>(`/studio/post-destinations/${destination.id}`, {
    method: 'PATCH', body: JSON.stringify({ ...action, version: destination.version }),
  }, token);
}

export async function getStudioPaidPromotionBrief(token: string, destinationId: string) {
  const { approval, ...result } = await apiRequest<{
    brief: StudioPaidPromotionBrief | null;
    version: number;
    approval: {
      id: string;
      approvedBy: string | null;
      approvedAt: string;
      approvedVersion: number;
      snapshot: StudioPaidPromotionApproval['snapshot'];
    } | null;
  }>(
    `/studio/post-destinations/${destinationId}/paid-promotion`, {}, token);
  const currentApproval: StudioPaidPromotionApproval | null = approval && {
    id: approval.id,
    approved_by: approval.approvedBy,
    approved_at: approval.approvedAt,
    approved_version: approval.approvedVersion,
    snapshot: approval.snapshot,
  };
  return { ...result, approval: currentApproval };
}

export function getStudioPaidAudienceEstimate(token: string, destinationId: string, version: number) {
  return apiRequest<{ estimate: { lower: number; upper: number } | null }>(
    `/studio/post-destinations/${destinationId}/paid-promotion/audience`,
    { method: 'POST', body: JSON.stringify({ version }) }, token);
}

export function getStudioPausedBoost(token: string, destinationId: string) {
  return apiRequest<{ boost: StudioPausedBoost | null; testAccountId: string | null }>(
    `/studio/post-destinations/${destinationId}/paid-promotion/paused-boost`, {}, token);
}

export function createStudioPausedBoost(token: string, destinationId: string, version: number, storyId: string) {
  return apiRequest<{ boost: StudioPausedBoost }>(`/studio/post-destinations/${destinationId}/paid-promotion/paused-boost`, {
    method: 'POST',
    body: JSON.stringify({ version, storyId, confirmPaused: true, outsideSpecialAdCategories: true }),
  }, token);
}

export function getStudioInstagramMinimumBudget(token: string, destinationId: string, adAccountId: string) {
  return apiRequest<{ budgetMinor: number; currency: string }>(
    `/studio/post-destinations/${destinationId}/paid-promotion/instagram-video-ad/minimum-budget`,
    { method: 'POST', body: JSON.stringify({ adAccountId }) }, token);
}

export function prepareStudioInstagramAd(token: string, destinationId: string, version: number, pageAccountId?: string) {
  return apiRequest<{ boost: StudioPausedBoost }>(
    `/studio/post-destinations/${destinationId}/paid-promotion/instagram-video-ad`, {
      method: 'POST',
      body: JSON.stringify({ version, pageAccountId, confirmPaused: true, outsideSpecialAdCategories: true }),
    }, token);
}

export function approveStudioPaidPromotionBrief(token: string, destinationId: string, version: number) {
  return apiRequest<{ approval: StudioPaidPromotionApproval }>(
    `/studio/post-destinations/${destinationId}/paid-promotion/approve`, {
      method: 'POST', body: JSON.stringify({ version, confirm: true }),
    }, token);
}

export function revokeStudioPaidPromotionApproval(token: string, destinationId: string, reason: string) {
  return apiRequest<{ approval: { id: string; revoked_at: string; revoked_by: string; revoke_reason: string } }>(
    `/studio/post-destinations/${destinationId}/paid-promotion/revoke-approval`, {
      method: 'POST', body: JSON.stringify({ reason }),
    }, token);
}

export function getStudioPaidPromotionAccounts(token: string, destinationId: string) {
  return apiRequest<{ accounts: StudioMetaAdsAccount[] }>(
    `/studio/post-destinations/${destinationId}/paid-promotion/accounts`, {}, token);
}

export function searchStudioPaidPromotionLocations(token: string, destinationId: string, input: {
  adAccountId: string; countryCode: string; query: string;
}) {
  return apiRequest<{ locations: StudioMetaAdsLocation[] }>(
    `/studio/post-destinations/${destinationId}/paid-promotion/locations`, {
      method: 'POST', body: JSON.stringify(input),
    }, token);
}

export function saveStudioPaidPromotionBrief(token: string, destinationId: string, input: {
  version: number; objective: StudioPaidPromotionBrief['objective']; countryCode: string; areaName: string;
  radiusKm: number | null; budgetMinor: number; currency: StudioPaidPromotionBrief['currency'];
  callToAction: StudioPaidPromotionBrief['call_to_action']; startsAt: string; endsAt: string;
  adAccountId?: string | null; location?: StudioMetaAdsLocation | null;
}) {
  return apiRequest<{ brief: StudioPaidPromotionBrief; version: number; status: 'draft' }>(
    `/studio/post-destinations/${destinationId}/paid-promotion`, { method: 'PUT', body: JSON.stringify({
      ...input,
      locationKey: input.location?.key ?? null,
      locationType: input.location?.type ?? null,
      locationName: input.location?.name ?? null,
      locationCountryCode: input.location?.countryCode ?? null,
      locationCountryName: input.location?.countryName ?? null,
      locationRegion: input.location?.region ?? null,
      location: undefined,
    }),
  }, token);
}

export function updateStudioDestinationBatch(token: string, postId: string, destinations: StudioPostDestination[],
  action: { action: 'approve' } | { action: 'schedule'; scheduledAt: string; autoPublish?: boolean }) {
  return apiRequest<{ ids: string[] }>('/studio/post-destinations/batch', {
    method: 'PATCH',
    body: JSON.stringify({ ...action, postId, destinations: destinations.map(({ id, version }) => ({ id, version })) }),
  }, token);
}

export async function loadStudioDestinationMedia(token: string, destination: StudioPostDestination, signal?: AbortSignal) {
  const response = await fetch(`${API_URL}/studio/post-destinations/${destination.id}/media`, {
    headers: { Authorization: `Bearer ${token}` }, signal,
  });
  if (!response.ok) throw new ApiError(`Unable to load media for ${studioAccountLabel(destination)}.`, response.status);
  return response.blob();
}

export async function downloadStudioDestinationMedia(token: string, destination: StudioPostDestination) {
  const url = URL.createObjectURL(await loadStudioDestinationMedia(token, destination));
  const link = document.createElement('a');
  link.href = url;
  link.download = destination.media_name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export function getStudioPosts(token: string, before?: StudioPost, view?: 'create') {
  const query = new URLSearchParams();
  if (before) {
    query.set('before', before.cursor_time);
    query.set('beforeId', before.id);
  }
  if (view) query.set('view', view);
  return apiRequest<{ posts: StudioPost[]; hasMore: boolean }>(`/studio/posts${query.size ? `?${query}` : ''}`, {}, token);
}

export async function saveStudioPost(token: string, caption: string, align: CaptionAlign, file?: File, id?: string, destinationBatch?: {
  destinations: { accountId: string; caption: string; plan?: ReviewPlan }[];
  submit: boolean;
  version?: string;
}) {
  const body = new FormData();
  body.append('caption', caption);
  body.append('captionAlign', align);
  if (file) body.append('media', file, file.name);
  if (destinationBatch) body.append('destinationBatch', JSON.stringify(destinationBatch));
  const response = await fetch(`${API_URL}/studio/posts${id ? `/${id}` : ''}`, {
    method: id ? 'PUT' : 'POST', headers: { Authorization: `Bearer ${token}` }, body,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(data.error?.message || 'Unable to save the Studio post.', response.status, data.error?.code);
  return data as { post: StudioPost };
}

export async function loadStudioMedia(token: string, id: string, signal: AbortSignal) {
  const response = await fetch(`${API_URL}/studio/posts/${id}/media`, {
    headers: { Authorization: `Bearer ${token}` }, signal,
  });
  if (!response.ok) throw new ApiError('Unable to load the Studio media.', response.status);
  return response.blob();
}

export function submitStudioPost(token: string, id: string) {
  return apiRequest<{ post: StudioPost }>(`/studio/posts/${id}/submit`, { method: 'POST' }, token);
}

export function removeStudioDraft(token: string, post: StudioPost) {
  return apiRequest<void>(`/studio/posts/${post.id}`, {
    method: 'DELETE', body: JSON.stringify({ version: post.cursor_time }),
  }, token);
}

export function reviewStudioPost(token: string, post: StudioPost, decision: 'approved' | 'changes_requested', note?: string) {
  return apiRequest<{ post: StudioPost }>(`/studio/posts/${post.id}/review`, {
    method: 'POST', body: JSON.stringify({ decision, note, version: post.cursor_time }),
  }, token);
}

export function previewStudioTranslation(token: string, caption: string, targetLanguage = 'en') {
  return apiRequest<{ results: StudioTranslationResult[] }>('/studio/translation-preview', {
    method: 'POST',
    body: JSON.stringify({ caption, targetLanguage }),
  }, token);
}

export async function transcribeStudioClip(token: string, source: File | string) {
  if (typeof source === 'string') {
    return apiRequest<{ text: string }>(`/studio/posts/${source}/transcribe`, { method: 'POST' }, token);
  }
  const body = new FormData();
  body.append('clip', source, source.name);
  const response = await fetch(`${API_URL}/studio/audio/transcribe`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}` }, body,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(data.error?.message || 'Unable to transcribe the clip.', response.status);
  return data as { text: string };
}

export async function requestStudioVoice(token: string, text: string, targetLanguage: string) {
  const response = await fetch(`${API_URL}/studio/audio/voice`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, targetLanguage }),
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new ApiError(data.error?.message || 'Unable to generate the voice track.', response.status);
  }
  return response.blob();
}

export function getStudioCompanies(token: string) {
  return apiRequest<{ companies: StudioCompany[] }>('/studio/companies', {}, token);
}

export function setStudioEnabled(token: string, companyId: string, enabled: boolean) {
  return apiRequest<{ company: StudioCompany }>(`/studio/companies/${companyId}`, {
    method: 'PATCH', body: JSON.stringify({ enabled }),
  }, token);
}

export function setCompanyStatus(token: string, companyId: string, status: 'active' | 'suspended') {
  return apiRequest<{ company: Pick<StudioCompany, 'id' | 'name' | 'slug' | 'status'> }>(`/studio/companies/${companyId}/status`, {
    method: 'PATCH', body: JSON.stringify({ status }),
  }, token);
}

export function getStudioMembers(token: string) {
  return apiRequest<{ members: StudioMember[] }>('/studio/members', {}, token);
}

export function setStudioRole(token: string, userId: string, role: StudioRole, granted: boolean) {
  return apiRequest<{ member: StudioMember }>(`/studio/members/${userId}`, {
    method: 'PUT', body: JSON.stringify({ role, granted }),
  }, token);
}

export async function createCompany(token: string, input: NewCompanyInput) {
  const admin = input.admin;
  return apiRequest<{ company: Company; admin: User; departments: Department[] }>('/companies', {
    method: 'POST',
    body: JSON.stringify({
      name: input.name.trim(),
      slug: input.slug.trim().toLowerCase(),
      ...(input.country.trim() && { country: input.country.trim() }),
      timezone: input.timezone.trim(),
      departments: input.departments,
      studioEnabled: input.studioEnabled ?? false,
      admin: {
        firstName: admin.firstName.trim(),
        ...(admin.lastName.trim() && { lastName: admin.lastName.trim() }),
        ...(admin.loginMethod === 'mobile'
          ? { mobileNumber: `${admin.dialCode}${admin.mobileNumber.replace(/\D/g, '').replace(/^0+/, '')}` }
          : { username: admin.username.trim().toLowerCase() }),
        ...(admin.email.trim() && { email: admin.email.trim().toLowerCase() }),
        timezone: input.timezone.trim(),
        password: admin.password,
      },
    }),
  }, token);
}

export async function getUsers(token: string) {
  const result = await apiRequest<{ users: User[] }>('/users', {}, token);
  return result.users;
}

export async function getDirectoryUsers(token: string) {
  const result = await apiRequest<{ users: DirectoryUser[] }>('/users/directory', {}, token);
  return result.users;
}

export async function getOrCreateDirectConversation(token: string, participantId: string) {
  const result = await apiRequest<{ conversation: DirectConversation }>('/conversations/direct', {
    method: 'POST',
    body: JSON.stringify({ participantId }),
  }, token);
  return result.conversation;
}

export async function createGroupConversation(token: string, name: string, memberIds: string[], description = '') {
  const result = await apiRequest<{ conversation: GroupConversation }>('/conversations/groups', {
    method: 'POST',
    body: JSON.stringify({ name, description, memberIds }),
  }, token);
  return result.conversation;
}

export async function getConversations(token: string) {
  const result = await apiRequest<{ conversations: ConversationSummary[] }>('/conversations', {}, token);
  return result.conversations;
}

export async function getConversationMessages(token: string, conversationId: string) {
  const result = await apiRequest<{ messages: ChatMessage[] }>(`/conversations/${conversationId}/messages`, {}, token);
  return result.messages;
}

export async function markConversationRead(token: string, conversationId: string) {
  return apiRequest<{ readCount: number }>(`/conversations/${conversationId}/read`, { method: 'POST' }, token);
}

export async function markConversationDelivered(token: string, conversationId: string) {
  return apiRequest<{ deliveredCount: number }>(`/conversations/${conversationId}/delivered`, { method: 'POST' }, token);
}

export async function sendConversationMessage(token: string, conversationId: string, content: string) {
  const result = await apiRequest<{ message: ChatMessage }>(`/conversations/${conversationId}/messages`, {
    method: 'POST',
    body: JSON.stringify({ content }),
  }, token);
  return result.message;
}

export async function forwardConversationMessage(token: string, conversationId: string, messageId: string, targetConversationId: string) {
  const result = await apiRequest<{ message: ChatMessage }>(`/conversations/${conversationId}/messages/${messageId}/forward`, {
    method: 'POST',
    body: JSON.stringify({ targetConversationId }),
  }, token);
  return result.message;
}

export async function deleteConversationMessage(token: string, conversationId: string, messageId: string) {
  return apiRequest<{ deleted: boolean; messageId: string }>(`/conversations/${conversationId}/messages/${messageId}`, {
    method: 'DELETE',
  }, token);
}

export async function uploadConversationAttachment(token: string, conversationId: string, file: Blob, fileName: string) {
  const form = new FormData();
  appendFile(form, 'file', file, fileName);
  let response: Response;
  try {
    response = await fetch(`${API_URL}/conversations/${conversationId}/attachments`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: form,
    });
  } catch {
    throw new ApiError('Cannot reach the Nexochat server. Check your connection.', 0, 'network_error');
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(data?.error?.message || 'The file could not be uploaded.', response.status, data?.error?.code);
  return data.message as ChatMessage;
}

async function submitProfilePhoto(token: string, file: Blob, fileName: string) {
  const form = new FormData();
  appendFile(form, 'file', file, fileName);
  let response: Response;
  try {
    response = await fetch(`${API_URL}/users/me/photo`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: form,
    });
  } catch {
    throw new ApiError('Cannot reach the Nexochat server. Check your connection.', 0, 'network_error');
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(data?.error?.message || 'The profile photo could not be uploaded.', response.status, data?.error?.code);
  return data.user as Pick<User, 'id' | 'profile_photo_url'>;
}

export function uploadProfilePhoto(token: string, file: Blob, fileName: string) {
  return submitProfilePhoto(token, file, fileName);
}

export async function uploadProfilePhotoFromUri(token: string, uri: string, fileName: string, mimeType: string) {
  try {
    const result = await FileSystem.uploadAsync(`${API_URL}/users/me/photo`, uri, {
      httpMethod: 'POST',
      uploadType: FileSystem.FileSystemUploadType.MULTIPART,
      fieldName: 'file',
      mimeType: mimeType || mimeTypeFromFileName(fileName, 'image/jpeg'),
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = JSON.parse(result.body || '{}');
    if (result.status < 200 || result.status >= 300) {
      throw new ApiError(data?.error?.message || 'The profile photo could not be uploaded.', result.status, data?.error?.code);
    }
    return data.user as Pick<User, 'id' | 'profile_photo_url'>;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError('The selected profile photo could not be uploaded. Choose a local JPG, PNG, or WebP image and try again.', 0, 'file_upload_error');
  }
}

export async function loadProfilePhotoBlob(token: string, profilePhotoUrl: string) {
  const response = await fetch(getProfilePhotoUrl(profilePhotoUrl), { headers: { Authorization: `Bearer ${token}` } });
  if (!response.ok) throw new ApiError('The profile photo could not be loaded.', response.status);
  return response.blob();
}

export async function uploadConversationAttachmentFromUri(token: string, conversationId: string, uri: string, fileName: string, mimeType: string) {
  try {
    const result = await FileSystem.uploadAsync(`${API_URL}/conversations/${conversationId}/attachments`, uri, {
      httpMethod: 'POST',
      uploadType: FileSystem.FileSystemUploadType.MULTIPART,
      fieldName: 'file',
      mimeType: mimeType || mimeTypeFromFileName(fileName),
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = JSON.parse(result.body || '{}');
    if (result.status < 200 || result.status >= 300) {
      throw new ApiError(data?.error?.message || 'The attachment could not be uploaded.', result.status, data?.error?.code);
    }
    return data.message as ChatMessage;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError('The recorded file could not be uploaded. Check your connection and try again.', 0, 'file_upload_error');
  }
}

export async function downloadConversationAttachment(token: string, conversationId: string, attachmentId: string) {
  const response = await fetch(`${API_URL}/conversations/${conversationId}/attachments/${attachmentId}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new ApiError(data?.error?.message || 'The attachment could not be downloaded.', response.status, data?.error?.code);
  }
  return response.blob();
}

export function getConversationAttachmentAudioSource(token: string, conversationId: string, attachmentId: string) {
  return {
    uri: `${API_URL}/conversations/${conversationId}/attachments/${attachmentId}`,
    headers: { Authorization: `Bearer ${token}` },
  };
}

export async function updateUserStatus(token: string, userId: string, status: User['status']) {
  const result = await apiRequest<{ user: User }>(`/users/${userId}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  }, token);
  return result.user;
}

export async function updateUserRole(token: string, userId: string, role: 'company_admin' | 'user') {
  const result = await apiRequest<{ user: User }>(`/users/${userId}`, {
    method: 'PATCH',
    body: JSON.stringify({ role }),
  }, token);
  return result.user;
}

export async function deleteUser(token: string, userId: string) {
  return apiRequest<{ deleted: boolean; userId: string }>(`/users/${userId}`, { method: 'DELETE' }, token);
}

export async function updateUser(token: string, userId: string, form: UserEditForm, originalRole: User['role']) {
  const payload = {
    firstName: form.firstName.trim(),
    lastName: form.lastName.trim(),
    employeeCode: form.employeeCode.trim(),
    jobTitle: form.jobTitle.trim(),
    ...(form.mobileNumber.trim() && { mobileNumber: form.mobileNumber.trim() }),
    countryCode: form.countryCode.trim().toUpperCase(),
    timezone: form.timezone.trim(),
    email: form.email.trim().toLowerCase(),
    ...(originalRole !== 'super_admin' && { role: form.role }),
    departmentIds: form.departmentIds,
  };
  const result = await apiRequest<{ user: User }>(`/users/${userId}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  }, token);
  return result.user;
}

export async function changeUserPassword(token: string, userId: string, newPassword: string) {
  const result = await apiRequest<{ user: Pick<User, 'id' | 'first_name' | 'last_name'> }>(`/users/${userId}/password`, {
    method: 'PATCH',
    body: JSON.stringify({ newPassword }),
  }, token);
  return result.user;
}

export async function createUser(token: string, form: UserForm) {
  const payload = {
    firstName: form.firstName.trim(),
    ...(form.lastName.trim() && { lastName: form.lastName.trim() }),
    ...(form.employeeCode.trim() && { employeeCode: form.employeeCode.trim() }),
    ...(form.jobTitle.trim() && { jobTitle: form.jobTitle.trim() }),
    ...(form.loginMethod === 'mobile'
      ? { mobileNumber: `${form.dialCode}${form.mobileNumber.replace(/\D/g, '').replace(/^0+/, '')}` }
      : { username: form.username.trim().toLowerCase() }),
    ...(form.countryCode.trim() && { countryCode: form.countryCode.trim().toUpperCase() }),
    ...(form.timezone.trim() && { timezone: form.timezone.trim() }),
    ...(form.email.trim() && { email: form.email.trim().toLowerCase() }),
    password: form.password,
    role: form.role,
    departmentIds: form.departmentIds,
  };
  const result = await apiRequest<{ user: User }>('/users', {
    method: 'POST',
    body: JSON.stringify(payload),
  }, token);
  return result.user;
}

export async function saveStories(token:string, files:File[], accounts:string[], times:(string|null)[], draft:boolean) {
  const body = new FormData();
  body.append('plan',JSON.stringify({accounts,times,draft}));
  files.forEach(file=>body.append('media',file,file.name));
  const response = await fetch(API_URL+'/studio/stories',{method:'POST',headers:{Authorization:'Bearer '+token},body});
  if (!response.ok) {
    const data = await response.json().catch(()=>({}));
    throw new ApiError(data.error?.message || 'Unable to save Stories.',response.status,data.error?.code);
  }
}

export type StoryAction = 'approve'|'changes'|'submit'|'cancel';
export function decideStories(token:string, items:StudioPostDestination[], action:StoryAction, times:(string|null)[], note:string) {
  return apiRequest('/studio/stories/'+items[0].review_plan!.storyId,{
    method:'POST',body:JSON.stringify({action,times,versions:items.map(i=>i.version),note})
  },token);
}

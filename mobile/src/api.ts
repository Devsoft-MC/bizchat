import { Platform } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import type { Call, CallSession, CallType, ChatMessage, Company, ConversationSummary, Department, DeviceType, DirectConversation, DirectoryUser, GroupConversation, LoginCompany, LoginInput, Meeting, NewCompanyInput, User, UserEditForm, UserForm } from './types';

const productionApiUrl = 'https://bizchat-wine.vercel.app/api';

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

export async function switchCompany(token: string, companyId: string) {
  return apiRequest<{ token: string; user: User }>('/auth/switch-company', {
    method: 'POST',
    body: JSON.stringify({ companyId }),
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

export async function createMeeting(token: string, input: { title: string; startsAt: string; durationMinutes: number; notes: string; participantIds: string[] }) {
  const result = await apiRequest<{ meeting: Meeting }>('/meetings', {
    method: 'POST',
    body: JSON.stringify(input),
  }, token);
  return result.meeting;
}

export async function updateMeeting(token: string, meetingId: string, input: { title: string; startsAt: string; durationMinutes: number; notes: string; participantIds: string[] }) {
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

export async function getCurrentCompany(token: string) {
  const result = await apiRequest<{ company: Company }>('/companies/current', {}, token);
  return result.company;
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
    throw new ApiError('Cannot reach the Chatto server. Check your connection.', 0, 'network_error');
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
    throw new ApiError('Cannot reach the Chatto server. Check your connection.', 0, 'network_error');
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

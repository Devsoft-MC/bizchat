export type Role = 'company_admin' | 'user';

export type LoginInput = {
  loginMethod: 'mobile' | 'username';
  dialCode: string;
  identifier: string;
  password: string;
};

export type LoginCompany = {
  id: string;
  name: string;
  slug: string;
  role: 'super_admin' | Role;
  studioEnabled?: boolean;
};

export type UserForm = {
  firstName: string;
  lastName: string;
  employeeCode: string;
  jobTitle: string;
  mobileNumber: string;
  username: string;
  loginMethod: 'mobile' | 'username';
  dialCode: string;
  countryCode: string;
  timezone: string;
  email: string;
  password: string;
  role: Role;
  departmentIds: string[];
};

export type UserEditForm = Omit<UserForm, 'password' | 'loginMethod' | 'dialCode' | 'username'>;

export type Department = {
  id: string;
  name: string;
  description: string | null;
  status: 'active' | 'inactive';
};

export type User = {
  id: string;
  company_id: string;
  first_name: string;
  last_name: string | null;
  employee_code: string | null;
  job_title: string | null;
  mobile_number: string | null;
  username: string | null;
  country_code: string | null;
  timezone: string | null;
  email: string | null;
  role: 'super_admin' | Role;
  profile_photo_url: string | null;
  status: 'active' | 'inactive' | 'suspended';
  department_names: string[];
  department_ids: string[];
};

export type DirectoryUser = {
  id: string;
  first_name: string;
  last_name: string | null;
  job_title: string | null;
  profile_photo_url: string | null;
  department_names: string[];
  is_online: boolean;
  last_seen_at: string | null;
};

export type MeetingParticipant = {
  id: string;
  first_name: string;
  last_name: string | null;
  job_title: string | null;
  status: 'invited' | 'accepted' | 'declined';
};

export type Meeting = {
  id: string;
  company_id: string;
  organizer_id: string;
  title: string;
  starts_at: string;
  duration_minutes: number;
  notes: string;
  join_url?: string | null;
  status: 'scheduled' | 'cancelled' | 'completed';
  organizer_first_name: string;
  organizer_last_name: string | null;
  participants: MeetingParticipant[];
  created_at: string;
  updated_at: string;
};

export type DirectConversation = {
  id: string;
  created_at: string;
  last_message_at: string | null;
  participant: DirectoryUser;
};

export type GroupConversation = {
  id: string;
  group_id: string;
  conversation_type: 'group';
  title: string;
  group_name: string;
  group_description: string | null;
  member_count: number;
  created_at: string;
  last_message_at: string | null;
};

export type ChatMessage = {
  id: string;
  conversation_id: string;
  sender_id: string;
  message_type: 'text' | 'image' | 'file' | 'audio';
  content: string | null;
  edited_at: string | null;
  created_at: string;
  delivery_status?: 'sent' | 'delivered' | 'read' | null;
  group_receipts?: { total: number; delivered: number; readBy: string[] } | null;
  sender_first_name?: string;
  sender_last_name?: string | null;
  metadata?: {
    forwardedFromMessageId?: string;
    forwardedBy?: string;
    forwardedAt?: string;
    [key: string]: unknown;
  };
  attachments?: ChatAttachment[];
};

export type ChatAttachment = {
  id: string;
  file_name: string;
  mime_type: string | null;
  file_size: number;
};

export type ConversationSummary = {
  id: string;
  conversation_type: 'direct' | 'group';
  group_id: string | null;
  title: string | null;
  group_name: string | null;
  group_description: string | null;
  member_count: number;
  last_message_at: string | null;
  created_at: string;
  participant_id: string | null;
  participant_first_name: string | null;
  participant_last_name: string | null;
  participant_job_title: string | null;
  participant_profile_photo_url: string | null;
  participant_is_online: boolean | null;
  participant_last_seen_at: string | null;
  last_message_id: string | null;
  last_message_sender_id: string | null;
  last_message_type: ChatMessage['message_type'] | null;
  last_message_content: string | null;
  unread_count: number;
};

export type Company = {
  id: string;
  name: string;
  slug: string;
  country: string | null;
  timezone: string;
  logo_url: string | null;
};

export type NewCompanyInput = {
  name: string;
  slug: string;
  country: string;
  timezone: string;
  departments: string[];
  studioEnabled?: boolean;
  admin: {
    firstName: string;
    lastName: string;
    loginMethod: 'mobile' | 'username';
    dialCode: string;
    mobileNumber: string;
    username: string;
    email: string;
    password: string;
  };
};

export type DeviceType = 'web' | 'ios' | 'android';

export type CallType = 'audio' | 'video';
export type CallStatus = 'scheduled' | 'ringing' | 'ongoing' | 'ended' | 'cancelled' | 'declined' | 'missed' | 'failed';

export type Call = {
  id: string;
  company_id?: string;
  company_name?: string | null;
  company_slug?: string | null;
  conversation_id: string;
  group_id?: string | null;
  group_name?: string | null;
  created_by: string;
  call_type: CallType;
  status: CallStatus;
  room_name?: string;
  participant_status?: 'invited' | 'accepted' | 'joined' | 'left' | 'declined' | 'missed' | 'busy';
  participant_ids?: string[];
  caller_first_name?: string;
  caller_last_name?: string | null;
  caller_profile_photo_url?: string | null;
  started_at?: string | null;
  ended_at?: string | null;
  end_reason?: string | null;
  created_at: string;
};

export type CallSession = {
  call: Call;
  livekit: { url: string; token: string };
  displayName: string;
  displayPhotoUrl?: string | null;
};

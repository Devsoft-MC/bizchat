import { io, type Socket } from 'socket.io-client';
import { Platform } from 'react-native';
import type { Call, Meeting } from './types';

export type PresenceUpdate = { userId: string; isOnline: boolean; lastSeenAt: string | null };
export type MessageUpdate = { conversationId: string; messageId?: string };

type CallSocket = Socket<{
  'call:incoming': (call: Call) => void;
  'call:updated': (call: Call) => void;
  'presence:update': (presence: PresenceUpdate) => void;
  'message:new': (update: MessageUpdate) => void;
  'message:status': (update: MessageUpdate) => void;
  'message:deleted': (update: MessageUpdate) => void;
  'meeting:created': (meeting: Meeting) => void;
  'meeting:updated': (meeting: Meeting) => void;
}>;

function defaultRealtimeUrl() {
  const apiUrl = process.env.EXPO_PUBLIC_API_URL;
  if (apiUrl?.startsWith('http://') || apiUrl?.startsWith('https://')) {
    return new URL(apiUrl).origin;
  }
  if (Platform.OS !== 'web') {
    return 'https://chatto.api.nexovantsolutions.com';
  }
  if (typeof window !== 'undefined' && window.location?.origin) return window.location.origin;
  return 'https://chatto.api.nexovantsolutions.com';
}

export function connectRealtime(token: string): CallSocket {
  return io(process.env.EXPO_PUBLIC_REALTIME_URL || defaultRealtimeUrl(), {
    path: process.env.EXPO_PUBLIC_SOCKET_IO_PATH || '/socket.io',
    auth: { token },
    transports: ['websocket', 'polling'],
    reconnection: true,
  });
}

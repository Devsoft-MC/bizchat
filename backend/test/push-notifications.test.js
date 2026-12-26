import assert from 'node:assert/strict';
import test from 'node:test';
import { buildPushMessage, buildWebPushPayload } from '../src/lib/push-notifications.js';

test('incoming calls use Android data delivery for native full-screen handling', () => {
  const message = buildPushMessage(
    ['android-token'],
    { title: 'Incoming video call', body: 'Manoj is calling' },
    { type: 'incoming_call', callId: 'call-123', callType: 'video' }
  );

  assert.equal(message.notification, undefined);
  assert.deepEqual(message.data, {
    type: 'incoming_call',
    callId: 'call-123',
    callType: 'video',
    title: 'Incoming video call',
    body: 'Manoj is calling'
  });
  assert.equal(message.android.priority, 'high');
  assert.equal(message.android.ttl, 45_000);
  assert.equal(message.android.notification, undefined);
  assert.deepEqual(message.apns.payload.aps.alert, {
    title: 'Incoming video call',
    body: 'Manoj is calling'
  });
});

test('message pushes retain standard notification delivery', () => {
  const notification = { title: 'Manoj', body: 'New message' };
  const message = buildPushMessage(
    ['message-token'],
    notification,
    { type: 'message', conversationId: 'conversation-123', unreadCount: 3 }
  );

  assert.deepEqual(message.notification, { title: 'Manoj', body: 'New message (3)' });
  assert.equal(message.data.unreadCount, '3');
  assert.equal(message.android.notification.channelId, 'messages');
  assert.equal(message.android.notification.icon, 'notification_icon');
  assert.equal(message.android.notification.sound, 'default');
  assert.equal(message.android.notification.tag, 'conversation_conversation-123');
  assert.equal(message.android.notification.notificationCount, 3);
  assert.equal(message.apns.payload.aps.alert, undefined);
});

test('message push notification counts are capped for display', () => {
  const message = buildPushMessage(
    ['message-token'],
    { title: 'Manoj', body: 'New message' },
    { type: 'message', conversationId: 'conversation-123', unreadCount: 143 }
  );

  assert.equal(message.notification.body, 'New message (99+)');
  assert.equal(message.android.notification.notificationCount, 99);
});

test('meeting invitations use visible high-priority notifications and deep-link data', () => {
  const message = buildPushMessage(
    ['meeting-token'],
    { title: 'Nexochat', body: 'Manoj invited you to Product review' },
    { type: 'meeting_invitation', companyId: 'company-123', meetingId: 'meeting-123' }
  );
  assert.equal(message.notification.body, 'Manoj invited you to Product review');
  assert.equal(message.data.type, 'meeting_invitation');
  assert.equal(message.data.companyId, 'company-123');
  assert.equal(message.data.meetingId, 'meeting-123');
  assert.equal(message.android.priority, 'high');
  assert.equal(message.android.notification.channelId, 'messages');
  assert.equal(message.android.notification.sound, 'default');
});

test('web message pushes include unread count and conversation deep-link data', () => {
  const payload = buildWebPushPayload(
    { title: 'Nexochat', body: 'New message from Manoj' },
    { type: 'direct_message', companyId: 'company-123', conversationId: 'conversation-123', unreadCount: 4 }
  );

  assert.equal(payload.notification.body, 'New message from Manoj (4)');
  assert.equal(payload.notification.data.companyId, 'company-123');
  assert.equal(payload.notification.data.conversationId, 'conversation-123');
  assert.equal(payload.notification.requireInteraction, false);
  assert.deepEqual(payload.notification.actions, [{ action: 'open_chat', title: 'Open' }]);
});

test('web incoming calls stay visible and expose call actions', () => {
  const payload = buildWebPushPayload(
    { title: 'Nexochat', body: 'Incoming video call from Manoj' },
    { type: 'incoming_call', companyId: 'company-123', callId: 'call-123', callType: 'video' }
  );

  assert.equal(payload.notification.requireInteraction, true);
  assert.equal(payload.notification.tag, 'call-call-123');
  assert.equal(payload.notification.data.callId, 'call-123');
  assert.deepEqual(payload.notification.actions, [
    { action: 'open_call', title: 'Open call' },
    { action: 'open_chat', title: 'Message' },
  ]);
});

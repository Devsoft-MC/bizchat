import { createElement, useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Camera, CameraOff, Mic, MicOff, Phone, PhoneOff, SwitchCamera } from 'lucide-react-native';
import { LocalVideoTrack, Room, RoomEvent, Track, type RemoteParticipant, type RemoteTrack } from 'livekit-client';
import { OutgoingRingback } from './CallTone';
import type { CallRoomProps } from './CallRoom.types';
import { useTheme } from './theme';
import { useCallDuration } from './useCallDuration';

const CLASSIC_FONT = 'Georgia';

function WebMediaTrack({ track }: { track: RemoteTrack }) {
  const elementRef = useRef<HTMLMediaElement | null>(null);
  useEffect(() => {
    const element = elementRef.current;
    if (!element) return;
    track.attach(element);
    return () => { track.detach(element); };
  }, [track]);
  if (track.kind === Track.Kind.Audio) {
    return createElement('audio', { ref: elementRef, autoPlay: true });
  }
  return createElement('video', {
    ref: elementRef,
    autoPlay: true,
    playsInline: true,
    style: rawStyles.remoteVideo,
  });
}

function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part.charAt(0).toUpperCase()).join('') || '?';
}

function getVideoGridSize(participantCount: number) {
  const columns = participantCount <= 2 ? 1 : participantCount <= 4 ? 2 : 3;
  const rows = Math.max(1, Math.ceil(participantCount / columns));
  return {
    width: `${100 / columns}%` as `${number}%`,
    height: `${100 / rows}%` as `${number}%`,
  };
}

function HostRingingScreen({ displayName, callType, avatar, microphoneEnabled, onToggleMicrophone, onEnd }: { displayName: string; callType: 'audio' | 'video'; avatar?: ReactNode; microphoneEnabled: boolean; onToggleMicrophone: () => void; onEnd: () => void }) {
  const { theme } = useTheme();
  const callKind = `${callType === 'video' ? 'Video' : 'Voice'} Call`;
  return (
    <View style={[styles.hostRingingPage, { backgroundColor: theme.page }]}>
      <View pointerEvents="none" style={[styles.hostRingingGlowTop, { backgroundColor: theme.avatar }]} />
      <View pointerEvents="none" style={[styles.hostRingingGlowBottom, { backgroundColor: theme.surfaceAlt }]} />
      <View style={[styles.hostRingingPill, { backgroundColor: theme.header, borderColor: theme.headerRaised }]}>
        <Phone size={16} color={theme.accent} />
        <Text style={[styles.hostRingingPillText, { color: theme.headerText }]}>Calling</Text>
      </View>
      <View style={styles.hostRingingAvatarStage}>
        <View style={[styles.hostRingingRing, styles.hostRingingRingOuter, { borderColor: theme.border }]} />
        <View style={[styles.hostRingingRing, styles.hostRingingRingMiddle, { borderColor: theme.accent }]} />
        <View style={[styles.hostRingingRing, styles.hostRingingRingInner, { borderColor: theme.accent }]} />
        <View style={[styles.hostRingingAvatar, { backgroundColor: theme.avatar, borderColor: theme.surface }]}>{avatar || <Text style={[styles.hostRingingAvatarText, { color: theme.accent }]}>{initials(displayName)}</Text>}</View>
      </View>
      <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.hostRingingName, { color: theme.text }]}>{displayName}</Text>
      <Text style={[styles.hostRingingType, { color: theme.accent }]}>Ringing…</Text>
      <View style={[styles.hostRingingTypePill, { backgroundColor: theme.surfaceAlt, borderColor: theme.border }]}><Text style={[styles.hostRingingTypePillText, { color: theme.accent }]}>{callKind}</Text></View>
      <Text style={[styles.hostRingingHint, { color: theme.muted }]}>Waiting for answer</Text>
      <View style={[styles.hostRingingActions, { backgroundColor: theme.surface, borderColor: theme.border }]}>
        <View style={styles.hostRingingActionItem}>
          <Pressable accessibilityLabel={microphoneEnabled ? 'Mute microphone' : 'Unmute microphone'} onPress={onToggleMicrophone} style={[styles.hostRingingButton, { backgroundColor: microphoneEnabled ? theme.accent : theme.headerRaised }]}>
            {microphoneEnabled ? <Mic size={26} color={theme.onAccent} /> : <MicOff size={26} color={theme.headerText} />}
          </Pressable>
          <Text style={[styles.hostRingingActionLabel, { color: theme.text }]}>Mute</Text>
        </View>
        <View style={styles.hostRingingActionItem}>
          <Pressable accessibilityLabel="Cancel call" onPress={onEnd} style={[styles.hostRingingButton, styles.hostRingingEndButton]}>
            <PhoneOff size={31} color="#ffffff" />
          </Pressable>
          <Text style={[styles.hostRingingActionLabel, { color: theme.text }]}>Cancel</Text>
        </View>
      </View>
    </View>
  );
}

export default function CallRoom({ session, onEnd, avatar }: CallRoomProps) {
  const roomRef = useRef<Room | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const [roomConnected, setRoomConnected] = useState(false);
  const [connectionAttempt, setConnectionAttempt] = useState(0);
  const [connectionError, setConnectionError] = useState('');
  const [mediaError, setMediaError] = useState('');
  const [remoteConnected, setRemoteConnected] = useState(false);
  const [remoteParticipants, setRemoteParticipants] = useState<RemoteParticipant[]>([]);
  const [microphoneEnabled, setMicrophoneEnabled] = useState(false);
  const [cameraEnabled, setCameraEnabled] = useState(false);
  const [cameraFacing, setCameraFacing] = useState<'user' | 'environment'>('user');
  const [changingMedia, setChangingMedia] = useState(false);
  const duration = useCallDuration(remoteConnected, session.call.started_at);

  useEffect(() => {
    let active = true;
    const room = new Room({ adaptiveStream: true, dynacast: true });
    roomRef.current = room;
    const refreshRemoteMedia = () => {
      const participants = Array.from(room.remoteParticipants.values());
      setRemoteParticipants(participants);
      setRemoteConnected(participants.length > 0);
    };
    const attachLocalVideo = (publication?: { track?: { attach: (element: HTMLMediaElement) => unknown } }) => {
      if (publication?.track && localVideoRef.current) publication.track.attach(localVideoRef.current);
    };
    room.on(RoomEvent.TrackSubscribed, refreshRemoteMedia);
    room.on(RoomEvent.TrackUnsubscribed, refreshRemoteMedia);
    room.on(RoomEvent.TrackPublished, refreshRemoteMedia);
    room.on(RoomEvent.TrackUnpublished, refreshRemoteMedia);
    room.on(RoomEvent.TrackMuted, refreshRemoteMedia);
    room.on(RoomEvent.TrackUnmuted, refreshRemoteMedia);
    room.on(RoomEvent.ParticipantConnected, refreshRemoteMedia);
    room.on(RoomEvent.ParticipantDisconnected, refreshRemoteMedia);
    room.on(RoomEvent.LocalTrackPublished, attachLocalVideo);
    room.on(RoomEvent.Disconnected, () => {
      if (!active) return;
      setRoomConnected(false);
      setRemoteConnected(false);
      setRemoteParticipants([]);
      setConnectionError('The call connection was interrupted.');
    });
    setConnectionError('');
    room.connect(session.livekit.url, session.livekit.token)
      .then(async () => {
        if (!active) return;
        setRoomConnected(true);
        setMediaError('');
        try {
          await room.localParticipant.setMicrophoneEnabled(true);
          if (active) setMicrophoneEnabled(true);
        } catch {
          if (active) setMediaError('Microphone access is blocked. Tap the microphone button to try again.');
        }
        if (session.call.call_type === 'video') {
          try {
            const publication = await room.localParticipant.setCameraEnabled(true, { facingMode: cameraFacing });
            attachLocalVideo(publication);
            if (active) setCameraEnabled(true);
          } catch {
            if (active) setMediaError('Camera or microphone access is blocked. Use the call controls to try again.');
          }
        }
        refreshRemoteMedia();
      })
      .catch(() => {
        if (active) setConnectionError('The call could not connect.');
      });
    return () => {
      active = false;
      room.disconnect();
    };
  }, [connectionAttempt, session.call.call_type, session.livekit.url, session.livekit.token]);

  async function toggleMicrophone() {
    const next = !microphoneEnabled;
    setChangingMedia(true);
    try {
      await roomRef.current?.localParticipant.setMicrophoneEnabled(next);
      setMicrophoneEnabled(next);
      setMediaError('');
    } catch {
      setMediaError('Allow microphone access in Safari settings, then tap the microphone button again.');
    } finally {
      setChangingMedia(false);
    }
  }

  async function toggleCamera() {
    const next = !cameraEnabled;
    setChangingMedia(true);
    try {
      const publication = await roomRef.current?.localParticipant.setCameraEnabled(next, { facingMode: cameraFacing });
      if (next && publication?.track && localVideoRef.current) publication.track.attach(localVideoRef.current);
      setCameraEnabled(next);
      setMediaError('');
    } catch {
      setMediaError('Allow camera access in Safari settings, then tap the camera button again.');
    } finally {
      setChangingMedia(false);
    }
  }

  async function switchCamera() {
    const localParticipant = roomRef.current?.localParticipant;
    if (!localParticipant) {
      setMediaError('The call camera is not ready yet.');
      return;
    }
    const cameraTrack = localParticipant?.getTrackPublication(Track.Source.Camera)?.track;
    if (!(cameraTrack instanceof LocalVideoTrack)) {
      setMediaError('Turn the camera on before switching cameras.');
      return;
    }
    const nextFacing = cameraFacing === 'user' ? 'environment' : 'user';
    setChangingMedia(true);
    try {
      await localParticipant.setCameraEnabled(false);
      const publication = await localParticipant.setCameraEnabled(true, { facingMode: nextFacing });
      if (!publication?.track) throw new Error('camera_not_available');
      if (localVideoRef.current) publication.track.attach(localVideoRef.current);
      setCameraFacing(nextFacing);
      setMediaError('');
    } catch {
      await localParticipant.setCameraEnabled(true, { facingMode: cameraFacing }).then((publication) => {
        if (publication?.track && localVideoRef.current) publication.track.attach(localVideoRef.current);
      }).catch(() => {});
      setMediaError('Safari could not open the other camera. Check camera permission and try again.');
    } finally {
      setChangingMedia(false);
    }
  }

  const remoteTileSize = getVideoGridSize(remoteParticipants.length);
  const remoteAudioTracks = remoteParticipants.flatMap((participant) =>
    Array.from(participant.audioTrackPublications.values())
      .map((publication) => publication.track)
      .filter((track): track is RemoteTrack => Boolean(track)),
  );

  return (
    <View style={styles.page}>
      {!remoteConnected && session.call.status === 'ringing' ? <OutgoingRingback /> : null}
      {!remoteConnected && session.call.status === 'ringing' ? (
        <HostRingingScreen displayName={session.displayName} callType={session.call.call_type} avatar={avatar} microphoneEnabled={microphoneEnabled} onToggleMicrophone={toggleMicrophone} onEnd={onEnd} />
      ) : (
      <>
      <View style={styles.videoStage}>
        <View style={styles.remoteVideoGrid}>
          {remoteParticipants.map((participant) => {
            const publication = participant.getTrackPublication(Track.Source.Camera);
            const videoTrack = publication?.track;
            const participantName = participant.name || 'Participant';
            return (
              <View key={participant.identity} style={[styles.remoteVideoTile, remoteTileSize]}>
                {videoTrack && !publication?.isMuted ? (
                  <WebMediaTrack track={videoTrack} />
                ) : (
                  <View style={styles.cameraPlaceholder}>
                    <View style={styles.participantAvatar}>
                      <Text style={styles.participantAvatarText}>{participantName.trim().charAt(0).toUpperCase() || '?'}</Text>
                    </View>
                    <CameraOff color="#aeb9c2" size={22} />
                  </View>
                )}
                <View style={styles.participantNameBadge}>
                  <Text numberOfLines={1} style={styles.participantName}>{participantName}{participant.isSpeaking ? ' · Speaking' : participant.isMicrophoneEnabled ? '' : ' · Muted'}</Text>
                </View>
              </View>
            );
          })}
        </View>
        {remoteAudioTracks.map((track) => <WebMediaTrack key={track.sid} track={track} />)}
        {session.call.call_type === 'video' ? createElement('video', { ref: localVideoRef, autoPlay: true, muted: true, playsInline: true, style: { ...rawStyles.localVideo, transform: cameraFacing === 'user' ? 'scaleX(-1)' : 'none' } }) : null}
        {!remoteConnected ? <View style={styles.waiting}><ActivityIndicator color="#ffffff" /><Text style={styles.waitingTitle}>{session.call.status === 'ringing' ? 'Ringing…' : roomConnected ? 'Waiting for colleague…' : 'Connecting…'}</Text><Text style={styles.waitingText}>{session.displayName}</Text></View> : null}
        {connectionError ? (
          <View style={styles.callError}>
            <Text style={styles.callErrorText}>{connectionError}</Text>
            <Pressable accessibilityLabel="Retry call connection" onPress={() => setConnectionAttempt((attempt) => attempt + 1)} style={styles.retryButton}>
              <Text style={styles.retryButtonText}>Retry</Text>
            </Pressable>
          </View>
        ) : null}
        {mediaError ? <View style={styles.mediaError}><Text style={styles.callErrorText}>{mediaError}</Text></View> : null}
        <View style={[styles.callStatus, remoteConnected && styles.callStatusConnected]}><Text style={styles.callStatusText}>
          {remoteConnected ? `Connected · ${duration} · ${remoteParticipants.length + 1} participants` : session.call.status === 'ringing' ? 'Ringing…' : 'Connecting…'}
        </Text></View>
      </View>
      <View style={styles.controls}>
        <Pressable accessibilityLabel={microphoneEnabled ? 'Mute microphone' : 'Unmute microphone'} disabled={changingMedia} onPress={toggleMicrophone} style={styles.controlButton}>{microphoneEnabled ? <Mic color="#ffffff" size={23} /> : <MicOff color="#ffffff" size={23} />}</Pressable>
        {session.call.call_type === 'video' ? (
          <>
            <Pressable accessibilityLabel={cameraEnabled ? 'Turn camera off' : 'Turn camera on'} disabled={changingMedia} onPress={toggleCamera} style={styles.controlButton}>{cameraEnabled ? <Camera color="#ffffff" size={23} /> : <CameraOff color="#ffffff" size={23} />}</Pressable>
            <Pressable accessibilityLabel="Switch front or back camera" disabled={changingMedia || !cameraEnabled} onPress={switchCamera} style={[styles.controlButton, !cameraEnabled && styles.controlButtonDisabled]}><SwitchCamera color="#ffffff" size={23} /></Pressable>
          </>
        ) : null}
        <Pressable accessibilityLabel="End call" onPress={onEnd} style={[styles.controlButton, styles.endButton]}><PhoneOff color="#ffffff" size={25} /></Pressable>
      </View>
      </>
      )}
    </View>
  );
}

const rawStyles = {
  remoteVideo: { position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', backgroundColor: '#10161b' },
  localVideo: { position: 'absolute', right: 16, top: 18, width: 150, height: 200, borderRadius: 12, objectFit: 'cover', zIndex: 2 },
};

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#10161b' },
  videoStage: { flex: 1, position: 'relative' },
  remoteVideoGrid: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', backgroundColor: '#10161b' },
  remoteVideoTile: { position: 'relative', overflow: 'hidden', borderWidth: 1, borderColor: '#27333c', backgroundColor: '#182129' },
  cameraPlaceholder: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 },
  participantAvatar: { width: 54, height: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center', backgroundColor: '#30414d' },
  participantAvatarText: { color: '#ffffff', fontSize: 22, fontWeight: '700' },
  participantNameBadge: { position: 'absolute', left: 8, right: 8, bottom: 8, alignSelf: 'flex-start' },
  participantName: { alignSelf: 'flex-start', maxWidth: '100%', color: '#ffffff', backgroundColor: 'rgba(0,0,0,0.58)', borderRadius: 10, paddingHorizontal: 8, paddingVertical: 4, fontSize: 12, fontWeight: '600' },
  waiting: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', padding: 24 },
  waitingTitle: { color: '#ffffff', fontSize: 24, fontWeight: '700', marginTop: 18 },
  waitingText: { color: '#aeb9c2', fontSize: 15, marginTop: 7 },
  callError: { position: 'absolute', left: 20, right: 20, top: '38%', borderRadius: 12, backgroundColor: '#26323b', padding: 16, alignItems: 'center', gap: 12, zIndex: 4 },
  mediaError: { position: 'absolute', left: 16, right: 16, bottom: 16, borderRadius: 9, backgroundColor: '#7a342f', paddingHorizontal: 14, paddingVertical: 10, zIndex: 4 },
  callErrorText: { color: '#ffffff', fontSize: 13, lineHeight: 18, textAlign: 'center' },
  retryButton: { minWidth: 92, minHeight: 40, borderRadius: 20, backgroundColor: '#16845f', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18 },
  retryButtonText: { color: '#ffffff', fontSize: 14, fontWeight: '700' },
  callStatus: { position: 'absolute', top: 18, alignSelf: 'center', backgroundColor: '#3b4852', borderRadius: 16, paddingHorizontal: 14, paddingVertical: 7, zIndex: 3 },
  callStatusConnected: { backgroundColor: '#16845f' },
  callStatusText: { color: '#ffffff', fontSize: 13, fontWeight: '700' },
  controls: { minHeight: 104, backgroundColor: '#1a2229', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 18, paddingHorizontal: 20, paddingBottom: 14 },
  controlButton: { width: 54, height: 54, borderRadius: 27, backgroundColor: '#3b4852', alignItems: 'center', justifyContent: 'center' },
  controlButtonDisabled: { opacity: 0.4 },
  endButton: { backgroundColor: '#c83b32' },
  hostRingingPage: { flex: 1, alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 24, paddingTop: 50, paddingBottom: 30, overflow: 'hidden' },
  hostRingingGlowTop: { position: 'absolute', top: -140, left: -90, width: 500, height: 500, borderRadius: 250, opacity: 0.72 },
  hostRingingGlowBottom: { position: 'absolute', bottom: -190, right: -120, width: 450, height: 450, borderRadius: 225, opacity: 0.8 },
  hostRingingPill: { minHeight: 42, maxWidth: '100%', borderRadius: 21, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', gap: 9, borderWidth: 1 },
  hostRingingPillText: { fontFamily: CLASSIC_FONT, fontSize: 15, fontWeight: '500' },
  hostRingingAvatarStage: { width: 196, height: 196, alignItems: 'center', justifyContent: 'center', marginTop: 24 },
  hostRingingRing: { position: 'absolute', borderWidth: 1, opacity: 0.55 },
  hostRingingRingOuter: { width: 206, height: 206, borderRadius: 103 },
  hostRingingRingMiddle: { width: 168, height: 168, borderRadius: 84, borderColor: 'rgba(224, 255, 252, 0.42)' },
  hostRingingRingInner: { width: 140, height: 140, borderRadius: 70, borderWidth: 2, borderColor: 'rgba(224, 255, 252, 0.52)' },
  hostRingingAvatar: { width: 124, height: 124, borderRadius: 62, alignItems: 'center', justifyContent: 'center', borderWidth: 4, overflow: 'hidden' },
  hostRingingAvatarText: { fontSize: 34, fontWeight: '700' },
  hostRingingName: { fontFamily: CLASSIC_FONT, fontSize: 23, lineHeight: 29, fontWeight: '500', marginTop: 6, textAlign: 'center', width: '100%' },
  hostRingingType: { fontFamily: CLASSIC_FONT, fontSize: 15, lineHeight: 20, fontWeight: '500', marginTop: 5, textAlign: 'center', width: '100%' },
  hostRingingTypePill: { minHeight: 38, borderRadius: 18, paddingHorizontal: 20, alignItems: 'center', justifyContent: 'center', borderWidth: 1, marginTop: 16 },
  hostRingingTypePillText: { fontFamily: CLASSIC_FONT, fontSize: 14, fontWeight: '500' },
  hostRingingHint: { fontSize: 13, marginTop: 20, marginBottom: 0 },
  hostRingingActions: { width: '100%', maxWidth: 390, flexDirection: 'row', justifyContent: 'center', alignItems: 'flex-start', gap: 42, marginTop: 18, borderRadius: 24, borderWidth: 1, paddingHorizontal: 10, paddingTop: 18, paddingBottom: 14 },
  hostRingingActionItem: { width: 90, alignItems: 'center' },
  hostRingingButton: { width: 68, height: 68, borderRadius: 34, alignItems: 'center', justifyContent: 'center', shadowColor: '#000000', shadowOpacity: 0.14, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 6 },
  hostRingingEndButton: { backgroundColor: '#ff3434' },
  hostRingingActionLabel: { fontSize: 12, fontWeight: '500', marginTop: 9 },
});

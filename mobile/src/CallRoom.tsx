import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Camera, CameraOff, Mic, MicOff, Phone, PhoneOff, SwitchCamera, Volume2, VolumeX } from 'lucide-react-native';
import {
  AudioSession,
  isTrackReference,
  LiveKitRoom,
  registerGlobals,
  useLocalParticipant,
  useRemoteParticipants,
  useTracks,
  VideoTrack,
} from '@livekit/react-native';
import { LocalVideoTrack, Track } from 'livekit-client';
import { OutgoingRingback } from './CallTone';
import type { CallRoomProps } from './CallRoom.types';
import { useTheme } from './theme';
import { useCallDuration } from './useCallDuration';

registerGlobals();

const CLASSIC_FONT = Platform.select({ ios: 'Georgia', android: 'serif', web: 'Georgia' });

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

function HostRingingScreen({ displayName, callType, avatar, microphoneEnabled, speakerEnabled, onToggleMicrophone, onToggleSpeaker, onEnd }: {
  displayName: string;
  callType: 'audio' | 'video';
  avatar?: ReactNode;
  microphoneEnabled: boolean;
  speakerEnabled: boolean;
  onToggleMicrophone: () => void;
  onToggleSpeaker: () => void;
  onEnd: () => void;
}) {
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
          <Pressable accessibilityLabel={speakerEnabled ? 'Use earpiece' : 'Use speaker'} onPress={onToggleSpeaker} style={[styles.hostRingingButton, { backgroundColor: speakerEnabled ? theme.accent : theme.headerRaised }]}>
            {speakerEnabled ? <Volume2 size={26} color={theme.onAccent} /> : <VolumeX size={26} color={theme.headerText} />}
          </Pressable>
          <Text style={[styles.hostRingingActionLabel, { color: theme.text }]}>Speaker</Text>
        </View>
        <View style={styles.hostRingingActionItem}>
          <Pressable accessibilityLabel="Cancel call" onPress={onEnd} style={[styles.hostRingingButton, styles.hostRingingEndButton]}>
            <PhoneOff size={28} color="#ffffff" />
          </Pressable>
          <Text style={[styles.hostRingingActionLabel, { color: theme.text }]}>Cancel</Text>
        </View>
      </View>
    </View>
  );
}

function CallStage({ session, onEnd, roomConnected, avatar }: CallRoomProps & { roomConnected: boolean }) {
  const tracks = useTracks([{ source: Track.Source.Camera, withPlaceholder: true }], { onlySubscribed: false });
  const { localParticipant, isMicrophoneEnabled, isCameraEnabled } = useLocalParticipant();
  const remoteParticipants = useRemoteParticipants();
  const [changingMedia, setChangingMedia] = useState(false);
  const [cameraFacing, setCameraFacing] = useState<'user' | 'environment'>('user');
  const [mediaError, setMediaError] = useState('');
  const [speakerEnabled, setSpeakerEnabled] = useState(true);
  const remoteConnected = remoteParticipants.length > 0;
  const duration = useCallDuration(remoteConnected, session.call.started_at);
  const callStatus = remoteConnected
    ? `Connected · ${duration} · ${remoteParticipants.length + 1} participants`
    : session.call.status === 'ringing'
      ? 'Ringing…'
      : roomConnected
        ? 'Waiting for colleague…'
        : 'Connecting…';
  const remoteTracks = tracks.filter((track) => track.participant.identity !== localParticipant.identity);
  const localPublication = localParticipant.getTrackPublication(Track.Source.Camera);
  const localTrack = localPublication?.track
    ? { participant: localParticipant, publication: localPublication, source: Track.Source.Camera }
    : tracks.find((track) => track.participant.identity === localParticipant.identity);
  const remoteTileSize = getVideoGridSize(remoteTracks.length);

  async function toggleMicrophone() {
    setChangingMedia(true);
    setMediaError('');
    try {
      await localParticipant.setMicrophoneEnabled(!isMicrophoneEnabled);
    } catch {
      setMediaError('The microphone could not be changed. Check the app permission and try again.');
    } finally {
      setChangingMedia(false);
    }
  }

  async function toggleCamera() {
    setChangingMedia(true);
    setMediaError('');
    try {
      await localParticipant.setCameraEnabled(!isCameraEnabled, { facingMode: cameraFacing });
    } catch {
      setMediaError('The camera could not be changed. Check the app permission and try again.');
    } finally {
      setChangingMedia(false);
    }
  }

  async function toggleSpeaker() {
    setMediaError('');
    try {
      const outputs = await AudioSession.getAudioOutputs();
      const nextOutput = speakerEnabled
        ? (outputs.includes('earpiece') ? 'earpiece' : 'default')
        : (outputs.includes('speaker') ? 'speaker' : 'force_speaker');
      if (!outputs.includes(nextOutput)) throw new Error('Audio output unavailable');
      await AudioSession.selectAudioOutput(nextOutput);
      setSpeakerEnabled(!speakerEnabled);
    } catch {
      setMediaError('The audio output could not be changed on this device.');
    }
  }

  async function switchCamera() {
    const cameraTrack = localParticipant.getTrackPublication(Track.Source.Camera)?.track;
    if (!(cameraTrack instanceof LocalVideoTrack)) {
      setMediaError('Turn the camera on before switching cameras.');
      return;
    }
    const nextFacing = cameraFacing === 'user' ? 'environment' : 'user';
    setChangingMedia(true);
    setMediaError('');
    try {
      await cameraTrack.restartTrack({ facingMode: nextFacing });
      setCameraFacing(nextFacing);
    } catch {
      setMediaError('The other camera is not available on this device.');
    } finally {
      setChangingMedia(false);
    }
  }

  return (
    <View style={styles.page}>
      {!remoteConnected && session.call.status === 'ringing' ? <OutgoingRingback /> : null}
      {!remoteConnected && session.call.status === 'ringing' ? (
        <HostRingingScreen displayName={session.displayName} callType={session.call.call_type} avatar={avatar} microphoneEnabled={isMicrophoneEnabled} speakerEnabled={speakerEnabled} onToggleMicrophone={toggleMicrophone} onToggleSpeaker={toggleSpeaker} onEnd={onEnd} />
      ) : (
      <>
      <View style={styles.videoStage}>
        {remoteTracks.length ? (
          <View style={styles.remoteVideoGrid}>
            {remoteTracks.map((track) => {
              const participantName = track.participant.name || 'Participant';
              const hasVisibleVideo = isTrackReference(track) && Boolean(track.publication.track) && !track.publication.isMuted;
              return (
                <View key={`${track.participant.identity}-${isTrackReference(track) ? track.publication.trackSid : 'camera'}`} style={[styles.remoteVideoTile, remoteTileSize]}>
                  {hasVisibleVideo && isTrackReference(track) ? (
                    <VideoTrack trackRef={track} zOrder={0} style={styles.remoteVideo} />
                  ) : (
                    <View style={styles.cameraPlaceholder}>
                      <View style={styles.participantAvatar}>
                        <Text style={styles.participantAvatarText}>{participantName.trim().charAt(0).toUpperCase() || '?'}</Text>
                      </View>
                      <CameraOff color="#aeb9c2" size={22} />
                    </View>
                  )}
                  <View style={styles.participantNameBadge}>
                    <Text numberOfLines={1} style={styles.participantName}>
                      {participantName}{track.participant.isSpeaking ? ' · Speaking' : track.participant.isMicrophoneEnabled ? '' : ' · Muted'}
                    </Text>
                  </View>
                </View>
              );
            })}
          </View>
        ) : (
          <View style={styles.waiting}>
            <ActivityIndicator color="#ffffff" />
            <Text style={styles.waitingTitle}>{callStatus}</Text>
            <Text style={styles.waitingText}>{session.displayName}</Text>
          </View>
        )}
        {localTrack && isTrackReference(localTrack) && localTrack.publication.track && !localTrack.publication.isMuted
          ? <VideoTrack trackRef={localTrack} style={styles.localVideo} mirror={cameraFacing === 'user'} zOrder={1} />
          : null}
        <View style={[styles.callStatus, remoteConnected && styles.callStatusConnected]}>
          <Text style={styles.callStatusText}>{callStatus}</Text>
        </View>
      </View>
      <View style={styles.controls}>
        <Pressable accessibilityLabel={isMicrophoneEnabled ? 'Mute microphone' : 'Unmute microphone'} disabled={changingMedia} onPress={toggleMicrophone} style={styles.controlButton}>
          {isMicrophoneEnabled ? <Mic color="#ffffff" size={23} /> : <MicOff color="#ffffff" size={23} />}
        </Pressable>
        {session.call.call_type === 'video' ? (
          <>
            <Pressable accessibilityLabel={isCameraEnabled ? 'Turn camera off' : 'Turn camera on'} disabled={changingMedia} onPress={toggleCamera} style={styles.controlButton}>
              {isCameraEnabled ? <Camera color="#ffffff" size={23} /> : <CameraOff color="#ffffff" size={23} />}
            </Pressable>
            <Pressable accessibilityLabel="Switch front or back camera" disabled={changingMedia || !isCameraEnabled} onPress={switchCamera} style={[styles.controlButton, !isCameraEnabled && styles.controlButtonDisabled]}>
              <SwitchCamera color="#ffffff" size={23} />
            </Pressable>
          </>
        ) : null}
        <Pressable accessibilityLabel="End call" onPress={onEnd} style={[styles.controlButton, styles.endButton]}>
          <PhoneOff color="#ffffff" size={25} />
        </Pressable>
      </View>
      {mediaError ? <View style={styles.mediaError}><Text style={styles.mediaErrorText}>{mediaError}</Text></View> : null}
      </>
      )}
    </View>
  );
}

export default function CallRoom(props: CallRoomProps) {
  const [audioReady, setAudioReady] = useState(false);
  const [audioError, setAudioError] = useState(false);
  const [audioAttempt, setAudioAttempt] = useState(0);
  const [roomConnected, setRoomConnected] = useState(false);

  useEffect(() => {
    let active = true;
    setAudioError(false);
    async function prepareAudio() {
      for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
          await AudioSession.startAudioSession();
          if (active) setAudioReady(true);
          return;
        } catch {
          if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, 300));
        }
      }
      if (active) setAudioError(true);
    }
    prepareAudio();
    return () => {
      active = false;
      AudioSession.stopAudioSession().catch(() => {});
    };
  }, [audioAttempt]);

  if (audioError) {
    return (
      <View style={styles.page}>
        <View style={styles.waiting}>
          <Text style={styles.waitingTitle}>Call audio is not ready</Text>
          <Text style={styles.waitingText}>Keep the call open and try the audio connection again.</Text>
          <View style={styles.audioErrorActions}>
            <Pressable accessibilityLabel="Retry call audio" onPress={() => setAudioAttempt((attempt) => attempt + 1)} style={styles.retryButton}>
              <Text style={styles.retryButtonText}>Retry</Text>
            </Pressable>
            <Pressable accessibilityLabel="End call" onPress={props.onEnd} style={[styles.retryButton, styles.endButton]}>
              <Text style={styles.retryButtonText}>End call</Text>
            </Pressable>
          </View>
        </View>
      </View>
    );
  }

  if (!audioReady) {
    return (
      <View style={styles.page}>
        <View style={styles.waiting}>
          <ActivityIndicator color="#ffffff" />
          <Text style={styles.waitingTitle}>Preparing call…</Text>
        </View>
      </View>
    );
  }

  return (
    <LiveKitRoom
      serverUrl={props.session.livekit.url}
      token={props.session.livekit.token}
      connect
      audio
      video={props.session.call.call_type === 'video'}
      options={{ adaptiveStream: true, dynacast: true }}
      onConnected={() => setRoomConnected(true)}
      onDisconnected={props.onEnd}
    >
      <CallStage {...props} roomConnected={roomConnected} />
    </LiveKitRoom>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#10161b' },
  videoStage: { flex: 1, position: 'relative' },
  remoteVideoGrid: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', backgroundColor: '#10161b' },
  remoteVideoTile: { position: 'relative', overflow: 'hidden', borderWidth: 1, borderColor: '#27333c', backgroundColor: '#182129' },
  remoteVideo: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  cameraPlaceholder: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 },
  participantAvatar: { width: 54, height: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center', backgroundColor: '#30414d' },
  participantAvatarText: { color: '#ffffff', fontSize: 22, fontWeight: '700' },
  participantNameBadge: { position: 'absolute', left: 8, right: 8, bottom: 8, alignSelf: 'flex-start' },
  participantName: { alignSelf: 'flex-start', maxWidth: '100%', color: '#ffffff', backgroundColor: 'rgba(0,0,0,0.58)', borderRadius: 10, paddingHorizontal: 8, paddingVertical: 4, fontSize: 12, fontWeight: '600' },
  localVideo: { position: 'absolute', right: 16, top: 18, width: 112, height: 160, borderRadius: 12, overflow: 'hidden', zIndex: 2, elevation: 2 },
  waiting: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  waitingTitle: { color: '#ffffff', fontSize: 24, fontWeight: '700', marginTop: 18 },
  waitingText: { color: '#aeb9c2', fontSize: 15, marginTop: 7 },
  audioErrorActions: { flexDirection: 'row', gap: 12, marginTop: 24 },
  retryButton: { minWidth: 104, minHeight: 46, borderRadius: 23, backgroundColor: '#3b4852', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18 },
  retryButtonText: { color: '#ffffff', fontSize: 14, fontWeight: '700' },
  callStatus: { position: 'absolute', top: 18, alignSelf: 'center', backgroundColor: '#3b4852', borderRadius: 16, paddingHorizontal: 14, paddingVertical: 7 },
  callStatusConnected: { backgroundColor: '#16845f' },
  callStatusText: { color: '#ffffff', fontSize: 13, fontWeight: '700' },
  controls: { minHeight: 104, backgroundColor: '#1a2229', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 18, paddingHorizontal: 20, paddingBottom: 14 },
  controlButton: { width: 54, height: 54, borderRadius: 27, backgroundColor: '#3b4852', alignItems: 'center', justifyContent: 'center' },
  controlButtonDisabled: { opacity: 0.4 },
  endButton: { backgroundColor: '#c83b32' },
  mediaError: { position: 'absolute', left: 16, right: 16, bottom: 112, borderRadius: 10, backgroundColor: '#8c2f2a', paddingHorizontal: 14, paddingVertical: 10, zIndex: 4 },
  mediaErrorText: { color: '#ffffff', fontSize: 13, textAlign: 'center' },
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
  hostRingingActions: { width: '100%', maxWidth: 390, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, marginTop: 18, borderRadius: 24, borderWidth: 1, paddingHorizontal: 10, paddingTop: 18, paddingBottom: 14 },
  hostRingingActionItem: { width: 90, alignItems: 'center' },
  hostRingingButton: { width: 68, height: 68, borderRadius: 34, alignItems: 'center', justifyContent: 'center', shadowColor: '#000000', shadowOpacity: 0.14, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 6 },
  hostRingingEndButton: { backgroundColor: '#ff3434' },
  hostRingingActionLabel: { fontSize: 12, fontWeight: '500', marginTop: 9 },
});

import { useEffect, useRef } from 'react';
import { setIsAudioActiveAsync, useAudioPlayer } from 'expo-audio';

export async function stopCallToneAudio({ deactivate = true }: { deactivate?: boolean } = {}) {
  if (deactivate) await setIsAudioActiveAsync(false);
}

function LoopingCallTone({ source, volume, deactivateOnUnmount = true, playing = true }: { source: number; volume: number; deactivateOnUnmount?: boolean; playing?: boolean }) {
  const player = useAudioPlayer(source, { downloadFirst: true });
  const deactivateOnUnmountRef = useRef(deactivateOnUnmount);

  function pauseSafely() {
    try {
      const pauseResult = player.pause() as unknown as Promise<void> | void;
      if (pauseResult && typeof pauseResult.catch === 'function') pauseResult.catch(() => {});
    } catch {
      // The native AudioPlayer can already be released during React unmount.
    }
  }

  useEffect(() => {
    deactivateOnUnmountRef.current = deactivateOnUnmount;
  }, [deactivateOnUnmount]);

  useEffect(() => {
    let active = true;
    player.loop = true;
    player.volume = volume;
    if (!playing) {
      pauseSafely();
      return () => {
        active = false;
        pauseSafely();
        stopCallToneAudio({ deactivate: deactivateOnUnmountRef.current }).catch(() => {});
      };
    }
    setIsAudioActiveAsync(true)
      .then(() => { if (active) player.play(); })
      .catch(() => {});
    return () => {
      active = false;
      pauseSafely();
      stopCallToneAudio({ deactivate: deactivateOnUnmountRef.current }).catch(() => {});
    };
  }, [player, playing, volume]);

  return null;
}

export function IncomingRingtone({ preserveAudioSession = false }: { preserveAudioSession?: boolean }) {
  return <LoopingCallTone source={require('../assets/sounds/incoming-ring.wav')} volume={0.85} deactivateOnUnmount={!preserveAudioSession} playing={!preserveAudioSession} />;
}

export function OutgoingRingback() {
  return <LoopingCallTone source={require('../assets/sounds/outgoing-ringback.wav')} volume={0.65} />;
}

import { NativeModules, Platform } from 'react-native';

type RecordingAudioFocusModule = {
  requestExclusiveFocus: () => Promise<boolean>;
  abandonFocus: () => Promise<boolean>;
};

const nativeAudioFocus = NativeModules.RecordingAudioFocus as RecordingAudioFocusModule | undefined;

export async function requestRecordingAudioFocus() {
  if (Platform.OS !== 'android') return true;
  if (!nativeAudioFocus) throw new Error('Android recording audio focus is unavailable');
  return nativeAudioFocus.requestExclusiveFocus();
}

export async function abandonRecordingAudioFocus() {
  if (Platform.OS !== 'android' || !nativeAudioFocus) return;
  await nativeAudioFocus.abandonFocus();
}

import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

export const sessionStorage = {
  getItem(key: string) {
    return Platform.OS === 'web' ? AsyncStorage.getItem(key) : SecureStore.getItemAsync(key);
  },
  setItem(key: string, value: string) {
    return Platform.OS === 'web'
      ? AsyncStorage.setItem(key, value)
      : SecureStore.setItemAsync(key, value);
  },
  removeItem(key: string) {
    return Platform.OS === 'web' ? AsyncStorage.removeItem(key) : SecureStore.deleteItemAsync(key);
  },
};

// The sign-in token. Without "Remember me" it lasts only as long as the browser tab or app.
const AUTH_KEY = 'bizchat_admin_token';
const tabStorage = () => (Platform.OS === 'web' && typeof window !== 'undefined' ? window.sessionStorage : null);
let remembered = true;

export const authSession = {
  async get() {
    const temporary = tabStorage()?.getItem(AUTH_KEY);
    remembered = !temporary;
    return temporary ?? sessionStorage.getItem(AUTH_KEY);
  },
  // Leaving out `remember` keeps the choice made at sign-in, for example when switching organization.
  async set(token: string, remember = remembered) {
    remembered = remember;
    if (remember) {
      tabStorage()?.removeItem(AUTH_KEY);
      await sessionStorage.setItem(AUTH_KEY, token);
    } else {
      tabStorage()?.setItem(AUTH_KEY, token);
      await sessionStorage.removeItem(AUTH_KEY);
    }
  },
  async clear() {
    tabStorage()?.removeItem(AUTH_KEY);
    await sessionStorage.removeItem(AUTH_KEY);
  },
};

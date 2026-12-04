import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';

const AUTH_TOKEN_KEY = 'orderdemo_auth_token';
const LEGACY_TOKEN_KEY = 'user_token';

/**
 * Stores authToken in Android Keystore / iOS Keychain via expo-secure-store.
 * Never persists tokens in plain-text AsyncStorage / SQLite on native devices.
 */
export const secureStorage = {
  async setAuthToken(token: string): Promise<void> {
    if (Platform.OS === 'web') {
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.setItem(AUTH_TOKEN_KEY, token);
      }
      return;
    }

    await SecureStore.setItemAsync(AUTH_TOKEN_KEY, token, {
      keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    });

    // Clean up any legacy plain-text token from AsyncStorage
    await AsyncStorage.removeItem(LEGACY_TOKEN_KEY);
  },

  async getAuthToken(): Promise<string | null> {
    if (Platform.OS === 'web') {
      if (typeof sessionStorage !== 'undefined') {
        return sessionStorage.getItem(AUTH_TOKEN_KEY);
      }
      return null;
    }

    return SecureStore.getItemAsync(AUTH_TOKEN_KEY);
  },

  async removeAuthToken(): Promise<void> {
    if (Platform.OS === 'web') {
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.removeItem(AUTH_TOKEN_KEY);
      }
      return;
    }

    await SecureStore.deleteItemAsync(AUTH_TOKEN_KEY);
    await AsyncStorage.removeItem(LEGACY_TOKEN_KEY);
  },
};

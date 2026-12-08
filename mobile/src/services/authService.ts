import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import api, { STORAGE_KEYS } from './api';
import { CompressedImageResult } from './imageCompressor';
import { secureStorage } from './secureStorage';
import { LoginResponse, UserProfile } from '../types';

export const authService = {
  async login(email: string, password: string): Promise<UserProfile> {
    const response = await api.post<LoginResponse>('/login', {
      email: email.trim().toLowerCase(),
      password,
      device_name: `${Platform.OS}_mobile_app`,
    });

    const { token, user } = response.data || {};

    if (!token || !user) {
      throw new Error(
        'Connected to server, but received no auth token. Ensure API URL points to Laravel (port 8000) and not Expo Metro.'
      );
    }

    // Store token securely in Android Keystore / iOS Keychain
    await secureStorage.setAuthToken(token);
    await AsyncStorage.setItem(STORAGE_KEYS.USER_PROFILE, JSON.stringify(user));

    return user;
  },

  async logout(): Promise<void> {
    try {
      await api.post('/auth/logout');
    } catch {
      // Ignore network errors during logout so local session is always cleared
    } finally {
      await secureStorage.removeAuthToken();
      await AsyncStorage.removeItem(STORAGE_KEYS.USER_PROFILE);
    }
  },

  async restoreSession(): Promise<UserProfile | null> {
    const [token, profileJson] = await Promise.all([
      secureStorage.getAuthToken(),
      AsyncStorage.getItem(STORAGE_KEYS.USER_PROFILE),
    ]);

    if (!token || !profileJson) {
      return null;
    }

    try {
      return JSON.parse(profileJson) as UserProfile;
    } catch {
      await secureStorage.removeAuthToken();
      await AsyncStorage.removeItem(STORAGE_KEYS.USER_PROFILE);
      return null;
    }
  },

  async fetchProfile(): Promise<UserProfile> {
    const response = await api.get<{ user: UserProfile }>('/auth/user');
    const user = response.data.user;
    await AsyncStorage.setItem(STORAGE_KEYS.USER_PROFILE, JSON.stringify(user));
    return user;
  },

  async uploadProfilePhoto(image: CompressedImageResult): Promise<UserProfile> {
    const formData = new FormData();
    formData.append('photo', {
      uri: image.uri,
      name: image.name || 'profile_photo.jpg',
      type: image.type || 'image/jpeg',
    } as unknown as Blob);

    const response = await api.post<{ message: string; user: UserProfile }>(
      '/auth/photo',
      formData,
      {
        headers: {
          'Content-Type': 'multipart/form-data',
        },
      }
    );

    const user = response.data.user;
    await AsyncStorage.setItem(STORAGE_KEYS.USER_PROFILE, JSON.stringify(user));
    return user;
  },
};

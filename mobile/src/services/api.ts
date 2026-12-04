import axios, { AxiosError } from 'axios';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ENV } from '../config/env';
import { secureStorage } from './secureStorage';

export const API_BASE_URL = ENV.API_BASE_URL;

export const STORAGE_KEYS = {
  USER_PROFILE: 'user_profile',
} as const;

type UnauthorizedListener = () => void;
let unauthorizedListener: UnauthorizedListener | null = null;

export function setUnauthorizedListener(listener: UnauthorizedListener | null) {
  unauthorizedListener = listener;
}

const api = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    Accept: 'application/json',
    'Content-Type': 'application/json',
  },
  timeout: ENV.API_TIMEOUT_MS,
});

// Inject Sanctum Bearer Token from Keystore/Keychain on outgoing requests
api.interceptors.request.use(async (config) => {
  const token = await secureStorage.getAuthToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// Handle expired/revoked tokens globally
api.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    if (error.response?.status === 401 && !error.config?.url?.includes('/login')) {
      await secureStorage.removeAuthToken();
      await AsyncStorage.removeItem(STORAGE_KEYS.USER_PROFILE);
      unauthorizedListener?.();
    }
    return Promise.reject(error);
  }
);

export function getApiErrorMessage(error: unknown, fallback: string): string {
  if (axios.isAxiosError(error)) {
    const data = error.response?.data as
      | { message?: string; errors?: Record<string, string[]> }
      | undefined;

    if (data?.message) return data.message;
    if (data?.errors) {
      const firstField = Object.values(data.errors)[0];
      if (firstField?.[0]) return firstField[0];
    }
    if (error.message) return error.message;
  } else if (error instanceof Error) {
    return error.message;
  }

  return fallback;
}

export default api;

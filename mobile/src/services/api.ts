import axios, { AxiosError } from 'axios';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ENV } from '../config/env';
import { secureStorage } from './secureStorage';

export const API_BASE_URL = ENV.API_BASE_URL;

/**
 * Resolve any backend storage/media URL against the active API_BASE_URL origin.
 * Handles relative `/storage/...` paths, mismatched `APP_URL` hosts (e.g. `localhost`),
 * and upgrades `http://` to `https://` when API_BASE_URL is HTTPS.
 */
export function resolveMediaUrl(rawUrl?: string | null): string | null {
  if (!rawUrl || !rawUrl.trim()) return null;
  const trimmed = rawUrl.trim();
  const originMatch = API_BASE_URL.match(/^(https?:\/\/[^/]+)/i);
  const apiOrigin = originMatch ? originMatch[1] : '';

  if (trimmed.startsWith('/')) {
    return apiOrigin ? `${apiOrigin}${trimmed}` : trimmed;
  }

  if (/^https?:\/\//i.test(trimmed)) {
    if (apiOrigin) {
      const storageIdx = trimmed.indexOf('/storage/');
      if (storageIdx !== -1) {
        return `${apiOrigin}${trimmed.slice(storageIdx)}`;
      }
      if (apiOrigin.startsWith('https://') && trimmed.startsWith('http://')) {
        return `https://${trimmed.slice(7)}`;
      }
    }
    return trimmed;
  }

  return apiOrigin ? `${apiOrigin}/storage/${trimmed.replace(/^\/+/, '')}` : trimmed;
}

/**
 * Resolve relative web paths (such as `/training/invitations/...`) against the
 * active API_BASE_URL origin while preserving valid external http(s) URLs.
 */
export function resolveWebUrl(pathOrUrl?: string | null): string | null {
  if (!pathOrUrl || !pathOrUrl.trim()) return null;
  const trimmed = pathOrUrl.trim();

  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }

  if (trimmed.startsWith('/')) {
    const originMatch = API_BASE_URL.match(/^(https?:\/\/[^/]+)/i);
    const apiOrigin = originMatch ? originMatch[1] : '';
    return apiOrigin ? `${apiOrigin}${trimmed}` : null;
  }

  return null;
}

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

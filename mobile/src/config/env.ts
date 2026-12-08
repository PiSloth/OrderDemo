/**
 * Centralized environment & API configuration.
 * Override via EXPO_PUBLIC_API_URL in .env for different environments.
 */
export const ENV = {
    API_BASE_URL:
        process.env.EXPO_PUBLIC_API_URL ||
        "https://office.shwetatar.org/api/v1/mobile",
    // "http://127.0.0.1:8000/api/v1/mobile",
    API_TIMEOUT_MS: 30000,
} as const;

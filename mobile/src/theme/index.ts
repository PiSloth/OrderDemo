export const lightColors = {
  background: '#FAF8F2',
  surface: '#FAF8F2',
  inputBg: '#F1EEE6',
  primary: '#1C1917',
  accent: '#C67C16',
  danger: '#DC2626',
  textPrimary: '#1C1917',
  textSecondary: '#44403C',
  textMuted: '#78716C',
  placeholder: '#A8A29E',
  textOnPrimary: '#F2C97D',
} as const;

export const colors = {
  background: '#0F172A',
  surface: '#1E293B',
  surfaceMuted: '#334155',
  border: '#334155',
  borderSubtle: '#1E293B',

  primary: '#0EA5E9',
  primaryLight: '#38BDF8',
  success: '#10B981',
  danger: '#EF4444',

  textPrimary: '#F8FAFC',
  textSecondary: '#E2E8F0',
  textMuted: '#94A3B8',
  textSubtle: '#64748B',
  textOnPrimary: '#FFFFFF',
  placeholder: '#9CA3AF',

  badge: {
    approved: { bg: '#065F46', text: '#34D399' },
    pendingApproval: { bg: '#1E3A8A', text: '#60A5FA' },
    rejected: { bg: '#881337', text: '#F87171' },
    actionRequired: { bg: '#78350F', text: '#FBBF24' },
  },
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
} as const;

export const radius = {
  sm: 6,
  md: 10,
  lg: 14,
  xl: 16,
  pill: 20,
} as const;

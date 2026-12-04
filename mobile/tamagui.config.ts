import { defaultConfig } from '@tamagui/config/v5';
import { createTamagui } from 'tamagui';

export const tamaguiConfig = createTamagui({
  ...defaultConfig,
  themes: {
    ...defaultConfig.themes,
    light: {
      ...defaultConfig.themes.light,
      background: '#FAF8F2',
      backgroundHover: '#F1EEE6',
      backgroundPress: '#E8E3D8',
      backgroundFocus: '#F1EEE6',
      borderColor: 'transparent',
      color: '#111827',
      colorHover: '#111827',
      placeholderColor: '#9CA3AF',
    },
    dark: {
      ...defaultConfig.themes.dark,
      background: '#0F172A',
      backgroundHover: '#1E293B',
      backgroundPress: '#1E293B',
      backgroundFocus: '#1E293B',
      borderColor: '#334155',
      borderColorHover: '#38BDF8',
      borderColorFocus: '#38BDF8',
      color: '#F8FAFC',
      colorHover: '#F8FAFC',
      placeholderColor: '#9CA3AF',
    },
  },
});

export type AppTamaguiConfig = typeof tamaguiConfig;

declare module 'tamagui' {
  interface TamaguiCustomConfig extends AppTamaguiConfig {}
}

export default tamaguiConfig;

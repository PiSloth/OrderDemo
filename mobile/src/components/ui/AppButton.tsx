import React from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TouchableOpacity,
  TouchableOpacityProps,
} from 'react-native';
import { colors, lightColors } from '../../theme';

export type AppButtonVariant =
  | 'primary'
  | 'accent'
  | 'secondary'
  | 'success'
  | 'danger';

export interface AppButtonProps extends TouchableOpacityProps {
  label: string;
  variant?: AppButtonVariant;
  loading?: boolean;
}

const VARIANT_STYLES = {
  primary: {
    bg: lightColors.primary,
    text: lightColors.textOnPrimary,
  },
  accent: {
    bg: lightColors.accent,
    text: lightColors.textOnPrimary,
  },
  secondary: {
    bg: lightColors.inputBg,
    text: lightColors.textPrimary,
  },
  success: {
    bg: colors.success,
    text: lightColors.textOnPrimary,
  },
  danger: {
    bg: lightColors.danger,
    text: lightColors.textOnPrimary,
  },
} as const;

export const AppButton: React.FC<AppButtonProps> = ({
  label,
  variant = 'primary',
  loading = false,
  disabled,
  style,
  activeOpacity = 0.8,
  ...props
}) => {
  const palette = VARIANT_STYLES[variant];
  const isDisabled = Boolean(disabled || loading);

  return (
    <TouchableOpacity
      activeOpacity={activeOpacity}
      disabled={isDisabled}
      accessibilityRole="button"
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      style={[
        styles.button,
        { backgroundColor: palette.bg },
        isDisabled && styles.disabled,
        style,
      ]}
      {...props}
    >
      {loading ? (
        <ActivityIndicator size="small" color={palette.text} />
      ) : (
        <Text style={[styles.label, { color: palette.text }]}>{label}</Text>
      )}
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  button: {
    width: '100%',
    height: 52,
    borderRadius: 8,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  disabled: {
    opacity: 0.6,
  },
  label: {
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: 0.6,
  },
});

import React from 'react';
import { Text, XStack } from 'tamagui';
import { colors } from '../../theme';

export interface AppBadgeProps {
  label: string;
  variant?: 'info' | 'success' | 'danger';
  icon?: React.ReactNode;
}

const BADGE_VARIANTS = {
  info: {
    bg: 'rgba(56, 189, 248, 0.14)',
    text: colors.primaryLight,
  },
  success: {
    bg: colors.badge.approved.bg,
    text: colors.badge.approved.text,
  },
  danger: {
    bg: colors.badge.rejected.bg,
    text: colors.badge.rejected.text,
  },
} as const;

export const AppBadge: React.FC<AppBadgeProps> = ({
  label,
  variant = 'info',
  icon,
}) => {
  const palette = BADGE_VARIANTS[variant];

  return (
    <XStack
      self="flex-start"
      items="center"
      gap={6}
      bg={palette.bg}
      px={10}
      py={4}
      rounded={999}
    >
      {icon}
      <Text
        color={palette.text}
        fontSize={11}
        fontWeight="700"
        textTransform="uppercase"
        letterSpacing={0.8}
      >
        {label}
      </Text>
    </XStack>
  );
};

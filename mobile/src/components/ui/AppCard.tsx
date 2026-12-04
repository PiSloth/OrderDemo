import React from 'react';
import { YStack, YStackProps } from 'tamagui';
import { colors } from '../../theme';

export interface AppCardProps extends YStackProps {
  children: React.ReactNode;
}

export const AppCard: React.FC<AppCardProps> = ({ children, ...props }) => {
  return (
    <YStack
      bg={colors.surface}
      rounded={16}
      p={24}
      borderWidth={1}
      borderColor={colors.border}
      shadowColor="#000000"
      shadowOffset={{ width: 0, height: 10 }}
      shadowOpacity={0.3}
      shadowRadius={15}
      {...props}
    >
      {children}
    </YStack>
  );
};

import React, { useState } from 'react';
import { TouchableOpacity } from 'react-native';
import { Input, InputProps, Label, Text, XStack, YStack } from 'tamagui';
import { Eye } from '@tamagui/lucide-icons-2/icons/Eye';
import { EyeOff } from '@tamagui/lucide-icons-2/icons/EyeOff';
import { lightColors } from '../../theme';

export interface AppInputProps extends InputProps {
  label?: string;
  error?: string;
  isPassword?: boolean;
  leftIcon?: React.ReactNode;
}

export const AppInput: React.FC<AppInputProps> = ({
  label,
  error,
  isPassword = false,
  leftIcon,
  ...props
}) => {
  const [hidden, setHidden] = useState(isPassword);

  return (
    <YStack gap={6} mb={14}>
      {label ? (
        <Label
          color={lightColors.textSecondary}
          fontSize={13}
          fontWeight="600"
          lineHeight={18}
        >
          {label}
        </Label>
      ) : null}

      <XStack
        items="center"
        bg={lightColors.inputBg}
        borderWidth={0}
        rounded={8}
        px={14}
        minH={52}
        gap={10}
      >
        {leftIcon}

        <Input
          flex={1}
          borderWidth={0}
          bg="transparent"
          color={lightColors.textPrimary}
          placeholderTextColor="$color10"
          fontSize={15}
          py={12}
          secureTextEntry={isPassword ? hidden : props.secureTextEntry}
          {...props}
        />

        {isPassword && (
          <TouchableOpacity
            onPress={() => setHidden((prev) => !prev)}
            activeOpacity={0.7}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            {hidden ? (
              <EyeOff size={18} color={lightColors.textMuted} />
            ) : (
              <Eye size={18} color={lightColors.textPrimary} />
            )}
          </TouchableOpacity>
        )}
      </XStack>

      {error ? (
        <Text color={lightColors.danger} fontSize={12} px={4}>
          {error}
        </Text>
      ) : null}
    </YStack>
  );
};

import React, { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Animated,
  Image,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text as RNText,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { YStack } from 'tamagui';
import { Lock } from '@tamagui/lucide-icons-2/icons/Lock';
import { Mail } from '@tamagui/lucide-icons-2/icons/Mail';
import { useAuth } from '../context/AuthContext';
import { API_BASE_URL, getApiErrorMessage } from '../services/api';
import { AppButton, AppInput } from '../components/ui';
import { lightColors } from '../theme';

const brandLogo = require('../../assets/logo.png');

export const LoginScreen: React.FC = () => {
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<{
    email?: string;
    password?: string;
  }>({});
  const [loading, setLoading] = useState(false);

  const fadeAnim = useRef(new Animated.Value(0)).current;
  const slideAnim = useRef(new Animated.Value(8)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(fadeAnim, {
        toValue: 1,
        duration: 750,
        useNativeDriver: true,
      }),
      Animated.timing(slideAnim, {
        toValue: 0,
        duration: 750,
        useNativeDriver: true,
      }),
    ]).start();
  }, [fadeAnim, slideAnim]);

  const validate = () => {
    const errors: { email?: string; password?: string } = {};
    if (!email.trim()) {
      errors.email = 'Email address is required.';
    } else if (!email.includes('@')) {
      errors.email = 'Please enter a valid email address.';
    }
    if (!password) {
      errors.password = 'Password is required.';
    }
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleLogin = async () => {
    if (!validate()) return;

    setLoading(true);
    try {
      await login(email, password);
    } catch (error) {
      const errorMessage = getApiErrorMessage(
        error,
        'Failed to log in. Please ensure Laravel API is running on your PC.'
      );
      Alert.alert(
        'Login Failed',
        `${errorMessage}\n\nTarget API: ${API_BASE_URL}/login`
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar
        barStyle="dark-content"
        backgroundColor={lightColors.background}
      />
      <KeyboardAvoidingView
        style={styles.container}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 20}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <YStack width="100%" maxW={380} self="center" gap={24}>
            {/* Top Brand Logo & Fade-In Tagline */}
            <YStack items="center" gap={10} pb={4}>
              <Image
                source={brandLogo}
                style={styles.logo}
                resizeMode="contain"
              />
              <Animated.View
                style={{
                  opacity: fadeAnim,
                  transform: [{ translateY: slideAnim }],
                }}
              >
                <RNText style={styles.tagline}>Excellent Workspace</RNText>
              </Animated.View>
            </YStack>

            {/* Minimalist Borderless Form */}
            <YStack>
              <AppInput
                placeholder="Email"
                value={email}
                onChangeText={(text) => {
                  setEmail(text);
                  if (fieldErrors.email) {
                    setFieldErrors((prev) => ({ ...prev, email: undefined }));
                  }
                }}
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                disabled={loading}
                error={fieldErrors.email}
                leftIcon={<Mail size={18} color={lightColors.textMuted} />}
              />

              <AppInput
                placeholder="Password"
                value={password}
                onChangeText={(text) => {
                  setPassword(text);
                  if (fieldErrors.password) {
                    setFieldErrors((prev) => ({
                      ...prev,
                      password: undefined,
                    }));
                  }
                }}
                isPassword
                autoCapitalize="none"
                autoCorrect={false}
                disabled={loading}
                error={fieldErrors.password}
                leftIcon={<Lock size={18} color={lightColors.textMuted} />}
              />

              <YStack mt={8}>
                <AppButton
                  label="Sign In"
                  variant="primary"
                  onPress={handleLogin}
                  loading={loading}
                />
              </YStack>
            </YStack>
          </YStack>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: lightColors.background,
  },
  container: {
    flex: 1,
    backgroundColor: lightColors.background,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'flex-start',
    paddingHorizontal: 28,
    paddingTop: 64,
    paddingBottom: 32,
  },
  logo: {
    width: 150,
    height: 120,
  },
  tagline: {
    color: lightColors.textMuted,
    fontSize: 13,
    fontWeight: '600',
    letterSpacing: 2.2,
    textTransform: 'uppercase',
  },
});

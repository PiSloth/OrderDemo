import React, { useEffect, useRef } from 'react';
import {
  Animated,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text, XStack, YStack } from 'tamagui';
import { Award } from '@tamagui/lucide-icons-2/icons/Award';
import { ChevronRight } from '@tamagui/lucide-icons-2/icons/ChevronRight';
import { X } from '@tamagui/lucide-icons-2/icons/X';
import { lightColors } from '../theme';
import { UserProfile } from '../types';

export type DrawerScreenKey = 'mySkillPerformance';

interface LeftDrawerMenuProps {
  visible: boolean;
  user: UserProfile;
  activeScreen?: string;
  onSelectScreen: (screen: DrawerScreenKey) => void;
  onClose: () => void;
}

export const LeftDrawerMenu: React.FC<LeftDrawerMenuProps> = ({
  visible,
  user,
  activeScreen,
  onSelectScreen,
  onClose,
}) => {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const drawerWidth = Math.min(290, Math.round(width * 0.78));
  const slideAnim = useRef(new Animated.Value(-drawerWidth)).current;

  useEffect(() => {
    if (visible) {
      slideAnim.setValue(-drawerWidth);
      Animated.timing(slideAnim, {
        toValue: 0,
        duration: 210,
        useNativeDriver: true,
      }).start();
    }
  }, [visible, drawerWidth, slideAnim]);

  return (
    <Modal
      visible={visible}
      transparent
      statusBarTranslucent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View style={styles.overlay}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />

        <Animated.View
          style={[
            styles.drawer,
            {
              width: drawerWidth,
              paddingTop: Math.max(insets.top + 12, 24),
              paddingBottom: Math.max(insets.bottom + 14, 20),
              transform: [{ translateX: slideAnim }],
            },
          ]}
        >
          {/* Brand Header */}
          <XStack
            items="center"
            justify="space-between"
            px={18}
            pb={16}
            borderBottomWidth={1}
            borderBottomColor="#EAE6DC"
          >
            <XStack items="center" gap={10} flex={1} pr={8}>
              <View style={styles.logoWrap}>
                <Image
                  source={require('../../assets/logo.png')}
                  style={styles.logo}
                  resizeMode="contain"
                />
              </View>
              <YStack flex={1}>
                <Text
                  color={lightColors.textPrimary}
                  fontSize={15}
                  fontWeight="800"
                  numberOfLines={1}
                >
                  Excellent Workspace
                </Text>
                <Text color="#8C857B" fontSize={11} fontWeight="600" numberOfLines={1}>
                  {user.department || user.name}
                </Text>
              </YStack>
            </XStack>

            <TouchableOpacity
              style={styles.closeBtn}
              onPress={onClose}
              activeOpacity={0.75}
            >
              <X size={16} color={lightColors.textSecondary} />
            </TouchableOpacity>
          </XStack>

          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
          >
            {/* Dedicated Modules Section (no duplicate bottom-bar links) */}
            <Text style={styles.sectionLabel}>MODULES</Text>
            <TouchableOpacity
              style={[
                styles.navItem,
                activeScreen === 'mySkillPerformance' && styles.navItemActive,
              ]}
              activeOpacity={0.75}
              onPress={() => {
                onSelectScreen('mySkillPerformance');
                onClose();
              }}
            >
              <View
                style={[
                  styles.navIconWrap,
                  activeScreen === 'mySkillPerformance' &&
                    styles.navIconWrapActive,
                ]}
              >
                <Award
                  size={18}
                  color={
                    activeScreen === 'mySkillPerformance'
                      ? '#FFFFFF'
                      : lightColors.accent
                  }
                />
              </View>
              <YStack flex={1} gap={1}>
                <Text
                  color={
                    activeScreen === 'mySkillPerformance'
                      ? '#92400E'
                      : lightColors.textPrimary
                  }
                  fontSize={13.5}
                  fontWeight="800"
                  numberOfLines={1}
                >
                  My Skill &amp; Performance
                </Text>
                <Text color="#8C857B" fontSize={11.5} numberOfLines={1}>
                  Skills, sessions &amp; assessments
                </Text>
              </YStack>
              <ChevronRight
                size={16}
                color={
                  activeScreen === 'mySkillPerformance'
                    ? lightColors.accent
                    : '#A8A29E'
                }
              />
            </TouchableOpacity>
          </ScrollView>
        </Animated.View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(28, 25, 23, 0.42)',
    flexDirection: 'row',
  },
  drawer: {
    height: '100%',
    backgroundColor: lightColors.background,
    borderRightWidth: 1,
    borderRightColor: '#E8E3D8',
    elevation: 12,
    shadowColor: '#000',
    shadowOffset: { width: 4, height: 0 },
    shadowOpacity: 0.16,
    shadowRadius: 12,
  },
  logoWrap: {
    width: 34,
    height: 34,
    borderRadius: 9,
    backgroundColor: lightColors.inputBg,
    borderWidth: 1,
    borderColor: '#E8E3D8',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 4,
  },
  logo: {
    width: '100%',
    height: '100%',
  },
  closeBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: lightColors.inputBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 14,
    paddingTop: 18,
    paddingBottom: 16,
  },
  sectionLabel: {
    fontSize: 10,
    fontWeight: '800',
    color: '#9A9389',
    letterSpacing: 0.8,
    marginBottom: 10,
    paddingHorizontal: 6,
  },
  navItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    backgroundColor: lightColors.inputBg,
    borderWidth: 1,
    borderColor: '#E8E3D8',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 11,
  },
  navItemActive: {
    backgroundColor: '#FEF3C7',
    borderColor: '#F59E0B',
  },
  navIconWrap: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#FFFDF7',
    borderWidth: 1,
    borderColor: '#EAE3D2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  navIconWrapActive: {
    backgroundColor: lightColors.accent,
    borderColor: lightColors.accent,
  },
});

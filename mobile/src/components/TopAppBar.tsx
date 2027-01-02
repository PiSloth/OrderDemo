import React, { useEffect, useState } from 'react';
import { Image, StyleSheet, TouchableOpacity, View } from 'react-native';
import { Text, XStack } from 'tamagui';
import { Award } from '@tamagui/lucide-icons-2/icons/Award';
import { Bell } from '@tamagui/lucide-icons-2/icons/Bell';
import { ClipboardCheck } from '@tamagui/lucide-icons-2/icons/ClipboardCheck';
import { Star } from '@tamagui/lucide-icons-2/icons/Star';
import { resolveMediaUrl } from '../services/api';
import { lightColors } from '../theme';
import { UserProfile } from '../types';
import { ActiveNavTab } from './FooterAppBar';

interface TopAppBarProps {
  activeTab: ActiveNavTab;
  user: UserProfile;
  onPressAvatar: () => void;
}

function getInitials(name?: string | null): string {
  if (!name) return '?';
  return (
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? '')
      .join('') || '?'
  );
}

export const TopAppBar: React.FC<TopAppBarProps> = ({
  activeTab,
  user,
  onPressAvatar,
}) => {
  const [imgFailed, setImgFailed] = useState(false);

  const photoUri = resolveMediaUrl(user.profile_photo_url);

  useEffect(() => {
    setImgFailed(false);
  }, [photoUri]);

  const showPhoto = Boolean(photoUri) && !imgFailed;

  const pageTitle =
    activeTab === 'home'
      ? 'Todo'
      : activeTab === 'taskList'
      ? 'KPI'
      : activeTab === 'mySkillPerformance'
      ? 'My Skill & Performance'
      : 'Alerts';

  const renderPageIcon = () => {
    if (activeTab === 'home') {
      return <Star size={22} color="#E5941A" fill="#E5941A" />;
    }
    if (activeTab === 'taskList') {
      return <ClipboardCheck size={22} color="#E5941A" />;
    }
    if (activeTab === 'mySkillPerformance') {
      return <Award size={22} color="#E5941A" />;
    }
    return <Bell size={22} color="#E5941A" fill="#E5941A" />;
  };

  return (
    <View style={styles.container}>
      <XStack height={54} px={20} items="center" justify="space-between">
        {/* Left: Matching Gold Page Icon + Page Title */}
        <XStack items="center" gap={8} flex={1} pr={12}>
          {renderPageIcon()}
          <Text
            color={lightColors.textPrimary}
            fontSize={activeTab === 'mySkillPerformance' ? 19 : 22}
            fontWeight="800"
            letterSpacing={-0.4}
            numberOfLines={1}
          >
            {pageTitle}
          </Text>
        </XStack>

        {/* Right: Circular User Avatar */}
        <TouchableOpacity
          style={styles.avatarBtn}
          onPress={onPressAvatar}
          activeOpacity={0.8}
          accessibilityLabel="Open profile"
        >
          {showPhoto ? (
            <Image
              source={{ uri: photoUri as string }}
              style={styles.avatarImg}
              onError={() => setImgFailed(true)}
            />
          ) : (
            <View style={styles.initialsCircle}>
              <Text
                color={lightColors.textOnPrimary}
                fontSize={13}
                fontWeight="800"
              >
                {getInitials(user.name)}
              </Text>
            </View>
          )}
        </TouchableOpacity>
      </XStack>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    backgroundColor: lightColors.background,
    borderBottomWidth: 1,
    borderBottomColor: '#EAE6DC',
  },
  avatarBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: '#E5DFD3',
    overflow: 'hidden',
    backgroundColor: lightColors.inputBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarImg: {
    width: '100%',
    height: '100%',
  },
  initialsCircle: {
    width: '100%',
    height: '100%',
    backgroundColor: lightColors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

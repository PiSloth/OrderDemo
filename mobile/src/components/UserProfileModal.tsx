import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { Text, XStack, YStack } from 'tamagui';
import { Camera } from '@tamagui/lucide-icons-2/icons/Camera';
import { Image as ImageIcon } from '@tamagui/lucide-icons-2/icons/Image';
import { LogOut } from '@tamagui/lucide-icons-2/icons/LogOut';
import { X } from '@tamagui/lucide-icons-2/icons/X';
import { authService } from '../services/authService';
import { autoSizeAndCompressPhoto } from '../services/imageCompressor';
import { getApiErrorMessage, resolveMediaUrl } from '../services/api';
import { lightColors } from '../theme';
import { UserProfile } from '../types';

interface UserProfileModalProps {
  visible: boolean;
  user: UserProfile;
  onClose: () => void;
  onUserUpdated: (user: UserProfile) => void;
  onLogout: () => void;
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

export const UserProfileModal: React.FC<UserProfileModalProps> = ({
  visible,
  user,
  onClose,
  onUserUpdated,
  onLogout,
}) => {
  const [uploading, setUploading] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);

  const photoUri = resolveMediaUrl(user.profile_photo_url);

  useEffect(() => {
    setImgFailed(false);
  }, [photoUri, visible]);

  const showPhoto = Boolean(photoUri) && !imgFailed;

  const handlePickPhoto = async (useCamera: boolean) => {
    try {
      let result: ImagePicker.ImagePickerResult;

      if (useCamera) {
        const { status } = await ImagePicker.requestCameraPermissionsAsync();
        if (status !== 'granted') {
          Alert.alert(
            'Camera Permission',
            'Camera permission is required to take a profile photo.'
          );
          return;
        }
        result = await ImagePicker.launchCameraAsync({
          allowsEditing: true,
          aspect: [1, 1],
          quality: 0.9,
        });
      } else {
        result = await ImagePicker.launchImageLibraryAsync({
          allowsEditing: true,
          aspect: [1, 1],
          quality: 0.9,
        });
      }

      if (result.canceled || !result.assets || result.assets.length === 0) {
        return;
      }

      setUploading(true);
      const compressed = await autoSizeAndCompressPhoto(result.assets[0].uri);
      const updatedUser = await authService.uploadProfilePhoto(compressed);
      onUserUpdated(updatedUser);
      Alert.alert('Updated', 'Your profile photo has been updated.');
    } catch (err) {
      Alert.alert(
        'Upload Failed',
        getApiErrorMessage(err, 'Could not update profile photo.')
      );
    } finally {
      setUploading(false);
    }
  };

  const confirmLogout = () => {
    Alert.alert('Log Out', 'Are you sure you want to log out?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Log Out',
        style: 'destructive',
        onPress: () => {
          onClose();
          onLogout();
        },
      },
    ]);
  };

  const bioRows: Array<{ label: string; value: string }> = [
    { label: 'Full Name', value: user.name },
    { label: 'Email', value: user.email },
    ...(user.position
      ? [{ label: 'Position', value: user.position }]
      : user.role
      ? [{ label: 'Role', value: user.role }]
      : []),
    ...(user.department ? [{ label: 'Department', value: user.department }] : []),
    ...(user.branch ? [{ label: 'Branch', value: user.branch }] : []),
    ...(user.location ? [{ label: 'Location', value: user.location }] : []),
    ...(user.employment_start_date
      ? [{ label: 'Joined', value: user.employment_start_date }]
      : []),
  ];

  return (
    <Modal
      visible={visible}
      transparent
      statusBarTranslucent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={styles.overlay}>
        <Pressable style={styles.backdrop} onPress={onClose} />

        <View style={styles.sheet}>
          {/* Handle */}
          <View style={styles.handleWrap}>
            <View style={styles.handle} />
          </View>

          {/* Header */}
          <XStack items="center" justify="space-between" mb={14}>
            <Text color={lightColors.textPrimary} fontSize={18} fontWeight="800">
              My Profile
            </Text>
            <TouchableOpacity
              style={styles.closeBtn}
              onPress={onClose}
              activeOpacity={0.75}
            >
              <X size={18} color={lightColors.textSecondary} />
            </TouchableOpacity>
          </XStack>

          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.body}
          >
            {/* Avatar & Change Photo Controls */}
            <YStack items="center" gap={12} mb={18}>
              <View style={styles.avatarWrap}>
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
                      fontSize={28}
                      fontWeight="800"
                    >
                      {getInitials(user.name)}
                    </Text>
                  </View>
                )}

                {uploading ? (
                  <View style={styles.uploadOverlay}>
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  </View>
                ) : null}
              </View>

              <YStack items="center" gap={2}>
                <Text
                  color={lightColors.textPrimary}
                  fontSize={17}
                  fontWeight="800"
                >
                  {user.name}
                </Text>
                <Text color="#8C857B" fontSize={12} fontWeight="600">
                  {[user.position || user.role, user.department]
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
              </YStack>

              {/* Change Photo Buttons */}
              <XStack gap={10} width="100%">
                <TouchableOpacity
                  style={styles.photoBtn}
                  onPress={() => handlePickPhoto(true)}
                  disabled={uploading}
                  activeOpacity={0.8}
                >
                  <Camera size={15} color={lightColors.primary} />
                  <Text
                    color={lightColors.textPrimary}
                    fontSize={13}
                    fontWeight="700"
                  >
                    Camera
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.photoBtn}
                  onPress={() => handlePickPhoto(false)}
                  disabled={uploading}
                  activeOpacity={0.8}
                >
                  <ImageIcon size={15} color={lightColors.primary} />
                  <Text
                    color={lightColors.textPrimary}
                    fontSize={13}
                    fontWeight="700"
                  >
                    Change Photo
                  </Text>
                </TouchableOpacity>
              </XStack>
            </YStack>

            {/* Read-Only Bio Card */}
            <YStack
              bg={lightColors.inputBg}
              rounded={14}
              px={14}
              py={6}
              borderWidth={1}
              borderColor="#E8E3D8"
              mb={18}
            >
              {bioRows.map((row, idx) => (
                <XStack
                  key={row.label}
                  items="center"
                  justify="space-between"
                  py={10}
                  borderTopWidth={idx === 0 ? 0 : 1}
                  borderTopColor="#E5E0D5"
                  gap={12}
                >
                  <Text color="#8C857B" fontSize={12} fontWeight="600">
                    {row.label}
                  </Text>
                  <Text
                    color={lightColors.textPrimary}
                    fontSize={13}
                    fontWeight="700"
                    flex={1}
                    text="right"
                    numberOfLines={1}
                  >
                    {row.value}
                  </Text>
                </XStack>
              ))}
            </YStack>

            {/* Log Out Button */}
            <TouchableOpacity
              style={styles.logoutBtn}
              onPress={confirmLogout}
              disabled={uploading}
              activeOpacity={0.85}
            >
              <LogOut size={16} color="#BE123C" />
              <Text color="#BE123C" fontSize={14} fontWeight="800">
                Log Out
              </Text>
            </TouchableOpacity>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(28, 25, 23, 0.45)',
    justifyContent: 'flex-end',
  },
  backdrop: {
    flex: 1,
  },
  sheet: {
    backgroundColor: lightColors.background,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingBottom: 26,
    maxHeight: '84%',
  },
  handleWrap: {
    alignItems: 'center',
    paddingTop: 10,
    paddingBottom: 8,
  },
  handle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#D6D0C4',
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: lightColors.inputBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    paddingBottom: 6,
  },
  avatarWrap: {
    width: 88,
    height: 88,
    borderRadius: 44,
    borderWidth: 2,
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
  uploadOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(28, 25, 23, 0.5)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E5DFD3',
    borderRadius: 10,
    paddingVertical: 10,
  },
  logoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#FFF1F2',
    borderWidth: 1,
    borderColor: '#FECDD3',
    borderRadius: 12,
    paddingVertical: 14,
  },
});

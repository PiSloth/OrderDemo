import React, { useState } from 'react';
import {
  Dimensions,
  Image,
  Modal,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { Text, XStack, YStack } from 'tamagui';
import { Camera } from '@tamagui/lucide-icons-2/icons/Camera';
import { ChevronLeft } from '@tamagui/lucide-icons-2/icons/ChevronLeft';
import { ChevronRight } from '@tamagui/lucide-icons-2/icons/ChevronRight';
import { X } from '@tamagui/lucide-icons-2/icons/X';
import { resolveMediaUrl } from '../../services/api';
import { TodoEvidenceImage } from '../../types';

interface EvidenceImageStripProps {
  images?: TodoEvidenceImage[];
}

const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = Dimensions.get('window');

export function EvidenceImageStrip({ images }: EvidenceImageStripProps) {
  const [previewIndex, setPreviewIndex] = useState<number | null>(null);

  if (!images || images.length === 0) {
    return null;
  }

  const activeImage =
    previewIndex !== null && images[previewIndex] ? images[previewIndex] : null;

  return (
    <YStack gap={6} pt={2}>
      <XStack items="center" gap={5}>
        <Camera size={12} color="#8C857B" />
        <Text color="#8C857B" fontSize={11} fontWeight="600">
          KPI Evidence ({images.length})
        </Text>
      </XStack>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.stripContent}
      >
        {images.map((img, idx) => {
          const uri = resolveMediaUrl(img.image_url);
          if (!uri) {
            return null;
          }
          return (
            <TouchableOpacity
              key={`${img.id}-${idx}`}
              style={styles.thumbWrap}
              onPress={() => setPreviewIndex(idx)}
              activeOpacity={0.85}
            >
              <Image source={{ uri }} style={styles.thumbImage} resizeMode="cover" />
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      <Modal
        visible={activeImage !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setPreviewIndex(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalHeader}>
            <Text color="#FAF8F2" fontSize={13} fontWeight="700">
              {previewIndex !== null ? `${previewIndex + 1} / ${images.length}` : ''}
              {activeImage?.title ? ` · ${activeImage.title}` : ''}
            </Text>
            <TouchableOpacity
              style={styles.closeBtn}
              onPress={() => setPreviewIndex(null)}
              activeOpacity={0.8}
            >
              <X size={20} color="#FAF8F2" />
            </TouchableOpacity>
          </View>

          {activeImage ? (
            <Image
              source={{ uri: resolveMediaUrl(activeImage.image_url) ?? undefined }}
              style={styles.fullImage}
              resizeMode="contain"
            />
          ) : null}

          {images.length > 1 && previewIndex !== null ? (
            <XStack items="center" justify="center" gap={20} pb={36}>
              <TouchableOpacity
                style={[
                  styles.navBtn,
                  previewIndex === 0 && styles.navBtnDisabled,
                ]}
                onPress={() => setPreviewIndex((i) => (i !== null && i > 0 ? i - 1 : i))}
                disabled={previewIndex === 0}
                activeOpacity={0.8}
              >
                <ChevronLeft size={20} color="#FAF8F2" />
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.navBtn,
                  previewIndex >= images.length - 1 && styles.navBtnDisabled,
                ]}
                onPress={() =>
                  setPreviewIndex((i) =>
                    i !== null && i < images.length - 1 ? i + 1 : i
                  )
                }
                disabled={previewIndex >= images.length - 1}
                activeOpacity={0.8}
              >
                <ChevronRight size={20} color="#FAF8F2" />
              </TouchableOpacity>
            </XStack>
          ) : null}
        </View>
      </Modal>
    </YStack>
  );
}

const styles = StyleSheet.create({
  stripContent: {
    gap: 8,
    paddingVertical: 2,
  },
  thumbWrap: {
    width: 64,
    height: 64,
    borderRadius: 10,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#E5E0D5',
    backgroundColor: '#F1EEE6',
  },
  thumbImage: {
    width: '100%',
    height: '100%',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(18, 16, 14, 0.94)',
    justifyContent: 'space-between',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 48,
    paddingHorizontal: 18,
    paddingBottom: 12,
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  fullImage: {
    width: SCREEN_WIDTH,
    height: SCREEN_HEIGHT * 0.68,
    alignSelf: 'center',
  },
  navBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  navBtnDisabled: {
    opacity: 0.35,
  },
});

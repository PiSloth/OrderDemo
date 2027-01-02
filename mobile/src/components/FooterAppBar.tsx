import React from 'react';
import {
  StyleSheet,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { Text, XStack, YStack } from 'tamagui';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Menu } from '@tamagui/lucide-icons-2/icons/Menu';
import { CheckSquare } from '@tamagui/lucide-icons-2/icons/CheckSquare';
import { ClipboardList } from '@tamagui/lucide-icons-2/icons/ClipboardList';
import { Plus } from '@tamagui/lucide-icons-2/icons/Plus';
import { Bell } from '@tamagui/lucide-icons-2/icons/Bell';
import { lightColors } from '../theme';

export type FooterTab = 'home' | 'taskList' | 'notifications';
export type ActiveNavTab = FooterTab | 'mySkillPerformance';

interface FooterAppBarProps {
  activeTab: ActiveNavTab;
  homeDueCount?: number;
  kpiDueCount?: number;
  unreadCount: number;
  onOpenMenu: () => void;
  onSelectTab: (tab: FooterTab) => void;
  onQuickAdd: () => void;
}

const ACTIVE_COLOR = lightColors.accent;
const INACTIVE_COLOR = '#8C857B';
const FAB_SIZE = 56;
const BAR_BASE_HEIGHT = 60;

export const FooterAppBar: React.FC<FooterAppBarProps> = ({
  activeTab,
  homeDueCount = 0,
  kpiDueCount = 0,
  unreadCount,
  onOpenMenu,
  onSelectTab,
  onQuickAdd,
}) => {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();

  const bottomPad = Math.max(insets.bottom, 8);
  const totalHeight = BAR_BASE_HEIGHT + bottomPad;
  const cx = width / 2;

  // Exact concentric circular notch + tangent corner fillets so the border is
  // strictly parallel (uniform 7px gap) to the circular FAB at every angle.
  const topY = 1;
  const fabRadius = FAB_SIZE / 2; // 28
  const gap = 7;
  const notchRadius = fabRadius + gap; // 35
  const filletRadius = 10;
  const fabCenterY = topY + 2; // 3 -> fab top = -25
  const fabTop = fabCenterY - fabRadius;

  const centerDist = notchRadius + filletRadius; // 45
  const dy = topY + filletRadius - fabCenterY; // 8
  const dx = Math.sqrt(centerDist * centerDist - dy * dy);
  const ratio = notchRadius / centerDist;

  const leftStartX = cx - dx;
  const leftTanX = cx - dx * ratio;
  const tanY = fabCenterY + dy * ratio;
  const rightTanX = cx + dx * ratio;
  const rightEndX = cx + dx;

  const topStrokePath = [
    `M 0 ${topY}`,
    `L ${leftStartX.toFixed(2)} ${topY}`,
    `A ${filletRadius} ${filletRadius} 0 0 1 ${leftTanX.toFixed(2)} ${tanY.toFixed(2)}`,
    `A ${notchRadius} ${notchRadius} 0 0 0 ${rightTanX.toFixed(2)} ${tanY.toFixed(2)}`,
    `A ${filletRadius} ${filletRadius} 0 0 1 ${rightEndX.toFixed(2)} ${topY}`,
    `L ${width} ${topY}`,
  ].join(' ');

  const fillPath = `${topStrokePath} L ${width} ${totalHeight} L 0 ${totalHeight} Z`;

  return (
    <View style={[styles.outer, { height: totalHeight }]}>
      {/* Curved Notched White Bar Background */}
      <Svg
        width={width}
        height={totalHeight}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      >
        <Path d={fillPath} fill="#FFFFFF" />
        <Path
          d={topStrokePath}
          fill="none"
          stroke="#E8E3D8"
          strokeWidth={1.2}
        />
      </Svg>

      {/* Floating Circular (+) FAB nestled inside the concentric notch */}
      <TouchableOpacity
        style={[
          styles.fab,
          { left: cx - FAB_SIZE / 2, top: fabTop },
        ]}
        onPress={onQuickAdd}
        activeOpacity={0.85}
      >
        <Plus size={26} color={lightColors.textOnPrimary} />
      </TouchableOpacity>

      {/* 4 Clean Flat Tabs: Menu, Todo | (+) | KPI, Alerts */}
      <XStack
        flex={1}
        items="center"
        justify="space-between"
        pb={bottomPad}
        pt={8}
        px={6}
      >
        {/* 1. Left Drawer Menu */}
        <TouchableOpacity
          style={styles.tabButton}
          onPress={onOpenMenu}
          activeOpacity={0.7}
          accessibilityLabel="Open menu"
        >
          <YStack items="center" gap={3}>
            <View style={styles.iconWrap}>
              <Menu
                size={22}
                color={
                  activeTab === 'mySkillPerformance'
                    ? ACTIVE_COLOR
                    : INACTIVE_COLOR
                }
              />
            </View>
            <Text
              fontSize={11}
              fontWeight={activeTab === 'mySkillPerformance' ? '700' : '500'}
              color={
                activeTab === 'mySkillPerformance'
                  ? ACTIVE_COLOR
                  : INACTIVE_COLOR
              }
            >
              Menu
            </Text>
          </YStack>
        </TouchableOpacity>

        {/* 2. Todo */}
        <TouchableOpacity
          style={styles.tabButton}
          onPress={() => onSelectTab('home')}
          activeOpacity={0.7}
        >
          <YStack items="center" gap={3}>
            <View style={styles.iconWrap}>
              <CheckSquare
                size={22}
                color={activeTab === 'home' ? ACTIVE_COLOR : INACTIVE_COLOR}
              />
              {homeDueCount > 0 ? (
                <View style={styles.badge}>
                  <Text color="#FFFFFF" fontSize={9} fontWeight="800">
                    {homeDueCount > 9 ? '9+' : homeDueCount}
                  </Text>
                </View>
              ) : null}
            </View>
            <Text
              fontSize={11}
              fontWeight={activeTab === 'home' ? '700' : '500'}
              color={activeTab === 'home' ? ACTIVE_COLOR : INACTIVE_COLOR}
            >
              Todo
            </Text>
          </YStack>
        </TouchableOpacity>

        {/* Center Cradle Spacer */}
        <View style={styles.notchSpacer} />

        {/* 3. KPI */}
        <TouchableOpacity
          style={styles.tabButton}
          onPress={() => onSelectTab('taskList')}
          activeOpacity={0.7}
        >
          <YStack items="center" gap={3}>
            <View style={styles.iconWrap}>
              <ClipboardList
                size={22}
                color={activeTab === 'taskList' ? ACTIVE_COLOR : INACTIVE_COLOR}
              />
              {kpiDueCount > 0 ? (
                <View style={styles.badge}>
                  <Text color="#FFFFFF" fontSize={9} fontWeight="800">
                    {kpiDueCount > 9 ? '9+' : kpiDueCount}
                  </Text>
                </View>
              ) : null}
            </View>
            <Text
              fontSize={11}
              fontWeight={activeTab === 'taskList' ? '700' : '500'}
              color={activeTab === 'taskList' ? ACTIVE_COLOR : INACTIVE_COLOR}
            >
              KPI
            </Text>
          </YStack>
        </TouchableOpacity>

        {/* 4. Alerts (far right) */}
        <TouchableOpacity
          style={styles.tabButton}
          onPress={() => onSelectTab('notifications')}
          activeOpacity={0.7}
        >
          <YStack items="center" gap={3}>
            <View style={styles.iconWrap}>
              <Bell
                size={22}
                color={
                  activeTab === 'notifications' ? ACTIVE_COLOR : INACTIVE_COLOR
                }
              />
              {unreadCount > 0 ? (
                <View style={styles.badge}>
                  <Text color="#FFFFFF" fontSize={9} fontWeight="800">
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </Text>
                </View>
              ) : null}
            </View>
            <Text
              fontSize={11}
              fontWeight={activeTab === 'notifications' ? '700' : '500'}
              color={
                activeTab === 'notifications' ? ACTIVE_COLOR : INACTIVE_COLOR
              }
            >
              Alerts
            </Text>
          </YStack>
        </TouchableOpacity>
      </XStack>
    </View>
  );
};

const styles = StyleSheet.create({
  outer: {
    position: 'relative',
    backgroundColor: 'transparent',
    overflow: 'visible',
  },
  fab: {
    position: 'absolute',
    width: FAB_SIZE,
    height: FAB_SIZE,
    borderRadius: FAB_SIZE / 2,
    backgroundColor: lightColors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
    elevation: 8,
    shadowColor: '#1C1917',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.22,
    shadowRadius: 8,
  },
  notchSpacer: {
    width: 78,
  },
  tabButton: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 2,
  },
  iconWrap: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: {
    position: 'absolute',
    top: -4,
    right: -8,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: '#DC2626',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
});

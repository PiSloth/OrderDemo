import React from 'react';
import { StyleSheet, View, Text } from 'react-native';
import { colors, radius } from '../theme';
import { TaskStatus } from '../types';

interface StatusBadgeProps {
  status: TaskStatus | string;
}

function getBadgeConfig(status: string) {
  switch (status) {
    case 'approved':
      return { label: 'Approved', ...colors.badge.approved };
    case 'pending_approval':
    case 'submitted':
      return { label: 'Pending Approval', ...colors.badge.pendingApproval };
    case 'rejected':
      return { label: 'Rejected', ...colors.badge.rejected };
    default:
      return { label: 'Action Required', ...colors.badge.actionRequired };
  }
}

export const StatusBadge: React.FC<StatusBadgeProps> = ({ status }) => {
  const badge = getBadgeConfig(status);

  return (
    <View style={[styles.badge, { backgroundColor: badge.bg }]}>
      <Text style={[styles.badgeText, { color: badge.text }]}>
        {badge.label}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.sm,
  },
  badgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
});

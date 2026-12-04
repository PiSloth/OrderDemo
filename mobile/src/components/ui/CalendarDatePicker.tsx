import React, { useEffect, useMemo, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { Text, XStack, YStack } from 'tamagui';
import { Calendar } from '@tamagui/lucide-icons-2/icons/Calendar';
import { ChevronDown } from '@tamagui/lucide-icons-2/icons/ChevronDown';
import { ChevronLeft } from '@tamagui/lucide-icons-2/icons/ChevronLeft';
import { ChevronRight } from '@tamagui/lucide-icons-2/icons/ChevronRight';
import { Clock } from '@tamagui/lucide-icons-2/icons/Clock';
import { X } from '@tamagui/lucide-icons-2/icons/X';
import { lightColors } from '../../theme';

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'] as const;

const TIME_SLOTS = [
  { label: '9:00 AM', hour: 9, minute: 0 },
  { label: '10:00 AM', hour: 10, minute: 0 },
  { label: '12:00 PM', hour: 12, minute: 0 },
  { label: '2:00 PM', hour: 14, minute: 0 },
  { label: '4:00 PM', hour: 16, minute: 0 },
  { label: '5:30 PM', hour: 17, minute: 30 },
] as const;

interface CalendarDatePickerProps {
  value: Date;
  onChange: (nextDate: Date) => void;
  defaultOpen?: boolean;
  openSignal?: number;
}

function isSameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function formatTime(d: Date): string {
  return d.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });
}

export const CalendarDatePicker: React.FC<CalendarDatePickerProps> = ({
  value,
  onChange,
  defaultOpen = false,
  openSignal,
}) => {
  const [open, setOpen] = useState(defaultOpen);
  const [viewYear, setViewYear] = useState(value.getFullYear());
  const [viewMonth, setViewMonth] = useState(value.getMonth());

  useEffect(() => {
    if (openSignal && openSignal > 0) {
      setViewYear(value.getFullYear());
      setViewMonth(value.getMonth());
      setOpen(true);
    }
  }, [openSignal]);

  const today = useMemo(() => new Date(), []);

  const monthLabel = useMemo(() => {
    return new Date(viewYear, viewMonth, 1).toLocaleDateString('en-US', {
      month: 'long',
      year: 'numeric',
    });
  }, [viewYear, viewMonth]);

  const selectedLabel = useMemo(() => {
    const dateStr = value.toLocaleDateString('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
    return `${dateStr} · ${formatTime(value)}`;
  }, [value]);

  // Build 7-column calendar cells for the active month
  const calendarDays = useMemo(() => {
    const firstDayOfWeek = new Date(viewYear, viewMonth, 1).getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();

    const cells: Array<Date | null> = [];
    for (let i = 0; i < firstDayOfWeek; i++) {
      cells.push(null);
    }
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push(new Date(viewYear, viewMonth, d));
    }
    while (cells.length % 7 !== 0) {
      cells.push(null);
    }
    return cells;
  }, [viewYear, viewMonth]);

  const openPopout = () => {
    setViewYear(value.getFullYear());
    setViewMonth(value.getMonth());
    setOpen(true);
  };

  const goPrevMonth = () => {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const goNextMonth = () => {
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const handleSelectDay = (day: Date) => {
    const next = new Date(value);
    next.setFullYear(day.getFullYear(), day.getMonth(), day.getDate());
    onChange(next);
  };

  const adjustMinutes = (delta: number) => {
    const next = new Date(value);
    next.setMinutes(next.getMinutes() + delta);
    onChange(next);
  };

  const selectTimeSlot = (hour: number, minute: number) => {
    const next = new Date(value);
    next.setHours(hour, minute, 0, 0);
    onChange(next);
  };

  return (
    <>
      {/* Date & Time Select Input Trigger */}
      <TouchableOpacity
        style={[styles.trigger, open && styles.triggerOpen]}
        onPress={openPopout}
        activeOpacity={0.8}
      >
        <XStack items="center" gap={8} flex={1}>
          <Calendar size={16} color={lightColors.accent} />
          <Text
            color={lightColors.textPrimary}
            fontSize={14}
            fontWeight="700"
            numberOfLines={1}
          >
            {selectedLabel}
          </Text>
        </XStack>
        <ChevronDown size={18} color={lightColors.textMuted} />
      </TouchableOpacity>

      {/* Pop-out Date & Time Picker Dialog */}
      <Modal
        visible={open}
        transparent
        statusBarTranslucent
        animationType="fade"
        onRequestClose={() => setOpen(false)}
      >
        <View style={styles.popoutOverlay}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setOpen(false)}
          />

          <YStack style={styles.popoutCard} gap={12}>
            {/* Pop-out Header */}
            <XStack items="center" justify="space-between">
              <XStack items="center" gap={6}>
                <Calendar size={16} color={lightColors.accent} />
                <Text color={lightColors.textPrimary} fontSize={15} fontWeight="800">
                  Due Date & Time
                </Text>
              </XStack>
              <TouchableOpacity
                style={styles.closeBtn}
                onPress={() => setOpen(false)}
                activeOpacity={0.75}
              >
                <X size={16} color={lightColors.textSecondary} />
              </TouchableOpacity>
            </XStack>

            {/* Month Navigation */}
            <XStack items="center" justify="space-between">
              <TouchableOpacity
                style={styles.navBtn}
                onPress={goPrevMonth}
                activeOpacity={0.75}
              >
                <ChevronLeft size={16} color={lightColors.textPrimary} />
              </TouchableOpacity>

              <Text color={lightColors.textPrimary} fontSize={14} fontWeight="800">
                {monthLabel}
              </Text>

              <TouchableOpacity
                style={styles.navBtn}
                onPress={goNextMonth}
                activeOpacity={0.75}
              >
                <ChevronRight size={16} color={lightColors.textPrimary} />
              </TouchableOpacity>
            </XStack>

            {/* Weekday Labels */}
            <View style={styles.weekRow}>
              {WEEKDAYS.map((wd) => (
                <View key={wd} style={styles.cell}>
                  <Text
                    color={lightColors.textMuted}
                    fontSize={11}
                    fontWeight="700"
                  >
                    {wd}
                  </Text>
                </View>
              ))}
            </View>

            {/* Days Grid */}
            <View style={styles.grid}>
              {calendarDays.map((day, idx) => {
                if (!day) {
                  return <View key={`empty-${idx}`} style={styles.cell} />;
                }

                const selected = isSameDay(day, value);
                const isToday = isSameDay(day, today);

                return (
                  <View key={day.toISOString()} style={styles.cell}>
                    <TouchableOpacity
                      style={[
                        styles.dayCircle,
                        isToday && !selected && styles.dayToday,
                        selected && styles.daySelected,
                      ]}
                      onPress={() => handleSelectDay(day)}
                      activeOpacity={0.8}
                    >
                      <Text
                        fontSize={13}
                        fontWeight={selected || isToday ? '800' : '500'}
                        color={
                          selected
                            ? lightColors.textOnPrimary
                            : isToday
                            ? lightColors.accent
                            : lightColors.textPrimary
                        }
                      >
                        {day.getDate()}
                      </Text>
                    </TouchableOpacity>
                  </View>
                );
              })}
            </View>

            {/* Time Selector inside Pop-out */}
            <YStack
              pt={10}
              borderTopWidth={1}
              borderTopColor="#EFECE4"
              gap={8}
            >
              <XStack items="center" justify="space-between">
                <XStack items="center" gap={6}>
                  <Clock size={14} color={lightColors.accent} />
                  <Text color={lightColors.textPrimary} fontSize={14} fontWeight="800">
                    {formatTime(value)}
                  </Text>
                </XStack>

                <XStack gap={6}>
                  <TouchableOpacity
                    style={styles.stepperBtn}
                    onPress={() => adjustMinutes(-30)}
                    activeOpacity={0.8}
                  >
                    <Text color={lightColors.textPrimary} fontSize={12} fontWeight="700">
                      -30m
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.stepperBtn}
                    onPress={() => adjustMinutes(30)}
                    activeOpacity={0.8}
                  >
                    <Text color={lightColors.textPrimary} fontSize={12} fontWeight="700">
                      +30m
                    </Text>
                  </TouchableOpacity>
                </XStack>
              </XStack>

              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.timeSlotRow}
              >
                {TIME_SLOTS.map((slot) => {
                  const active =
                    value.getHours() === slot.hour &&
                    value.getMinutes() === slot.minute;
                  return (
                    <TouchableOpacity
                      key={slot.label}
                      style={[
                        styles.timeChip,
                        active && styles.timeChipActive,
                      ]}
                      onPress={() => selectTimeSlot(slot.hour, slot.minute)}
                      activeOpacity={0.8}
                    >
                      <Text
                        fontSize={11}
                        fontWeight="700"
                        color={
                          active
                            ? lightColors.textOnPrimary
                            : lightColors.textSecondary
                        }
                      >
                        {slot.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            </YStack>

            {/* Footer Actions */}
            <XStack
              items="center"
              justify="space-between"
              pt={10}
              borderTopWidth={1}
              borderTopColor="#EFECE4"
            >
              <TouchableOpacity
                style={styles.todayBtn}
                onPress={() => {
                  setViewYear(today.getFullYear());
                  setViewMonth(today.getMonth());
                  handleSelectDay(today);
                }}
                activeOpacity={0.8}
              >
                <Text color={lightColors.accent} fontSize={12} fontWeight="700">
                  Today
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.doneBtn}
                onPress={() => setOpen(false)}
                activeOpacity={0.85}
              >
                <Text color={lightColors.textOnPrimary} fontSize={13} fontWeight="700">
                  Done
                </Text>
              </TouchableOpacity>
            </XStack>
          </YStack>
        </View>
      </Modal>
    </>
  );
};

const styles = StyleSheet.create({
  trigger: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E8E3D8',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  triggerOpen: {
    borderColor: lightColors.primary,
  },
  popoutOverlay: {
    flex: 1,
    backgroundColor: 'rgba(28, 25, 23, 0.5)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  popoutCard: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: lightColors.background,
    borderWidth: 1,
    borderColor: '#E8E3D8',
    borderRadius: 18,
    padding: 16,
    elevation: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.18,
    shadowRadius: 14,
  },
  closeBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: lightColors.inputBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  navBtn: {
    width: 32,
    height: 32,
    borderRadius: 8,
    backgroundColor: lightColors.inputBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  weekRow: {
    flexDirection: 'row',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  cell: {
    width: '14.2857%',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 2,
  },
  dayCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayToday: {
    borderWidth: 1.5,
    borderColor: lightColors.accent,
    backgroundColor: '#FEF3C7',
  },
  daySelected: {
    backgroundColor: lightColors.primary,
  },
  stepperBtn: {
    backgroundColor: lightColors.inputBg,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
  },
  timeSlotRow: {
    gap: 6,
  },
  timeChip: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 8,
    backgroundColor: lightColors.inputBg,
  },
  timeChipActive: {
    backgroundColor: lightColors.primary,
  },
  todayBtn: {
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
  },
  doneBtn: {
    backgroundColor: lightColors.primary,
    paddingHorizontal: 18,
    paddingVertical: 8,
    borderRadius: 8,
  },
});

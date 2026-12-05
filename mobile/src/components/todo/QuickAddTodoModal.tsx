import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Text, XStack, YStack } from 'tamagui';
import { Check } from '@tamagui/lucide-icons-2/icons/Check';
import { ChevronDown } from '@tamagui/lucide-icons-2/icons/ChevronDown';
import { ChevronUp } from '@tamagui/lucide-icons-2/icons/ChevronUp';
import { Clock } from '@tamagui/lucide-icons-2/icons/Clock';
import { Search } from '@tamagui/lucide-icons-2/icons/Search';
import { X } from '@tamagui/lucide-icons-2/icons/X';
import { AppButton, CalendarDatePicker } from '../ui';
import { lightColors } from '../../theme';
import { TodoDashboardOptions } from '../../types';
import { CreateQuickTodoPayload } from '../../services/todoDashboardService';
import { getApiErrorMessage } from '../../services/api';

interface QuickAddTodoModalProps {
  visible: boolean;
  options: TodoDashboardOptions;
  onClose: () => void;
  onSubmit: (payload: CreateQuickTodoPayload) => Promise<unknown>;
}

type StepNumber = 1 | 2 | 3 | 4;

const STEPS: readonly { num: StepNumber; label: string }[] = [
  { num: 1, label: 'Dept' },
  { num: 2, label: 'User' },
  { num: 3, label: 'Category' },
  { num: 4, label: 'Task' },
];

function getPriorityDotColor(level: string): string {
  const v = level.toLowerCase();
  if (v.includes('crit') || v.includes('urgent')) return '#E11D48';
  if (v.includes('high')) return '#EA580C';
  if (v.includes('low')) return '#78716C';
  return '#0284C7';
}

function formatDateSql(d: Date): string {
  const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:00`;
}

function formatDateDisplay(d: Date): string {
  return d.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

function formatTimeDisplay(d: Date): string {
  return d.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });
}

function createDefaultManualDate(): Date {
  const d = new Date();
  d.setHours(17, 0, 0, 0);
  if (d.getTime() <= Date.now()) {
    d.setDate(d.getDate() + 1);
  }
  return d;
}

export const QuickAddTodoModal: React.FC<QuickAddTodoModalProps> = ({
  visible,
  options,
  onClose,
  onSubmit,
}) => {
  const [step, setStep] = useState<StepNumber>(1);
  const [departmentId, setDepartmentId] = useState<number | null>(null);
  const [departmentSearch, setDepartmentSearch] = useState('');
  const [assignedUserId, setAssignedUserId] = useState<number | null>(null);
  const [assigneeChosen, setAssigneeChosen] = useState(false);
  const [userSearch, setUserSearch] = useState('');
  const [categoryId, setCategoryId] = useState<number | null>(null);
  const [categoryDropdownOpen, setCategoryDropdownOpen] = useState(false);
  const [categorySearch, setCategorySearch] = useState('');
  const [dueTimeId, setDueTimeId] = useState<number | null>(null);
  const [useManualDueDate, setUseManualDueDate] = useState(false);
  const [manualDueDate, setManualDueDate] = useState<Date>(() =>
    createDefaultManualDate()
  );
  const [datePickerOpenSignal, setDatePickerOpenSignal] = useState(0);
  const [branchId, setBranchId] = useState<number | null>(
    options.user_branch_id ?? options.branches[0]?.id ?? null
  );
  const [taskInput, setTaskInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [keyboardVisible, setKeyboardVisible] = useState(false);

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSub = Keyboard.addListener(showEvent, () => setKeyboardVisible(true));
    const hideSub = Keyboard.addListener(hideEvent, () => setKeyboardVisible(false));
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  // Sync default branch when options load
  useEffect(() => {
    if (!branchId && (options.user_branch_id || options.branches[0]?.id)) {
      setBranchId(options.user_branch_id ?? options.branches[0]?.id ?? null);
    }
  }, [options, branchId]);

  const resetAll = () => {
    setStep(1);
    setDepartmentId(null);
    setDepartmentSearch('');
    setAssignedUserId(null);
    setAssigneeChosen(false);
    setUserSearch('');
    setCategoryId(null);
    setCategoryDropdownOpen(false);
    setCategorySearch('');
    setDueTimeId(null);
    setUseManualDueDate(false);
    setManualDueDate(createDefaultManualDate());
    setDatePickerOpenSignal(0);
    setBranchId(options.user_branch_id ?? options.branches[0]?.id ?? null);
    setTaskInput('');
  };

  const handleClose = () => {
    resetAll();
    onClose();
  };

  const selectedDepartment = useMemo(
    () => options.departments.find((d) => d.id === departmentId) || null,
    [options.departments, departmentId]
  );

  const filteredDepartments = useMemo(() => {
    const q = departmentSearch.trim().toLowerCase();
    if (!q) return options.departments;
    return options.departments.filter((d) => d.name.toLowerCase().includes(q));
  }, [options.departments, departmentSearch]);

  const selectedAssignee = useMemo(
    () => options.users.find((u) => u.id === assignedUserId) || null,
    [options.users, assignedUserId]
  );

  const filteredCategories = useMemo(() => {
    if (!departmentId) return options.categories;
    const byDept = options.categories.filter(
      (c) => c.department_id === departmentId
    );
    return byDept.length > 0 ? byDept : options.categories;
  }, [options.categories, departmentId]);

  const searchedCategories = useMemo(() => {
    const q = categorySearch.trim().toLowerCase();
    if (!q) return filteredCategories;
    return filteredCategories.filter((c) => c.name.toLowerCase().includes(q));
  }, [filteredCategories, categorySearch]);

  const selectedCategory = useMemo(
    () => filteredCategories.find((c) => c.id === categoryId) || null,
    [filteredCategories, categoryId]
  );

  const filteredDueTimes = useMemo(() => {
    if (!categoryId) return [];
    return options.due_times.filter((dt) => dt.todo_category_id === categoryId);
  }, [options.due_times, categoryId]);

  const selectedDueTime = useMemo(
    () => options.due_times.find((dt) => dt.id === dueTimeId) || null,
    [options.due_times, dueTimeId]
  );

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    const list = options.users.filter((u) =>
      q ? u.name.toLowerCase().includes(q) : true
    );
    // Prioritize users in the selected department first
    if (departmentId) {
      return [...list].sort((a, b) => {
        const aMatch = a.department_id === departmentId ? 0 : 1;
        const bMatch = b.department_id === departmentId ? 0 : 1;
        return aMatch - bMatch;
      });
    }
    return list;
  }, [options.users, userSearch, departmentId]);

  const handlePickDepartment = (deptId: number) => {
    setDepartmentId(deptId);
    // Reset category & dueTime when department changes
    setCategoryId(null);
    setCategoryDropdownOpen(false);
    setCategorySearch('');
    setDueTimeId(null);
    setStep(2);
  };

  const handlePickAssignee = (userId: number | null) => {
    setAssignedUserId(userId);
    setAssigneeChosen(true);
    setStep(3);
  };

  const handlePickCategory = (catId: number) => {
    setCategoryId(catId);
    setCategoryDropdownOpen(false);
    setCategorySearch('');
    const matchingDueTimes = options.due_times.filter(
      (dt) => dt.todo_category_id === catId
    );
    setDueTimeId(matchingDueTimes[0]?.id ?? null);
  };

  const handleSave = async () => {
    if (!taskInput.trim()) {
      Alert.alert('Input Required', 'Please describe what happened.');
      return;
    }

    setSaving(true);
    try {
      await onSubmit({
        task: taskInput.trim(),
        requested_by_branch_id: branchId,
        requested_by_department_id: departmentId,
        todo_due_time_id: dueTimeId,
        todo_priority_id: selectedDueTime?.todo_priority_id ?? null,
        assigned_user_id: assignedUserId,
        due_date: useManualDueDate ? formatDateSql(manualDueDate) : undefined,
        estimated_minutes:
          !useManualDueDate && selectedDueTime?.duration
            ? Math.round(selectedDueTime.duration * 60)
            : null,
      });
      resetAll();
      onClose();
    } catch (err) {
      Alert.alert(
        'Error',
        getApiErrorMessage(err, 'Could not create task. Please try again.')
      );
    } finally {
      setSaving(false);
    }
  };

  const hasShowcaseItems =
    Boolean(selectedDepartment) ||
    assigneeChosen ||
    Boolean(selectedCategory) ||
    Boolean(selectedDueTime);

  return (
    <Modal
      visible={visible}
      transparent
      statusBarTranslucent
      animationType="slide"
      onRequestClose={handleClose}
    >
      <KeyboardAvoidingView
        style={styles.overlay}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <Pressable
          style={styles.backdrop}
          onPress={() => {
            Keyboard.dismiss();
            handleClose();
          }}
        />

        <Pressable
          style={[styles.sheet, keyboardVisible && styles.sheetKeyboard]}
          onPress={Keyboard.dismiss}
        >
          {/* Drag Handle */}
          <View style={styles.handleWrap}>
            <View style={styles.handle} />
          </View>

          {/* Header */}
          <XStack items="center" justify="space-between" mb={10}>
            <YStack gap={1}>
              <Text color={lightColors.textPrimary} fontSize={17} fontWeight="800">
                Create New Task
              </Text>
              {!keyboardVisible ? (
                <Text color={lightColors.textMuted} fontSize={12}>
                  Step {step} of 4 ·{' '}
                  {step === 1
                    ? 'Assign Department'
                    : step === 2
                    ? 'Select Target User'
                    : step === 3
                    ? 'Category & Due Time'
                    : 'Task Details'}
                </Text>
              ) : null}
            </YStack>

            <TouchableOpacity
              style={styles.closeBtn}
              onPress={handleClose}
              activeOpacity={0.75}
            >
              <X size={18} color={lightColors.textSecondary} />
            </TouchableOpacity>
          </XStack>

          {/* 4-Step Progress Stepper */}
          <XStack items="center" justify="space-between" mb={10} px={2}>
            {STEPS.map((s, idx) => {
              const isCompleted = step > s.num;
              const isActive = step === s.num;
              const canJump =
                s.num === 1 ||
                (s.num === 2 && departmentId !== null) ||
                (s.num === 3 && departmentId !== null && assigneeChosen) ||
                (s.num === 4 &&
                  departmentId !== null &&
                  assigneeChosen &&
                  categoryId !== null);

              return (
                <React.Fragment key={s.num}>
                  <TouchableOpacity
                    style={styles.stepItem}
                    disabled={!canJump}
                    onPress={() => setStep(s.num)}
                    activeOpacity={0.75}
                  >
                    <View
                      style={[
                        styles.stepCircle,
                        isActive && styles.stepCircleActive,
                        isCompleted && styles.stepCircleDone,
                      ]}
                    >
                      {isCompleted ? (
                        <Check size={12} color={lightColors.textOnPrimary} />
                      ) : (
                        <Text
                          fontSize={11}
                          fontWeight="800"
                          color={
                            isActive
                              ? lightColors.textOnPrimary
                              : lightColors.textMuted
                          }
                        >
                          {s.num}
                        </Text>
                      )}
                    </View>
                    <Text
                      fontSize={10}
                      fontWeight={isActive || isCompleted ? '700' : '500'}
                      color={
                        isActive || isCompleted
                          ? lightColors.textPrimary
                          : lightColors.textMuted
                      }
                    >
                      {s.label}
                    </Text>
                  </TouchableOpacity>

                  {idx < STEPS.length - 1 ? (
                    <View
                      style={[
                        styles.stepLine,
                        step > s.num && styles.stepLineDone,
                      ]}
                    />
                  ) : null}
                </React.Fragment>
              );
            })}
          </XStack>

          {/* Minimalist 1-Row Slidable Selected-Values Strip: Department -> Category -> SLA -> Assign To */}
          {hasShowcaseItems ? (
            <View style={styles.showcaseWrap}>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.showcaseRow}
              >
                {selectedDepartment ? (
                  <TouchableOpacity
                    style={styles.showcaseChip}
                    onPress={() => setStep(1)}
                    activeOpacity={0.75}
                  >
                    <Text color={lightColors.textPrimary} fontSize={12} fontWeight="700">
                      {selectedDepartment.name.replace(/^(dep(t|artment)?\.?\s*)/i, '')}
                    </Text>
                  </TouchableOpacity>
                ) : null}

                {selectedCategory ? (
                  <TouchableOpacity
                    style={styles.showcaseChip}
                    onPress={() => setStep(3)}
                    activeOpacity={0.75}
                  >
                    <Text color={lightColors.textPrimary} fontSize={12} fontWeight="700">
                      {selectedCategory.name}
                    </Text>
                  </TouchableOpacity>
                ) : null}

                {useManualDueDate || selectedDueTime ? (
                  <TouchableOpacity
                    style={styles.showcaseChip}
                    onPress={() => setStep(3)}
                    activeOpacity={0.75}
                  >
                    <Text color={lightColors.accent} fontSize={12} fontWeight="700">
                      {useManualDueDate
                        ? `${formatDateDisplay(manualDueDate)}, ${formatTimeDisplay(manualDueDate)}`
                        : selectedDueTime?.label}
                    </Text>
                  </TouchableOpacity>
                ) : null}

                {assigneeChosen ? (
                  <TouchableOpacity
                    style={styles.showcaseChip}
                    onPress={() => setStep(2)}
                    activeOpacity={0.75}
                  >
                    <Text color={lightColors.textPrimary} fontSize={12} fontWeight="700">
                      {selectedAssignee ? selectedAssignee.name : 'Myself'}
                    </Text>
                  </TouchableOpacity>
                ) : null}
              </ScrollView>
            </View>
          ) : null}

          {/* Pinned Search Bar for Step 1 (Department) & Step 2 (Assignee) */}
          {step === 1 ? (
            <XStack
              items="center"
              bg={lightColors.inputBg}
              rounded={8}
              px={12}
              minH={42}
              gap={8}
              mb={10}
            >
              <Search size={16} color={lightColors.textMuted} />
              <TextInput
                style={styles.searchInput}
                placeholder="Search department..."
                placeholderTextColor={lightColors.placeholder}
                value={departmentSearch}
                onChangeText={setDepartmentSearch}
              />
              {departmentSearch.length > 0 ? (
                <TouchableOpacity
                  onPress={() => setDepartmentSearch('')}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <X size={15} color={lightColors.textMuted} />
                </TouchableOpacity>
              ) : null}
            </XStack>
          ) : null}

          {step === 2 ? (
            <XStack
              items="center"
              bg={lightColors.inputBg}
              rounded={8}
              px={12}
              minH={42}
              gap={8}
              mb={10}
            >
              <Search size={16} color={lightColors.textMuted} />
              <TextInput
                style={styles.searchInput}
                placeholder="Search target user by name..."
                placeholderTextColor={lightColors.placeholder}
                value={userSearch}
                onChangeText={setUserSearch}
              />
              {userSearch.length > 0 ? (
                <TouchableOpacity
                  onPress={() => setUserSearch('')}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <X size={15} color={lightColors.textMuted} />
                </TouchableOpacity>
              ) : null}
            </XStack>
          ) : null}

          {/* Step Body */}
          <ScrollView
            style={styles.bodyScroll}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            contentContainerStyle={styles.bodyContent}
          >
            {/* STEP 1: Assign Department */}
            {step === 1 ? (
              <YStack gap={7}>
                {filteredDepartments.length === 0 ? (
                  <Text color={lightColors.textMuted} fontSize={13} py={8}>
                    No departments match &quot;{departmentSearch}&quot;.
                  </Text>
                ) : (
                  filteredDepartments.map((dept) => {
                    const active = departmentId === dept.id;
                    return (
                      <TouchableOpacity
                        key={dept.id}
                        style={[
                          styles.optionRow,
                          active && styles.optionRowActive,
                        ]}
                        onPress={() => handlePickDepartment(dept.id)}
                        activeOpacity={0.8}
                      >
                        <Text
                          fontSize={14}
                          fontWeight="600"
                          color={
                            active
                              ? lightColors.textOnPrimary
                              : lightColors.textPrimary
                          }
                        >
                          {dept.name}
                        </Text>
                        {active ? (
                          <Check size={16} color={lightColors.textOnPrimary} />
                        ) : null}
                      </TouchableOpacity>
                    );
                  })
                )}
              </YStack>
            ) : null}

            {/* STEP 2: Target User List */}
            {step === 2 ? (
              <YStack gap={7}>
                {userSearch.trim().length === 0 ? (
                  <TouchableOpacity
                    style={[
                      styles.userRow,
                      assigneeChosen &&
                        assignedUserId === null &&
                        styles.optionRowActive,
                    ]}
                    onPress={() => handlePickAssignee(null)}
                    activeOpacity={0.8}
                  >
                    <XStack items="center" gap={10} flex={1}>
                      <View
                        style={[
                          styles.avatarCircle,
                          assigneeChosen &&
                            assignedUserId === null &&
                            styles.avatarCircleActive,
                        ]}
                      >
                        <Text
                          fontSize={11}
                          fontWeight="800"
                          color={
                            assigneeChosen && assignedUserId === null
                              ? lightColors.primary
                              : lightColors.textSecondary
                          }
                        >
                          ME
                        </Text>
                      </View>
                      <Text
                        fontSize={14}
                        fontWeight="700"
                        color={
                          assigneeChosen && assignedUserId === null
                            ? lightColors.textOnPrimary
                            : lightColors.textPrimary
                        }
                      >
                        Myself
                      </Text>
                    </XStack>
                    <View
                      style={[
                        styles.youTag,
                        assigneeChosen &&
                          assignedUserId === null &&
                          styles.youTagActive,
                      ]}
                    >
                      <Text
                        color={
                          assigneeChosen && assignedUserId === null
                            ? lightColors.textOnPrimary
                            : lightColors.textMuted
                        }
                        fontSize={10}
                        fontWeight="700"
                      >
                        Own Dashboard
                      </Text>
                    </View>
                  </TouchableOpacity>
                ) : null}

                {filteredUsers.length === 0 ? (
                  <Text color={lightColors.textMuted} fontSize={13} py={8}>
                    No users match &quot;{userSearch}&quot;.
                  </Text>
                ) : (
                  filteredUsers.map((u) => {
                    const active = assigneeChosen && assignedUserId === u.id;
                    const sameDept = u.department_id === departmentId;
                    const initials = u.name
                      .trim()
                      .split(/\s+/)
                      .slice(0, 2)
                      .map((part) => part[0]?.toUpperCase() ?? '')
                      .join('');
                    return (
                      <TouchableOpacity
                        key={u.id}
                        style={[
                          styles.userRow,
                          active && styles.optionRowActive,
                        ]}
                        onPress={() => handlePickAssignee(u.id)}
                        activeOpacity={0.8}
                      >
                        <XStack items="center" gap={10} flex={1}>
                          <View
                            style={[
                              styles.avatarCircle,
                              active && styles.avatarCircleActive,
                            ]}
                          >
                            <Text
                              fontSize={11}
                              fontWeight="700"
                              color={
                                active
                                  ? lightColors.primary
                                  : lightColors.textSecondary
                              }
                            >
                              {initials || '?'}
                            </Text>
                          </View>
                          <Text
                            fontSize={14}
                            fontWeight="600"
                            color={
                              active
                                ? lightColors.textOnPrimary
                                : lightColors.textPrimary
                            }
                            numberOfLines={1}
                            flex={1}
                          >
                            {u.name}
                          </Text>
                        </XStack>
                        {sameDept ? (
                          <View style={styles.deptTag}>
                            <Text
                              color={lightColors.accent}
                              fontSize={10}
                              fontWeight="700"
                            >
                              Same Dept
                            </Text>
                          </View>
                        ) : null}
                        {active ? (
                          <Check size={15} color={lightColors.textOnPrimary} />
                        ) : null}
                      </TouchableOpacity>
                    );
                  })
                )}
              </YStack>
            ) : null}

            {/* STEP 3: Todo Category (Dropdown) & Due Time */}
            {step === 3 ? (
              <YStack gap={16}>
                <YStack gap={8}>
                  <Text
                    color={lightColors.textMuted}
                    fontSize={11}
                    fontWeight="700"
                    textTransform="uppercase"
                    letterSpacing={0.6}
                  >
                    Todo Category
                  </Text>

                  {/* Dropdown Trigger */}
                  <TouchableOpacity
                    style={[
                      styles.dropdownTrigger,
                      categoryDropdownOpen && styles.dropdownTriggerOpen,
                    ]}
                    onPress={() => setCategoryDropdownOpen((prev) => !prev)}
                    activeOpacity={0.8}
                  >
                    <Text
                      fontSize={14}
                      fontWeight={selectedCategory ? '700' : '500'}
                      color={
                        selectedCategory
                          ? lightColors.textPrimary
                          : lightColors.placeholder
                      }
                      numberOfLines={1}
                      flex={1}
                    >
                      {selectedCategory
                        ? selectedCategory.name
                        : 'Select todo category...'}
                    </Text>
                    {categoryDropdownOpen ? (
                      <ChevronUp size={18} color={lightColors.textMuted} />
                    ) : (
                      <ChevronDown size={18} color={lightColors.textMuted} />
                    )}
                  </TouchableOpacity>

                  {/* Dropdown List Panel */}
                  {categoryDropdownOpen ? (
                    <YStack style={styles.dropdownPanel} gap={6}>
                      <XStack
                        items="center"
                        bg={lightColors.inputBg}
                        rounded={8}
                        px={10}
                        minH={38}
                        gap={6}
                      >
                        <Search size={14} color={lightColors.textMuted} />
                        <TextInput
                          style={styles.dropdownSearchInput}
                          placeholder="Search category..."
                          placeholderTextColor={lightColors.placeholder}
                          value={categorySearch}
                          onChangeText={setCategorySearch}
                        />
                      </XStack>

                      <ScrollView
                        nestedScrollEnabled
                        style={styles.dropdownScroll}
                        keyboardShouldPersistTaps="handled"
                      >
                        {searchedCategories.length === 0 ? (
                          <Text
                            color={lightColors.textMuted}
                            fontSize={12}
                            py={10}
                            px={6}
                          >
                            No categories found.
                          </Text>
                        ) : (
                          searchedCategories.map((c, idx) => {
                            const active = categoryId === c.id;
                            return (
                              <TouchableOpacity
                                key={c.id}
                                style={[
                                  styles.dropdownOption,
                                  idx > 0 && styles.dropdownOptionDivider,
                                  active && styles.dropdownOptionActive,
                                ]}
                                onPress={() => handlePickCategory(c.id)}
                                activeOpacity={0.8}
                              >
                                <Text
                                  fontSize={13}
                                  fontWeight={active ? '700' : '500'}
                                  color={
                                    active
                                      ? lightColors.textOnPrimary
                                      : lightColors.textPrimary
                                  }
                                  flex={1}
                                >
                                  {c.name}
                                </Text>
                                {active ? (
                                  <Check
                                    size={15}
                                    color={lightColors.textOnPrimary}
                                  />
                                ) : null}
                              </TouchableOpacity>
                            );
                          })
                        )}
                      </ScrollView>
                    </YStack>
                  ) : null}
                </YStack>

                {categoryId ? (
                  <YStack gap={10}>
                    <XStack items="center" justify="space-between">
                      <XStack items="center" gap={5}>
                        <Clock size={12} color={lightColors.textMuted} />
                        <Text color={lightColors.textMuted} fontSize={11} fontWeight="700" textTransform="uppercase" letterSpacing={0.6}>
                          Due Time / SLA
                        </Text>
                      </XStack>

                      {/* Auto SLA vs Manual Date Toggle */}
                      <XStack bg={lightColors.inputBg} rounded={8} p={2} gap={2}>
                        <TouchableOpacity
                          style={[
                            styles.modeChip,
                            !useManualDueDate && styles.modeChipActive,
                          ]}
                          onPress={() => setUseManualDueDate(false)}
                          activeOpacity={0.8}
                        >
                          <Text
                            fontSize={11}
                            fontWeight="700"
                            color={
                              !useManualDueDate
                                ? lightColors.textOnPrimary
                                : lightColors.textSecondary
                            }
                          >
                            Auto SLA
                          </Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                          style={[
                            styles.modeChip,
                            useManualDueDate && styles.modeChipActive,
                          ]}
                          onPress={() => {
                            setUseManualDueDate(true);
                            setDatePickerOpenSignal((n) => n + 1);
                          }}
                          activeOpacity={0.8}
                        >
                          <Text
                            fontSize={11}
                            fontWeight="700"
                            color={
                              useManualDueDate
                                ? lightColors.textOnPrimary
                                : lightColors.textSecondary
                            }
                          >
                            Manual Date
                          </Text>
                        </TouchableOpacity>
                      </XStack>
                    </XStack>

                    {/* Auto SLA Options (hidden when Manual Date is active) */}
                    {!useManualDueDate && filteredDueTimes.length > 0 ? (
                      <YStack gap={8}>
                        {filteredDueTimes.map((dt) => {
                          const active = dueTimeId === dt.id;
                          const dotColor = getPriorityDotColor(
                            dt.priority_level
                          );
                          return (
                            <TouchableOpacity
                              key={dt.id}
                              style={[
                                styles.optionRow,
                                active && styles.optionRowActive,
                              ]}
                              onPress={() => setDueTimeId(dt.id)}
                              activeOpacity={0.8}
                            >
                              <XStack items="center" gap={8}>
                                <View
                                  style={[
                                    styles.dot,
                                    {
                                      backgroundColor: active
                                        ? lightColors.textOnPrimary
                                        : dotColor,
                                    },
                                  ]}
                                />
                                <Text
                                  fontSize={14}
                                  fontWeight="700"
                                  color={
                                    active
                                      ? lightColors.textOnPrimary
                                      : lightColors.textPrimary
                                  }
                                >
                                  {dt.label}
                                </Text>
                              </XStack>

                              {dt.generate_kpi_instance ? (
                                <View style={styles.kpiMini}>
                                  <Text color={lightColors.accent} fontSize={10} fontWeight="800">
                                    KPI
                                  </Text>
                                </View>
                              ) : null}
                            </TouchableOpacity>
                          );
                        })}
                      </YStack>
                    ) : null}

                    {/* Manual Date & Time Picker (Pop-out Dialog, skips office-hour SLA calculation) */}
                    {useManualDueDate ? (
                      <YStack gap={6}>
                        <CalendarDatePicker
                          value={manualDueDate}
                          onChange={setManualDueDate}
                          openSignal={datePickerOpenSignal}
                        />
                        <Text color="#8C857B" fontSize={11}>
                          Fixed due date &amp; time (no office-hours SLA calculation).
                        </Text>
                      </YStack>
                    ) : null}
                  </YStack>
                ) : null}
              </YStack>
            ) : null}

            {/* STEP 4: What Happened & Branch */}
            {step === 4 ? (
              <YStack gap={14}>
                <YStack gap={6}>
                  <Text
                    color={lightColors.textMuted}
                    fontSize={11}
                    fontWeight="700"
                    textTransform="uppercase"
                    letterSpacing={0.6}
                  >
                    What happened?
                  </Text>
                  <TextInput
                    style={styles.whatHappenedInput}
                    placeholder="Describe what happened..."
                    placeholderTextColor={lightColors.placeholder}
                    value={taskInput}
                    onChangeText={setTaskInput}
                    multiline
                    numberOfLines={4}
                    autoFocus
                  />
                </YStack>

                {options.branches.length > 0 ? (
                  <YStack gap={6}>
                    <Text color={lightColors.textMuted} fontSize={11} fontWeight="700" textTransform="uppercase" letterSpacing={0.6}>
                      Branch
                    </Text>
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={styles.chipRow}
                    >
                      {options.branches.map((b) => {
                        const active = branchId === b.id;
                        return (
                          <TouchableOpacity
                            key={b.id}
                            style={[styles.chip, active && styles.chipActive]}
                            onPress={() => setBranchId(b.id)}
                            activeOpacity={0.8}
                          >
                            <Text
                              fontSize={12}
                              fontWeight="700"
                              color={
                                active
                                  ? lightColors.textOnPrimary
                                  : lightColors.textSecondary
                              }
                            >
                              {b.name}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </ScrollView>
                  </YStack>
                ) : null}
              </YStack>
            ) : null}
          </ScrollView>

          {/* Step Footer Navigation */}
          <XStack
            pt={12}
            borderTopWidth={1}
            borderTopColor="#E8E3D8"
            gap={10}
            items="center"
          >
            {step > 1 ? (
              <TouchableOpacity
                style={styles.backBtn}
                onPress={() => setStep((s) => (s - 1) as StepNumber)}
                activeOpacity={0.8}
              >
                <Text color={lightColors.textSecondary} fontSize={14} fontWeight="700">
                  Back
                </Text>
              </TouchableOpacity>
            ) : null}

            <View style={{ flex: 1 }}>
              {step === 3 ? (
                <AppButton
                  label="Continue"
                  variant="primary"
                  disabled={!categoryId}
                  onPress={() => setStep(4)}
                />
              ) : step === 4 ? (
                <AppButton
                  label="Create Task"
                  variant="primary"
                  loading={saving}
                  onPress={handleSave}
                />
              ) : (
                <AppButton
                  label="Next"
                  variant="primary"
                  disabled={
                    (step === 1 && !departmentId) ||
                    (step === 2 && !assigneeChosen)
                  }
                  onPress={() => setStep((s) => (s + 1) as StepNumber)}
                />
              )}
            </View>
          </XStack>
        </Pressable>
      </KeyboardAvoidingView>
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
    paddingBottom: 20,
    height: '82%',
  },
  sheetKeyboard: {
    height: '95%',
    paddingBottom: 12,
  },
  bodyScroll: {
    flex: 1,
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
  stepItem: {
    alignItems: 'center',
    gap: 4,
  },
  stepCircle: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: lightColors.inputBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepCircleActive: {
    backgroundColor: lightColors.primary,
  },
  stepCircleDone: {
    backgroundColor: lightColors.primary,
  },
  stepLine: {
    flex: 1,
    height: 2,
    backgroundColor: '#E8E3D8',
    marginHorizontal: 6,
    marginBottom: 14,
  },
  stepLineDone: {
    backgroundColor: lightColors.primary,
  },
  showcaseWrap: {
    marginBottom: 10,
  },
  showcaseRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 2,
  },
  showcaseChip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E8E3D8',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  bodyContent: {
    paddingBottom: 12,
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E8E3D8',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  userRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E8E3D8',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    gap: 8,
  },
  avatarCircle: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: lightColors.inputBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarCircleActive: {
    backgroundColor: lightColors.textOnPrimary,
  },
  youTag: {
    backgroundColor: lightColors.inputBg,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  youTagActive: {
    backgroundColor: 'rgba(242, 201, 125, 0.18)',
  },
  optionRowActive: {
    backgroundColor: lightColors.primary,
    borderColor: lightColors.primary,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    color: lightColors.textPrimary,
    paddingVertical: 6,
  },
  deptTag: {
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  chipRow: {
    gap: 6,
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: lightColors.inputBg,
  },
  chipActive: {
    backgroundColor: lightColors.primary,
  },
  modeChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
  },
  modeChipActive: {
    backgroundColor: lightColors.primary,
  },
  stepperBtn: {
    backgroundColor: lightColors.inputBg,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
  },
  dropdownTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E8E3D8',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 13,
    gap: 8,
  },
  dropdownTriggerOpen: {
    borderColor: lightColors.primary,
  },
  dropdownPanel: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E8E3D8',
    borderRadius: 10,
    padding: 8,
  },
  dropdownSearchInput: {
    flex: 1,
    fontSize: 13,
    color: lightColors.textPrimary,
    paddingVertical: 4,
  },
  dropdownScroll: {
    maxHeight: 190,
  },
  dropdownOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 10,
    paddingVertical: 11,
    borderRadius: 7,
  },
  dropdownOptionDivider: {
    borderTopWidth: 1,
    borderTopColor: '#F5F2EB',
  },
  dropdownOptionActive: {
    backgroundColor: lightColors.primary,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  kpiMini: {
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 5,
  },
  whatHappenedInput: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E8E3D8',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    color: lightColors.textPrimary,
    textAlignVertical: 'top',
    minHeight: 110,
  },
  backBtn: {
    height: 52,
    paddingHorizontal: 18,
    borderRadius: 8,
    backgroundColor: lightColors.inputBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

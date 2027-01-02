export type TaskStatus =
  | 'pending'
  | 'pending_approval'
  | 'waiting_first_approval'
  | 'waiting_final_approval'
  | 'submitted'
  | 'approved'
  | 'passed'
  | 'rejected'
  | 'failed_late'
  | 'failed_missed'
  | 'cancelled';

export type TaskTabKey =
  | 'must_do'
  | 'all'
  | 'daily'
  | 'weekly'
  | 'monthly'
  | 'on_demand'
  | 'waiting';

export type MustDoSubFilter = 'all' | 'overdue' | 'rejected' | 'due_today';

export interface UserProfile {
  id: number;
  name: string;
  email: string;
  role: string;
  department?: string | null;
  position?: string | null;
  branch?: string | null;
  location?: string | null;
  employment_start_date?: string | null;
  profile_photo_url?: string | null;
}

export interface MonthOption {
  value: string;
  label: string;
}

export interface MustDoSummary {
  total: number;
  overdue: number;
  rejected: number;
  due_today: number;
  waiting: number;
}

export interface TaskTemplateEvidenceField {
  id: number;
  field_name: string;
  field_label: string;
  field_type: 'text' | 'number' | 'photo' | 'select' | 'checkbox';
  is_required: boolean;
  options?: string[];
}

export interface TaskTemplate {
  id: number;
  title: string;
  description?: string | null;
  guideline?: string | null;
  frequency?: string | null;
  requires_images: boolean;
  requires_table?: boolean;
  min_images?: number;
  max_images?: number | null;
  image_remark_required: boolean;
  group_name?: string;
  evidence_fields?: TaskTemplateEvidenceField[];
}

export interface TaskSubmissionImage {
  id: number;
  image_url?: string;
  image_path?: string;
  file_size_bytes?: number;
  original_name?: string;
  title?: string;
  created_at: string;
}

export interface TaskSubmission {
  id: number;
  submitted_at: string;
  status: 'submitted' | 'pending_approval' | 'approved' | 'rejected';
  remark?: string;
  employee_remark?: string;
  evidence_data?: string;
  is_late: boolean;
  images?: TaskSubmissionImage[];
}

export interface TaskInstance {
  id: number;
  title?: string;
  period_type?: string;
  category?: 'daily' | 'weekly' | 'monthly' | 'on_demand' | 'waiting';
  status: TaskStatus;
  task_date?: string | null;
  period_start?: string | null;
  period_end?: string | null;
  due_at?: string | null;
  due_label?: string;
  submission_window_label?: string;
  window_closed?: boolean;
  is_overdue?: boolean;
  is_rejected?: boolean;
  is_due_today?: boolean;
  is_waiting_approval?: boolean;
  is_submitted_today?: boolean;
  is_must_do?: boolean;
  is_on_demand?: boolean;
  todo_closed?: boolean;
  todo_task_text?: string | null;
  submissions_count?: number;
  submitted_at?: string;
  required_image_count?: number | null;
  failure_reason?: string | null;
  latest_rejection_reason?: string | null;
  can_submit?: boolean;
  can_direct_submit_no_evidence?: boolean;
  can_resubmit_overdue?: boolean;
  template?: TaskTemplate | null;
  approvers?: {
    first?: string | null;
    final?: string | null;
  };
  latest_submission?: TaskSubmission;
}

export interface KpiPaginationMeta {
  current_page: number;
  per_page: number;
  total: number;
  last_page: number;
  has_more: boolean;
}

export interface KpiGroupProgressDetail {
  group_name: string;
  passed: number;
  total: number;
  percentage: number;
  passes_rule?: boolean;
}

export interface KpiTemplateProgressDetail {
  template_title: string;
  group_name: string;
  passed: number;
  total: number;
  percentage: number;
}

export interface KpiProgressBucket {
  passed: number;
  total: number;
  groups?: KpiGroupProgressDetail[];
  templates?: KpiTemplateProgressDetail[];
}

export interface KpiMonthlyProgress {
  month_label: string;
  passed_groups: number;
  total_groups: number;
  passed_percentage: number;
  groups?: KpiGroupProgressDetail[];
  daily: KpiProgressBucket;
  weekly: KpiProgressBucket;
  monthly: KpiProgressBucket;
}

export interface KpiTasksResponse {
  selected_month: string;
  month_options: MonthOption[];
  can_modify: boolean;
  data: TaskInstance[];
  must_do_summary: MustDoSummary;
  monthly_progress?: KpiMonthlyProgress | null;
  pagination?: KpiPaginationMeta | null;
}

export interface KpiApprovalImage {
  id: number;
  image_url?: string | null;
  image_path?: string | null;
  title?: string | null;
  remark?: string | null;
  created_at?: string | null;
}

export interface KpiApprovalItem {
  step_id: number;
  step_order: number;
  role_label: string;
  submission_id: number;
  task_instance_id: number;
  title: string;
  description?: string | null;
  group_name: string;
  period_type: string;
  submitter_user_id?: number | null;
  submitter_name: string;
  employee_remark?: string | null;
  is_late: boolean;
  submitted_at?: string | null;
  submitted_label: string;
  due_label: string;
  images: KpiApprovalImage[];
}

export interface KpiApprovalEmployee {
  id: number;
  name: string;
  count: number;
}

export interface KpiApprovalsResponse {
  data: KpiApprovalItem[];
  count: number;
  total_all?: number;
  employees?: KpiApprovalEmployee[];
  month?: string;
  pagination?: KpiPaginationMeta | null;
}

export type AlertCategory =
  | 'pending_request'
  | 'approved_back'
  | 'comment'
  | 'closed_by_other'
  | 'other';

export interface TodoEvidenceImage {
  id: number;
  image_url: string;
  title?: string | null;
}

export interface TaskNotificationItem {
  id: number;
  alert_key?: string;
  is_virtual?: boolean;
  type: string;
  alert_category?: AlertCategory;
  title: string;
  message: string;
  request_message?: string | null;
  read: boolean;
  created_at: string;
  todo_list_id?: number | null;
  task_title?: string | null;
  task_comment_id?: number | null;
  actor_name?: string | null;
  action_status?: string | null;
  can_respond?: boolean;
  evidence_images?: TodoEvidenceImage[];
  data?: Record<string, unknown>;
}

export interface NotificationListResponse {
  notifications: TaskNotificationItem[];
  unread_count: number;
  current_page: number;
  last_page: number;
  retention_days?: number;
}

export interface LoginResponse {
  message: string;
  token: string;
  user: UserProfile;
}

export type TodoPriorityLevel = 'critical' | 'high' | 'medium' | 'low';

export interface TodoPriorityOption {
  id: number;
  level: string;
  rank: number;
  color_code?: string | null;
}

export interface TodoBranchOption {
  id: number;
  name: string;
}

export interface TodoDepartmentOption {
  id: number;
  name: string;
}

export interface TodoCategoryOption {
  id: number;
  name: string;
  department_id?: number | null;
}

export interface TodoDueTimeOption {
  id: number;
  todo_category_id: number;
  todo_priority_id: number;
  department_id?: number | null;
  category_name: string;
  priority_level: string;
  duration: number;
  description?: string | null;
  generate_kpi_instance: boolean;
  label: string;
}

export interface TodoUserOption {
  id: number;
  name: string;
  department_id?: number | null;
  branch_id?: number | null;
}

export interface TodoStatusOption {
  id: number;
  status: string;
  color_code?: string | null;
}

export interface TodoOverview {
  greeting: string;
  user_name: string;
  date_label: string;
  timezone: string;
  remaining: number;
  completed_today: number;
  overdue: number;
  due_today: number;
  total_today: number;
  completion_percentage: number;
  status_label: string;
}

export interface TodoTaskItem {
  id: number;
  title: string;
  description?: string | null;
  status: string;
  is_completed: boolean;
  closed_at?: string | null;
  priority: string;
  priority_level: TodoPriorityLevel;
  priority_rank: number;
  priority_id?: number | null;
  category_name: string;
  department_name?: string | null;
  branch_name?: string | null;
  due_time_id?: number | null;
  due_time_hours?: number | null;
  comments_count?: number;
  has_kpi_link?: boolean;
  kpi_task_instance_id?: number | null;
  kpi_template_title?: string | null;
  requires_images?: boolean;
  required_image_count?: number;
  image_remark_required?: boolean;
  has_pending_close_request?: boolean;
  has_pending_due_date_request?: boolean;
  can_direct_close?: boolean;
  due_date?: string | null;
  due_label: string;
  is_overdue: boolean;
  is_due_today: boolean;
  days_overdue: number;
  days_remaining: number;
  estimated_minutes?: number | null;
  actual_minutes?: number | null;
  is_blocked: boolean;
  blocked_reason?: string | null;
  assignee_name?: string | null;
  requester_name?: string | null;
}

export interface TodoCommentItem {
  id: number;
  comment: string;
  comment_type: 'normal' | 'action_step' | string;
  action_status?: 'pending' | 'accepted' | 'rejected' | null;
  action_data?: {
    type?: string;
    new_due_date?: string;
    original_due_date?: string;
    new_status_name?: string;
    reason?: string;
    [key: string]: unknown;
  } | null;
  user_id?: number | null;
  user_name: string;
  is_mine: boolean;
  created_at?: string | null;
  created_at_label: string;
}

export interface TodoUpcomingBuckets {
  tomorrow: TodoTaskItem[];
  next_3_days: TodoTaskItem[];
  next_7_days: TodoTaskItem[];
  later: TodoTaskItem[];
  counts: {
    tomorrow: number;
    next_3_days: number;
    next_7_days: number;
    later: number;
    total: number;
  };
}

export interface TodoDashboardOptions {
  branches: TodoBranchOption[];
  departments: TodoDepartmentOption[];
  categories: TodoCategoryOption[];
  priorities: TodoPriorityOption[];
  statuses: TodoStatusOption[];
  due_times: TodoDueTimeOption[];
  users: TodoUserOption[];
  user_branch_id?: number | null;
  user_department_id?: number | null;
}

export interface TodoApprovalNeededItem {
  comment_id: number;
  todo_list_id: number;
  task_title: string;
  request_type: string;
  request_label: string;
  request_message: string;
  requested_by_name: string;
  department_name?: string | null;
  new_due_date?: string | null;
  created_at_label: string;
  evidence_images?: TodoEvidenceImage[];
}

export type TodoScope = 'personal' | 'department';

export interface TodoDashboardPayload {
  scope?: TodoScope;
  overview: TodoOverview;
  approval_needed?: TodoApprovalNeededItem[];
  attention_required: TodoTaskItem[];
  today_tasks: TodoTaskItem[];
  upcoming: TodoUpcomingBuckets;
  options: TodoDashboardOptions;
}

export type SkillLevelTone =
  | 'amber'
  | 'emerald'
  | 'sky'
  | 'violet'
  | 'rose'
  | 'slate';

export interface SkillEmployeeProfile {
  name: string;
  department: string;
  office_position: string;
}

export interface SkillSummary {
  total_skills: number;
  certified_skills: number;
  mastery_skills: number;
  pending_tasks: number;
  completion_rate: number;
  overall_level: string;
  overall_description: string;
  overall_tone: SkillLevelTone;
}

export interface SkillLevelDistributionItem {
  key: string;
  label: string;
  count: number;
  color: string;
}

export interface SkillCategoryBreakdownItem {
  category: string;
  total: number;
  certified: number;
  pending: number;
  rate: number;
}

export interface SkillCompetencyItem {
  assignment_id: number;
  training_id: number;
  test_id?: number | null;
  code: string;
  title: string;
  category: string;
  level_key: string;
  level_label: string;
  level_color: string;
  is_certified: boolean;
  assignment_status: string;
  completed_at?: string | null;
  due_date?: string | null;
  self_result_expired: boolean;
  self_result_expires_at?: string | null;
  score?: number | null;
}

export interface SkillSessionSlot {
  id: string;
  date?: string | null;
  time?: string | null;
  trainer_name?: string | null;
  status?: string | null;
  notes?: string | null;
}

export interface UpcomingTrainingSessionItem {
  id: number;
  session_code?: string | null;
  title?: string | null;
  status: string;
  schedule_state: 'ongoing' | 'upcoming';
  channel?: 'online' | 'ground' | null;
  start_date?: string | null;
  end_date?: string | null;
  scheduled_at?: string | null;
  duration_days: number;
  session_dates?: string[];
  meeting_link?: string | null;
  venue?: string | null;
  place_label?: string | null;
  trainer_name?: string | null;
  invite_token?: string | null;
  invitation_path?: string | null;
  approved_at?: string | null;
  schedule_slots: SkillSessionSlot[];
  training?: {
    id: number;
    code: string;
    title: string;
    category_name?: string | null;
    passing_score?: number | null;
  } | null;
  my_attendance_status?: string | null;
  training_assignment_id?: number | null;
}

export interface NeedToTakeTaskItem {
  id: number;
  session_id?: number | null;
  training_code: string;
  training_title: string;
  category_name?: string | null;
  assignment_type: string;
  is_test_only: boolean;
  status: string;
  display_status_key: string;
  display_status_label: string;
  due_date?: string | null;
  passing_score: number;
  session_date?: string | null;
  session_invite_token?: string | null;
  session_invitation_path?: string | null;
  session_summary?: Partial<UpcomingTrainingSessionItem> & {
    is_approved?: boolean;
  } | null;
  has_test: boolean;
  test_id?: number | null;
  is_pending_grading: boolean;
  is_failed_final: boolean;
  is_absent: boolean;
  is_test_unlocked: boolean;
  has_previous_attempt: boolean;
  take_test_path?: string | null;
}

export interface ActionQueueItem {
  key: string;
  item_kind: 'session_and_test' | 'test_only' | 'session_only';
  has_upcoming_session: boolean;
  has_test_task: boolean;
  session?: (Partial<UpcomingTrainingSessionItem> & {
    is_approved?: boolean;
  }) | null;
  task?: NeedToTakeTaskItem | null;
}

export interface TrainingInvitationDetail {
  session_code?: string | null;
  title?: string | null;
  status: string;
  schedule_state?: string | null;
  channel?: 'online' | 'ground' | null;
  start_date?: string | null;
  end_date?: string | null;
  scheduled_at?: string | null;
  duration_days: number;
  session_dates?: string[];
  meeting_link?: string | null;
  venue?: string | null;
  place?: {
    id: number;
    name: string;
    full_label?: string | null;
    branch_name?: string | null;
    location_name?: string | null;
  } | null;
  trainer?: {
    name: string;
  } | null;
  parent_session?: {
    session_code: string;
    title?: string | null;
  } | null;
  schedule_slots: SkillSessionSlot[];
  training?: {
    code: string;
    title: string;
    description?: string | null;
    category_name?: string | null;
    duration_days?: number | null;
    passing_score?: number | null;
    documents?: { id: number; title: string }[];
  } | null;
  is_approved: boolean;
}

export interface TrainingInvitationResponse {
  invitation: TrainingInvitationDetail;
}

export interface MySkillPerformanceResponse {
  employee_profile: SkillEmployeeProfile;
  skill_dashboard: {
    summary: SkillSummary;
    level_distribution: SkillLevelDistributionItem[];
    category_breakdown: SkillCategoryBreakdownItem[];
    competencies: SkillCompetencyItem[];
  };
  upcoming_sessions: UpcomingTrainingSessionItem[];
  need_to_take: NeedToTakeTaskItem[];
  action_queue: ActionQueueItem[];
}

export type TrainingQuestionType =
  | 'MULTIPLE_CHOICE'
  | 'MULTI_SELECT'
  | 'TRUE_FALSE'
  | 'SHORT_ANSWER'
  | 'FILL_IN_BLANKS'
  | 'LONG_ANSWER';

export interface TrainingTestEvidencePhoto {
  path: string;
  url?: string | null;
  original_name?: string | null;
  mime_type?: string | null;
  size?: number | null;
}

export interface TrainingBlankConfig {
  key: string;
  label?: string | null;
  input_type?: 'text' | 'number' | string;
  unit?: string | null;
  is_required?: boolean;
  min_length?: number;
}

export interface TrainingAnswerConfig {
  is_required?: boolean;
  min_length?: number;
  input_type?: 'text' | 'number' | string;
  unit?: string | null;
  placeholder?: string | null;
  allow_photo_upload?: boolean;
  require_photo_upload?: boolean;
  max_photos?: number;
  blanks?: TrainingBlankConfig[];
  require_working?: boolean;
  working_required?: boolean;
  working_min_length?: number;
}

export interface TrainingTestOption {
  id: number;
  test_question_id?: number;
  answer: string;
  sort_order?: number;
  is_correct?: boolean;
}

export interface TrainingTestSection {
  id: number;
  title: string;
  description?: string | null;
  sort_order?: number;
}

export interface TrainingTestQuestion {
  id: number;
  question: string;
  question_type: TrainingQuestionType;
  marks: number;
  answer_config?: TrainingAnswerConfig | null;
  options?: TrainingTestOption[];
  pivot?: {
    test_section_id?: number | null;
    sort_order?: number;
  };
}

export interface TrainingTestDetail {
  id: number;
  title: string;
  passing_score: number;
  attempt_limit: number;
  time_limit_minutes?: number | null;
  sections?: TrainingTestSection[];
  questions?: TrainingTestQuestion[];
}

export interface TrainingTestAnswerLog {
  id: number;
  test_question_id?: number;
  selected_option_id?: number | null;
  selected_option?: TrainingTestOption | null;
  selected_options?: TrainingTestOption[] | null;
  answer_text?: string | null;
  answer_json?: {
    values?: Record<string, string>;
    working?: string;
    [key: string]: unknown;
  } | null;
  attachments?: TrainingTestEvidencePhoto[] | null;
  is_correct: boolean;
  marks_obtained?: number | null;
  grading_status?: string | null;
  grader_feedback?: string | null;
  question?: TrainingTestQuestion | null;
}

export interface TrainingTestAttempt {
  id: number;
  attempt_number?: number;
  score?: number | null;
  max_score?: number | null;
  percentage?: number | null;
  result: 'PASSED' | 'FAILED' | 'PENDING_GRADING' | string;
  submitted_at?: string | null;
  grader?: { id: number; name: string } | null;
  answers?: TrainingTestAnswerLog[];
}

export interface TrainingTestAssignmentDetail {
  id: number;
  assignment_type: string;
  status: string;
  training?: {
    id: number;
    code: string;
    title: string;
    category?: { id: number; name: string } | null;
  } | null;
  session_participants?: {
    training_session_id?: number | null;
    attendance_status?: string | null;
    session?: {
      id: number;
      status?: string;
      approved_at?: string | null;
    } | null;
  }[];
}

export interface TakeTestPayload {
  assignment: TrainingTestAssignmentDetail;
  test: TrainingTestDetail;
  previous_attempts: TrainingTestAttempt[];
  can_view_attempts: boolean;
  self_result_expires_at?: string | null;
}

export interface SubmitTestResponse {
  message: string;
  result: {
    passed?: boolean;
    pending_grading?: boolean;
    requirement_completed?: boolean;
    limit_reached?: boolean;
    [key: string]: unknown;
  };
  assignment: TrainingTestAssignmentDetail;
  previous_attempts: TrainingTestAttempt[];
  self_result_expires_at?: string | null;
}

export interface SelectedTestTarget {
  assignmentId: number;
  testId: number;
  initialTab?: 'test' | 'history';
}

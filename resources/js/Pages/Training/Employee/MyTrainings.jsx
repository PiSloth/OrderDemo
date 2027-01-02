import React, { useMemo, useState } from 'react';
import { Head, Link } from '@inertiajs/react';
import AsideLayout from '../../../Layouts/AsideLayout';
import {
  AlertCircle,
  ArrowUpRight,
  Award,
  BookOpen,
  Calendar,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  Clock,
  ExternalLink,
  Eye,
  Hourglass,
  Layers,
  Lock,
  MapPin,
  PlayCircle,
  Star,
  Target,
  TrendingUp,
  User,
  Video,
} from 'lucide-react';

const OVERALL_TONE_CLASSES = {
  amber:
    'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/50 dark:text-amber-200',
  emerald:
    'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-200',
  sky: 'border-sky-300 bg-sky-50 text-sky-800 dark:border-sky-700 dark:bg-sky-950/50 dark:text-sky-200',
  violet:
    'border-violet-300 bg-violet-50 text-violet-800 dark:border-violet-700 dark:bg-violet-950/50 dark:text-violet-200',
  rose: 'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-700 dark:bg-rose-950/50 dark:text-rose-200',
  slate:
    'border-stone-300 bg-stone-100 text-stone-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300',
};

const TASK_STATUS_STYLES = {
  PENDING:
    'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300',
  IN_PROGRESS:
    'border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-300',
  OVERDUE:
    'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300',
  FAILED:
    'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300',
  PENDING_GRADING:
    'border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-300',
};

function formatDateShort(value) {
  if (!value) return null;
  const str = String(value).substring(0, 10);
  const parts = str.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return str;
  const dt = new Date(parts[0], parts[1] - 1, parts[2]);
  return dt.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function formatTime12h(timeStr) {
  if (!timeStr) return null;
  const match = String(timeStr).match(/^(\d{1,2}):(\d{2})/);
  if (!match) return String(timeStr);
  const hour = Number(match[1]);
  const minute = match[2];
  const suffix = hour >= 12 ? 'PM' : 'AM';
  const h12 = hour % 12 || 12;
  return `${h12}:${minute} ${suffix}`;
}

/**
 * Pure React SVG Donut/Pie Chart (immune to html { zoom: 0.75 } tooltip offset bugs).
 */
function SkillLevelPieChart({
  distribution = [],
  totalSkills = 0,
  completionRate = 0,
  selectedKey = null,
  onSelectKey,
}) {
  const [hoveredKey, setHoveredKey] = useState(null);
  const activeKey = hoveredKey || selectedKey;

  const size = 212;
  const center = size / 2;
  const radius = 78;
  const strokeWidth = 28;
  const circumference = 2 * Math.PI * radius;

  const segments = useMemo(() => {
    const nonZero = distribution.filter((d) => Number(d.count) > 0);
    const total = nonZero.reduce((sum, d) => sum + Number(d.count), 0);
    if (total === 0) return [];

    let offset = 0;
    return nonZero.map((item) => {
      const ratio = Number(item.count) / total;
      const length = ratio * circumference;
      const seg = {
        ...item,
        ratio,
        percent: Math.round(ratio * 100),
        dasharray: `${Math.max(0, length - (nonZero.length > 1 ? 2.5 : 0))} ${circumference}`,
        dashoffset: -offset,
      };
      offset += length;
      return seg;
    });
  }, [distribution, circumference]);

  const activeItem = activeKey
    ? distribution.find((d) => d.key === activeKey) || null
    : null;
  const activePercent =
    activeItem && totalSkills > 0
      ? Math.round((Number(activeItem.count) / totalSkills) * 100)
      : 0;

  return (
    <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-center sm:gap-7">
      {/* Donut Ring */}
      <div className="relative shrink-0" style={{ width: size, height: size }}>
        <svg
          viewBox={`0 0 ${size} ${size}`}
          className="h-full w-full -rotate-90"
          role="img"
          aria-label="Self skill level distribution pie chart"
        >
          {/* Base Track */}
          <circle
            cx={center}
            cy={center}
            r={radius}
            fill="none"
            strokeWidth={strokeWidth}
            className="stroke-[#EFE9DA] dark:stroke-slate-800"
          />

          {segments.map((seg) => {
            const isHighlighted = activeKey === seg.key;
            const isDimmed = activeKey && !isHighlighted;
            return (
              <circle
                key={seg.key}
                cx={center}
                cy={center}
                r={radius}
                fill="none"
                stroke={seg.color}
                strokeWidth={isHighlighted ? strokeWidth + 5 : strokeWidth}
                strokeDasharray={seg.dasharray}
                strokeDashoffset={seg.dashoffset}
                strokeLinecap="butt"
                onMouseEnter={() => setHoveredKey(seg.key)}
                onMouseLeave={() => setHoveredKey(null)}
                onClick={() =>
                  onSelectKey?.(selectedKey === seg.key ? null : seg.key)
                }
                style={{
                  opacity: isDimmed ? 0.35 : 1,
                  transition: 'all 180ms ease',
                  cursor: 'pointer',
                }}
              />
            );
          })}
        </svg>

        {/* Center Readout */}
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-6 text-center">
          {activeItem ? (
            <>
              <span
                className="text-3xl font-extrabold tabular-nums leading-none"
                style={{ color: activeItem.color }}
              >
                {activeItem.count}
              </span>
              <span className="mt-1 text-[10.5px] font-bold uppercase tracking-wider text-stone-500 dark:text-slate-400">
                {activePercent}%
              </span>
              <span className="mt-0.5 line-clamp-2 text-[10px] font-medium leading-tight text-slate-600 dark:text-slate-300">
                {activeItem.label}
              </span>
            </>
          ) : (
            <>
              <span className="text-3xl font-extrabold tabular-nums leading-none text-slate-900 dark:text-white">
                {totalSkills > 0 ? `${completionRate}%` : '0'}
              </span>
              <span className="mt-1 text-[10.5px] font-bold uppercase tracking-wider text-stone-500 dark:text-slate-400">
                {totalSkills > 0 ? 'Certified' : 'No Skills'}
              </span>
              <span className="mt-0.5 text-[10px] text-stone-400 dark:text-slate-500">
                {totalSkills} total skill{totalSkills === 1 ? '' : 's'}
              </span>
            </>
          )}
        </div>
      </div>

      {/* Interactive Legend */}
      <div className="w-full min-w-0 flex-1 space-y-2">
        {distribution.map((item) => {
          const count = Number(item.count) || 0;
          const pct = totalSkills > 0 ? Math.round((count / totalSkills) * 100) : 0;
          const isSelected = selectedKey === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onMouseEnter={() => setHoveredKey(item.key)}
              onMouseLeave={() => setHoveredKey(null)}
              onClick={() => onSelectKey?.(isSelected ? null : item.key)}
              className={`flex w-full items-center justify-between gap-3 rounded-xl border px-3 py-2 text-left transition-colors ${
                isSelected
                  ? 'border-violet-400 bg-violet-50/70 dark:border-violet-600 dark:bg-violet-950/30'
                  : 'border-[#EAE3D2] bg-[#FAF7EF]/70 hover:bg-[#F5F1E6] dark:border-slate-800 dark:bg-slate-800/40 dark:hover:bg-slate-800'
              }`}
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <span
                  className="h-3 w-3 shrink-0 rounded-full"
                  style={{ backgroundColor: item.color }}
                />
                <span className="truncate text-xs font-semibold text-slate-800 dark:text-slate-100">
                  {item.label}
                </span>
              </div>
              <div className="flex shrink-0 items-center gap-2 text-xs tabular-nums">
                <span className="font-bold text-slate-900 dark:text-white">{count}</span>
                <span className="w-9 text-right text-[11px] text-stone-500 dark:text-slate-400">
                  {pct}%
                </span>
              </div>
            </button>
          );
        })}
        {selectedKey && (
          <button
            type="button"
            onClick={() => onSelectKey?.(null)}
            className="mt-1 text-[11px] font-semibold text-violet-700 hover:underline dark:text-violet-300"
          >
            Clear level filter
          </button>
        )}
      </div>
    </div>
  );
}

export default function MyTrainings({
  assignments = [],
  employeeProfile = null,
  skillDashboard = null,
  upcomingSessions = [],
  actionQueue = null,
}) {
  const [selectedLevelKey, setSelectedLevelKey] = useState(null);
  const [competencyTab, setCompetencyTab] = useState('all'); // 'all' | 'certified' | 'attention'
  const [queueFilter, setQueueFilter] = useState('all'); // 'all' | 'sessions' | 'assessments'

  const summary = skillDashboard?.summary || {
    total_skills: 0,
    certified_skills: 0,
    mastery_skills: 0,
    pending_tasks: 0,
    completion_rate: 0,
    overall_level: 'No Skills Assigned',
    overall_description: 'You currently have no assigned training competencies.',
    overall_tone: 'slate',
  };
  const levelDistribution = skillDashboard?.level_distribution || [];
  const categoryBreakdown = skillDashboard?.category_breakdown || [];
  const competencies = skillDashboard?.competencies || [];

  // Unified "Upcoming Sessions & Need to Take" queue (prefer server-built actionQueue)
  const unifiedQueue = useMemo(() => {
    if (Array.isArray(actionQueue)) return actionQueue;

    // Fallback if actionQueue prop is omitted
    const byId = new Map();
    const byAssignId = new Map();
    upcomingSessions.forEach((s) => {
      byId.set(s.id, s);
      if (s.training_assignment_id) byAssignId.set(s.training_assignment_id, s);
    });
    const consumed = new Set();
    const out = [];

    assignments
      .filter((a) => a.status !== 'COMPLETED' && a.status !== 'EXPIRED')
      .forEach((assignment) => {
        const training = assignment.training || {};
        const test = training.test || null;
        const activeParticipant =
          assignment.session_participants?.[0] ||
          assignment.sessionParticipants?.[0] ||
          null;
        const rawSession = activeParticipant?.session || null;
        const latestAttempt =
          assignment.test_attempts?.[0] || assignment.testAttempts?.[0] || null;
        const isPendingGrading = latestAttempt?.result === 'PENDING_GRADING';
        const isTestOnly = assignment.assignment_type === 'TEST_ONLY';
        const isSessionApproved = Boolean(
          rawSession?.approved_at ||
            rawSession?.status === 'APPROVED' ||
            rawSession?.status === 'COMPLETED'
        );
        const isAbsent = activeParticipant?.attendance_status === 'ABSENT';

        const task = {
          id: assignment.id,
          session_id: rawSession?.id || null,
          training_code: training.code || '',
          training_title: training.title || '',
          category_name: training.category?.name || null,
          assignment_type: assignment.assignment_type,
          is_test_only: isTestOnly,
          status: assignment.status,
          display_status_key: isPendingGrading ? 'PENDING_GRADING' : assignment.status,
          display_status_label: isPendingGrading
            ? 'PENDING GRADING'
            : String(assignment.status || 'PENDING').replace(/_/g, ' '),
          due_date: assignment.due_date,
          passing_score: training.passing_score ?? 80,
          has_test: Boolean(test),
          test_id: test?.id || null,
          is_pending_grading: isPendingGrading,
          is_failed_final: assignment.status === 'FAILED',
          is_absent: isAbsent,
          is_test_unlocked: isTestOnly || (isSessionApproved && !isAbsent),
          has_previous_attempt: Boolean(latestAttempt),
          take_test_path: test
            ? `/training/assignments/${assignment.id}/tests/${test.id}/take`
            : null,
        };

        const matched =
          (rawSession?.id && byId.get(rawSession.id)) ||
          byAssignId.get(assignment.id) ||
          null;

        if (matched) {
          consumed.add(matched.id);
          out.push({
            key: `session:${matched.id}:task:${assignment.id}`,
            item_kind: 'session_and_test',
            has_upcoming_session: true,
            has_test_task: true,
            session: { ...matched, is_approved: true },
            task,
          });
        } else {
          out.push({
            key: `task:${assignment.id}`,
            item_kind: 'test_only',
            has_upcoming_session: false,
            has_test_task: true,
            session: rawSession
              ? {
                  ...rawSession,
                  is_approved: isSessionApproved,
                  place_label: rawSession.place?.full_label || rawSession.place?.name || null,
                  trainer_name: rawSession.trainer?.name || null,
                  my_attendance_status: activeParticipant?.attendance_status || null,
                }
              : null,
            task,
          });
        }
      });

    upcomingSessions.forEach((s) => {
      if (!consumed.has(s.id)) {
        out.push({
          key: `session:${s.id}`,
          item_kind: 'session_only',
          has_upcoming_session: true,
          has_test_task: false,
          session: { ...s, is_approved: true },
          task: null,
        });
      }
    });

    return out;
  }, [actionQueue, upcomingSessions, assignments]);

  const queueSessionCount = useMemo(
    () => unifiedQueue.filter((item) => item.has_upcoming_session).length,
    [unifiedQueue]
  );
  const queueAssessmentCount = useMemo(
    () => unifiedQueue.filter((item) => item.has_test_task).length,
    [unifiedQueue]
  );
  const filteredQueue = useMemo(() => {
    if (queueFilter === 'sessions') {
      return unifiedQueue.filter((item) => item.has_upcoming_session);
    }
    if (queueFilter === 'assessments') {
      return unifiedQueue.filter((item) => item.has_test_task);
    }
    return unifiedQueue;
  }, [unifiedQueue, queueFilter]);

  // Filtered competency records (synced with pie chart click + tab pill)
  const filteredCompetencies = useMemo(() => {
    return competencies.filter((comp) => {
      if (selectedLevelKey && comp.level_key !== selectedLevelKey) return false;
      if (competencyTab === 'certified') return comp.is_certified;
      if (competencyTab === 'attention') return !comp.is_certified;
      return true;
    });
  }, [competencies, selectedLevelKey, competencyTab]);

  const handlePieSelect = (key) => {
    setSelectedLevelKey(key);
    if (key) setCompetencyTab('all');
  };

  return (
    <AsideLayout title="My Skill & Competencies">
      <Head title="My Skill & Competencies Dashboard" />

      <div className="mx-auto max-w-6xl space-y-6 pb-10">
        {/* Top Profile & Overall Skill Tier Banner */}
        <section className="rounded-2xl border border-[#E6DFCE] bg-[#FFFDF7] p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-6">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="space-y-1.5">
              <p className="text-[11px] font-bold uppercase tracking-widest text-violet-600 dark:text-violet-400">
                Self Skill &amp; Competencies Dashboard
              </p>
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                  {employeeProfile?.name || 'My Competency Profile'}
                </h1>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-0.5 text-xs font-bold ${
                    OVERALL_TONE_CLASSES[summary.overall_tone] ||
                    OVERALL_TONE_CLASSES.slate
                  }`}
                >
                  <Award className="h-3.5 w-3.5" />
                  {summary.overall_level}
                </span>
              </div>
              {employeeProfile && (
                <p className="text-xs font-medium text-stone-500 dark:text-slate-400">
                  {employeeProfile.department} · {employeeProfile.office_position}
                </p>
              )}
              <p className="max-w-2xl text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                {summary.overall_description}
              </p>
            </div>

            {/* 4 Concise KPI Cards */}
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:shrink-0">
              <div className="rounded-xl border border-[#EAE3D2] bg-[#FAF7EF] px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-800/50">
                <div className="flex items-center gap-1 text-[10.5px] font-semibold uppercase tracking-wider text-stone-500 dark:text-slate-400">
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                  Certified
                </div>
                <div className="mt-1 text-xl font-extrabold tabular-nums text-slate-900 dark:text-white">
                  {summary.certified_skills}
                  <span className="ml-0.5 text-xs font-medium text-stone-400">
                    /{summary.total_skills}
                  </span>
                </div>
              </div>

              <div className="rounded-xl border border-[#EAE3D2] bg-[#FAF7EF] px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-800/50">
                <div className="flex items-center gap-1 text-[10.5px] font-semibold uppercase tracking-wider text-stone-500 dark:text-slate-400">
                  <Star className="h-3.5 w-3.5 text-amber-500" />
                  Mastery
                </div>
                <div className="mt-1 text-xl font-extrabold tabular-nums text-amber-600 dark:text-amber-400">
                  {summary.mastery_skills}
                </div>
              </div>

              <div className="rounded-xl border border-[#EAE3D2] bg-[#FAF7EF] px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-800/50">
                <div className="flex items-center gap-1 text-[10.5px] font-semibold uppercase tracking-wider text-stone-500 dark:text-slate-400">
                  <TrendingUp className="h-3.5 w-3.5 text-sky-600" />
                  Completion
                </div>
                <div className="mt-1 text-xl font-extrabold tabular-nums text-sky-700 dark:text-sky-400">
                  {summary.completion_rate}%
                </div>
              </div>

              <div className="rounded-xl border border-[#EAE3D2] bg-[#FAF7EF] px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-800/50">
                <div className="flex items-center gap-1 text-[10.5px] font-semibold uppercase tracking-wider text-stone-500 dark:text-slate-400">
                  <ClipboardList className="h-3.5 w-3.5 text-violet-600" />
                  Need to Take
                </div>
                <div className="mt-1 text-xl font-extrabold tabular-nums text-violet-700 dark:text-violet-400">
                  {summary.pending_tasks}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 2-Column Analytics Grid: Skill Level Pie Chart + Category Breakdown */}
        <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left: Skill Level Pie Chart */}
          <div className="rounded-2xl border border-[#E6DFCE] bg-[#FFFDF7] p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-6 lg:col-span-7">
            <div className="mb-4 flex items-center justify-between gap-2">
              <div>
                <h2 className="flex items-center gap-2 text-[15px] font-bold text-slate-900 dark:text-white">
                  <Target className="h-4 w-4 text-violet-600 dark:text-violet-400" />
                  Self Skill Level Distribution
                </h2>
                <p className="mt-0.5 text-xs text-stone-500 dark:text-slate-400">
                  Click any slice or legend row to filter your competency records below.
                </p>
              </div>
            </div>

            <SkillLevelPieChart
              distribution={levelDistribution}
              totalSkills={summary.total_skills}
              completionRate={summary.completion_rate}
              selectedKey={selectedLevelKey}
              onSelectKey={handlePieSelect}
            />
          </div>

          {/* Right: Competencies by Category */}
          <div className="rounded-2xl border border-[#E6DFCE] bg-[#FFFDF7] p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-6 lg:col-span-5">
            <div className="mb-4">
              <h2 className="flex items-center gap-2 text-[15px] font-bold text-slate-900 dark:text-white">
                <Layers className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                Competencies by Category
              </h2>
              <p className="mt-0.5 text-xs text-stone-500 dark:text-slate-400">
                Certified progress across each assigned skill domain.
              </p>
            </div>

            {categoryBreakdown.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#DDD5C3] bg-[#FAF7EF]/60 px-4 py-10 text-center text-xs text-stone-500 dark:border-slate-700 dark:bg-slate-800/30 dark:text-slate-400">
                No competency categories assigned yet.
              </div>
            ) : (
              <div className="space-y-3.5">
                {categoryBreakdown.map((cat) => (
                  <div key={cat.category} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="truncate font-semibold text-slate-800 dark:text-slate-100">
                        {cat.category}
                      </span>
                      <span className="shrink-0 tabular-nums text-stone-500 dark:text-slate-400">
                        <strong className="text-slate-900 dark:text-white">
                          {cat.certified}
                        </strong>
                        /{cat.total} ({cat.rate}%)
                      </span>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#EFE9DA] dark:bg-slate-800">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          cat.rate === 100
                            ? 'bg-emerald-500'
                            : cat.rate >= 50
                            ? 'bg-sky-500'
                            : 'bg-violet-500'
                        }`}
                        style={{ width: `${cat.rate}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Bundled Section: Upcoming Sessions & Need to Take */}
        <section className="rounded-2xl border border-[#E6DFCE] bg-[#FFFDF7] p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-[#EAE3D2] pb-3.5 dark:border-slate-800">
            <div>
              <h2 className="flex items-center gap-2 text-[15px] font-bold text-slate-900 dark:text-white">
                <CalendarClock className="h-4 w-4 text-violet-600 dark:text-violet-400" />
                Upcoming Sessions &amp; Need to Take
                <span className="rounded-full bg-violet-100 px-2 py-0.5 text-[11px] font-bold tabular-nums text-violet-700 dark:bg-violet-950/60 dark:text-violet-300">
                  {unifiedQueue.length}
                </span>
              </h2>
              <p className="mt-0.5 text-xs text-stone-500 dark:text-slate-400">
                Your approved training sessions and pending assessments together in one place.
              </p>
            </div>

            {unifiedQueue.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  { id: 'all', label: `All (${unifiedQueue.length})` },
                  { id: 'sessions', label: `Sessions (${queueSessionCount})` },
                  { id: 'assessments', label: `Assessments (${queueAssessmentCount})` },
                ].map((tab) => {
                  const active = queueFilter === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setQueueFilter(tab.id)}
                      className={`rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
                        active
                          ? 'border-violet-700 bg-violet-700 text-white'
                          : 'border-[#DDD5C3] bg-[#FAF7EF] text-slate-600 hover:bg-[#F5F1E6] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {filteredQueue.length === 0 ? (
            <div className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-4 text-xs text-emerald-800 dark:border-emerald-800/70 dark:bg-emerald-950/30 dark:text-emerald-200">
              <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <div>
                <p className="font-bold">All caught up!</p>
                <p className="mt-0.5 text-emerald-700/90 dark:text-emerald-300/90">
                  {queueFilter === 'all'
                    ? 'You have no upcoming approved sessions or pending assessments right now.'
                    : 'No items match the selected filter.'}
                </p>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredQueue.map((item) => {
                const session = item.session || null;
                const task = item.task || null;
                const isUpcomingApproved = Boolean(item.has_upcoming_session && session);
                const isOngoing = isUpcomingApproved && session.schedule_state === 'ongoing';
                const isOnline = session?.channel === 'online';
                const isGround = session?.channel === 'ground';
                const startLabel = formatDateShort(session?.start_date);
                const endLabel = formatDateShort(session?.end_date);
                const dateRangeLabel = startLabel
                  ? endLabel && session?.end_date !== session?.start_date
                    ? `${startLabel} – ${endLabel}`
                    : startLabel
                  : 'To Be Announced';
                const days = Number(session?.duration_days) || 1;
                const slots = Array.isArray(session?.schedule_slots)
                  ? session.schedule_slots
                  : [];

                const displayTitle =
                  session?.title ||
                  task?.training_title ||
                  session?.training?.title ||
                  'Training';
                const trainingTitleForSubtitle =
                  task?.training_title || session?.training?.title || '';
                const showTrainingSubtitle =
                  Boolean(session?.title) &&
                  Boolean(trainingTitleForSubtitle) &&
                  session.title !== trainingTitleForSubtitle;

                const codeBadge = task?.training_code || session?.training?.code || null;
                const categoryBadge =
                  task?.category_name || session?.training?.category_name || null;

                return (
                  <div
                    key={item.key}
                    className={`rounded-xl border p-4 transition-colors ${
                      isOngoing
                        ? 'border-emerald-200 bg-emerald-50/40 dark:border-emerald-800/60 dark:bg-emerald-950/20'
                        : isUpcomingApproved
                        ? 'border-sky-200/80 bg-[#FAF7EF]/70 dark:border-sky-900/60 dark:bg-slate-800/30'
                        : 'border-[#EAE3D2] bg-[#FAF7EF]/60 dark:border-slate-800 dark:bg-slate-800/20'
                    }`}
                  >
                    <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                      <div className="min-w-0 flex-1 space-y-2">
                        {/* Badges Row */}
                        <div className="flex flex-wrap items-center gap-1.5">
                          {isUpcomingApproved && (
                            isOngoing ? (
                              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300 bg-emerald-100 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-800 dark:border-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300">
                                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
                                Ongoing
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-sky-700 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-300">
                                Upcoming
                              </span>
                            )
                          )}

                          {(isUpcomingApproved || session?.is_approved) && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-violet-200 bg-violet-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-violet-700 dark:border-violet-800 dark:bg-violet-950/60 dark:text-violet-300">
                              Approved
                            </span>
                          )}

                          {codeBadge && (
                            <span className="rounded bg-sky-50 px-1.5 py-0.5 font-mono text-[10.5px] font-bold text-sky-700 ring-1 ring-sky-200 dark:bg-sky-950/60 dark:text-sky-300 dark:ring-sky-800">
                              {codeBadge}
                            </span>
                          )}

                          {categoryBadge && (
                            <span className="rounded-full bg-[#EFE9DA] px-2 py-0.5 text-[10.5px] font-medium text-stone-700 dark:bg-slate-800 dark:text-slate-300">
                              {categoryBadge}
                            </span>
                          )}

                          {session?.session_code && (
                            <span className="rounded bg-stone-100 px-1.5 py-0.5 font-mono text-[10.5px] font-medium text-stone-600 dark:bg-slate-800 dark:text-slate-400">
                              {session.session_code}
                            </span>
                          )}

                          {isOnline && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10.5px] font-semibold text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300">
                              <Video className="h-3 w-3" />
                              Online
                            </span>
                          )}

                          {isGround && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10.5px] font-semibold text-amber-800 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                              <MapPin className="h-3 w-3" />
                              On-Ground
                            </span>
                          )}

                          {task?.is_test_only && (
                            <span className="rounded-full bg-violet-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-violet-700 ring-1 ring-violet-200 dark:bg-violet-950/50 dark:text-violet-300">
                              Test Only
                            </span>
                          )}

                          {task && (
                            <span
                              className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                                TASK_STATUS_STYLES[task.display_status_key] ||
                                TASK_STATUS_STYLES.PENDING
                              }`}
                            >
                              {task.display_status_label}
                            </span>
                          )}
                        </div>

                        {/* Title */}
                        <div>
                          <div className="text-sm font-bold leading-relaxed text-slate-900 dark:text-white">
                            {displayTitle}
                          </div>
                          {showTrainingSubtitle && (
                            <p className="text-xs text-stone-500 dark:text-slate-400">
                              {trainingTitleForSubtitle}
                            </p>
                          )}
                        </div>

                        {/* Session Logistics Row */}
                        {session && (
                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11.5px] text-stone-600 dark:text-slate-400">
                            <span className="inline-flex items-center gap-1">
                              <Calendar className="h-3.5 w-3.5 text-stone-400" />
                              <strong className="font-semibold text-slate-800 dark:text-slate-200">
                                {dateRangeLabel}
                              </strong>
                              {startLabel && (
                                <span className="text-stone-400">
                                  ({days} day{days > 1 ? 's' : ''})
                                </span>
                              )}
                            </span>

                            {session.trainer_name && (
                              <span className="inline-flex items-center gap-1">
                                <User className="h-3.5 w-3.5 text-stone-400" />
                                Trainer:{' '}
                                <strong className="font-semibold text-slate-800 dark:text-slate-200">
                                  {session.trainer_name}
                                </strong>
                              </span>
                            )}

                            {isGround && (session.place_label || session.venue) && (
                              <span className="inline-flex items-center gap-1">
                                <MapPin className="h-3.5 w-3.5 text-stone-400" />
                                <strong className="font-semibold text-slate-800 dark:text-slate-200">
                                  {[session.place_label, session.venue]
                                    .filter(Boolean)
                                    .join(' · ')}
                                </strong>
                              </span>
                            )}

                            {session.my_attendance_status && (
                              <span className="inline-flex items-center rounded-full border border-[#DDD5C3] bg-[#FFFDF8] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                                {String(session.my_attendance_status).replace(/_/g, ' ')}
                              </span>
                            )}
                          </div>
                        )}

                        {/* Schedule Slots Strip */}
                        {slots.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 pt-0.5">
                            {slots.map((slot, idx) => {
                              const slotDate = formatDateShort(slot.date);
                              const slotTime = formatTime12h(slot.time);
                              return (
                                <span
                                  key={slot.id || idx}
                                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#EAE3D2] bg-[#FFFDF7] px-2.5 py-1 text-[11px] text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                                >
                                  <Clock className="h-3 w-3 text-sky-600 dark:text-sky-400" />
                                  <span className="font-semibold">
                                    {slotDate || 'TBD'}
                                  </span>
                                  {slotTime && (
                                    <span className="text-stone-500 dark:text-slate-400">
                                      · {slotTime}
                                    </span>
                                  )}
                                  {slot.trainer_name && (
                                    <span className="text-stone-400 dark:text-slate-500">
                                      ({slot.trainer_name})
                                    </span>
                                  )}
                                </span>
                              );
                            })}
                          </div>
                        )}

                        {/* Assessment Meta Row */}
                        {task && (
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-stone-500 dark:text-slate-400">
                            <span className="inline-flex items-center gap-1">
                              <Clock className="h-3.5 w-3.5 text-stone-400" />
                              Due:{' '}
                              <strong className="font-semibold text-slate-700 dark:text-slate-200">
                                {formatDateShort(task.due_date) || 'N/A'}
                              </strong>
                            </span>
                            <span>
                              Pass:{' '}
                              <strong className="font-semibold text-slate-700 dark:text-slate-200">
                                {task.passing_score ?? 80}%
                              </strong>
                            </span>
                          </div>
                        )}
                      </div>

                      {/* Unified Right Action Buttons */}
                      <div className="flex shrink-0 flex-wrap items-center gap-2 lg:flex-col lg:items-end">
                        {isOnline && session?.meeting_link && isUpcomingApproved && (
                          <a
                            href={session.meeting_link}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-sky-700"
                          >
                            <Video className="h-3.5 w-3.5" />
                            Join Meeting
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        )}

                        {session?.invite_token && (
                          <a
                            href={`/training/invitations/${session.invite_token}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 rounded-lg border border-[#DDD5C3] bg-[#FFFDF8] px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-[#F5F1E6] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                          >
                            Invitation
                            <ArrowUpRight className="h-3.5 w-3.5 text-violet-600 dark:text-violet-400" />
                          </a>
                        )}

                        {task && (
                          !task.has_test ? (
                            <span className="text-xs font-medium text-stone-400">
                              No test attached
                            </span>
                          ) : task.is_pending_grading ? (
                            <span className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-300">
                              <Hourglass className="h-3.5 w-3.5" />
                              Awaiting Grading
                            </span>
                          ) : task.is_failed_final ? (
                            <span className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300">
                              <AlertCircle className="h-3.5 w-3.5" />
                              Remedial Scheduled
                            </span>
                          ) : task.is_test_unlocked ? (
                            <Link
                              href={
                                task.take_test_path ||
                                `/training/assignments/${task.id}/tests/${task.test_id}/take`
                              }
                              className="inline-flex items-center gap-1.5 rounded-lg bg-violet-700 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-violet-800"
                            >
                              <PlayCircle className="h-3.5 w-3.5" />
                              {task.has_previous_attempt ? 'Retake Test' : 'Take Test'}
                            </Link>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#DDD5C3] bg-[#FFFDF8] px-3 py-1.5 text-xs font-medium text-stone-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
                              <Lock className="h-3.5 w-3.5" />
                              {task.is_absent ? 'Locked (Absent)' : 'Awaiting Approval'}
                            </span>
                          )
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Separate Section: My Skill & Competency Records */}
        <section className="rounded-2xl border border-[#E6DFCE] bg-[#FFFDF7] p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-[#EAE3D2] pb-3.5 dark:border-slate-800">
            <div>
              <h2 className="flex items-center gap-2 text-[15px] font-bold text-slate-900 dark:text-white">
                <BookOpen className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                My Skill &amp; Competency Records
              </h2>
              <p className="mt-0.5 text-xs text-stone-500 dark:text-slate-400">
                Summary of all assigned competencies and your current certification level.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { id: 'all', label: `All (${competencies.length})` },
                {
                  id: 'certified',
                  label: `Certified (${competencies.filter((c) => c.is_certified).length})`,
                },
                {
                  id: 'attention',
                  label: `Needs Attention (${
                    competencies.filter((c) => !c.is_certified).length
                  })`,
                },
              ].map((tab) => {
                const active = competencyTab === tab.id && !selectedLevelKey;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setSelectedLevelKey(null);
                      setCompetencyTab(tab.id);
                    }}
                    className={`rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
                      active
                        ? 'border-violet-700 bg-violet-700 text-white'
                        : 'border-[#DDD5C3] bg-[#FAF7EF] text-slate-600 hover:bg-[#F5F1E6] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>

          {filteredCompetencies.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#DDD5C3] bg-[#FAF7EF]/50 px-4 py-10 text-center text-xs text-stone-500 dark:border-slate-700 dark:bg-slate-800/30 dark:text-slate-400">
              No competency records match the current filter.
            </div>
          ) : (
            <div className="divide-y divide-[#EAE3D2] rounded-xl border border-[#EAE3D2] dark:divide-slate-800 dark:border-slate-800">
              {filteredCompetencies.map((comp) => {
                const isExpired = Boolean(comp.self_result_expired);
                const canReviewResult =
                  comp.is_certified && !isExpired && comp.assignment_id;

                return (
                  <div
                    key={comp.training_id}
                    className="flex flex-col gap-3 px-4 py-3.5 transition-colors hover:bg-[#FAF7EF]/60 dark:hover:bg-slate-800/30 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded bg-sky-50 px-1.5 py-0.5 font-mono text-[10.5px] font-bold text-sky-700 ring-1 ring-sky-200 dark:bg-sky-950/60 dark:text-sky-300 dark:ring-sky-800">
                          {comp.code}
                        </span>
                        <span className="rounded-full bg-[#EFE9DA] px-2 py-0.5 text-[10.5px] font-medium text-stone-700 dark:bg-slate-800 dark:text-slate-300">
                          {comp.category}
                        </span>
                        <span
                          className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10.5px] font-bold text-white"
                          style={{ backgroundColor: comp.level_color }}
                        >
                          {comp.level_label}
                        </span>
                      </div>

                      <div className="truncate text-sm font-semibold leading-relaxed text-slate-900 dark:text-white">
                        {comp.title}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-stone-500 dark:text-slate-400">
                        {comp.completed_at ? (
                          <span>
                            Completed:{' '}
                            <strong className="font-medium text-slate-700 dark:text-slate-200">
                              {formatDateShort(comp.completed_at)}
                            </strong>
                          </span>
                        ) : (
                          <span>
                            Due:{' '}
                            <strong className="font-medium text-slate-700 dark:text-slate-200">
                              {formatDateShort(comp.due_date) || 'N/A'}
                            </strong>
                          </span>
                        )}
                        {comp.is_certified && !isExpired && comp.self_result_expires_at && (
                          <span className="text-amber-700 dark:text-amber-300">
                            Result viewable until{' '}
                            {formatDateShort(comp.self_result_expires_at)}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Right Side Score & Result Actions (Respecting 2-Day Window) */}
                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      {comp.is_certified && isExpired ? (
                        <span className="rounded-full border border-[#DDD5C3] bg-[#FAF7EF] px-3 py-1 text-[11px] font-medium text-stone-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
                          Result view expired (2-day limit)
                        </span>
                      ) : canReviewResult ? (
                        <>
                          {comp.score !== null && comp.score !== undefined && (
                            <span className="rounded-lg bg-emerald-50 px-2.5 py-1 text-xs font-extrabold tabular-nums text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:ring-emerald-800">
                              {comp.score}%
                            </span>
                          )}
                          <Link
                            href={`/training/assignments/${comp.assignment_id}/scorecard`}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#DDD5C3] bg-[#FFFDF8] px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-[#F5F1E6] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                          >
                            <Award className="h-3.5 w-3.5 text-amber-500" />
                            Scorecard
                          </Link>
                          {comp.test_id && (
                            <Link
                              href={`/training/assignments/${comp.assignment_id}/tests/${comp.test_id}/take`}
                              className="inline-flex items-center gap-1 rounded-lg border border-[#DDD5C3] bg-[#FFFDF8] px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-[#F5F1E6] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                            >
                              <Eye className="h-3.5 w-3.5 text-violet-600 dark:text-violet-400" />
                              Review
                            </Link>
                          )}
                        </>
                      ) : (
                        <span className="text-xs font-medium text-stone-400 dark:text-slate-500">
                          {comp.assignment_status === 'FAILED'
                            ? 'Retraining needed'
                            : 'Not yet certified'}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </AsideLayout>
  );
}

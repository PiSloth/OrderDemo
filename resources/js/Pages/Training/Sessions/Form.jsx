import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Head, Link, router, useForm, usePage } from '@inertiajs/react';
import axios from 'axios';
import toast, { Toaster } from 'react-hot-toast';
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  ExternalLink,
  FileText,
  HelpCircle,
  History,
  Link2,
  Loader2,
  Lock,
  MapPin,
  Plus,
  RefreshCw,
  Save,
  Search,
  ShieldCheck,
  Trash2,
  Unlock,
  UserPlus,
  Users,
  Video,
  X,
} from 'lucide-react';
import AppAsideBar from '../../../components/navigation/AppAsideBar';
import UserSelectModal from '@/Components/IT/UserSelectModal';
import SessionManualModal from './SessionManualModal';
import TodayAttendanceDrawer from './TodayAttendanceDrawer';
import { exportSessionAnnouncementPdf } from '../../../utils/trainingPdfExport';

function PaperTitleInput({ value, onChange, placeholder, required = false }) {
  const ref = useRef(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);

  return (
    <textarea
      ref={ref}
      rows={1}
      required={required}
      value={value}
      onChange={(e) => onChange(e.target.value.replace(/\n/g, ' '))}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.preventDefault();
      }}
      placeholder={placeholder}
      className="mt-1.5 block w-full resize-none overflow-hidden border-0 bg-transparent p-0 text-3xl font-bold tracking-tight text-slate-900 placeholder:text-stone-300 focus:border-0 focus:outline-none focus:ring-0 dark:text-white dark:placeholder:text-slate-600"
    />
  );
}

function SheetSection({ id, title, helper, rightSlot, children }) {
  return (
    <section id={id} className="group scroll-mt-24 py-6">
      <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="text-[15px] font-semibold tracking-tight text-slate-900 transition-colors group-focus-within:text-violet-700 dark:text-slate-100 dark:group-focus-within:text-violet-300">
          {title}
        </h2>
        {rightSlot}
      </div>
      {helper && (
        <p className="mb-3 text-xs text-stone-500 dark:text-slate-400">{helper}</p>
      )}
      {children}
    </section>
  );
}

const STATUS_BADGE_CLASSES = {
  PENDING:
    'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300',
  OPEN: 'border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-300',
  IN_PROGRESS:
    'border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-300',
  COMPLETED:
    'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300',
  CANCELLED:
    'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300',
};

function buildInitialSlots(session, defaultTraining) {
  if (session) {
    if (Array.isArray(session.schedule_slots) && session.schedule_slots.length > 0) {
      return session.schedule_slots.map((sl, idx) => ({
        id: sl.id || `slot_${session.id}_${idx + 1}`,
        date: sl.date || '',
        time: sl.time || '09:00',
        trainer_id: sl.trainer_id ? String(sl.trainer_id) : '',
        trainer_name: sl.trainer_name || '',
        status: sl.status || (session.status === 'COMPLETED' ? 'COMPLETED' : 'PENDING'),
        notes: sl.notes || `Day ${idx + 1}`,
      }));
    }

    const dates = session.session_dates?.length
      ? session.session_dates
      : session.start_date
      ? [session.start_date.substring(0, 10)]
      : [];

    if (dates.length > 0) {
      return dates.map((dStr, idx) => ({
        id: `slot_${session.id}_${idx + 1}`,
        date: dStr,
        time: session.scheduled_at ? session.scheduled_at.substring(11, 16) : '09:00',
        trainer_id: session.trainer_id ? String(session.trainer_id) : '',
        trainer_name: session.trainer?.name || '',
        status: session.status === 'COMPLETED' ? 'COMPLETED' : 'PENDING',
        notes: `Day ${idx + 1}`,
      }));
    }
    return [];
  }

  const dur = Math.max(1, Number(defaultTraining?.duration_days) || 1);
  const slots = [];
  for (let i = 0; i < dur; i++) {
    const slotDate = new Date(Date.now() + (7 + i) * 86400000)
      .toISOString()
      .substring(0, 10);
    slots.push({
      id: `slot_${Date.now()}_${i + 1}`,
      date: slotDate,
      time: '09:00',
      trainer_id: '',
      trainer_name: '',
      status: 'PENDING',
      notes: `Day ${i + 1}`,
    });
  }
  return slots;
}

function getLocalToday() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export default function SessionForm({
  session = null,
  invitation_url = null,
  trainings = [],
  trainers = [],
  allActiveUsers = [],
  departments = [],
  places = [],
  branches = [],
  locations = [],
  auth_user = {},
  statuses = ['PENDING', 'OPEN', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'],
  today_date = '',
  permissions = {},
}) {
  const { flash = {} } = usePage().props;
  const todayDate = today_date || getLocalToday();
  const isEdit = Boolean(session?.id);
  const defaultTraining = !isEdit ? trainings[0] || null : null;
  const initialSlots = useMemo(() => buildInitialSlots(session, defaultTraining), [session?.id]);

  const [placesList, setPlacesList] = useState(places || []);
  useEffect(() => {
    setPlacesList(places || []);
  }, [places]);

  const {
    data,
    setData,
    post,
    put,
    processing,
    errors,
    isDirty,
    setDefaults,
  } = useForm({
    training_id: session
      ? String(session.training_id)
      : defaultTraining?.id
      ? String(defaultTraining.id)
      : '',
    trainer_id: session?.trainer_id ? String(session.trainer_id) : '',
    trainer_name: session?.trainer?.name || '',
    title: session?.title || (defaultTraining ? `${defaultTraining.title} - Shared Session` : ''),
    session_code: session?.session_code || '',
    scheduled_at: session?.scheduled_at ? session.scheduled_at.substring(0, 16) : '',
    start_date: session?.start_date
      ? session.start_date.substring(0, 10)
      : initialSlots[0]?.date || '',
    end_date: session?.end_date
      ? session.end_date.substring(0, 10)
      : initialSlots[initialSlots.length - 1]?.date || '',
    duration_days: initialSlots.length || session?.duration_days || 1,
    schedule_slots: initialSlots,
    channel: session?.channel || '',
    training_place_id: session?.training_place_id ? String(session.training_place_id) : '',
    venue: session?.venue || '',
    meeting_link: session?.meeting_link || '',
    status: session?.status || 'PENDING',
    completion_reason: session?.completion_reason || '',
  });

  const meetLinkInputRef = useRef(null);

  const [activeNav, setActiveNav] = useState('section-info');
  const [manualOpen, setManualOpen] = useState(false);
  const [trainerModalOpen, setTrainerModalOpen] = useState(false);
  const [trainerTarget, setTrainerTarget] = useState('main'); // 'main' | slot index
  const [addParticipantOpen, setAddParticipantOpen] = useState(false);

  // Inline create TrainingPlace state
  const [newPlaceOpen, setNewPlaceOpen] = useState(false);
  const [newPlaceName, setNewPlaceName] = useState('');
  const [newPlaceBranchId, setNewPlaceBranchId] = useState('');
  const [newPlaceLocationId, setNewPlaceLocationId] = useState('');
  const [creatingPlace, setCreatingPlace] = useState(false);

  // Approval modal state
  const [approveModalOpen, setApproveModalOpen] = useState(false);
  const [approvalNotes, setApprovalNotes] = useState('');

  // Attendance state (edit mode — editing happens in TodayAttendanceDrawer)
  const [participantAttendance, setParticipantAttendance] = useState([]);
  const [attendanceSearch, setAttendanceSearch] = useState('');
  const [attendanceDrawerOpen, setAttendanceDrawerOpen] = useState(false);

  // Shareable Invitation Link state
  const computedInviteFallback =
    session?.invite_token && typeof window !== 'undefined'
      ? `${window.location.origin}/training/invitations/${session.invite_token}`
      : '';
  const [inviteUrl, setInviteUrl] = useState(invitation_url || computedInviteFallback);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [regeneratingInvite, setRegeneratingInvite] = useState(false);

  useEffect(() => {
    const nextUrl =
      invitation_url ||
      (session?.invite_token && typeof window !== 'undefined'
        ? `${window.location.origin}/training/invitations/${session.invite_token}`
        : '');
    setInviteUrl(nextUrl);
  }, [invitation_url, session?.invite_token]);

  const handleCopyInviteLink = async () => {
    if (!inviteUrl) return;
    let ok = false;
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(inviteUrl);
        ok = true;
      } catch {
        ok = false;
      }
    }
    if (!ok) {
      try {
        const textarea = document.createElement('textarea');
        textarea.value = inviteUrl;
        textarea.setAttribute('readonly', '');
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        ok = document.execCommand('copy');
        document.body.removeChild(textarea);
      } catch {
        ok = false;
      }
    }
    if (ok) {
      setCopiedInvite(true);
      toast.success('Invitation link copied! Share with trainees.');
      setTimeout(() => setCopiedInvite(false), 2000);
    } else {
      toast.error('Could not copy invitation link.');
    }
  };

  const handleRegenerateInviteLink = async () => {
    if (!session?.id || regeneratingInvite) return;
    if (
      !window.confirm(
        'Generate a new invitation link? The previously shared link will stop working immediately.'
      )
    ) {
      return;
    }
    setRegeneratingInvite(true);
    try {
      const res = await axios.post(
        `/training/sessions/${session.id}/regenerate-invite-token`,
        {},
        { headers: { Accept: 'application/json' } }
      );
      if (res.data?.invitation_url) {
        setInviteUrl(res.data.invitation_url);
      }
      toast.success('New invitation link generated. Previous link is now invalid.');
    } catch {
      toast.error('Failed to regenerate invitation link.');
    } finally {
      setRegeneratingInvite(false);
    }
  };

  useEffect(() => {
    if (flash?.message) {
      toast.success(flash.message, { id: 'training-session-form-flash' });
    }
  }, [flash?.message]);

  useEffect(() => {
    if (!session) return;
    setParticipantAttendance(
      (session.participants || []).map((p) => {
        const daily = p.daily_attendance || {};
        const savedToday = daily[todayDate] || {};
        return {
          id: p.id,
          user_id: p.user_id,
          user_name: p.user?.name,
          email: p.user?.email,
          department: p.user?.department?.name,
          office_position: p.user?.office_position?.name || p.user?.officePosition?.name,
          attendance_status: p.attendance_status || 'REGISTERED',
          daily_attendance: daily,
          // Today defaults to Present unless explicitly marked Absent
          today_status: savedToday.status === 'ABSENT' ? 'ABSENT' : 'ATTENDED',
          today_reason: savedToday.status === 'ABSENT' ? (savedToday.notes || '') : '',
          notes: p.notes || '',
          assignment: p.assignment || null,
        };
      })
    );
  }, [session?.participants, todayDate]);

  // Live HR Setup Readiness Check
  const readiness = useMemo(() => {
    const hasDate =
      Boolean(data.start_date) ||
      Boolean(data.scheduled_at) ||
      (data.schedule_slots || []).some((sl) => Boolean(sl.date));

    const hasTrainer =
      Boolean(data.trainer_id) ||
      (data.schedule_slots || []).some((sl) => Boolean(sl.trainer_id));

    const hasChannel = data.channel === 'online' || data.channel === 'ground';
    const hasDestination =
      data.channel === 'online'
        ? String(data.meeting_link || '').trim() !== ''
        : data.channel === 'ground'
        ? Boolean(data.training_place_id)
        : false;

    const checks = [
      { key: 'date', label: 'Training Date', ok: hasDate },
      { key: 'trainer', label: 'Trainer', ok: hasTrainer },
      { key: 'channel', label: 'Channel', ok: hasChannel },
      {
        key: 'destination',
        label:
          data.channel === 'online'
            ? 'Meet Link'
            : data.channel === 'ground'
            ? 'Training Place'
            : 'Link / Place',
        ok: hasDestination,
      },
    ];

    const missing = checks.filter((c) => !c.ok).map((c) => c.label);
    return { checks, missing, isComplete: missing.length === 0 };
  }, [
    data.start_date,
    data.scheduled_at,
    data.schedule_slots,
    data.trainer_id,
    data.channel,
    data.meeting_link,
    data.training_place_id,
  ]);

  const canEdit = isEdit ? permissions?.can_update !== false : permissions?.can_create !== false;

  const selectedPlace = useMemo(
    () => placesList.find((p) => String(p.id) === String(data.training_place_id)) || null,
    [placesList, data.training_place_id]
  );

  const sessionDates = useMemo(() => {
    if (Array.isArray(data.schedule_slots) && data.schedule_slots.length > 0) {
      const unique = [...new Set(data.schedule_slots.map((s) => s.date).filter(Boolean))];
      if (unique.length > 0) return unique;
    }
    return session?.session_dates || (data.start_date ? [data.start_date] : []);
  }, [data.schedule_slots, data.start_date, session?.session_dates]);

  const hasTodaySlot = useMemo(
    () => sessionDates.includes(todayDate),
    [sessionDates, todayDate]
  );

  const todaySlotIndex = useMemo(
    () => sessionDates.indexOf(todayDate),
    [sessionDates, todayDate]
  );

  const isTodayRecorded = useMemo(
    () =>
      hasTodaySlot &&
      participantAttendance.some((p) => Boolean(p.daily_attendance?.[todayDate]?.status)),
    [hasTodaySlot, participantAttendance, todayDate]
  );

  const recordedAttendanceDates = useMemo(() => {
    const dates = new Set();
    participantAttendance.forEach((p) => {
      const daily = p.daily_attendance || {};
      Object.entries(daily).forEach(([dateStr, entry]) => {
        if (entry && entry.status) {
          dates.add(dateStr);
        }
      });
    });
    return dates;
  }, [participantAttendance]);

  const pendingTestAttended = useMemo(() => {
    return participantAttendance.filter((p) => {
      if (p.attendance_status !== 'ATTENDED') return false;
      const attempts = p.assignment?.test_attempts || p.assignment?.testAttempts || [];
      const hasFinal = attempts.some(
        (att) => att.submitted_at && (att.result === 'PASSED' || att.result === 'FAILED')
      );
      return !hasFinal;
    });
  }, [participantAttendance]);

  const filteredAttendance = useMemo(() => {
    const q = attendanceSearch.trim().toLowerCase();
    if (!q) return participantAttendance;
    return participantAttendance.filter((p) => {
      const hay = [p.user_name, p.department, p.office_position, p.email]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [participantAttendance, attendanceSearch]);

  const getParticipantRatio = (p) => {
    const totalDays = Math.max(1, sessionDates.length);
    let attendedDays = 0;
    sessionDates.forEach((dStr) => {
      if (dStr === todayDate) {
        const saved = p.daily_attendance?.[dStr]?.status;
        if (saved === 'ATTENDED') attendedDays += 1;
      } else if (p.daily_attendance?.[dStr]?.status === 'ATTENDED') {
        attendedDays += 1;
      }
    });
    const pct = Math.round((attendedDays / totalDays) * 100);
    return { attendedDays, totalDays, pct };
  };

  const followUpStats = useMemo(() => {
    const total = participantAttendance.length;
    const attended = participantAttendance.filter((p) => p.attendance_status === 'ATTENDED').length;
    const attendedPct = total > 0 ? Math.round((attended / total) * 100) : 0;
    let passed = 0;
    let pendingGrading = 0;
    participantAttendance.forEach((p) => {
      const attempts = p.assignment?.test_attempts || p.assignment?.testAttempts || [];
      const latest = p.assignment?.latest_attempt || p.assignment?.latestAttempt || attempts[0];
      if (latest?.result === 'PASSED') passed += 1;
      if (latest?.result === 'PENDING_GRADING') pendingGrading += 1;
    });
    return { total, attended, attendedPct, passed, pendingGrading };
  }, [participantAttendance]);

  // Schedule slot helpers (fixed immutable state updates)
  const handleAddSlot = () => {
    setData((prev) => {
      const slots = [...(prev.schedule_slots || [])];
      const last = slots[slots.length - 1];
      let nextDate = new Date().toISOString().substring(0, 10);
      if (last?.date) {
        const d = new Date(last.date);
        d.setDate(d.getDate() + 1);
        nextDate = d.toISOString().substring(0, 10);
      }
      slots.push({
        id: `slot_${Date.now()}_${slots.length + 1}`,
        date: nextDate,
        time: last?.time || '09:00',
        trainer_id: last?.trainer_id || prev.trainer_id || '',
        trainer_name: last?.trainer_name || prev.trainer_name || '',
        status: 'PENDING',
        notes: `Day ${slots.length + 1}`,
      });
      const validDates = slots.map((s) => s.date).filter(Boolean).sort();
      return {
        ...prev,
        schedule_slots: slots,
        duration_days: slots.length,
        start_date: validDates[0] || prev.start_date,
        end_date: validDates[validDates.length - 1] || prev.end_date,
      };
    });
  };

  const handleRemoveSlot = (idx) => {
    setData((prev) => {
      const slots = (prev.schedule_slots || []).filter((_, i) => i !== idx);
      const validDates = slots.map((s) => s.date).filter(Boolean).sort();
      return {
        ...prev,
        schedule_slots: slots,
        duration_days: Math.max(1, slots.length),
        start_date: validDates[0] || prev.start_date,
        end_date: validDates[validDates.length - 1] || prev.end_date,
      };
    });
  };

  const handleUpdateSlot = (idx, field, value) => {
    setData((prev) => {
      const slots = [...(prev.schedule_slots || [])];
      if (!slots[idx]) return prev;
      slots[idx] = { ...slots[idx], [field]: value };
      const validDates = slots.map((s) => s.date).filter(Boolean).sort();
      return {
        ...prev,
        schedule_slots: slots,
        duration_days: Math.max(1, slots.length),
        start_date: validDates[0] || prev.start_date,
        end_date: validDates[validDates.length - 1] || prev.end_date,
      };
    });
  };

  const handleOpenTrainerPicker = (target = 'main') => {
    setTrainerTarget(target);
    setTrainerModalOpen(true);
  };

  const handleTrainerSelected = (user) => {
    if (!user) return;
    if (trainerTarget === 'main') {
      setData((prev) => ({
        ...prev,
        trainer_id: String(user.id),
        trainer_name: user.name,
      }));
    } else if (typeof trainerTarget === 'number') {
      setData((prev) => {
        const slots = [...(prev.schedule_slots || [])];
        if (slots[trainerTarget]) {
          slots[trainerTarget] = {
            ...slots[trainerTarget],
            trainer_id: String(user.id),
            trainer_name: user.name,
          };
        }
        return {
          ...prev,
          schedule_slots: slots,
          trainer_id: prev.trainer_id || String(user.id),
          trainer_name: prev.trainer_name || user.name,
        };
      });
    }
    setTrainerModalOpen(false);
  };

  const handleCreatePlace = async () => {
    const trimmed = newPlaceName.trim();
    if (!trimmed) {
      toast.error('Please enter a place name.');
      return;
    }
    setCreatingPlace(true);
    try {
      const res = await axios.post('/training/places', {
        name: trimmed,
        branch_id: newPlaceBranchId ? Number(newPlaceBranchId) : null,
        location_id: newPlaceLocationId ? Number(newPlaceLocationId) : null,
      });
      const created = res.data;
      setPlacesList((prev) => [...prev, created].sort((a, b) => a.name.localeCompare(b.name)));
      setData((prev) => ({
        ...prev,
        channel: 'ground',
        training_place_id: String(created.id),
      }));
      setNewPlaceName('');
      setNewPlaceBranchId('');
      setNewPlaceLocationId('');
      setNewPlaceOpen(false);
      toast.success(`Added place "${created.name}".`);
    } catch (err) {
      const msg =
        err?.response?.data?.errors?.name?.[0] ||
        err?.response?.data?.message ||
        'Failed to create training place.';
      toast.error(msg);
    } finally {
      setCreatingPlace(false);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (
      data.status === 'COMPLETED' &&
      pendingTestAttended.length > 0 &&
      !String(data.completion_reason || '').trim()
    ) {
      toast.error(
        `Completion reason is required (${pendingTestAttended.length} attended participant(s) still have pending tests).`
      );
      return;
    }

    if (isEdit) {
      put(`/training/sessions/${session.id}`, {
        preserveScroll: true,
        onSuccess: () => setDefaults(),
        onError: (errs) => {
          toast.error(String(Object.values(errs || {})[0] || 'Failed to save session.'));
        },
      });
    } else {
      post('/training/sessions', {
        onError: (errs) => {
          toast.error(String(Object.values(errs || {})[0] || 'Failed to create session.'));
        },
      });
    }
  };

  const handleCopyMeetLink = () => {
    if (!data.meeting_link) return;
    navigator.clipboard?.writeText(data.meeting_link);
    toast.success('Meeting link copied.');
  };

  const handleAddParticipant = (user) => {
    if (!session || !user?.id) return;
    router.post(
      `/training/sessions/${session.id}/participants`,
      { user_id: user.id },
      {
        preserveScroll: true,
        onSuccess: () => setAddParticipantOpen(false),
        onError: (errs) => {
          toast.error(String(Object.values(errs || {})[0] || 'Failed to add participant.'));
        },
      }
    );
  };

  const handleRemoveParticipant = (p) => {
    if (!session) return;
    if (!confirm(`Remove "${p.user_name}" from this session?`)) return;
    router.delete(`/training/sessions/${session.id}/participants/${p.id}`, {
      preserveScroll: true,
      onError: (errs) => {
        toast.error(String(Object.values(errs || {})[0] || 'Failed to remove participant.'));
      },
    });
  };

  const handleSlotStatusToggle = (slotIndex, currentStatus) => {
    if (!session) return;
    const nextStatus = currentStatus === 'COMPLETED' ? 'PENDING' : 'COMPLETED';
    router.put(
      `/training/sessions/${session.id}/slots/status`,
      { slot_index: slotIndex, status: nextStatus },
      {
        preserveScroll: true,
        onSuccess: () => handleUpdateSlot(slotIndex, 'status', nextStatus),
      }
    );
  };

  const handleApproveConfirm = () => {
    if (!session) return;
    router.post(
      `/training/sessions/${session.id}/approve`,
      { notes: approvalNotes },
      {
        preserveScroll: true,
        onSuccess: () => {
          setApproveModalOpen(false);
          setApprovalNotes('');
        },
        onError: (errs) => {
          toast.error(String(Object.values(errs || {})[0] || 'Cannot approve session yet.'));
        },
      }
    );
  };

  const handleDeleteSession = () => {
    if (!session) return;
    if ((session.attempt_results_count ?? 0) > 0) {
      toast.error('Cannot delete a session with submitted test results.');
      return;
    }
    if (
      confirm(
        `Delete session "${session.title}" (${session.session_code})? Unattempted test data and attendance records will be removed.`
      )
    ) {
      router.delete(`/training/sessions/${session.id}`);
    }
  };

  const scrollTo = (id) => {
    setActiveNav(id);
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const tocItems = [
    { id: 'section-info', step: '01', label: 'Session Info', meta: data.status },
    {
      id: 'section-schedule',
      step: '02',
      label: 'Schedule & Trainers',
      meta: `${data.schedule_slots?.length || 0} slot(s)`,
    },
    ...(isEdit
      ? [
          {
            id: 'section-attendance',
            step: '03',
            label: 'Attendance',
            meta: `${followUpStats.attended}/${followUpStats.total}`,
          },
          {
            id: 'section-followup',
            step: '04',
            label: 'Test Follow-Up',
            meta: session.approved_at ? 'Unlocked' : 'Locked',
          },
        ]
      : []),
  ];

  const canApproveNow =
    isEdit &&
    !session.approved_at &&
    readiness.isComplete &&
    Boolean(session.is_setup_complete) &&
    !isDirty &&
    canEdit;

  const pdfSessionPayload = useMemo(() => {
    if (!session) return null;
    return {
      ...session,
      ...data,
      place: selectedPlace || session.place,
      trainer: data.trainer_id
        ? { id: Number(data.trainer_id), name: data.trainer_name || session.trainer?.name }
        : session.trainer,
      participants: session.participants || [],
    };
  }, [session, data, selectedPlace]);

  return (
    <div className="flex min-h-screen bg-[#F5F1E6] text-slate-900 dark:bg-slate-950 dark:text-slate-100 lg:pl-[84px]">
      <Head
        title={isEdit ? `Session — ${session.session_code}` : 'New Training Session'}
      />
      <Toaster position="top-right" />
      <AppAsideBar showMobileFloatingTrigger={false} />

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Sticky Top Toolbar */}
        <header className="sticky top-0 z-10 border-b border-[#E6DFCE] bg-[#FAF7EF]/95 px-3 py-2.5 backdrop-blur dark:border-slate-800 dark:bg-slate-900/90 sm:px-4 lg:px-5">
          <div className="mx-auto flex w-full max-w-[1600px] flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="rounded-lg bg-violet-100 p-1.5 text-violet-700 dark:bg-violet-950/60 dark:text-violet-300">
                <Calendar className="h-4 w-4" />
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
                <span className="font-semibold text-slate-900 dark:text-white">
                  {isEdit ? 'Training Session Sheet' : 'New Training Session'}
                </span>
                {session?.session_code && (
                  <>
                    <span className="text-stone-400">/</span>
                    <span className="font-mono text-[11px] font-medium text-stone-600 dark:text-slate-300">
                      {session.session_code}
                    </span>
                  </>
                )}
                {isDirty && (
                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                    Unsaved changes
                  </span>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {isEdit && inviteUrl && (
                <div className="inline-flex items-center overflow-hidden rounded-lg border border-[#DDD5C3] bg-[#FFFDF8] dark:border-slate-700 dark:bg-slate-800">
                  <button
                    type="button"
                    onClick={handleCopyInviteLink}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-[#F5F1E6] dark:text-slate-200 dark:hover:bg-slate-700"
                    title="Copy Trainee Invitation Link"
                  >
                    {copiedInvite ? (
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                    ) : (
                      <Link2 className="h-3.5 w-3.5 text-violet-700 dark:text-violet-300" />
                    )}
                    {copiedInvite ? 'Copied!' : 'Copy Invite Link'}
                  </button>
                  <a
                    href={inviteUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    title="Preview Trainee Invitation"
                    className="inline-flex items-center gap-1 border-l border-[#E6DFCE] px-2.5 py-1.5 text-xs font-medium text-stone-600 transition-colors hover:bg-[#F5F1E6] hover:text-violet-700 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-700"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Preview</span>
                  </a>
                  {canEdit && (
                    <button
                      type="button"
                      disabled={regeneratingInvite}
                      onClick={handleRegenerateInviteLink}
                      title="Regenerate Invitation Link"
                      className="inline-flex items-center border-l border-[#E6DFCE] px-2 py-1.5 text-stone-500 transition-colors hover:bg-[#F5F1E6] hover:text-amber-700 disabled:opacity-50 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-700"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${regeneratingInvite ? 'animate-spin' : ''}`}
                      />
                    </button>
                  )}
                </div>
              )}
              {isEdit && (
                <button
                  type="button"
                  onClick={() => exportSessionAnnouncementPdf(pdfSessionPayload)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#DDD5C3] bg-[#FFFDF8] px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-[#F5F1E6] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <FileText className="h-3.5 w-3.5 text-rose-600" />
                  Announcement PDF
                </button>
              )}
              <button
                type="button"
                onClick={() => setManualOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#DDD5C3] bg-[#FFFDF8] px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-[#F5F1E6] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <HelpCircle className="h-3.5 w-3.5 text-violet-700 dark:text-violet-300" />
                လမ်းညွှန် (Manual)
              </button>
              <Link
                href="/training/sessions"
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#DDD5C3] bg-[#FFFDF8] px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-[#F5F1E6] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back to Sessions
              </Link>
            </div>
          </div>
        </header>

        {/* Main 3-Column Workspace */}
        <form
          onSubmit={handleSubmit}
          className="mx-auto flex w-full max-w-[1520px] flex-col gap-5 px-3 py-6 sm:px-4 lg:flex-row lg:items-start lg:justify-between lg:gap-4 lg:px-5 xl:gap-6"
        >
          {/* Left Sticky TOC */}
          <aside className="w-full shrink-0 lg:sticky lg:top-16 lg:w-48">
            <div className="mb-3 px-2 text-[11px] font-semibold uppercase tracking-widest text-stone-500 dark:text-slate-400">
              Contents
            </div>
            <nav className="space-y-1">
              {tocItems.map((item) => {
                const isActive = activeNav === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => scrollTo(item.id)}
                    className={`flex w-full items-start gap-2.5 rounded-xl px-2 py-2.5 text-left transition-colors ${
                      isActive
                        ? 'bg-[#ECE6D6]/80 text-slate-900 dark:bg-slate-900 dark:text-white'
                        : 'text-slate-600 hover:bg-[#EDE7D9]/50 dark:text-slate-400'
                    }`}
                  >
                    <span
                      className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ${
                        isActive
                          ? 'bg-violet-700 text-white'
                          : 'border border-[#D8D0BE] bg-[#FAF7EF] text-stone-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400'
                      }`}
                    >
                      {item.step}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs font-semibold leading-snug">
                        {item.label}
                      </span>
                      <span className="block truncate text-[10.5px] text-stone-500 dark:text-slate-500">
                        {item.meta}
                      </span>
                    </span>
                  </button>
                );
              })}
            </nav>
          </aside>

          {/* Center A4 Ivory Sheet */}
          <article className="h-auto w-full min-w-0 max-w-[920px] flex-1 rounded-sm bg-[#FFFDF7] px-6 py-8 shadow-sm ring-1 ring-[#E6DFCE] dark:bg-slate-900 dark:ring-slate-800 sm:px-10 sm:py-10 xl:px-14 xl:py-12">
            {/* Sheet Header */}
            <header className="mb-4 border-b border-[#EAE3D2] pb-6 dark:border-slate-800">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[11px] font-semibold uppercase tracking-widest text-violet-600 dark:text-violet-400">
                  HR Management · Training Session Sheet
                </p>
                <div className="flex items-center gap-2">
                  {session?.parent_session && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-violet-50 px-2.5 py-0.5 text-[10px] font-bold text-violet-700 ring-1 ring-violet-200 dark:bg-violet-950/50 dark:text-violet-300">
                      <History className="h-3 w-3" />
                      Remedial · {session.parent_session.session_code}
                    </span>
                  )}
                  <span
                    className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                      STATUS_BADGE_CLASSES[data.status] || STATUS_BADGE_CLASSES.PENDING
                    }`}
                  >
                    {data.status}
                  </span>
                </div>
              </div>

              <PaperTitleInput
                value={data.title}
                onChange={(val) => setData('title', val)}
                placeholder="Untitled Training Session..."
                required
              />
              {errors.title && (
                <p className="mt-1 text-xs font-medium text-rose-600">{errors.title}</p>
              )}

              {/* Live HR Setup Readiness Strip */}
              <div className="mt-5 flex flex-wrap items-center gap-2 rounded-xl bg-[#FAF7EF] px-3.5 py-2.5 ring-1 ring-[#E6DFCE] dark:bg-slate-800/50 dark:ring-slate-700">
                <span className="mr-1 text-[10.5px] font-bold uppercase tracking-wider text-stone-500 dark:text-slate-400">
                  HR Setup Readiness:
                </span>
                {readiness.checks.map((c) => (
                  <span
                    key={c.key}
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                      c.ok
                        ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:ring-emerald-800'
                        : 'bg-amber-50 text-amber-800 ring-1 ring-amber-300 dark:bg-amber-950/50 dark:text-amber-300 dark:ring-amber-700'
                    }`}
                  >
                    {c.ok ? (
                      <Check className="h-3 w-3" />
                    ) : (
                      <AlertTriangle className="h-3 w-3" />
                    )}
                    {c.label}
                  </span>
                ))}
              </div>
            </header>

            <div className="divide-y divide-stone-100 dark:divide-slate-800/80">
              {/* 01 Session Info */}
              <SheetSection id="section-info" title="Session Info">
                <div className="divide-y divide-stone-100 dark:divide-slate-800/80">
                  <div className="flex flex-col gap-1 py-2.5 sm:flex-row sm:items-center sm:gap-4">
                    <label className="w-40 shrink-0 text-xs font-medium text-stone-500 dark:text-slate-400">
                      Training Catalog
                    </label>
                    <div className="min-w-0 flex-1">
                      <select
                        required
                        disabled={isEdit || !canEdit}
                        value={data.training_id}
                        onChange={(e) => {
                          const tId = e.target.value;
                          const sel = trainings.find((t) => String(t.id) === String(tId));
                          setData((prev) => ({
                            ...prev,
                            training_id: tId,
                            title: sel ? `${sel.title} - Shared Session` : prev.title,
                            duration_days: sel?.duration_days || prev.duration_days,
                          }));
                        }}
                        className="w-full border-0 bg-transparent py-0 pl-0 pr-6 text-[15px] font-medium text-slate-900 focus:ring-0 disabled:text-slate-700 dark:text-white"
                      >
                        <option value="" disabled className="dark:bg-slate-900">
                          Select training catalog...
                        </option>
                        {trainings.map((t) => (
                          <option key={t.id} value={String(t.id)} className="dark:bg-slate-900">
                            {t.code} — {t.title}
                          </option>
                        ))}
                      </select>
                      {errors.training_id && (
                        <p className="mt-0.5 text-xs text-rose-600">{errors.training_id}</p>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-col gap-1 py-2.5 sm:flex-row sm:items-center sm:gap-4">
                    <span className="w-40 shrink-0 text-xs font-medium text-stone-500 dark:text-slate-400">
                      Primary Trainer *
                    </span>
                    <div className="min-w-0 flex-1">
                      <button
                        type="button"
                        disabled={!canEdit}
                        onClick={() => handleOpenTrainerPicker('main')}
                        className="inline-flex items-center gap-2 rounded-lg border border-[#DDD5C3] bg-[#FAF7EF] px-3 py-1.5 text-xs font-semibold text-slate-800 transition-colors hover:border-violet-400 hover:bg-violet-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      >
                        <span className="flex h-5 w-5 items-center justify-center rounded-full bg-sky-600 text-[10px] font-bold text-white">
                          {(data.trainer_name || '?').charAt(0).toUpperCase()}
                        </span>
                        <span>{data.trainer_name || 'Select primary trainer...'}</span>
                      </button>
                      {errors.trainer_id && (
                        <p className="mt-0.5 text-xs text-rose-600">{errors.trainer_id}</p>
                      )}
                    </div>
                  </div>

                  {/* Sharp-Cap Location / Channel Row */}
                  <div className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:gap-4">
                    <span className="mt-1.5 w-40 shrink-0 text-xs font-medium text-stone-500 dark:text-slate-400">
                      Location *
                    </span>
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex flex-wrap items-center gap-3">
                        {/* Sharp-cap channel dropdown with dynamic icon */}
                        <div
                          className={`inline-flex shrink-0 items-center gap-1.5 rounded border px-2 py-1 text-xs font-semibold transition-colors ${
                            data.channel === 'online'
                              ? 'border-sky-300 bg-sky-50/80 text-sky-800 dark:border-sky-700 dark:bg-sky-950/50 dark:text-sky-200'
                              : data.channel === 'ground'
                              ? 'border-emerald-300 bg-emerald-50/80 text-emerald-800 dark:border-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-200'
                              : 'border-[#DDD5C3] bg-[#FAF7EF] text-stone-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                          }`}
                        >
                          {data.channel === 'online' ? (
                            <Video className="h-3.5 w-3.5 shrink-0 text-sky-600 dark:text-sky-400" />
                          ) : (
                            <MapPin
                              className={`h-3.5 w-3.5 shrink-0 ${
                                data.channel === 'ground'
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-stone-400'
                              }`}
                            />
                          )}
                          <select
                            aria-label="Training channel"
                            disabled={!canEdit}
                            value={data.channel}
                            onChange={(e) => {
                              const next = e.target.value;
                              if (next === 'online') {
                                setData((prev) => ({
                                  ...prev,
                                  channel: 'online',
                                  training_place_id: '',
                                  venue: '',
                                }));
                                setNewPlaceOpen(false);
                              } else if (next === 'ground') {
                                setData((prev) => ({
                                  ...prev,
                                  channel: 'ground',
                                  meeting_link: '',
                                }));
                              } else {
                                setData((prev) => ({
                                  ...prev,
                                  channel: '',
                                  training_place_id: '',
                                  venue: '',
                                  meeting_link: '',
                                }));
                                setNewPlaceOpen(false);
                              }
                            }}
                            className="border-0 bg-transparent py-0 pl-0 pr-5 text-xs font-semibold text-inherit focus:border-0 focus:outline-none focus:ring-0"
                          >
                            <option value="" className="text-slate-700 dark:bg-slate-900">
                              Select channel
                            </option>
                            <option value="online" className="text-slate-900 dark:bg-slate-900">
                              Online
                            </option>
                            <option value="ground" className="text-slate-900 dark:bg-slate-900">
                              On-Ground
                            </option>
                          </select>
                        </div>

                        {/* Right-side borderless input + icon */}
                        {data.channel === 'online' ? (
                          <div className="flex min-w-[200px] flex-1 items-center gap-2 border-b border-transparent transition-colors focus-within:border-sky-300">
                            <input
                              ref={meetLinkInputRef}
                              type="url"
                              disabled={!canEdit}
                              value={data.meeting_link}
                              onChange={(e) => setData('meeting_link', e.target.value)}
                              placeholder="Paste meeting link (https://meet.google.com/...)"
                              className="w-full border-0 bg-transparent p-0 text-[14px] text-slate-800 placeholder:text-stone-300 focus:border-0 focus:outline-none focus:ring-0 dark:text-slate-100 dark:placeholder:text-slate-600"
                            />
                            {data.meeting_link ? (
                              <div className="flex shrink-0 items-center gap-1">
                                <button
                                  type="button"
                                  title="Copy meeting link"
                                  onClick={handleCopyMeetLink}
                                  className="rounded p-1 text-sky-600 hover:bg-sky-50 dark:text-sky-400"
                                >
                                  <Copy className="h-3.5 w-3.5" />
                                </button>
                                <a
                                  href={data.meeting_link}
                                  target="_blank"
                                  rel="noreferrer"
                                  title="Open meeting link"
                                  className="rounded p-1 text-sky-600 hover:bg-sky-50 dark:text-sky-400"
                                >
                                  <ExternalLink className="h-3.5 w-3.5" />
                                </a>
                              </div>
                            ) : (
                              canEdit && (
                                <button
                                  type="button"
                                  title="Add meeting link"
                                  onClick={() => meetLinkInputRef.current?.focus()}
                                  className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-sky-600 hover:bg-sky-50 dark:text-sky-400"
                                >
                                  <Plus className="h-4 w-4" />
                                </button>
                              )
                            )}
                          </div>
                        ) : data.channel === 'ground' ? (
                          <div className="flex min-w-[200px] flex-1 flex-wrap items-center gap-2">
                            <select
                              aria-label="Training place"
                              disabled={!canEdit}
                              value={data.training_place_id}
                              onChange={(e) => setData('training_place_id', e.target.value)}
                              className="min-w-[160px] flex-1 border-0 bg-transparent py-0 pl-0 pr-6 text-[14px] font-medium text-slate-800 focus:border-0 focus:outline-none focus:ring-0 dark:text-slate-100"
                            >
                              <option value="" className="dark:bg-slate-900">
                                Select training place...
                              </option>
                              {placesList.map((p) => (
                                <option key={p.id} value={String(p.id)} className="dark:bg-slate-900">
                                  {p.full_label || p.name}
                                </option>
                              ))}
                            </select>

                            {data.training_place_id && (
                              <input
                                type="text"
                                disabled={!canEdit}
                                value={data.venue}
                                onChange={(e) => setData('venue', e.target.value)}
                                placeholder="Room / floor note..."
                                className="w-36 border-0 bg-transparent p-0 text-xs text-stone-600 placeholder:text-stone-300 focus:border-0 focus:outline-none focus:ring-0 dark:text-slate-300"
                              />
                            )}

                            {canEdit && (
                              <button
                                type="button"
                                title={newPlaceOpen ? 'Close new place form' : 'Create new training place'}
                                onClick={() => setNewPlaceOpen((v) => !v)}
                                className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[#DDD5C3] bg-[#FAF7EF] text-emerald-700 hover:border-emerald-400 hover:bg-emerald-50 dark:border-slate-700 dark:bg-slate-800 dark:text-emerald-300"
                              >
                                {newPlaceOpen ? <X className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                              </button>
                            )}
                          </div>
                        ) : (
                          <div className="flex flex-1 items-center gap-2 text-xs italic text-stone-400">
                            <span>Choose Online or On-Ground</span>
                            {canEdit && (
                              <button
                                type="button"
                                title="Set On-Ground and add place"
                                onClick={() => {
                                  setData((prev) => ({ ...prev, channel: 'ground' }));
                                  setNewPlaceOpen(true);
                                }}
                                className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[#DDD5C3] bg-[#FAF7EF] text-stone-600 hover:border-violet-400 hover:text-violet-700 dark:border-slate-700 dark:bg-slate-800"
                              >
                                <Plus className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Validation errors */}
                      {(errors.channel || errors.meeting_link || errors.training_place_id) && (
                        <p className="text-xs font-medium text-rose-600">
                          {errors.channel || errors.meeting_link || errors.training_place_id}
                        </p>
                      )}

                      {/* Compact inline New Training Place creator */}
                      {data.channel === 'ground' && newPlaceOpen && (
                        <div className="space-y-2 rounded-xl border border-[#DDD5C3] bg-[#FAF7EF] p-3 dark:border-slate-700 dark:bg-slate-800/70">
                          <div className="text-[10.5px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                            New Training Place
                          </div>
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                            <input
                              type="text"
                              autoFocus
                              value={newPlaceName}
                              onChange={(e) => setNewPlaceName(e.target.value)}
                              placeholder="Place name..."
                              className="rounded-lg border border-[#DDD5C3] bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                            />
                            <select
                              value={newPlaceBranchId}
                              onChange={(e) => setNewPlaceBranchId(e.target.value)}
                              className="rounded-lg border border-[#DDD5C3] bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                            >
                              <option value="">Branch (optional)</option>
                              {branches.map((b) => (
                                <option key={b.id} value={String(b.id)}>
                                  {b.name}
                                </option>
                              ))}
                            </select>
                            <select
                              value={newPlaceLocationId}
                              onChange={(e) => setNewPlaceLocationId(e.target.value)}
                              className="rounded-lg border border-[#DDD5C3] bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                            >
                              <option value="">Location (optional)</option>
                              {locations.map((l) => (
                                <option key={l.id} value={String(l.id)}>
                                  {l.name}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setNewPlaceOpen(false)}
                              className="rounded-lg border border-[#DDD5C3] bg-white px-2.5 py-1 text-[11px] font-medium text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              disabled={creatingPlace}
                              onClick={handleCreatePlace}
                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                            >
                              {creatingPlace ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                <Check className="h-3 w-3" />
                              )}
                              Save Place
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-col gap-1 py-2.5 sm:flex-row sm:items-start sm:gap-4">
                    <label className="mt-0.5 w-40 shrink-0 text-xs font-medium text-stone-500 dark:text-slate-400">
                      Workflow Status
                    </label>
                    <div className="min-w-0 flex-1 space-y-2">
                      <select
                        disabled={!canEdit}
                        value={data.status}
                        onChange={(e) => setData('status', e.target.value)}
                        className="border-0 bg-transparent py-0 pl-0 pr-7 text-[15px] font-medium text-slate-800 focus:ring-0 dark:text-slate-200"
                      >
                        {statuses.map((st) => (
                          <option key={st} value={st} className="dark:bg-slate-900">
                            {st}
                          </option>
                        ))}
                      </select>
                      {errors.status && (
                        <p className="text-xs text-rose-600">{errors.status}</p>
                      )}

                      {data.status === 'COMPLETED' && pendingTestAttended.length > 0 && (
                        <div className="space-y-1.5 rounded-xl border border-amber-300 bg-amber-50/70 p-3 text-xs dark:border-amber-800 dark:bg-amber-950/30">
                          <div className="font-semibold text-amber-900 dark:text-amber-200">
                            {pendingTestAttended.length} attended participant(s) still have pending tests — reason required to complete:
                          </div>
                          <div className="text-[11px] text-amber-800/90 dark:text-amber-300/90">
                            {pendingTestAttended.map((p) => p.user_name).join(', ')}
                          </div>
                          <textarea
                            rows={2}
                            required
                            value={data.completion_reason}
                            onChange={(e) => setData('completion_reason', e.target.value)}
                            placeholder="Explain why you are completing this session before all tests are finalized..."
                            className="w-full rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-amber-500 focus:outline-none dark:border-amber-700 dark:bg-slate-900 dark:text-slate-100"
                          />
                          {errors.completion_reason && (
                            <p className="text-xs font-medium text-rose-600">
                              {errors.completion_reason}
                            </p>
                          )}
                        </div>
                      )}

                      {data.status === 'COMPLETED' &&
                        pendingTestAttended.length === 0 &&
                        data.completion_reason && (
                          <div className="rounded-lg bg-stone-50 px-3 py-2 text-xs text-stone-600 dark:bg-slate-800/50 dark:text-slate-300">
                            <span className="font-semibold">Completion reason:</span>{' '}
                            {data.completion_reason}
                          </div>
                        )}
                    </div>
                  </div>
                </div>
              </SheetSection>

              {/* 02 Schedule & Trainers */}
              <SheetSection
                id="section-schedule"
                title={`Schedule & Trainers (${data.schedule_slots?.length || 0} slot(s))`}
                helper="Set each training day, start time, and assigned trainer. Dates automatically sync start and end dates."
                rightSlot={
                  canEdit && (
                    <button
                      type="button"
                      onClick={handleAddSlot}
                      className="inline-flex items-center gap-1 rounded-full border border-[#DDD5C3] bg-[#FAF7EF] px-2.5 py-1 text-xs font-medium text-slate-700 hover:border-violet-400 hover:bg-violet-50 hover:text-violet-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add Day Slot
                    </button>
                  )
                }
              >
                {errors.start_date && (
                  <p className="mb-2 text-xs font-medium text-rose-600">{errors.start_date}</p>
                )}

                <div className="space-y-2.5">
                  {errors.schedule_slots && (
                    <p className="text-xs font-medium text-rose-600">{errors.schedule_slots}</p>
                  )}
                  {(data.schedule_slots || []).map((slot, idx) => {
                    const fallbackTrainer = trainers.find(
                      (t) => String(t.id) === String(slot.trainer_id)
                    );
                    const slotTrainerName =
                      slot.trainer_name || fallbackTrainer?.name || 'Pick trainer...';
                    const isSlotLocked = Boolean(slot.date && recordedAttendanceDates.has(slot.date));

                    return (
                      <div
                        key={slot.id || idx}
                        className="flex flex-wrap items-center gap-3 rounded-xl border border-[#E6DFCE] bg-[#FAF7EF]/70 px-3.5 py-2.5 text-xs dark:border-slate-700 dark:bg-slate-800/40"
                      >
                        <span className="inline-flex h-6 min-w-[28px] items-center justify-center rounded-full bg-[#EFE9DA] px-1.5 font-mono text-[10.5px] font-bold text-stone-700 dark:bg-slate-700 dark:text-slate-200">
                          D{idx + 1}
                        </span>

                        <input
                          type="date"
                          required
                          disabled={!canEdit || isSlotLocked}
                          title={isSlotLocked ? 'Attendance recorded — date & time locked' : undefined}
                          value={slot.date || ''}
                          onChange={(e) => handleUpdateSlot(idx, 'date', e.target.value)}
                          className="rounded-lg border border-[#DDD5C3] bg-white px-2.5 py-1 text-xs text-slate-800 focus:border-violet-500 focus:outline-none disabled:cursor-not-allowed disabled:bg-stone-100 disabled:text-stone-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        />

                        <input
                          type="time"
                          disabled={!canEdit || isSlotLocked}
                          title={isSlotLocked ? 'Attendance recorded — date & time locked' : undefined}
                          value={slot.time || '09:00'}
                          onChange={(e) => handleUpdateSlot(idx, 'time', e.target.value)}
                          className="rounded-lg border border-[#DDD5C3] bg-white px-2.5 py-1 text-xs text-slate-800 focus:border-violet-500 focus:outline-none disabled:cursor-not-allowed disabled:bg-stone-100 disabled:text-stone-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        />

                        {isSlotLocked && (
                          <span
                            title="Attendance recorded — date & time locked"
                            className="inline-flex items-center gap-1 rounded-full bg-stone-200/80 px-2 py-0.5 text-[10px] font-semibold text-stone-600 dark:bg-slate-700 dark:text-slate-300"
                          >
                            <Lock className="h-3 w-3" />
                            Locked
                          </span>
                        )}

                        <button
                          type="button"
                          disabled={!canEdit}
                          onClick={() => handleOpenTrainerPicker(idx)}
                          className="inline-flex min-w-[150px] flex-1 items-center gap-1.5 rounded-lg border border-[#DDD5C3] bg-white px-2.5 py-1 text-left text-xs font-medium text-slate-700 hover:border-violet-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                        >
                          <span className="truncate">{slotTrainerName}</span>
                        </button>

                        <select
                          disabled={!canEdit}
                          value={slot.status || 'PENDING'}
                          onChange={(e) => handleUpdateSlot(idx, 'status', e.target.value)}
                          className={`rounded-lg border px-2 py-1 text-[11px] font-bold focus:outline-none ${
                            slot.status === 'COMPLETED'
                              ? 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                              : 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                          }`}
                        >
                          <option value="PENDING">Pending</option>
                          <option value="COMPLETED">Completed</option>
                        </select>

                        {canEdit && !isSlotLocked && (data.schedule_slots || []).length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveSlot(idx)}
                            title="Remove day slot"
                            className="rounded p-1 text-stone-400 hover:bg-rose-50 hover:text-rose-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    );
                  })}

                  {(data.schedule_slots || []).length === 0 && (
                    <p className="py-3 text-xs italic text-stone-400">
                      No day slots configured yet. Click + Add Day Slot.
                    </p>
                  )}
                </div>
              </SheetSection>

              {/* 03 Participants & Multi-Day Attendance (Edit mode) */}
              {isEdit && (
                <SheetSection
                  id="section-attendance"
                  title={`Participants & Attendance (${participantAttendance.length})`}
                  rightSlot={
                    <div className="flex flex-wrap items-center gap-2">
                      {canEdit && hasTodaySlot && participantAttendance.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setAttendanceDrawerOpen(true)}
                          className="inline-flex items-center gap-1.5 rounded-full bg-sky-600 px-3 py-1 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-sky-700"
                        >
                          <ClipboardCheck className="h-3.5 w-3.5" />
                          {isTodayRecorded
                            ? "Update Today's Attendance"
                            : "Record Today's Attendance"}
                        </button>
                      )}
                      {!session.approved_at && canEdit && (
                        <button
                          type="button"
                          onClick={() => setAddParticipantOpen(true)}
                          className="inline-flex items-center gap-1 rounded-full border border-[#DDD5C3] bg-[#FAF7EF] px-2.5 py-1 text-xs font-medium text-slate-700 hover:border-violet-400 hover:bg-violet-50 hover:text-violet-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                        >
                          <UserPlus className="h-3.5 w-3.5" />
                          Add Participant
                        </button>
                      )}
                    </div>
                  }
                >

                  {/* Name Search Filter */}
                  {participantAttendance.length > 0 && (
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <div className="relative min-w-[220px] max-w-sm flex-1">
                        <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-stone-400" />
                        <input
                          type="text"
                          value={attendanceSearch}
                          onChange={(e) => setAttendanceSearch(e.target.value)}
                          placeholder="Search employee by name, department, or position..."
                          className="w-full rounded-xl border border-[#DDD5C3] bg-white py-1.5 pl-8 pr-8 text-xs text-slate-800 placeholder:text-stone-400 focus:border-violet-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                        />
                        {attendanceSearch && (
                          <button
                            type="button"
                            onClick={() => setAttendanceSearch('')}
                            aria-label="Clear employee search"
                            className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-stone-400 hover:text-slate-700"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                      {attendanceSearch.trim() !== '' && (
                        <span className="text-[11px] font-medium text-stone-500">
                          Showing {filteredAttendance.length} of {participantAttendance.length}
                        </span>
                      )}
                    </div>
                  )}

                  <div className="overflow-x-auto rounded-xl border border-[#E6DFCE] dark:border-slate-700">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#FAF7EF] text-stone-600 dark:bg-slate-800 dark:text-slate-300">
                        <tr>
                          <th className="px-3 py-2 font-semibold">#</th>
                          <th className="px-3 py-2 font-semibold">Employee</th>
                          {sessionDates.map((dStr, dIdx) => {
                            const slot = (data.schedule_slots || [])[dIdx];
                            const isDone = slot?.status === 'COMPLETED';
                            const isToday = dStr === todayDate;
                            const isPast = dStr < todayDate;
                            return (
                              <th key={dStr || dIdx} className="min-w-[140px] px-3 py-2 text-center font-semibold">
                                <div className="flex items-center justify-center gap-1">
                                  <span>Day {dIdx + 1}</span>
                                  {isToday ? (
                                    <span className="rounded-full bg-sky-100 px-1.5 py-0.5 text-[9px] font-bold text-sky-800 dark:bg-sky-900/70 dark:text-sky-200">
                                      Today
                                    </span>
                                  ) : isPast ? (
                                    <span className="rounded-full bg-stone-200/80 px-1.5 py-0.5 text-[9px] font-bold text-stone-600 dark:bg-slate-700 dark:text-slate-300">
                                      Locked
                                    </span>
                                  ) : (
                                    <span className="rounded-full bg-stone-100 px-1.5 py-0.5 text-[9px] font-bold text-stone-500 dark:bg-slate-700/70 dark:text-slate-400">
                                      Upcoming
                                    </span>
                                  )}
                                  {slot && canEdit && (
                                    <button
                                      type="button"
                                      onClick={() => handleSlotStatusToggle(dIdx, slot.status)}
                                      className={`rounded px-1 py-0.5 text-[9px] font-bold ${
                                        isDone
                                          ? 'bg-emerald-100 text-emerald-700'
                                          : 'bg-amber-100 text-amber-800'
                                      }`}
                                    >
                                      {isDone ? 'DONE' : 'PEND'}
                                    </button>
                                  )}
                                </div>
                                <div className="mt-0.5 font-mono text-[10px] font-normal text-stone-500">
                                  {dStr}
                                </div>
                              </th>
                            );
                          })}
                          <th className="px-3 py-2 text-center font-semibold">Overall Ratio</th>
                          {!session.approved_at && canEdit && (
                            <th className="px-3 py-2 text-center font-semibold" />
                          )}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                        {filteredAttendance.map((p, pIdx) => {
                          const ratio = getParticipantRatio(p);
                          const ratioClass =
                            ratio.pct >= 80
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : ratio.pct > 0
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-stone-500 dark:text-slate-400';

                          return (
                            <tr key={p.id}>
                              <td className="px-3 py-2 font-mono text-stone-400">{pIdx + 1}</td>
                              <td className="px-3 py-2">
                                <div className="font-semibold text-slate-900 dark:text-white">
                                  {p.user_name}
                                </div>
                                <div className="text-[11px] text-stone-500">
                                  {[p.department, p.office_position].filter(Boolean).join(' · ') || '—'}
                                </div>
                              </td>
                              {sessionDates.map((dStr) => {
                                const isToday = dStr === todayDate;
                                const isPast = dStr < todayDate;
                                const savedEntry = p.daily_attendance?.[dStr];
                                const savedStatus = savedEntry?.status;

                                if (isToday || isPast) {
                                  return (
                                    <td
                                      key={dStr}
                                      className={`px-3 py-2 text-center ${
                                        isToday ? 'bg-sky-50/30 dark:bg-sky-950/10' : ''
                                      }`}
                                    >
                                      {savedStatus === 'ATTENDED' ? (
                                        <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                                          Present
                                        </span>
                                      ) : savedStatus === 'ABSENT' ? (
                                        <div>
                                          <span className="font-semibold text-rose-700 dark:text-rose-400">
                                            Absent
                                          </span>
                                          {savedEntry?.notes && (
                                            <div
                                              className="mx-auto max-w-[140px] truncate text-[10px] text-rose-600/80 dark:text-rose-300/80"
                                              title={savedEntry.notes}
                                            >
                                              {savedEntry.notes}
                                            </div>
                                          )}
                                        </div>
                                      ) : savedStatus === 'EXCUSED' ? (
                                        <div>
                                          <span className="font-semibold text-amber-700 dark:text-amber-400">
                                            Excused
                                          </span>
                                          {savedEntry?.notes && (
                                            <div className="mx-auto max-w-[140px] truncate text-[10px] text-amber-700/80">
                                              {savedEntry.notes}
                                            </div>
                                          )}
                                        </div>
                                      ) : (
                                        <span className="italic text-stone-400">Not Recorded</span>
                                      )}
                                    </td>
                                  );
                                }

                                return (
                                  <td key={dStr} className="px-3 py-2 text-center">
                                    <span className="italic text-stone-400">Upcoming</span>
                                  </td>
                                );
                              })}
                              <td className="px-3 py-2 text-center">
                                <div className={`font-mono text-xs font-bold tabular-nums ${ratioClass}`}>
                                  {ratio.attendedDays} / {ratio.totalDays}
                                </div>
                                <div className={`text-[10px] font-semibold tabular-nums ${ratioClass}`}>
                                  {ratio.pct}%
                                </div>
                              </td>
                              {!session.approved_at && canEdit && (
                                <td className="px-3 py-2 text-center">
                                  <button
                                    type="button"
                                    onClick={() => handleRemoveParticipant(p)}
                                    className="rounded p-1 text-stone-400 hover:bg-rose-50 hover:text-rose-600"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </td>
                              )}
                            </tr>
                          );
                        })}

                        {filteredAttendance.length === 0 && (
                          <tr>
                            <td
                              colSpan={sessionDates.length + 4}
                              className="px-4 py-8 text-center text-xs italic text-stone-400"
                            >
                              {attendanceSearch.trim()
                                ? `No employees match "${attendanceSearch}".`
                                : 'No participants registered yet.'}
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </SheetSection>
              )}

              {/* 05 Test Follow-Up & Approval (Edit mode) */}
              {isEdit && (
                <SheetSection
                  id="section-followup"
                  title="Test Follow-Up & Approval"
                  helper="Approve the session once required HR settings are complete to unlock the assessment for participants."
                >
                  {session.approved_at ? (
                    <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200">
                      <div className="flex items-center gap-2 font-semibold">
                        <Unlock className="h-4 w-4 text-emerald-600" />
                        <span>
                          Approved — Assessments Unlocked ({session.approved_at.substring(0, 10)})
                        </span>
                      </div>
                      {session.approver?.name && (
                        <span>By {session.approver.name}</span>
                      )}
                    </div>
                  ) : (
                    <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
                      <div className="flex items-start gap-2">
                        <Lock className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                        <div>
                          <div className="font-semibold">Awaiting Approval — Tests Locked</div>
                          {!readiness.isComplete ? (
                            <div className="mt-0.5 text-[11px]">
                              Complete missing settings first: {readiness.missing.join(', ')}.
                            </div>
                          ) : isDirty ? (
                            <div className="mt-0.5 text-[11px]">
                              Save your pending changes before approving.
                            </div>
                          ) : (
                            <div className="mt-0.5 text-[11px]">
                              All required settings are complete. Ready to approve.
                            </div>
                          )}
                        </div>
                      </div>
                      {canEdit && (
                        <button
                          type="button"
                          disabled={!canApproveNow}
                          onClick={() => setApproveModalOpen(true)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-45"
                        >
                          <ShieldCheck className="h-3.5 w-3.5" />
                          Approve & Unlock Tests
                        </button>
                      )}
                    </div>
                  )}

                  <div className="overflow-x-auto rounded-xl border border-[#E6DFCE] dark:border-slate-700">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#FAF7EF] text-stone-600 dark:bg-slate-800 dark:text-slate-300">
                        <tr>
                          <th className="px-3 py-2 font-semibold">Participant</th>
                          <th className="px-3 py-2 text-center font-semibold">Attendance</th>
                          <th className="px-3 py-2 text-center font-semibold">Test Result</th>
                          <th className="px-3 py-2 text-center font-semibold">Score</th>
                          <th className="px-3 py-2 text-center font-semibold">Attempts</th>
                          <th className="px-3 py-2 text-right font-semibold">Link</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                        {participantAttendance.map((p) => {
                          const attempts =
                            p.assignment?.test_attempts || p.assignment?.testAttempts || [];
                          const latest =
                            p.assignment?.latest_attempt ||
                            p.assignment?.latestAttempt ||
                            attempts[0];
                          return (
                            <tr key={p.id}>
                              <td className="px-3 py-2 font-medium text-slate-900 dark:text-white">
                                {p.user_name}
                              </td>
                              <td className="px-3 py-2 text-center">{p.attendance_status}</td>
                              <td className="px-3 py-2 text-center">
                                {!latest?.submitted_at ? (
                                  <span className="text-stone-400">Pending Test</span>
                                ) : latest.result === 'PENDING_GRADING' ? (
                                  <span className="font-semibold text-amber-700">
                                    Pending Grading
                                  </span>
                                ) : latest.result === 'PASSED' ? (
                                  <span className="font-bold text-emerald-700">PASSED</span>
                                ) : (
                                  <span className="font-bold text-rose-700">FAILED</span>
                                )}
                              </td>
                              <td className="px-3 py-2 text-center font-mono tabular-nums">
                                {latest?.submitted_at && latest.result !== 'PENDING_GRADING'
                                  ? `${latest.percentage}%`
                                  : '—'}
                              </td>
                              <td className="px-3 py-2 text-center font-mono">
                                {attempts.length}
                              </td>
                              <td className="px-3 py-2 text-right">
                                {p.assignment?.id && latest?.submitted_at ? (
                                  <Link
                                    href={
                                      latest.result === 'PENDING_GRADING'
                                        ? `/training/attempts/${latest.id}/grade`
                                        : `/training/assignments/${p.assignment.id}/scorecard`
                                    }
                                    className="font-semibold text-violet-700 hover:underline dark:text-violet-300"
                                  >
                                    {latest.result === 'PENDING_GRADING'
                                      ? 'Grade'
                                      : 'Scorecard'}
                                  </Link>
                                ) : (
                                  <span className="text-stone-300">—</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                        {participantAttendance.length === 0 && (
                          <tr>
                            <td
                              colSpan={6}
                              className="px-4 py-6 text-center text-xs italic text-stone-400"
                            >
                              No participants yet.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </SheetSection>
              )}
            </div>
          </article>

          {/* Right Sticky Sidebar */}
          <aside className="w-full shrink-0 space-y-5 lg:sticky lg:top-16 lg:w-52 xl:w-56">
            <div>
              <div className="mb-2 text-[11px] font-semibold uppercase tracking-widest text-stone-500 dark:text-slate-400">
                Actions
              </div>
              <div className="flex flex-col gap-2">
                {canEdit && (
                  <button
                    type="submit"
                    disabled={processing}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-violet-700 px-3 py-2 text-xs font-semibold text-white shadow-sm hover:bg-violet-800 disabled:opacity-50"
                  >
                    {processing ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Save className="h-3.5 w-3.5" />
                    )}
                    {isEdit ? 'Save Session' : 'Create Session'}
                  </button>
                )}

                {isEdit && !session.approved_at && canEdit && (
                  <button
                    type="button"
                    disabled={!canApproveNow}
                    onClick={() => setApproveModalOpen(true)}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Approve & Unlock
                  </button>
                )}

                {isEdit && permissions?.can_delete && (
                  <button
                    type="button"
                    disabled={(session.attempt_results_count ?? 0) > 0}
                    onClick={handleDeleteSession}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50/70 px-3 py-2 text-xs font-medium text-rose-700 hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-300"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete Session
                  </button>
                )}
              </div>
            </div>

            <div>
              <div className="mb-2 text-[11px] font-semibold uppercase tracking-widest text-stone-500 dark:text-slate-400">
                Summary
              </div>
              <div className="space-y-1.5 border-l border-[#E0D9C8] pl-3 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-400">
                <div className="flex items-center justify-between gap-2">
                  <span>Setup</span>
                  <strong
                    className={
                      readiness.isComplete
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-amber-700 dark:text-amber-400'
                    }
                  >
                    {readiness.isComplete ? 'Ready' : `${readiness.missing.length} missing`}
                  </strong>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span>Channel</span>
                  <strong className="capitalize text-slate-900 dark:text-white">
                    {data.channel === 'online'
                      ? 'Online'
                      : data.channel === 'ground'
                      ? 'On-Ground'
                      : 'Not set'}
                  </strong>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span>Duration</span>
                  <strong className="tabular-nums text-slate-900 dark:text-white">
                    {data.duration_days || 1} day(s)
                  </strong>
                </div>
                {isEdit && (
                  <>
                    <div className="flex items-center justify-between gap-2">
                      <span>Attended</span>
                      <strong className="tabular-nums text-slate-900 dark:text-white">
                        {followUpStats.attended} / {followUpStats.total}{' '}
                        <span className="text-[10.5px] font-semibold text-stone-500">
                          ({followUpStats.attendedPct}%)
                        </span>
                      </strong>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span>Passed</span>
                      <strong className="tabular-nums text-emerald-700 dark:text-emerald-400">
                        {followUpStats.passed} / {followUpStats.total}
                      </strong>
                    </div>
                    {followUpStats.pendingGrading > 0 && (
                      <div className="flex items-center justify-between gap-2">
                        <span>To Grade</span>
                        <strong className="tabular-nums text-amber-700 dark:text-amber-400">
                          {followUpStats.pendingGrading}
                        </strong>
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          </aside>
        </form>
      </div>

      {/* Modals */}
      <UserSelectModal
        open={trainerModalOpen}
        onClose={() => setTrainerModalOpen(false)}
        onSelect={handleTrainerSelected}
        title="Select Trainer / Instructor"
        subtitle={
          typeof trainerTarget === 'number'
            ? `Select trainer for Day ${trainerTarget + 1}`
            : 'Select primary trainer for this session'
        }
        users={allActiveUsers}
        departments={departments}
        currentUserName={auth_user?.name || ''}
      />

      <UserSelectModal
        open={addParticipantOpen}
        onClose={() => setAddParticipantOpen(false)}
        onSelect={handleAddParticipant}
        title="Add Participant to Session"
        subtitle={`Register employee for ${session?.session_code || ''}`}
        users={allActiveUsers}
        departments={departments}
        currentUserName={auth_user?.name || ''}
      />

      {approveModalOpen && (
        <div className="fixed inset-0 z-[1400] flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]">
          <div className="w-full max-w-md space-y-4 rounded-2xl border border-[#E6DFCE] bg-[#FFFDF7] p-6 shadow-2xl dark:border-slate-700 dark:bg-slate-900">
            <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="h-5 w-5" />
              <h3 className="text-base font-bold">Approve & Unlock Tests</h3>
            </div>
            <p className="text-xs leading-5 text-slate-600 dark:text-slate-300">
              Approving <strong>{session?.session_code}</strong> confirms session settings are complete and unlocks the assessment for participating employees.
            </p>
            <textarea
              rows={3}
              value={approvalNotes}
              onChange={(e) => setApprovalNotes(e.target.value)}
              placeholder="Optional remarks..."
              className="w-full rounded-lg border border-[#DDD5C3] bg-white px-3 py-2 text-xs text-slate-800 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setApproveModalOpen(false)}
                className="rounded-lg border border-[#DDD5C3] px-3 py-1.5 text-xs font-medium text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleApproveConfirm}
                className="rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                Confirm Approval
              </button>
            </div>
          </div>
        </div>
      )}

      <TodayAttendanceDrawer
        open={attendanceDrawerOpen}
        onClose={() => setAttendanceDrawerOpen(false)}
        session={session}
        todayDate={todayDate}
        todaySlotIndex={todaySlotIndex}
        participants={participantAttendance}
      />

      <SessionManualModal open={manualOpen} onClose={() => setManualOpen(false)} />
    </div>
  );
}

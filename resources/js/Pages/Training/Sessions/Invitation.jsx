import React, { useMemo, useState } from 'react';
import { Head, Link, usePage } from '@inertiajs/react';
import toast, { Toaster } from 'react-hot-toast';
import {
  AlertTriangle,
  BookOpen,
  Calendar,
  Check,
  Clock,
  Copy,
  ExternalLink,
  History,
  Link2,
  MapPin,
  Printer,
  User,
  Video,
} from 'lucide-react';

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

function formatDateWithWeekday(dateStr) {
  if (!dateStr) return 'TBD';
  const parts = String(dateStr).substring(0, 10).split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return String(dateStr);
  const dt = new Date(parts[0], parts[1] - 1, parts[2]);
  return dt.toLocaleDateString('en-US', {
    weekday: 'short',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function formatTime(timeStr) {
  if (!timeStr) return 'TBD';
  const match = String(timeStr).match(/^(\d{1,2}):(\d{2})/);
  if (!match) return timeStr;
  const hour = Number(match[1]);
  const minute = match[2];
  const suffix = hour >= 12 ? 'PM' : 'AM';
  const h12 = hour % 12 || 12;
  return `${h12}:${minute} ${suffix}`;
}

async function copyTextToClipboard(text) {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to textarea fallback
    }
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export default function SessionInvitation({ invitation }) {
  const { auth } = usePage().props;
  const [copiedPage, setCopiedPage] = useState(false);
  const [copiedMeet, setCopiedMeet] = useState(false);

  const isOnline = invitation?.channel === 'online';
  const isGround = invitation?.channel === 'ground';
  const isCancelled = invitation?.status === 'CANCELLED';

  const scheduleRows = useMemo(() => {
    if (Array.isArray(invitation?.schedule_slots) && invitation.schedule_slots.length > 0) {
      return invitation.schedule_slots;
    }
    if (invitation?.start_date || invitation?.scheduled_at) {
      const dateStr = invitation.start_date
        ? invitation.start_date
        : invitation.scheduled_at.substring(0, 10);
      const timeStr = invitation.scheduled_at
        ? invitation.scheduled_at.substring(11, 16)
        : '';
      return [
        {
          id: 'default_slot',
          date: dateStr,
          time: timeStr,
          trainer_name: invitation?.trainer?.name || null,
          status: invitation?.status === 'COMPLETED' ? 'COMPLETED' : 'PENDING',
          notes: 'Day 1',
        },
      ];
    }
    return [];
  }, [invitation]);

  const scheduleSummary = useMemo(() => {
    const start = invitation?.start_date;
    const end = invitation?.end_date;
    const days = invitation?.duration_days || scheduleRows.length || 1;
    if (!start) return 'To Be Announced';
    const range =
      end && end !== start
        ? `${formatDateWithWeekday(start)} — ${formatDateWithWeekday(end)}`
        : formatDateWithWeekday(start);
    return `${range} · ${days} day${days > 1 ? 's' : ''}`;
  }, [invitation, scheduleRows.length]);

  const placeLabel = useMemo(() => {
    if (!isGround) return '';
    return invitation?.place?.full_label || invitation?.place?.name || '';
  }, [isGround, invitation?.place]);

  const training = invitation?.training || null;
  const documents = Array.isArray(training?.documents) ? training.documents : [];
  const hasOverview = Boolean(training?.description) || documents.length > 0;

  const handleCopyPageLink = async () => {
    const url = typeof window !== 'undefined' ? window.location.href : '';
    if (!url) return;
    const ok = await copyTextToClipboard(url);
    if (ok) {
      setCopiedPage(true);
      toast.success('Invitation link copied!');
      setTimeout(() => setCopiedPage(false), 2000);
    } else {
      toast.error('Could not copy link. Please copy it from the address bar.');
    }
  };

  const handleCopyMeetLink = async () => {
    if (!invitation?.meeting_link) return;
    const ok = await copyTextToClipboard(invitation.meeting_link);
    if (ok) {
      setCopiedMeet(true);
      toast.success('Meeting link copied!');
      setTimeout(() => setCopiedMeet(false), 2000);
    } else {
      toast.error('Could not copy meeting link.');
    }
  };

  return (
    <div className="min-h-screen bg-[#F5F1E6] text-slate-900 dark:bg-slate-950 dark:text-slate-100 print:bg-white">
      <Head title={`Invitation — ${invitation?.title || invitation?.session_code || 'Training'}`} />
      <Toaster position="top-right" />

      {/* Sticky Top Toolbar */}
      <header className="sticky top-0 z-10 border-b border-[#E6DFCE] bg-[#FAF7EF]/95 px-3 py-2.5 backdrop-blur dark:border-slate-800 dark:bg-slate-900/90 print:hidden sm:px-6">
        <div className="mx-auto flex w-full max-w-[920px] flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="rounded-lg bg-violet-100 p-1.5 text-violet-700 dark:bg-violet-950/60 dark:text-violet-300">
              <Calendar className="h-4 w-4" />
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
              <span className="font-semibold text-slate-900 dark:text-white">
                Training Invitation
              </span>
              {invitation?.session_code && (
                <>
                  <span className="text-stone-400">/</span>
                  <span className="font-mono text-[11px] font-medium text-stone-600 dark:text-slate-300">
                    {invitation.session_code}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            {auth?.user && (
              <Link
                href="/training/my-trainings"
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#DDD5C3] bg-[#FFFDF8] px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-[#F5F1E6] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <BookOpen className="h-3.5 w-3.5 text-violet-600 dark:text-violet-400" />
                My Trainings
              </Link>
            )}
            <button
              type="button"
              onClick={handleCopyPageLink}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#DDD5C3] bg-[#FFFDF8] px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-[#F5F1E6] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              {copiedPage ? (
                <Check className="h-3.5 w-3.5 text-emerald-600" />
              ) : (
                <Link2 className="h-3.5 w-3.5 text-violet-700 dark:text-violet-300" />
              )}
              {copiedPage ? 'Copied' : 'Copy Link'}
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#DDD5C3] bg-[#FFFDF8] px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-[#F5F1E6] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <Printer className="h-3.5 w-3.5 text-stone-600 dark:text-slate-300" />
              Print
            </button>
          </div>
        </div>
      </header>

      {/* Centered Warm-Ivory A4 Invitation Sheet */}
      <main className="mx-auto w-full max-w-[820px] px-3 py-6 sm:px-6 sm:py-10 print:max-w-none print:p-0">
        <article className="rounded-sm bg-[#FFFDF7] px-6 py-8 shadow-sm ring-1 ring-[#E6DFCE] dark:bg-slate-900 dark:ring-slate-800 sm:px-10 sm:py-11 print:rounded-none print:bg-white print:shadow-none print:ring-0">
          {/* Header */}
          <header className="border-b border-[#EAE3D2] pb-6 dark:border-slate-800">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[11px] font-semibold uppercase tracking-widest text-violet-600 dark:text-violet-400">
                Official Training Invitation
              </p>
              <div className="flex flex-wrap items-center gap-2">
                {invitation?.session_code && (
                  <span className="rounded-md bg-[#F2EDE0] px-2 py-0.5 font-mono text-[10.5px] font-semibold text-stone-700 dark:bg-slate-800 dark:text-slate-300">
                    {invitation.session_code}
                  </span>
                )}
                {invitation?.parent_session && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-violet-50 px-2.5 py-0.5 text-[10px] font-bold text-violet-700 ring-1 ring-violet-200 dark:bg-violet-950/50 dark:text-violet-300">
                    <History className="h-3 w-3" />
                    Remedial · {invitation.parent_session.session_code}
                  </span>
                )}
                <span
                  className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                    STATUS_BADGE_CLASSES[invitation?.status] || STATUS_BADGE_CLASSES.PENDING
                  }`}
                >
                  {invitation?.status || 'PENDING'}
                </span>
              </div>
            </div>

            <h1 className="mt-3 text-2xl font-bold leading-relaxed tracking-tight text-slate-900 dark:text-white sm:text-3xl">
              {invitation?.title || training?.title || 'Training Session'}
            </h1>

            {isCancelled && (
              <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
                <div>
                  This training session has been <strong>cancelled</strong>. Please check with HR or your trainer for the rescheduled date.
                </div>
              </div>
            )}
          </header>

          {/* Sections */}
          <div className="divide-y divide-stone-100 dark:divide-slate-800/80">
            {/* 01 Session Details */}
            <section className="py-6">
              <div className="mb-3 flex items-center gap-2">
                <span className="flex h-5 w-5 items-center justify-center rounded-full bg-violet-700 text-[10px] font-bold text-white">
                  01
                </span>
                <h2 className="text-[15px] font-semibold tracking-tight text-slate-900 dark:text-slate-100">
                  Session Details
                </h2>
              </div>

              <div className="divide-y divide-stone-100 dark:divide-slate-800/80">
                {/* Training Program */}
                {training && (
                  <div className="flex flex-col gap-1 py-2.5 sm:flex-row sm:items-center sm:gap-4">
                    <span className="w-40 shrink-0 text-xs font-medium text-stone-500 dark:text-slate-400">
                      Training Program
                    </span>
                    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-sm text-slate-800 dark:text-slate-100">
                      <span className="rounded bg-sky-50 px-1.5 py-0.5 font-mono text-[11px] font-bold text-sky-700 ring-1 ring-sky-200 dark:bg-sky-950/60 dark:text-sky-300 dark:ring-sky-800">
                        {training.code}
                      </span>
                      <span className="font-semibold leading-relaxed">{training.title}</span>
                      {training.category_name && (
                        <span className="rounded-full bg-[#F2EDE0] px-2.5 py-0.5 text-[11px] font-medium text-stone-700 dark:bg-slate-800 dark:text-slate-300">
                          {training.category_name}
                        </span>
                      )}
                    </div>
                  </div>
                )}

                {/* Schedule Range */}
                <div className="flex flex-col gap-1 py-2.5 sm:flex-row sm:items-center sm:gap-4">
                  <span className="w-40 shrink-0 text-xs font-medium text-stone-500 dark:text-slate-400">
                    Date &amp; Duration
                  </span>
                  <div className="flex min-w-0 flex-1 items-center gap-2 text-sm font-medium text-slate-800 dark:text-slate-100">
                    <Calendar className="h-4 w-4 shrink-0 text-stone-400" />
                    <span>{scheduleSummary}</span>
                  </div>
                </div>

                {/* Lead Trainer */}
                <div className="flex flex-col gap-1 py-2.5 sm:flex-row sm:items-center sm:gap-4">
                  <span className="w-40 shrink-0 text-xs font-medium text-stone-500 dark:text-slate-400">
                    Lead Trainer
                  </span>
                  <div className="flex min-w-0 flex-1 items-center gap-2 text-sm font-medium text-slate-800 dark:text-slate-100">
                    <User className="h-4 w-4 shrink-0 text-stone-400" />
                    <span>{invitation?.trainer?.name || 'To Be Assigned'}</span>
                  </div>
                </div>

                {/* Sharp-Cap Channel & Location Row */}
                <div className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:gap-4">
                  <span className="w-40 shrink-0 text-xs font-medium text-stone-500 dark:text-slate-400">
                    Channel &amp; Location
                  </span>
                  <div className="min-w-0 flex-1">
                    {isOnline ? (
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span className="inline-flex shrink-0 items-center gap-1.5 rounded-none border border-sky-300 bg-sky-50 px-2.5 py-1 text-xs font-bold uppercase tracking-wide text-sky-800 dark:border-sky-700 dark:bg-sky-950/60 dark:text-sky-200">
                          <Video className="h-3.5 w-3.5" />
                          Online
                        </span>
                        {invitation?.meeting_link ? (
                          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                            <a
                              href={invitation.meeting_link}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-sky-700 print:hidden"
                            >
                              Join Meeting
                              <ExternalLink className="h-3.5 w-3.5" />
                            </a>
                            <button
                              type="button"
                              onClick={handleCopyMeetLink}
                              title="Copy Meeting Link"
                              className="inline-flex items-center gap-1 rounded-lg border border-[#DDD5C3] bg-[#FFFDF8] px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-[#F5F1E6] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 print:hidden"
                            >
                              {copiedMeet ? (
                                <Check className="h-3.5 w-3.5 text-emerald-600" />
                              ) : (
                                <Copy className="h-3.5 w-3.5 text-stone-500" />
                              )}
                              {copiedMeet ? 'Copied' : 'Copy'}
                            </button>
                            <span className="break-all font-mono text-[11px] text-stone-500 dark:text-slate-400">
                              {invitation.meeting_link}
                            </span>
                          </div>
                        ) : (
                          <span className="text-sm text-stone-500 dark:text-slate-400">
                            Meeting link to be announced
                          </span>
                        )}
                      </div>
                    ) : isGround ? (
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span className="inline-flex shrink-0 items-center gap-1.5 rounded-none border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-xs font-bold uppercase tracking-wide text-emerald-800 dark:border-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-200">
                          <MapPin className="h-3.5 w-3.5" />
                          On-Ground
                        </span>
                        <div className="min-w-0 flex-1 text-sm text-slate-800 dark:text-slate-100">
                          <span className="font-semibold">
                            {placeLabel || invitation?.venue || 'Physical venue to be announced'}
                          </span>
                          {placeLabel && invitation?.venue && (
                            <span className="ml-2 text-xs text-stone-500 dark:text-slate-400">
                              · {invitation.venue}
                            </span>
                          )}
                        </div>
                      </div>
                    ) : (
                      <span className="text-sm text-stone-500 dark:text-slate-400">
                        To Be Announced
                      </span>
                    )}
                  </div>
                </div>

                {/* Assessment Passing Score */}
                {training?.passing_score !== null && training?.passing_score !== undefined && (
                  <div className="flex flex-col gap-1 py-2.5 sm:flex-row sm:items-center sm:gap-4">
                    <span className="w-40 shrink-0 text-xs font-medium text-stone-500 dark:text-slate-400">
                      Assessment Pass Score
                    </span>
                    <div className="min-w-0 flex-1 text-sm font-semibold text-slate-800 dark:text-slate-100">
                      {training.passing_score}%
                    </div>
                  </div>
                )}
              </div>
            </section>

            {/* 02 Program Overview & Reference Documents */}
            {hasOverview && (
              <section className="py-6">
                <div className="mb-3 flex items-center gap-2">
                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-violet-700 text-[10px] font-bold text-white">
                    02
                  </span>
                  <h2 className="text-[15px] font-semibold tracking-tight text-slate-900 dark:text-slate-100">
                    Program Overview &amp; References
                  </h2>
                </div>

                {training?.description && (
                  <p className="whitespace-pre-line text-sm leading-[1.85] text-slate-700 dark:text-slate-200">
                    {training.description}
                  </p>
                )}

                {documents.length > 0 && (
                  <div className={training?.description ? 'mt-4' : ''}>
                    <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-slate-400">
                      Reference Study Documents
                    </div>
                    <p className="text-sm leading-[1.85] text-slate-800 dark:text-slate-200">
                      {documents.map((doc, idx) => (
                        <React.Fragment key={doc.id || idx}>
                          {idx > 0 && (
                            <span className="mx-2 text-stone-400 dark:text-slate-500">/</span>
                          )}
                          <span className="font-medium">{doc.title}</span>
                        </React.Fragment>
                      ))}
                    </p>
                  </div>
                )}
              </section>
            )}

            {/* 03 Schedule & Timetable */}
            <section className="py-6">
              <div className="mb-3 flex items-center gap-2">
                <span className="flex h-5 w-5 items-center justify-center rounded-full bg-violet-700 text-[10px] font-bold text-white">
                  {hasOverview ? '03' : '02'}
                </span>
                <h2 className="text-[15px] font-semibold tracking-tight text-slate-900 dark:text-slate-100">
                  Schedule &amp; Timetable
                </h2>
              </div>

              {scheduleRows.length > 0 ? (
                <div className="overflow-hidden rounded-xl border border-[#E6DFCE] bg-[#FAF7EF]/60 dark:border-slate-800 dark:bg-slate-800/30">
                  <div className="divide-y divide-[#E6DFCE] dark:divide-slate-800">
                    {scheduleRows.map((slot, idx) => (
                      <div
                        key={slot.id || idx}
                        className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="flex flex-wrap items-center gap-3">
                          <span className="inline-flex min-w-[60px] items-center justify-center rounded-md bg-violet-100 px-2 py-1 text-[11px] font-bold text-violet-800 dark:bg-violet-950/60 dark:text-violet-300">
                            Day {idx + 1}
                          </span>
                          <div>
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm font-semibold text-slate-900 dark:text-white">
                              <span>{formatDateWithWeekday(slot.date)}</span>
                              <span className="inline-flex items-center gap-1 text-xs font-medium text-stone-600 dark:text-slate-300">
                                <Clock className="h-3.5 w-3.5 text-stone-400" />
                                {formatTime(slot.time)}
                              </span>
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-stone-500 dark:text-slate-400">
                              <span>
                                Trainer:{' '}
                                <strong className="font-medium text-slate-700 dark:text-slate-200">
                                  {slot.trainer_name || invitation?.trainer?.name || 'To Be Assigned'}
                                </strong>
                              </span>
                              {slot.notes && slot.notes !== `Day ${idx + 1}` && (
                                <>
                                  <span>·</span>
                                  <span className="leading-[1.7]">{slot.notes}</span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>

                        <span
                          className={`inline-flex w-fit items-center rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                            slot.status === 'COMPLETED'
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                              : 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                          }`}
                        >
                          {slot.status || 'PENDING'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-[#DDD5C3] bg-[#FAF7EF]/50 px-4 py-6 text-center text-xs text-stone-500 dark:border-slate-700 dark:bg-slate-800/30 dark:text-slate-400">
                  Schedule dates and times will be announced soon.
                </div>
              )}
            </section>
          </div>

          {/* Footer Note */}
          <footer className="mt-2 border-t border-[#EAE3D2] pt-5 text-xs leading-relaxed text-stone-500 dark:border-slate-800 dark:text-slate-400">
            <p>
              Please arrive at the venue or join the online meeting link{' '}
              <strong className="text-slate-700 dark:text-slate-200">10 minutes early</strong>.
              If you have any questions regarding this training session, please contact the HR team or your assigned trainer.
            </p>
          </footer>
        </article>
      </main>
    </div>
  );
}

import React, { useEffect, useState } from 'react';
import {
  BookOpenCheck,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Lightbulb,
  MapPin,
  ShieldCheck,
  Video,
  X,
} from 'lucide-react';

const TABS = [
  {
    id: 'overview',
    label: 'ခြုံငုံလမ်းညွှန်',
    sublabel: 'Overview',
    icon: BookOpenCheck,
    accent: 'text-violet-700 dark:text-violet-300',
  },
  {
    id: 'setup',
    label: 'Channel & Place',
    sublabel: 'သင်တန်းပုံစံနှင့်နေရာ',
    icon: MapPin,
    accent: 'text-emerald-600 dark:text-emerald-400',
  },
  {
    id: 'schedule',
    label: 'Schedule Slots',
    sublabel: 'ရက်အလိုက်အစီအစဉ်',
    icon: Calendar,
    accent: 'text-sky-600 dark:text-sky-400',
  },
  {
    id: 'attendance',
    label: 'Attendance',
    sublabel: 'တက်ရောက်မှုမှတ်တမ်း',
    icon: ClipboardCheck,
    accent: 'text-amber-600 dark:text-amber-400',
  },
  {
    id: 'approval',
    label: 'Approval & Test',
    sublabel: 'အတည်ပြုခြင်းနှင့် စာမေးပွဲ',
    icon: ShieldCheck,
    accent: 'text-indigo-600 dark:text-indigo-400',
  },
];

function StepList({ steps }) {
  return (
    <div className="space-y-2">
      <h4 className="text-xs font-bold uppercase tracking-wider text-stone-500 dark:text-slate-400">
        အဆင့်ဆင့် လုပ်ဆောင်ရန်
      </h4>
      <ol className="space-y-2">
        {steps.map((step, idx) => (
          <li
            key={idx}
            className="flex items-start gap-2.5 text-[13.5px] leading-7 text-slate-700 dark:text-slate-200"
          >
            <span className="mt-1 inline-flex h-5 shrink-0 items-center justify-center rounded-full bg-[#EFE9DA] px-2 text-[10.5px] font-bold text-stone-700 dark:bg-slate-800 dark:text-slate-200">
              အဆင့် {idx + 1}
            </span>
            <span>{step}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

function TipBox({ children }) {
  return (
    <div className="flex items-start gap-2.5 rounded-xl border border-amber-200/80 bg-amber-50/70 px-3.5 py-2.5 text-[12.5px] leading-7 text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/30 dark:text-amber-200">
      <Lightbulb className="mt-1.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
      <div>
        <strong className="mr-1.5">သတိပြုရန်:</strong>
        {children}
      </div>
    </div>
  );
}

function ManualContent({ tabId }) {
  if (tabId === 'overview') {
    return (
      <div className="space-y-5">
        <div>
          <h3 className="text-lg font-bold leading-relaxed text-slate-900 dark:text-white">
            Training Session စီမံခန့်ခွဲမှု လမ်းညွှန်
          </h3>
          <p className="mt-1 text-[13.5px] leading-7 text-slate-600 dark:text-slate-300">
            ဤစာမျက်နှာတွင် သင်တန်းချိန်ဇယား၊ သင်ကြားမည့် ဆရာ/နည်းပြ၊ Online / On-Ground နေရာ၊ နေ့စဉ်တက်ရောက်မှုနှင့် စာမေးပွဲဖြေဆိုခွင့် အတည်ပြုချက်များကို တစ်နေရာတည်းတွင် စီမံနိုင်ပါသည်။
          </p>
        </div>

        <StepList
          steps={[
            <>
              <strong>HR Setup Readiness ကို ဖြည့်ပါ</strong> — သင်တန်းကို <em>Open</em> သို့မဟုတ် <em>Approve</em> မလုပ်မီ <strong>Training Date</strong>၊ <strong>Trainer</strong>၊ <strong>Channel</strong> နှင့် <strong>Meet Link / Training Place</strong> ၄ မျိုးလုံး ပြည့်စုံနေရပါမည်။
            </>,
            <>
              <strong>Schedule Slots သတ်မှတ်ပါ</strong> — တစ်ရက်ထက်ပိုသော သင်တန်းများအတွက် ရက်အလိုက် အချိန်နှင့် ဆရာ/နည်းပြကို <strong>+ Add Day Slot</strong> ဖြင့် ထည့်သွင်းပါ။
            </>,
            <>
              <strong>တက်ရောက်မှု (Attendance) မှတ်တမ်းတင်ပါ</strong> — ယနေ့ကျင်းပမည့် သင်တန်းရက်အတွက်သာ မှတ်တမ်းတင်ခွင့်ရှိပြီး မပျက်ကွက်သူများသည် မူလအားဖြင့် <strong>Present</strong> အဖြစ် ရှိနေပါမည်။
            </>,
            <>
              <strong>Approve &amp; Unlock Tests နှိပ်ပါ</strong> — အချက်အလက်ပြည့်စုံပြီး သိမ်းဆည်းပြီးပါက <strong>Approve &amp; Unlock</strong> နှိပ်၍ ပါဝင်သူများ စာမေးပွဲဖြေဆိုနိုင်အောင် ဖွင့်ပေးပါ။
            </>,
          ]}
        />

        <TipBox>
          <strong>Announcement PDF</strong>၊ <strong>Copy Invite Link</strong> (သင်တန်းသားများထံ ဖိတ်ကြားလင့်ခ် မျှဝေရန် — Participants နှင့် Test Follow-Up ဇယား မပါဝင်ပါ)၊ <strong>Preview</strong> နှင့် <strong>Back to Sessions</strong> ခလုတ်များကို အပေါ်ဆုံး App Bar တွင် အချိန်မရွေး နှိပ်နိုင်ပါသည်။
        </TipBox>
      </div>
    );
  }

  if (tabId === 'setup') {
    return (
      <div className="space-y-5">
        <div>
          <h3 className="text-lg font-bold leading-relaxed text-slate-900 dark:text-white">
            Channel နှင့် Training Place သတ်မှတ်နည်း
          </h3>
          <p className="mt-1 text-[13.5px] leading-7 text-slate-600 dark:text-slate-300">
            သင်တန်းပို့ချမည့် ပုံစံအလိုက် <strong>Online</strong> သို့မဟုတ် <strong>On-Ground</strong> တစ်ခုကို မဖြစ်မနေ ရွေးချယ်ရပါမည်။
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-2 rounded-xl border border-sky-200 bg-sky-50/50 p-4 dark:border-sky-900 dark:bg-sky-950/20">
            <div className="flex items-center gap-2 text-sm font-bold text-sky-900 dark:text-sky-200">
              <Video className="h-4 w-4 text-sky-600" />
              Online Session
            </div>
            <p className="text-xs leading-6 text-slate-700 dark:text-slate-300">
              Google Meet / Zoom စသည့် <strong>Meeting Link</strong> ကို အပြည့်အစုံ (<code>https://...</code>) ထည့်သွင်းရပါမည်။
            </p>
          </div>

          <div className="space-y-2 rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 dark:border-emerald-900 dark:bg-emerald-950/20">
            <div className="flex items-center gap-2 text-sm font-bold text-emerald-900 dark:text-emerald-200">
              <MapPin className="h-4 w-4 text-emerald-600" />
              On-Ground Session
            </div>
            <p className="text-xs leading-6 text-slate-700 dark:text-slate-300">
              သီးသန့် <strong>Training Place</strong> (Branch + Location + နေရာအမည်) ကို ရွေးချယ်ရပါမည်။ စာရင်းထဲမရှိပါက <strong>+ New Place</strong> နှိပ်၍ ချက်ချင်း ထည့်နိုင်ပါသည်။
            </p>
          </div>
        </div>

        <TipBox>
          <strong>Online</strong> ရွေးထားပါက Training Place ကို အလိုအလျောက် ရှင်းလင်းပေးပြီး၊ <strong>On-Ground</strong> ရွေးထားပါက Meeting Link ကို ရှင်းလင်းပေးပါမည်။
        </TipBox>
      </div>
    );
  }

  if (tabId === 'schedule') {
    return (
      <div className="space-y-5">
        <div>
          <h3 className="text-lg font-bold leading-relaxed text-slate-900 dark:text-white">
            ရက်အလိုက် အချိန်ဇယား (Schedule Slots)
          </h3>
          <p className="mt-1 text-[13.5px] leading-7 text-slate-600 dark:text-slate-300">
            သင်တန်းရက်တစ်ရက်ချင်းစီအတွက် ရက်စွဲ၊ အချိန်၊ သင်ကြားမည့် ဆရာ/နည်းပြနှင့် ပြီးစီးမှုအခြေအနေကို သတ်မှတ်နိုင်ပါသည်။
          </p>
        </div>

        <StepList
          steps={[
            <>
              <strong>Primary Trainer ရွေးပါ</strong> — <em>Session Info</em> တွင် အဓိကသင်တန်းဆရာကို ရွေးထားပါ။
            </>,
            <>
              <strong>+ Add Day Slot နှိပ်ပါ</strong> — ရက်များထပ်ထည့်ပါက Start Date၊ End Date နှင့် Duration Days ကို စနစ်က အလိုအလျောက် တွက်ချက်ပေးပါမည်။
            </>,
            <>
              <strong>Slot Status ပြောင်းပါ</strong> — ထိုနေ့သင်တန်းပြီးသွားပါက <strong>Pending</strong> မှ <strong>Completed</strong> သို့ ပြောင်းလဲမှတ်တမ်းတင်နိုင်ပါသည်။ Attendance မှတ်တမ်းတင်ပြီးသော slot ၏ ရက်စွဲနှင့် အချိန်ကို ပြန်ပြင်၍ မရပါ။
            </>,
          ]}
        />
      </div>
    );
  }

  if (tabId === 'attendance') {
    return (
      <div className="space-y-5">
        <div>
          <h3 className="text-lg font-bold leading-relaxed text-slate-900 dark:text-white">
            တက်ရောက်မှုမှတ်တမ်း (Attendance Flow)
          </h3>
          <p className="mt-1 text-[13.5px] leading-7 text-slate-600 dark:text-slate-300">
            တက်ရောက်မှုကို မြန်ဆန်တိကျစွာ မှတ်တမ်းတင်နိုင်ရန် Dropdown မသုံးဘဲ စာသားသီးသန့်နှင့် ပျက်ကွက်သူရွေးချယ်သည့် စနစ်ကို အသုံးပြုထားပါသည်။
          </p>
        </div>

        <StepList
          steps={[
            <>
              <strong>ယနေ့သင်တန်းရက်အတွက်သာ မှတ်တမ်းတင်နိုင်သည်</strong> — မနေ့က (Past) နှင့် မနက်ဖြန်/နောက်ရက် (Upcoming) slot များကို ပြင်ဆင်ခွင့် ပိတ်ထားပါသည်။ <strong>Today</strong> အမှတ်အသားပါသော ရက်ကိုသာ သိမ်းဆည်းနိုင်ပါမည်။
            </>,
            <>
              <strong>အမည်ဖြင့် ရှာဖွေပါ</strong> — သင်တန်းသားများစွာ ရှိပါက အပေါ်ရှိ Search box တွင် အမည်၊ ဌာန သို့မဟုတ် ရာထူး ရိုက်၍ အမြန်ရှာနိုင်ပါသည်။
            </>,
            <>
              <strong>Record / Update Today&apos;s Attendance နှိပ်ပါ</strong> — ညာဘက်တွင် Drawer ကျယ်ကျယ် ပွင့်လာပါမည်။ ဝန်ထမ်းအားလုံး မူလအားဖြင့် <strong>Present</strong> ဖြစ်နေပြီး ပျက်ကွက်သူဘေးရှိ <strong>Mark Absent</strong> နှိပ်၍ <strong>အကြောင်းပြချက် ၁ ခု</strong> မဖြစ်မနေ ဖြည့်သွင်းပါ (ဥပမာ Medical Leave, Work Duty)။
            </>,
            <>
              <strong>Save Today&apos;s Attendance နှိပ်ပါ</strong> — Drawer အောက်ခြေမှ သိမ်းဆည်းပြီးပါက ဇယား၏ Overall Ratio ကော်လံတွင် <strong>တက်ရောက်မှုအချိုး</strong> ဥပမာ <code>2 / 3 (67%)</code> ကို အလိုအလျောက် ပြသပေးပါမည်။
            </>,
          ]}
        />

        <TipBox>
          ပျက်ကွက်သူအဖြစ် မှတ်သားပြီးနောက် မှားယွင်းပါက ယနေ့ရက်မကုန်မီ <strong>Edit reason</strong> သို့မဟုတ် <strong>Set Present</strong> နှိပ်၍ ပြန်ပြင်နိုင်ပါသည်။ နောက်နေ့ရောက်ပါက ပြင်ဆင်၍ မရတော့ပါ။
        </TipBox>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div>
        <h3 className="text-lg font-bold leading-relaxed text-slate-900 dark:text-white">
          အတည်ပြုခြင်းနှင့် စာမေးပွဲ Follow-Up
        </h3>
        <p className="mt-1 text-[13.5px] leading-7 text-slate-600 dark:text-slate-300">
          HR Readiness အချက်အလက်အားလုံး ပြည့်စုံပြီး သိမ်းဆည်းပြီးမှသာ သင်တန်းကို အတည်ပြု၍ စာမေးပွဲ ဖွင့်ပေးနိုင်ပါသည်။
        </p>
      </div>

      <StepList
        steps={[
          <>
            <strong>Save Session ကို အရင်နှိပ်ပါ</strong> — Unsaved changes ရှိနေပါက <strong>Approve &amp; Unlock</strong> ခလုတ်ကို နှိပ်၍ မရသေးပါ။
          </>,
          <>
            <strong>Approve &amp; Unlock Tests နှိပ်ပါ</strong> — အတည်ပြုပြီးပါက သင်တန်းသားများသည် <em>My Trainings</em> မှတစ်ဆင့် စာမေးပွဲကို ဖြေဆိုနိုင်ပါမည်။
          </>,
          <>
            <>
              <strong>ရလဒ်များ စစ်ဆေးပါ</strong> — <em>Test Follow-Up</em> ဇယားတွင် ပါဝင်သူတစ်ဦးချင်းစီ၏ <strong>Attendance</strong>၊ <strong>Test Result</strong>၊ <strong>Score %</strong> နှင့် <strong>Grade / Scorecard</strong> လင့်ခ်များကို တစ်နေရာတည်းတွင် ကြည့်ရှုနိုင်ပါသည်။ တက်ရောက်ပြီးသား ဝန်ထမ်းတစ်ဦးဦး စာမေးပွဲ <strong>Pending</strong> ကျန်နေပါက Session ကို <strong>COMPLETED</strong> လုပ်ရန် အကြောင်းပြချက် (Completion Reason) မဖြစ်မနေ ဖြည့်ရပါမည်။
            </>,
          </>,
        ]}
      />

      <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 text-xs font-medium text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200">
        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
        <span>
          စာမေးပွဲအမှတ် ထွက်ရှိပြီးသား Session များကို မှတ်တမ်းပျောက်ကွယ်မှု မရှိစေရန် ဖျက်ခွင့်ပိတ်ထားပါသည်။
        </span>
      </div>
    </div>
  );
}

export default function SessionManualModal({ open, onClose }) {
  const [activeTab, setActiveTab] = useState('overview');

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[1400] flex items-center justify-center bg-black/45 p-3 backdrop-blur-[2px] sm:p-5"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Training Session Guide (Myanmar)"
        className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-[#E6DFCE] bg-[#FFFDF7] shadow-2xl dark:border-slate-700 dark:bg-slate-900"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#EAE3D2] bg-[#FAF7EF] px-5 py-3.5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-2.5">
            <div className="rounded-lg bg-violet-100 p-1.5 text-violet-700 dark:bg-violet-950/60 dark:text-violet-300">
              <BookOpenCheck className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Training Session အသုံးပြုနည်း လမ်းညွှန် (Manual Guide)
              </h2>
              <p className="text-[11px] text-stone-500 dark:text-slate-400">
                သင်တန်းချိန်ဇယား၊ နေရာ၊ တက်ရောက်မှုနှင့် အတည်ပြုခြင်း လုပ်ငန်းစဉ်
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close manual guide"
            onClick={onClose}
            className="rounded-lg p-1.5 text-stone-400 transition-colors hover:bg-stone-200/60 hover:text-slate-700 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          <nav
            aria-label="Session manual topics"
            className="flex shrink-0 gap-1 overflow-x-auto border-b border-[#EAE3D2] bg-[#FAF7EF]/60 p-2.5 md:w-56 md:flex-col md:overflow-y-auto md:border-b-0 md:border-r md:p-3 dark:border-slate-800 dark:bg-slate-900/50"
          >
            {TABS.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex shrink-0 items-center gap-2.5 rounded-xl px-3 py-2 text-left transition-colors md:w-full ${
                    isActive
                      ? 'bg-[#ECE6D6] text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white'
                      : 'text-slate-600 hover:bg-[#EFEADB]/60 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/60 dark:hover:text-slate-200'
                  }`}
                >
                  <Icon className={`h-4 w-4 shrink-0 ${tab.accent}`} />
                  <span className="min-w-0">
                    <span className="block whitespace-nowrap text-xs font-semibold leading-tight">
                      {tab.label}
                    </span>
                    <span className="hidden truncate text-[10.5px] text-stone-500 md:block dark:text-slate-400">
                      {tab.sublabel}
                    </span>
                  </span>
                </button>
              );
            })}
          </nav>

          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-7 sm:py-6">
            <ManualContent tabId={activeTab} />
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-[#EAE3D2] bg-[#FAF7EF] px-5 py-3 dark:border-slate-800 dark:bg-slate-900">
          <span className="text-[11px] text-stone-500 dark:text-slate-400">
            Esc နှိပ်၍လည်း ပိတ်နိုင်ပါသည်။
          </span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-violet-700 px-4 py-1.5 text-xs font-semibold text-white hover:bg-violet-800"
          >
            နားလည်ပါပြီ (Close)
          </button>
        </div>
      </div>
    </div>
  );
}

import React, { useEffect, useState } from 'react';
import {
  AlignLeft,
  BookOpenCheck,
  Check,
  CheckSquare,
  CircleDot,
  ClipboardCheck,
  Lightbulb,
  ListChecks,
  ToggleLeft,
  Type,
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
    id: 'MULTIPLE_CHOICE',
    label: 'Single Choice',
    sublabel: 'တစ်ခုရွေး',
    icon: CircleDot,
    accent: 'text-violet-600 dark:text-violet-400',
  },
  {
    id: 'MULTI_SELECT',
    label: 'Multi-Select',
    sublabel: 'တစ်ခုထက်ပိုရွေး',
    icon: CheckSquare,
    accent: 'text-sky-600 dark:text-sky-400',
  },
  {
    id: 'TRUE_FALSE',
    label: 'True / False',
    sublabel: 'မှန် / မှား',
    icon: ToggleLeft,
    accent: 'text-teal-600 dark:text-teal-400',
  },
  {
    id: 'SHORT_ANSWER',
    label: 'Short Answer',
    sublabel: 'အဖြေတို / ကိန်းဂဏန်း',
    icon: Type,
    accent: 'text-amber-600 dark:text-amber-400',
  },
  {
    id: 'FILL_IN_BLANKS',
    label: 'Fill in Blanks',
    sublabel: 'ကွက်လပ်ဖြည့် + တွက်ချက်မှု',
    icon: ListChecks,
    accent: 'text-rose-600 dark:text-rose-400',
  },
  {
    id: 'LONG_ANSWER',
    label: 'Long Answer',
    sublabel: 'အဖြေရှည် / SOP',
    icon: AlignLeft,
    accent: 'text-purple-600 dark:text-purple-400',
  },
  {
    id: 'grading',
    label: 'အမှတ်ပေးစနစ်',
    sublabel: 'Grading Workflow',
    icon: ClipboardCheck,
    accent: 'text-emerald-600 dark:text-emerald-400',
  },
];

function GradeBadge({ kind = 'auto' }) {
  if (kind === 'manual') {
    return (
      <span className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
        လူကိုယ်တိုင် အမှတ်ပေးရန် (Manual)
      </span>
    );
  }
  if (kind === 'hybrid') {
    return (
      <span className="inline-flex items-center rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-800 dark:border-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-300">
        Auto / Manual ရွေးချယ်နိုင် (Hybrid)
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
      အလိုအလျောက် အမှတ်ပေး (Auto-Graded)
    </span>
  );
}

function StepList({ steps }) {
  return (
    <div className="space-y-2">
      <h4 className="text-xs font-bold uppercase tracking-wider text-stone-500 dark:text-slate-400">
        အဆင့်ဆင့် လုပ်ဆောင်ရန်
      </h4>
      <ol className="space-y-2">
        {steps.map((step, idx) => (
          <li key={idx} className="flex items-start gap-2.5 text-[13.5px] leading-6 text-slate-700 dark:text-slate-200">
            <span className="mt-0.5 inline-flex h-5 shrink-0 items-center justify-center rounded-full bg-[#EFE9DA] px-2 text-[10.5px] font-bold text-stone-700 dark:bg-slate-800 dark:text-slate-200">
              အဆင့် {idx + 1}
            </span>
            <span>{step}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

function SampleCard({ title = 'နမူနာ (Sample)', children }) {
  return (
    <div className="space-y-2.5 rounded-xl border border-[#E6DFCE] bg-[#FAF7EF] p-4 dark:border-slate-700 dark:bg-slate-800/60">
      <div className="text-[11px] font-bold uppercase tracking-wider text-violet-700 dark:text-violet-300">
        {title}
      </div>
      {children}
    </div>
  );
}

function TipBox({ children }) {
  return (
    <div className="flex items-start gap-2.5 rounded-xl border border-amber-200/80 bg-amber-50/70 px-3.5 py-2.5 text-[12.5px] leading-6 text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/30 dark:text-amber-200">
      <Lightbulb className="mt-1 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
      <div>
        <strong className="mr-1.5">အကြံပြုချက်:</strong>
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
          <h3 className="text-lg font-bold text-slate-900 dark:text-white">
            မေးခွန်းလွှာ တည်ဆောက်ခြင်း ခြုံငုံလမ်းညွှန်
          </h3>
          <p className="mt-1 text-[13.5px] leading-6 text-slate-600 dark:text-slate-300">
            Test Builder တွင် စာမေးပွဲခေါင်းစဉ်၊ အချိန်ကန့်သတ်ချက်၊ အပိုင်းများ (Sections) နှင့် မေးခွန်းအမျိုးအစား ၆ မျိုးလုံးကို တစ်နေရာတည်းတွင် တည်ဆောက်နိုင်ပါသည်။
          </p>
        </div>

        <StepList
          steps={[
            <>
              <strong>Assessment Info ဖြည့်ပါ</strong> — စာမေးပွဲခေါင်းစဉ်၊ <strong>Passing Score (%)</strong> (ဥပမာ 70% သို့မဟုတ် 80%)၊ <strong>Attempt Limit</strong> (ဖြေဆိုခွင့်အကြိမ်) နှင့် <strong>Time Limit (minutes)</strong> (ဥပမာ 45 mins) သတ်မှတ်ပါ။ အချိန်ကန့်သတ်ချက်မလိုပါက ဗလာထားနိုင်ပါသည်။
            </>,
            <>
              <strong>Assigned Graders စစ်ဆေးပါ</strong> — ရေးဖြေ/တွက်ချက်မှု (Manual Grade) မေးခွန်းပါပါက <strong>Training Catalog Sheet → Graders / Assessors</strong> နေရာတွင် အမှတ်ပေးမည့် ဆရာ/တာဝန်ခံကို ကြိုတင်သတ်မှတ်ပေးပါ။
            </>,
            <>
              <strong>Exam Sections ထည့်ပါ (ရွေးချယ်ခွင့်)</strong> — မေးခွန်းလွှာကို <em>အပိုင်း (၁)</em>၊ <em>အပိုင်း (၂)</em>၊ <em>အပိုင်း (၃)</em> စသဖြင့် ခွဲခြားလိုပါက ညာဘက် sidebar ရှိ <strong>Section Header</strong> ခလုတ်ကို နှိပ်ပါ။ အပိုင်းခေါင်းစဉ်အောက်တွင် ထည့်သော မေးခွန်းများသည် ထိုအပိုင်းနှင့် အလိုအလျောက် ချိတ်ဆက်သွားပြီး ဘယ်ဘက် Content table တွင် အပိုင်းတစ်ခုချင်းစီ၏ အမှတ်စုစုပေါင်းကို မြင်ရပါမည်။ စာမေးပွဲဖြေဆိုချိန်တွင် အပိုင်းအစဉ်ကို ထိန်းထားပြီး အပိုင်းတစ်ခုချင်းစီအတွင်း မေးခွန်းများကိုသာ ကျပန်း (Shuffle) စီပေးပါမည်။
            </>,
            <>
              <strong>မေးခွန်းများထည့်၍ သိမ်းပါ</strong> — နောက်ဆုံးမေးခွန်းအောက်ဘက် သို့မဟုတ် ညာဘက် sidebar ရှိ ခလုတ်များဖြင့် မေးခွန်းအမျိုးအစားရွေးထည့်ပြီး <strong>Save</strong> ခလုတ်နှိပ်ပါ။
            </>,
          ]}
        />

        <SampleCard title="မေးခွန်းအမျိုးအစား ၆ မျိုး အကျဉ်းချုပ်">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#E6DFCE] text-stone-500 dark:border-slate-700 dark:text-slate-400">
                  <th className="py-1.5 pr-3 font-semibold">အမျိုးအစား</th>
                  <th className="py-1.5 pr-3 font-semibold">အသုံးပြုသင့်သည့်နေရာ</th>
                  <th className="py-1.5 font-semibold">အမှတ်ပေးစနစ်</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EAE3D2]/70 text-slate-700 dark:divide-slate-700/60 dark:text-slate-200">
                <tr>
                  <td className="py-1.5 pr-3 font-semibold">Single Choice</td>
                  <td className="py-1.5 pr-3">အဖြေမှန် ၁ ခုသာ ရှိသည့် ရွေးချယ်ရန်မေးခွန်း</td>
                  <td className="py-1.5 text-emerald-700 dark:text-emerald-400">Auto</td>
                </tr>
                <tr>
                  <td className="py-1.5 pr-3 font-semibold">Multi-Select</td>
                  <td className="py-1.5 pr-3">အဖြေမှန် ၂ ခုနှင့်အထက် ရွေးရသည့်မေးခွန်း</td>
                  <td className="py-1.5 text-emerald-700 dark:text-emerald-400">Auto (အားလုံးမှန်မှ အမှတ်ရ)</td>
                </tr>
                <tr>
                  <td className="py-1.5 pr-3 font-semibold">True / False</td>
                  <td className="py-1.5 pr-3">မှန် / မှား အတည်ပြုမေးခွန်း</td>
                  <td className="py-1.5 text-emerald-700 dark:text-emerald-400">Auto</td>
                </tr>
                <tr>
                  <td className="py-1.5 pr-3 font-semibold">Short Answer</td>
                  <td className="py-1.5 pr-3">စကားလုံးတို သို့မဟုတ် ကိန်းဂဏန်း ၁ ခုဖြေရန်</td>
                  <td className="py-1.5 text-indigo-700 dark:text-indigo-400">Auto / Manual</td>
                </tr>
                <tr>
                  <td className="py-1.5 pr-3 font-semibold">Fill in Blanks</td>
                  <td className="py-1.5 pr-3">ကွက်လပ်အများအပြား သို့မဟုတ် တွက်ချက်မှုအဆင့်ဆင့်</td>
                  <td className="py-1.5 text-indigo-700 dark:text-indigo-400">Auto / Manual</td>
                </tr>
                <tr>
                  <td className="py-1.5 pr-3 font-semibold">Long Answer</td>
                  <td className="py-1.5 pr-3">အဖြေရှည်၊ SOP ရှင်းလင်းချက်၊ သုံးသပ်ချက်</td>
                  <td className="py-1.5 text-amber-700 dark:text-amber-400">Manual</td>
                </tr>
              </tbody>
            </table>
          </div>
        </SampleCard>

        <TipBox>
          စာမေးပွဲဖြေဆိုသူထံတွင် <strong>Model Answer / Grader Rubric</strong>၊ <strong>Expected Answer</strong> နှင့် <strong>Accepted Answers</strong> တို့ကို လုံးဝမပြဘဲ လုံခြုံစွာ ဖုံးကွယ်ထားပေးပါသည်။
        </TipBox>
      </div>
    );
  }

  if (tabId === 'MULTIPLE_CHOICE') {
    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-lg font-bold text-slate-900 dark:text-white">
              Single Choice (တစ်ခုရွေး)
            </h3>
            <p className="mt-0.5 text-[13px] text-slate-600 dark:text-slate-300">
              ပေးထားသော ရွေးချယ်စရာများထဲမှ အဖြေမှန် ၁ ခုတည်းကိုသာ ရွေးချယ်စေလိုသည့်အခါ အသုံးပြုပါ။
            </p>
          </div>
          <GradeBadge kind="auto" />
        </div>

        <StepList
          steps={[
            <><strong>+ Single</strong> ခလုတ်ကို နှိပ်၍ မေးခွန်းအသစ်ထည့်ပါ (သို့မဟုတ် Type dropdown မှ <strong>Multiple Choice (Single)</strong> ရွေးပါ)။</>,
            <><strong>Section</strong> ရှိပါက မေးခွန်းထားမည့် အပိုင်း (ဥပမာ အပိုင်း ၁) ကို ရွေးပါ။</>,
            <><strong>Marks (pts)</strong> တွင် ဤမေးခွန်း၏ အမှတ်ကို ထည့်ပါ (ဥပမာ <code>2</code> pts)။</>,
            <>မေးခွန်းစာသားနှင့် Option (A, B, C, D...) များကို ရေးဖြည့်ပါ။ ထပ်ထည့်လိုပါက <strong>+ Add option</strong> နှိပ်ပါ (အများဆုံး ၆ ခု)။</>,
            <>အဖြေမှန် option ဘေးရှိ <strong>စက်ဝိုင်း (radio)</strong> ကို နှိပ်၍ အစိမ်းရောင် <strong>Correct</strong> အမှတ်အသား သတ်မှတ်ပါ။</>,
          ]}
        />

        <SampleCard title="နမူနာ — ရွှေဆိုင်အရောင်း မေးခွန်း">
          <div className="space-y-2 text-[13.5px]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-slate-900 dark:text-white">
                ၁။ ၁၆ ပဲရည် (အခေါက်ရွှေ) ၏ ရွှေစင်ရာခိုင်နှုန်းမှာ မည်မျှနည်း။
              </span>
              <span className="rounded bg-white px-2 py-0.5 text-[11px] font-bold text-stone-600 ring-1 ring-[#E6DFCE] dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-700">
                2 pts
              </span>
            </div>
            <ul className="space-y-1 text-[13px]">
              <li className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
                <span className="h-3.5 w-3.5 rounded-full border border-stone-300" /> A. ၉၅.၀%
              </li>
              <li className="flex items-center gap-2 font-semibold text-emerald-700 dark:text-emerald-300">
                <span className="flex h-3.5 w-3.5 items-center justify-center rounded-full bg-emerald-600 text-white">
                  <span className="h-1.5 w-1.5 rounded-full bg-white" />
                </span>
                B. ၉၉.၉% (Correct)
              </li>
              <li className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
                <span className="h-3.5 w-3.5 rounded-full border border-stone-300" /> C. ၉၁.၆%
              </li>
              <li className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
                <span className="h-3.5 w-3.5 rounded-full border border-stone-300" /> D. ၇၅.၀%
              </li>
            </ul>
          </div>
        </SampleCard>

        <TipBox>
          စာမေးပွဲဖြေဆိုသူများ မြင်ရချိန်တွင် A/B/C/D option အစဉ်များကို အလိုအလျောက် ကျပန်း (Shuffle) စီပေးသဖြင့် အဖြေအစဉ်မှတ်ထား၍ မရပါ။
        </TipBox>
      </div>
    );
  }

  if (tabId === 'MULTI_SELECT') {
    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-lg font-bold text-slate-900 dark:text-white">
              Multi-Select (တစ်ခုထက်ပိုရွေး)
            </h3>
            <p className="mt-0.5 text-[13px] text-slate-600 dark:text-slate-300">
              အဖြေမှန် ၂ ခုနှင့်အထက် ရှိပြီး ဖြေဆိုသူကို မှန်သမျှအားလုံး ရွေးချယ်စေလိုသည့်အခါ အသုံးပြုပါ။
            </p>
          </div>
          <GradeBadge kind="auto" />
        </div>

        <StepList
          steps={[
            <><strong>+ Multi-Select</strong> ခလုတ်ကို နှိပ်၍ မေးခွန်းအသစ်ထည့်ပါ။</>,
            <>မေးခွန်းစာသားနောက်တွင် <em>"(မှန်သမျှအားလုံး ရွေးပါ)"</em> ကဲ့သို့ ရှင်းလင်းစွာ ရေးပေးပါ။</>,
            <><strong>Marks (pts)</strong> နှင့် Option များကို ရေးဖြည့်ပါ။</>,
            <>အဖြေမှန် Option အားလုံးဘေးရှိ <strong>လေးထောင့်ကွက် (checkbox)</strong> များကို အမှန်ခြစ်ပေးပါ။</>,
          ]}
        />

        <SampleCard title="နမူနာ — စစ်ဆေးရမည့် အချက်များ">
          <div className="space-y-2 text-[13.5px]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-slate-900 dark:text-white">
                ၂။ ရွှေဝယ်ယူသူထံမှ ပြန်လည်ဝယ်ယူရာတွင် မဖြစ်မနေ စစ်ဆေးရမည့်အချက်များ (မှန်သမျှရွေးပါ)
              </span>
              <span className="rounded bg-white px-2 py-0.5 text-[11px] font-bold text-stone-600 ring-1 ring-[#E6DFCE] dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-700">
                4 pts
              </span>
            </div>
            <ul className="space-y-1 text-[13px]">
              <li className="flex items-center gap-2 font-semibold text-emerald-700 dark:text-emerald-300">
                <span className="flex h-3.5 w-3.5 items-center justify-center rounded bg-emerald-600 text-white">
                  <Check className="h-2.5 w-2.5" />
                </span>
                A. ဘောက်ချာမူရင်း နှင့် ဆိုင်တံဆိပ် (Correct)
              </li>
              <li className="flex items-center gap-2 font-semibold text-emerald-700 dark:text-emerald-300">
                <span className="flex h-3.5 w-3.5 items-center justify-center rounded bg-emerald-600 text-white">
                  <Check className="h-2.5 w-2.5" />
                </span>
                B. အလေးချိန်ကို ချိန်ခွင်ပေါ်တွင် ပြန်ချိန်ခြင်း (Correct)
              </li>
              <li className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
                <span className="h-3.5 w-3.5 rounded border border-stone-300" /> C. ဖုန်းနံပါတ်တစ်ခုတည်း မေး၍ ချက်ချင်းငွေချေခြင်း
              </li>
            </ul>
          </div>
        </SampleCard>

        <TipBox>
          Multi-Select သည် <strong>Exact Match စနစ်</strong> ဖြင့် အလိုအလျောက် စစ်ဆေးပါသည်။ အဖြေမှန်အားလုံးကို တစ်ခုမကျန် မှန်အောင်ရွေးပြီး အမှားမပါမှသာ အမှတ်ပြည့်ရရှိပါမည်။
        </TipBox>
      </div>
    );
  }

  if (tabId === 'TRUE_FALSE') {
    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-lg font-bold text-slate-900 dark:text-white">
              True / False (မှန် / မှား)
            </h3>
            <p className="mt-0.5 text-[13px] text-slate-600 dark:text-slate-300">
              စည်းကမ်းချက် သို့မဟုတ် လုပ်ထုံးလုပ်နည်းတစ်ခု မှန်/မှား စစ်ဆေးလိုသည့်အခါ အသုံးပြုပါ။
            </p>
          </div>
          <GradeBadge kind="auto" />
        </div>

        <StepList
          steps={[
            <><strong>+ True / False</strong> ခလုတ်ကို နှိပ်ပါ (True နှင့် False option ၂ ခု အလိုအလျောက် ထည့်ပေးပါမည်)။</>,
            <><strong>Marks (pts)</strong> ကို ထည့်ပြီး မေးခွန်းအဆိုပြုချက်ကို ရေးပါ။</>,
            <>အဖြေမှန်ဖြစ်သော <strong>True</strong> သို့မဟုတ် <strong>False</strong> ဘေးရှိ စက်ဝိုင်းကို ရွေးပါ။</>,
          ]}
        />

        <SampleCard title="နမူနာ — မှန် / မှား မေးခွန်း">
          <div className="space-y-2 text-[13.5px]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-slate-900 dark:text-white">
                ၃။ ရွှေထည်အလေးချိန်တိုင်းရာတွင် ချိန်ခွင်လေကာမှန် ပိတ်ထားရန် မလိုအပ်ပါ။
              </span>
              <span className="rounded bg-white px-2 py-0.5 text-[11px] font-bold text-stone-600 ring-1 ring-[#E6DFCE] dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-700">
                1 pt
              </span>
            </div>
            <div className="flex gap-6 text-[13px]">
              <span className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
                <span className="h-3.5 w-3.5 rounded-full border border-stone-300" /> True
              </span>
              <span className="flex items-center gap-2 font-semibold text-emerald-700 dark:text-emerald-300">
                <span className="flex h-3.5 w-3.5 items-center justify-center rounded-full bg-emerald-600 text-white">
                  <span className="h-1.5 w-1.5 rounded-full bg-white" />
                </span>
                False (Correct)
              </span>
            </div>
          </div>
        </SampleCard>
      </div>
    );
  }

  if (tabId === 'SHORT_ANSWER') {
    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-lg font-bold text-slate-900 dark:text-white">
              Short Answer (အဖြေတို / ကိန်းဂဏန်း)
            </h3>
            <p className="mt-0.5 text-[13px] text-slate-600 dark:text-slate-300">
              တစ်ကြောင်းတည်း အဖြေတို သို့မဟုတ် ကိန်းဂဏန်း ၁ ခု (ဥပမာ ဈေးနှုန်း၊ အလေးချိန်၊ ရာခိုင်နှုန်း) ဖြေဆိုစေလိုသည့်အခါ အသုံးပြုပါ။
            </p>
          </div>
          <GradeBadge kind="hybrid" />
        </div>

        <StepList
          steps={[
            <><strong>+ Short Answer</strong> ခလုတ်ကို နှိပ်၍ မေးခွန်းစာသားနှင့် <strong>Marks (pts)</strong> ထည့်ပါ။</>,
            <><strong>Input</strong> တွင် <code>Text</code> (စာသား) သို့မဟုတ် <code>Number</code> (ကိန်းဂဏန်း) ရွေးပါ။</>,
            <><strong>Unit</strong> အကွက်တွင် ယူနစ်ထည့်လိုပါက ရေးပါ (ဥပမာ <code>ကျပ်</code>၊ <code>g</code>၊ <code>%</code>)။</>,
            <><strong>အလိုအလျောက် စစ်လိုပါက</strong> — <strong>Auto-grade exact match</strong> ကို အမှန်ခြစ်ပြီး <strong>Accepted Answer(s)</strong> တွင် မှန်သည့်အဖြေများကို ကော်မာ (<code>,</code>) ခြား၍ ထည့်ပါ (ဥပမာ <code>4500000, 45 သိန်း</code>)။</>,
            <><strong>လူကိုယ်တိုင် စစ်လိုပါက</strong> — <em>Auto-grade exact match</em> ကို မခြစ်ဘဲထားပြီး <strong>Model Answer / Grader Rubric</strong> တွင် အမှတ်ပေးလမ်းညွှန်ရေးထားပါ။</>,
          ]}
        />

        <SampleCard title="နမူနာ — ကိန်းဂဏန်း Auto-Grade မေးခွန်း">
          <div className="space-y-2 text-[13px]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[13.5px] font-semibold text-slate-900 dark:text-white">
                ၄။ ယနေ့ ၁၆ ပဲရည် ၁ ကျပ်သား ဈေးနှုန်းကို ရေးပါ။
              </span>
              <span className="rounded bg-white px-2 py-0.5 text-[11px] font-bold text-stone-600 ring-1 ring-[#E6DFCE] dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-700">
                5 pts
              </span>
            </div>
            <div className="grid gap-1.5 rounded-lg bg-white/80 p-3 text-xs dark:bg-slate-900/70">
              <div><strong className="text-stone-500">Input:</strong> Number</div>
              <div><strong className="text-stone-500">Unit:</strong> ကျပ်</div>
              <div><strong className="text-stone-500">Auto-grade exact match:</strong> ☑ ဖွင့်ထား</div>
              <div><strong className="text-stone-500">Accepted Answer(s):</strong> <span className="font-mono text-emerald-700 dark:text-emerald-300">4500000</span></div>
              <div><strong className="text-stone-500">Grader Rubric:</strong> ၄၅ သိန်းကျပ် (4,500,000)</div>
            </div>
          </div>
        </SampleCard>

        <TipBox>
          <strong>Input: Number</strong> ရွေးထားပါက စာမေးပွဲဖြေဆိုသူက <code>4,500,000</code> သို့မဟုတ် <code>4500000.0</code> ဟု ရေးလည်း <code>4500000</code> နှင့် အလိုအလျောက် တူညီသည်ဟု စစ်ဆေးပေးပါမည်။ ဖြေဆိုသူက ကွက်လပ်ကျော်သွားခြင်း သို့မဟုတ် <code>-</code> မျှသာ ရိုက်ထည့်ခြင်းကို ကာကွယ်ရန် <strong>Required</strong> နှင့် <strong>Min chars</strong> သတ်မှတ်ထားနိုင်ပါသည်။ ဓာတ်ပုံသက်သေ (ဥပမာ လက်ရေးတွက်ချက်မှုစာရွက်) တင်ခွင့်ပြုလိုပါက <strong>Allow photo evidence upload</strong> ကို ဖွင့်ထားပါ (ဖွင့်ထားပါက Manual Grading အဖြစ် ပြောင်းသွားပါမည်)။
        </TipBox>
      </div>
    );
  }

  if (tabId === 'FILL_IN_BLANKS') {
    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-lg font-bold text-slate-900 dark:text-white">
              Fill in Blanks (ကွက်လပ်ဖြည့် + တွက်ချက်မှုအဆင့်ဆင့်)
            </h3>
            <p className="mt-0.5 text-[13px] text-slate-600 dark:text-slate-300">
              ကွက်လပ် (၁)၊ (၂)၊ (၃)... စသဖြင့် အဖြေအကွက်များစွာ ဖြည့်စွက်ရသည့် မေးခွန်းများနှင့် ရွှေဖိုးတွက်ချက်မှု ပုစ္ဆာများအတွက် အသုံးပြုပါ။
            </p>
          </div>
          <GradeBadge kind="hybrid" />
        </div>

        <StepList
          steps={[
            <><strong>+ Fill in Blanks</strong> ခလုတ်ကို နှိပ်ပြီး မေးခွန်းပုစ္ဆာနှင့် စုစုပေါင်း <strong>Marks (pts)</strong> ထည့်ပါ။</>,
            <>ကွက်လပ်တစ်ခုချင်းစီအတွက် <strong>Label</strong> (ဥပမာ <code>ယနေ့ ၁၆ ပဲရည် ဈေး</code> သို့မဟုတ် <code>(၁)</code>)၊ <strong>Text / Number</strong>၊ <strong>Unit</strong> (ဥပမာ <code>ကျပ်</code>) နှင့် <strong>Expected Answer</strong> ထည့်ပါ။ ကွက်လပ်ထပ်လိုပါက <strong>+ Add blank</strong> နှိပ်ပါ။</>,
            <><strong>တွက်ချက်မှုအဆင့်ဆင့် လိုအပ်ပါက</strong> — <strong>Include Step-by-Step Formula / Working area (Manual Grading)</strong> ကို အမှန်ခြစ်ပါ။ ထိုအခါ ဖြေဆိုသူထံတွင် ဖော်မြူလာရေးရန် စာသားအကွက်ကြီး ပေါ်လာပြီး <strong>Manual Grading</strong> အဖြစ် အလိုအလျောက် ပြောင်းသွားပါမည်။</>,
            <><strong>Working မလိုဘဲ Auto-Grade လိုပါက</strong> — <em>Require Working</em> ကို မခြစ်ဘဲ၊ ကွက်လပ်အားလုံးတွင် <em>Expected Answer</em> ဖြည့်ကာ <strong>Auto-grade exact blanks</strong> ကို အမှန်ခြစ်ပါ (ကွက်လပ်မှန်သလောက် အချိုးကျ အမှတ်တွက်ပေးပါမည်)။</>,
            <><strong>Model Answer / Formula Rubric</strong> တွင် တွက်နည်းအဆင့်ဆင့်နှင့် တစ်စိတ်တစ်ပိုင်း အမှတ်ပေးနည်း ရေးထားပါ။</>,
          ]}
        />

        <div className="grid gap-3 md:grid-cols-2">
          <SampleCard title="နမူနာ (က) — တွက်ချက်မှု + Working (Manual)">
            <div className="space-y-2 text-xs">
              <div className="font-semibold text-slate-900 dark:text-white">
                ၅။ ၁၅ ပဲရည် ၂ မူးသား ရွှေဖိုးကို တွက်ပြပါ။ (10 pts)
              </div>
              <div className="space-y-1 rounded-lg bg-white/80 p-2.5 dark:bg-slate-900/70">
                <div>#1 Label: <strong>ယနေ့ ၁၅ ပဲရည် ဈေး</strong> | Number | ကျပ် | Expected: <code>4235000</code></div>
                <div>#2 Label: <strong>စုစုပေါင်းကျသင့်ငွေ</strong> | Number | ကျပ် | Expected: <code>529375</code></div>
                <div className="pt-1 text-amber-800 dark:text-amber-300">☑ Include Step-by-Step Formula / Working area</div>
                <div className="text-stone-500">Rubric: 2 မူး = 1/8 ကျပ်သား၊ ဈေး × 0.125 = 529,375 ကျပ်</div>
              </div>
            </div>
          </SampleCard>

          <SampleCard title="နမူနာ (ခ) — ကွက်လပ်အများအပြား (Auto-Grade)">
            <div className="space-y-2 text-xs">
              <div className="font-semibold text-slate-900 dark:text-white">
                ၆။ အောက်ပါ ရွှေအရည်အသွေး ကွက်လပ်များကို ဖြည့်ပါ။ (6 pts)
              </div>
              <div className="space-y-1 rounded-lg bg-white/80 p-2.5 dark:bg-slate-900/70">
                <div>#1 Label: <strong>(၁) ၁၆ ပဲရည် =</strong> | Text | Expected: <code>24K</code></div>
                <div>#2 Label: <strong>(၂) ၁၅ ပဲရည် =</strong> | Text | Expected: <code>22.5K</code></div>
                <div className="pt-1 text-emerald-700 dark:text-emerald-300">☐ Require Working · ☑ Auto-grade exact blanks</div>
                <div className="text-stone-500">၁ ကွက်မှန်လျှင် 3 pts၊ ၂ ကွက်မှန်လျှင် 6 pts</div>
              </div>
            </div>
          </SampleCard>
        </div>

        <TipBox>
          <strong>Include Step-by-Step Formula / Working area</strong> ကို ဖွင့်ထားပါက <em>Auto-grade exact blanks</em> ကို အလိုအလျောက် ပိတ်ထားပေးမည်ဖြစ်ပြီး၊ အမှတ်ပေးသူက တွက်နည်းအမှန်/အမှား ကြည့်၍ စုစုပေါင်းအမှတ် (0..Max) တစ်ခါတည်း ပေးနိုင်ပါသည်။ ကွက်လပ်တစ်ခုချင်းစီနှင့် Working အကွက်တွင် <strong>Req (Required)</strong> နှင့် <strong>Min chars</strong> သတ်မှတ်နိုင်ပြီး <code>-</code> သို့မဟုတ် <code>...</code> ကဲ့သို့ အဓိပ္ပာယ်မရှိသော သင်္ကေတများကို စနစ်က လက်မခံဘဲ ပယ်ချပေးပါသည်။ စာရွက်ပေါ်တွက်ထားသည့် ဓာတ်ပုံတင်ခွင့်ပြုလိုပါက <strong>Allow photo evidence upload</strong> ကို ဖွင့်ပါ (Photo required နှင့် Max photos ၁–၅ ပုံအထိ ရွေးနိုင်သည်)။
        </TipBox>
      </div>
    );
  }

  if (tabId === 'LONG_ANSWER') {
    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-lg font-bold text-slate-900 dark:text-white">
              Long Answer (အဖြေရှည် / SOP ရှင်းလင်းချက်)
            </h3>
            <p className="mt-0.5 text-[13px] text-slate-600 dark:text-slate-300">
              ဝန်ထမ်း၏ နားလည်မှု၊ Customer Service တုံ့ပြန်ပုံ၊ SOP အဆင့်ဆင့် ရှင်းလင်းချက် စသည့် အဖြေရှည်များအတွက် အသုံးပြုပါ။
            </p>
          </div>
          <GradeBadge kind="manual" />
        </div>

        <StepList
          steps={[
            <><strong>+ Long Answer</strong> ခလုတ်ကို နှိပ်၍ မေးခွန်းအသစ်ထည့်ပါ။</>,
            <>မေးခွန်းစာသားနှင့် <strong>Marks (pts)</strong> ထည့်ပါ (ဥပမာ <code>10</code> သို့မဟုတ် <code>15</code> pts)။</>,
            <><strong>Model Answer / Grader Rubric</strong> အကွက်တွင် အမှတ်ပေးသူ စစ်ဆေးရမည့် အဓိကအချက်များ (Key Points / အမှတ်ခွဲဝေပုံ) ကို ရေးထားပါ။</>,
            <><strong>Save</strong> မနှိပ်မီ ဤ Training Catalog တွင် <strong>Grader</strong> တစ်ဦးဦး သတ်မှတ်ထားပြီးကြောင်း သေချာပါစေ။ အဖြေရှည်ကို ကျော်သွားခြင်း သို့မဟုတ် <code>-</code> သာ ရိုက်ထည့်ခြင်းမှ ကာကွယ်ရန် <strong>Required</strong> နှင့် <strong>Min chars</strong> (ဥပမာ 20) သတ်မှတ်နိုင်ပါသည်။ ဓာတ်ပုံသက်သေ (ဥပမာ ဘောင်ချာ/ဗန်းဓာတ်ပုံ) တင်ခွင့်ပြုလိုပါက <strong>Allow photo evidence upload</strong> ကို ဖွင့်ထားနိုင်ပါသည်။</>,
          ]}
        />

        <SampleCard title="နမူနာ — Customer Service SOP မေးခွန်း">
          <div className="space-y-2 text-[13px]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[13.5px] font-semibold text-slate-900 dark:text-white">
                ၇။ ဝယ်ယူသူက ရွှေထည်ဈေးနှုန်းနှင့် ပတ်သက်၍ မကျေနပ်ကြောင်း ပြောဆိုလာပါက မည်သို့ ယဉ်ကျေးစွာ ဖြေရှင်းမည်နည်း။
              </span>
              <span className="rounded bg-white px-2 py-0.5 text-[11px] font-bold text-stone-600 ring-1 ring-[#E6DFCE] dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-700">
                10 pts
              </span>
            </div>
            <div className="rounded-lg bg-white/80 p-3 text-xs leading-6 text-slate-700 dark:bg-slate-900/70 dark:text-slate-300">
              <div className="mb-1 text-[10.5px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                Model Answer / Grader Rubric (Graders များသာ မြင်ရမည်)
              </div>
              <ul className="list-disc space-y-0.5 pl-4">
                <li>ပြုံးရွှင်စွာ နှုတ်ဆက်ပြီး ဝယ်ယူသူ၏ ပြောစကားကို နားထောင်ပေးခြင်း (2 pts)</li>
                <li>ယနေ့ရွှေပေါက်ဈေး၊ အလေးချိန်နှင့် အလျော့တွက်/လက်ခ ခွဲခြားရှင်းပြခြင်း (4 pts)</li>
                <li>ဆိုင်၏ ရွှေအရည်အသွေး အာမခံချက်နှင့် ဘောက်ချာမူဝါဒကို ရှင်းပြခြင်း (2 pts)</li>
                <li>လိုအပ်ပါက ဆိုင်မန်နေဂျာထံ ယဉ်ကျေးစွာ ချိတ်ဆက်ပေးခြင်း (2 pts)</li>
              </ul>
            </div>
          </div>
        </SampleCard>
      </div>
    );
  }

  // grading tab
  return (
    <div className="space-y-5">
      <div>
        <h3 className="text-lg font-bold text-slate-900 dark:text-white">
          အမှတ်ပေးစနစ် နှင့် Grading Workflow
        </h3>
        <p className="mt-0.5 text-[13px] text-slate-600 dark:text-slate-300">
          Manual Grading မေးခွန်းပါဝင်သည့် စာမေးပွဲများကို အဆင့် ၃ ဆင့်ဖြင့် စစ်ဆေးအမှတ်ပေးပါသည်။
        </p>
      </div>

      <StepList
        steps={[
          <>
            <strong>Catalog တွင် Grader သတ်မှတ်ပါ</strong> — <em>Training Catalog Sheet → Graders / Assessors</em> တွင် အမှတ်ပေးမည့်သူကို ရွေးထည့်ပါ။ (Permission ဖြင့် မဆိုင်ဘဲ ဤစာရင်းထဲ ပါဝင်သူသာ အမှတ်ပေးခွင့် ရှိပါမည်။)
          </>,
          <>
            <strong>ဝန်ထမ်းဖြေဆိုပြီးပါက PENDING GRADING ဖြစ်သွားပါမည်</strong> — Auto-Graded မေးခွန်းများကို စနစ်က အလိုအလျောက် အမှတ်တွက်ပေးပြီး၊ Manual မေးခွန်းများအတွက် Grader ထံ စောင့်ဆိုင်းပါမည်။ (အမှတ်မပြီးသေးခင် ကျရှုံး/Remedial Session မဖန်တီးပါ။)
          </>,
          <>
            <strong>Grading Queue → Grade Sheet တွင် အမှတ်ပေးပါ</strong> — ဘယ်ဘက် Menu ရှိ <strong>Grading Queue</strong> ကို ဖွင့်ပြီး ဝန်ထမ်းအဖြေစာရွက် (A4 Sheet) ပေါ်တွင် တစ်ပုဒ်ချင်း အမှတ် (<code>0</code> / <code>Half</code> / <code>Full</code> သို့မဟုတ် လိုသလိုရိုက်ထည့်) နှင့် Feedback ရေးပါ။
          </>,
          <>
            <strong>Finalize & Save Grade နှိပ်ပါ</strong> — စုစုပေါင်းအမှတ်နှင့် ရာခိုင်နှုန်းကို စနစ်က ပြန်တွက်ပြီး <strong>PASSED / FAILED</strong> ဆုံးဖြတ်ကာ Scorecard တွင် မှတ်တမ်းတင်ပေးပါမည်။
          </>,
        ]}
      />

      <TipBox>
        <strong>Assigned Graders</strong> နေရာတွင် မည်သူမျှ မထည့်ထားပါက Manual Grading မေးခွန်းပါသည့် အဖြေစာရွက်များကို အမှတ်ပေးနိုင်မည် မဟုတ်ပါ။ ထို့ကြောင့် Assessment Info ရှိ အဝါရောင်သတိပေးချက်ကို စစ်ဆေးပြီး Grader အမြဲထည့်ပေးပါ။
      </TipBox>
    </div>
  );
}

export default function TestBuilderManualModal({ open, onClose }) {
  const [activeTab, setActiveTab] = useState('overview');

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        onClose();
      }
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
        aria-label="Test Builder Question Guide (Myanmar)"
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
                မေးခွန်းတည်ဆောက်နည်း လမ်းညွှန် (Manual Guide)
              </h2>
              <p className="text-[11px] text-stone-500 dark:text-slate-400">
                မေးခွန်းအမျိုးအစားတစ်ခုချင်းစီ အဆင့်ဆင့် တည်ဆောက်နည်းနှင့် နမူနာများ
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close manual guide"
            onClick={onClose}
            className="rounded-lg p-1.5 text-stone-400 transition-colors hover:bg-stone-200/60 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          {/* Left Tab Rail */}
          <nav
            aria-label="Manual topics"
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

          {/* Content Area */}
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
            className="inline-flex items-center gap-1.5 rounded-lg bg-violet-700 px-4 py-1.5 text-xs font-medium text-white transition-colors hover:bg-violet-800"
          >
            နားလည်ပါပြီ (Close)
          </button>
        </div>
      </div>
    </div>
  );
}

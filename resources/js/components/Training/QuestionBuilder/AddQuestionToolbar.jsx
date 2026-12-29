import React from 'react';
import {
  AlignLeft,
  CheckSquare,
  CircleDot,
  ListChecks,
  Plus,
  ToggleLeft,
  Type,
} from 'lucide-react';

const QUESTION_TYPE_ITEMS = [
  {
    type: 'MULTIPLE_CHOICE',
    shortLabel: 'Single',
    label: 'Multiple Choice',
    icon: CircleDot,
    iconColor: 'text-violet-600 dark:text-violet-400',
  },
  {
    type: 'MULTI_SELECT',
    shortLabel: 'Multi-Select',
    label: 'Multi-Select',
    icon: CheckSquare,
    iconColor: 'text-sky-600 dark:text-sky-400',
  },
  {
    type: 'TRUE_FALSE',
    shortLabel: 'True / False',
    label: 'True / False',
    icon: ToggleLeft,
    iconColor: 'text-teal-600 dark:text-teal-400',
  },
  {
    type: 'SHORT_ANSWER',
    shortLabel: 'Short Answer',
    label: 'Short Answer',
    icon: Type,
    iconColor: 'text-amber-600 dark:text-amber-400',
  },
  {
    type: 'FILL_IN_BLANKS',
    shortLabel: 'Fill Blanks',
    label: 'Fill in Blanks',
    icon: ListChecks,
    iconColor: 'text-indigo-600 dark:text-indigo-400',
  },
  {
    type: 'LONG_ANSWER',
    shortLabel: 'Long Answer',
    label: 'Long Answer',
    icon: AlignLeft,
    iconColor: 'text-emerald-600 dark:text-emerald-400',
  },
];

export default function AddQuestionToolbar({
  onAdd,
  layout = 'pills', // 'pills' | 'sidebar'
  disabled = false,
  className = '',
}) {
  if (layout === 'sidebar') {
    return (
      <div className={`flex flex-col gap-1.5 ${className}`}>
        {QUESTION_TYPE_ITEMS.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.type}
              type="button"
              disabled={disabled}
              onClick={() => onAdd?.(item.type)}
              className="inline-flex items-center gap-2 rounded-lg border border-[#DDD5C3] bg-[#FFFDF8] px-2.5 py-1.5 text-left text-xs font-medium text-slate-700 transition-colors hover:border-violet-300 hover:bg-violet-50/60 hover:text-violet-800 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Icon className={`h-3.5 w-3.5 shrink-0 ${item.iconColor}`} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div className={`flex flex-wrap items-center gap-1.5 ${className}`}>
      {QUESTION_TYPE_ITEMS.map((item) => (
        <button
          key={item.type}
          type="button"
          disabled={disabled}
          onClick={(e) => {
            e.stopPropagation();
            onAdd?.(item.type);
          }}
          className="inline-flex items-center gap-1 rounded-full border border-[#DDD5C3] bg-[#FAF7EF] px-2.5 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:border-violet-400 hover:bg-violet-50 hover:text-violet-700 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-violet-500 dark:hover:text-violet-300"
        >
          <Plus className="h-3 w-3" />
          {item.shortLabel}
        </button>
      ))}
    </div>
  );
}

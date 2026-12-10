import React from 'react';
import { cn } from '../../lib/cn';

const VARIANT_CLASSES = {
    primary:
        'bg-indigo-600 text-white border-transparent hover:bg-indigo-700 shadow-xs focus-visible:ring-indigo-500',
    outline:
        'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 focus-visible:ring-indigo-500',
    ghost:
        'bg-transparent text-slate-700 dark:text-slate-300 border-transparent hover:bg-slate-100 dark:hover:bg-slate-800 focus-visible:ring-indigo-500',
    danger:
        'bg-rose-600 text-white border-transparent hover:bg-rose-700 focus-visible:ring-rose-500',
};

const SIZE_CLASSES = {
    sm: 'h-8 px-3 text-xs gap-1.5 rounded-lg',
    md: 'h-9 px-3.5 text-xs gap-2 rounded-lg',
    lg: 'h-10 px-4 text-sm gap-2 rounded-xl',
};

export const AppButton = React.forwardRef(function AppButton(
    {
        variant = 'outline',
        size = 'sm',
        leftIcon = null,
        rightIcon = null,
        iconOnlyOnMobile = false,
        className,
        children,
        type = 'button',
        ...props
    },
    ref
) {
    return (
        <button
            ref={ref}
            type={type}
            className={cn(
                'inline-flex items-center justify-center font-medium border transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-1 disabled:opacity-50 disabled:pointer-events-none whitespace-nowrap',
                VARIANT_CLASSES[variant] || VARIANT_CLASSES.outline,
                SIZE_CLASSES[size] || SIZE_CLASSES.sm,
                iconOnlyOnMobile && 'px-2 sm:px-3 gap-0 sm:gap-1.5',
                className
            )}
            {...props}
        >
            {leftIcon ? <span className="shrink-0">{leftIcon}</span> : null}
            {iconOnlyOnMobile ? (
                <span className="hidden sm:inline-flex items-center gap-1">{children}</span>
            ) : (
                children
            )}
            {rightIcon ? <span className="shrink-0">{rightIcon}</span> : null}
        </button>
    );
});

export default AppButton;

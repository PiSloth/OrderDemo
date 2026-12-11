import React from 'react';
import { router } from '@inertiajs/react';
import { ChevronLeft, ChevronRight, RefreshCw, X } from 'lucide-react';
import { AppLayout } from '../../Layouts/AppLayout';
import { AppButton } from '../UI/AppButton';
import { AppFilterPopover } from '../UI/AppFilterPopover';
import { AppDataTable } from '../UI/AppDataTable';
import { cn } from '../../lib/cn';
import { Toaster } from 'react-hot-toast';

/**
 * Mini_POS-aligned AppListPage shell:
 * - Sticky App Bar (Title/Subtitle left; Actions + Base UI Filter Popover + Refresh right)
 * - Sub-header Active Filter Chips with individual remove & Clear all
 * - TanStack React Table with Search & Column Visibility Menu
 * - Sticky Footer with optional Summary Totals + Pagination
 */
export function AppListPage({
    title,
    pageTitle,
    subtitle,
    headerActions,
    headerEndActions,
    filterContent,
    activeFilterChips = [],
    onClearAllFilters,
    onRefresh,
    showRefresh = true,
    data = [],
    columns = [],
    loading = false,
    searchValue,
    onSearchChange,
    searchPlaceholder = 'Search...',
    toolbarActions,
    onRowClick,
    emptyMessage = 'No records found.',
    pagination,
    onPageChange,
    beforeTable,
    afterTable,
    summary,
    children,
}) {
    const [inertiaFetching, setInertiaFetching] = React.useState(false);

    React.useEffect(() => {
        if (typeof router?.on !== 'function') return;
        const offStart = router.on('start', (event) => {
            if (event.detail?.visit?.method === 'get') {
                setInertiaFetching(true);
            }
        });
        const offFinish = router.on('finish', () => setInertiaFetching(false));
        return () => {
            offStart();
            offFinish();
        };
    }, []);

    const activeFilterCount = activeFilterChips.length;
    const totalPages = pagination
        ? Math.max(1, Math.ceil((pagination.total || 0) / (pagination.perPage || 20)))
        : 1;

    return (
        <AppLayout
            title={pageTitle ?? title}
            fullWidth
            header={
                <div className="min-w-0">
                    <h1 className="text-base sm:text-xl font-semibold tracking-tight text-slate-900 dark:text-white leading-tight truncate">
                        {title}
                    </h1>
                    {subtitle ? (
                        <p className="hidden sm:block text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                            {subtitle}
                        </p>
                    ) : null}
                </div>
            }
            actions={
                <div className="flex flex-wrap items-center gap-2">
                    {headerActions}

                    {filterContent ? (
                        <AppFilterPopover
                            activeCount={activeFilterCount}
                            onClearAll={onClearAllFilters}
                        >
                            {filterContent}
                        </AppFilterPopover>
                    ) : null}

                    {headerEndActions}

                    {showRefresh ? (
                        <AppButton
                            variant="outline"
                            size="sm"
                            iconOnlyOnMobile
                            title="Refresh"
                            aria-label="Refresh"
                            leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
                            onClick={() => (onRefresh ? onRefresh() : router.reload())}
                        >
                            Refresh
                        </AppButton>
                    ) : null}
                </div>
            }
            subHeader={
                activeFilterCount > 0 ? (
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-medium text-slate-500 dark:text-slate-400">
                            Active filters:
                        </span>
                        {activeFilterChips.map((chip) => (
                            <span
                                key={chip.key}
                                className="inline-flex items-center gap-1 rounded-full bg-indigo-50 dark:bg-indigo-950/60 px-2.5 py-0.5 font-medium text-indigo-700 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-800"
                            >
                                {chip.label}
                                <button
                                    type="button"
                                    aria-label={`Remove ${chip.label} filter`}
                                    onClick={chip.onRemove}
                                    className="rounded-full p-0.5 hover:bg-indigo-200/60 dark:hover:bg-indigo-900"
                                >
                                    <X className="h-3 w-3" />
                                </button>
                            </span>
                        ))}
                        {onClearAllFilters ? (
                            <button
                                type="button"
                                onClick={onClearAllFilters}
                                className="ml-1 font-medium text-slate-500 hover:text-slate-900 dark:hover:text-white hover:underline"
                            >
                                Clear all
                            </button>
                        ) : null}
                    </div>
                ) : null
            }
            footer={
                pagination || summary ? (
                    <div
                        className={cn(
                            'grid items-center gap-3 text-xs tabular-nums',
                            summary ? 'grid-cols-1 sm:grid-cols-[1fr_auto_1fr]' : 'grid-cols-1'
                        )}
                    >
                        {summary ? (
                            <>
                                <div className="flex items-center justify-start gap-1.5">
                                    <span className="font-medium text-slate-500">
                                        {summary.leftLabel}:
                                    </span>
                                    <span className="text-sm font-bold text-slate-900 dark:text-white">
                                        {summary.leftValue}
                                    </span>
                                </div>
                                <div className="flex items-center justify-start sm:justify-center gap-1.5">
                                    <span className="font-medium text-slate-500">
                                        {summary.centerLabel}:
                                    </span>
                                    <span className="text-sm font-semibold text-slate-900 dark:text-white">
                                        {summary.centerValue}
                                    </span>
                                </div>
                            </>
                        ) : null}

                        {pagination && onPageChange ? (
                            <div className="flex items-center justify-end gap-2">
                                <span className="text-slate-500 dark:text-slate-400">
                                    Page {pagination.currentPage} of {totalPages} ({pagination.total} total)
                                </span>
                                <AppButton
                                    variant="outline"
                                    size="sm"
                                    disabled={pagination.currentPage <= 1}
                                    onClick={() =>
                                        onPageChange(pagination.currentPage - 1, pagination.perPage)
                                    }
                                    leftIcon={<ChevronLeft className="h-3.5 w-3.5" />}
                                >
                                    Prev
                                </AppButton>
                                <AppButton
                                    variant="outline"
                                    size="sm"
                                    disabled={pagination.currentPage >= totalPages}
                                    onClick={() =>
                                        onPageChange(pagination.currentPage + 1, pagination.perPage)
                                    }
                                    rightIcon={<ChevronRight className="h-3.5 w-3.5" />}
                                >
                                    Next
                                </AppButton>
                            </div>
                        ) : null}
                    </div>
                ) : null
            }
        >
            <Toaster position="top-right" toastOptions={{ duration: 4000 }} />
            {beforeTable}
            <AppDataTable
                data={data}
                columns={columns}
                loading={Boolean(loading || inertiaFetching)}
                searchValue={searchValue}
                onSearchChange={onSearchChange}
                searchPlaceholder={searchPlaceholder}
                toolbarActions={toolbarActions}
                onRowClick={onRowClick}
                emptyMessage={emptyMessage}
            />
            {afterTable}
            {children}
        </AppLayout>
    );
}

export default AppListPage;

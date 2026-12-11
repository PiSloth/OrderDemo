import React from 'react';
import {
    flexRender,
    getCoreRowModel,
    getSortedRowModel,
    useReactTable,
} from '@tanstack/react-table';
import { Menu } from '@base-ui/react/menu';
import { ArrowDown, ArrowUp, ArrowUpDown, Columns3, Loader2, Search, X } from 'lucide-react';
import { cn } from '../../lib/cn';
import { AppButton } from './AppButton';

/**
 * Mini_POS-inspired DataTable powered by @tanstack/react-table & @base-ui/react Menu.
 */
export function AppDataTable({
    data = [],
    columns = [],
    loading = false,
    searchValue,
    onSearchChange,
    searchPlaceholder = 'Search...',
    toolbarActions,
    emptyMessage = 'No records found.',
    onRowClick,
    className,
}) {
    const [sorting, setSorting] = React.useState([]);
    const [columnVisibility, setColumnVisibility] = React.useState({});

    const table = useReactTable({
        data,
        columns,
        state: {
            sorting,
            columnVisibility,
        },
        onSortingChange: setSorting,
        onColumnVisibilityChange: setColumnVisibility,
        getCoreRowModel: getCoreRowModel(),
        getSortedRowModel: getSortedRowModel(),
    });

    const hideableColumns = table
        .getAllLeafColumns()
        .filter((col) => col.getCanHide());

    return (
        <div className={cn('space-y-3', className)}>
            {(onSearchChange || toolbarActions || hideableColumns.length > 0) && (
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-1 items-center gap-2 min-w-[200px]">
                        {onSearchChange ? (
                            <div className="relative w-full max-w-md">
                                <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                                <input
                                    type="text"
                                    value={searchValue ?? ''}
                                    onChange={(e) => onSearchChange(e.target.value)}
                                    placeholder={searchPlaceholder}
                                    className="w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 pl-10 pr-10 text-sm text-slate-800 shadow-sm placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                                />
                                {searchValue ? (
                                    <button
                                        type="button"
                                        aria-label="Clear search"
                                        onClick={() => onSearchChange('')}
                                        className="absolute right-2 top-1/2 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-slate-400 hover:bg-stone-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                                    >
                                        <X className="h-4 w-4" />
                                    </button>
                                ) : null}
                            </div>
                        ) : null}
                    </div>

                    <div className="flex items-center gap-2">
                        {toolbarActions}
                        {hideableColumns.length > 0 && (
                            <Menu.Root>
                                <Menu.Trigger
                                    render={
                                        <AppButton
                                            variant="outline"
                                            size="sm"
                                            leftIcon={<Columns3 className="h-3.5 w-3.5" />}
                                        >
                                            Columns
                                        </AppButton>
                                    }
                                />
                                <Menu.Portal>
                                    <Menu.Positioner side="bottom" align="end" sideOffset={4} className="z-[240]">
                                        <Menu.Popup className="min-w-[180px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-1.5 shadow-xl outline-none">
                                            {hideableColumns.map((col) => (
                                                <label
                                                    key={col.id}
                                                    className="flex items-center gap-2 px-2.5 py-1.5 text-xs rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer text-slate-700 dark:text-slate-200"
                                                >
                                                    <input
                                                        type="checkbox"
                                                        checked={col.getIsVisible()}
                                                        onChange={col.getToggleVisibilityHandler()}
                                                        className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                                                    />
                                                    <span className="truncate">
                                                        {typeof col.columnDef.header === 'string'
                                                            ? col.columnDef.header
                                                            : col.id}
                                                    </span>
                                                </label>
                                            ))}
                                        </Menu.Popup>
                                    </Menu.Positioner>
                                </Menu.Portal>
                            </Menu.Root>
                        )}
                    </div>
                </div>
            )}

            <div className="relative rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-xs">
                {loading && (
                    <div className="absolute inset-0 z-10 flex items-center justify-center bg-white/60 dark:bg-slate-900/60 backdrop-blur-[1px]">
                        <Loader2 className="h-5 w-5 animate-spin text-indigo-600" />
                    </div>
                )}

                <div className="overflow-x-auto">
                    <table className="min-w-full divide-y divide-slate-200 dark:divide-slate-800 text-[13px]">
                        <thead className="bg-slate-50/90 dark:bg-slate-800/70">
                            {table.getHeaderGroups().map((headerGroup) => (
                                <tr key={headerGroup.id}>
                                    {headerGroup.headers.map((header) => {
                                        const canSort = header.column.getCanSort();
                                        const sorted = header.column.getIsSorted();
                                        return (
                                            <th
                                                key={header.id}
                                                className={cn(
                                                    'px-3.5 py-2.5 text-left text-xs font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap select-none',
                                                    canSort && 'cursor-pointer hover:text-slate-900 dark:hover:text-white'
                                                )}
                                                onClick={canSort ? header.column.getToggleSortingHandler() : undefined}
                                            >
                                                <div className="inline-flex items-center gap-1">
                                                    {header.isPlaceholder
                                                        ? null
                                                        : flexRender(
                                                              header.column.columnDef.header,
                                                              header.getContext()
                                                          )}
                                                    {canSort &&
                                                        (sorted === 'asc' ? (
                                                            <ArrowUp className="h-3 w-3 text-indigo-600" />
                                                        ) : sorted === 'desc' ? (
                                                            <ArrowDown className="h-3 w-3 text-indigo-600" />
                                                        ) : (
                                                            <ArrowUpDown className="h-3 w-3 opacity-35" />
                                                        ))}
                                                </div>
                                            </th>
                                        );
                                    })}
                                </tr>
                            ))}
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                            {table.getRowModel().rows.length > 0 ? (
                                table.getRowModel().rows.map((row) => (
                                    <tr
                                        key={row.id}
                                        onClick={onRowClick ? () => onRowClick(row.original) : undefined}
                                        className={cn(
                                            'transition-colors',
                                            onRowClick
                                                ? 'cursor-pointer hover:bg-indigo-50/50 dark:hover:bg-indigo-950/30'
                                                : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
                                        )}
                                    >
                                        {row.getVisibleCells().map((cell) => (
                                            <td
                                                key={cell.id}
                                                className="px-3.5 py-2.5 text-slate-700 dark:text-slate-200 align-middle"
                                            >
                                                {flexRender(cell.column.columnDef.cell, cell.getContext())}
                                            </td>
                                        ))}
                                    </tr>
                                ))
                            ) : (
                                <tr>
                                    <td
                                        colSpan={table.getVisibleLeafColumns().length || 1}
                                        className="px-4 py-12 text-center text-xs text-slate-400"
                                    >
                                        {emptyMessage}
                                    </td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>
            </div>
        </div>
    );
}

export default AppDataTable;

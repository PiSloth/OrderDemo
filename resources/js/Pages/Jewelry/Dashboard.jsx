import React, { useEffect, useRef, useState } from 'react';
import { Head, Link, router } from '@inertiajs/react';
import ApexCharts from 'apexcharts';
import AsideLayout from '../../Layouts/AsideLayout';
import {
    Box,
    Button,
    Card,
    CardContent,
    Chip,
    FormControl,
    InputLabel,
    MenuItem,
    Select,
    Stack,
    Table,
    TableBody,
    TableCell,
    TableContainer,
    TableFooter,
    TableHead,
    TableRow,
    Typography,
} from '@mui/material';
import { ClipboardList, RefreshCw } from 'lucide-react';

const RANK_EMOJI = { 1: '🥇', 2: '🥈', 3: '🥉' };

function DonutChart({ chart }) {
    const ref = useRef(null);

    useEffect(() => {
        if (!ref.current) return undefined;
        ref.current.innerHTML = '';

        const labels = chart?.labels || [];
        const series = chart?.series || [];

        const instance = new ApexCharts(ref.current, {
            chart: { type: 'donut', height: 300 },
            labels,
            series,
            legend: { position: 'bottom' },
            dataLabels: { enabled: true },
        });
        instance.render();

        return () => instance.destroy();
    }, [chart]);

    return <div ref={ref} className="w-full" />;
}

export default function Dashboard({
    branches = [],
    categories = [],
    purchaseStatusChart = { labels: [], series: [] },
    registerStatusChart = { labels: [], series: [] },
    today = {},
    dailyBootcampHistory = [],
    predictive = {},
    categoryRegisterSummary = [],
    productRegisterSummary = [],
    purchaseSummaryTotals = { purchased_groups: 0, purchased_batches: 0 },
    filters = {},
}) {
    const [branchId, setBranchId] = useState(filters.branch_id ? String(filters.branch_id) : '');
    const [summaryCategoryId, setSummaryCategoryId] = useState(
        filters.summary_category_id ? String(filters.summary_category_id) : ''
    );
    const [summaryMode, setSummaryMode] = useState('category');
    const [bootcampIndex, setBootcampIndex] = useState(0);

    useEffect(() => {
        setBranchId(filters.branch_id ? String(filters.branch_id) : '');
        setSummaryCategoryId(filters.summary_category_id ? String(filters.summary_category_id) : '');
    }, [filters.branch_id, filters.summary_category_id]);

    const applyFilters = (nextBranch, nextCat) => {
        router.get(
            '/jewelry/dashboard',
            {
                branch_id: nextBranch || undefined,
                summary_category_id: nextCat || undefined,
            },
            { preserveState: true, replace: true }
        );
    };

    const currentSlide = dailyBootcampHistory[bootcampIndex] || null;
    const winner = currentSlide?.skill_winner || null;
    const topRegistrars = currentSlide?.top_registrars || [];

    const gradeValue = Number(winner?.grade_value || 0);
    let gradeClasses = 'bg-slate-100 text-slate-900 dark:bg-slate-700 dark:text-slate-100';
    if (gradeValue === 1) {
        gradeClasses = 'bg-yellow-200 text-slate-900';
    } else if (gradeValue === 2) {
        gradeClasses = 'bg-green-100 text-green-900';
    } else if (gradeValue === 3) {
        gradeClasses = 'bg-red-600 text-white';
    }

    const catTotals = categoryRegisterSummary.reduce(
        (acc, r) => ({
            total_count: acc.total_count + Number(r.total_count || 0),
            total_gram: acc.total_gram + Number(r.total_gram || 0),
            purchased_groups_count: acc.purchased_groups_count + Number(r.purchased_groups_count || 0),
            purchased_batches_count: acc.purchased_batches_count + Number(r.purchased_batches_count || 0),
            purchased_count: acc.purchased_count + Number(r.purchased_count || 0),
            registered_count: acc.registered_count + Number(r.registered_count || 0),
        }),
        {
            total_count: 0,
            total_gram: 0,
            purchased_groups_count: 0,
            purchased_batches_count: 0,
            purchased_count: 0,
            registered_count: 0,
        }
    );

    const prodTotals = productRegisterSummary.reduce(
        (acc, r) => ({
            total_count: acc.total_count + Number(r.total_count || 0),
            total_gram: acc.total_gram + Number(r.total_gram || 0),
            purchased_count: acc.purchased_count + Number(r.purchased_count || 0),
            registered_count: acc.registered_count + Number(r.registered_count || 0),
        }),
        { total_count: 0, total_gram: 0, purchased_count: 0, registered_count: 0 }
    );

    return (
        <AsideLayout title="Jewelry Purchasing Dashboard">
            <Head title="Jewelry Purchasing Dashboard" />
            <Box sx={{ p: { xs: 2, md: 3 }, maxWidth: 1440, mx: 'auto' }}>
                <Stack
                    direction={{ xs: 'column', sm: 'row' }}
                    justifyContent="space-between"
                    alignItems={{ xs: 'stretch', sm: 'center' }}
                    spacing={2}
                    sx={{ mb: 3 }}
                >
                    <Box>
                        <Typography variant="h5" fontWeight={700}>
                            Jewelry Purchasing Dashboard
                        </Typography>
                        <Typography variant="body2" color="text.secondary">
                            Purchase status, registration status, and daily metrics.
                        </Typography>
                    </Box>

                    <Stack direction="row" spacing={1.5} alignItems="center">
                        <FormControl size="small" sx={{ minWidth: 180 }}>
                            <InputLabel>Branch</InputLabel>
                            <Select
                                label="Branch"
                                value={branchId}
                                onChange={(e) => {
                                    setBranchId(e.target.value);
                                    applyFilters(e.target.value, summaryCategoryId);
                                }}
                            >
                                <MenuItem value="">All</MenuItem>
                                {branches.map((b) => (
                                    <MenuItem key={b.id} value={String(b.id)}>
                                        {b.name}
                                    </MenuItem>
                                ))}
                            </Select>
                        </FormControl>

                        <Button
                            component={Link}
                            href="/jewelry/groups"
                            variant="contained"
                            startIcon={<ClipboardList size={16} />}
                        >
                            Groups
                        </Button>
                    </Stack>
                </Stack>

                {/* Daily Prize Bootcamp Carousel */}
                <div className="mb-5 rounded-lg border border-slate-200 bg-gradient-to-r from-yellow-50 to-white p-5 dark:border-slate-700 dark:from-yellow-900/10 dark:to-slate-800">
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
                        <div>
                            <div className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-300">
                                Daily Prize Bootcamp
                            </div>
                            <div className="mt-1 text-2xl font-extrabold text-slate-900 dark:text-white">
                                Champions 🏆
                            </div>
                        </div>

                        <div className="flex items-center gap-3">
                            <div className="text-sm font-medium text-slate-600 dark:text-slate-200">
                                Motivation: win by speed + accuracy
                            </div>
                            {dailyBootcampHistory.length > 0 && (
                                <Stack direction="row" spacing={1}>
                                    <Button
                                        size="small"
                                        variant="outlined"
                                        disabled={bootcampIndex === 0}
                                        onClick={() => setBootcampIndex((i) => Math.max(0, i - 1))}
                                    >
                                        Prev
                                    </Button>
                                    <Button
                                        size="small"
                                        variant="outlined"
                                        disabled={bootcampIndex >= dailyBootcampHistory.length - 1}
                                        onClick={() =>
                                            setBootcampIndex((i) =>
                                                Math.min(dailyBootcampHistory.length - 1, i + 1)
                                            )
                                        }
                                    >
                                        Next
                                    </Button>
                                </Stack>
                            )}
                        </div>
                    </div>

                    {currentSlide ? (
                        <>
                            <div className="mt-2 text-xs font-medium text-slate-500 dark:text-slate-300">
                                {currentSlide.is_today ? `Today (${currentSlide.date})` : currentSlide.date}
                                <span className="mx-2">•</span>
                                {bootcampIndex + 1} / {dailyBootcampHistory.length}
                            </div>

                            <div className="mt-4 grid gap-4 lg:grid-cols-2">
                                <div className="rounded-lg border border-slate-200 bg-white/80 p-4 dark:border-slate-700 dark:bg-slate-900/20">
                                    <div className="flex items-center justify-between">
                                        <div className="text-sm font-semibold text-slate-900 dark:text-white">
                                            Purchase Skill Grade Winner
                                        </div>
                                        {winner?.grade_label && (
                                            <span className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-sm font-semibold ${gradeClasses}`}>
                                                <span>{winner.grade_label}</span>
                                                {gradeValue === 1 && <span>👑</span>}
                                                {gradeValue === 3 && <span>💪</span>}
                                            </span>
                                        )}
                                    </div>

                                    {winner ? (
                                        <div className="mt-3">
                                            <div className="text-2xl font-extrabold text-slate-900 dark:text-white">
                                                {winner.user_name || '—'}
                                            </div>
                                            <div className="mt-1 text-sm text-slate-600 dark:text-slate-200">
                                                Group <strong>{winner.group_number}</strong>
                                                <span className="mx-2">•</span>
                                                Time <strong>{winner.mins !== null ? `${winner.mins} min` : '—'}</strong>
                                                <span className="mx-2">•</span>
                                                Items <strong>{Number(winner.items_count || 0)}</strong>
                                                <span className="mx-2">•</span>
                                                Registered <strong>{Number(winner.registered_count || 0)}</strong>
                                            </div>
                                        </div>
                                    ) : (
                                        <div className="mt-3 text-sm text-slate-600 dark:text-slate-200">
                                            No finished purchases on this day yet.
                                        </div>
                                    )}
                                </div>

                                <div className="rounded-lg border border-slate-200 bg-white/80 p-4 dark:border-slate-700 dark:bg-slate-900/20">
                                    <div className="text-sm font-semibold text-slate-900 dark:text-white">
                                        Top Registrars
                                    </div>
                                    {topRegistrars.length > 0 ? (
                                        <div className="mt-3 grid gap-2">
                                            {topRegistrars.map((row, idx) => {
                                                const rank = idx + 1;
                                                return (
                                                    <div
                                                        key={row.user_id}
                                                        className="flex items-center justify-between rounded-md border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                                                    >
                                                        <div className="flex items-center gap-3">
                                                            <div className="text-xl font-extrabold">
                                                                {RANK_EMOJI[rank] || `#${rank}`}
                                                            </div>
                                                            <div>
                                                                <div className="text-base font-bold text-slate-900 dark:text-white">
                                                                    {row.user_name || '—'}
                                                                </div>
                                                                <div className="text-xs text-slate-500 dark:text-slate-300">
                                                                    Registered items
                                                                </div>
                                                            </div>
                                                        </div>
                                                        <div className="text-2xl font-extrabold tabular-nums text-slate-900 dark:text-white">
                                                            {Number(row.registered_count || 0)}
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    ) : (
                                        <div className="mt-3 text-sm text-slate-600 dark:text-slate-200">
                                            No registrations on this day yet.
                                        </div>
                                    )}
                                </div>
                            </div>
                        </>
                    ) : (
                        <div className="mt-4 text-sm text-slate-600 dark:text-slate-200">
                            No daily bootcamp results yet.
                        </div>
                    )}
                </div>

                {/* Charts */}
                <Box
                    sx={{
                        display: 'grid',
                        gap: 2,
                        gridTemplateColumns: { xs: '1fr', lg: 'repeat(2, 1fr)' },
                        mb: 3,
                    }}
                >
                    <Card variant="outlined">
                        <CardContent>
                            <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1 }}>
                                <Typography variant="subtitle2" fontWeight={700}>
                                    Purchase Status
                                </Typography>
                                <Button
                                    size="small"
                                    variant="outlined"
                                    startIcon={<RefreshCw size={13} />}
                                    onClick={() => router.reload({ preserveScroll: true })}
                                >
                                    Refresh
                                </Button>
                            </Stack>
                            <DonutChart chart={purchaseStatusChart} />
                        </CardContent>
                    </Card>

                    <Card variant="outlined">
                        <CardContent>
                            <Typography variant="subtitle2" fontWeight={700} sx={{ mb: 1 }}>
                                Registration Status
                            </Typography>
                            <DonutChart chart={registerStatusChart} />
                        </CardContent>
                    </Card>
                </Box>

                {/* Register Summary */}
                <Card variant="outlined" sx={{ mb: 3 }}>
                    <CardContent>
                        <Stack
                            direction={{ xs: 'column', sm: 'row' }}
                            justifyContent="space-between"
                            alignItems={{ xs: 'flex-start', sm: 'center' }}
                            spacing={2}
                            sx={{ mb: 2 }}
                        >
                            <Box>
                                <Typography variant="subtitle2" fontWeight={700}>
                                    Register Summary
                                </Typography>
                                <Typography variant="caption" color="text.secondary" display="block">
                                    Switch: Category (default) / Product
                                </Typography>
                                <Stack direction="row" spacing={1} sx={{ mt: 1 }} flexWrap="wrap">
                                    <Chip
                                        size="small"
                                        label={`Purchased groups: ${Number(purchaseSummaryTotals.purchased_groups || 0)}`}
                                    />
                                    <Chip
                                        size="small"
                                        label={`Purchased batches: ${Number(purchaseSummaryTotals.purchased_batches || 0)}`}
                                    />
                                </Stack>
                            </Box>

                            <Stack direction="row" spacing={1.5} alignItems="center">
                                <div className="inline-flex rounded-full border border-slate-300 bg-slate-100 p-1 dark:border-slate-600 dark:bg-slate-900">
                                    <button
                                        type="button"
                                        onClick={() => setSummaryMode('category')}
                                        className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                                            summaryMode === 'category'
                                                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white'
                                                : 'text-slate-600 dark:text-slate-300'
                                        }`}
                                    >
                                        Category
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setSummaryMode('product')}
                                        className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                                            summaryMode === 'product'
                                                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white'
                                                : 'text-slate-600 dark:text-slate-300'
                                        }`}
                                    >
                                        Product
                                    </button>
                                </div>

                                {summaryMode === 'product' && (
                                    <FormControl size="small" sx={{ minWidth: 160 }}>
                                        <InputLabel>Category</InputLabel>
                                        <Select
                                            label="Category"
                                            value={summaryCategoryId}
                                            onChange={(e) => {
                                                setSummaryCategoryId(e.target.value);
                                                applyFilters(branchId, e.target.value);
                                            }}
                                        >
                                            <MenuItem value="">All</MenuItem>
                                            {categories.map((c) => (
                                                <MenuItem key={c.id} value={String(c.id)}>
                                                    {c.name}
                                                </MenuItem>
                                            ))}
                                        </Select>
                                    </FormControl>
                                )}
                            </Stack>
                        </Stack>

                        {summaryMode === 'category' ? (
                            <TableContainer>
                                <Table size="small">
                                    <TableHead>
                                        <TableRow>
                                            <TableCell>Category</TableCell>
                                            <TableCell>Total Count</TableCell>
                                            <TableCell>Total Gram</TableCell>
                                            <TableCell>Purchased Groups</TableCell>
                                            <TableCell>Purchased Batches</TableCell>
                                            <TableCell>Purchased Items</TableCell>
                                            <TableCell>Registered</TableCell>
                                        </TableRow>
                                    </TableHead>
                                    <TableBody>
                                        {categoryRegisterSummary.length === 0 ? (
                                            <TableRow>
                                                <TableCell colSpan={7} sx={{ py: 3, color: 'text.secondary' }}>
                                                    No items found.
                                                </TableCell>
                                            </TableRow>
                                        ) : (
                                            categoryRegisterSummary.map((row, idx) => {
                                                const done =
                                                    row.total_count > 0 && row.registered_count >= row.total_count;
                                                return (
                                                    <TableRow
                                                        key={row.category_id ?? `uncat-${idx}`}
                                                        sx={{
                                                            bgcolor: done ? 'rgba(220, 252, 231, 0.5)' : 'transparent',
                                                        }}
                                                    >
                                                        <TableCell>{row.category_name}</TableCell>
                                                        <TableCell>{row.total_count}</TableCell>
                                                        <TableCell>{Number(row.total_gram || 0).toFixed(3)}</TableCell>
                                                        <TableCell>{row.purchased_groups_count}</TableCell>
                                                        <TableCell>{row.purchased_batches_count}</TableCell>
                                                        <TableCell>{row.purchased_count}</TableCell>
                                                        <TableCell>{row.registered_count}</TableCell>
                                                    </TableRow>
                                                );
                                            })
                                        )}
                                    </TableBody>
                                    <TableFooter>
                                        <TableRow>
                                            <TableCell sx={{ fontWeight: 700 }}>Grand Total</TableCell>
                                            <TableCell sx={{ fontWeight: 700 }}>{catTotals.total_count}</TableCell>
                                            <TableCell sx={{ fontWeight: 700 }}>
                                                {catTotals.total_gram.toFixed(3)}
                                            </TableCell>
                                            <TableCell sx={{ fontWeight: 700 }}>
                                                {catTotals.purchased_groups_count}
                                            </TableCell>
                                            <TableCell sx={{ fontWeight: 700 }}>
                                                {catTotals.purchased_batches_count}
                                            </TableCell>
                                            <TableCell sx={{ fontWeight: 700 }}>{catTotals.purchased_count}</TableCell>
                                            <TableCell sx={{ fontWeight: 700 }}>{catTotals.registered_count}</TableCell>
                                        </TableRow>
                                    </TableFooter>
                                </Table>
                            </TableContainer>
                        ) : (
                            <TableContainer>
                                <Table size="small">
                                    <TableHead>
                                        <TableRow>
                                            <TableCell>Item Name</TableCell>
                                            <TableCell>Total Count</TableCell>
                                            <TableCell>Total Gram</TableCell>
                                            <TableCell>Purchased</TableCell>
                                            <TableCell>Registered</TableCell>
                                        </TableRow>
                                    </TableHead>
                                    <TableBody>
                                        {productRegisterSummary.length === 0 ? (
                                            <TableRow>
                                                <TableCell colSpan={5} sx={{ py: 3, color: 'text.secondary' }}>
                                                    No items found.
                                                </TableCell>
                                            </TableRow>
                                        ) : (
                                            productRegisterSummary.map((row) => {
                                                const done =
                                                    row.total_count > 0 && row.registered_count >= row.total_count;
                                                return (
                                                    <TableRow
                                                        key={row.product_name}
                                                        sx={{
                                                            bgcolor: done ? 'rgba(220, 252, 231, 0.5)' : 'transparent',
                                                        }}
                                                    >
                                                        <TableCell>{row.product_name}</TableCell>
                                                        <TableCell>{row.total_count}</TableCell>
                                                        <TableCell>{Number(row.total_gram || 0).toFixed(3)}</TableCell>
                                                        <TableCell>{row.purchased_count}</TableCell>
                                                        <TableCell>{row.registered_count}</TableCell>
                                                    </TableRow>
                                                );
                                            })
                                        )}
                                    </TableBody>
                                    <TableFooter>
                                        <TableRow>
                                            <TableCell sx={{ fontWeight: 700 }}>Grand Total</TableCell>
                                            <TableCell sx={{ fontWeight: 700 }}>{prodTotals.total_count}</TableCell>
                                            <TableCell sx={{ fontWeight: 700 }}>
                                                {prodTotals.total_gram.toFixed(3)}
                                            </TableCell>
                                            <TableCell sx={{ fontWeight: 700 }}>{prodTotals.purchased_count}</TableCell>
                                            <TableCell sx={{ fontWeight: 700 }}>{prodTotals.registered_count}</TableCell>
                                        </TableRow>
                                    </TableFooter>
                                </Table>
                            </TableContainer>
                        )}
                    </CardContent>
                </Card>

                {/* Today & Predictive */}
                <Box
                    sx={{
                        display: 'grid',
                        gap: 2,
                        gridTemplateColumns: { xs: '1fr', lg: 'repeat(2, 1fr)' },
                    }}
                >
                    <Card variant="outlined">
                        <CardContent>
                            <Typography variant="subtitle2" fontWeight={700} sx={{ mb: 2 }}>
                                Today
                            </Typography>
                            <Box
                                sx={{
                                    display: 'grid',
                                    gap: 1.5,
                                    gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, 1fr)' },
                                }}
                            >
                                <MetricCard label="Finished Groups" value={Number(today.finished_groups || 0)} />
                                <MetricCard label="Finished Items" value={Number(today.finished_items || 0)} />
                                <MetricCard label="Groups Created" value={Number(today.groups_created || 0)} />
                                <MetricCard
                                    label="Purchase Completion Rate"
                                    value={
                                        today.purchase_completion_rate !== null &&
                                        typeof today.purchase_completion_rate !== 'undefined'
                                            ? `${today.purchase_completion_rate}%`
                                            : '—'
                                    }
                                />
                                <Box sx={{ gridColumn: { sm: 'span 2' } }}>
                                    <MetricCard
                                        label="Registered Items Today"
                                        value={Number(today.registered_items || 0)}
                                    />
                                </Box>
                            </Box>
                        </CardContent>
                    </Card>

                    <Card variant="outlined">
                        <CardContent>
                            <Typography variant="subtitle2" fontWeight={700} sx={{ mb: 2 }}>
                                Predictive ({Number(predictive.window_days || 0)}-day avg)
                            </Typography>
                            <Box
                                sx={{
                                    display: 'grid',
                                    gap: 1.5,
                                    gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, 1fr)' },
                                }}
                            >
                                <MetricCard
                                    label="Avg Purchase Items / day"
                                    value={predictive.avg_purchase_items_per_day ?? 0}
                                />
                                <MetricCard
                                    label="Remaining Purchase Items"
                                    value={Number(predictive.remaining_purchase_items || 0)}
                                />
                                <MetricCard
                                    label="Days to Clear Purchase"
                                    value={predictive.days_to_clear_purchase ?? '—'}
                                />
                                <MetricCard
                                    label="Avg Register Items / day"
                                    value={predictive.avg_register_items_per_day ?? 0}
                                />
                                <MetricCard
                                    label="Remaining Register Items"
                                    value={Number(predictive.remaining_register_items || 0)}
                                />
                                <MetricCard
                                    label="Days to Clear Register"
                                    value={predictive.days_to_clear_register ?? '—'}
                                />
                            </Box>
                        </CardContent>
                    </Card>
                </Box>
            </Box>
        </AsideLayout>
    );
}

function MetricCard({ label, value }) {
    return (
        <Box sx={{ p: 1.5, borderRadius: 1.5, border: '1px solid', borderColor: 'divider' }}>
            <Typography variant="caption" color="text.secondary">
                {label}
            </Typography>
            <Typography variant="h6" fontWeight={700} sx={{ mt: 0.5 }}>
                {value}
            </Typography>
        </Box>
    );
}

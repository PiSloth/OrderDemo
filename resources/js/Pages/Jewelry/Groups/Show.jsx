import React, { useEffect, useState } from 'react';
import { Head, Link, router, usePage } from '@inertiajs/react';
import AsideLayout from '../../../Layouts/AsideLayout';
import {
    Alert,
    Badge,
    Box,
    Button,
    Card,
    Checkbox,
    Dialog,
    DialogContent,
    DialogTitle,
    IconButton,
    Stack,
    Switch,
    Table,
    TableBody,
    TableCell,
    TableContainer,
    TableHead,
    TableRow,
    TextField,
    Typography,
} from '@mui/material';
import { ArrowLeft, Check, Copy, MessageSquare, X } from 'lucide-react';

const formatWeight = (val, decimals = 3) => {
    const n = Number(val || 0);
    if (n === 0) return '';
    return n.toFixed(decimals);
};

const formatHalfStone = (stonePrice) => {
    const n = Number(stonePrice || 0);
    if (n === 0) return '';
    const half = n / 2;
    return Number.isInteger(half) ? String(half) : half.toFixed(1).replace(/\.0$/, '');
};

const formatInt = (val) => {
    const n = Number(val || 0);
    return n === 0 ? '' : String(Math.round(n));
};

const copyText = (text) => {
    if (text === null || typeof text === 'undefined') return;
    const t = String(text);
    if (t === '') return;
    try {
        if (navigator?.clipboard?.writeText) {
            navigator.clipboard.writeText(t);
            return;
        }
    } catch {
        // Fallback below
    }
    const el = document.createElement('textarea');
    el.value = t;
    el.setAttribute('readonly', 'readonly');
    el.style.position = 'absolute';
    el.style.left = '-9999px';
    document.body.appendChild(el);
    el.select();
    document.execCommand('copy');
    document.body.removeChild(el);
};

export default function Show({
    group,
    items = [],
    batchSummaries = [],
    footer = {},
    durationMinutes = null,
    gradeLabel = null,
    gradeValue = null,
    comments = [],
}) {
    const { flash = {}, errors = {} } = usePage().props;

    const initialViewMode =
        group.purchase_status === 'done' || group.is_purchase ? 'items' : 'batch';

    const [viewMode, setViewMode] = useState(initialViewMode);
    const [extraCols, setExtraCols] = useState(false);
    const [commentsOpen, setCommentsOpen] = useState(false);
    const [poReference, setPoReference] = useState(group.po_reference || '');
    const [commentContent, setCommentContent] = useState('');
    const [copiedKeys, setCopiedKeys] = useState({});
    const [elapsed, setElapsed] = useState('00:00');

    useEffect(() => {
        setPoReference(group.po_reference || '');
    }, [group.po_reference]);

    // Live elapsed timer
    useEffect(() => {
        const startTs = group.started_at_ts ? Number(group.started_at_ts) : null;
        const finishTs = group.finished_at_ts ? Number(group.finished_at_ts) : null;

        const tick = () => {
            if (!startTs) {
                setElapsed('00:00');
                return;
            }
            const nowTs = Math.floor(Date.now() / 1000);
            const endTs = finishTs || nowTs;
            const total = Math.max(0, endTs - startTs);
            const m = Math.floor(total / 60);
            const s = total % 60;
            setElapsed(`${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`);
        };

        tick();
        if (startTs && !finishTs) {
            const id = setInterval(tick, 1000);
            return () => clearInterval(id);
        }
        return undefined;
    }, [group.started_at_ts, group.finished_at_ts]);

    const markCopied = (key) => {
        if (!key) return;
        setCopiedKeys((prev) => ({ ...prev, [key]: true }));
        setTimeout(() => {
            setCopiedKeys((prev) => ({ ...prev, [key]: false }));
        }, 1500);
    };

    const isCopied = (key) => Boolean(copiedKeys[key]);

    const isRunning = Boolean(group.started_at_ts && !group.finished_at_ts);
    const allBatchesPosted =
        items.length === 0 || batchSummaries.every((b) => Boolean(b.is_post));
    const canFinish = poReference.trim() !== '' && allBatchesPosted;
    const anyBatchPosted = batchSummaries.some((b) => Boolean(b.is_post));
    const showGrandTotal = batchSummaries.length > 1;
    const displayTotalGram = Number(footer.total_weight_plus_deduction ?? footer.total_weight ?? 0);

    const gradeLower = String(gradeLabel || '').toLowerCase();
    let infoBgClass = 'bg-white dark:bg-slate-800';
    if (gradeLower === 'excellent') {
        infoBgClass = 'bg-gradient-to-r from-yellow-100 to-yellow-200 dark:from-yellow-900/20 dark:to-slate-800';
    } else if (gradeLower === 'good') {
        infoBgClass = 'bg-gradient-to-r from-green-100 to-green-200 dark:from-green-900/20 dark:to-slate-800';
    } else if (gradeLower === 'fighting') {
        infoBgClass = 'bg-gradient-to-r from-red-100 to-red-200 dark:from-red-900/20 dark:to-slate-800';
    }

    let gradeBadgeClass = 'bg-slate-100 text-slate-900 dark:bg-slate-700 dark:text-slate-100';
    if (gradeLower === 'excellent') {
        gradeBadgeClass = 'bg-yellow-200 text-slate-900 dark:bg-yellow-300 dark:text-slate-900';
    } else if (gradeLower === 'good') {
        gradeBadgeClass = 'bg-green-100 text-green-900 dark:bg-green-200 dark:text-green-900';
    } else if (gradeLower === 'fighting') {
        gradeBadgeClass = 'bg-red-600 text-white';
    }

    const handleStart = () => {
        router.post(`/jewelry/groups/${group.id}/start`, {}, { preserveScroll: true });
    };

    const handleFinish = () => {
        router.post(
            `/jewelry/groups/${group.id}/finish`,
            { po_reference: poReference },
            { preserveScroll: true }
        );
    };

    const handleSavePo = () => {
        router.post(
            `/jewelry/groups/${group.id}/po-reference`,
            { po_reference: poReference },
            { preserveScroll: true }
        );
    };

    const handleBatchPostChange = (batchId, isPost) => {
        router.post(
            `/jewelry/groups/${group.id}/batches/${batchId}/post`,
            { is_post: isPost },
            { preserveScroll: true }
        );
    };

    const handleToggleRegister = (itemId) => {
        router.post(
            `/jewelry/groups/${group.id}/items/${itemId}/toggle-register`,
            {},
            { preserveScroll: true }
        );
    };

    const handleRegisterItem = (itemId) => {
        router.post(
            `/jewelry/groups/${group.id}/items/${itemId}/register`,
            {},
            { preserveScroll: true }
        );
    };

    const handleAddComment = (e) => {
        e.preventDefault();
        if (!commentContent.trim()) return;
        router.post(
            `/jewelry/groups/${group.id}/comments`,
            { content: commentContent },
            {
                preserveScroll: true,
                onSuccess: () => setCommentContent(''),
            }
        );
    };

    const CopyValueButton = ({ value, copyKey, onAfterCopy, alignRight = true }) => {
        if (!value) return null;
        const active = isCopied(copyKey);
        return (
            <button
                type="button"
                title="Copy"
                onClick={() => {
                    copyText(value);
                    markCopied(copyKey);
                    if (onAfterCopy) onAfterCopy();
                }}
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs tabular-nums transition ${
                    alignRight ? 'justify-end' : 'justify-center'
                } ${
                    active
                        ? 'border-green-500 bg-green-50 text-green-700 dark:bg-green-900/20 dark:text-green-300'
                        : 'border-slate-300 text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-700'
                }`}
            >
                <span>{value}</span>
                {active ? <Check size={13} /> : <Copy size={13} />}
            </button>
        );
    };

    return (
        <AsideLayout title={`Group ${group.number}`}>
            <Head title={`Group ${group.number}`} />
            <Box sx={{ p: { xs: 2, md: 3 }, maxWidth: 1600, mx: 'auto' }}>
                {/* Top Action Bar */}
                <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2.5 }}>
                    <Button
                        component={Link}
                        href="/jewelry/groups"
                        variant="outlined"
                        startIcon={<ArrowLeft size={16} />}
                    >
                        Back
                    </Button>

                    <Stack direction="row" spacing={1.5} alignItems="center">
                        <IconButton
                            onClick={() => setCommentsOpen(true)}
                            sx={{ border: '1px solid', borderColor: 'divider', borderRadius: 2 }}
                            aria-label="Open comments"
                        >
                            <Badge badgeContent={comments.length} color="primary">
                                <MessageSquare size={18} />
                            </Badge>
                        </IconButton>

                        <Button
                            variant={isRunning ? 'contained' : 'outlined'}
                            color={isRunning ? 'warning' : 'primary'}
                            disabled={isRunning}
                            onClick={handleStart}
                        >
                            {isRunning ? (
                                <span className="inline-flex items-center gap-1.5">
                                    <span className="inline-block h-2 w-2 rounded-full bg-amber-600 animate-pulse" />
                                    Running ⚡
                                </span>
                            ) : (
                                'Start'
                            )}
                        </Button>

                        <Button
                            variant="outlined"
                            disabled={!canFinish}
                            onClick={handleFinish}
                        >
                            Finish
                        </Button>
                    </Stack>
                </Stack>

                {flash?.message && (
                    <Alert severity="success" sx={{ mb: 2 }}>
                        {flash.message}
                    </Alert>
                )}

                {flash?.error && (
                    <Alert severity="error" sx={{ mb: 2 }}>
                        {flash.error}
                    </Alert>
                )}

                {/* Info Card */}
                <div className={`mb-5 rounded-lg border border-slate-200 p-4 dark:border-slate-700 ${infoBgClass}`}>
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                        <div>
                            <h1 className="text-xl font-semibold text-slate-900 dark:text-white">
                                Group {group.number}
                            </h1>
                            <div className="mt-1 text-sm text-slate-600 dark:text-slate-300">
                                Purchaser:{' '}
                                <span className="font-medium text-slate-800 dark:text-slate-100">
                                    {group.purchase_by_name || '—'}
                                </span>
                                <span className="mx-2">•</span>
                                Status:{' '}
                                <span className="font-medium text-slate-800 dark:text-slate-100">
                                    {group.purchase_status || '—'}
                                </span>
                            </div>
                        </div>

                        <div className="grid gap-1.5 text-sm text-slate-700 dark:text-slate-200 sm:text-right">
                            <div>
                                Time taken:{' '}
                                <span className="font-semibold">
                                    {durationMinutes !== null ? `${durationMinutes} min` : '—'}
                                </span>
                            </div>
                            <div>
                                Elapsed:{' '}
                                <span className="inline-block w-[46px] text-right font-semibold tabular-nums">
                                    {elapsed}
                                </span>
                            </div>
                            <div>
                                Grade:{' '}
                                <span className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-0.5 font-semibold ${gradeBadgeClass}`}>
                                    {gradeValue !== null ? (
                                        <>
                                            <span>{gradeLabel}</span>
                                            {gradeLower === 'excellent' && <span aria-label="Excellent">👑</span>}
                                            {gradeLower === 'fighting' && <span aria-label="Fighting">💪</span>}
                                        </>
                                    ) : (
                                        '—'
                                    )}
                                </span>
                            </div>
                        </div>
                    </div>

                    <div className="mt-4 grid gap-3 sm:grid-cols-2 sm:items-end">
                        <div>
                            <Typography variant="caption" fontWeight={600} display="block" sx={{ mb: 0.5 }}>
                                PO Reference
                            </Typography>
                            <Stack direction="row" spacing={1}>
                                <TextField
                                    fullWidth
                                    size="small"
                                    value={poReference}
                                    onChange={(e) => setPoReference(e.target.value)}
                                    error={Boolean(errors.po_reference)}
                                    helperText={errors.po_reference}
                                    sx={{ bgcolor: 'background.paper', borderRadius: 1 }}
                                />
                                <Button variant="contained" onClick={handleSavePo}>
                                    Save
                                </Button>
                            </Stack>
                        </div>

                        <div className="text-sm text-slate-700 dark:text-slate-200 sm:text-right">
                            <div>
                                Started:{' '}
                                <span className="font-medium">{group.started_at_formatted || '—'}</span>
                            </div>
                            <div>
                                Finished:{' '}
                                <span className="font-medium">{group.finished_at_formatted || '—'}</span>
                            </div>
                        </div>
                    </div>
                </div>

                {/* Main Table Card */}
                <Card
                    variant="outlined"
                    sx={{
                        overflow: 'hidden',
                        opacity: group.started_at_ts ? 1 : 0.7,
                    }}
                >
                    <div
                        className={`px-4 py-3 border-b dark:border-slate-700 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between ${
                            showGrandTotal && anyBatchPosted
                                ? 'border-green-200 dark:border-green-700 bg-green-100 dark:bg-green-900/20 text-green-900 dark:text-green-200'
                                : 'border-slate-200 bg-slate-50 dark:bg-slate-900/40 text-slate-700 dark:text-slate-200'
                        }`}
                    >
                        <div className="text-sm">
                            <span className="font-medium">View:</span>
                            {showGrandTotal && viewMode === 'batch' && (
                                <span>
                                    <span className="mx-2">•</span>
                                    <span className="font-medium">Grand total:</span>{' '}
                                    <span className="font-semibold">{Number(footer.item_count || 0)}</span> items
                                    <span className="mx-2">•</span>
                                    <span className="font-semibold">{displayTotalGram.toFixed(3)}</span> total gram
                                </span>
                            )}
                        </div>

                        <Stack direction="row" spacing={3} alignItems="center">
                            <Stack direction="row" spacing={0.5} alignItems="center">
                                <Typography variant="caption" fontWeight={600}>
                                    Batch totals
                                </Typography>
                                <Switch
                                    size="small"
                                    checked={viewMode === 'items'}
                                    onChange={(e) => setViewMode(e.target.checked ? 'items' : 'batch')}
                                />
                                <Typography variant="caption" fontWeight={600}>
                                    All items
                                </Typography>
                            </Stack>

                            <Stack direction="row" spacing={0.5} alignItems="center">
                                <Typography variant="caption" fontWeight={600}>
                                    External/Lot
                                </Typography>
                                <Switch
                                    size="small"
                                    checked={extraCols}
                                    onChange={(e) => setExtraCols(e.target.checked)}
                                />
                                <Typography variant="caption" fontWeight={600}>
                                    {extraCols ? 'On' : 'Off'}
                                </Typography>
                            </Stack>
                        </Stack>
                    </div>

                    <div className={!group.started_at_ts ? 'blur-sm pointer-events-none select-none' : ''}>
                        {viewMode === 'batch' ? (
                            <TableContainer>
                                <Table size="small">
                                    <TableHead>
                                        <TableRow>
                                            <TableCell>
                                                <div>Batch</div>
                                                <div className="text-[10px] font-normal text-slate-400">batch_id</div>
                                            </TableCell>
                                            <TableCell>
                                                <div>Product</div>
                                                <div className="text-[10px] font-normal text-slate-400">product_name</div>
                                            </TableCell>
                                            <TableCell>
                                                <div>Quality</div>
                                                <div className="text-[10px] font-normal text-slate-400">quality</div>
                                            </TableCell>
                                            <TableCell align="right">
                                                <div>Total Weight</div>
                                                <div className="text-[10px] font-normal text-slate-400">total_weight</div>
                                            </TableCell>
                                            <TableCell align="right">
                                                <div>ပန်းထိမ်အလျော့တွက်</div>
                                                <div className="text-[10px] font-normal text-slate-400">goldsmith_deduction</div>
                                            </TableCell>
                                            <TableCell align="right">
                                                <div>ပန်းထိမ် လက်ခ</div>
                                                <div className="text-[10px] font-normal text-slate-400">goldsmith_labor_fee</div>
                                            </TableCell>
                                            <TableCell align="right">
                                                <div>ကျောက်ချိန်</div>
                                                <div className="text-[10px] font-normal text-slate-400">kyauk_weight</div>
                                            </TableCell>
                                            <TableCell align="right">
                                                <div>ကျောက်ဖိုး</div>
                                                <div className="text-[10px] font-normal text-slate-400">stone_price</div>
                                            </TableCell>
                                            <TableCell align="center">
                                                <div>Post</div>
                                                <div className="text-[10px] font-normal text-slate-400">is_post</div>
                                            </TableCell>
                                        </TableRow>
                                    </TableHead>
                                    <TableBody>
                                        {batchSummaries.map((batch) => {
                                            const bId = Number(batch.batch_id);
                                            const bKey = `b-${bId}`;
                                            const isPosted = Boolean(batch.is_post);
                                            const bw = formatWeight(batch.total_weight, 3);
                                            const bded = formatWeight(batch.goldsmith_deduction, 3);
                                            const blabor = formatInt(batch.goldsmith_labor_fee);
                                            const bkg = formatWeight(batch.kyauk_weight, 3);
                                            const bstone = formatHalfStone(batch.stone_price);

                                            return (
                                                <TableRow
                                                    key={bId}
                                                    sx={{
                                                        bgcolor: isPosted
                                                            ? 'rgba(220, 252, 231, 0.7)'
                                                            : 'transparent',
                                                        '.dark &': {
                                                            bgcolor: isPosted
                                                                ? 'rgba(20, 83, 45, 0.25)'
                                                                : 'transparent',
                                                        },
                                                    }}
                                                >
                                                    <TableCell sx={{ fontWeight: 600 }}>#{bId}</TableCell>
                                                    <TableCell>
                                                        <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
                                                            <span className="font-medium">{batch.product_name}</span>
                                                            <CopyValueButton
                                                                value={batch.product_name}
                                                                copyKey={`copy-${bKey}-pn`}
                                                            />
                                                            <button
                                                                type="button"
                                                                title="Copy count"
                                                                onClick={() => {
                                                                    copyText(String(batch.count));
                                                                    markCopied(`copy-${bKey}-cnt`);
                                                                }}
                                                                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${
                                                                    isCopied(`copy-${bKey}-cnt`)
                                                                        ? 'bg-green-100 text-green-700'
                                                                        : 'bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-200'
                                                                }`}
                                                            >
                                                                <span>{batch.count} items</span>
                                                                {isCopied(`copy-${bKey}-cnt`) ? <Check size={12} /> : <Copy size={12} />}
                                                            </button>
                                                        </Stack>
                                                    </TableCell>
                                                    <TableCell>{batch.quality}</TableCell>
                                                    <TableCell align="right">
                                                        <CopyValueButton
                                                            value={bw}
                                                            copyKey={`copy-${bKey}-tw`}
                                                            onAfterCopy={() => handleBatchPostChange(bId, true)}
                                                        />
                                                    </TableCell>
                                                    <TableCell align="right">
                                                        <CopyValueButton value={bded} copyKey={`copy-${bKey}-ded`} />
                                                    </TableCell>
                                                    <TableCell align="right">
                                                        <CopyValueButton value={blabor} copyKey={`copy-${bKey}-labor`} />
                                                    </TableCell>
                                                    <TableCell align="right">
                                                        <CopyValueButton value={bkg} copyKey={`copy-${bKey}-kg`} />
                                                    </TableCell>
                                                    <TableCell align="right">
                                                        <CopyValueButton value={bstone} copyKey={`copy-${bKey}-stone`} />
                                                    </TableCell>
                                                    <TableCell align="center">
                                                        <Checkbox
                                                            size="small"
                                                            checked={isPosted}
                                                            onChange={(e) =>
                                                                handleBatchPostChange(bId, e.target.checked)
                                                            }
                                                        />
                                                    </TableCell>
                                                </TableRow>
                                            );
                                        })}
                                    </TableBody>
                                </Table>
                            </TableContainer>
                        ) : (
                            <TableContainer sx={{ maxHeight: '70vh' }}>
                                <Table size="small" stickyHeader>
                                    <TableHead>
                                        <TableRow>
                                            <TableCell>
                                                <div>Batch</div>
                                                <div className="text-[10px] font-normal text-slate-400">batch_id</div>
                                            </TableCell>
                                            <TableCell>
                                                <div>Product</div>
                                                <div className="text-[10px] font-normal text-slate-400">product_name</div>
                                            </TableCell>
                                            <TableCell>
                                                <div>Quality</div>
                                                <div className="text-[10px] font-normal text-slate-400">quality</div>
                                            </TableCell>
                                            <TableCell align="right">
                                                <div>Total Weight</div>
                                                <div className="text-[10px] font-normal text-slate-400">total_weight</div>
                                            </TableCell>
                                            <TableCell align="right">
                                                <div>ကျောက်ချိန်</div>
                                                <div className="text-[10px] font-normal text-slate-400">kyauk_weight</div>
                                            </TableCell>
                                            <TableCell align="right">
                                                <div>ပန်းထိမ်အလျော့တွက်</div>
                                                <div className="text-[10px] font-normal text-slate-400">goldsmith_deduction</div>
                                            </TableCell>
                                            <TableCell align="right">
                                                <div>ပန်းထိမ် လက်ခ</div>
                                                <div className="text-[10px] font-normal text-slate-400">goldsmith_labor_fee</div>
                                            </TableCell>
                                            <TableCell align="right">
                                                <div>ကျောက်ဖိုး</div>
                                                <div className="text-[10px] font-normal text-slate-400">stone_price</div>
                                            </TableCell>
                                            <TableCell align="right">
                                                <div>အမြတ်အလျော့</div>
                                                <div className="text-[10px] font-normal text-slate-400">profit_loss</div>
                                            </TableCell>
                                            <TableCell align="right">
                                                <div>အမြတ်လက်ခ</div>
                                                <div className="text-[10px] font-normal text-slate-400">profit_labor_fee</div>
                                            </TableCell>
                                            <TableCell align="right">
                                                <div>Barcode</div>
                                                <div className="text-[10px] font-normal text-slate-400">barcode</div>
                                            </TableCell>
                                            <TableCell align="center">
                                                <div>Register</div>
                                                <div className="text-[10px] font-normal text-slate-400">is_register</div>
                                            </TableCell>
                                            {extraCols && (
                                                <>
                                                    <TableCell>
                                                        <div>External ID</div>
                                                        <div className="text-[10px] font-normal text-slate-400">external_id</div>
                                                    </TableCell>
                                                    <TableCell>
                                                        <div>Lot/Serial</div>
                                                        <div className="text-[10px] font-normal text-slate-400">lot_serial</div>
                                                    </TableCell>
                                                </>
                                            )}
                                        </TableRow>
                                    </TableHead>
                                    <TableBody>
                                        {items.map((item) => {
                                            const iKey = `i-${item.id}`;
                                            const isRegistered = Boolean(item.is_register);
                                            return (
                                                <TableRow
                                                    key={item.id}
                                                    sx={{
                                                        bgcolor: isRegistered
                                                            ? 'rgba(220, 252, 231, 0.7)'
                                                            : 'transparent',
                                                        '.dark &': {
                                                            bgcolor: isRegistered
                                                                ? 'rgba(20, 83, 45, 0.25)'
                                                                : 'transparent',
                                                        },
                                                    }}
                                                >
                                                    <TableCell>#{item.batch_id}</TableCell>
                                                    <TableCell>
                                                        <Stack direction="row" spacing={1} alignItems="center">
                                                            <span>{item.product_name}</span>
                                                            <CopyValueButton
                                                                value={item.product_name}
                                                                copyKey={`copy-${iKey}-pn`}
                                                            />
                                                        </Stack>
                                                    </TableCell>
                                                    <TableCell>{item.quality}</TableCell>
                                                    <TableCell align="right">{formatWeight(item.total_weight, 3)}</TableCell>
                                                    <TableCell align="right">{formatWeight(item.kyauk_weight, 3)}</TableCell>
                                                    <TableCell align="right">{formatWeight(item.goldsmith_deduction, 3)}</TableCell>
                                                    <TableCell align="right">{formatInt(item.goldsmith_labor_fee)}</TableCell>
                                                    <TableCell align="right">
                                                        <CopyValueButton
                                                            value={formatHalfStone(item.stone_price)}
                                                            copyKey={`copy-${iKey}-stone`}
                                                        />
                                                    </TableCell>
                                                    <TableCell align="right">
                                                        <CopyValueButton
                                                            value={formatWeight(item.profit_loss, 2)}
                                                            copyKey={`copy-${iKey}-pl`}
                                                        />
                                                    </TableCell>
                                                    <TableCell align="right">
                                                        <CopyValueButton
                                                            value={formatInt(item.profit_labor_fee)}
                                                            copyKey={`copy-${iKey}-plf`}
                                                        />
                                                    </TableCell>
                                                    <TableCell align="right">
                                                        <CopyValueButton
                                                            value={item.barcode}
                                                            copyKey={`copy-${iKey}-bc`}
                                                            onAfterCopy={() => handleRegisterItem(item.id)}
                                                        />
                                                    </TableCell>
                                                    <TableCell align="center">
                                                        <Checkbox
                                                            size="small"
                                                            checked={isRegistered}
                                                            onChange={() => handleToggleRegister(item.id)}
                                                        />
                                                    </TableCell>
                                                    {extraCols && (
                                                        <>
                                                            <TableCell sx={{ whiteSpace: 'nowrap' }}>
                                                                {item.external_id}
                                                            </TableCell>
                                                            <TableCell sx={{ whiteSpace: 'nowrap' }}>
                                                                {item.lot_serial}
                                                            </TableCell>
                                                        </>
                                                    )}
                                                </TableRow>
                                            );
                                        })}
                                    </TableBody>
                                </Table>
                            </TableContainer>
                        )}
                    </div>

                    <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-700 flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between text-sm">
                        <div>
                            Total items: <strong>{Number(footer.item_count || 0)}</strong>
                        </div>
                        <div>
                            Total gram: <strong>{displayTotalGram.toFixed(3)}</strong>
                        </div>
                    </div>
                </Card>

                {/* Comments Modal */}
                <Dialog open={commentsOpen} onClose={() => setCommentsOpen(false)} maxWidth="sm" fullWidth>
                    <DialogTitle sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <Box>
                            <Typography variant="h6" fontWeight={700}>
                                Comments
                            </Typography>
                            <Typography variant="caption" color="text.secondary">
                                Group {group.number}
                            </Typography>
                        </Box>
                        <IconButton onClick={() => setCommentsOpen(false)} size="small">
                            <X size={18} />
                        </IconButton>
                    </DialogTitle>
                    <DialogContent dividers>
                        <Box component="form" onSubmit={handleAddComment} sx={{ mb: 3 }}>
                            <TextField
                                fullWidth
                                multiline
                                rows={3}
                                placeholder="Write a comment..."
                                value={commentContent}
                                onChange={(e) => setCommentContent(e.target.value)}
                                error={Boolean(errors.content)}
                                helperText={errors.content}
                            />
                            <Box sx={{ display: 'flex', justifyContent: 'flex-end', mt: 1 }}>
                                <Button type="submit" variant="contained" disabled={!commentContent.trim()}>
                                    Add Comment
                                </Button>
                            </Box>
                        </Box>

                        <Stack spacing={1.5} sx={{ maxHeight: '50vh', overflowY: 'auto' }}>
                            {comments.length === 0 ? (
                                <Typography variant="body2" color="text.secondary">
                                    No comments yet.
                                </Typography>
                            ) : (
                                comments.map((c) => (
                                    <Box
                                        key={c.id}
                                        sx={{
                                            p: 1.5,
                                            borderRadius: 1.5,
                                            border: '1px solid',
                                            borderColor: 'divider',
                                        }}
                                    >
                                        <Stack direction="row" justifyContent="space-between" spacing={1}>
                                            <Typography variant="body2" fontWeight={600}>
                                                {c.user_name}
                                            </Typography>
                                            <Typography variant="caption" color="text.secondary">
                                                {c.created_at}
                                            </Typography>
                                        </Stack>
                                        <Typography
                                            variant="body2"
                                            sx={{ mt: 1, whiteSpace: 'pre-wrap' }}
                                        >
                                            {c.content}
                                        </Typography>
                                    </Box>
                                ))
                            )}
                        </Stack>
                    </DialogContent>
                </Dialog>
            </Box>
        </AsideLayout>
    );
}

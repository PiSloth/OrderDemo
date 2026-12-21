import React, { useEffect, useState } from 'react';
import { Head, Link, router, useForm, usePage } from '@inertiajs/react';
import axios from 'axios';
import AsideLayout from '../../../Layouts/AsideLayout';
import {
    Alert,
    AlertTitle,
    Autocomplete,
    Box,
    Button,
    Card,
    Chip,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    Divider,
    FormControl,
    IconButton,
    InputLabel,
    ListItemIcon,
    ListItemText,
    Menu,
    MenuItem,
    Pagination,
    Select,
    Stack,
    Table,
    TableBody,
    TableCell,
    TableContainer,
    TableHead,
    TableRow,
    TextField,
    Typography,
} from '@mui/material';
import {
    ChevronDown,
    ClipboardList,
    Copy,
    Download,
    Layers,
    Link2,
    PieChart,
    RefreshCw,
    Upload,
    X,
} from 'lucide-react';

const statusBadgeProps = (status) => {
    switch (status) {
        case 'done':
            return { label: 'Done', color: 'success' };
        case 'processing':
            return { label: 'Processing', color: 'warning' };
        case 'not_started':
            return { label: 'Not Started', color: 'default' };
        default:
            return {
                label: status ? status.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()) : '—',
                color: 'default',
            };
    }
};

const registerStatusProps = (group) => {
    const itemsCount = Number(group.items_count || 0);
    const registeredCount = Number(group.registered_items_count || 0);
    const allRegistered = itemsCount > 0 && registeredCount === itemsCount;

    if (group.purchase_status !== 'done') {
        return { label: 'Not Start', color: 'default' };
    }
    if (itemsCount === 0) {
        return { label: 'No items', color: 'default' };
    }
    if (allRegistered) {
        return { label: 'Registered', color: 'success' };
    }
    return { label: 'Pending', color: 'warning' };
};

const skillIconForGrade = (gradeLabel) => {
    const lower = String(gradeLabel || '').toLowerCase();
    if (lower === 'excellent') return '👑';
    if (lower === 'good') return '⭐';
    if (lower === 'fighting') return '💪';
    return null;
};

const copyToClipboard = async (text) => {
    const value = String(text ?? '');
    try {
        if (navigator?.clipboard?.writeText) {
            await navigator.clipboard.writeText(value);
            return true;
        }
    } catch {
        // Fallback below
    }
    try {
        const el = document.createElement('textarea');
        el.value = value;
        el.setAttribute('readonly', 'readonly');
        el.style.position = 'absolute';
        el.style.left = '-9999px';
        document.body.appendChild(el);
        el.select();
        document.execCommand('copy');
        document.body.removeChild(el);
        return true;
    } catch {
        return false;
    }
};

export default function Index({
    groups = { data: [], current_page: 1, last_page: 1 },
    branches = [],
    categories = [],
    productNames = [],
    qualityNames = [],
    importErrors = [],
    filters = {},
}) {
    const { flash = {} } = usePage().props;

    const [branchId, setBranchId] = useState(filters.branch_id ? String(filters.branch_id) : '');
    const [search, setSearch] = useState(filters.search || '');
    const [actionsAnchorEl, setActionsAnchorEl] = useState(null);

    // Modals
    const [importOpen, setImportOpen] = useState(false);
    const [updateOpen, setUpdateOpen] = useState(false);
    const [externalOpen, setExternalOpen] = useState(false);
    const [exportOpen, setExportOpen] = useState(false);
    const [categoryOpen, setCategoryOpen] = useState(false);
    const [mappingOpen, setMappingOpen] = useState(false);
    const [qualityOpen, setQualityOpen] = useState(false);

    // Quality modal state
    const [copiedQuality, setCopiedQuality] = useState('');

    // Category CRUD state
    const [categoryName, setCategoryName] = useState('');
    const [editingCategoryId, setEditingCategoryId] = useState(null);
    const [categoryError, setCategoryError] = useState('');
    const [categorySaving, setCategorySaving] = useState(false);

    // Product -> Category mapping state
    const [mappingProductName, setMappingProductName] = useState('');
    const [mappingCategoryId, setMappingCategoryId] = useState('');
    const [mappingErrors, setMappingErrors] = useState({});
    const [mappingSaving, setMappingSaving] = useState(false);

    // Upload forms
    const importForm = useForm({ import_file: null });
    const updateForm = useForm({ update_file: null, branch_id: branchId || '' });
    const externalForm = useForm({ external_file: null, branch_id: branchId || '' });

    // Export modal state
    const [exportPoRefs, setExportPoRefs] = useState([]);
    const [exportBarcodes, setExportBarcodes] = useState([]);
    const [exportProductNames, setExportProductNames] = useState([]);
    const [exportPoRefSearch, setExportPoRefSearch] = useState('');
    const [exportBarcodeSearch, setExportBarcodeSearch] = useState('');
    const [exportProductNameSearch, setExportProductNameSearch] = useState('');
    const [exportOptions, setExportOptions] = useState({
        po_ref_options: [],
        barcode_options: [],
        product_name_options: [],
        matched_count: 0,
        preview_items: [],
        preview_has_more: false,
    });
    const [exportLoadingOptions, setExportLoadingOptions] = useState(false);
    const [exportDownloading, setExportDownloading] = useState(false);
    const [exportError, setExportError] = useState('');

    // Keep upload forms synced with selected branch
    useEffect(() => {
        updateForm.setData('branch_id', branchId || '');
        externalForm.setData('branch_id', branchId || '');
    }, [branchId]);

    // Sync filters when props change via navigation
    useEffect(() => {
        setBranchId(filters.branch_id ? String(filters.branch_id) : '');
        setSearch(filters.search || '');
    }, [filters.branch_id, filters.search]);

    // Debounced search query sync
    useEffect(() => {
        const currentFilterSearch = filters.search || '';
        const currentFilterBranch = filters.branch_id ? String(filters.branch_id) : '';
        if (search === currentFilterSearch && branchId === currentFilterBranch) {
            return;
        }
        const timer = setTimeout(() => {
            router.get(
                '/jewelry/groups',
                {
                    branch_id: branchId || undefined,
                    search: search.trim() || undefined,
                },
                { preserveState: true, replace: true }
            );
        }, 300);
        return () => clearTimeout(timer);
    }, [search, branchId]);

    const handleBranchChange = (newBranch) => {
        setBranchId(newBranch);
        router.get(
            '/jewelry/groups',
            {
                branch_id: newBranch || undefined,
                search: search.trim() || undefined,
            },
            { preserveState: true, replace: true }
        );
    };

    const handlePageChange = (_, page) => {
        router.get(
            '/jewelry/groups',
            {
                branch_id: branchId || undefined,
                search: search.trim() || undefined,
                page,
            },
            { preserveState: true }
        );
    };

    // Export options fetch (debounced when modal open)
    useEffect(() => {
        if (!exportOpen) return;
        let cancelled = false;
        const timer = setTimeout(async () => {
            setExportLoadingOptions(true);
            try {
                const res = await axios.get('/jewelry/groups/export-options', {
                    params: {
                        branch_id: branchId || undefined,
                        po_ref_search: exportPoRefSearch || undefined,
                        barcode_search: exportBarcodeSearch || undefined,
                        product_name_search: exportProductNameSearch || undefined,
                        po_refs: exportPoRefs,
                        barcodes: exportBarcodes,
                        product_names: exportProductNames,
                    },
                });
                if (!cancelled && res.data) {
                    setExportOptions(res.data);
                }
            } catch (err) {
                console.error('Failed to fetch export options:', err);
            } finally {
                if (!cancelled) setExportLoadingOptions(false);
            }
        }, 250);

        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, [
        exportOpen,
        branchId,
        exportPoRefSearch,
        exportBarcodeSearch,
        exportProductNameSearch,
        exportPoRefs,
        exportBarcodes,
        exportProductNames,
    ]);

    const handleResetExport = () => {
        setExportPoRefs([]);
        setExportBarcodes([]);
        setExportProductNames([]);
        setExportPoRefSearch('');
        setExportBarcodeSearch('');
        setExportProductNameSearch('');
        setExportError('');
    };

    const handleDownloadExport = async () => {
        setExportError('');
        if (!exportPoRefs.length && !exportBarcodes.length && !exportProductNames.length) {
            setExportError('Please select at least one filter (PO Ref / Barcode / Product name) to export.');
            return;
        }

        setExportDownloading(true);
        try {
            const res = await axios.post(
                '/jewelry/groups/export',
                {
                    branch_id: branchId || null,
                    po_refs: exportPoRefs,
                    barcodes: exportBarcodes,
                    product_names: exportProductNames,
                },
                { responseType: 'blob' }
            );

            const contentDisposition = res.headers?.['content-disposition'] || '';
            const match = contentDisposition.match(/filename="?([^";]+)"?/i);
            const filename = match ? match[1] : 'jewelry-items.xlsx';

            const url = window.URL.createObjectURL(new Blob([res.data]));
            const link = document.createElement('a');
            link.href = url;
            link.setAttribute('download', filename);
            document.body.appendChild(link);
            link.click();
            link.remove();
            window.URL.revokeObjectURL(url);

            router.reload({ only: ['groups'] });
        } catch (err) {
            if (err?.response?.data instanceof Blob) {
                try {
                    const text = await err.response.data.text();
                    const json = JSON.parse(text);
                    setExportError(json.message || 'Export failed.');
                } catch {
                    setExportError('Export failed.');
                }
            } else {
                setExportError(err?.response?.data?.message || 'Export failed.');
            }
        } finally {
            setExportDownloading(false);
        }
    };

    // Category handlers
    const resetCategoryForm = () => {
        setCategoryName('');
        setEditingCategoryId(null);
        setCategoryError('');
    };

    const handleSaveCategory = (e) => {
        e.preventDefault();
        setCategoryError('');
        setCategorySaving(true);

        const options = {
            preserveScroll: true,
            onSuccess: () => resetCategoryForm(),
            onError: (errors) => setCategoryError(errors.name || 'Failed to save category.'),
            onFinish: () => setCategorySaving(false),
        };

        if (editingCategoryId) {
            router.put(`/jewelry/categories/${editingCategoryId}`, { name: categoryName }, options);
        } else {
            router.post('/jewelry/categories', { name: categoryName }, options);
        }
    };

    const handleDeleteCategory = (id) => {
        router.delete(`/jewelry/categories/${id}`, {
            preserveScroll: true,
            onSuccess: () => {
                if (editingCategoryId === id) {
                    resetCategoryForm();
                }
            },
        });
    };

    // Product -> Category lookup
    useEffect(() => {
        if (!mappingOpen) return;
        const trimmed = mappingProductName.trim();
        if (!trimmed) {
            setMappingCategoryId('');
            return;
        }
        let cancelled = false;
        const timer = setTimeout(async () => {
            try {
                const res = await axios.get('/jewelry/categories/mapping-lookup', {
                    params: {
                        product_name: trimmed,
                        branch_id: branchId || undefined,
                    },
                });
                if (!cancelled) {
                    const foundId = res.data?.item_category_id;
                    setMappingCategoryId(foundId ? String(foundId) : '');
                }
            } catch {
                // ignore lookup failure
            }
        }, 200);
        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, [mappingOpen, mappingProductName, branchId]);

    const handleSaveMapping = (e) => {
        e.preventDefault();
        setMappingErrors({});
        setMappingSaving(true);
        router.post(
            '/jewelry/categories/mapping',
            {
                product_name: mappingProductName,
                category_id: mappingCategoryId ? Number(mappingCategoryId) : '',
                branch_id: branchId || null,
            },
            {
                preserveScroll: true,
                onSuccess: () => setMappingOpen(false),
                onError: (errors) => setMappingErrors(errors),
                onFinish: () => setMappingSaving(false),
            }
        );
    };

    // Import/Update handlers
    const handleImportSubmit = (e) => {
        e.preventDefault();
        if (!importForm.data.import_file) return;
        importForm.post('/jewelry/groups/import', {
            forceFormData: true,
            preserveScroll: true,
            onSuccess: () => {
                importForm.reset();
                setImportOpen(false);
            },
        });
    };

    const handleUpdateSubmit = (e) => {
        e.preventDefault();
        if (!updateForm.data.update_file) return;
        updateForm.post('/jewelry/groups/update-by-barcode', {
            forceFormData: true,
            preserveScroll: true,
            onSuccess: () => {
                updateForm.reset('update_file');
                setUpdateOpen(false);
            },
        });
    };

    const handleExternalSubmit = (e) => {
        e.preventDefault();
        if (!externalForm.data.external_file) return;
        externalForm.post('/jewelry/groups/update-external', {
            forceFormData: true,
            preserveScroll: true,
            onSuccess: () => {
                externalForm.reset('external_file');
                setExternalOpen(false);
            },
        });
    };

    const closeActions = () => setActionsAnchorEl(null);

    const handleMultiSelectChange = (setter) => (e) => {
        const selected = Array.from(e.target.selectedOptions, (opt) => opt.value);
        setter(selected);
    };

    const removeItemFromList = (setter, value) => {
        setter((prev) => prev.filter((item) => item !== value));
    };

    return (
        <AsideLayout title="Jewelry Groups">
            <Head title="Jewelry Groups" />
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
                            Jewelry Groups
                        </Typography>
                        <Typography variant="body2" color="text.secondary">
                            Vouchers for purchasing and registering.
                        </Typography>
                    </Box>

                    <Stack direction="row" spacing={1.5} alignItems="center">
                        <FormControl size="small" sx={{ minWidth: 180 }}>
                            <InputLabel>Branch</InputLabel>
                            <Select
                                label="Branch"
                                value={branchId}
                                onChange={(e) => handleBranchChange(e.target.value)}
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
                            variant="contained"
                            endIcon={<ChevronDown size={16} />}
                            onClick={(e) => setActionsAnchorEl(e.currentTarget)}
                        >
                            Actions
                        </Button>
                        <Menu
                            anchorEl={actionsAnchorEl}
                            open={Boolean(actionsAnchorEl)}
                            onClose={closeActions}
                            PaperProps={{ sx: { width: 256 } }}
                        >
                            <MenuItem component="a" href="/jewelry/template" onClick={closeActions}>
                                <ListItemIcon>
                                    <Download size={16} />
                                </ListItemIcon>
                                <ListItemText>Items Template</ListItemText>
                            </MenuItem>
                            <MenuItem component="a" href="/jewelry/template-external-mapping" onClick={closeActions}>
                                <ListItemIcon>
                                    <Download size={16} />
                                </ListItemIcon>
                                <ListItemText>External Template</ListItemText>
                            </MenuItem>
                            <Divider />
                            <MenuItem
                                onClick={() => {
                                    closeActions();
                                    setImportOpen(true);
                                }}
                            >
                                <ListItemIcon>
                                    <Upload size={16} />
                                </ListItemIcon>
                                <ListItemText>Import Excel</ListItemText>
                            </MenuItem>
                            <MenuItem
                                onClick={() => {
                                    closeActions();
                                    setUpdateOpen(true);
                                }}
                            >
                                <ListItemIcon>
                                    <RefreshCw size={16} />
                                </ListItemIcon>
                                <ListItemText>Update by Barcode</ListItemText>
                            </MenuItem>
                            <MenuItem
                                onClick={() => {
                                    closeActions();
                                    setExternalOpen(true);
                                }}
                            >
                                <ListItemIcon>
                                    <RefreshCw size={16} />
                                </ListItemIcon>
                                <ListItemText>Update External / Lot</ListItemText>
                            </MenuItem>
                            <MenuItem
                                onClick={() => {
                                    closeActions();
                                    setExportOpen(true);
                                }}
                            >
                                <ListItemIcon>
                                    <Download size={16} />
                                </ListItemIcon>
                                <ListItemText>Export Items</ListItemText>
                            </MenuItem>
                            <Divider />
                            <MenuItem
                                onClick={() => {
                                    closeActions();
                                    setCategoryOpen(true);
                                }}
                            >
                                <ListItemIcon>
                                    <Layers size={16} />
                                </ListItemIcon>
                                <ListItemText>Categories</ListItemText>
                            </MenuItem>
                            <MenuItem
                                onClick={() => {
                                    closeActions();
                                    setMappingOpen(true);
                                }}
                            >
                                <ListItemIcon>
                                    <Link2 size={16} />
                                </ListItemIcon>
                                <ListItemText>Map Category</ListItemText>
                            </MenuItem>
                            <MenuItem
                                onClick={() => {
                                    closeActions();
                                    setQualityOpen(true);
                                }}
                            >
                                <ListItemIcon>
                                    <ClipboardList size={16} />
                                </ListItemIcon>
                                <ListItemText>Quality List</ListItemText>
                            </MenuItem>
                            <MenuItem component={Link} href="/jewelry/dashboard" onClick={closeActions}>
                                <ListItemIcon>
                                    <PieChart size={16} />
                                </ListItemIcon>
                                <ListItemText>Dashboard</ListItemText>
                            </MenuItem>
                        </Menu>
                    </Stack>
                </Stack>

                <Box sx={{ mb: 2.5, maxWidth: 420 }}>
                    <TextField
                        fullWidth
                        size="small"
                        label="Search"
                        placeholder="Product name, PO ref, barcode…"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                    />
                </Box>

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

                {Array.isArray(importErrors) && importErrors.length > 0 && (
                    <Alert severity="warning" sx={{ mb: 2 }}>
                        <AlertTitle>Import warnings</AlertTitle>
                        <Box component="ul" sx={{ m: 0, pl: 2.5, maxHeight: 240, overflowY: 'auto' }}>
                            {importErrors.map((msg, idx) => (
                                <li key={idx}>{msg}</li>
                            ))}
                        </Box>
                    </Alert>
                )}

                <Card variant="outlined">
                    <TableContainer>
                        <Table size="small">
                            <TableHead>
                                <TableRow>
                                    <TableCell>Number</TableCell>
                                    <TableCell>Purchaser</TableCell>
                                    <TableCell>Status</TableCell>
                                    <TableCell align="right">Items</TableCell>
                                    <TableCell>Register Status</TableCell>
                                    <TableCell>Started</TableCell>
                                    <TableCell>Finished</TableCell>
                                    <TableCell>PO Ref</TableCell>
                                </TableRow>
                            </TableHead>
                            <TableBody>
                                {(groups?.data || []).length === 0 ? (
                                    <TableRow>
                                        <TableCell colSpan={8} sx={{ py: 4, textAlign: 'center', color: 'text.secondary' }}>
                                            No groups yet.
                                        </TableCell>
                                    </TableRow>
                                ) : (
                                    groups.data.map((g) => {
                                        const st = statusBadgeProps(g.purchase_status);
                                        const reg = registerStatusProps(g);
                                        const icon = skillIconForGrade(g.skill_grade_label);
                                        return (
                                            <TableRow
                                                key={g.id}
                                                hover
                                                sx={{ cursor: 'pointer' }}
                                                onClick={() => router.visit(`/jewelry/groups/${g.id}`)}
                                            >
                                                <TableCell>
                                                    <Link
                                                        href={`/jewelry/groups/${g.id}`}
                                                        onClick={(e) => e.stopPropagation()}
                                                        className="font-medium text-blue-600 hover:underline dark:text-blue-400"
                                                    >
                                                        {g.number}
                                                    </Link>
                                                </TableCell>
                                                <TableCell>
                                                    <span className="inline-flex items-center gap-1.5">
                                                        <span>{g.purchase_by_name || '—'}</span>
                                                        {icon && (
                                                            <span
                                                                className="text-base leading-none"
                                                                title={`Skill grade: ${g.skill_grade_label}`}
                                                                aria-label={`Skill grade: ${g.skill_grade_label}`}
                                                            >
                                                                {icon}
                                                            </span>
                                                        )}
                                                    </span>
                                                </TableCell>
                                                <TableCell>
                                                    <Chip label={st.label} color={st.color} size="small" />
                                                </TableCell>
                                                <TableCell align="right">{Number(g.items_count || 0)}</TableCell>
                                                <TableCell>
                                                    <Chip label={reg.label} color={reg.color} size="small" />
                                                </TableCell>
                                                <TableCell>{g.started_at || '—'}</TableCell>
                                                <TableCell>{g.finished_at || '—'}</TableCell>
                                                <TableCell>{g.po_reference || '—'}</TableCell>
                                            </TableRow>
                                        );
                                    })
                                )}
                            </TableBody>
                        </Table>
                    </TableContainer>

                    {Number(groups?.last_page || 1) > 1 && (
                        <Box sx={{ display: 'flex', justifyContent: 'center', py: 2 }}>
                            <Pagination
                                count={Number(groups.last_page)}
                                page={Number(groups.current_page || 1)}
                                onChange={handlePageChange}
                                color="primary"
                            />
                        </Box>
                    )}
                </Card>

                {/* Quality List Modal */}
                <Dialog open={qualityOpen} onClose={() => setQualityOpen(false)} maxWidth="sm" fullWidth>
                    <DialogTitle sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <Box>
                            <Typography variant="h6" fontWeight={700}>
                                Quality Names
                            </Typography>
                            <Typography variant="caption" color="text.secondary">
                                Copy exact DB quality values for mapping{branchId ? ' (in this branch)' : ''}.
                            </Typography>
                        </Box>
                        <IconButton onClick={() => setQualityOpen(false)} size="small">
                            <X size={18} />
                        </IconButton>
                    </DialogTitle>
                    <DialogContent dividers>
                        <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 1.5 }}>
                            Tip: Use these values in the import file “Quality” column (or map codes like{' '}
                            <strong>999</strong> → <strong>999 24 K</strong> in the importer mapping array).
                        </Typography>
                        <Box sx={{ display: 'flex', justifyContent: 'flex-end', mb: 1.5 }}>
                            <Button
                                size="small"
                                variant="outlined"
                                startIcon={<Copy size={14} />}
                                onClick={async () => {
                                    await copyToClipboard(qualityNames.join('\n'));
                                    setCopiedQuality('ALL');
                                }}
                            >
                                Copy All
                            </Button>
                        </Box>
                        <TableContainer sx={{ maxHeight: 320, border: '1px solid', borderColor: 'divider', borderRadius: 1 }}>
                            <Table size="small" stickyHeader>
                                <TableHead>
                                    <TableRow>
                                        <TableCell>Quality</TableCell>
                                        <TableCell align="right">Action</TableCell>
                                    </TableRow>
                                </TableHead>
                                <TableBody>
                                    {qualityNames.length === 0 ? (
                                        <TableRow>
                                            <TableCell colSpan={2} sx={{ py: 3, textAlign: 'center', color: 'text.secondary' }}>
                                                No quality values found.
                                            </TableCell>
                                        </TableRow>
                                    ) : (
                                        qualityNames.map((q) => (
                                            <TableRow key={q}>
                                                <TableCell>{q}</TableCell>
                                                <TableCell align="right">
                                                    <Button
                                                        size="small"
                                                        variant="outlined"
                                                        startIcon={<Copy size={13} />}
                                                        onClick={async () => {
                                                            await copyToClipboard(q);
                                                            setCopiedQuality(q);
                                                        }}
                                                    >
                                                        Copy
                                                    </Button>
                                                </TableCell>
                                            </TableRow>
                                        ))
                                    )}
                                </TableBody>
                            </Table>
                        </TableContainer>
                        {copiedQuality && (
                            <Typography variant="caption" color="success.main" display="block" sx={{ mt: 1.5 }}>
                                Copied: <strong>{copiedQuality === 'ALL' ? 'all qualities' : copiedQuality}</strong>
                            </Typography>
                        )}
                    </DialogContent>
                    <DialogActions>
                        <Button onClick={() => setQualityOpen(false)}>Close</Button>
                    </DialogActions>
                </Dialog>

                {/* Category CRUD Modal */}
                <Dialog open={categoryOpen} onClose={() => setCategoryOpen(false)} maxWidth="sm" fullWidth>
                    <DialogTitle sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <Box>
                            <Typography variant="h6" fontWeight={700}>
                                Product Categories
                            </Typography>
                            <Typography variant="caption" color="text.secondary">
                                Create, edit, delete categories.
                            </Typography>
                        </Box>
                        <IconButton onClick={() => setCategoryOpen(false)} size="small">
                            <X size={18} />
                        </IconButton>
                    </DialogTitle>
                    <DialogContent dividers>
                        <Box component="form" onSubmit={handleSaveCategory} sx={{ mb: 2.5 }}>
                            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} alignItems="flex-start">
                                <TextField
                                    fullWidth
                                    size="small"
                                    label="Category Name"
                                    value={categoryName}
                                    onChange={(e) => setCategoryName(e.target.value)}
                                    error={Boolean(categoryError)}
                                    helperText={categoryError}
                                />
                                <Stack direction="row" spacing={1}>
                                    {editingCategoryId && (
                                        <Button variant="outlined" onClick={resetCategoryForm}>
                                            Cancel
                                        </Button>
                                    )}
                                    <Button type="submit" variant="contained" disabled={categorySaving}>
                                        {editingCategoryId ? 'Update' : 'Create'}
                                    </Button>
                                </Stack>
                            </Stack>
                        </Box>

                        <Table size="small">
                            <TableHead>
                                <TableRow>
                                    <TableCell>Name</TableCell>
                                    <TableCell align="right">Actions</TableCell>
                                </TableRow>
                            </TableHead>
                            <TableBody>
                                {categories.length === 0 ? (
                                    <TableRow>
                                        <TableCell colSpan={2} sx={{ py: 2, color: 'text.secondary' }}>
                                            No categories yet.
                                        </TableCell>
                                    </TableRow>
                                ) : (
                                    categories.map((cat) => (
                                        <TableRow key={cat.id}>
                                            <TableCell>{cat.name}</TableCell>
                                            <TableCell align="right">
                                                <Button
                                                    size="small"
                                                    variant="outlined"
                                                    sx={{ mr: 1 }}
                                                    onClick={() => {
                                                        setEditingCategoryId(cat.id);
                                                        setCategoryName(cat.name);
                                                        setCategoryError('');
                                                    }}
                                                >
                                                    Edit
                                                </Button>
                                                <Button
                                                    size="small"
                                                    variant="outlined"
                                                    color="error"
                                                    onClick={() => handleDeleteCategory(cat.id)}
                                                >
                                                    Delete
                                                </Button>
                                            </TableCell>
                                        </TableRow>
                                    ))
                                )}
                            </TableBody>
                        </Table>
                    </DialogContent>
                </Dialog>

                {/* Product -> Category Mapping Modal */}
                <Dialog open={mappingOpen} onClose={() => setMappingOpen(false)} maxWidth="sm" fullWidth>
                    <DialogTitle sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <Box>
                            <Typography variant="h6" fontWeight={700}>
                                Map Item Name → Category
                            </Typography>
                            <Typography variant="caption" color="text.secondary">
                                Sets category for all items with the selected product name{branchId ? ' (in this branch)' : ''}.
                            </Typography>
                        </Box>
                        <IconButton onClick={() => setMappingOpen(false)} size="small">
                            <X size={18} />
                        </IconButton>
                    </DialogTitle>
                    <Box component="form" onSubmit={handleSaveMapping}>
                        <DialogContent dividers>
                            <Stack spacing={2}>
                                <Autocomplete
                                    freeSolo
                                    options={productNames}
                                    inputValue={mappingProductName}
                                    onInputChange={(_, val) => setMappingProductName(val)}
                                    renderInput={(params) => (
                                        <TextField
                                            {...params}
                                            size="small"
                                            label="Item Name"
                                            placeholder="Type to search item name…"
                                            error={Boolean(mappingErrors.product_name)}
                                            helperText={mappingErrors.product_name}
                                        />
                                    )}
                                />
                                <FormControl fullWidth size="small" error={Boolean(mappingErrors.category_id)}>
                                    <InputLabel>Category</InputLabel>
                                    <Select
                                        label="Category"
                                        value={mappingCategoryId}
                                        onChange={(e) => setMappingCategoryId(e.target.value)}
                                    >
                                        <MenuItem value="">Select category</MenuItem>
                                        {categories.map((cat) => (
                                            <MenuItem key={cat.id} value={String(cat.id)}>
                                                {cat.name}
                                            </MenuItem>
                                        ))}
                                    </Select>
                                    {mappingErrors.category_id && (
                                        <Typography variant="caption" color="error" sx={{ mt: 0.5, ml: 1.5 }}>
                                            {mappingErrors.category_id}
                                        </Typography>
                                    )}
                                </FormControl>
                                <Typography variant="caption" color="text.secondary">
                                    Note: Only existing items are updated. New imports will need mapping again if item names change.
                                </Typography>
                            </Stack>
                        </DialogContent>
                        <DialogActions>
                            <Button onClick={() => setMappingOpen(false)}>Cancel</Button>
                            <Button type="submit" variant="contained" disabled={mappingSaving}>
                                Save Mapping
                            </Button>
                        </DialogActions>
                    </Box>
                </Dialog>

                {/* Import Modal */}
                <Dialog open={importOpen} onClose={() => setImportOpen(false)} maxWidth="sm" fullWidth>
                    <DialogTitle sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <Box>
                            <Typography variant="h6" fontWeight={700}>
                                Import Excel (Create Group)
                            </Typography>
                            <Typography variant="caption" color="text.secondary">
                                This will automatically create a new voucher and import the file into it.
                            </Typography>
                        </Box>
                        <IconButton onClick={() => setImportOpen(false)} size="small">
                            <X size={18} />
                        </IconButton>
                    </DialogTitle>
                    <Box component="form" onSubmit={handleImportSubmit}>
                        <DialogContent dividers>
                            <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
                                Required columns: <strong>Branch ID</strong>, <strong>Product Name</strong>,{' '}
                                <strong>Quality</strong>, <strong>Total Weight</strong>,{' '}
                                <strong>ပန်းထိမ်အလျော့တွက်</strong>, <strong>ပန်းထိမ် လက်ခ</strong>,{' '}
                                <strong>ကျောက်ချိန်</strong>. Optional: <strong>Barcode</strong>,{' '}
                                <strong>Gold Weight</strong>, <strong>ကျောက်ဖိုး</strong>,{' '}
                                <strong>အမြတ်အလျော့</strong>, <strong>အမြတ်လက်ခ</strong>.
                            </Typography>
                            <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 2 }}>
                                Limits: max 12 unique batch IDs and 120 total items per group. If exceeded, the system
                                will auto-create new group(s) and continue importing.
                            </Typography>
                            <input
                                type="file"
                                accept=".xlsx,.csv,.ods"
                                onChange={(e) => importForm.setData('import_file', e.target.files?.[0] || null)}
                                className="block w-full text-sm text-slate-700 file:mr-4 file:py-2 file:px-3 file:rounded-md file:border-0 file:text-sm file:font-medium file:bg-slate-100 file:text-slate-700 hover:file:bg-slate-200 dark:text-slate-200 dark:file:bg-slate-700 dark:file:text-slate-100"
                            />
                            {importForm.errors.import_file && (
                                <Typography variant="caption" color="error" display="block" sx={{ mt: 1 }}>
                                    {importForm.errors.import_file}
                                </Typography>
                            )}
                        </DialogContent>
                        <DialogActions>
                            <Button onClick={() => setImportOpen(false)}>Cancel</Button>
                            <Button
                                type="submit"
                                variant="contained"
                                disabled={!importForm.data.import_file || importForm.processing}
                            >
                                {importForm.processing ? 'Importing…' : 'Import'}
                            </Button>
                        </DialogActions>
                    </Box>
                </Dialog>

                {/* Update by Barcode Modal */}
                <Dialog open={updateOpen} onClose={() => setUpdateOpen(false)} maxWidth="sm" fullWidth>
                    <DialogTitle sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <Box>
                            <Typography variant="h6" fontWeight={700}>
                                Update Existing Items
                            </Typography>
                            <Typography variant="caption" color="text.secondary">
                                Updates items by matching <strong>Barcode</strong>
                                {branchId ? ' (in this branch)' : ''}.
                            </Typography>
                        </Box>
                        <IconButton onClick={() => setUpdateOpen(false)} size="small">
                            <X size={18} />
                        </IconButton>
                    </DialogTitle>
                    <Box component="form" onSubmit={handleUpdateSubmit}>
                        <DialogContent dividers>
                            <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
                                Required column: <strong>Barcode</strong>. Optional update columns (if provided in the
                                file): <strong>Product Name</strong>, <strong>Quality</strong>,{' '}
                                <strong>Gold Weight</strong>, <strong>Total Weight</strong>,{' '}
                                <strong>ပန်းထိမ်အလျော့တွက်</strong>, <strong>ပန်းထိမ် လက်ခ</strong>,{' '}
                                <strong>ကျောက်ချိန်</strong>, <strong>ကျောက်ဖိုး</strong>,{' '}
                                <strong>အမြတ်အလျော့</strong>, <strong>အမြတ်လက်ခ</strong>.
                            </Typography>
                            <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 2 }}>
                                If a barcode is not found, it will be listed in the warnings panel.
                            </Typography>
                            <input
                                type="file"
                                accept=".xlsx,.csv,.ods"
                                onChange={(e) => updateForm.setData('update_file', e.target.files?.[0] || null)}
                                className="block w-full text-sm text-slate-700 file:mr-4 file:py-2 file:px-3 file:rounded-md file:border-0 file:text-sm file:font-medium file:bg-slate-100 file:text-slate-700 hover:file:bg-slate-200 dark:text-slate-200 dark:file:bg-slate-700 dark:file:text-slate-100"
                            />
                            {updateForm.errors.update_file && (
                                <Typography variant="caption" color="error" display="block" sx={{ mt: 1 }}>
                                    {updateForm.errors.update_file}
                                </Typography>
                            )}
                        </DialogContent>
                        <DialogActions>
                            <Button onClick={() => setUpdateOpen(false)}>Cancel</Button>
                            <Button
                                type="submit"
                                variant="contained"
                                disabled={!updateForm.data.update_file || updateForm.processing}
                            >
                                {updateForm.processing ? 'Updating…' : 'Update'}
                            </Button>
                        </DialogActions>
                    </Box>
                </Dialog>

                {/* Update External / Lot Modal */}
                <Dialog open={externalOpen} onClose={() => setExternalOpen(false)} maxWidth="sm" fullWidth>
                    <DialogTitle sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <Box>
                            <Typography variant="h6" fontWeight={700}>
                                Update External ID / Lot
                            </Typography>
                            <Typography variant="caption" color="text.secondary">
                                Matches existing items by weights + <strong>PO Ref</strong> + stone price rule
                                {branchId ? ' (in this branch)' : ''}.
                            </Typography>
                        </Box>
                        <IconButton onClick={() => setExternalOpen(false)} size="small">
                            <X size={18} />
                        </IconButton>
                    </DialogTitle>
                    <Box component="form" onSubmit={handleExternalSubmit}>
                        <DialogContent dividers>
                            <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
                                Required columns: <strong>External ID</strong>, <strong>Lot serial</strong>,{' '}
                                <strong>Purchase Order</strong>, <strong>Quality</strong>,{' '}
                                <strong>Total Weight</strong>, <strong>Kyauk Weight</strong>,{' '}
                                <strong>Gold smith detuction</strong>, <strong>Labor-fee</strong>,{' '}
                                <strong>ကျောက်ဖိုး</strong>.
                            </Typography>
                            <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 1 }}>
                                Stone price rule: the file should contain the <strong>half value</strong> (the UI value);
                                the system matches by comparing (file value × 2) to the stored stone price.
                            </Typography>
                            <Box sx={{ mb: 2 }}>
                                <a
                                    href="/jewelry/template-external-mapping"
                                    className="inline-flex items-center gap-1 text-sm font-medium text-blue-600 hover:underline dark:text-blue-400"
                                >
                                    <Download size={14} />
                                    Download template
                                </a>
                            </Box>
                            <input
                                type="file"
                                accept=".xlsx,.csv,.ods"
                                onChange={(e) => externalForm.setData('external_file', e.target.files?.[0] || null)}
                                className="block w-full text-sm text-slate-700 file:mr-4 file:py-2 file:px-3 file:rounded-md file:border-0 file:text-sm file:font-medium file:bg-slate-100 file:text-slate-700 hover:file:bg-slate-200 dark:text-slate-200 dark:file:bg-slate-700 dark:file:text-slate-100"
                            />
                            {externalForm.errors.external_file && (
                                <Typography variant="caption" color="error" display="block" sx={{ mt: 1 }}>
                                    {externalForm.errors.external_file}
                                </Typography>
                            )}
                        </DialogContent>
                        <DialogActions>
                            <Button onClick={() => setExternalOpen(false)}>Cancel</Button>
                            <Button
                                type="submit"
                                variant="contained"
                                disabled={!externalForm.data.external_file || externalForm.processing}
                            >
                                {externalForm.processing ? 'Updating…' : 'Update'}
                            </Button>
                        </DialogActions>
                    </Box>
                </Dialog>

                {/* Export Items Modal */}
                <Dialog open={exportOpen} onClose={() => setExportOpen(false)} maxWidth="md" fullWidth>
                    <DialogTitle sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <Box>
                            <Typography variant="h6" fontWeight={700}>
                                Export Items
                            </Typography>
                            <Typography variant="caption" color="text.secondary">
                                Filter by PO Ref / Barcode / Product name, then export.
                            </Typography>
                        </Box>
                        <IconButton onClick={() => setExportOpen(false)} size="small">
                            <X size={18} />
                        </IconButton>
                    </DialogTitle>
                    <DialogContent dividers>
                        <Box
                            sx={{
                                display: 'grid',
                                gap: 2,
                                gridTemplateColumns: { xs: '1fr', sm: 'repeat(3, 1fr)' },
                                mb: 2,
                            }}
                        >
                            {/* PO Ref */}
                            <Box>
                                <Typography variant="caption" fontWeight={600} display="block" sx={{ mb: 0.5 }}>
                                    PO Ref (multi-select)
                                </Typography>
                                <TextField
                                    fullWidth
                                    size="small"
                                    placeholder="Search PO Ref…"
                                    value={exportPoRefSearch}
                                    onChange={(e) => setExportPoRefSearch(e.target.value)}
                                    sx={{ mb: 1 }}
                                />
                                <select
                                    multiple
                                    size={7}
                                    value={exportPoRefs}
                                    onChange={handleMultiSelectChange(setExportPoRefs)}
                                    className="block w-full rounded-md border border-slate-300 bg-white p-2 text-sm text-slate-700 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200"
                                >
                                    {(exportOptions.po_ref_options || []).map((po) => (
                                        <option key={po} value={po}>
                                            {po}
                                        </option>
                                    ))}
                                </select>
                                {exportPoRefs.length > 0 && (
                                    <Stack direction="row" flexWrap="wrap" gap={0.5} sx={{ mt: 1 }}>
                                        {exportPoRefs.map((po) => (
                                            <Chip
                                                key={po}
                                                label={po}
                                                size="small"
                                                onDelete={() => removeItemFromList(setExportPoRefs, po)}
                                            />
                                        ))}
                                    </Stack>
                                )}
                            </Box>

                            {/* Barcode */}
                            <Box>
                                <Typography variant="caption" fontWeight={600} display="block" sx={{ mb: 0.5 }}>
                                    Barcode (multi-select)
                                </Typography>
                                <TextField
                                    fullWidth
                                    size="small"
                                    placeholder="Search barcode…"
                                    value={exportBarcodeSearch}
                                    onChange={(e) => setExportBarcodeSearch(e.target.value)}
                                    sx={{ mb: 1 }}
                                />
                                <select
                                    multiple
                                    size={7}
                                    value={exportBarcodes}
                                    onChange={handleMultiSelectChange(setExportBarcodes)}
                                    className="block w-full rounded-md border border-slate-300 bg-white p-2 text-sm text-slate-700 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200"
                                >
                                    {(exportOptions.barcode_options || []).map((bc) => (
                                        <option key={bc} value={bc}>
                                            {bc}
                                        </option>
                                    ))}
                                </select>
                                {exportBarcodes.length > 0 && (
                                    <Stack direction="row" flexWrap="wrap" gap={0.5} sx={{ mt: 1 }}>
                                        {exportBarcodes.map((bc) => (
                                            <Chip
                                                key={bc}
                                                label={bc}
                                                size="small"
                                                onDelete={() => removeItemFromList(setExportBarcodes, bc)}
                                            />
                                        ))}
                                    </Stack>
                                )}
                            </Box>

                            {/* Product Name */}
                            <Box>
                                <Typography variant="caption" fontWeight={600} display="block" sx={{ mb: 0.5 }}>
                                    Product name (multi-select)
                                </Typography>
                                <TextField
                                    fullWidth
                                    size="small"
                                    placeholder="Search product name…"
                                    value={exportProductNameSearch}
                                    onChange={(e) => setExportProductNameSearch(e.target.value)}
                                    sx={{ mb: 1 }}
                                />
                                <select
                                    multiple
                                    size={7}
                                    value={exportProductNames}
                                    onChange={handleMultiSelectChange(setExportProductNames)}
                                    className="block w-full rounded-md border border-slate-300 bg-white p-2 text-sm text-slate-700 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200"
                                >
                                    {(exportOptions.product_name_options || []).map((pn) => (
                                        <option key={pn} value={pn}>
                                            {pn}
                                        </option>
                                    ))}
                                </select>
                                {exportProductNames.length > 0 && (
                                    <Stack direction="row" flexWrap="wrap" gap={0.5} sx={{ mt: 1 }}>
                                        {exportProductNames.map((pn) => (
                                            <Chip
                                                key={pn}
                                                label={pn}
                                                size="small"
                                                onDelete={() => removeItemFromList(setExportProductNames, pn)}
                                            />
                                        ))}
                                    </Stack>
                                )}
                            </Box>
                        </Box>

                        <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 1.5 }}>
                            Tip: Use Ctrl/Shift to multi-select. Export includes all matched items. Preview shows up to
                            200 matches.
                        </Typography>

                        <Stack
                            direction={{ xs: 'column', sm: 'row' }}
                            justifyContent="space-between"
                            alignItems={{ xs: 'flex-start', sm: 'center' }}
                            spacing={1.5}
                            sx={{ mb: 2 }}
                        >
                            <Typography variant="body2">
                                Items selected for export:{' '}
                                <strong>{Number(exportOptions.matched_count || 0).toLocaleString()}</strong>
                                {exportLoadingOptions ? ' (loading…)' : ''}
                            </Typography>
                            <Stack direction="row" spacing={1}>
                                <Button variant="outlined" onClick={handleResetExport}>
                                    Reset
                                </Button>
                                <Button variant="outlined" onClick={() => setExportOpen(false)}>
                                    Close
                                </Button>
                                <Button
                                    variant="contained"
                                    startIcon={<Download size={16} />}
                                    onClick={handleDownloadExport}
                                    disabled={exportDownloading}
                                >
                                    {exportDownloading ? 'Exporting…' : 'Export'}
                                </Button>
                            </Stack>
                        </Stack>

                        {exportError && (
                            <Alert severity="error" sx={{ mb: 2 }}>
                                {exportError}
                            </Alert>
                        )}

                        <TableContainer sx={{ maxHeight: 300, border: '1px solid', borderColor: 'divider', borderRadius: 1 }}>
                            <Table size="small" stickyHeader>
                                <TableHead>
                                    <TableRow>
                                        <TableCell>Product</TableCell>
                                        <TableCell>Barcode</TableCell>
                                        <TableCell>PO Ref</TableCell>
                                    </TableRow>
                                </TableHead>
                                <TableBody>
                                    {(exportOptions.preview_items || []).length === 0 ? (
                                        <TableRow>
                                            <TableCell colSpan={3} sx={{ py: 3, color: 'text.secondary' }}>
                                                Select at least one filter (PO Ref / Barcode / Product name) to load a
                                                preview list.
                                            </TableCell>
                                        </TableRow>
                                    ) : (
                                        exportOptions.preview_items.map((it) => (
                                            <TableRow key={it.id}>
                                                <TableCell>{it.product_name}</TableCell>
                                                <TableCell>{it.barcode}</TableCell>
                                                <TableCell>{it.po_reference}</TableCell>
                                            </TableRow>
                                        ))
                                    )}
                                </TableBody>
                            </Table>
                        </TableContainer>

                        {exportOptions.preview_has_more && (
                            <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 1 }}>
                                Showing first 200 matched items. Narrow filters to see fewer.
                            </Typography>
                        )}
                    </DialogContent>
                </Dialog>
            </Box>
        </AsideLayout>
    );
}

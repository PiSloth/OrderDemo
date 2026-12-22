import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import axios from 'axios';
import toast from 'react-hot-toast';
import { Loader2 } from 'lucide-react';

const UniverFileViewer = forwardRef(function UniverFileViewer(
    {
        documentUuid,
        mode = 'sheet',
        editable = false,
        fullPage = true,
        reloadKey = 0,
        onVersionSaved,
        onSavingChange,
    },
    ref
) {
    const containerRef = useRef(null);
    const univerRef = useRef(null);
    const univerApiRef = useRef(null);
    const docUnitRef = useRef(null);

    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');

    useEffect(() => {
        let cancelled = false;

        async function mountUniver() {
            setLoading(true);
            setError('');
            try {
                const res = await axios.get(`/api/v1/di/documents/${documentUuid}/preview-data`, {
                    params: reloadKey ? { _r: reloadKey } : undefined,
                });
                const payload = res.data?.data;
                if (cancelled) return;

                if (!payload || payload.mode === 'unsupported') {
                    setError('Preview not available for this file format.');
                    setLoading(false);
                    return;
                }

                const container = containerRef.current;
                if (!container) return;

                if (payload.mode === 'sheet') {
                    const [presetsMod, sheetsMod, localeMod] = await Promise.all([
                        import('@univerjs/presets'),
                        import('@univerjs/preset-sheets-core'),
                        import('@univerjs/preset-sheets-core/locales/en-US'),
                        import('@univerjs/preset-sheets-core/lib/index.css'),
                    ]);
                    if (cancelled) return;

                    const { createUniver, LocaleType, mergeLocales } = presetsMod;
                    const { UniverSheetsCorePreset } = sheetsMod;

                    const { univer, univerAPI } = createUniver({
                        locale: LocaleType.EN_US,
                        locales: {
                            [LocaleType.EN_US]: mergeLocales(localeMod.default || localeMod),
                        },
                        presets: [
                            UniverSheetsCorePreset({
                                container,
                            }),
                        ],
                    });

                    univerRef.current = univer;
                    univerApiRef.current = univerAPI;
                    const wb = univerAPI.createWorkbook(payload.workbook_data);

                    if (!editable && wb?.setEditable) {
                        try {
                            wb.setEditable(false);
                        } catch {}
                    }
                } else if (payload.mode === 'doc') {
                    const [presetsMod, docsMod, localeMod] = await Promise.all([
                        import('@univerjs/presets'),
                        import('@univerjs/preset-docs-core'),
                        import('@univerjs/preset-docs-core/locales/en-US'),
                        import('@univerjs/preset-docs-core/lib/index.css'),
                    ]);
                    if (cancelled) return;

                    const { createUniver, LocaleType, mergeLocales } = presetsMod;
                    const { UniverDocsCorePreset } = docsMod;

                    const { univer, univerAPI } = createUniver({
                        locale: LocaleType.EN_US,
                        locales: {
                            [LocaleType.EN_US]: mergeLocales(localeMod.default || localeMod),
                        },
                        presets: [
                            UniverDocsCorePreset({
                                container,
                            }),
                        ],
                    });

                    univerRef.current = univer;
                    univerApiRef.current = univerAPI;

                    const docData = {
                        ...payload.document_data,
                        documentStyle: {
                            pageSize: { width: 595, height: 842 },
                            marginTop: 50,
                            marginBottom: 50,
                            marginRight: 56,
                            marginLeft: 56,
                            documentFlavor: 1,
                            renderConfig: {
                                horizontalAlign: 0,
                                verticalAlign: 0,
                                centerAngle: 0,
                                vertexAngle: 0,
                                wrapStrategy: 0,
                            },
                            ...(payload.document_data?.documentStyle || {}),
                        },
                    };

                    if (typeof univerAPI.createDocument === 'function') {
                        docUnitRef.current = univerAPI.createDocument(docData);
                    } else if (typeof univer.createUnit === 'function') {
                        docUnitRef.current = univer.createUnit(presetsMod.UniverInstanceType?.UNIVER_DOC ?? 1, docData);
                    } else {
                        throw new Error('Univer Docs createDocument API unavailable.');
                    }
                }
            } catch (err) {
                if (!cancelled) {
                    setError(err?.response?.data?.message || 'Unable to load Univer preview.');
                }
            } finally {
                if (!cancelled) setLoading(false);
            }
        }

        mountUniver();

        return () => {
            cancelled = true;
            univerApiRef.current = null;
            docUnitRef.current = null;
            if (univerRef.current) {
                try {
                    univerRef.current.dispose();
                } catch {}
                univerRef.current = null;
            }
        };
    }, [documentUuid, mode, reloadKey]);

    // Dynamically toggle editable permission on Univer Sheets when user clicks "Edit Live"
    useEffect(() => {
        if (mode !== 'sheet' || !univerApiRef.current) return;
        try {
            const wb = univerApiRef.current.getActiveWorkbook?.();
            if (wb?.setEditable) {
                wb.setEditable(Boolean(editable));
            }
        } catch {}
    }, [editable, mode]);

    const saveNewVersion = useCallback(async () => {
        if (!editable || !univerApiRef.current) return;
        onSavingChange?.(true);
        try {
            let body;
            if (mode === 'sheet') {
                const wb = univerApiRef.current.getActiveWorkbook?.();
                const snapshot = wb?.save?.();
                if (!snapshot) {
                    toast.error('Unable to read spreadsheet snapshot.');
                    return;
                }
                body = {
                    mode: 'sheet',
                    workbook_data: snapshot,
                    change_notes: 'Edited live in Univer Sheets',
                };
            } else {
                const activeDoc = univerApiRef.current.getActiveDocument?.() || docUnitRef.current;
                const snapshot = activeDoc?.getSnapshot?.() || activeDoc?.save?.();
                if (!snapshot) {
                    toast.error('Unable to read document snapshot.');
                    return;
                }
                body = {
                    mode: 'doc',
                    document_data: snapshot,
                    change_notes: 'Edited live in Univer Docs',
                };
            }

            const res = await axios.post(`/api/v1/di/documents/${documentUuid}/save-edited-version`, body);
            toast.success(res.data?.message || 'Saved as new version!');
            if (res.data?.data) {
                onVersionSaved?.(res.data.data);
            }
        } catch (err) {
            toast.error(err?.response?.data?.message || 'Failed to save new version.');
        } finally {
            onSavingChange?.(false);
        }
    }, [documentUuid, editable, mode, onSavingChange, onVersionSaved]);

    useImperativeHandle(
        ref,
        () => ({
            saveNewVersion,
        }),
        [saveNewVersion]
    );

    useEffect(() => {
        if (!editable) return;
        const onKeyDown = (e) => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
                e.preventDefault();
                saveNewVersion();
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [editable, saveNewVersion]);

    return (
        <div className={`relative w-full overflow-hidden ${fullPage ? 'flex-1 h-full' : 'h-[620px]'}`}>
            {loading && (
                <div className="absolute inset-0 z-10 flex items-center justify-center bg-white/95 dark:bg-slate-950/95 text-xs text-slate-400">
                    <Loader2 className="h-5 w-5 animate-spin mr-2" /> Opening in {mode === 'sheet' ? 'Univer Sheets' : 'Univer Docs'}...
                </div>
            )}
            {error && (
                <div className="absolute inset-0 z-10 flex items-center justify-center bg-white dark:bg-slate-950 text-xs text-rose-500 p-4 text-center">
                    {error}
                </div>
            )}
            {/* Read-only shield for Univer Docs when editable is false */}
            {!editable && mode === 'doc' && !loading && !error && (
                <div
                    className="pointer-events-none absolute top-2 right-4 z-10 rounded-full bg-slate-900/75 text-white px-2.5 py-0.5 text-[10px] font-medium"
                >
                    Read-Only Preview
                </div>
            )}
            <div ref={containerRef} className="univer-canvas-host h-full w-full" />
        </div>
    );
});

export default UniverFileViewer;

import React, { useCallback, useEffect, useState } from 'react';
import { router } from '@inertiajs/react';
import axios from 'axios';
import {
    BookOpen,
    History,
    Loader2,
    Maximize2,
    MessageSquare,
    Plus,
    Sparkles,
    Trash2,
    WandSparkles,
    X,
} from 'lucide-react';
import MessageList from './MessageList';
import ChatComposer from './ChatComposer';
import useAIStream from '../../Hooks/useAIStream';

export default function AIFloatingDrawer({ initialPage }) {
    const [page, setPage] = useState(initialPage || null);
    const [currentPath, setCurrentPath] = useState(() =>
        typeof window !== 'undefined' ? window.location.pathname : ''
    );
    const [open, setOpen] = useState(false);
    const [showHistory, setShowHistory] = useState(false);

    const aiConfig = page?.props?.ai ?? { enabled: false };
    const authUser = page?.props?.auth?.user ?? null;
    const isAuthenticated = Boolean(authUser);
    const canManageContentCreator = Boolean(page?.props?.auth?.can?.contentCreatorManage);
    const models = aiConfig.models ?? [];
    const defaultModel = aiConfig.defaultModel ?? 'gemini-3.5-flash-lite';
    const maxMessageLength = aiConfig.maxMessageLength ?? 12000;

    // First-login floating promotional tooltip banner (persisted per user in localStorage)
    const bannerStorageKey = authUser?.id
        ? `stt_ai_welcome_tooltip_dismissed_v1_${authUser.id}`
        : null;
    const [showWelcomeBanner, setShowWelcomeBanner] = useState(false);

    useEffect(() => {
        if (!isAuthenticated || !aiConfig.enabled || !bannerStorageKey) {
            setShowWelcomeBanner(false);
            return;
        }
        try {
            const dismissed = window.localStorage.getItem(bannerStorageKey);
            setShowWelcomeBanner(!dismissed);
        } catch {
            setShowWelcomeBanner(true);
        }
    }, [isAuthenticated, aiConfig.enabled, bannerStorageKey]);

    const dismissWelcomeBanner = useCallback(() => {
        setShowWelcomeBanner(false);
        if (bannerStorageKey) {
            try {
                window.localStorage.setItem(bannerStorageKey, '1');
            } catch {
                // ignore storage error
            }
        }
    }, [bannerStorageKey]);

    const handleOpenDrawer = useCallback(() => {
        dismissWelcomeBanner();
        setOpen(true);
    }, [dismissWelcomeBanner]);

    const [conversations, setConversations] = useState([]);
    const [loadingConvs, setLoadingConvs] = useState(false);
    const [hasLoadedConvs, setHasLoadedConvs] = useState(false);

    const [activeConversation, setActiveConversation] = useState(null);
    const [messages, setMessages] = useState([]);
    const [loadingConversation, setLoadingConversation] = useState(false);

    const [selectedModel, setSelectedModel] = useState(defaultModel);
    const [composerText, setComposerText] = useState('');

    // Mode & Content Creator / Documents state (matches /ai page composer)
    const [mode, setMode] = useState('assistant'); // 'assistant' | 'documents' | 'content_creator'
    const [docConversationUuid, setDocConversationUuid] = useState(null);
    const [isAskingDocs, setIsAskingDocs] = useState(false);
    const [creatorCatalog, setCreatorCatalog] = useState(null);
    const [creatorContentType, setCreatorContentType] = useState('brand_storytelling');
    const [creatorPlatform, setCreatorPlatform] = useState('facebook');
    const [creatorAdditionalContext, setCreatorAdditionalContext] = useState('');
    const [isCreatingContent, setIsCreatingContent] = useState(false);
    const [savingVariationId, setSavingVariationId] = useState(null);
    const [refiningVariationId, setRefiningVariationId] = useState(null);

    const { isStreaming, startStream, stopStream } = useAIStream();
    const isBusy =
        mode === 'documents'
            ? isAskingDocs
            : mode === 'content_creator'
              ? isCreatingContent
              : isStreaming;

    useEffect(() => {
        if (mode !== 'content_creator' || creatorCatalog || !isAuthenticated) return;
        axios
            .get('/api/v1/ai/content-creator')
            .then((res) => {
                setCreatorCatalog(res.data);
                if (res.data?.platforms?.length) {
                    setCreatorPlatform(res.data.platforms[0]);
                }
            })
            .catch(() => {});
    }, [creatorCatalog, mode, isAuthenticated]);

    useEffect(() => {
        setSelectedModel(defaultModel);
    }, [defaultModel]);

    // Stay synced with Inertia page navigations
    useEffect(() => {
        const removeSuccess = router.on('success', (event) => {
            if (event.detail?.page) {
                setPage(event.detail.page);
            }
            if (typeof window !== 'undefined') {
                setCurrentPath(window.location.pathname);
            }
        });
        const removeNavigate = router.on('navigate', (event) => {
            if (event.detail?.page) {
                setPage(event.detail.page);
            }
            if (typeof window !== 'undefined') {
                setCurrentPath(window.location.pathname);
            }
        });

        return () => {
            removeSuccess();
            removeNavigate();
        };
    }, []);

    // Close drawer on Escape key
    useEffect(() => {
        if (!open) return;
        const onKeyDown = (e) => {
            if (e.key === 'Escape') {
                setOpen(false);
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [open]);

    const fetchConversations = useCallback(async () => {
        setLoadingConvs(true);
        try {
            const res = await axios.get('/api/v1/ai/conversations', {
                params: { page: 1, per_page: 20 },
            });
            setConversations(res.data?.data ?? []);
            setHasLoadedConvs(true);
        } catch {
            // Ignore silent history fetch error
        } finally {
            setLoadingConvs(false);
        }
    }, []);

    // Lazy-load conversation history only when drawer is opened
    useEffect(() => {
        if (open && !hasLoadedConvs && isAuthenticated && aiConfig.enabled) {
            fetchConversations();
        }
    }, [open, hasLoadedConvs, isAuthenticated, aiConfig.enabled, fetchConversations]);

    const loadConversation = useCallback(
        async (uuid) => {
            if (isStreaming) stopStream();
            setLoadingConversation(true);
            setShowHistory(false);
            try {
                const res = await axios.get(`/api/v1/ai/conversations/${uuid}`);
                const data = res.data?.data;
                if (data) {
                    setActiveConversation(data);
                    setMessages(data.messages ?? []);
                    if (data.model && models.some((m) => m.id === data.model)) {
                        setSelectedModel(data.model);
                    }
                }
            } catch {
                // Ignore load error
            } finally {
                setLoadingConversation(false);
            }
        },
        [isStreaming, stopStream, models]
    );

    const handleNewConversation = useCallback(() => {
        if (isStreaming) stopStream();
        setDocConversationUuid(null);
        setActiveConversation(null);
        setMessages([]);
        setSelectedModel(defaultModel);
        setShowHistory(false);
    }, [defaultModel, isStreaming, stopStream]);

    const syncVariationInMessages = useCallback((updatedVariation) => {
        setMessages((prev) =>
            prev.map((m) => {
                if (m.metadata?.mode !== 'content_creator' || !Array.isArray(m.metadata?.variations)) {
                    return m;
                }
                const hasMatch = m.metadata.variations.some((v) => v.id === updatedVariation.id);
                if (!hasMatch) return m;
                return {
                    ...m,
                    metadata: {
                        ...m.metadata,
                        variations: m.metadata.variations.map((v) =>
                            v.id === updatedVariation.id ? { ...v, ...updatedVariation } : v
                        ),
                    },
                };
            })
        );
    }, []);

    const handleSaveVariation = useCallback(
        async (edited) => {
            setSavingVariationId(edited.id);
            try {
                const res = await axios.put(`/api/v1/ai/content-creator/variations/${edited.id}`, {
                    headline: edited.headline,
                    body: edited.body,
                });
                syncVariationInMessages(res.data);
                return res.data;
            } catch {
                return null;
            } finally {
                setSavingVariationId(null);
            }
        },
        [syncVariationInMessages]
    );

    const handleRefineVariation = useCallback(
        async (variation, instruction) => {
            if (!instruction?.trim()) return null;
            setRefiningVariationId(variation.id);
            try {
                const res = await axios.post(`/api/v1/ai/content-creator/variations/${variation.id}/refine`, {
                    instruction: instruction.trim(),
                });
                syncVariationInMessages(res.data);
                return res.data;
            } catch {
                return null;
            } finally {
                setRefiningVariationId(null);
            }
        },
        [syncVariationInMessages]
    );

    const handleDeleteConversation = useCallback(
        async (conv) => {
            try {
                await axios.delete(`/api/v1/ai/conversations/${conv.uuid}`);
                setConversations((prev) => prev.filter((item) => item.uuid !== conv.uuid));
                if (activeConversation?.uuid === conv.uuid) {
                    handleNewConversation();
                }
            } catch {
                // Ignore delete error
            }
        },
        [activeConversation?.uuid, handleNewConversation]
    );

    const streamTurn = useCallback(
        async ({ conversation, promptText, regenerate = false }) => {
            const tempAssistantId = `drawer-stream-${Date.now()}`;

            setMessages((prev) => {
                if (regenerate) {
                    const trimmed = [...prev];
                    if (trimmed.length > 0 && trimmed[trimmed.length - 1].role === 'assistant') {
                        trimmed.pop();
                    }
                    return [
                        ...trimmed,
                        { id: tempAssistantId, role: 'assistant', content: '', status: 'streaming' },
                    ];
                }

                return [
                    ...prev,
                    { id: `user-${Date.now()}`, role: 'user', content: promptText, status: 'completed' },
                    { id: tempAssistantId, role: 'assistant', content: '', status: 'streaming' },
                ];
            });

            await startStream({
                conversationUuid: conversation.uuid,
                content: promptText,
                model: selectedModel,
                regenerate,
                onMeta: (meta) => {
                    if (meta.conversation_title) {
                        setActiveConversation((prev) =>
                            prev ? { ...prev, title: meta.conversation_title } : prev
                        );
                        setConversations((prev) =>
                            prev.map((c) =>
                                c.uuid === conversation.uuid
                                    ? { ...c, title: meta.conversation_title, last_message_at: new Date().toISOString() }
                                    : c
                            )
                        );
                    }
                },
                onDelta: (chunk) => {
                    setMessages((prev) =>
                        prev.map((m) =>
                            m.id === tempAssistantId
                                ? { ...m, content: (m.content || '') + chunk }
                                : m
                        )
                    );
                },
                onDone: (payload) => {
                    const finalMsg = payload.message;
                    setMessages((prev) =>
                        prev.map((m) => (m.id === tempAssistantId && finalMsg ? finalMsg : m))
                    );
                },
                onError: (err) => {
                    const msg = err?.message || 'Unable to complete the AI response. Please retry.';
                    setMessages((prev) =>
                        prev.map((m) =>
                            m.id === tempAssistantId
                                ? { ...m, status: 'failed', errorMessage: msg }
                                : m
                        )
                    );
                },
                onAbort: () => {
                    setMessages((prev) =>
                        prev.map((m) =>
                            m.id === tempAssistantId ? { ...m, status: 'cancelled' } : m
                        )
                    );
                },
            });
        },
        [selectedModel, startStream]
    );

    const handleSend = useCallback(
        async (overridePrompt = null) => {
            const text = (overridePrompt !== null ? overridePrompt : composerText).trim();
            if (!text || isBusy) return;

            if (overridePrompt === null) {
                setComposerText('');
            }

            if (mode === 'documents') {
                const tempId = `drawer-doc-${Date.now()}`;
                setIsAskingDocs(true);
                setMessages((prev) => [
                    ...prev,
                    { id: `doc-user-${Date.now()}`, role: 'user', content: text, status: 'completed' },
                    { id: tempId, role: 'assistant', content: '', status: 'streaming' },
                ]);

                try {
                    const res = await axios.post('/api/v1/di/qa/ask', {
                        question: text,
                        conversation_uuid: docConversationUuid || undefined,
                    });
                    const data = res.data?.data;
                    if (data?.conversation_uuid) {
                        setDocConversationUuid(data.conversation_uuid);
                    }
                    setMessages((prev) =>
                        prev.map((m) =>
                            m.id === tempId
                                ? {
                                      id: data?.message_id ?? `doc-ans-${Date.now()}`,
                                      role: 'assistant',
                                      content: data?.answer || '',
                                      citations: data?.citations ?? [],
                                      insufficient: Boolean(data?.insufficient_evidence),
                                      metadata: {
                                          rag: {
                                              diagnostic_id: data?.diagnostic_id ?? null,
                                              evidence_status: data?.evidence_status ?? null,
                                          },
                                      },
                                      status: 'completed',
                                  }
                                : m
                        )
                    );
                } catch (err) {
                    const msg = err?.response?.data?.message || 'Unable to answer right now.';
                    setMessages((prev) =>
                        prev.map((m) =>
                            m.id === tempId ? { ...m, status: 'failed', errorMessage: msg } : m
                        )
                    );
                } finally {
                    setIsAskingDocs(false);
                }
                return;
            }

            if (mode === 'content_creator') {
                const tempUserId = `drawer-cc-user-${Date.now()}`;
                const tempAssistantId = `drawer-cc-stream-${Date.now()}`;
                setIsCreatingContent(true);
                setMessages((prev) => [
                    ...prev,
                    {
                        id: tempUserId,
                        role: 'user',
                        content: text,
                        status: 'completed',
                        metadata: {
                            mode: 'content_creator',
                            content_type: creatorContentType,
                            platform: creatorPlatform,
                        },
                    },
                    {
                        id: tempAssistantId,
                        role: 'assistant',
                        content: '',
                        status: 'streaming',
                        metadata: { mode: 'content_creator' },
                    },
                ]);

                try {
                    const res = await axios.post('/api/v1/ai/content-creator/generations', {
                        content_type: creatorContentType,
                        platform: creatorPlatform,
                        brief: text,
                        additional_context: creatorAdditionalContext.trim() || null,
                        conversation_uuid: activeConversation?.uuid || undefined,
                    });
                    const conv = res.data?.conversation;
                    const savedUserMsg = res.data?.user_message;
                    const savedAssistantMsg = res.data?.assistant_message;

                    if (conv) {
                        setActiveConversation(conv);
                        setConversations((prev) => {
                            const exists = prev.some((c) => c.uuid === conv.uuid);
                            return exists
                                ? [conv, ...prev.filter((c) => c.uuid !== conv.uuid)]
                                : [conv, ...prev];
                        });
                    }

                    setMessages((prev) =>
                        prev.map((m) => {
                            if (m.id === tempUserId && savedUserMsg) return savedUserMsg;
                            if (m.id === tempAssistantId && savedAssistantMsg) return savedAssistantMsg;
                            return m;
                        })
                    );
                } catch (err) {
                    const msg = err?.response?.data?.message || 'Unable to generate content.';
                    setMessages((prev) =>
                        prev.map((m) =>
                            m.id === tempAssistantId ? { ...m, status: 'failed', errorMessage: msg } : m
                        )
                    );
                } finally {
                    setIsCreatingContent(false);
                }
                return;
            }

            let targetConv = activeConversation;

            if (!targetConv) {
                try {
                    const res = await axios.post('/api/v1/ai/conversations', {
                        model: selectedModel,
                    });
                    targetConv = res.data?.data;
                    if (!targetConv) return;
                    setActiveConversation(targetConv);
                    setConversations((prev) => [targetConv, ...prev]);
                } catch {
                    if (overridePrompt === null) setComposerText(text);
                    return;
                }
            }

            await streamTurn({ conversation: targetConv, promptText: text, regenerate: false });
        },
        [
            activeConversation,
            composerText,
            creatorAdditionalContext,
            creatorContentType,
            creatorPlatform,
            docConversationUuid,
            isBusy,
            mode,
            selectedModel,
            streamTurn,
        ]
    );

    const handleRegenerate = useCallback(async () => {
        if (!activeConversation || isStreaming) return;
        await streamTurn({ conversation: activeConversation, promptText: null, regenerate: true });
    }, [activeConversation, isStreaming, streamTurn]);

    // Hide on /ai full page, Test Take page, public Invitation page, or when unauthenticated/disabled
    const isOnAiPage = currentPath === '/ai' || currentPath.startsWith('/ai/');
    const isOnTakeTestPage =
        page?.component === 'Training/Employee/TakeTest' ||
        /^\/training\/assignments\/\d+\/tests\/\d+\/take(\/|$)/.test(currentPath);
    const isOnInvitationPage =
        page?.component === 'Training/Sessions/Invitation' ||
        /^\/training\/invitations\/[^/]+(\/|$)/.test(currentPath);

    useEffect(() => {
        if ((isOnTakeTestPage || isOnInvitationPage) && open) {
            setOpen(false);
        }
    }, [isOnTakeTestPage, isOnInvitationPage, open]);

    if (!isAuthenticated || !aiConfig.enabled || isOnAiPage || isOnTakeTestPage || isOnInvitationPage) {
        return null;
    }

    return (
        <>
            {/* First-Login Floating Burmese Tooltip Banner + Ivory/Gold AI Floating Icon */}
            {!open && (
                <div className="fixed bottom-6 right-6 z-[250] flex flex-col items-end gap-3">
                    {showWelcomeBanner && (
                        <div
                            role="status"
                            className="relative w-80 max-w-[calc(100vw-3rem)] rounded-2xl border border-[#D4AF37]/60 bg-[#FFFFF0] dark:bg-slate-900 p-4 text-slate-800 dark:text-slate-100 shadow-2xl shadow-amber-900/20"
                            style={{ fontFamily: "'Pyidaungsu', 'Inter', system-ui, sans-serif" }}
                        >
                            <button
                                type="button"
                                onClick={dismissWelcomeBanner}
                                title="Close"
                                aria-label="Close announcement"
                                className="absolute top-2.5 right-2.5 rounded-full p-1 text-slate-400 hover:bg-amber-100/70 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200 transition-colors"
                            >
                                <X className="h-4 w-4" />
                            </button>

                            <div className="flex items-start gap-2.5 pr-6">
                                <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-amber-100/80 dark:bg-amber-950/50 border border-[#D4AF37]/50 text-[#B8860B] dark:text-[#E5C158]">
                                    <Sparkles className="h-4 w-4" />
                                </div>
                                <div className="min-w-0 space-y-1.5">
                                    <div className="text-xs font-bold text-[#8A6508] dark:text-[#E5C158] leading-snug">
                                        STT AI Assistant အသစ်ရောက်ရှိပါပြီ!
                                    </div>
                                    <p className="text-[11.5px] leading-relaxed text-slate-700 dark:text-slate-300">
                                        ကျွန်ုပ်တို့အသစ်တီထွင်ထားသော AI Assistant ကို အသုံးပြုပြီး လုပ်ငန်းဆိုင်ရာမေးခွန်းများ၊ ကုမ္ပဏီစာရွက်စာတမ်းများနှင့် သိလိုသမျှအားလုံးကို အချိန်မရွေး မေးမြန်းနိုင်ပါပြီ။
                                    </p>
                                    <div className="pt-1">
                                        <button
                                            type="button"
                                            onClick={handleOpenDrawer}
                                            className="inline-flex items-center gap-1.5 rounded-lg bg-[#B8860B] px-3 py-1.5 text-[11px] font-semibold text-white shadow-sm hover:bg-[#9A7008] transition-colors"
                                        >
                                            <Sparkles className="h-3 w-3" />
                                            ယခုပင် စတင်မေးမြန်းမည်
                                        </button>
                                    </div>
                                </div>
                            </div>

                            {/* Speech-bubble pointer arrow down to FAB */}
                            <div className="absolute -bottom-2 right-5 h-3.5 w-3.5 rotate-45 border-r border-b border-[#D4AF37]/60 bg-[#FFFFF0] dark:bg-slate-900" />
                        </div>
                    )}

                    <button
                        type="button"
                        onClick={handleOpenDrawer}
                        title="Open STT AI Assistant"
                        aria-label="Open STT AI Assistant"
                        className="group flex h-14 w-14 items-center justify-center rounded-full border-2 border-[#D4AF37]/75 bg-[#FFFFF0] text-[#B8860B] shadow-[0_10px_28px_-4px_rgba(184,134,11,0.45),0_4px_10px_-2px_rgba(15,23,42,0.18)] hover:bg-[#FFFCE6] hover:border-[#D4AF37] hover:scale-105 hover:shadow-[0_14px_32px_-4px_rgba(184,134,11,0.55)] active:scale-95 transition-all p-3.5"
                    >
                        <Sparkles className="h-6 w-6 stroke-[2.2]" />
                    </button>
                </div>
            )}

            {/* Backdrop */}
            <div
                onClick={() => setOpen(false)}
                className={`fixed inset-0 z-[260] bg-slate-950/35 backdrop-blur-[1px] transition-opacity duration-200 ${
                    open ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
                }`}
            />

            {/* Right Drawer (wider workspace layout matching /ai) */}
            <aside
                aria-label="STT AI Assistant Drawer"
                className={`fixed top-0 right-0 bottom-0 z-[270] flex w-full sm:w-[680px] lg:w-[780px] max-w-[96vw] flex-col bg-[#FAF8F5] dark:bg-slate-950 text-slate-900 dark:text-slate-100 border-l border-stone-200 dark:border-slate-800 shadow-2xl transition-transform duration-200 ease-out ${
                    open ? 'translate-x-0' : 'translate-x-full pointer-events-none'
                }`}
            >
                {/* Drawer Header */}
                <div className="flex shrink-0 items-center justify-between gap-2 border-b border-stone-200/80 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 px-4 py-3">
                    <div className="flex items-center gap-2 min-w-0">
                        <div
                            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-white ${
                                mode === 'documents'
                                    ? 'bg-emerald-600'
                                    : mode === 'content_creator'
                                      ? 'bg-violet-600'
                                      : 'bg-blue-600'
                            }`}
                        >
                            {mode === 'documents' ? (
                                <BookOpen className="h-4 w-4" />
                            ) : mode === 'content_creator' ? (
                                <WandSparkles className="h-4 w-4" />
                            ) : (
                                <Sparkles className="h-4 w-4" />
                            )}
                        </div>
                        <div className="min-w-0">
                            <h2 className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                                {mode === 'documents'
                                    ? 'Ask Documents (Q&A)'
                                    : mode === 'content_creator'
                                      ? 'Content Creator'
                                      : activeConversation?.title || 'STT AI Assistant'}
                            </h2>
                        </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                        <button
                            type="button"
                            onClick={handleNewConversation}
                            title="New conversation"
                            aria-label="New conversation"
                            className="rounded-lg p-1.5 text-slate-500 hover:bg-stone-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white transition-colors"
                        >
                            <Plus className="h-4 w-4" />
                        </button>
                        <button
                            type="button"
                            onClick={() => setShowHistory((prev) => !prev)}
                            title="Conversation history"
                            aria-label="Conversation history"
                            className={`rounded-lg p-1.5 transition-colors ${
                                showHistory
                                    ? 'bg-blue-50 text-blue-600 dark:bg-blue-500/20 dark:text-blue-400'
                                    : 'text-slate-500 hover:bg-stone-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white'
                            }`}
                        >
                            <History className="h-4 w-4" />
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                setOpen(false);
                                router.visit('/ai');
                            }}
                            title="Open full AI workspace"
                            aria-label="Open full AI workspace"
                            className="rounded-lg p-1.5 text-slate-500 hover:bg-stone-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white transition-colors"
                        >
                            <Maximize2 className="h-4 w-4" />
                        </button>
                        <button
                            type="button"
                            onClick={() => setOpen(false)}
                            title="Close"
                            aria-label="Close AI drawer"
                            className="rounded-lg p-1.5 text-slate-500 hover:bg-stone-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white transition-colors"
                        >
                            <X className="h-4 w-4" />
                        </button>
                    </div>
                </div>

                {/* Model bar */}
                {mode === 'assistant' && models.length > 0 && (
                    <div className="flex shrink-0 items-center justify-between border-b border-stone-200/70 dark:border-slate-800/80 bg-[#FAF8F5] dark:bg-slate-950 px-4 py-1.5 text-xs">
                        <span className="text-slate-500 dark:text-slate-400">Model</span>
                        <select
                            value={selectedModel}
                            onChange={(e) => setSelectedModel(e.target.value)}
                            disabled={isStreaming}
                            aria-label="Select AI model"
                            className="rounded-md border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 focus:border-blue-500 focus:ring-0 disabled:opacity-50"
                        >
                            {models.map((m) => (
                                <option key={m.id} value={m.id}>
                                    {m.label}
                                </option>
                            ))}
                        </select>
                    </div>
                )}

                {/* Collapsible History View OR Active Chat */}
                {showHistory ? (
                    <div className="flex-1 overflow-y-auto p-3 space-y-1 bg-white dark:bg-slate-900">
                        <div className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                            Recent Conversations
                        </div>
                        {loadingConvs ? (
                            <div className="flex items-center justify-center py-8 text-xs text-slate-400">
                                <Loader2 className="h-4 w-4 animate-spin mr-2" />
                                Loading history...
                            </div>
                        ) : conversations.length === 0 ? (
                            <div className="py-8 text-center text-xs text-slate-400">
                                No conversations yet.
                            </div>
                        ) : (
                            conversations.map((conv) => {
                                const isActive = conv.uuid === activeConversation?.uuid;
                                return (
                                    <div
                                        key={conv.uuid}
                                        onClick={() => loadConversation(conv.uuid)}
                                        className={`group flex items-center gap-2 rounded-xl px-2.5 py-2 text-sm cursor-pointer transition-colors ${
                                            isActive
                                                ? 'bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300'
                                                : 'text-slate-700 hover:bg-stone-100 dark:text-slate-300 dark:hover:bg-slate-800'
                                        }`}
                                    >
                                        <MessageSquare className="h-4 w-4 shrink-0 opacity-60" />
                                        <span className="flex-1 truncate text-[13px] font-medium">
                                            {conv.title || 'New conversation'}
                                        </span>
                                        <button
                                            type="button"
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                handleDeleteConversation(conv);
                                            }}
                                            className="opacity-0 group-hover:opacity-100 rounded p-1 text-slate-400 hover:text-rose-600"
                                            aria-label="Delete conversation"
                                        >
                                            <Trash2 className="h-3.5 w-3.5" />
                                        </button>
                                    </div>
                                );
                            })
                        )}
                    </div>
                ) : (
                    <>
                        <MessageList
                            messages={messages}
                            loadingConversation={loadingConversation}
                            isStreaming={isBusy}
                            mode={mode}
                            onSelectStarter={(prompt) => handleSend(prompt)}
                            onRegenerate={mode === 'assistant' ? handleRegenerate : undefined}
                            onRetry={mode === 'assistant' ? handleRegenerate : undefined}
                            onSaveVariation={handleSaveVariation}
                            onRefineVariation={handleRefineVariation}
                            savingVariationId={savingVariationId}
                            refiningVariationId={refiningVariationId}
                            canManageContentCreator={canManageContentCreator}
                        />

                        <ChatComposer
                            value={composerText}
                            onChange={setComposerText}
                            onSubmit={() => handleSend()}
                            onStop={stopStream}
                            isStreaming={isBusy}
                            disabled={loadingConversation}
                            maxLength={maxMessageLength}
                            mode={mode}
                            onModeChange={setMode}
                            creatorCatalog={creatorCatalog}
                            creatorContentType={creatorContentType}
                            onCreatorContentTypeChange={setCreatorContentType}
                            creatorPlatform={creatorPlatform}
                            onCreatorPlatformChange={setCreatorPlatform}
                            creatorAdditionalContext={creatorAdditionalContext}
                            onCreatorAdditionalContextChange={setCreatorAdditionalContext}
                            canManageContentCreator={canManageContentCreator}
                        />
                    </>
                )}
            </aside>
        </>
    );
}

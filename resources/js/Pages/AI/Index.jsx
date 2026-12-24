import React, { useCallback, useEffect, useState } from 'react';
import { Head, Link, usePage } from '@inertiajs/react';
import axios from 'axios';
import toast, { Toaster } from 'react-hot-toast';
import { BarChart3, BookOpen, Loader2, Menu, Mic, PanelLeft, Sparkles, WandSparkles } from 'lucide-react';
import AppAsideBar from '../../components/navigation/AppAsideBar';
import ConversationSidebar from '../../components/AI/ConversationSidebar';
import MessageList from '../../components/AI/MessageList';
import ChatComposer from '../../components/AI/ChatComposer';
import UsageBar from '../../components/AI/UsageBar';
import useAIStream from '../../Hooks/useAIStream';
import RightDrawer from '../../components/UI/RightDrawer';
import ProviderPromptViewer from '../../components/AI/ProviderPromptViewer';

export default function Index({
    models = [],
    defaultModel = 'gpt-4.1-mini',
    maxMessageLength = 12000,
    initialUsage = null,
    canManageContentCreator = false,
}) {
    const { auth = {} } = usePage().props;
    const isAdmin = Boolean(auth?.can?.aiDashboardView);

    const [conversations, setConversations] = useState([]);
    const [convPage, setConvPage] = useState(1);
    const [hasMoreConvs, setHasMoreConvs] = useState(false);
    const [loadingConvs, setLoadingConvs] = useState(true);
    const [loadingMoreConvs, setLoadingMoreConvs] = useState(false);

    const [activeConversation, setActiveConversation] = useState(null);
    const [messages, setMessages] = useState([]);
    const [conversationUsage, setConversationUsage] = useState(null);
    const [userUsage, setUserUsage] = useState(initialUsage);
    const [loadingConversation, setLoadingConversation] = useState(false);

    const [selectedModel, setSelectedModel] = useState(defaultModel);
    const [composerText, setComposerText] = useState('');
    const [mobileHistoryOpen, setMobileHistoryOpen] = useState(false);

    const [mode, setMode] = useState(() => {
        if (typeof window === 'undefined') return 'assistant';
        const requested = new URLSearchParams(window.location.search).get('mode');
        return ['documents', 'content_creator'].includes(requested) ? requested : 'assistant';
    });
    const [docConversationUuid, setDocConversationUuid] = useState(null);
    const [isAskingDocs, setIsAskingDocs] = useState(false);

    // Content Creator unified chat state
    const [creatorCatalog, setCreatorCatalog] = useState(null);
    const [creatorContentType, setCreatorContentType] = useState('brand_storytelling');
    const [creatorPlatform, setCreatorPlatform] = useState('facebook');
    const [creatorAdditionalContext, setCreatorAdditionalContext] = useState('');
    const [isCreatingContent, setIsCreatingContent] = useState(false);

    // Per-variation saving/refining/promoting states (inline on each variation line)
    const [savingVariationId, setSavingVariationId] = useState(null);
    const [refiningVariationId, setRefiningVariationId] = useState(null);
    const [promotingVariationId, setPromotingVariationId] = useState(null);

    // Manager-only API prompt inspection drawer
    const [promptDrawerOpen, setPromptDrawerOpen] = useState(false);
    const [promptLoading, setPromptLoading] = useState(false);
    const [inspectedPrompt, setInspectedPrompt] = useState(null);

    const { isStreaming, startStream, stopStream } = useAIStream();
    const isBusy =
        mode === 'documents'
            ? isAskingDocs
            : mode === 'content_creator'
                ? isCreatingContent
                : isStreaming;

    useEffect(() => {
        if (mode !== 'content_creator' || creatorCatalog) return;
        axios
            .get('/api/v1/ai/content-creator')
            .then((res) => {
                setCreatorCatalog(res.data);
                if (res.data?.platforms?.length) {
                    setCreatorPlatform(res.data.platforms[0]);
                }
            })
            .catch(() => {
                // Fallback defaults remain active in ChatComposer
            });
    }, [creatorCatalog, mode]);

    const handleModeChange = useCallback((nextMode) => {
        setMode(nextMode);
        if (typeof window !== 'undefined') {
            const url = new URL(window.location.href);
            if (nextMode === 'documents' || nextMode === 'content_creator') {
                url.searchParams.set('mode', nextMode);
            } else {
                url.searchParams.delete('mode');
            }
            window.history.replaceState({}, '', url.toString());
        }
    }, []);

    const fetchConversations = useCallback(async (page = 1, append = false) => {
        if (append) {
            setLoadingMoreConvs(true);
        } else {
            setLoadingConvs(true);
        }

        try {
            const res = await axios.get('/api/v1/ai/conversations', {
                params: { page, per_page: 20 },
            });
            const items = res.data?.data ?? [];
            const meta = res.data?.meta ?? {};

            setConversations((prev) => (append ? [...prev, ...items] : items));
            setConvPage(meta.current_page ?? page);
            setHasMoreConvs((meta.current_page ?? page) < (meta.last_page ?? 1));
        } catch {
            toast.error('Failed to load conversation history.');
        } finally {
            setLoadingConvs(false);
            setLoadingMoreConvs(false);
        }
    }, []);

    const refreshUserUsage = useCallback(async () => {
        try {
            const res = await axios.get('/api/v1/ai/usage');
            if (res.data?.data) {
                setUserUsage(res.data.data);
            }
        } catch {
            // Silent fail for background refresh
        }
    }, []);

    useEffect(() => {
        fetchConversations(1, false);
    }, [fetchConversations]);

    const loadConversation = useCallback(
        async (uuid) => {
            if (isStreaming) {
                stopStream();
            }

            setLoadingConversation(true);
            try {
                const res = await axios.get(`/api/v1/ai/conversations/${uuid}`);
                const data = res.data?.data;
                if (data) {
                    const loadedMessages = data.messages ?? [];
                    setActiveConversation(data);
                    setMessages(loadedMessages);
                    setConversationUsage(data.usage ?? null);
                    if (data.model) {
                        setSelectedModel(data.model);
                    }
                }
            } catch {
                toast.error('Unable to open this conversation.');
            } finally {
                setLoadingConversation(false);
            }
        },
        [isStreaming, stopStream]
    );

    const handleNewConversation = useCallback(() => {
        if (isStreaming) {
            stopStream();
        }
        setDocConversationUuid(null);
        setActiveConversation(null);
        setMessages([]);
        setConversationUsage(null);
        setSelectedModel(defaultModel);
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
                toast.success(`Variation ${edited.ordinal} saved.`);
                return res.data;
            } catch (err) {
                toast.error(err?.response?.data?.message || 'Unable to save variation.');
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
                refreshUserUsage();
                toast.success(`Variation ${variation.ordinal} refined.`);
                return res.data;
            } catch (err) {
                toast.error(err?.response?.data?.message || 'Unable to refine variation.');
                return null;
            } finally {
                setRefiningVariationId(null);
            }
        },
        [refreshUserUsage, syncVariationInMessages]
    );

    const handlePromoteVariation = useCallback(
        async (variation, contentTypeKey) => {
            if (!canManageContentCreator || promotingVariationId !== null) return;
            setPromotingVariationId(variation.id);
            try {
                await axios.post(`/api/v1/ai/content-creator/admin/variations/${variation.id}/promote`, {
                    category: contentTypeKey === 'brand_storytelling' ? 'brand_story' : 'brand_message',
                });
                toast.success('Added to Reference Examples as draft for review.');
            } catch (err) {
                toast.error(err?.response?.data?.message || 'Unable to suggest as reference.');
            } finally {
                setPromotingVariationId(null);
            }
        },
        [canManageContentCreator, promotingVariationId]
    );

    const handleInspectGenerationPrompt = useCallback(
        async (generationUuid) => {
            if (!canManageContentCreator || !generationUuid) return;
            setPromptDrawerOpen(true);
            setPromptLoading(true);
            setInspectedPrompt(null);
            try {
                const res = await axios.get(`/api/v1/ai/content-creator/admin/generations/${generationUuid}/prompt`);
                setInspectedPrompt(res.data);
            } catch (err) {
                toast.error(err?.response?.data?.message || 'Unable to load API prompt payload.');
                setPromptDrawerOpen(false);
            } finally {
                setPromptLoading(false);
            }
        },
        [canManageContentCreator]
    );

    const handleDeleteConversation = useCallback(
        async (conv) => {
            if (!window.confirm(`Delete "${conv.title || 'New conversation'}"?`)) {
                return;
            }

            try {
                await axios.delete(`/api/v1/ai/conversations/${conv.uuid}`);
                setConversations((prev) => prev.filter((item) => item.uuid !== conv.uuid));
                if (activeConversation?.uuid === conv.uuid) {
                    handleNewConversation();
                }
                toast.success('Conversation deleted.');
            } catch {
                toast.error('Failed to delete conversation.');
            }
        },
        [activeConversation?.uuid, handleNewConversation]
    );

    const streamTurn = useCallback(
        async ({ conversation, promptText, regenerate = false }) => {
            const tempAssistantId = `stream-${Date.now()}`;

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
                            prev ? { ...prev, title: meta.conversation_title, model: meta.model || prev.model } : prev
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
                        prev.map((m) =>
                            m.id === tempAssistantId && finalMsg
                                ? finalMsg
                                : m
                        )
                    );

                    if (payload.usage) {
                        setConversationUsage(payload.usage);
                    }

                    if (payload.conversation_title) {
                        setActiveConversation((prev) =>
                            prev ? { ...prev, title: payload.conversation_title } : prev
                        );
                        setConversations((prev) => {
                            const updated = prev.map((c) =>
                                c.uuid === conversation.uuid
                                    ? { ...c, title: payload.conversation_title, last_message_at: new Date().toISOString() }
                                    : c
                            );
                            return updated;
                        });
                    }

                    refreshUserUsage();
                },
                onError: (err) => {
                    const msg = err?.message || 'An error occurred while generating the response.';
                    setMessages((prev) =>
                        prev.map((m) =>
                            m.id === tempAssistantId
                                ? { ...m, status: 'failed', errorMessage: msg }
                                : m
                        )
                    );
                    toast.error(msg);
                    refreshUserUsage();
                },
                onAbort: () => {
                    setMessages((prev) =>
                        prev.map((m) =>
                            m.id === tempAssistantId
                                ? { ...m, status: 'cancelled' }
                                : m
                        )
                    );
                },
            });
        },
        [refreshUserUsage, selectedModel, startStream]
    );

    const handleSend = useCallback(
        async (overridePrompt = null) => {
            const text = (overridePrompt !== null ? overridePrompt : composerText).trim();
            if (!text || isBusy) return;

            if (overridePrompt === null) {
                setComposerText('');
            }

            if (mode === 'documents') {
                const tempId = `doc-stream-${Date.now()}`;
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
                    toast.error(msg);
                    setMessages((prev) =>
                        prev.map((m) =>
                            m.id === tempId
                                ? { ...m, status: 'failed', errorMessage: msg }
                                : m
                        )
                    );
                } finally {
                    setIsAskingDocs(false);
                }
                return;
            }

            if (mode === 'content_creator') {
                const tempUserId = `cc-user-${Date.now()}`;
                const tempAssistantId = `cc-stream-${Date.now()}`;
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
                            if (exists) {
                                return [conv, ...prev.filter((c) => c.uuid !== conv.uuid)];
                            }
                            return [conv, ...prev];
                        });
                    }

                    setMessages((prev) =>
                        prev.map((m) => {
                            if (m.id === tempUserId && savedUserMsg) return savedUserMsg;
                            if (m.id === tempAssistantId && savedAssistantMsg) return savedAssistantMsg;
                            return m;
                        })
                    );
                    setCreatorAdditionalContext('');
                    refreshUserUsage();
                } catch (err) {
                    const msg = err?.response?.data?.message || 'Content generation failed.';
                    toast.error(msg);
                    setMessages((prev) =>
                        prev.map((m) =>
                            m.id === tempAssistantId
                                ? { ...m, status: 'failed', errorMessage: msg }
                                : m
                        )
                    );
                    if (overridePrompt === null) {
                        setComposerText(text);
                    }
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
                    if (!targetConv) {
                        throw new Error('Missing conversation payload');
                    }
                    setActiveConversation(targetConv);
                    setConversationUsage(targetConv.usage ?? null);
                    setConversations((prev) => [targetConv, ...prev]);
                } catch {
                    toast.error('Failed to start a new conversation.');
                    if (overridePrompt === null) {
                        setComposerText(text);
                    }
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
            refreshUserUsage,
            selectedModel,
            streamTurn,
        ]
    );

    const handleRegenerate = useCallback(async () => {
        if (!activeConversation || isStreaming) return;
        await streamTurn({ conversation: activeConversation, promptText: null, regenerate: true });
    }, [activeConversation, isStreaming, streamTurn]);

    const handleMainAsideToggle = () => {
        window.dispatchEvent(new CustomEvent('toggle-main-aside'));
    };

    return (
        <div
            className="fixed inset-0 flex overflow-hidden bg-[#FAF8F5] dark:bg-slate-950 text-slate-900 dark:text-slate-100 lg:pl-[84px]"
        >
            <Head title="AI Assistant" />
            <Toaster position="top-right" />
            <AppAsideBar showMobileFloatingTrigger={false} />

            <ConversationSidebar
                conversations={conversations}
                activeUuid={activeConversation?.uuid ?? null}
                loading={loadingConvs}
                loadingMore={loadingMoreConvs}
                hasMore={hasMoreConvs}
                onSelect={loadConversation}
                onNewConversation={handleNewConversation}
                onDelete={handleDeleteConversation}
                onLoadMore={() => fetchConversations(convPage + 1, true)}
                mobileOpen={mobileHistoryOpen}
                onCloseMobile={() => setMobileHistoryOpen(false)}
            />

            <div className="flex flex-1 flex-col min-w-0 h-full">
                {/* Top Chat Header */}
                <header className="flex shrink-0 items-center justify-between gap-2 border-b border-stone-200/80 dark:border-slate-800 bg-[#FAF8F5]/95 dark:bg-slate-950/95 backdrop-blur px-3 sm:px-5 py-2.5">
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                        <button
                            type="button"
                            onClick={handleMainAsideToggle}
                            aria-label="Open workspace navigation"
                            className="inline-flex lg:hidden shrink-0 items-center justify-center rounded-lg p-2 text-slate-600 dark:text-slate-300 hover:bg-stone-200/60 dark:hover:bg-slate-800"
                        >
                            <Menu className="h-4 w-4" />
                        </button>
                        <button
                            type="button"
                            onClick={() => setMobileHistoryOpen(true)}
                            aria-label="Open conversation history"
                            className="inline-flex md:hidden shrink-0 items-center justify-center rounded-lg p-2 text-slate-600 dark:text-slate-300 hover:bg-stone-200/60 dark:hover:bg-slate-800"
                        >
                            <PanelLeft className="h-4 w-4" />
                        </button>

                        <div className="min-w-0 flex items-center gap-2">
                            {mode === 'documents' ? (
                                <BookOpen className="hidden sm:block h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                            ) : mode === 'content_creator' ? (
                                <WandSparkles className="hidden sm:block h-4 w-4 shrink-0 text-violet-600 dark:text-violet-400" />
                            ) : (
                                <Sparkles className="hidden sm:block h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
                            )}
                            <h1 className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                                {mode === 'documents'
                                    ? 'Ask Documents (Grounded RAG Q&A)'
                                    : mode === 'content_creator' ? 'Content Creator' : activeConversation?.title || 'New Conversation'}
                            </h1>
                        </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                        {mode === 'assistant' && models.length > 0 && (
                            <select
                                value={selectedModel}
                                onChange={(e) => setSelectedModel(e.target.value)}
                                disabled={isStreaming}
                                aria-label="Select AI model"
                                className="rounded-lg border border-stone-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 focus:border-blue-500 focus:ring-0 disabled:opacity-50"
                            >
                                {models.map((m) => (
                                    <option key={m.id} value={m.id}>
                                        {m.label}
                                    </option>
                                ))}
                            </select>
                        )}

                        <UsageBar
                            conversationUsage={conversationUsage}
                            userUsage={userUsage}
                            onRefreshUserUsage={refreshUserUsage}
                        />

                        <Link
                            href="/ai/meetings"
                            title="Meeting Recorder & AI Transcription"
                            className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-stone-100 dark:hover:bg-slate-800 transition-colors"
                        >
                            <Mic className="h-3.5 w-3.5 text-red-600 dark:text-red-400" />
                            <span className="hidden lg:inline">Meetings</span>
                        </Link>

                        {isAdmin && (
                            <Link
                                href="/ai/usage-dashboard"
                                title="AI Usage & Optimization Dashboard"
                                className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-stone-100 dark:hover:bg-slate-800 transition-colors"
                            >
                                <BarChart3 className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                                <span className="hidden lg:inline">Admin</span>
                            </Link>
                        )}
                        {canManageContentCreator && (
                            <Link href="/ai/content-creator/manage" title="Content Creator management" className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-stone-100 dark:hover:bg-slate-800 transition-colors">
                                <WandSparkles className="h-3.5 w-3.5 text-violet-600"/><span className="hidden lg:inline">Content Admin</span>
                            </Link>
                        )}
                    </div>
                </header>

                {/* Messages */}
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
                    onPromoteVariation={handlePromoteVariation}
                    promotingVariationId={promotingVariationId}
                    onInspectGenerationPrompt={handleInspectGenerationPrompt}
                />

                {/* Composer */}
                <ChatComposer
                    value={composerText}
                    onChange={setComposerText}
                    onSubmit={() => handleSend()}
                    onStop={stopStream}
                    isStreaming={isBusy}
                    disabled={loadingConversation}
                    maxLength={maxMessageLength}
                    mode={mode}
                    onModeChange={handleModeChange}
                    creatorCatalog={creatorCatalog}
                    creatorContentType={creatorContentType}
                    onCreatorContentTypeChange={setCreatorContentType}
                    creatorPlatform={creatorPlatform}
                    onCreatorPlatformChange={setCreatorPlatform}
                    creatorAdditionalContext={creatorAdditionalContext}
                    onCreatorAdditionalContextChange={setCreatorAdditionalContext}
                    canManageContentCreator={canManageContentCreator}
                />
            </div>

            <RightDrawer
                open={promptDrawerOpen}
                onClose={() => setPromptDrawerOpen(false)}
                title="API Prompt Request Inspector"
                description="Compare how the exact prompt is structured for OpenAI (instructions) and Gemini (systemInstruction)."
                maxWidth="max-w-3xl"
            >
                {promptLoading ? (
                    <div className="flex items-center gap-2 py-10 text-sm text-slate-500">
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Loading API prompt payloads...
                    </div>
                ) : inspectedPrompt ? (
                    <ProviderPromptViewer
                        system={inspectedPrompt.system}
                        user={inspectedPrompt.user}
                        provider={inspectedPrompt.provider}
                        model={inspectedPrompt.model}
                        providerPayloads={inspectedPrompt.provider_payloads}
                        meta={{
                            brand_knowledge_version: inspectedPrompt.brand_knowledge_version,
                            prompt_version: inspectedPrompt.prompt_version,
                        }}
                        providerBadgeLabel="Used"
                    />
                ) : (
                    <p className="text-sm text-slate-500">No prompt snapshot available for this generation.</p>
                )}
            </RightDrawer>
        </div>
    );
}

import React, { useCallback, useEffect, useState } from 'react';
import { Head, Link, usePage } from '@inertiajs/react';
import axios from 'axios';
import toast, { Toaster } from 'react-hot-toast';
import { BarChart3, BookOpen, Menu, PanelLeft, Sparkles } from 'lucide-react';
import AppAsideBar from '../../components/navigation/AppAsideBar';
import ConversationSidebar from '../../components/AI/ConversationSidebar';
import MessageList from '../../components/AI/MessageList';
import ChatComposer from '../../components/AI/ChatComposer';
import UsageBar from '../../components/AI/UsageBar';
import useAIStream from '../../Hooks/useAIStream';

export default function Index({
    models = [],
    defaultModel = 'gpt-4.1-mini',
    maxMessageLength = 12000,
    initialUsage = null,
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
        return new URLSearchParams(window.location.search).get('mode') === 'documents'
            ? 'documents'
            : 'assistant';
    });
    const [docConversationUuid, setDocConversationUuid] = useState(null);
    const [docMessages, setDocMessages] = useState([]);
    const [isAskingDocs, setIsAskingDocs] = useState(false);

    const { isStreaming, startStream, stopStream } = useAIStream();
    const isBusy = mode === 'documents' ? isAskingDocs : isStreaming;

    const handleModeChange = useCallback((nextMode) => {
        setMode(nextMode);
        if (typeof window !== 'undefined') {
            const url = new URL(window.location.href);
            if (nextMode === 'documents') {
                url.searchParams.set('mode', 'documents');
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

            if (mode !== 'assistant') {
                handleModeChange('assistant');
            }

            setLoadingConversation(true);
            try {
                const res = await axios.get(`/api/v1/ai/conversations/${uuid}`);
                const data = res.data?.data;
                if (data) {
                    setActiveConversation(data);
                    setMessages(data.messages ?? []);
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
        [handleModeChange, isStreaming, mode, stopStream]
    );

    const handleNewConversation = useCallback(() => {
        if (mode === 'documents') {
            setDocConversationUuid(null);
            setDocMessages([]);
            return;
        }
        if (isStreaming) {
            stopStream();
        }
        setActiveConversation(null);
        setMessages([]);
        setConversationUsage(null);
        setSelectedModel(defaultModel);
    }, [defaultModel, isStreaming, mode, stopStream]);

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
                setDocMessages((prev) => [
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
                    setDocMessages((prev) =>
                        prev.map((m) =>
                            m.id === tempId
                                ? {
                                      id: `doc-ans-${Date.now()}`,
                                      role: 'assistant',
                                      content: data?.answer || '',
                                      citations: data?.citations ?? [],
                                      insufficient: Boolean(data?.insufficient_evidence),
                                      status: 'completed',
                                  }
                                : m
                        )
                    );
                } catch (err) {
                    const msg = err?.response?.data?.message || 'Unable to answer right now.';
                    toast.error(msg);
                    setDocMessages((prev) =>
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
        [activeConversation, composerText, docConversationUuid, isBusy, mode, selectedModel, streamTurn]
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
                            ) : (
                                <Sparkles className="hidden sm:block h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
                            )}
                            <h1 className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                                {mode === 'documents'
                                    ? 'Ask Documents (Grounded RAG Q&A)'
                                    : activeConversation?.title || 'New Conversation'}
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
                    </div>
                </header>

                {/* Messages */}
                <MessageList
                    messages={mode === 'documents' ? docMessages : messages}
                    loadingConversation={mode === 'assistant' ? loadingConversation : false}
                    isStreaming={isBusy}
                    mode={mode}
                    onSelectStarter={(prompt) => handleSend(prompt)}
                    onRegenerate={mode === 'assistant' ? handleRegenerate : undefined}
                    onRetry={mode === 'assistant' ? handleRegenerate : undefined}
                />

                {/* Composer */}
                <ChatComposer
                    value={composerText}
                    onChange={setComposerText}
                    onSubmit={() => handleSend()}
                    onStop={stopStream}
                    isStreaming={isBusy}
                    disabled={mode === 'assistant' ? loadingConversation : false}
                    maxLength={maxMessageLength}
                    mode={mode}
                    onModeChange={handleModeChange}
                />
            </div>
        </div>
    );
}

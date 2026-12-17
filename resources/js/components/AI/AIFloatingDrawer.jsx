import React, { useCallback, useEffect, useState } from 'react';
import { router } from '@inertiajs/react';
import axios from 'axios';
import {
    History,
    Loader2,
    Maximize2,
    MessageSquare,
    Plus,
    Sparkles,
    Trash2,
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
    const isAuthenticated = Boolean(page?.props?.auth?.user);
    const models = aiConfig.models ?? [];
    const defaultModel = aiConfig.defaultModel ?? 'gemini-3.5-flash-lite';
    const maxMessageLength = aiConfig.maxMessageLength ?? 12000;

    const [conversations, setConversations] = useState([]);
    const [loadingConvs, setLoadingConvs] = useState(false);
    const [hasLoadedConvs, setHasLoadedConvs] = useState(false);

    const [activeConversation, setActiveConversation] = useState(null);
    const [messages, setMessages] = useState([]);
    const [loadingConversation, setLoadingConversation] = useState(false);

    const [selectedModel, setSelectedModel] = useState(defaultModel);
    const [composerText, setComposerText] = useState('');

    const { isStreaming, startStream, stopStream } = useAIStream();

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
        setActiveConversation(null);
        setMessages([]);
        setSelectedModel(defaultModel);
        setShowHistory(false);
    }, [defaultModel, isStreaming, stopStream]);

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
            if (!text || isStreaming) return;

            if (overridePrompt === null) {
                setComposerText('');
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
        [activeConversation, composerText, isStreaming, selectedModel, streamTurn]
    );

    const handleRegenerate = useCallback(async () => {
        if (!activeConversation || isStreaming) return;
        await streamTurn({ conversation: activeConversation, promptText: null, regenerate: true });
    }, [activeConversation, isStreaming, streamTurn]);

    // Hide on /ai full page or when unauthenticated/disabled
    const isOnAiPage = currentPath === '/ai' || currentPath.startsWith('/ai/');
    if (!isAuthenticated || !aiConfig.enabled || isOnAiPage) {
        return null;
    }

    return (
        <>
            {/* Floating Action Button (Bottom-Right Corner) */}
            {!open && (
                <button
                    type="button"
                    onClick={() => setOpen(true)}
                    title="Open STT AI Assistant"
                    aria-label="Open STT AI Assistant"
                    className="fixed bottom-6 right-6 z-[250] group flex h-13 w-13 items-center justify-center rounded-full bg-blue-600 text-white shadow-lg shadow-blue-600/30 hover:bg-blue-500 hover:scale-105 active:scale-95 transition-all p-3.5"
                >
                    <Sparkles className="h-6 w-6" />
                </button>
            )}

            {/* Backdrop */}
            <div
                onClick={() => setOpen(false)}
                className={`fixed inset-0 z-[260] bg-slate-950/35 backdrop-blur-[1px] transition-opacity duration-200 ${
                    open ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
                }`}
            />

            {/* Right Drawer */}
            <aside
                aria-label="STT AI Assistant Drawer"
                className={`fixed top-0 right-0 bottom-0 z-[270] flex w-full sm:w-[460px] max-w-[95vw] flex-col bg-[#FAF8F5] dark:bg-slate-950 text-slate-900 dark:text-slate-100 border-l border-stone-200 dark:border-slate-800 shadow-2xl transition-transform duration-200 ease-out ${
                    open ? 'translate-x-0' : 'translate-x-full pointer-events-none'
                }`}
            >
                {/* Drawer Header */}
                <div className="flex shrink-0 items-center justify-between gap-2 border-b border-stone-200/80 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 px-4 py-3">
                    <div className="flex items-center gap-2 min-w-0">
                        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-white">
                            <Sparkles className="h-4 w-4" />
                        </div>
                        <div className="min-w-0">
                            <h2 className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                                {activeConversation?.title || 'STT AI Assistant'}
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
                {models.length > 0 && (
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
                            isStreaming={isStreaming}
                            onSelectStarter={(prompt) => handleSend(prompt)}
                            onRegenerate={handleRegenerate}
                            onRetry={handleRegenerate}
                        />

                        <ChatComposer
                            value={composerText}
                            onChange={setComposerText}
                            onSubmit={() => handleSend()}
                            onStop={stopStream}
                            isStreaming={isStreaming}
                            disabled={loadingConversation}
                            maxLength={maxMessageLength}
                        />
                    </>
                )}
            </aside>
        </>
    );
}

import React, { useEffect, useRef } from 'react';
import { Loader2, Sparkles } from 'lucide-react';
import MessageBubble from './MessageBubble';

const STARTER_PROMPTS = [
    'Draft a concise weekly department progress update template.',
    'Summarize key best practices for handling customer escalations.',
    'Write a SQL query to group monthly sales totals by branch.',
    'Help me turn rough meeting notes into clear action items.',
];

export default function MessageList({
    messages,
    loadingConversation,
    isStreaming,
    onSelectStarter,
    onRegenerate,
    onRetry,
}) {
    const containerRef = useRef(null);
    const shouldAutoScrollRef = useRef(true);

    const handleScroll = () => {
        const el = containerRef.current;
        if (!el) return;
        const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
        shouldAutoScrollRef.current = distanceFromBottom < 120;
    };

    useEffect(() => {
        const el = containerRef.current;
        if (!el || !shouldAutoScrollRef.current) return;
        el.scrollTop = el.scrollHeight;
    }, [messages, isStreaming]);

    if (loadingConversation) {
        return (
            <div className="flex flex-1 items-center justify-center text-sm text-slate-400">
                <Loader2 className="h-5 w-5 animate-spin mr-2" />
                Loading conversation...
            </div>
        );
    }

    if (messages.length === 0) {
        return (
            <div className="flex flex-1 flex-col items-center justify-center px-4 py-10 overflow-y-auto">
                <div className="max-w-xl w-full text-center">
                    <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-600/10 dark:bg-blue-500/20 text-blue-600 dark:text-blue-400 border border-blue-200/60 dark:border-blue-500/30">
                        <Sparkles className="h-6 w-6" />
                    </div>
                    <h2 className="text-xl font-semibold text-slate-900 dark:text-white">
                        How can I help you today?
                    </h2>
                    <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
                        Ask questions, draft documents, brainstorm ideas, or analyze data with STT AI Assistant.
                    </p>

                    <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-left">
                        {STARTER_PROMPTS.map((prompt) => (
                            <button
                                key={prompt}
                                type="button"
                                onClick={() => onSelectStarter?.(prompt)}
                                className="rounded-xl border border-stone-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 px-3.5 py-3 text-xs sm:text-[13px] text-slate-700 dark:text-slate-200 hover:border-blue-300 dark:hover:border-blue-600/60 hover:bg-blue-50/40 dark:hover:bg-slate-800/80 transition-colors"
                            >
                                {prompt}
                            </button>
                        ))}
                    </div>
                </div>
            </div>
        );
    }

    const lastAssistantIndex = [...messages].reverse().findIndex((m) => m.role === 'assistant');
    const resolvedLastAssistantIdx =
        lastAssistantIndex === -1 ? -1 : messages.length - 1 - lastAssistantIndex;

    return (
        <div
            ref={containerRef}
            onScroll={handleScroll}
            className="flex-1 overflow-y-auto px-3 sm:px-6 py-5"
        >
            <div className="mx-auto max-w-3xl space-y-5">
                {messages.map((message, idx) => (
                    <MessageBubble
                        key={message.id ?? `temp-${idx}`}
                        message={message}
                        isLastAssistant={idx === resolvedLastAssistantIdx}
                        isStreaming={isStreaming}
                        onRegenerate={onRegenerate}
                        onRetry={onRetry}
                    />
                ))}
            </div>
        </div>
    );
}

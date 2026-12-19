import React, { useEffect, useRef } from 'react';
import { BookOpen, Loader2, Sparkles } from 'lucide-react';
import MessageBubble from './MessageBubble';

const STARTER_PROMPTS = [
    'Draft a concise weekly department progress update template.',
    'Summarize key best practices for handling customer escalations.',
    'Write a SQL query to group monthly sales totals by branch.',
    'Help me turn rough meeting notes into clear action items.',
];

const DOCUMENT_STARTER_PROMPTS = [
    'What is the procedure for branch transfer or code transfer reports?',
    'Summarize the key rules in our latest company SOP.',
    'What are the approval steps required for change requests?',
    'List important deadlines or responsibilities from our policy documents.',
];

export default function MessageList({
    messages,
    loadingConversation,
    isStreaming,
    mode = 'assistant',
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
        const isDocsMode = mode === 'documents';
        const prompts = isDocsMode ? DOCUMENT_STARTER_PROMPTS : STARTER_PROMPTS;

        return (
            <div className="flex flex-1 flex-col items-center justify-center px-4 py-10 overflow-y-auto">
                <div className="max-w-xl w-full text-center">
                    <div
                        className={`mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border ${
                            isDocsMode
                                ? 'bg-emerald-600/10 dark:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 border-emerald-200/60 dark:border-emerald-500/30'
                                : 'bg-blue-600/10 dark:bg-blue-500/20 text-blue-600 dark:text-blue-400 border-blue-200/60 dark:border-blue-500/30'
                        }`}
                    >
                        {isDocsMode ? <BookOpen className="h-6 w-6" /> : <Sparkles className="h-6 w-6" />}
                    </div>
                    <h2 className="text-xl font-semibold text-slate-900 dark:text-white">
                        {isDocsMode ? 'Ask anything about your company documents' : 'How can I help you today?'}
                    </h2>
                    <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
                        {isDocsMode
                            ? 'Grounded answers with verified source citations, version numbers, and page references.'
                            : 'Ask questions, draft documents, brainstorm ideas, or analyze data with STT AI Assistant.'}
                    </p>

                    <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-left">
                        {prompts.map((prompt) => (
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

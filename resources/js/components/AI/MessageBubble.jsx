import React, { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
    AlertCircle,
    Check,
    Copy,
    RefreshCw,
    Sparkles,
    User as UserIcon,
} from 'lucide-react';
import AnalysisReportCard from './AnalysisReportCard';

function CodeBlock({ inline, className, children, ...props }) {
    const [copied, setCopied] = useState(false);
    const match = /language-(\w+)/.exec(className || '');
    const codeText = String(children).replace(/\n$/, '');

    if (inline) {
        return (
            <code
                className="rounded bg-stone-100 dark:bg-slate-800 px-1.5 py-0.5 font-mono text-[0.85em] text-slate-800 dark:text-slate-200"
                {...props}
            >
                {children}
            </code>
        );
    }

    const handleCopyCode = async () => {
        try {
            await navigator.clipboard.writeText(codeText);
            setCopied(true);
            setTimeout(() => setCopied(false), 1800);
        } catch {
            // Clipboard unavailable
        }
    };

    return (
        <div className="my-3 overflow-hidden rounded-xl border border-stone-200 dark:border-slate-700 bg-slate-950 text-slate-100">
            <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900 px-3 py-1.5 text-[11px] text-slate-400">
                <span className="font-mono uppercase tracking-wider">
                    {match ? match[1] : 'code'}
                </span>
                <button
                    type="button"
                    onClick={handleCopyCode}
                    className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-slate-300 hover:bg-slate-800 hover:text-white transition-colors"
                >
                    {copied ? (
                        <>
                            <Check className="h-3.5 w-3.5 text-emerald-400" />
                            <span>Copied</span>
                        </>
                    ) : (
                        <>
                            <Copy className="h-3.5 w-3.5" />
                            <span>Copy</span>
                        </>
                    )}
                </button>
            </div>
            <pre className="overflow-x-auto p-3.5 text-xs leading-relaxed font-mono">
                <code className={className} {...props}>
                    {codeText}
                </code>
            </pre>
        </div>
    );
}

export default function MessageBubble({
    message,
    isLastAssistant,
    isStreaming,
    onRegenerate,
    onRetry,
}) {
    const [copied, setCopied] = useState(false);
    const isUser = message.role === 'user';
    const isFailed = message.status === 'failed';
    const isCancelled = message.status === 'cancelled';
    const isMessageStreaming = message.status === 'streaming';

    const handleCopyResponse = async () => {
        if (!message.content) return;
        try {
            await navigator.clipboard.writeText(message.content);
            setCopied(true);
            setTimeout(() => setCopied(false), 1800);
        } catch {
            // Ignore clipboard errors
        }
    };

    if (isUser) {
        return (
            <div className="flex justify-end gap-3">
                <div className="max-w-[85%] sm:max-w-[75%] rounded-2xl rounded-tr-sm bg-slate-900 dark:bg-blue-600 px-4 py-3 text-sm leading-relaxed text-white whitespace-pre-wrap break-words">
                    {message.content}
                </div>
                <div className="hidden sm:flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-stone-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                    <UserIcon className="h-4 w-4" />
                </div>
            </div>
        );
    }

    return (
        <div className="flex items-start gap-3">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-600/10 dark:bg-blue-500/20 text-blue-600 dark:text-blue-400 border border-blue-200/70 dark:border-blue-500/30">
                <Sparkles className="h-4 w-4" />
            </div>

            <div className="min-w-0 flex-1 max-w-[90%] sm:max-w-[82%]">
                <div className="rounded-2xl rounded-tl-sm border border-stone-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3 text-sm text-slate-800 dark:text-slate-100">
                    {isFailed ? (
                        <div className="flex items-start gap-2.5 text-rose-600 dark:text-rose-400">
                            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                            <div className="flex-1 text-sm">
                                <p>{message.errorMessage || 'Failed to generate a response.'}</p>
                                {onRetry && !isStreaming && (
                                    <button
                                        type="button"
                                        onClick={onRetry}
                                        className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-2.5 py-1 text-xs font-medium text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-900/40 transition-colors"
                                    >
                                        <RefreshCw className="h-3 w-3" />
                                        Retry
                                    </button>
                                )}
                            </div>
                        </div>
                    ) : message.content ? (
                        <div>
                            {message.metadata?.analysis_report && (
                                <AnalysisReportCard report={message.metadata.analysis_report} />
                            )}
                            <div className="prose prose-sm prose-slate dark:prose-invert max-w-none break-words prose-pre:p-0 prose-pre:bg-transparent prose-pre:my-0 prose-code:before:content-none prose-code:after:content-none">
                                <ReactMarkdown
                                    remarkPlugins={[remarkGfm]}
                                    components={{
                                        code: CodeBlock,
                                        a: ({ ...props }) => (
                                            <a
                                                {...props}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="text-blue-600 dark:text-blue-400 underline underline-offset-2"
                                            />
                                        ),
                                    }}
                                >
                                    {message.content}
                                </ReactMarkdown>
                                {isMessageStreaming && (
                                    <span className="inline-block h-4 w-1.5 ml-1 align-middle bg-blue-500 animate-pulse rounded-sm" />
                                )}
                            </div>
                            {Array.isArray(message.citations) && message.citations.length > 0 && (
                                <div className="mt-3 pt-2.5 border-t border-stone-200/80 dark:border-slate-800 space-y-1.5">
                                    <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                                        Verified Sources
                                    </div>
                                    {message.citations.map((cit, cIdx) => {
                                        const href = cit.word_document_uuid
                                            ? `/document-intelligence/docs/${cit.word_document_uuid}`
                                            : `/document-intelligence/${cit.document_uuid}`;
                                        return (
                                            <a
                                                key={`${cit.chunk_id ?? cIdx}-${cit.source_index ?? cIdx}`}
                                                href={href}
                                                className="block rounded-lg border border-stone-200 dark:border-slate-800 bg-stone-50/70 dark:bg-slate-950/60 px-3 py-2 hover:border-blue-400 transition-colors"
                                            >
                                                <div className="flex items-center justify-between gap-2 text-xs font-medium text-blue-700 dark:text-blue-400">
                                                    <span className="truncate">
                                                        [SOURCE {cit.source_index}] {cit.document_title}
                                                        {cit.version ? ` (v${cit.version})` : ''}
                                                    </span>
                                                    <span className="shrink-0 text-[10px] text-slate-400">
                                                        {cit.page_number ? `Page ${cit.page_number}` : ''}
                                                        {cit.section_title ? ` · ${cit.section_title}` : ''}
                                                    </span>
                                                </div>
                                                {cit.excerpt && (
                                                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2">
                                                        {cit.excerpt}
                                                    </p>
                                                )}
                                            </a>
                                        );
                                    })}
                                </div>
                            )}
                        </div>
                    ) : isMessageStreaming ? (
                        <div className="flex items-center gap-1.5 py-1 text-slate-400">
                            <span className="h-2 w-2 rounded-full bg-blue-500 animate-bounce [animation-delay:-0.2s]" />
                            <span className="h-2 w-2 rounded-full bg-blue-500 animate-bounce [animation-delay:-0.1s]" />
                            <span className="h-2 w-2 rounded-full bg-blue-500 animate-bounce" />
                        </div>
                    ) : null}

                    {isCancelled && (
                        <div className="mt-2 text-[11px] italic text-slate-400">
                            Generation stopped.
                        </div>
                    )}
                </div>

                {!isFailed && !isMessageStreaming && message.content && (
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 px-1 text-[11px] text-slate-400">
                        <button
                            type="button"
                            onClick={handleCopyResponse}
                            className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 hover:bg-stone-200/60 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200 transition-colors"
                        >
                            {copied ? (
                                <>
                                    <Check className="h-3 w-3 text-emerald-500" />
                                    <span className="text-emerald-600 dark:text-emerald-400">Copied</span>
                                </>
                            ) : (
                                <>
                                    <Copy className="h-3 w-3" />
                                    <span>Copy</span>
                                </>
                            )}
                        </button>

                        {isLastAssistant && !isStreaming && onRegenerate && (
                            <button
                                type="button"
                                onClick={onRegenerate}
                                className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 hover:bg-stone-200/60 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200 transition-colors"
                            >
                                <RefreshCw className="h-3 w-3" />
                                <span>Regenerate</span>
                            </button>
                        )}

                        {(message.input_tokens !== null && message.input_tokens !== undefined) && (
                            <span className="ml-auto text-[10px] text-slate-400">
                                {message.input_tokens.toLocaleString()} in · {(message.output_tokens ?? 0).toLocaleString()} out
                            </span>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
}

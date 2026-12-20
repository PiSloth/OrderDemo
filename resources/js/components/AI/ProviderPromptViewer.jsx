import React, { useEffect, useState } from 'react';
import { Check, Copy, FileText, Sparkles, Terminal } from 'lucide-react';
import toast from 'react-hot-toast';

const TABS = [
    {
        id: 'openai',
        label: 'OpenAI',
        keyHint: 'instructions',
        accentActive: 'bg-emerald-600 text-white border-emerald-600',
        accentBadge: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300',
        borderTone: 'border-emerald-200 dark:border-emerald-900/60',
        surfaceTone: 'bg-emerald-50/40 dark:bg-emerald-950/20',
        labelTone: 'text-emerald-800 dark:text-emerald-300',
        Icon: Terminal,
    },
    {
        id: 'gemini',
        label: 'Gemini',
        keyHint: 'systemInstruction',
        accentActive: 'bg-violet-700 text-white border-violet-700',
        accentBadge: 'bg-violet-100 text-violet-800 dark:bg-violet-950/60 dark:text-violet-300',
        borderTone: 'border-violet-200 dark:border-violet-900/60',
        surfaceTone: 'bg-violet-50/40 dark:bg-violet-950/20',
        labelTone: 'text-violet-800 dark:text-violet-300',
        Icon: Sparkles,
    },
    {
        id: 'plain',
        label: 'Plain',
        keyHint: 'System / User',
        accentActive: 'bg-slate-800 text-white border-slate-800 dark:bg-slate-200 dark:text-slate-900',
        accentBadge: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
        borderTone: 'border-slate-200 dark:border-slate-700',
        surfaceTone: 'bg-slate-50 dark:bg-slate-900/50',
        labelTone: 'text-slate-700 dark:text-slate-200',
        Icon: FileText,
    },
];

function jsonPretty(value) {
    return JSON.stringify(value, null, 2);
}

function CopyButton({ text, label = 'Copy JSON' }) {
    const [copied, setCopied] = useState(false);

    const handleCopy = async () => {
        try {
            await navigator.clipboard.writeText(text);
            setCopied(true);
            toast.success('Copied to clipboard.');
            setTimeout(() => setCopied(false), 1600);
        } catch {
            toast.error('Unable to copy to clipboard.');
        }
    };

    return (
        <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 transition-colors"
        >
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? 'Copied' : label}
        </button>
    );
}

function FieldCard({ title, hint, value, mono = true, borderTone, surfaceTone, labelTone }) {
    return (
        <section className={`overflow-hidden rounded-xl border ${borderTone}`}>
            <div className={`flex flex-wrap items-center justify-between gap-2 border-b px-3.5 py-2 ${borderTone} ${surfaceTone}`}>
                <span className={`font-mono text-xs font-semibold ${labelTone}`}>{title}</span>
                {hint && <span className="text-[11px] text-slate-500 dark:text-slate-400">{hint}</span>}
            </div>
            <pre
                className={`max-h-96 overflow-auto whitespace-pre-wrap break-words bg-white p-3.5 text-xs leading-relaxed text-slate-700 dark:bg-slate-950 dark:text-slate-200 ${
                    mono ? 'font-mono' : 'font-sans'
                }`}
            >
                {value}
            </pre>
        </section>
    );
}

export default function ProviderPromptViewer({
    system = '',
    user = '',
    provider = null,
    model = null,
    providerPayloads = null,
    meta = null,
    providerBadgeLabel = 'Active',
}) {
    const initialTab = provider === 'gemini' || provider === 'openai' ? provider : 'openai';
    const [activeTab, setActiveTab] = useState(initialTab);

    useEffect(() => {
        if (provider === 'gemini' || provider === 'openai') {
            setActiveTab(provider);
        }
    }, [provider]);

    const currentStyle = TABS.find((t) => t.id === activeTab) || TABS[0];
    const openaiPayload = providerPayloads?.openai ?? null;
    const geminiPayload = providerPayloads?.gemini ?? null;

    const fullPayloadText =
        activeTab === 'openai' && openaiPayload
            ? jsonPretty(openaiPayload)
            : activeTab === 'gemini' && geminiPayload
                ? jsonPretty(geminiPayload)
                : `=== SYSTEM ===\n${system || ''}\n\n=== USER ===\n${user || ''}`;

    return (
        <div className="space-y-4">
            {/* Meta summary bar */}
            {(provider || model || meta?.brand_knowledge_version || meta?.prompt_version) && (
                <div className="flex flex-wrap items-center gap-2 rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600 dark:bg-slate-800/70 dark:text-slate-300">
                    {provider && (
                        <span>
                            Provider: <strong className="uppercase">{provider}</strong>
                        </span>
                    )}
                    {model && (
                        <span>
                            · Model: <strong className="font-mono">{model}</strong>
                        </span>
                    )}
                    {meta?.brand_knowledge_version != null && (
                        <span>
                            · Brand: <strong>v{meta.brand_knowledge_version}</strong>
                        </span>
                    )}
                    {meta?.prompt_version != null && (
                        <span>
                            · Prompt: <strong>v{meta.prompt_version}</strong>
                        </span>
                    )}
                </div>
            )}

            {/* Provider Style Switcher */}
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="API Request Style">
                    {TABS.map((t) => {
                        const Icon = t.Icon;
                        const isActive = activeTab === t.id;
                        const isUsedProvider = provider && t.id === provider;

                        return (
                            <button
                                key={t.id}
                                type="button"
                                role="tab"
                                aria-selected={isActive}
                                onClick={() => setActiveTab(t.id)}
                                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                                    isActive
                                        ? t.accentActive
                                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
                                }`}
                            >
                                <Icon className="h-3.5 w-3.5" />
                                <span>{t.label}</span>
                                <span
                                    className={`font-mono text-[10px] ${
                                        isActive ? 'opacity-85' : 'text-slate-400'
                                    }`}
                                >
                                    ({t.keyHint})
                                </span>
                                {isUsedProvider && (
                                    <span
                                        className={`ml-0.5 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                                            isActive
                                                ? 'bg-white/20 text-white'
                                                : t.accentBadge
                                        }`}
                                    >
                                        {providerBadgeLabel}
                                    </span>
                                )}
                            </button>
                        );
                    })}
                </div>

                <CopyButton
                    text={fullPayloadText}
                    label={activeTab === 'plain' ? 'Copy Text' : 'Copy JSON'}
                />
            </div>

            {/* OpenAI Responses API style */}
            {activeTab === 'openai' && openaiPayload && (
                <div className="space-y-3.5">
                    <div className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2 text-xs ${currentStyle.borderTone} ${currentStyle.surfaceTone}`}>
                        <span className={`font-mono font-semibold ${currentStyle.labelTone}`}>
                            {openaiPayload.endpoint}
                        </span>
                        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600 dark:text-slate-300">
                            <span>model: <strong className="font-mono">{openaiPayload.model}</strong></span>
                            <span>temperature: <strong>{openaiPayload.temperature}</strong></span>
                            <span>max_output_tokens: <strong>{openaiPayload.max_output_tokens}</strong></span>
                        </div>
                    </div>

                    <FieldCard
                        title="instructions"
                        hint="OpenAI Responses API system prompt field"
                        value={openaiPayload.instructions || system || ''}
                        borderTone={currentStyle.borderTone}
                        surfaceTone={currentStyle.surfaceTone}
                        labelTone={currentStyle.labelTone}
                    />
                    <FieldCard
                        title="input"
                        hint="User message array"
                        value={jsonPretty(openaiPayload.input)}
                        borderTone={currentStyle.borderTone}
                        surfaceTone={currentStyle.surfaceTone}
                        labelTone={currentStyle.labelTone}
                    />
                    <FieldCard
                        title="text.format"
                        hint="Strict JSON Schema enforcement"
                        value={jsonPretty(openaiPayload.text)}
                        borderTone={currentStyle.borderTone}
                        surfaceTone={currentStyle.surfaceTone}
                        labelTone={currentStyle.labelTone}
                    />
                </div>
            )}

            {/* Gemini v1beta API style */}
            {activeTab === 'gemini' && geminiPayload && (
                <div className="space-y-3.5">
                    <div className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2 text-xs ${currentStyle.borderTone} ${currentStyle.surfaceTone}`}>
                        <span className={`font-mono font-semibold ${currentStyle.labelTone}`}>
                            {geminiPayload.endpoint}
                        </span>
                        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600 dark:text-slate-300">
                            <span>temperature: <strong>{geminiPayload.generationConfig?.temperature}</strong></span>
                            <span>maxOutputTokens: <strong>{geminiPayload.generationConfig?.maxOutputTokens}</strong></span>
                            <span>mime: <strong className="font-mono">{geminiPayload.generationConfig?.responseMimeType}</strong></span>
                        </div>
                    </div>

                    <FieldCard
                        title="systemInstruction"
                        hint="Gemini v1beta system prompt object"
                        value={jsonPretty(geminiPayload.systemInstruction)}
                        borderTone={currentStyle.borderTone}
                        surfaceTone={currentStyle.surfaceTone}
                        labelTone={currentStyle.labelTone}
                    />
                    <FieldCard
                        title="contents"
                        hint="Gemini user role parts array"
                        value={jsonPretty(geminiPayload.contents)}
                        borderTone={currentStyle.borderTone}
                        surfaceTone={currentStyle.surfaceTone}
                        labelTone={currentStyle.labelTone}
                    />
                    <FieldCard
                        title="generationConfig"
                        hint="Includes normalized responseSchema (nullable: true)"
                        value={jsonPretty(geminiPayload.generationConfig)}
                        borderTone={currentStyle.borderTone}
                        surfaceTone={currentStyle.surfaceTone}
                        labelTone={currentStyle.labelTone}
                    />
                </div>
            )}

            {/* Plain System / User view */}
            {(activeTab === 'plain' || (activeTab === 'openai' && !openaiPayload) || (activeTab === 'gemini' && !geminiPayload)) && (
                <div className="space-y-3.5">
                    <FieldCard
                        title="System instructions"
                        hint="Vendor-agnostic system rules"
                        value={system || ''}
                        borderTone="border-slate-200 dark:border-slate-700"
                        surfaceTone="bg-slate-50 dark:bg-slate-900/50"
                        labelTone="text-slate-800 dark:text-slate-100"
                    />
                    <FieldCard
                        title="User message & context"
                        hint="Brand knowledge, references, brief, and context"
                        value={user || ''}
                        borderTone="border-slate-200 dark:border-slate-700"
                        surfaceTone="bg-slate-50 dark:bg-slate-900/50"
                        labelTone="text-slate-800 dark:text-slate-100"
                    />
                </div>
            )}
        </div>
    );
}

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Head, Link } from '@inertiajs/react';
import axios from 'axios';
import toast, { Toaster } from 'react-hot-toast';
import {
    AlertCircle,
    ArrowLeft,
    BookMarked,
    CheckCircle2,
    Eye,
    Info,
    Loader2,
    Play,
    RotateCcw,
    Save,
    Send,
    Sparkles,
    Trash2,
    WandSparkles,
} from 'lucide-react';
import AppAsideBar from '../../../components/navigation/AppAsideBar';
import RightDrawer from '../../../components/UI/RightDrawer';
import ProviderPromptViewer from '../../../components/AI/ProviderPromptViewer';

const BRAND_SECTIONS = [
    {
        id: 'identity',
        title: 'Identity',
        fields: [
            { key: 'brand_name', label: 'Brand name', placeholder: 'Enter your official brand name...' },
            { key: 'brand_name_spelling', label: 'Official Burmese & English spelling', placeholder: 'e.g. STT Gold & Jewelry / အက်စ်တီတီ ရွှေဆိုင်...' },
            { key: 'tagline', label: 'Tagline', placeholder: 'Short official brand tagline or slogan...' },
            { key: 'identity', label: 'Brand identity', placeholder: 'Describe who the brand is, its heritage, and core identity...' },
            { key: 'positioning', label: 'Brand positioning', placeholder: 'Describe how the brand is positioned in the market...' },
            { key: 'personality', label: 'Brand personality', placeholder: 'Describe the human traits and character of the brand...' },
        ],
    },
    {
        id: 'facts_story',
        title: 'Facts & Story',
        fields: [
            { key: 'brand_story', label: 'Brand story', placeholder: 'Origin or founder story written by the brand owner...' },
            { key: 'mission', label: 'Mission', placeholder: 'What the brand strives to deliver every day...' },
            { key: 'vision', label: 'Vision', placeholder: 'The long-term future the brand is working toward...' },
            { key: 'brand_promise', label: 'Brand promise', placeholder: 'One-sentence promise to customers...' },
            {
                key: 'fact_bank',
                label: 'Fact bank',
                list: true,
                helper: 'Only verified facts. The AI will not claim anything outside this list.',
                placeholder: 'Founding year, milestones, branch locations, years in business, real certifications/awards (one per line)...',
            },
            { key: 'differentiators', label: 'Differentiators', list: true, placeholder: 'Supportable reasons why customers choose us (one per line)...' },
        ],
    },
    {
        id: 'voice_style',
        title: 'Voice & Burmese Style',
        fields: [
            { key: 'voice_tone', label: 'Brand voice and tone', placeholder: 'Describe how the brand speaks to customers (warm, refined, respectful, etc.)...' },
            { key: 'values', label: 'Brand values', list: true, placeholder: 'Write one brand value per line...' },
            { key: 'language_register', label: 'Burmese language register', placeholder: 'Formality level, pronouns (e.g. ကျွန်ုပ်တို့ vs ကျွန်တော်တို့), how to address customers...' },
            { key: 'english_mixing', label: 'English mixing policy', placeholder: 'Whether and how much English may be mixed into Burmese posts...' },
            { key: 'emoji_hashtag_policy', label: 'Emoji & hashtag policy', placeholder: 'Emoji guidelines and standard brand hashtags...' },
            { key: 'preferred_terms', label: 'Preferred terminology', list: true, placeholder: 'Write one preferred phrase or term per line...' },
            { key: 'approved_messages', label: 'Approved brand messages', list: true, placeholder: 'Write one approved brand message per line...' },
        ],
    },
    {
        id: 'audience_culture',
        title: 'Audience & Culture',
        fields: [
            { key: 'target_audience', label: 'Target audience', placeholder: 'Describe your primary audience and customer segments...' },
            { key: 'cultural_considerations', label: 'Local cultural considerations', placeholder: 'Describe Myanmar cultural nuances, politeness levels, and local sensitivities...' },
            { key: 'cultural_calendar', label: 'Cultural calendar', list: true, placeholder: 'Festivals/occasions and how the brand speaks during them (e.g. Thingyan, Thadingyut, Tazaungdaing — one per line)...' },
        ],
    },
    {
        id: 'platform_tone',
        title: 'Platform Tone',
        isPlatformTone: true,
        fields: [],
    },
    {
        id: 'rules',
        title: 'Rules & Restrictions',
        fields: [
            { key: 'mandatory_rules', label: 'Mandatory communication rules', list: true, placeholder: 'Write one mandatory rule per line...' },
            { key: 'restricted_terms', label: 'Restricted terminology', list: true, placeholder: 'Write one restricted or forbidden term per line...' },
            { key: 'sensitive_topics', label: 'Sensitive topics', list: true, placeholder: 'Topics the brand must never touch (e.g. politics, religion — one per line)...' },
            { key: 'cta_rules', label: 'CTA & contact rules', placeholder: 'Allowed calls-to-action, page name, or contact details to use...' },
        ],
    },
];

const BRAND_FIELDS = BRAND_SECTIONS.flatMap((section) => section.fields);

const LIST_FIELD_KEYS = new Set(BRAND_FIELDS.filter((f) => f.list).map((f) => f.key));

const PROMPT_FIELDS = [
    { key: 'core', label: 'Core system rules', placeholder: 'Define foundational system behavior and factual guardrails...' },
    { key: 'burmese', label: 'Burmese language guidance', placeholder: 'Define natural Myanmar Burmese writing rules and Unicode expectations...' },
    { key: 'platform', label: 'Platform adaptation rules', placeholder: 'Define how length, formatting, and tone adapt per platform...' },
    { key: 'output', label: 'Structured JSON output format', placeholder: 'Define the required JSON schema for three variations...' },
    { key: 'quality', label: 'Quality & fact-checking criteria', placeholder: 'Define final quality checks before output...' },
];

const CONTENT_TYPES = [
    { key: 'brand_storytelling', label: 'Brand storytelling' },
    { key: 'brand_awareness', label: 'Brand awareness' },
    { key: 'brand_introduction', label: 'Brand introduction' },
    { key: 'brand_values', label: 'Brand values communication' },
    { key: 'brand_trust', label: 'Brand trust and credibility' },
    { key: 'corporate_positioning', label: 'Corporate image and positioning' },
    { key: 'brand_campaign', label: 'Brand campaign communication' },
];

const PLATFORMS = [
    { key: 'facebook', label: 'Facebook' },
    { key: 'instagram', label: 'Instagram' },
    { key: 'linkedin', label: 'LinkedIn' },
    { key: 'website', label: 'Website' },
    { key: 'other', label: 'Other' },
];

const REFERENCE_CATEGORIES = [
    { key: 'brand_voice', label: 'Brand voice' },
    { key: 'brand_story', label: 'Brand story' },
    { key: 'brand_message', label: 'Brand message' },
    { key: 'product_specification', label: 'Product specification (excluded from brand generation)' },
    { key: 'promotion_offer', label: 'Promotion offer (excluded from brand generation)' },
];

const TAB_META = {
    brand: {
        title: 'Brand Knowledge',
        subtitle: 'Official brand facts, voice, values, and communication guardrails used to ground every generated post.',
    },
    prompts: {
        title: 'Prompt Studio',
        subtitle: 'System instructions, Burmese writing guidance, and content-type directives assembled for the AI.',
    },
    references: {
        title: 'Reference Examples',
        subtitle: 'Approved brand writing samples used as style inspiration during content generation.',
    },
};

const DEFAULT_PROMPTS = {
    core: 'You create accurate brand marketing content. Follow the approved brand knowledge. Never invent claims.',
    burmese: 'Write natural Burmese directly. Do not translate English marketing copy literally. Preserve Unicode.',
    content_types: {
        brand_storytelling: 'Tell the brand story using approved facts.',
        brand_awareness: 'Build brand recognition using approved facts.',
        brand_introduction: 'Introduce the brand clearly.',
        brand_values: 'Communicate approved values.',
        brand_trust: 'Build trust without unsupported proof.',
        corporate_positioning: 'Communicate approved positioning.',
        brand_campaign: 'Create brand campaign communication without inventing offers.',
    },
    platform: 'Adapt to the selected platform.',
    output: 'Return JSON with exactly three distinct variations, each with headline and body.',
    quality: 'Check naturalness, cultural appropriateness, clarity and factual support.',
};

function brandToFormText(data = {}) {
    const out = {};
    for (const field of BRAND_FIELDS) {
        const val = data?.[field.key];
        if (field.list) {
            out[field.key] = Array.isArray(val) ? val.join('\n') : (val || '');
        } else {
            out[field.key] = typeof val === 'string' ? val : (val ?? '');
        }
    }
    const toneObj = data?.platform_tone && typeof data.platform_tone === 'object' ? data.platform_tone : {};
    out.platform_tone = {};
    for (const p of PLATFORMS) {
        out.platform_tone[p.key] = typeof toneObj[p.key] === 'string' ? toneObj[p.key] : '';
    }
    return out;
}

function formTextToBrandPayload(textState = {}) {
    const out = {};
    for (const field of BRAND_FIELDS) {
        const raw = textState[field.key] ?? '';
        if (LIST_FIELD_KEYS.has(field.key)) {
            out[field.key] = String(raw)
                .split('\n')
                .map((line) => line.trim())
                .filter(Boolean);
        } else {
            out[field.key] = String(raw).trim();
        }
    }
    const toneState = textState.platform_tone || {};
    out.platform_tone = {};
    for (const p of PLATFORMS) {
        out.platform_tone[p.key] = String(toneState[p.key] ?? '').trim();
    }
    return out;
}

function countBrandCompleteness(textState = {}) {
    let filled = 0;
    const total = BRAND_FIELDS.length + 1; // +1 for platform_tone
    for (const field of BRAND_FIELDS) {
        if (String(textState[field.key] ?? '').trim() !== '') {
            filled += 1;
        }
    }
    const toneState = textState.platform_tone || {};
    if (PLATFORMS.some((p) => String(toneState[p.key] ?? '').trim() !== '')) {
        filled += 1;
    }
    return { filled, total };
}

function formatDateTime(value) {
    if (!value) return '';
    try {
        return new Date(value).toLocaleString(undefined, {
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
        });
    } catch {
        return '';
    }
}

/**
 * Borderless auto-expanding paragraph textarea styled like an A4 writing sheet.
 */
function PaperParagraphInput({ value, onChange, placeholder, minRows = 2, required = false, maxLength }) {
    const ref = useRef(null);

    useLayoutEffect(() => {
        const el = ref.current;
        if (!el) return;
        el.style.height = 'auto';
        el.style.height = `${el.scrollHeight}px`;
    }, [value]);

    return (
        <textarea
            ref={ref}
            rows={minRows}
            required={required}
            maxLength={maxLength}
            value={value}
            onChange={onChange}
            placeholder={placeholder}
            className="block w-full resize-none overflow-hidden border-0 bg-transparent p-0 text-[15px] leading-7 text-slate-700 placeholder:text-stone-300 focus:border-0 focus:outline-none focus:ring-0 dark:text-slate-200 dark:placeholder:text-slate-600"
        />
    );
}

function SheetSection({ title, hint, helper, children }) {
    return (
        <section className="group py-4">
            <div className="mb-1 flex items-baseline justify-between gap-3">
                <h3 className="text-[15px] font-semibold tracking-tight text-slate-900 transition-colors group-focus-within:text-violet-700 dark:text-slate-100 dark:group-focus-within:text-violet-300">
                    {title}
                </h3>
                {hint && (
                    <span className="shrink-0 text-[11px] font-normal text-stone-400 dark:text-slate-500">
                        {hint}
                    </span>
                )}
            </div>
            {helper && (
                <p className="mb-1.5 text-xs text-stone-500 dark:text-slate-400">
                    {helper}
                </p>
            )}
            {children}
        </section>
    );
}

export default function Manager() {
    const [tab, setTab] = useState('brand');
    const [loading, setLoading] = useState(true);

    const [brandText, setBrandText] = useState(() => brandToFormText({}));
    const [brandDraft, setBrandDraft] = useState({});
    const [selectedBrandVersion, setSelectedBrandVersion] = useState('draft');
    const [brandDirty, setBrandDirty] = useState(false);

    const [prompts, setPrompts] = useState(DEFAULT_PROMPTS);
    const [promptsDirty, setPromptsDirty] = useState(false);

    const [publishedMeta, setPublishedMeta] = useState({
        brand: { version: null, versionId: null },
        prompts: { version: null, versionId: null },
    });
    const [versions, setVersions] = useState({ brand: [], prompts: [] });

    const [refs, setRefs] = useState([]);
    const [refForm, setRefForm] = useState({
        title: '',
        category: 'brand_voice',
        language: 'my',
        platform: '',
        content: '',
    });

    const [saving, setSaving] = useState(false);
    const [publishing, setPublishing] = useState(false);
    const [submittingRef, setSubmittingRef] = useState(false);

    // Prompt preview / test studio state
    const [availableModels, setAvailableModels] = useState([]);
    const [activeProvider, setActiveProvider] = useState(null);
    const [testInput, setTestInput] = useState({
        content_type: 'brand_storytelling',
        platform: 'facebook',
        brief: '',
        include_references: true,
        model: '',
    });
    const [previewing, setPreviewing] = useState(false);
    const [testing, setTesting] = useState(false);
    const [previewResult, setPreviewResult] = useState(null);
    const [previewOpen, setPreviewOpen] = useState(false);
    const [testResult, setTestResult] = useState(null);

    const base = '/api/v1/ai/content-creator/admin';

    const load = async () => {
        setLoading(true);
        try {
            const [b, p, r] = await Promise.all([
                axios.get(`${base}/brand`),
                axios.get(`${base}/prompts`),
                axios.get(`${base}/references`),
            ]);
            const draftData = b.data.draft || {};
            const brandVersions = b.data.versions || [];
            const activeVersionId = b.data.published_version_id ?? null;
            const activeVersionObj = activeVersionId
                ? brandVersions.find((v) => v.id === activeVersionId)
                : null;

            setBrandDraft(draftData);
            if (activeVersionObj) {
                setSelectedBrandVersion(String(activeVersionObj.id));
                setBrandText(brandToFormText(activeVersionObj.data || b.data.published_data || {}));
            } else {
                setSelectedBrandVersion('draft');
                setBrandText(brandToFormText(draftData));
            }
            setBrandDirty(false);
            setPrompts(p.data.draft || DEFAULT_PROMPTS);
            setPromptsDirty(false);
            setAvailableModels(Array.isArray(p.data.available_models) ? p.data.available_models : []);
            setActiveProvider(p.data.active_provider ?? null);
            if (p.data.default_creator_model) {
                setTestInput((prev) => (prev.model ? prev : { ...prev, model: p.data.default_creator_model }));
            }
            setPublishedMeta({
                brand: {
                    version: b.data.published_version ?? null,
                    versionId: activeVersionId,
                },
                prompts: {
                    version: p.data.published_version ?? null,
                    versionId: p.data.published_version_id ?? null,
                },
            });
            setVersions({
                brand: brandVersions,
                prompts: p.data.versions || [],
            });
            setRefs(r.data.data || []);
        } catch (e) {
            toast.error(e.response?.data?.message || 'Could not load Content Creator settings.');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        load();
    }, []);

    const selectBrandVersion = (value) => {
        if (brandDirty && !window.confirm('You have unsaved edits. Switch version and discard them?')) {
            return;
        }
        setSelectedBrandVersion(value);
        if (value === 'draft') {
            setBrandText(brandToFormText(brandDraft));
        } else {
            const found = versions.brand.find((v) => String(v.id) === String(value));
            setBrandText(brandToFormText(found?.data || {}));
        }
        setBrandDirty(false);
    };

    const saveDraft = async (targetTab = tab, silent = false) => {
        setSaving(true);
        try {
            if (targetTab === 'brand') {
                const payload = formTextToBrandPayload(brandText);
                const res = await axios.put(`${base}/brand/draft`, { data: payload });
                const savedDraft = res.data.draft || payload;
                setBrandDraft(savedDraft);
                setBrandText(brandToFormText(savedDraft));
                setSelectedBrandVersion('draft');
                setBrandDirty(false);
            } else if (targetTab === 'prompts') {
                const res = await axios.put(`${base}/prompts/draft`, { components: prompts });
                setPrompts(res.data.draft || prompts);
                setPromptsDirty(false);
            }
            if (!silent) toast.success('Draft saved.');
            return true;
        } catch (e) {
            toast.error(e.response?.data?.message || 'Draft save failed.');
            return false;
        } finally {
            setSaving(false);
        }
    };

    const saveAndPublish = async () => {
        setPublishing(true);
        try {
            const isDirty = tab === 'brand' ? brandDirty : promptsDirty;
            if (isDirty) {
                const ok = await saveDraft(tab, true);
                if (!ok) return;
            }
            const res = await axios.post(`${base}/${tab}/publish`);
            toast.success(`Published version v${res.data.version}.`);
            await load();
        } catch (e) {
            toast.error(e.response?.data?.message || 'Publish failed.');
        } finally {
            setPublishing(false);
        }
    };

    const restoreVersion = async (targetTab, versionObj) => {
        try {
            const res = await axios.post(`${base}/${targetTab}/versions/${versionObj.id}/restore`);
            if (targetTab === 'brand') {
                const restored = res.data.draft || {};
                setBrandDraft(restored);
                setBrandText(brandToFormText(restored));
                setSelectedBrandVersion('draft');
                setBrandDirty(false);
            } else {
                setPrompts(res.data.draft || DEFAULT_PROMPTS);
                setPromptsDirty(false);
            }
            toast.success(`Restored v${versionObj.version} into draft. Click Publish to make it live.`);
        } catch (e) {
            toast.error(e.response?.data?.message || 'Unable to restore version.');
        }
    };

    const runPreview = async () => {
        if (!testInput.brief.trim()) {
            toast.error('Enter a sample brief first.');
            return;
        }
        if (brandDirty) await saveDraft('brand', true);
        if (promptsDirty) await saveDraft('prompts', true);

        setPreviewing(true);
        try {
            const res = await axios.post(`${base}/prompts/preview`, testInput);
            setPreviewResult(res.data);
            setPreviewOpen(true);
        } catch (e) {
            toast.error(e.response?.data?.message || 'Preview failed.');
        } finally {
            setPreviewing(false);
        }
    };

    const runTest = async () => {
        if (!testInput.brief.trim()) {
            toast.error('Enter a sample brief first.');
            return;
        }
        if (brandDirty) await saveDraft('brand', true);
        if (promptsDirty) await saveDraft('prompts', true);

        setTesting(true);
        setTestResult(null);
        try {
            const res = await axios.post(`${base}/prompts/test`, testInput);
            setTestResult(res.data);
            toast.success('Draft prompt test completed.');
        } catch (e) {
            toast.error(e.response?.data?.message || 'Prompt test failed.');
        } finally {
            setTesting(false);
        }
    };

    const addReference = async (e) => {
        e.preventDefault();
        if (!refForm.title.trim() || !refForm.content.trim()) return;
        setSubmittingRef(true);
        try {
            await axios.post(`${base}/references`, refForm);
            setRefForm({ title: '', category: 'brand_voice', language: 'my', platform: '', content: '' });
            toast.success('Reference saved for review.');
            await load();
        } catch (err) {
            toast.error(err.response?.data?.message || 'Reference save failed.');
        } finally {
            setSubmittingRef(false);
        }
    };

    const toggleApproveRef = async (item) => {
        try {
            const endpoint = item.approved ? 'unapprove' : 'approve';
            await axios.post(`${base}/references/${item.id}/${endpoint}`);
            toast.success(item.approved ? 'Reference moved to draft.' : 'Reference approved.');
            await load();
        } catch (err) {
            toast.error(err.response?.data?.message || 'Unable to update reference.');
        }
    };

    const deleteRef = async (item) => {
        if (!window.confirm(`Delete reference "${item.title}"?`)) return;
        try {
            await axios.delete(`${base}/references/${item.id}`);
            toast.success('Reference deleted.');
            await load();
        } catch (err) {
            toast.error(err.response?.data?.message || 'Unable to delete reference.');
        }
    };

    const currentMeta = TAB_META[tab];
    const activeDirty = tab === 'brand' ? brandDirty : tab === 'prompts' ? promptsDirty : false;
    const brandCompleteness = countBrandCompleteness(brandText);

    const tocSteps = [
        {
            id: 'brand',
            step: '01',
            label: 'Brand Knowledge',
            meta: publishedMeta.brand.version ? `v${publishedMeta.brand.version} live` : 'Unpublished',
            live: Boolean(publishedMeta.brand.version),
            dirty: brandDirty,
        },
        {
            id: 'prompts',
            step: '02',
            label: 'Prompt Studio',
            meta: publishedMeta.prompts.version ? `v${publishedMeta.prompts.version} live` : 'Unpublished',
            live: Boolean(publishedMeta.prompts.version),
            dirty: promptsDirty,
        },
        {
            id: 'references',
            step: '03',
            label: 'Reference Examples',
            meta: `${refs.length} ${refs.length === 1 ? 'example' : 'examples'}`,
            live: refs.some((r) => r.approved),
            dirty: false,
        },
    ];

    return (
        <div className="flex min-h-screen bg-[#F5F1E6] text-slate-900 dark:bg-slate-950 dark:text-slate-100 lg:pl-[84px]">
            <Head title={`${currentMeta.title} — Content Creator Management`} />
            <Toaster position="top-right" />
            <AppAsideBar showMobileFloatingTrigger={false} />

            <div className="flex flex-1 flex-col min-w-0">
                {/* Sticky Top Toolbar */}
                <header className="sticky top-0 z-10 border-b border-[#E6DFCE] bg-[#FAF7EF]/95 px-3 py-2.5 backdrop-blur dark:border-slate-800 dark:bg-slate-900/90 sm:px-4 lg:px-5">
                    <div className="mx-auto flex w-full max-w-[1600px] flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5">
                            <div className="rounded-lg bg-violet-100 p-1.5 text-violet-700 dark:bg-violet-950/60 dark:text-violet-300">
                                <WandSparkles className="h-4 w-4" />
                            </div>
                            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
                                <span className="font-semibold text-slate-900 dark:text-white">
                                    Content Creator Management
                                </span>
                                {activeDirty && (
                                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                                        Unsaved changes
                                    </span>
                                )}
                            </div>
                        </div>

                        <Link
                            href="/ai?mode=content_creator"
                            className="inline-flex items-center gap-1.5 rounded-lg border border-[#DDD5C3] bg-[#FFFDF8] px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-[#F5F1E6] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                        >
                            <ArrowLeft className="h-3.5 w-3.5" />
                            Back
                        </Link>
                    </div>
                </header>

                {/* Main 3-Column Workspace: Left TOC + Center A4 Ivory Paper + Right Actions & Version History */}
                <main className="mx-auto flex w-full max-w-[1520px] flex-col gap-5 px-3 py-6 sm:px-4 lg:flex-row lg:items-start lg:justify-between lg:gap-4 lg:px-5 xl:gap-6">
                    {/* Left Table of Contents (Outside Paper) */}
                    <aside className="w-full shrink-0 lg:sticky lg:top-16 lg:w-44 xl:w-48">
                        <div className="mb-3 px-2 text-[11px] font-semibold uppercase tracking-widest text-stone-500 dark:text-slate-400">
                            Table of Contents
                        </div>
                        <nav aria-label="Content Creator Steps" className="relative">
                            {/* Subtle vertical connecting line */}
                            <div
                                aria-hidden="true"
                                className="absolute bottom-5 left-[19px] top-5 w-px bg-[#DFD8C6] dark:bg-slate-800"
                            />
                            <ol className="space-y-1.5">
                                {tocSteps.map((item) => {
                                    const isActive = tab === item.id;
                                    return (
                                        <li key={item.id}>
                                            <button
                                                type="button"
                                                onClick={() => setTab(item.id)}
                                                className={`group relative flex w-full items-start gap-3 rounded-xl px-2 py-2.5 text-left transition-colors ${
                                                    isActive
                                                        ? 'bg-[#ECE6D6]/80 text-slate-900 dark:bg-slate-900 dark:text-white'
                                                        : 'text-slate-600 hover:bg-[#EDE7D9]/50 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-900/60 dark:hover:text-slate-200'
                                                }`}
                                            >
                                                <span
                                                    className={`relative z-10 mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold transition-colors ${
                                                        isActive
                                                            ? 'bg-violet-700 text-white shadow-sm'
                                                            : 'border border-[#D8D0BE] bg-[#FAF7EF] text-stone-500 group-hover:border-violet-400 group-hover:text-violet-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400'
                                                    }`}
                                                >
                                                    {item.step}
                                                </span>
                                                <span className="min-w-0 flex-1">
                                                    <span className="flex items-center gap-1.5 text-sm font-medium leading-snug">
                                                        <span className="truncate">{item.label}</span>
                                                        {item.dirty && (
                                                            <span
                                                                className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500"
                                                                title="Unsaved draft changes"
                                                            />
                                                        )}
                                                    </span>
                                                    <span
                                                        className={`mt-0.5 block text-[11px] ${
                                                            item.live
                                                                ? 'text-emerald-700 dark:text-emerald-400'
                                                                : 'text-stone-500 dark:text-slate-500'
                                                        }`}
                                                    >
                                                        {item.meta}
                                                    </span>
                                                </span>
                                            </button>
                                        </li>
                                    );
                                })}
                            </ol>
                        </nav>
                    </aside>

                    {/* Center A4 Ivory Writing Sheet (Auto Height) */}
                    <article className="h-auto min-w-0 w-full max-w-[900px] flex-1 rounded-sm bg-[#FFFDF7] px-6 py-8 shadow-sm ring-1 ring-[#E6DFCE] dark:bg-slate-900 dark:ring-slate-800 sm:px-10 sm:py-10 xl:px-14 xl:py-12">
                        {/* Sheet Page Title */}
                        <header className="mb-8 border-b border-[#EAE3D2] pb-6 dark:border-slate-800">
                            <div className="flex flex-wrap items-start justify-between gap-4">
                                <div>
                                    <p className="text-[11px] font-semibold uppercase tracking-widest text-violet-600 dark:text-violet-400">
                                        Content Creator · Management Sheet
                                    </p>
                                    <h1 className="mt-1.5 text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
                                        {currentMeta.title}
                                    </h1>
                                </div>

                                {tab === 'brand' && !loading && (
                                    <div className="flex flex-wrap items-center gap-3">
                                        <span className="rounded-full bg-[#F1ECE0] px-2.5 py-1 text-[11px] font-medium text-stone-600 dark:bg-slate-800 dark:text-slate-300">
                                            {brandCompleteness.filled} / {brandCompleteness.total} fields filled
                                        </span>
                                        <label className="flex items-center gap-2 text-xs text-stone-500 dark:text-slate-400">
                                            <span>Version:</span>
                                            <select
                                                value={selectedBrandVersion}
                                                onChange={(e) => selectBrandVersion(e.target.value)}
                                                className="rounded-lg border border-[#DDD5C3] bg-[#FAF7EF] py-1.5 pl-2.5 pr-7 text-xs font-medium text-slate-800 focus:border-violet-500 focus:outline-none focus:ring-0 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                                            >
                                                {versions.brand.map((v) => (
                                                    <option key={v.id} value={String(v.id)}>
                                                        v{v.version}
                                                        {v.id === publishedMeta.brand.versionId ? ' (Active)' : ''}
                                                        {v.published_at ? ` · ${formatDateTime(v.published_at)}` : ''}
                                                    </option>
                                                ))}
                                                <option value="draft">Saved Draft</option>
                                            </select>
                                        </label>
                                    </div>
                                )}
                            </div>
                            <p className="mt-2 text-sm leading-relaxed text-slate-500 dark:text-slate-400">
                                {currentMeta.subtitle}
                            </p>
                        </header>

                        {loading ? (
                            <div className="flex items-center gap-2 py-16 text-sm text-slate-500">
                                <Loader2 className="h-4 w-4 animate-spin" />
                                Loading document...
                            </div>
                        ) : (
                            <>
                                {/* TAB 1: BRAND KNOWLEDGE */}
                                {tab === 'brand' && (
                                    <div className="space-y-9">
                                        {BRAND_SECTIONS.map((section) => (
                                            <div key={section.id}>
                                                <h2 className="mb-2 border-b border-[#EFE9DB] pb-2 text-xs font-bold uppercase tracking-widest text-violet-700 dark:border-slate-800 dark:text-violet-400">
                                                    {section.title}
                                                </h2>

                                                {section.isPlatformTone ? (
                                                    <div className="divide-y divide-stone-100 dark:divide-slate-800/80">
                                                        {PLATFORMS.map((p) => (
                                                            <SheetSection key={p.key} title={p.label}>
                                                                <PaperParagraphInput
                                                                    minRows={2}
                                                                    value={brandText.platform_tone?.[p.key] || ''}
                                                                    placeholder={`Tone, length, and formatting preferences for ${p.label}...`}
                                                                    onChange={(e) => {
                                                                        const nextVal = e.target.value;
                                                                        setBrandText((prev) => ({
                                                                            ...prev,
                                                                            platform_tone: {
                                                                                ...(prev.platform_tone || {}),
                                                                                [p.key]: nextVal,
                                                                            },
                                                                        }));
                                                                        setBrandDirty(true);
                                                                    }}
                                                                />
                                                            </SheetSection>
                                                        ))}
                                                    </div>
                                                ) : (
                                                    <div className="divide-y divide-stone-100 dark:divide-slate-800/80">
                                                        {section.fields.map((field) => (
                                                            <SheetSection
                                                                key={field.key}
                                                                title={field.label}
                                                                hint={field.list ? 'One item per line' : undefined}
                                                                helper={field.helper}
                                                            >
                                                                <PaperParagraphInput
                                                                    minRows={
                                                                        field.key === 'brand_name' || field.key === 'tagline'
                                                                            ? 1
                                                                            : field.list
                                                                                ? 3
                                                                                : 2
                                                                    }
                                                                    value={brandText[field.key] || ''}
                                                                    placeholder={field.placeholder}
                                                                    onChange={(e) => {
                                                                        setBrandText((prev) => ({
                                                                            ...prev,
                                                                            [field.key]: e.target.value,
                                                                        }));
                                                                        setBrandDirty(true);
                                                                    }}
                                                                />
                                                            </SheetSection>
                                                        ))}
                                                    </div>
                                                )}
                                            </div>
                                        ))}
                                    </div>
                                )}

                                {/* TAB 2: PROMPT STUDIO */}
                                {tab === 'prompts' && (
                                    <div>
                                        <div className="divide-y divide-stone-100 dark:divide-slate-800/80">
                                            {PROMPT_FIELDS.map((field) => (
                                                <SheetSection key={field.key} title={field.label}>
                                                    <PaperParagraphInput
                                                        minRows={2}
                                                        value={prompts[field.key] || ''}
                                                        placeholder={field.placeholder}
                                                        onChange={(e) => {
                                                            setPrompts((prev) => ({
                                                                ...prev,
                                                                [field.key]: e.target.value,
                                                            }));
                                                            setPromptsDirty(true);
                                                        }}
                                                    />
                                                </SheetSection>
                                            ))}
                                        </div>

                                        {/* Content Type Instructions */}
                                        <div className="mt-10 border-t border-stone-200/80 pt-8 dark:border-slate-800">
                                            <h2 className="mb-1 text-lg font-semibold tracking-tight text-slate-900 dark:text-white">
                                                Content Type Instructions
                                            </h2>
                                            <p className="mb-4 text-xs text-slate-500 dark:text-slate-400">
                                                Specific guidance appended for each selected content type.
                                            </p>
                                            <div className="divide-y divide-stone-100 dark:divide-slate-800/80">
                                                {CONTENT_TYPES.map(({ key, label }) => (
                                                    <SheetSection key={key} title={label}>
                                                        <PaperParagraphInput
                                                            minRows={2}
                                                            value={prompts.content_types?.[key] || ''}
                                                            placeholder={`Write instructions for ${label.toLowerCase()}...`}
                                                            onChange={(e) => {
                                                                setPrompts((prev) => ({
                                                                    ...prev,
                                                                    content_types: {
                                                                        ...(prev.content_types || {}),
                                                                        [key]: e.target.value,
                                                                    },
                                                                }));
                                                                setPromptsDirty(true);
                                                            }}
                                                        />
                                                    </SheetSection>
                                                ))}
                                            </div>
                                        </div>

                                        {/* Draft Prompt Preview & Live Test */}
                                        <div className="mt-10 border-t border-stone-200/80 pt-8 dark:border-slate-800">
                                            <div className="mb-4 flex items-center gap-2">
                                                <Sparkles className="h-4 w-4 text-violet-600 dark:text-violet-400" />
                                                <h2 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-white">
                                                    Preview & Test Draft Prompt
                                                </h2>
                                            </div>

                                            <div className="mb-4 flex flex-wrap items-center gap-4 text-xs text-slate-600 dark:text-slate-400">
                                                <label className="flex items-center gap-2">
                                                    <span className="font-medium text-slate-700 dark:text-slate-300">
                                                        Type:
                                                    </span>
                                                    <select
                                                        className="border-0 border-b border-stone-200 bg-transparent py-1 pr-6 text-xs font-medium text-slate-900 focus:border-violet-500 focus:outline-none focus:ring-0 dark:border-slate-700 dark:text-slate-100"
                                                        value={testInput.content_type}
                                                        onChange={(e) =>
                                                            setTestInput((prev) => ({
                                                                ...prev,
                                                                content_type: e.target.value,
                                                            }))
                                                        }
                                                    >
                                                        {CONTENT_TYPES.map((ct) => (
                                                            <option key={ct.key} value={ct.key} className="dark:bg-slate-900">
                                                                {ct.label}
                                                            </option>
                                                        ))}
                                                    </select>
                                                </label>

                                                <label className="flex items-center gap-2">
                                                    <span className="font-medium text-slate-700 dark:text-slate-300">
                                                        Platform:
                                                    </span>
                                                    <select
                                                        className="border-0 border-b border-stone-200 bg-transparent py-1 pr-6 text-xs font-medium text-slate-900 focus:border-violet-500 focus:outline-none focus:ring-0 dark:border-slate-700 dark:text-slate-100"
                                                        value={testInput.platform}
                                                        onChange={(e) =>
                                                            setTestInput((prev) => ({
                                                                ...prev,
                                                                platform: e.target.value,
                                                            }))
                                                        }
                                                    >
                                                        {PLATFORMS.map((p) => (
                                                            <option key={p.key} value={p.key} className="dark:bg-slate-900">
                                                                {p.label}
                                                            </option>
                                                        ))}
                                                    </select>
                                                </label>

                                                {availableModels.length > 0 && (
                                                    <label className="flex items-center gap-2">
                                                        <span className="font-medium text-slate-700 dark:text-slate-300">
                                                            Model:
                                                        </span>
                                                        <select
                                                            className="border-0 border-b border-stone-200 bg-transparent py-1 pr-6 text-xs font-medium text-slate-900 focus:border-violet-500 focus:outline-none focus:ring-0 dark:border-slate-700 dark:text-slate-100"
                                                            value={testInput.model}
                                                            onChange={(e) =>
                                                                setTestInput((prev) => ({
                                                                    ...prev,
                                                                    model: e.target.value,
                                                                }))
                                                            }
                                                        >
                                                            {availableModels.map((m) => (
                                                                <option key={m.id} value={m.id} className="dark:bg-slate-900">
                                                                    {m.label} ({m.id})
                                                                </option>
                                                            ))}
                                                        </select>
                                                    </label>
                                                )}

                                                <label className="inline-flex items-center gap-1.5">
                                                    <input
                                                        type="checkbox"
                                                        checked={testInput.include_references}
                                                        onChange={(e) =>
                                                            setTestInput((prev) => ({
                                                                ...prev,
                                                                include_references: e.target.checked,
                                                            }))
                                                        }
                                                        className="rounded border-stone-300 text-violet-600 focus:ring-violet-500"
                                                    />
                                                    Include references
                                                </label>
                                            </div>

                                            <SheetSection title="Sample brief">
                                                <PaperParagraphInput
                                                    minRows={2}
                                                    value={testInput.brief}
                                                    placeholder="Write a sample brief here to preview the assembled prompt or run a live AI test..."
                                                    onChange={(e) =>
                                                        setTestInput((prev) => ({ ...prev, brief: e.target.value }))
                                                    }
                                                />
                                            </SheetSection>

                                            <div className="mt-2 flex flex-wrap items-center gap-2">
                                                <button
                                                    type="button"
                                                    disabled={previewing || !testInput.brief.trim()}
                                                    onClick={runPreview}
                                                    className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-stone-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                                                >
                                                    {previewing ? (
                                                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                                    ) : (
                                                        <Eye className="h-3.5 w-3.5" />
                                                    )}
                                                    Preview assembled prompt
                                                </button>
                                                <button
                                                    type="button"
                                                    disabled={testing || !testInput.brief.trim()}
                                                    onClick={runTest}
                                                    className="inline-flex items-center gap-1.5 rounded-lg bg-violet-700 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-violet-800 disabled:opacity-50"
                                                >
                                                    {testing ? (
                                                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                                    ) : (
                                                        <Play className="h-3.5 w-3.5" />
                                                    )}
                                                    {testing ? 'Testing...' : 'Run live AI test'}
                                                </button>
                                            </div>

                                            {testResult && (
                                                <div className="mt-6 space-y-4 border-t border-stone-100 pt-5 dark:border-slate-800">
                                                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                                                        <span>
                                                            Output from <strong>{testResult.provider}</strong> /{' '}
                                                            <strong>{testResult.model}</strong>
                                                        </span>
                                                        {testResult.parse_error ? (
                                                            <span className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400">
                                                                <AlertCircle className="h-3.5 w-3.5" />
                                                                JSON parse error: {testResult.parse_error}
                                                            </span>
                                                        ) : (
                                                            <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                                                                <CheckCircle2 className="h-3.5 w-3.5" />
                                                                Valid 3-variation JSON
                                                            </span>
                                                        )}
                                                    </div>

                                                    {Array.isArray(testResult.parsed_variations) ? (
                                                        <div className="space-y-4">
                                                            {testResult.parsed_variations.map((v, i) => (
                                                                <div
                                                                    key={i}
                                                                    className="border-l-2 border-violet-300 pl-4 dark:border-violet-700"
                                                                >
                                                                    <div className="text-xs font-semibold text-violet-700 dark:text-violet-300">
                                                                        Variation {i + 1}
                                                                    </div>
                                                                    {v.headline && (
                                                                        <div className="mt-1 text-sm font-semibold text-slate-900 dark:text-white">
                                                                            {v.headline}
                                                                        </div>
                                                                    )}
                                                                    <p className="mt-1 whitespace-pre-wrap text-sm leading-7 text-slate-700 dark:text-slate-300">
                                                                        {v.body}
                                                                    </p>
                                                                </div>
                                                            ))}
                                                        </div>
                                                    ) : (
                                                        <pre className="max-h-72 overflow-auto whitespace-pre-wrap rounded bg-stone-50 p-4 font-mono text-xs dark:bg-slate-950">
                                                            {testResult.output}
                                                        </pre>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                )}

                                {/* TAB 3: REFERENCE EXAMPLES */}
                                {tab === 'references' && (
                                    <div>
                                        <div className="mb-6 flex items-start gap-2.5 rounded-lg bg-stone-50 p-3.5 text-xs leading-relaxed text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
                                            <Info className="mt-0.5 h-4 w-4 shrink-0 text-violet-600 dark:text-violet-400" />
                                            <p>
                                                Approved <strong>Brand voice</strong>, <strong>Brand story</strong>, and{' '}
                                                <strong>Brand message</strong> examples are injected as style inspiration.{' '}
                                                <strong>Product specification</strong> and{' '}
                                                <strong>Promotion offer</strong> entries are excluded from brand-level generation.
                                            </p>
                                        </div>

                                        <form onSubmit={addReference} className="divide-y divide-stone-100 dark:divide-slate-800/80">
                                            <SheetSection title="Reference title">
                                                <PaperParagraphInput
                                                    required
                                                    minRows={1}
                                                    maxLength={190}
                                                    value={refForm.title}
                                                    placeholder="Give this writing sample a short, descriptive title..."
                                                    onChange={(e) =>
                                                        setRefForm((p) => ({
                                                            ...p,
                                                            title: e.target.value.replace(/\n/g, ' '),
                                                        }))
                                                    }
                                                />
                                            </SheetSection>

                                            <SheetSection title="Category & Platform">
                                                <div className="mt-1 flex flex-wrap items-center gap-6 text-sm">
                                                    <select
                                                        className="border-0 border-b border-stone-200 bg-transparent py-1 pr-6 text-sm text-slate-800 focus:border-violet-500 focus:outline-none focus:ring-0 dark:border-slate-700 dark:text-slate-200"
                                                        value={refForm.category}
                                                        onChange={(e) =>
                                                            setRefForm((p) => ({ ...p, category: e.target.value }))
                                                        }
                                                    >
                                                        {REFERENCE_CATEGORIES.map((c) => (
                                                            <option key={c.key} value={c.key} className="dark:bg-slate-900">
                                                                {c.label}
                                                            </option>
                                                        ))}
                                                    </select>

                                                    <select
                                                        className="border-0 border-b border-stone-200 bg-transparent py-1 pr-6 text-sm text-slate-800 focus:border-violet-500 focus:outline-none focus:ring-0 dark:border-slate-700 dark:text-slate-200"
                                                        value={refForm.platform}
                                                        onChange={(e) =>
                                                            setRefForm((p) => ({ ...p, platform: e.target.value }))
                                                        }
                                                    >
                                                        <option value="" className="dark:bg-slate-900">
                                                            All platforms
                                                        </option>
                                                        {PLATFORMS.map((p) => (
                                                            <option key={p.key} value={p.key} className="dark:bg-slate-900">
                                                                {p.label}
                                                            </option>
                                                        ))}
                                                    </select>
                                                </div>
                                            </SheetSection>

                                            <SheetSection title="Example copy">
                                                <PaperParagraphInput
                                                    required
                                                    minRows={4}
                                                    value={refForm.content}
                                                    placeholder="Write or paste the approved brand copy example in Burmese or English..."
                                                    onChange={(e) =>
                                                        setRefForm((p) => ({ ...p, content: e.target.value }))
                                                    }
                                                />
                                            </SheetSection>

                                            <div className="pt-5">
                                                <button
                                                    disabled={submittingRef || !refForm.title.trim() || !refForm.content.trim()}
                                                    className="inline-flex items-center gap-1.5 rounded-lg bg-violet-700 px-4 py-2 text-xs font-medium text-white hover:bg-violet-800 disabled:opacity-50"
                                                >
                                                    {submittingRef ? (
                                                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                                    ) : (
                                                        <BookMarked className="h-3.5 w-3.5" />
                                                    )}
                                                    Save reference
                                                </button>
                                            </div>
                                        </form>

                                        {/* Saved References List */}
                                        <div className="mt-10 border-t border-stone-200/80 pt-8 dark:border-slate-800">
                                            <h2 className="mb-4 text-lg font-semibold tracking-tight text-slate-900 dark:text-white">
                                                Saved Reference Examples
                                            </h2>

                                            {refs.length === 0 ? (
                                                <p className="py-6 text-sm text-stone-400">
                                                    No reference examples added yet.
                                                </p>
                                            ) : (
                                                <div className="divide-y divide-stone-100 dark:divide-slate-800/80">
                                                    {refs.map((item) => (
                                                        <div key={item.id} className="py-5">
                                                            <div className="flex flex-wrap items-baseline justify-between gap-2">
                                                                <div className="flex flex-wrap items-center gap-2">
                                                                    <h3 className="text-[15px] font-semibold text-slate-900 dark:text-white">
                                                                        {item.title}
                                                                    </h3>
                                                                    <span className="text-xs text-stone-400">
                                                                        {item.category.replaceAll('_', ' ')} ·{' '}
                                                                        {item.platform || 'All platforms'}
                                                                    </span>
                                                                    <span
                                                                        className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                                                                            item.approved
                                                                                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                                                                                : 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300'
                                                                        }`}
                                                                    >
                                                                        {item.approved ? 'Approved' : 'Draft'}
                                                                    </span>
                                                                </div>

                                                                <div className="flex items-center gap-3 text-xs">
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => toggleApproveRef(item)}
                                                                        className="font-medium text-violet-700 hover:underline dark:text-violet-300"
                                                                    >
                                                                        {item.approved ? 'Unapprove' : 'Approve'}
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => deleteRef(item)}
                                                                        className="inline-flex items-center gap-1 font-medium text-rose-600 hover:underline dark:text-rose-400"
                                                                    >
                                                                        <Trash2 className="h-3.5 w-3.5" />
                                                                        Delete
                                                                    </button>
                                                                </div>
                                                            </div>
                                                            <p className="mt-2 whitespace-pre-wrap text-[15px] leading-7 text-slate-700 dark:text-slate-300">
                                                                {item.content}
                                                            </p>
                                                        </div>
                                                    ))}
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                )}
                            </>
                        )}
                    </article>

                    {/* Right Sidebar (Outside Paper): Actions & Version History */}
                    <RightSidebar
                        tab={tab}
                        loading={loading}
                        dirty={activeDirty}
                        saving={saving}
                        publishing={publishing}
                        onSave={() => saveDraft(tab)}
                        onPublish={saveAndPublish}
                        versions={tab === 'brand' ? versions.brand : tab === 'prompts' ? versions.prompts : []}
                        publishedVersionId={
                            tab === 'brand'
                                ? publishedMeta.brand.versionId
                                : tab === 'prompts'
                                    ? publishedMeta.prompts.versionId
                                    : null
                        }
                        selectedVersionId={tab === 'brand' ? selectedBrandVersion : null}
                        onSelectVersion={tab === 'brand' ? (val) => selectBrandVersion(val) : null}
                        onRestore={(v) => restoreVersion(tab, v)}
                        refs={refs}
                    />
                </main>
            </div>

            <RightDrawer
                open={previewOpen}
                onClose={() => setPreviewOpen(false)}
                title="Assembled draft prompt preview"
                description={
                    previewResult
                        ? `Matched ${previewResult.references_count ?? 0} approved reference example(s).`
                        : ''
                }
                maxWidth="max-w-3xl"
            >
                {previewResult?.prompt && (
                    <ProviderPromptViewer
                        system={previewResult.prompt.system}
                        user={previewResult.prompt.user}
                        provider={previewResult.active_provider ?? activeProvider}
                        model={previewResult.model ?? testInput.model}
                        providerPayloads={previewResult.provider_payloads}
                        providerBadgeLabel="Active"
                    />
                )}
            </RightDrawer>
        </div>
    );
}

function RightSidebar({
    tab,
    loading,
    dirty,
    saving,
    publishing,
    onSave,
    onPublish,
    versions,
    publishedVersionId,
    selectedVersionId,
    onSelectVersion,
    onRestore,
    refs,
}) {
    const isEditableDoc = tab === 'brand' || tab === 'prompts';
    const approvedCount = refs.filter((r) => r.approved).length;

    return (
        <aside className="w-full shrink-0 space-y-5 lg:sticky lg:top-16 lg:w-48 xl:w-52">
            {isEditableDoc && !loading && (
                <div>
                    <div className="mb-2 text-[11px] font-semibold uppercase tracking-widest text-stone-500 dark:text-slate-400">
                        Actions
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                        <button
                            type="button"
                            disabled={saving || publishing}
                            onClick={onSave}
                            className="inline-flex items-center justify-center gap-1 rounded-lg border border-[#DDD5C3] bg-[#FFFDF8] px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-[#ECE6D6]/60 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 transition-colors"
                        >
                            {saving ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                                <Save className="h-3.5 w-3.5" />
                            )}
                            Save
                        </button>
                        <button
                            type="button"
                            disabled={saving || publishing}
                            onClick={onPublish}
                            className="inline-flex items-center justify-center gap-1 rounded-lg bg-violet-700 px-2.5 py-2 text-xs font-medium text-white shadow-sm hover:bg-violet-800 disabled:opacity-50 transition-colors"
                        >
                            {publishing ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                                <Send className="h-3.5 w-3.5" />
                            )}
                            Publish
                        </button>
                    </div>
                    {dirty && (
                        <p className="mt-1.5 text-[11px] font-medium text-amber-700 dark:text-amber-400">
                            Unsaved edits (Publish auto-saves)
                        </p>
                    )}
                </div>
            )}

            {isEditableDoc && (
                <div>
                    <div className="mb-2 text-[11px] font-semibold uppercase tracking-widest text-stone-500 dark:text-slate-400">
                        Version History
                    </div>

                    {loading ? (
                        <p className="text-xs text-stone-400">Loading...</p>
                    ) : (
                        <nav aria-label="Version History">
                            <ul className="space-y-0.5 border-l border-[#E0D9C8] dark:border-slate-800">
                                {onSelectVersion && (
                                    <li>
                                        <button
                                            type="button"
                                            onClick={() => onSelectVersion('draft')}
                                            className={`-ml-px block w-full border-l-2 py-1.5 pl-3 pr-2 text-left text-xs transition-colors ${
                                                selectedVersionId === 'draft'
                                                    ? 'border-violet-700 font-semibold text-violet-800 dark:border-violet-400 dark:text-violet-300'
                                                    : 'border-transparent text-slate-600 hover:border-stone-400 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                                            }`}
                                        >
                                            Saved Draft
                                        </button>
                                    </li>
                                )}

                                {versions.length === 0 ? (
                                    <li className="py-1.5 pl-3 text-xs text-stone-400">
                                        No published versions yet.
                                    </li>
                                ) : (
                                    versions.map((v) => {
                                        const isLive = v.id === publishedVersionId;
                                        const isSelected =
                                            selectedVersionId && String(v.id) === String(selectedVersionId);

                                        return (
                                            <li
                                                key={v.id}
                                                className={`-ml-px border-l-2 py-1.5 pl-3 pr-1 transition-colors ${
                                                    isSelected
                                                        ? 'border-violet-700 dark:border-violet-400'
                                                        : 'border-transparent hover:border-stone-400 dark:hover:border-slate-600'
                                                }`}
                                            >
                                                <div className="flex items-center justify-between gap-1.5">
                                                    {onSelectVersion ? (
                                                        <button
                                                            type="button"
                                                            onClick={() => onSelectVersion(String(v.id))}
                                                            className={`truncate text-left text-xs transition-colors ${
                                                                isSelected
                                                                    ? 'font-semibold text-violet-800 dark:text-violet-300'
                                                                    : 'font-medium text-slate-700 hover:text-violet-700 dark:text-slate-300 dark:hover:text-violet-300'
                                                            }`}
                                                            title={`Prefill sheet with v${v.version}`}
                                                        >
                                                            Version {v.version}
                                                            {isLive ? ' · Active' : ''}
                                                        </button>
                                                    ) : (
                                                        <span
                                                            className={`truncate text-xs ${
                                                                isLive
                                                                    ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                                                                    : 'font-medium text-slate-700 dark:text-slate-300'
                                                            }`}
                                                        >
                                                            Version {v.version}
                                                            {isLive ? ' · Active' : ''}
                                                        </span>
                                                    )}
                                                    <button
                                                        type="button"
                                                        onClick={() => onRestore(v)}
                                                        className="shrink-0 text-[11px] text-stone-400 hover:text-violet-700 hover:underline dark:text-slate-500 dark:hover:text-violet-300"
                                                        title={`Restore v${v.version} to draft`}
                                                    >
                                                        Restore
                                                    </button>
                                                </div>
                                                {v.published_at && (
                                                    <div className="text-[11px] text-stone-400 dark:text-slate-500">
                                                        {formatDateTime(v.published_at)}
                                                    </div>
                                                )}
                                            </li>
                                        );
                                    })
                                )}
                            </ul>
                        </nav>
                    )}
                </div>
            )}

            {tab === 'references' && (
                <div>
                    <div className="mb-2 text-[11px] font-semibold uppercase tracking-widest text-stone-500 dark:text-slate-400">
                        Summary
                    </div>
                    <div className="space-y-1.5 border-l border-[#E0D9C8] pl-3 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-400">
                        <div className="flex items-center justify-between">
                            <span>Total</span>
                            <strong className="text-slate-900 dark:text-white">{refs.length}</strong>
                        </div>
                        <div className="flex items-center justify-between">
                            <span>Approved</span>
                            <strong className="text-emerald-700 dark:text-emerald-400">{approvedCount}</strong>
                        </div>
                        <div className="flex items-center justify-between">
                            <span>Draft</span>
                            <strong className="text-amber-700 dark:text-amber-400">
                                {refs.length - approvedCount}
                            </strong>
                        </div>
                    </div>
                </div>
            )}
        </aside>
    );
}

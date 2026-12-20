# AI Content Creator — Manual & Guideline

This document is divided into two sections:
- **[Part 1: End-User Guideline (Step-by-Step Usage)](#part-1-end-user-guideline-step-by-step-usage)** — written in plain language for **Staff (Content Creators)** and **Content Managers**.
- **[Part 2: Developer Technical Manual](#part-2-developer-technical-manual)** — technical architecture, API contracts, schemas, provider payloads, configuration, deployment, and testing details for engineers.

---

# Part 1: End-User Guideline (Step-by-Step Usage)

## 1. Overview & Access

The **AI Content Creator** helps generate accurate, natural Myanmar Burmese (or English) brand marketing posts grounded in your company's approved Brand Knowledge. Every generation produces **three meaningfully different variations** so you can pick, edit, or refine the best one.

### Where to find it
- **Staff workspace:** Go to **`/ai`**, click the **mode switcher** pill at the bottom-left of the message composer, and select **Content Creator**.
- **Manager workspace:** Users with manager access see a **Content Admin** button in the top-right header of `/ai`, linking to **`/ai/content-creator/manage`**.

### Who can access what
| Role / Permission | Can generate & edit own content (`/ai`) | Can manage Brand Knowledge, Prompts & References (`/ai/content-creator/manage`) |
|---|---|---|
| Staff with `ai.access` | Yes | No |
| `studio_manager` | Yes | Yes |
| `super_admin` | Yes | Yes |
| User with `ai.content_creator.manage` | Yes | Yes |

> **Important:** Brand Knowledge and Prompt Configuration must both be **published** at least once before staff can generate content.

---

## 2. Manager Setup (First-Time & Ongoing)

Open **`/ai/content-creator/manage`**. The page is laid out like an ivory A4 writing sheet with three parts:
- **Left rail (Table of Contents):** Switch between **01 Brand Knowledge**, **02 Prompt Studio**, and **03 Reference Examples**.
- **Center paper:** Borderless paragraph inputs organized under clear sub-headers.
- **Right rail:** **Save** and **Publish** buttons, plus the **Version History** list.

### Step 01 — Brand Knowledge
Fill out the 6 sections on the Brand Knowledge sheet:
1. **Identity:** Official brand name *(required to publish)*, official Burmese & English spelling, tagline, identity, positioning, and personality.
2. **Facts & Story:** Brand story, mission, vision, brand promise, **Fact bank** *(one item per line)*, and differentiators.
   > **Rule of thumb:** Put **only verified facts** in the Fact Bank (founding year, branches, years in business, real awards/certifications). The AI is instructed never to claim facts outside this list.
3. **Voice & Burmese Style:** Voice and tone, brand values, Burmese language register (formality and pronouns such as `ကျွန်ုပ်တို့` vs `ကျွန်တော်တို့`), English mixing policy, emoji & hashtag policy, preferred terminology, and approved brand messages.
4. **Audience & Culture:** Target audience, local cultural considerations, and cultural calendar (e.g., Thingyan, Thadingyut, Tazaungdaing).
5. **Platform Tone:** Specific tone, length, and formatting notes for **Facebook**, **Instagram**, **LinkedIn**, **Website**, and **Other**. Only the selected platform's tone is sent during generation.
6. **Rules & Restrictions:** Mandatory communication rules, restricted terminology *(flagged if generated)*, sensitive topics to avoid *(e.g., politics, religion — flagged if generated)*, and CTA / contact rules.

**Completeness & Versioning:**
- A badge at the top-right shows how many fields are filled (for example, `14 / 27 fields filled`).
- By default, Brand Knowledge opens prefilled with the **current Active published version** (or **Saved Draft** if nothing has been published yet).
- Click **Save** to store a working draft without affecting live generation.
- Click **Publish** to make your draft live immediately (if you have unsaved edits, **Publish** auto-saves first).
- Use the **Version** dropdown or the right-hand **Version History** list to view any older version, and click **Restore** to copy an older version back into your working draft (click **Publish** afterward to make it active again).

### Step 02 — Prompt Studio
Configure the instructions sent to the AI:
- **Core system rules:** Foundational behavior and strict no-hallucination rules.
- **Burmese language guidance:** Natural Myanmar writing style (avoiding literal English translations).
- **Platform adaptation rules:** How copy adapts to each platform.
- **Structured JSON output format:** Output schema instructions for the three variations.
- **Quality & fact-checking criteria:** Final review checklist for the AI.
- **Content Type Instructions:** Specific directions for each of the 7 content types.

**Preview & Test Draft Prompt (before publishing):**
Scroll to the bottom of the Prompt Studio sheet to safely test your *draft* brand knowledge and *draft* prompts:
1. Choose **Type**, **Platform**, and **Model** (use the Model dropdown to compare two models side-by-side on the same brief).
2. Optionally toggle **Include references**.
3. Enter a **Sample brief**.
4. Click **Preview assembled prompt** to inspect the exact request payload across three tabs: **OpenAI (`instructions`)**, **Gemini (`systemInstruction`)**, and **Plain (`System / User`)**.
5. Click **Run live AI test** to generate real output from the draft and verify valid 3-variation JSON before clicking **Publish**.

### Step 03 — Reference Examples
Add real, approved writing samples so the AI matches your brand's voice:
1. Enter a **Reference title**, select a **Category**, choose a **Platform** (or **All platforms**), and paste the **Example copy**.
2. Click **Save reference** — new entries start as **Draft**.
3. Click **Approve** to make a reference active for generation (or **Unapprove** to move it back to draft, or **Delete** to remove it).

> **Which categories are used?**
> - **Used as style inspiration:** `Brand voice`, `Brand story`, `Brand message`
> - **Excluded from brand-level generation:** `Product specification`, `Promotion offer`

---

## 3. Staff Step-by-Step Usage (`/ai`)

### Step 1 — Switch to Content Creator Mode
1. Open **`/ai`**.
2. Click the mode selector pill inside the bottom composer and choose **Content Creator**.
3. The composer border turns violet and displays **Content Type**, **Platform**, and **+ Context** controls.

### Step 2 — Enter Your Brief & Generate
1. Pick a **Content Type**:
   - Brand storytelling
   - Brand awareness
   - Brand introduction
   - Brand values communication
   - Brand trust and credibility
   - Corporate image and positioning
   - Brand campaign communication
2. Pick a **Platform** (`Facebook`, `Instagram`, `LinkedIn`, `Website`, or `Other`).
3. *(Optional)* Click **+ Context** to add campaign notes, event dates, or audience details.
4. Type your brief in **Burmese or English** (or click one of the starter prompt cards).
5. Press **Enter** (or click **Create 3**).

### Step 3 — Review the 3 Variations
All three variations appear inside **one unified violet-bordered response box**, each designed to take a distinct angle (e.g., emotional connection, brand value/identity, audience situation).

Check for any **warning chips** displayed above a variation:
- **Restricted (`red`):** Contains a term from your brand's restricted terminology list.
- **Sensitive (`amber`):** Mentions a sensitive topic that should be avoided.
- **Brand name missing (`blue`):** Neither the official brand name nor its Burmese spelling appears in the headline or body (warning only).

### Step 4 — Edit or AI-Refine Inline
1. Click **Edit** on the specific variation row you want to polish. The editor opens **directly inside that variation row** (without disturbing the main composer below).
2. You can:
   - Edit the **Headline** and **Body** manually, then click **Save edits**.
   - Click a **Quick refine** chip: **Shorter**, **Warmer tone**, **More formal**, **Stronger hook**, or **Natural Burmese**.
   - Type a custom instruction (e.g., *"Emphasize our family heritage in the opening line"*) and click **Refine**.
3. Every saved edit and AI refinement is stored in revision history and synced to the conversation automatically. A green **Saved** badge confirms your changes are persisted.

### Step 5 — Copy, Reuse & Switch Modes
- Click **Copy** on any variation row to copy its headline + body to your clipboard.
- Switch freely between **AI Assistant**, **Ask Documents**, and **Content Creator** in the same conversation — previously generated content **remains visible** in every mode.
- Reopen past conversations anytime from the left **Conversation Sidebar**.
- **Managers only:**
  - Click **Reference** on an exceptionally good variation to send it to **Reference Examples** as a draft for review.
  - Click **API Prompt** on the 3-variation box header to inspect the exact system/user prompt in **OpenAI**, **Gemini**, and **Plain** request formats.

---

## 4. Best Practices & Troubleshooting

- **Biggest quality boost:** Fill out the **Fact Bank** and **Brand Story** in Brand Knowledge, and approve **10–20 real past posts** in Reference Examples.
- **"Publish Brand Knowledge & Prompt Configuration before generating content":** A manager must publish both Step 01 and Step 02 on `/ai/content-creator/manage` (note: local and hosting databases are separate).
- **Daily/monthly token limit reached (`429`):** Contact an administrator to increase the per-user token allowance in AI Settings.
- **Hosting UI looks outdated after `git push`:** Hosting serves prebuilt assets from `public/build/`. Run the production build locally and commit `public/build/` (see Part 2, Section 6).

---

# Part 2: Developer Technical Manual

## 1. Architecture & Data Flow

The feature follows a clean service-oriented architecture layered over the existing vendor-agnostic AI provider abstraction (`AIService` → `OpenAIProvider` / `GeminiProvider`).

### Core Backend Classes
| Component | Path | Responsibility |
|---|---|---|
| Orchestrator | `app/AI/ContentCreator/Services/ContentCreatorOrchestrator.php` | Centralizes catalog constants, readiness checks, `generate()`, `refine()`, `revise()`, reference retrieval/ranking, strict JSON schemas, `resolveContentCreatorModel()`, `buildProviderPayloads()`, JSON extraction fallback, and `computeFlags()`. |
| Prompt Assembler | `app/AI/ContentCreator/Services/PromptAssembler.php` | Holds `DEFAULTS`, builds generation prompts via `assemble()`, single-variation refinement system prompts via `assembleRefinementSystem()`, and sectioned brand blocks via `formatBrandBlock()`. |
| Brand Knowledge Service | `app/AI/ContentCreator/Services/BrandKnowledgeService.php` | Defines `TEXT_FIELDS`, `LIST_FIELDS`, `OBJECT_FIELDS`, `FIELDS`; single-brand (`id = 1`) draft/publish/restore with `lockForUpdate()` and empty `brand_name` publish guard. |
| Prompt Config Service | `app/AI/ContentCreator/Services/PromptConfigurationService.php` | Draft/publish/restore for prompt configurations with `lockForUpdate()`. |
| Domain Exception | `app/AI/ContentCreator/Exceptions/ContentCreatorException.php` | Extends `RuntimeException`; isolates domain/output validation errors from `QueryException` so SQL text never leaks to clients. |
| Staff Controller | `app/Http/Controllers/Api/AI/ContentCreatorController.php` | Staff endpoints; persists generations into `ai_conversations` + `ai_messages` and syncs variation edits/refinements back into `ai_messages.metadata.variations`. |
| Manager Controller | `app/Http/Controllers/Api/AI/ContentCreatorAdminController.php` | Strict validation for brand/prompt drafts, publish, restore, preview, model-overridable live test, references CRUD/approval, variation promotion, and `generationPrompt()`. |
| Manager Middleware | `app/Http/Middleware/EnsureContentCreatorManager.php` | Allows `super_admin`, `studio_manager`, or permission `ai.content_creator.manage`; otherwise `403`. |
| Stale Cleanup Command | `app/Console/Commands/FailStaleContentCreatorGenerations.php` | `content-creator:fail-stale` marks stuck `processing` rows older than `--minutes=10` as `failed` (`error_code = 'timeout_stale'`). |

### Database Tables & Models
- `brand_knowledge` (`BrandKnowledge`) — single-brand record (`id = 1`), `draft_data` JSON, `published_version_id`.
- `brand_knowledge_versions` (`BrandKnowledgeVersion`) — immutable snapshots (`version`, `data` JSON, `published_by`, `published_at`).
- `brand_reference_examples` (`BrandReferenceExample`) — `title`, `category`, `language`, `platform`, `content`, `approved`, `created_by`.
- `content_creator_prompt_configurations` (`ContentCreatorPromptConfiguration`) — `draft_components` JSON, `published_version_id`.
- `content_creator_prompt_versions` (`ContentCreatorPromptVersion`) — immutable snapshots (`version`, `components` JSON, `published_by`, `published_at`).
- `content_creator_generations` (`ContentCreatorGeneration`) — `uuid`, `user_id`, `content_type`, `platform`, `brief`, `additional_context`, `status` (`processing` | `completed` | `failed`), `brand_knowledge_version_id`, `prompt_version_id`, `assembled_prompt` (**hidden via `$hidden = ['assembled_prompt']`**), `provider`, `model`, `error_code`.
- `content_creator_variations` (`ContentCreatorVariation`) — `generation_id`, `ordinal` (`1..3`), `headline` (max 255), `body`, `validation_flags` JSON, `saved`.
- `content_creator_revisions` (`ContentCreatorRevision`) — append-only snapshot history before each `edit` or `refinement`.
- `ai_usage_logs` — extended with nullable FK `content_creator_generation_id`.
- `ai_conversations` & `ai_messages` — Content Creator turns are persisted as normal conversations with `metadata.mode = 'content_creator'`; assistant messages embed `generation_id`, `generation_uuid`, `content_type`, `platform`, and synced `variations`.

> **No migration needed for Brand Knowledge field additions:** `draft_data` and `data` are JSON columns. Legacy published versions missing newer Phase 2 keys remain fully compatible.

---

## 2. Configuration & Environment Variables (`config/ai.php`)

```php
'content_creator' => [
    'model' => [
        'openai' => env('AI_CONTENT_CREATOR_OPENAI_MODEL', 'gpt-4.1'),
        'gemini' => env('AI_CONTENT_CREATOR_GEMINI_MODEL', 'gemini-3.5-flash'),
    ],
    'max_output_tokens' => [
        'generate' => (int) env('AI_CONTENT_CREATOR_MAX_OUTPUT_TOKENS', 6500),
        'refine' => (int) env('AI_CONTENT_CREATOR_REFINE_MAX_OUTPUT_TOKENS', 3000),
    ],
    'temperature' => [
        'generate' => (float) env('AI_CONTENT_CREATOR_GENERATE_TEMPERATURE', 0.85),
        'refine' => (float) env('AI_CONTENT_CREATOR_REFINE_TEMPERATURE', 0.5),
    ],
],
```

| Env Variable | Default | Purpose |
|---|---|---|
| `AI_DEFAULT_PROVIDER` | `openai` | Active vendor (`openai` or `gemini`). |
| `AI_CONTENT_CREATOR_OPENAI_MODEL` | `gpt-4.1` | Dedicated Content Creator model for OpenAI (keeps lighter models for chat). |
| `AI_CONTENT_CREATOR_GEMINI_MODEL` | `gemini-3.5-flash` | Dedicated Content Creator model for Gemini. |
| `AI_CONTENT_CREATOR_MAX_OUTPUT_TOKENS` | `6500` | High limit to avoid truncating 3 Burmese Unicode variations mid-JSON. |
| `AI_CONTENT_CREATOR_REFINE_MAX_OUTPUT_TOKENS` | `3000` | Token limit for single-variation refinement. |
| `AI_CONTENT_CREATOR_GENERATE_TEMPERATURE` | `0.85` | Creative diversity for 3-variation generation. |
| `AI_CONTENT_CREATOR_REFINE_TEMPERATURE` | `0.5` | Controlled fidelity for single-variation refinement. |

`resolveContentCreatorModel(?string $overrideModel = null)` validates overrides against `AIService::isAllowedModel()`, throwing `ContentCreatorException` (`422`) on disallowed models, and falls back to `AIService::defaultModel()` if the configured creator model is not allowed.

---

## 3. Provider Abstraction & Structured Output Enforcement

### `AIRequest` DTO (`app/AI/DTOs/AIRequest.php`)
Four optional trailing properties (default `null`, leaving chat/RAG/SQL callers unaffected):
- `public ?float $temperature = null`
- `public ?string $responseFormat = null` (`'json_object'` | `'json_schema'`)
- `public ?array $responseSchema = null`
- `public ?string $responseSchemaName = null`

`AIService::withRequestId()` explicitly forwards all four fields when attaching a generated `requestId`.

### Provider Mapping
Only non-null optional fields are added to outgoing HTTP payloads:

- **OpenAI Responses API** (`app/AI/Providers/OpenAIProvider.php`, `POST /v1/responses`):
  - `systemPrompt` → `instructions`
  - `temperature` → `temperature`
  - `responseFormat: 'json_schema'` → `text.format`: `{ type: 'json_schema', name, strict: true, schema }`
  - `responseFormat: 'json_object'` → `text.format`: `{ type: 'json_object' }`

- **Gemini v1beta API** (`app/AI/Providers/GeminiProvider.php`, `POST /v1beta/models/{model}:generateContent`):
  - `systemPrompt` → `systemInstruction.parts[0].text`
  - `temperature` → `generationConfig.temperature`
  - `responseFormat: 'json_schema' | 'json_object'` → `generationConfig.responseMimeType = 'application/json'`
  - `responseSchema` → normalized via `GeminiProvider::normalizeGeminiSchema()`, which strips `additionalProperties` and converts `type: ['string', 'null']` into `type: 'string', nullable: true` recursively.

### Strict Schemas (`ContentCreatorOrchestrator`)
- `VARIATIONS_SCHEMA`: `{ variations: Array<{ headline: string|null, body: string }> }` (`required`, `additionalProperties: false`).
- `SINGLE_VARIATION_SCHEMA`: `{ headline: string|null, body: string }` (`required`, `additionalProperties: false`).
- `extractJsonObject()` remains as a defensive parser (handles raw JSON, markdown ` ```json ` fences, and surrounding text).

---

## 4. Prompt Assembly, Reference Retrieval & Validation Flags

### Prompt Assembly (`PromptAssembler`)
- `formatBrandBlock(array $brand, string $platform)`: Formats brand knowledge into labeled sections (`VERIFIED FACTS`, `BRAND IDENTITY`, `BRAND STORY`, `MISSION / VISION / PROMISE / TAGLINE`, `VOICE & BURMESE STYLE`, `PLATFORM TONE FOR {platform}`, `AUDIENCE & CULTURE`, `RULES`). Omits empty sections, includes only the target platform's tone, and preserves Myanmar Unicode without `\u` escaping.
- `assemble()`: Defensively casts configured prompt components to strings (falling back to `DEFAULTS` if stored data is malformed/non-string). Marks user brief, additional context, and reference examples as untrusted data.
- `assembleRefinementSystem(array $promptConfig)`: Uses **only** `core`, `burmese`, `platform`, `quality`, and the single-object JSON rule — intentionally omitting `output` and the three-variation diversity instructions so refinement never receives conflicting instructions.
- `buildProviderPayloads(...)`: Returns `['openai' => ..., 'gemini' => ...]` mirroring each vendor's real API request shape for the Inspector UI.

### Reference Retrieval (`retrieveReferences`)
- Queries approved references excluding `product_specification` and `promotion_offer`, matching `platform` null/empty/`$platform`, capped at **300** most recent candidates.
- `extractSearchTerms()` filters English stopwords (`the, and, for, with, our, your, are, this, that, from, have, will, about, into`) and generates 4-char sliding chunks for unspaced Myanmar Unicode runs.
- Scoring:
  - `+1` per matching search term
  - `+2` when reference `category` is in `CONTENT_TYPE_REFERENCE_CATEGORIES[$type]`
  - `+1` when `platform` matches exactly
- Returns top 3 (fallback to top 2 `brand_voice`/platform-matched when keyword+category score is 0).
- Each reference `content` is truncated to **1,500 chars** (`mb_substr`) to bound prompt token usage.

### Validation Flags (`computeFlags`)
Recomputed on generation and on every `revise()` (manual edit or AI refinement):
- `restricted_term` — case-insensitive match of `brand.restricted_terms`.
- `sensitive_topic` — case-insensitive match of `brand.sensitive_topics`.
- `brand_name_missing` — warning if `brand.brand_name` (or single-line variants parsed from `brand.brand_name_spelling`) is absent from headline + body.

---

## 5. REST API Endpoints & Error Contract

All routes sit under `/api/v1/ai/content-creator` and inherit AI authentication/access middleware (`EnsureAIAccess`).

### Staff Endpoints
| Method & Path | Middleware | Purpose |
|---|---|---|
| `GET /` | — | Catalog (`content_types`, `platforms`, `platform_options`, `ready`). |
| `POST /generations` | `throttle:ai-messages` | Generates 3 variations, writes `ai_conversations` + `ai_messages`, returns `201` (accepts optional `conversation_uuid`). |
| `GET /generations` | — | Paginated generation history (excludes `assembled_prompt`). |
| `GET /generations/{uuid}` | `whereUuid('uuid')` | Single generation with variations and last 10 revisions each (`assembled_prompt` hidden). |
| `PUT /variations/{variation}` | owner check (`404`) | Manual edit; stores revision, recomputes flags, syncs to `ai_messages`. |
| `POST /variations/{variation}/refine` | `throttle:ai-messages`, owner check (`404`) | Single-variation AI refinement using `SINGLE_VARIATION_SCHEMA` and `assembleRefinementSystem()`. |

### Manager Endpoints (prefix `/admin`, middleware `EnsureContentCreatorManager`)
| Method & Path | Constraints | Purpose |
|---|---|---|
| `GET /brand` | — | Returns `draft`, `published_data`, `published_version`, `published_version_id`, and `versions` (including each version's `data`). |
| `PUT /brand/draft` | — | Validates all `TEXT_FIELDS` (`max:5000`), `LIST_FIELDS` (`array` of `string|max:500`), and `platform_tone.{platform}` (`max:2000`). |
| `POST /brand/publish` | — | Publishes draft with `lockForUpdate()`; returns `422` if `brand_name` is empty. |
| `POST /brand/versions/{version}/restore` | `whereNumber('version')` | Copies version snapshot into draft. |
| `GET /prompts` | — | Returns draft, version history, `available_models`, `default_creator_model`, `active_provider`. |
| `PUT /prompts/draft` | — | Strictly validates string components (`max:8000`) and `content_types` keys/strings (`max:4000`). |
| `POST /prompts/publish` | — | Publishes prompt draft with `lockForUpdate()`. |
| `POST /prompts/versions/{version}/restore` | `whereNumber('version')` | Copies prompt version snapshot into draft. |
| `POST /prompts/preview` | — | Returns assembled draft prompt plus `provider_payloads` (`openai`, `gemini`), `active_provider`, `model`, `references_count`. |
| `POST /prompts/test` | `throttle:ai-messages` | Runs live AI test on draft (optional `model` override validated against allowed models); returns `parsed_variations`, `parse_error`, `provider_payloads`. |
| `GET /references` | — | Paginated reference list. |
| `POST /references` | — | Creates draft reference (`approved = false`). |
| `POST /references/{reference}/approve` | — | Marks `approved = true`. |
| `POST /references/{reference}/unapprove` | — | Marks `approved = false`. |
| `DELETE /references/{reference}` | — | Deletes reference (`204`). |
| `POST /variations/{variation}/promote` | — | Creates a draft `BrandReferenceExample` from an existing variation (`201`). |
| `GET /generations/{uuid}/prompt` | `whereUuid('uuid')` | Manager-only inspector returning `system`, `user`, metadata, and native `provider_payloads` (`openai` + `gemini`). |

### Error Handling Contract
- `AIProviderException` → `response()->json(['message' => $e->safeMessage, 'error_code' => $e->errorCode], $e->httpStatus)` (preserves `429` for usage limits, `502`/`503`/`504` for provider errors). Usage-limit exceptions do **not** write failure rows to `ai_usage_logs`.
- `ContentCreatorException` → `422` with `$e->getMessage()`.
- Generic `RuntimeException` / `QueryException` are **never** caught and converted to 422 responses.

---

## 6. Frontend Architecture & Build Notes

### Key React/Inertia Files
- `resources/js/Pages/AI/Index.jsx` — Unified AI workspace (`assistant`, `documents`, `content_creator`) keeping one shared `messages` timeline visible across all modes, plus the manager-only `RightDrawer` hosting `ProviderPromptViewer`. Uses `lg:pl-[84px]` to clear the fixed `AppAsideBar`.
- `resources/js/components/AI/ChatComposer.jsx` — Mode switcher pill; transforms into the violet Creator Box (Content Type, Platform, optional `+ Context`, **Create 3**) when `mode === 'content_creator'`.
- `resources/js/components/AI/MessageList.jsx` — Renders shared message timeline and mode-specific starter prompts.
- `resources/js/components/AI/MessageBubble.jsx` — Renders Content Creator responses as one unified 3-variation card with per-row validation chips, **Edit** (opens inline editor directly on that row with **Quick refine**, **Save edits**, and **Refine**), **Copy**, manager-only **Reference** (promote), and header **API Prompt** button.
- `resources/js/components/AI/ProviderPromptViewer.jsx` — Reusable 3-tab request inspector (**OpenAI (`instructions`)**, **Gemini (`systemInstruction`)**, **Plain (`System / User`)**) with Copy JSON/Text.
- `resources/js/Pages/AI/ContentCreator/Manager.jsx` — Ivory 3-column A4 document layout (`lg:pl-[84px]`, left Table of Contents, center auto-height ivory sheet with borderless auto-expanding `PaperParagraphInput`, right compact **Save/Publish** + text-only **Version History**), completeness counter, version selector defaulting to Active, Model selector dropdown for Prompt Studio testing, and `ProviderPromptViewer` preview drawer.

### Production Build & Hosting Deployment
Hosting serves compiled assets from `public/build/` (tracked in Git). Whenever JSX/CSS files change, rebuild locally with increased Node heap memory before committing and pushing:

```powershell
$env:NODE_OPTIONS="--max-old-space-size=4096"; npm run build
```

Then commit & push `public/build/`, pull on hosting, run `php artisan view:clear` if needed, and hard-refresh the browser (`Ctrl+Shift+R`).

---

## 7. Scheduled Maintenance & Testing

### Scheduled Command
Registered in `routes/console.php` to run every 10 minutes:
```php
Schedule::command('content-creator:fail-stale')->everyTenMinutes();
```
Run manually if needed:
```powershell
php artisan content-creator:fail-stale --minutes=10
```

### Running Tests
Because loading all application routes in PHPUnit can exceed PHP's default 128 MB CLI limit, run PHPUnit directly with `512M`:

```powershell
# All Content Creator unit + feature tests
php -d memory_limit=512M vendor/bin/phpunit --filter=ContentCreator

# Provider regression tests
php -d memory_limit=512M vendor/bin/phpunit tests/Feature/AI/GeminiProviderTest.php tests/Feature/AI/AIMessageAndProviderTest.php
```

### Test Suites
- `tests/Unit/AI/ContentCreator/ContentCreatorOrchestratorTest.php` — JSON extraction, 3-variation enforcement, `restricted_term`, `sensitive_topic`, and `brand_name_missing` (including Burmese spelling).
- `tests/Unit/AI/ContentCreator/PromptAssemblerTest.php` — untrusted-data framing, custom components, refinement system prompt isolation, sectioned brand block, platform tone isolation, non-string fallback.
- `tests/Unit/AI/ContentCreator/ProviderStructuredOutputTest.php` — `OpenAIProvider` and `GeminiProvider` payload shapes for `temperature`, `text.format`, `responseMimeType`, and normalized `responseSchema` (and omission when null).
- `tests/Feature/AI/ContentCreatorApiTest.php` — ownership (`404`), manager gate (`403`), unpublished guard (`422`), happy path + `ai_conversations`/`ai_messages` sync + usage log link, invalid 2-variation output (`422`), usage limits (`429`), hidden `assembled_prompt`, reference ranking/exclusion, refinement prompt, admin validation, legacy brand compatibility, variation promotion, stale cleanup command, dedicated model/temperature/tokens/schema assertions, model override test, and manager-only API prompt inspector endpoint.

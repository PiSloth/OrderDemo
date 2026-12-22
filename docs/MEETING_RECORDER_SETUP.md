# Meeting Recorder & AI Transcription (Brick 1) — Setup Guide

This guide covers environment configuration, queue processing, verified Gemini model details, browser support, and manual testing for **Brick 1: Live Meeting Recorder & AI Transcription**.

## 1. Environment Configuration (`.env`)

Add or customize the following environment variables (defaults are already safe for local/shared hosting):

```dotenv
# Transcription Provider & Model (uses existing GEMINI_API_KEY)
AI_TRANSCRIPTION_PROVIDER=gemini
GEMINI_TRANSCRIPTION_ENABLED=true
GEMINI_TRANSCRIPTION_MODEL=gemini-3.5-flash-lite
GEMINI_TRANSCRIPTION_TIMEOUT=150
GEMINI_TRANSCRIPTION_CONNECT_TIMEOUT=20
GEMINI_TRANSCRIPTION_MAX_OUTPUT_TOKENS=32768
GEMINI_TRANSCRIPTION_RETRY_TIMES=2
GEMINI_TRANSCRIPTION_RETRY_SLEEP_MS=1000

# Private Storage & Reliability Limits
MEETING_AUDIO_DISK=meetings_private
MEETING_CHUNK_TIMESLICE_MS=15000
MEETING_SEGMENT_DURATION_SECONDS=600
MEETING_MAX_RECORDING_SECONDS=14400
MEETING_MAX_CHUNK_BYTES=20971520
MEETING_STALE_TEMP_CHUNK_HOURS=72

# Queue Safety (must exceed Kernel.php --timeout=180)
QUEUE_DATABASE_RETRY_AFTER=240
MEETING_TRANSCRIPTION_QUEUE=default
```

> **Security:** Never expose `GEMINI_API_KEY` in `VITE_*` variables or frontend responses. All audio is stored privately on the `meetings_private` disk (`storage/app/private/meetings`), never under `public/storage`.

## 2. Database & Queue Worker

Run migrations:

```powershell
php artisan migrate
```

In production/shared hosting, the existing scheduler in `app/Console/Kernel.php` drains queued jobs every minute (`queue:work --stop-when-empty --tries=2 --timeout=180 --max-time=50`) and runs `meetings:cleanup-temp-chunks` daily.

For local testing of transcription after stopping a recording, run:

```powershell
php artisan queue:work --stop-when-empty --tries=3 --timeout=165
```

## 3. Verified Gemini Model Options & Limits

Verified against the configured Gemini API project (`generativelanguage.googleapis.com/v1beta`):

| Model | Context / Output | Paid Audio Input / Output (per 1M tokens) | Notes |
|---|---|---|---|
| `gemini-3.5-flash-lite` (default) | 1M / 65K | Configured via project tier | Verified live active default in this Gemini API project for Burmese-English code-switching transcription. |
| `gemini-2.5-flash` | 1M / 65K | \$1.00 / \$2.50 | Legacy model — returns `404 NOT_FOUND` on newer Gemini API projects. |
| `gemini-2.5-flash-lite` | 1M / 65K | \$0.30 / \$0.40 | Legacy model — returns `404 NOT_FOUND` on newer Gemini API projects. |
| `gemini-transcribe-1` | 1M / 262K | \$1.25 / \$7.50 | Dedicated speech-to-text model (up to 8h audio). |

Audio is billed by Gemini at ~32 tokens/second (~1,920 tokens/minute). A 10-minute segment is ~19,200 input tokens.

- **Free Tier caveat:** Content sent under the Google AI Studio free tier may be used by Google to improve products and is subject to stricter RPM/RPD quotas (`429 RESOURCE_EXHAUSTED`). Use a paid tier for confidential business meetings.
- **File cleanup:** Raw audio uploaded to Google's Files API is deleted in a `finally` block immediately after each segment's transcription request finishes.

## 4. Browser Support & Limitations

- **Supported browsers (Phase 1):** Desktop **Google Chrome** and **Microsoft Edge**.
- **Google Meet / Tab Audio sharing:**
  - Chromium requires `{ video: true, audio: true }` to open the screen/tab picker.
  - The app **never records video** — only the extracted audio track is routed through the Web Audio API mixer into an audio-only `MediaRecorder` (`audio/webm;codecs=opus` preferred).
  - Users **must** check **"Also share tab audio"** in the browser picker dialog. If omitted, the UI displays `No Audio Shared` with instructions.
  - Do not manually close the shared tab during recording; stopping sharing ends the system audio track (the microphone continues recording and the UI warns you).
- **No FFmpeg required:** Recordings automatically rotate into standalone 10-minute `.webm` segments in the browser. Each segment is stream-assembled server-side with minimal PHP RAM (`< 1 MB`) and transcribed as an independent chained queue job.
- **No translation:** Transcription uses strict verbatim Burmese/English code-switching instructions, preserving original script and marking unintelligible speech as `[unclear]`.

## 5. Manual Browser Testing Checklist

1. Log in as a user with `ai.access` and open `/ai/meetings`.
2. Click **New Recording**, enter a title (e.g. `Sprint Sync Test`).
3. Click **Connect Microphone** and grant permission; confirm status shows `Connected` and meter moves when speaking.
4. Click **Share System / Tab Audio**, select a Google Meet (or YouTube) tab, enable **"Also share tab audio"**, and confirm status shows `Connected (Audio Only)`.
5. Click **Start Recording** and verify both sources mix into **Combined Recording Mix**.
6. Speak naturally alternating between Burmese and English (e.g., *"ဒီနေ့ sprint review မှာ order module ရဲ့ API latency ကို check လုပ်မယ်"*).
7. Click **Pause**, wait 10 seconds (confirm timer freezes and meters show `Paused`), then **Resume**.
8. Test offline recovery: open Chrome DevTools -> **Network** -> **Offline**, record for 20s, verify pending chunk count increases, then switch back to **Online** and confirm automatic upload catch-up.
9. Click **Stop & Transcribe**, verify redirect to `/ai/meetings/{uuid}`, and run `php artisan queue:work --stop-when-empty`.
10. Verify transcript displays timestamps, keeps Burmese in Myanmar script and English in English without translation, and supports search highlighting, inline editing + saving, Copy, and Export `.txt`.

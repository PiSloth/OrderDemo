/**
 * Shared validation helpers for Training Test free-text / blank answers.
 *
 * Supports the raw answer payload shapes used by TakeTest.jsx,
 * TestPreviewModal.jsx, and TestEvaluationService.php:
 *  - MULTIPLE_CHOICE / TRUE_FALSE: optionId (number/string)
 *  - MULTI_SELECT: number[] / string[]
 *  - SHORT_ANSWER / LONG_ANSWER: string | { text: string, attachments?: array }
 *  - FILL_IN_BLANKS: { values: Record<string, string>, working?: string, attachments?: array }
 *
 * Counts "meaningful" Unicode characters after trimming and removing pure
 * placeholder punctuation/dashes so answers like "-", "---", or "..." count as 0.
 */

const PLACEHOLDER_REGEX = /[-_.\s,;:!?'"()[\]{}/\\]/g;

/**
 * Return the meaningful character length of a string (Unicode code-point aware
 * for Myanmar script and emojis).
 *
 * Examples:
 *  - "" -> 0
 *  - "   " -> 0
 *  - "-" -> 0
 *  - "---" -> 0
 *  - "..." -> 0
 *  - "က" -> 1
 */
export function meaningfulTextLength(value) {
    if (value === null || value === undefined) return 0;
    const str = String(value).trim();
    if (!str) return 0;
    const cleaned = str.replace(PLACEHOLDER_REGEX, '');
    if (!cleaned) return 0;
    return Array.from(cleaned).length;
}

/**
 * Safely extract uploaded photo attachments array from an answer payload.
 */
export function getAnswerAttachments(ans) {
    if (ans && typeof ans === 'object' && !Array.isArray(ans) && Array.isArray(ans.attachments)) {
        return ans.attachments;
    }
    return [];
}

/**
 * Safely extract text value from SHORT_ANSWER / LONG_ANSWER payload.
 */
export function getAnswerText(ans) {
    if (ans && typeof ans === 'object' && !Array.isArray(ans)) {
        return String(ans.text ?? '');
    }
    return ans === null || ans === undefined ? '' : String(ans);
}

/**
 * Return a human-readable validation error message for a single question answer,
 * or null if the answer satisfies all configured required/min-length rules.
 */
export function getQuestionValidationError(q, ans) {
    if (!q) return null;

    const type = q.question_type;
    const cfg = q.answer_config || {};
    const photoCount = getAnswerAttachments(ans).length;
    const hasPhoto = photoCount > 0;

    // Objective types
    if (type === 'MULTI_SELECT') {
        return Array.isArray(ans) && ans.length > 0
            ? null
            : 'Please select at least one option.';
    }
    if (type === 'MULTIPLE_CHOICE' || type === 'TRUE_FALSE') {
        return ans !== undefined && ans !== null && ans !== ''
            ? null
            : 'Please select an answer.';
    }

    // Photo required toggle (applies to SHORT_ANSWER, FILL_IN_BLANKS, LONG_ANSWER)
    if (cfg.allow_photo_upload && cfg.require_photo_upload && !hasPhoto) {
        return 'Please upload at least one photo evidence for this question.';
    }

    if (type === 'SHORT_ANSWER' || type === 'LONG_ANSWER') {
        const isRequired = Boolean(cfg.is_required);
        const minLength = Math.max(0, Number(cfg.min_length) || 0);
        const rawText = getAnswerText(ans);
        const trimmed = rawText.trim();
        const meaningful = meaningfulTextLength(rawText);

        // If photo upload is allowed and user uploaded at least 1 photo AND min_length === 0,
        // the photo satisfies is_required.
        const satisfiedByPhoto = Boolean(cfg.allow_photo_upload) && hasPhoto && minLength === 0;

        if (isRequired && !satisfiedByPhoto && meaningful === 0) {
            if (trimmed.length > 0) {
                return 'Please enter a valid answer (placeholders like "-" or "..." are not accepted).';
            }
            return 'This answer is required.';
        }

        if (minLength > 0) {
            if (isRequired && meaningful < minLength) {
                if (trimmed.length > 0 && meaningful === 0) {
                    return `Please enter at least ${minLength} characters (placeholders like "-" are not accepted).`;
                }
                return `Please enter at least ${minLength} characters (currently ${meaningful}).`;
            }
            if (!isRequired && trimmed.length > 0 && meaningful < minLength) {
                if (meaningful === 0) {
                    return `Please enter at least ${minLength} characters (placeholders like "-" are not accepted).`;
                }
                return `Please enter at least ${minLength} characters (currently ${meaningful}).`;
            }
        }

        return null;
    }

    if (type === 'FILL_IN_BLANKS') {
        const blanks = Array.isArray(cfg.blanks) ? cfg.blanks : [];
        const objAns = ans && typeof ans === 'object' && !Array.isArray(ans) ? ans : {};
        const blankValues = objAns.values || {};
        const rawWorking = String(objAns.working ?? '');
        const trimmedWorking = rawWorking.trim();
        const meaningfulWorking = meaningfulTextLength(rawWorking);

        const workingRequired = Boolean(cfg.require_working && cfg.working_required);
        const workingMinLength = cfg.require_working
            ? Math.max(0, Number(cfg.working_min_length) || 0)
            : 0;

        const hasAnyBlankRequired = blanks.some((b) => Boolean(b?.is_required));
        const hasAnyBlankMin = blanks.some((b) => (Number(b?.min_length) || 0) > 0);
        const hasExplicitRule =
            hasAnyBlankRequired || hasAnyBlankMin || workingRequired || workingMinLength > 0;

        // Check each blank
        for (let i = 0; i < blanks.length; i++) {
            const b = blanks[i];
            const label = b.label ? `"${b.label}"` : `Blank #${i + 1}`;
            const rawVal = String(blankValues[b.key] ?? '');
            const trimmedVal = rawVal.trim();
            const meaningful = meaningfulTextLength(rawVal);
            const bRequired = Boolean(b.is_required);
            const bMin = Math.max(0, Number(b.min_length) || 0);
            const satisfiedByPhoto = Boolean(cfg.allow_photo_upload) && hasPhoto && bMin === 0;

            if (bRequired && !satisfiedByPhoto && meaningful === 0) {
                if (trimmedVal.length > 0) {
                    return `Please enter a valid answer for ${label} (placeholders like "-" are not accepted).`;
                }
                return `${label} is required.`;
            }

            if (bMin > 0) {
                if (bRequired && meaningful < bMin) {
                    if (trimmedVal.length > 0 && meaningful === 0) {
                        return `${label} requires at least ${bMin} characters (placeholders like "-" are not accepted).`;
                    }
                    return `${label} requires at least ${bMin} characters (currently ${meaningful}).`;
                }
                if (!bRequired && trimmedVal.length > 0 && meaningful < bMin) {
                    if (meaningful === 0) {
                        return `${label} requires at least ${bMin} characters (placeholders like "-" are not accepted).`;
                    }
                    return `${label} requires at least ${bMin} characters (currently ${meaningful}).`;
                }
            }
        }

        // Check working textarea
        if (cfg.require_working) {
            const satisfiedWorkingByPhoto =
                Boolean(cfg.allow_photo_upload) && hasPhoto && workingMinLength === 0;

            if (workingRequired && !satisfiedWorkingByPhoto && meaningfulWorking === 0) {
                if (trimmedWorking.length > 0) {
                    return 'Please show your working / steps (placeholders like "-" are not accepted).';
                }
                return 'Step-by-step working is required.';
            }

            if (workingMinLength > 0) {
                if (workingRequired && meaningfulWorking < workingMinLength) {
                    if (trimmedWorking.length > 0 && meaningfulWorking === 0) {
                        return `Step-by-step working requires at least ${workingMinLength} characters (placeholders like "-" are not accepted).`;
                    }
                    return `Step-by-step working requires at least ${workingMinLength} characters (currently ${meaningfulWorking}).`;
                }
                if (!workingRequired && trimmedWorking.length > 0 && meaningfulWorking < workingMinLength) {
                    if (meaningfulWorking === 0) {
                        return `Step-by-step working requires at least ${workingMinLength} characters (placeholders like "-" are not accepted).`;
                    }
                    return `Step-by-step working requires at least ${workingMinLength} characters (currently ${meaningfulWorking}).`;
                }
            }
        }

        // Legacy fallback when no explicit rules exist on a FILL_IN_BLANKS question
        if (!hasExplicitRule && !hasPhoto) {
            const anyBlankFilled = Object.values(blankValues).some(
                (v) => String(v ?? '').trim().length > 0
            );
            if (!anyBlankFilled && trimmedWorking.length === 0) {
                return 'Please fill in at least one blank.';
            }
        }

        return null;
    }

    return null;
}

/**
 * Convenience boolean wrapper returning whether a question is validly answered.
 *
 * For optional free-text questions (no required/min rules and no required photo),
 * returns true once the user types meaningful text or attaches a photo so progress
 * bars still reflect answered vs unanswered questions.
 */
export function isQuestionAnswerValid(q, ans) {
    if (!q) return false;
    const type = q.question_type;
    const cfg = q.answer_config || {};
    const hasPhoto = getAnswerAttachments(ans).length > 0;

    if (type === 'SHORT_ANSWER' || type === 'LONG_ANSWER') {
        const isRequired = Boolean(cfg.is_required);
        const minLength = Math.max(0, Number(cfg.min_length) || 0);
        const requirePhoto = Boolean(cfg.allow_photo_upload && cfg.require_photo_upload);
        if (!isRequired && minLength === 0 && !requirePhoto) {
            return getAnswerText(ans).trim() !== '' || hasPhoto;
        }
    }

    if (type === 'FILL_IN_BLANKS') {
        const blanks = Array.isArray(cfg.blanks) ? cfg.blanks : [];
        const hasRule =
            blanks.some((b) => Boolean(b?.is_required) || (Number(b?.min_length) || 0) > 0) ||
            Boolean(cfg.require_working && (cfg.working_required || (Number(cfg.working_min_length) || 0) > 0)) ||
            Boolean(cfg.allow_photo_upload && cfg.require_photo_upload);

        if (!hasRule) {
            const objAns = ans && typeof ans === 'object' && !Array.isArray(ans) ? ans : {};
            const anyBlank = Object.values(objAns.values || {}).some(
                (v) => String(v ?? '').trim() !== ''
            );
            const hasWorking = String(objAns.working ?? '').trim() !== '';
            return anyBlank || hasWorking || hasPhoto;
        }
    }

    return getQuestionValidationError(q, ans) === null;
}

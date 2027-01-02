import {
  TrainingTestEvidencePhoto,
  TrainingTestQuestion,
} from '../types';

const PLACEHOLDER_REGEX = /[-_.\s,;:!?'"()[\]{}/\\]/g;

/**
 * Return the meaningful character length of a string (Unicode code-point aware
 * for Myanmar script and emojis), rejecting pure placeholders like "-", "---", "...".
 */
export function meaningfulTextLength(value: unknown): number {
  if (value === null || value === undefined) return 0;
  const str = String(value).trim();
  if (!str) return 0;
  const cleaned = str.replace(PLACEHOLDER_REGEX, '');
  if (!cleaned) return 0;
  return Array.from(cleaned).length;
}

export function getAnswerAttachments(ans: unknown): TrainingTestEvidencePhoto[] {
  if (
    ans &&
    typeof ans === 'object' &&
    !Array.isArray(ans) &&
    Array.isArray((ans as { attachments?: unknown }).attachments)
  ) {
    return (ans as { attachments: TrainingTestEvidencePhoto[] }).attachments;
  }
  return [];
}

export function getAnswerText(ans: unknown): string {
  if (ans && typeof ans === 'object' && !Array.isArray(ans)) {
    return String((ans as { text?: unknown }).text ?? '');
  }
  return ans === null || ans === undefined ? '' : String(ans);
}

export function getQuestionValidationError(
  q: TrainingTestQuestion | undefined | null,
  ans: unknown
): string | null {
  if (!q) return null;

  const type = q.question_type;
  const cfg = q.answer_config || {};
  const photoCount = getAnswerAttachments(ans).length;
  const hasPhoto = photoCount > 0;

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

  if (cfg.allow_photo_upload && cfg.require_photo_upload && !hasPhoto) {
    return 'Please upload at least one photo evidence for this question.';
  }

  if (type === 'SHORT_ANSWER' || type === 'LONG_ANSWER') {
    const isRequired = Boolean(cfg.is_required);
    const minLength = Math.max(0, Number(cfg.min_length) || 0);
    const rawText = getAnswerText(ans);
    const trimmed = rawText.trim();
    const meaningful = meaningfulTextLength(rawText);
    const satisfiedByPhoto =
      Boolean(cfg.allow_photo_upload) && hasPhoto && minLength === 0;

    if (isRequired && !satisfiedByPhoto && meaningful === 0) {
      return trimmed.length > 0
        ? 'Please enter a valid answer (placeholders like "-" or "..." are not accepted).'
        : 'This answer is required.';
    }

    if (minLength > 0) {
      if (isRequired && meaningful < minLength) {
        return trimmed.length > 0 && meaningful === 0
          ? `Please enter at least ${minLength} characters (placeholders like "-" are not accepted).`
          : `Please enter at least ${minLength} characters (currently ${meaningful}).`;
      }
      if (!isRequired && trimmed.length > 0 && meaningful < minLength) {
        return meaningful === 0
          ? `Please enter at least ${minLength} characters (placeholders like "-" are not accepted).`
          : `Please enter at least ${minLength} characters (currently ${meaningful}).`;
      }
    }

    return null;
  }

  if (type === 'FILL_IN_BLANKS') {
    const blanks = Array.isArray(cfg.blanks) ? cfg.blanks : [];
    const objAns =
      ans && typeof ans === 'object' && !Array.isArray(ans)
        ? (ans as { values?: Record<string, string>; working?: string })
        : {};
    const blankValues = objAns.values || {};
    const rawWorking = String(objAns.working ?? '');
    const trimmedWorking = rawWorking.trim();
    const meaningfulWorking = meaningfulTextLength(rawWorking);

    const workingRequired = Boolean(cfg.require_working && cfg.working_required);
    const workingMinLength = cfg.require_working
      ? Math.max(0, Number(cfg.working_min_length) || 0)
      : 0;

    const hasExplicitRule =
      blanks.some(
        (b) => Boolean(b?.is_required) || (Number(b?.min_length) || 0) > 0
      ) ||
      workingRequired ||
      workingMinLength > 0;

    for (let i = 0; i < blanks.length; i++) {
      const b = blanks[i];
      const label = b.label ? `"${b.label}"` : `Blank #${i + 1}`;
      const rawVal = String(blankValues[b.key] ?? '');
      const trimmedVal = rawVal.trim();
      const meaningful = meaningfulTextLength(rawVal);
      const bRequired = Boolean(b.is_required);
      const bMin = Math.max(0, Number(b.min_length) || 0);
      const satisfiedByPhoto =
        Boolean(cfg.allow_photo_upload) && hasPhoto && bMin === 0;

      if (bRequired && !satisfiedByPhoto && meaningful === 0) {
        return trimmedVal.length > 0
          ? `Please enter a valid answer for ${label} (placeholders like "-" are not accepted).`
          : `${label} is required.`;
      }

      if (bMin > 0) {
        if (bRequired && meaningful < bMin) {
          return trimmedVal.length > 0 && meaningful === 0
            ? `${label} requires at least ${bMin} characters (placeholders like "-" are not accepted).`
            : `${label} requires at least ${bMin} characters (currently ${meaningful}).`;
        }
        if (!bRequired && trimmedVal.length > 0 && meaningful < bMin) {
          return meaningful === 0
            ? `${label} requires at least ${bMin} characters (placeholders like "-" are not accepted).`
            : `${label} requires at least ${bMin} characters (currently ${meaningful}).`;
        }
      }
    }

    if (cfg.require_working) {
      const satisfiedWorkingByPhoto =
        Boolean(cfg.allow_photo_upload) && hasPhoto && workingMinLength === 0;

      if (workingRequired && !satisfiedWorkingByPhoto && meaningfulWorking === 0) {
        return trimmedWorking.length > 0
          ? 'Please show your working / steps (placeholders like "-" are not accepted).'
          : 'Step-by-step working is required.';
      }

      if (workingMinLength > 0) {
        if (workingRequired && meaningfulWorking < workingMinLength) {
          return trimmedWorking.length > 0 && meaningfulWorking === 0
            ? `Step-by-step working requires at least ${workingMinLength} characters (placeholders like "-" are not accepted).`
            : `Step-by-step working requires at least ${workingMinLength} characters (currently ${meaningfulWorking}).`;
        }
        if (!workingRequired && trimmedWorking.length > 0 && meaningfulWorking < workingMinLength) {
          return meaningfulWorking === 0
            ? `Step-by-step working requires at least ${workingMinLength} characters (placeholders like "-" are not accepted).`
            : `Step-by-step working requires at least ${workingMinLength} characters (currently ${meaningfulWorking}).`;
        }
      }
    }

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

export function isQuestionAnswerValid(
  q: TrainingTestQuestion | undefined | null,
  ans: unknown
): boolean {
  if (!q) return false;
  const type = q.question_type;
  const cfg = q.answer_config || {};
  const hasPhoto = getAnswerAttachments(ans).length > 0;

  if (type === 'SHORT_ANSWER' || type === 'LONG_ANSWER') {
    const isRequired = Boolean(cfg.is_required);
    const minLength = Math.max(0, Number(cfg.min_length) || 0);
    const requirePhoto = Boolean(
      cfg.allow_photo_upload && cfg.require_photo_upload
    );
    if (!isRequired && minLength === 0 && !requirePhoto) {
      return getAnswerText(ans).trim() !== '' || hasPhoto;
    }
  }

  if (type === 'FILL_IN_BLANKS') {
    const blanks = Array.isArray(cfg.blanks) ? cfg.blanks : [];
    const hasRule =
      blanks.some(
        (b) => Boolean(b?.is_required) || (Number(b?.min_length) || 0) > 0
      ) ||
      Boolean(
        cfg.require_working &&
          (cfg.working_required || (Number(cfg.working_min_length) || 0) > 0)
      ) ||
      Boolean(cfg.allow_photo_upload && cfg.require_photo_upload);

    if (!hasRule) {
      const objAns =
        ans && typeof ans === 'object' && !Array.isArray(ans)
          ? (ans as { values?: Record<string, string>; working?: string })
          : {};
      const anyBlank = Object.values(objAns.values || {}).some(
        (v) => String(v ?? '').trim() !== ''
      );
      const hasWorking = String(objAns.working ?? '').trim() !== '';
      return anyBlank || hasWorking || hasPhoto;
    }
  }

  return getQuestionValidationError(q, ans) === null;
}

<?php

namespace App\DocumentIntelligence\Learning;

use App\DocumentIntelligence\Documents\DocumentPermissionService;
use App\Models\AI\AIRagDiagnostic;
use App\Models\AI\AIRagFeedback;
use App\Models\CompanyDocument;
use App\Models\User;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Database\Eloquent\Collection;

class RagFeedbackService
{
    public function __construct(
        protected DocumentPermissionService $permissionService,
    ) {}

    /**
     * Store lightweight employee feedback linked to an exact RAG diagnostic.
     * Always saved as `review_status = pending` — NEVER modifies production retrieval directly.
     *
     * @param  array<string, mixed>  $payload
     */
    public function submit(User $user, array $payload): AIRagFeedback
    {
        $diagnostic = AIRagDiagnostic::findOrFail((int) $payload['diagnostic_id']);

        if ((int) $diagnostic->user_id !== (int) $user->id) {
            throw new AuthorizationException('You can only submit feedback for your own AI answers.');
        }

        $correctedDocId = null;
        $correctedRevId = null;
        if (! empty($payload['corrected_document_uuid'])) {
            $doc = CompanyDocument::query()
                ->where('uuid', (string) $payload['corrected_document_uuid'])
                ->first();

            if (! $doc || ! $this->permissionService->canView($user, $doc)) {
                throw new AuthorizationException('You do not have permission to reference the suggested document.');
            }

            $correctedDocId = (int) $doc->id;
            $correctedRevId = $doc->active_indexed_revision_id
                ? (int) $doc->active_indexed_revision_id
                : ($doc->current_revision_id ? (int) $doc->current_revision_id : null);
        }

        $rating = (string) $payload['rating'];
        $reason = $rating === AIRagFeedback::RATING_NOT_HELPFUL && ! empty($payload['reason'])
            ? (string) $payload['reason']
            : null;

        return AIRagFeedback::updateOrCreate(
            [
                'diagnostic_id' => $diagnostic->id,
                'user_id' => $user->id,
            ],
            [
                'message_id' => $diagnostic->message_id ?? (isset($payload['message_id']) ? (int) $payload['message_id'] : null),
                'rating' => $rating,
                'reason' => $reason,
                'comment' => isset($payload['comment']) ? trim((string) $payload['comment']) ?: null : null,
                'correction_text' => isset($payload['correction_text']) ? trim((string) $payload['correction_text']) ?: null : null,
                'corrected_document_id' => $correctedDocId,
                'corrected_revision_id' => $correctedRevId,
                'review_status' => AIRagFeedback::REVIEW_PENDING,
                'reviewed_by' => null,
                'reviewed_at' => null,
            ]
        );
    }

    /**
     * @return Collection<int, AIRagFeedback>
     */
    public function listMine(User $user, int $limit = 30): Collection
    {
        return AIRagFeedback::query()
            ->where('user_id', $user->id)
            ->with(['diagnostic:id,query_preview,evidence_status,created_at', 'correctedDocument:id,uuid,title'])
            ->orderByDesc('updated_at')
            ->limit(max(1, min(100, $limit)))
            ->get();
    }
}

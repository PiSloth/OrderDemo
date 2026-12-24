<?php

namespace App\DocumentIntelligence\RAG;

use App\DocumentIntelligence\DTOs\CitationDTO;
use App\DocumentIntelligence\DTOs\RetrievedChunkDTO;
use App\DocumentIntelligence\RAG\DTOs\EvidenceAssessmentDTO;
use App\DocumentIntelligence\RAG\DTOs\QueryAnalysisDTO;
use App\DocumentIntelligence\RAG\DTOs\RagValidationResultDTO;
use App\Models\AI\AIConversation;
use App\Models\AI\AIMessage;
use App\Models\AI\AIRagDiagnostic;
use App\Models\User;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;
use Throwable;

class RagDiagnosticsService
{
    /**
     * Record structured RAG telemetry without persisting raw sensitive document chunk bodies.
     * Non-blocking: failures are logged and never break user responses.
     *
     * @param  array<int, RetrievedChunkDTO>  $retrievedCandidates
     * @param  array<int, CitationDTO>  $finalCitations
     */
    public function record(
        string $requestId,
        string $entryPoint,
        ?User $user,
        ?AIConversation $conversation,
        ?AIMessage $message,
        QueryAnalysisDTO $analysis,
        array $retrievedCandidates,
        EvidenceAssessmentDTO $evidence,
        ?RagValidationResultDTO $validation,
        array $finalCitations,
        int $durationMs,
        int $generationInputTokens = 0,
        int $generationOutputTokens = 0,
    ): ?AIRagDiagnostic {
        if (! (bool) config('document_intelligence.rag.diagnostics_enabled', true)) {
            return null;
        }

        try {
            if (! Schema::hasTable('ai_rag_diagnostics')) {
                return null;
            }

            $logPreview = (bool) config('document_intelligence.rag.diagnostics_log_query_preview', true);
            $retrievedDocIds = array_values(array_unique(array_map(
                static fn (RetrievedChunkDTO $c): string => (string) $c->document->uuid,
                $retrievedCandidates
            )));

            $retrievalScores = array_map(static fn (RetrievedChunkDTO $c): array => [
                'document_uuid' => (string) $c->document->uuid,
                'chunk_id' => (int) $c->chunk->id,
                'score' => round($c->score, 4),
                'semantic' => round($c->semanticScore, 4),
                'keyword' => round($c->keywordScore, 4),
                'title' => round($c->titleScore, 4),
                'match_type' => $c->matchType,
                'contact_only' => $c->matchedOnlyContactInfo,
            ], $retrievedCandidates);

            $rerankingScores = array_map(static fn (RetrievedChunkDTO $c): array => [
                'source_index' => $c->sourceIndex,
                'document_uuid' => (string) $c->document->uuid,
                'chunk_id' => (int) $c->chunk->id,
                'rerank_score' => $c->rerankScore !== null ? round($c->rerankScore, 4) : null,
                'subject_ok' => $c->directlyAddressesSubject,
                'action_ok' => $c->directlyAddressesAction,
            ], $evidence->acceptedChunks);

            $citationSummary = array_map(static fn (CitationDTO $c): array => [
                'source_index' => $c->sourceIndex,
                'document_uuid' => $c->documentUuid,
                'chunk_id' => $c->chunkId,
                'version' => $c->versionNumber,
                'page_number' => $c->pageNumber,
            ], $finalCitations);

            return AIRagDiagnostic::create([
                'request_id' => $requestId,
                'user_id' => $user?->id,
                'conversation_id' => $conversation?->id,
                'message_id' => $message?->id,
                'entry_point' => $entryPoint,
                'query_hash' => hash('sha256', $analysis->originalQuery),
                'query_preview' => $logPreview ? Str::limit($analysis->originalQuery, 240, '...') : null,
                'detected_language' => $analysis->detectedLanguage,
                'response_language' => $analysis->responseLanguage,
                'intent' => $analysis->intent,
                'main_entity' => Str::limit($analysis->mainEntity, 80, ''),
                'requested_action' => Str::limit($analysis->requestedAction, 60, ''),
                'retrieved_document_ids' => $retrievedDocIds,
                'retrieval_scores' => $retrievalScores,
                'reranking_scores' => $rerankingScores,
                'rejected_candidates' => $evidence->rejectedCandidates,
                'evidence_status' => $evidence->status,
                'judge_status' => $evidence->judgeStatus,
                'judge_diagnostics' => $evidence->judgeDiagnostics !== [] ? $evidence->judgeDiagnostics : null,
                'final_citations' => $citationSummary,
                'validation_result' => $validation?->toTelemetryArray(),
                'duration_ms' => max(0, $durationMs),
                'judge_input_tokens' => max(0, $evidence->judgeInputTokens),
                'judge_output_tokens' => max(0, $evidence->judgeOutputTokens),
                'generation_input_tokens' => max(0, $generationInputTokens),
                'generation_output_tokens' => max(0, $generationOutputTokens),
                'created_at' => now(),
            ]);
        } catch (Throwable $e) {
            Log::warning('Failed to persist RAG diagnostic telemetry', [
                'request_id' => $requestId,
                'exception' => $e::class,
                'message' => $e->getMessage(),
            ]);

            return null;
        }
    }
}

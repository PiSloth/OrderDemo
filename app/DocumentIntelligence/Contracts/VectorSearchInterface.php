<?php

namespace App\DocumentIntelligence\Contracts;

use App\DocumentIntelligence\DTOs\RetrievedChunkDTO;
use App\Models\User;

interface VectorSearchInterface
{
    /**
     * Retrieve top-K authorized, approved, indexed chunks for $user matching $query.
     *
     * @param  array<string, mixed>  $filters  Optional document_uuid, department_id, category_id
     * @return array<int, RetrievedChunkDTO>
     */
    public function search(User $user, string $query, array $filters = [], int $topK = 6): array;
}

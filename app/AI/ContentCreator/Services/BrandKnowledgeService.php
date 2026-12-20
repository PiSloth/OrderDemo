<?php

namespace App\AI\ContentCreator\Services;

use App\AI\ContentCreator\Exceptions\ContentCreatorException;
use App\Models\AI\BrandKnowledge;
use App\Models\AI\BrandKnowledgeVersion;
use Illuminate\Support\Facades\DB;

class BrandKnowledgeService
{
    public const TEXT_FIELDS = [
        'brand_name',
        'brand_name_spelling',
        'tagline',
        'identity',
        'positioning',
        'personality',
        'brand_story',
        'mission',
        'vision',
        'brand_promise',
        'voice_tone',
        'language_register',
        'english_mixing',
        'emoji_hashtag_policy',
        'target_audience',
        'cultural_considerations',
        'cta_rules',
    ];

    public const LIST_FIELDS = [
        'values',
        'fact_bank',
        'differentiators',
        'preferred_terms',
        'approved_messages',
        'cultural_calendar',
        'mandatory_rules',
        'restricted_terms',
        'sensitive_topics',
    ];

    public const OBJECT_FIELDS = [
        'platform_tone',
    ];

    public const FIELDS = [
        'brand_name',
        'brand_name_spelling',
        'tagline',
        'identity',
        'positioning',
        'personality',
        'brand_story',
        'mission',
        'vision',
        'brand_promise',
        'voice_tone',
        'language_register',
        'english_mixing',
        'emoji_hashtag_policy',
        'target_audience',
        'cultural_considerations',
        'cta_rules',
        'values',
        'fact_bank',
        'differentiators',
        'preferred_terms',
        'approved_messages',
        'cultural_calendar',
        'mandatory_rules',
        'restricted_terms',
        'sensitive_topics',
        'platform_tone',
    ];

    public function current(): BrandKnowledge
    {
        return BrandKnowledge::query()->firstOrCreate(['id' => 1], ['draft_data' => []]);
    }

    public function saveDraft(array $data, int $userId): BrandKnowledge
    {
        $filtered = array_intersect_key($data, array_flip(self::FIELDS));

        return tap($this->current())->update(['draft_data' => $filtered, 'updated_by' => $userId]);
    }

    public function publish(int $userId): BrandKnowledgeVersion
    {
        return DB::transaction(function () use ($userId) {
            $id = $this->current()->id;
            $record = BrandKnowledge::query()->lockForUpdate()->findOrFail($id);
            $draft = is_array($record->draft_data) ? $record->draft_data : [];

            if (trim((string) ($draft['brand_name'] ?? '')) === '') {
                throw new ContentCreatorException('Brand name must be filled in before publishing Brand Knowledge.');
            }

            $version = ((int) $record->versions()->max('version')) + 1;

            $published = BrandKnowledgeVersion::create([
                'brand_knowledge_id' => $record->id,
                'version' => $version,
                'data' => $draft,
                'published_by' => $userId,
                'published_at' => now(),
            ]);

            $record->update(['published_version_id' => $published->id]);

            return $published;
        });
    }

    public function restoreVersionToDraft(int $versionId, int $userId): BrandKnowledge
    {
        $record = $this->current();
        $version = $record->versions()->findOrFail($versionId);

        return $this->saveDraft($version->data ?? [], $userId);
    }
}

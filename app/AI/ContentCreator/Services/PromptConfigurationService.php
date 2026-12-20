<?php

namespace App\AI\ContentCreator\Services;

use App\Models\AI\ContentCreatorPromptConfiguration;
use App\Models\AI\ContentCreatorPromptVersion;
use Illuminate\Support\Facades\DB;

class PromptConfigurationService
{
    public function current(): ContentCreatorPromptConfiguration
    {
        $record = ContentCreatorPromptConfiguration::query()->first();
        if (! $record) {
            $record = ContentCreatorPromptConfiguration::create([
                'name' => 'Default branding prompts',
                'draft_components' => PromptAssembler::DEFAULTS,
            ]);
        }

        return $record;
    }

    public function saveDraft(array $components, int $userId): ContentCreatorPromptConfiguration
    {
        $allowed = array_intersect_key($components, array_flip(array_keys(PromptAssembler::DEFAULTS)));

        return tap($this->current())->update([
            'draft_components' => array_replace_recursive(PromptAssembler::DEFAULTS, $allowed),
            'updated_by' => $userId,
        ]);
    }

    public function publish(int $userId): ContentCreatorPromptVersion
    {
        return DB::transaction(function () use ($userId) {
            $id = $this->current()->id;
            $record = ContentCreatorPromptConfiguration::query()->lockForUpdate()->findOrFail($id);
            $version = ((int) $record->versions()->max('version')) + 1;

            $published = ContentCreatorPromptVersion::create([
                'configuration_id' => $record->id,
                'version' => $version,
                'components' => $record->draft_components ?? PromptAssembler::DEFAULTS,
                'published_by' => $userId,
                'published_at' => now(),
            ]);

            $record->update(['published_version_id' => $published->id]);

            return $published;
        });
    }

    public function restoreVersionToDraft(int $versionId, int $userId): ContentCreatorPromptConfiguration
    {
        $record = $this->current();
        $version = $record->versions()->findOrFail($versionId);

        return $this->saveDraft($version->components ?? PromptAssembler::DEFAULTS, $userId);
    }
}

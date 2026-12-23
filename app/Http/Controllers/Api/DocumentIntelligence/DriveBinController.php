<?php

namespace App\Http\Controllers\Api\DocumentIntelligence;

use App\DocumentIntelligence\Documents\DocumentPermissionService;
use App\Http\Controllers\Controller;
use App\Models\CompanyDocument;
use App\Models\DocumentIntelligence\CompanyKnowledgeSheet;
use App\Models\DocumentIntelligence\CompanyWordDocument;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;

class DriveBinController extends Controller
{
    public function __construct(
        protected DocumentPermissionService $permissionService,
    ) {}

    public function index(Request $request): JsonResponse
    {
        $user = $request->user();
        if (! $this->permissionService->canAccessBin($user)) {
            abort(403, 'Only administrators can access the Drive Bin.');
        }

        $search = trim((string) $request->input('search', ''));

        $files = CompanyDocument::onlyTrashed()
            ->where('source_type', CompanyDocument::SOURCE_FILE)
            ->with(['owner:id,name,department_id', 'owner.department:id,name', 'department:id,name', 'currentRevision'])
            ->when($search !== '', fn ($q) => $q->where('title', 'like', "%{$search}%"))
            ->orderByDesc('deleted_at')
            ->get()
            ->map(static fn (CompanyDocument $doc): array => [
                'type' => 'file',
                'uuid' => $doc->uuid,
                'title' => $doc->title,
                'extension' => $doc->currentRevision?->file_extension ?: 'file',
                'file_size_bytes' => $doc->currentRevision?->file_size_bytes,
                'owner_name' => $doc->owner?->name ?? '—',
                'department_id' => $doc->department_id ?? $doc->owner?->department_id,
                'department_name' => $doc->department?->name ?? $doc->owner?->department?->name ?? 'Unassigned / Organization',
                'deleted_at' => $doc->deleted_at?->toISOString(),
            ]);

        $wordDocs = CompanyWordDocument::onlyTrashed()
            ->with(['owner:id,name,department_id', 'owner.department:id,name', 'department:id,name'])
            ->when($search !== '', fn ($q) => $q->where('title', 'like', "%{$search}%"))
            ->orderByDesc('deleted_at')
            ->get()
            ->map(static fn (CompanyWordDocument $doc): array => [
                'type' => 'word',
                'uuid' => $doc->uuid,
                'title' => $doc->title,
                'extension' => 'docx',
                'file_size_bytes' => null,
                'owner_name' => $doc->owner?->name ?? '—',
                'department_id' => $doc->department_id ?? $doc->owner?->department_id,
                'department_name' => $doc->department?->name ?? $doc->owner?->department?->name ?? 'Unassigned / Organization',
                'deleted_at' => $doc->deleted_at?->toISOString(),
            ]);

        $sheets = CompanyKnowledgeSheet::onlyTrashed()
            ->with(['owner:id,name,department_id', 'owner.department:id,name', 'department:id,name'])
            ->when($search !== '', fn ($q) => $q->where('title', 'like', "%{$search}%"))
            ->orderByDesc('deleted_at')
            ->get()
            ->map(static fn (CompanyKnowledgeSheet $sheet): array => [
                'type' => 'sheet',
                'uuid' => $sheet->uuid,
                'title' => $sheet->title,
                'extension' => 'xlsx',
                'file_size_bytes' => null,
                'owner_name' => $sheet->owner?->name ?? '—',
                'department_id' => $sheet->department_id ?? $sheet->owner?->department_id,
                'department_name' => $sheet->department?->name ?? $sheet->owner?->department?->name ?? 'Unassigned / Organization',
                'deleted_at' => $sheet->deleted_at?->toISOString(),
            ]);

        $merged = $files->concat($wordDocs)->concat($sheets)
            ->sortByDesc('deleted_at')
            ->values();

        return response()->json([
            'data' => $merged,
        ]);
    }

    public function restore(Request $request, string $type, string $uuid): JsonResponse
    {
        $user = $request->user();
        if (! $this->permissionService->canAccessBin($user)) {
            abort(403, 'Only administrators can restore items from the Bin.');
        }

        if ($type === 'file') {
            $doc = CompanyDocument::onlyTrashed()->where('uuid', $uuid)->firstOrFail();
            CompanyDocument::withoutSyncingToSearch(function () use ($doc, $user): void {
                $doc->restore();
                $doc->forceFill(['updated_by' => $user->id])->save();
            });
        } elseif ($type === 'word') {
            $doc = CompanyWordDocument::onlyTrashed()->where('uuid', $uuid)->firstOrFail();
            $doc->restore();
            $doc->forceFill(['updated_by' => $user->id])->save();
        } elseif ($type === 'sheet') {
            $sheet = CompanyKnowledgeSheet::onlyTrashed()->where('uuid', $uuid)->firstOrFail();
            $sheet->restore();
            $sheet->forceFill(['updated_by' => $user->id])->save();
        } else {
            abort(422, 'Unsupported bin item type.');
        }

        return response()->json([
            'message' => 'Item restored to Company Drive.',
        ]);
    }

    public function forceDelete(Request $request, string $type, string $uuid): JsonResponse
    {
        $user = $request->user();
        if (! $this->permissionService->canAccessBin($user)) {
            abort(403, 'Only administrators can permanently delete items from the Bin.');
        }

        if ($type === 'file') {
            $doc = CompanyDocument::onlyTrashed()->with('revisions')->where('uuid', $uuid)->firstOrFail();
            $defaultDisk = (string) config('document_intelligence.storage_disk', 'documents_private');

            foreach ($doc->revisions as $rev) {
                if ($rev->storage_path) {
                    $disk = $rev->storage_disk ?: $defaultDisk;
                    try {
                        if (Storage::disk($disk)->exists($rev->storage_path)) {
                            Storage::disk($disk)->delete($rev->storage_path);
                        }
                    } catch (\Throwable) {
                        // Best-effort private file cleanup
                    }
                }
            }

            CompanyDocument::withoutSyncingToSearch(function () use ($doc): void {
                $doc->forceDelete();
            });
        } elseif ($type === 'word') {
            $doc = CompanyWordDocument::onlyTrashed()->where('uuid', $uuid)->firstOrFail();
            $doc->forceDelete();
        } elseif ($type === 'sheet') {
            $sheet = CompanyKnowledgeSheet::onlyTrashed()->where('uuid', $uuid)->firstOrFail();
            $sheet->forceDelete();
        } else {
            abort(422, 'Unsupported bin item type.');
        }

        return response()->json([
            'message' => 'Item permanently deleted.',
        ]);
    }
}

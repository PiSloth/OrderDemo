<?php

namespace App\Http\Controllers\Api\DocumentIntelligence;

use App\DocumentIntelligence\Permissions\DrivePermissionResolver;
use App\Http\Controllers\Controller;
use App\Models\CompanyDocument;
use App\Models\DocumentIntelligence\CompanyDocumentFolder;
use App\Models\DocumentIntelligence\CompanyDriveComment;
use App\Models\DocumentIntelligence\CompanyKnowledgeSheet;
use App\Models\DocumentIntelligence\CompanyWordDocument;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class DriveCommentController extends Controller
{
    public function __construct(
        protected DrivePermissionResolver $resolver,
    ) {}

    public function index(Request $request, string $type, string $identifier): JsonResponse
    {
        $user = $request->user();
        $item = $this->resolveItemOrFail($type, $identifier);
        $access = $this->resolver->resolveForUser($user, $item, $type);

        if (! $access['can_view']) {
            abort(403, 'You do not have permission to view comments on this item.');
        }

        $comments = CompanyDriveComment::query()
            ->with(['user:id,name,email,profile_photo_path', 'resolver:id,name'])
            ->where('item_type', $type)
            ->where('item_id', $item->id)
            ->orderBy('created_at')
            ->orderBy('id')
            ->get()
            ->map(fn (CompanyDriveComment $c): array => $this->serializeComment($c, $user, (bool) $access['can_edit']))
            ->values();

        return response()->json([
            'data' => $comments,
            'can_comment' => (bool) $access['can_comment'],
        ]);
    }

    public function store(Request $request, string $type, string $identifier): JsonResponse
    {
        $user = $request->user();
        $item = $this->resolveItemOrFail($type, $identifier);
        $access = $this->resolver->resolveForUser($user, $item, $type);

        if (! $access['can_comment']) {
            abort(403, 'You need Commenter or Editor permission to add comments.');
        }

        $validated = $request->validate([
            'body' => ['required', 'string', 'max:4000'],
        ]);

        $comment = CompanyDriveComment::create([
            'item_type' => $type,
            'item_id' => $item->id,
            'user_id' => $user->id,
            'body' => trim($validated['body']),
        ]);

        $comment->load(['user:id,name,email,profile_photo_path', 'resolver:id,name']);

        return response()->json([
            'message' => 'Comment posted.',
            'data' => $this->serializeComment($comment, $user, (bool) $access['can_edit']),
        ], 201);
    }

    public function toggleResolve(Request $request, CompanyDriveComment $comment): JsonResponse
    {
        $user = $request->user();
        $item = $this->resolveItemByIdOrFail($comment->item_type, (int) $comment->item_id);
        $access = $this->resolver->resolveForUser($user, $item, $comment->item_type);

        if (! $access['can_comment']) {
            abort(403, 'You need Commenter or Editor permission to resolve comments.');
        }

        if ($comment->resolved_at) {
            $comment->forceFill(['resolved_at' => null, 'resolved_by' => null])->save();
        } else {
            $comment->forceFill(['resolved_at' => now(), 'resolved_by' => $user->id])->save();
        }

        $comment->load(['user:id,name,email,profile_photo_path', 'resolver:id,name']);

        return response()->json([
            'message' => $comment->resolved_at ? 'Comment resolved.' : 'Comment reopened.',
            'data' => $this->serializeComment($comment, $user, (bool) $access['can_edit']),
        ]);
    }

    public function destroy(Request $request, CompanyDriveComment $comment): JsonResponse
    {
        $user = $request->user();
        $item = $this->resolveItemByIdOrFail($comment->item_type, (int) $comment->item_id);
        $access = $this->resolver->resolveForUser($user, $item, $comment->item_type);

        $isAuthor = (int) $comment->user_id === (int) $user->id;
        if (! $isAuthor && ! $access['can_edit']) {
            abort(403, 'You can only delete your own comments unless you have Editor access.');
        }

        $comment->delete();

        return response()->json([
            'message' => 'Comment deleted.',
        ]);
    }

    protected function resolveItemOrFail(string $type, string $identifier): Model
    {
        return match ($type) {
            DrivePermissionResolver::TYPE_FOLDER => CompanyDocumentFolder::query()->whereKey((int) $identifier)->firstOrFail(),
            DrivePermissionResolver::TYPE_DOCUMENT => CompanyDocument::query()->where('uuid', $identifier)->firstOrFail(),
            DrivePermissionResolver::TYPE_SHEET => CompanyKnowledgeSheet::query()->where('uuid', $identifier)->firstOrFail(),
            DrivePermissionResolver::TYPE_WORD => CompanyWordDocument::query()->where('uuid', $identifier)->firstOrFail(),
            default => abort(404, 'Unsupported item type.'),
        };
    }

    protected function resolveItemByIdOrFail(string $type, int $id): Model
    {
        return match ($type) {
            DrivePermissionResolver::TYPE_FOLDER => CompanyDocumentFolder::findOrFail($id),
            DrivePermissionResolver::TYPE_DOCUMENT => CompanyDocument::findOrFail($id),
            DrivePermissionResolver::TYPE_SHEET => CompanyKnowledgeSheet::findOrFail($id),
            DrivePermissionResolver::TYPE_WORD => CompanyWordDocument::findOrFail($id),
            default => abort(404, 'Unsupported item type.'),
        };
    }

    /**
     * @return array<string, mixed>
     */
    protected function serializeComment(CompanyDriveComment $comment, $user, bool $canEditItem): array
    {
        return [
            'id' => $comment->id,
            'item_type' => $comment->item_type,
            'item_id' => $comment->item_id,
            'body' => $comment->body,
            'user' => $comment->user ? [
                'id' => (int) $comment->user->id,
                'name' => (string) $comment->user->name,
                'email' => (string) $comment->user->email,
            ] : null,
            'resolved_at' => $comment->resolved_at?->toISOString(),
            'resolver' => $comment->resolver ? [
                'id' => (int) $comment->resolver->id,
                'name' => (string) $comment->resolver->name,
            ] : null,
            'can_delete' => (int) $comment->user_id === (int) $user->id || $canEditItem,
            'created_at' => $comment->created_at?->toISOString(),
            'updated_at' => $comment->updated_at?->toISOString(),
        ];
    }
}

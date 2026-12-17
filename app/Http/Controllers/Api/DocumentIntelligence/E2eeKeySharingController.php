<?php

namespace App\Http\Controllers\Api\DocumentIntelligence;

use App\DocumentIntelligence\Sheets\KnowledgeSheetService;
use App\DocumentIntelligence\Sheets\SheetPermissionService;
use App\DocumentIntelligence\WordDocs\WordDocumentPermissionService;
use App\DocumentIntelligence\WordDocs\WordDocumentService;
use App\Http\Controllers\Controller;
use App\Models\DocumentIntelligence\CompanyKnowledgeSheet;
use App\Models\DocumentIntelligence\CompanyWordDocument;
use App\Models\Security\DocumentEncryptionKeyGrant;
use App\Models\Security\UserEncryptionKey;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class E2eeKeySharingController extends Controller
{
    public function __construct(
        protected WordDocumentService $wordService,
        protected WordDocumentPermissionService $wordPermissionService,
        protected KnowledgeSheetService $sheetService,
        protected SheetPermissionService $sheetPermissionService,
    ) {}

    /**
     * Get the authenticated user's own E2EE keypair vault (public key + encrypted private key).
     */
    public function myKey(Request $request): JsonResponse
    {
        $key = UserEncryptionKey::query()->where('user_id', $request->user()->id)->first();

        return response()->json([
            'data' => $key ? [
                'algorithm' => $key->algorithm,
                'public_key_jwk' => $key->public_key_jwk,
                'encrypted_private_key' => $key->encrypted_private_key,
                'key_metadata' => $key->key_metadata,
                'updated_at' => $key->updated_at?->toISOString(),
            ] : null,
        ]);
    }

    /**
     * Register or update the authenticated user's E2EE keypair vault.
     * The private key MUST already be encrypted in the browser; server never sees plaintext keys.
     */
    public function storeMyKey(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'algorithm' => ['sometimes', 'string', 'in:RSA-OAEP-256'],
            'public_key_jwk' => ['required', 'array'],
            'public_key_jwk.kty' => ['required', 'string', 'in:RSA'],
            'public_key_jwk.n' => ['required', 'string'],
            'public_key_jwk.e' => ['required', 'string'],
            'encrypted_private_key' => ['required', 'string', 'min:32'],
            'key_metadata' => ['required', 'array'],
            'key_metadata.salt' => ['required', 'string'],
            'key_metadata.iv' => ['required', 'string'],
            'key_metadata.kdf_iterations' => ['required', 'integer', 'min:100000', 'max:2000000'],
        ]);

        // Guard: never accept plaintext private key fields (d, p, q, dp, dq, qi) in public_key_jwk
        $rawPublicJwk = (array) $request->input('public_key_jwk', []);
        foreach (['d', 'p', 'q', 'dp', 'dq', 'qi'] as $privateParam) {
            if (array_key_exists($privateParam, $rawPublicJwk)) {
                return response()->json([
                    'message' => 'Public JWK must not contain private key parameters.',
                ], 422);
            }
        }

        $key = UserEncryptionKey::updateOrCreate(
            ['user_id' => $request->user()->id],
            [
                'algorithm' => $validated['algorithm'] ?? 'RSA-OAEP-256',
                'public_key_jwk' => [
                    'kty' => $validated['public_key_jwk']['kty'],
                    'n' => $validated['public_key_jwk']['n'],
                    'e' => $validated['public_key_jwk']['e'],
                    'alg' => $validated['public_key_jwk']['alg'] ?? 'RSA-OAEP-256',
                    'ext' => true,
                    'key_ops' => ['wrapKey', 'encrypt'],
                ],
                'encrypted_private_key' => $validated['encrypted_private_key'],
                'key_metadata' => [
                    'salt' => $validated['key_metadata']['salt'],
                    'iv' => $validated['key_metadata']['iv'],
                    'kdf' => 'PBKDF2-SHA-256',
                    'kdf_iterations' => (int) $validated['key_metadata']['kdf_iterations'],
                    'format_version' => 1,
                ],
            ]
        );

        return response()->json([
            'data' => [
                'algorithm' => $key->algorithm,
                'public_key_jwk' => $key->public_key_jwk,
                'encrypted_private_key' => $key->encrypted_private_key,
                'key_metadata' => $key->key_metadata,
                'updated_at' => $key->updated_at?->toISOString(),
            ],
        ], 201);
    }

    /**
     * List public keys of active employees who have initialized their E2EE keypair.
     */
    public function publicKeys(): JsonResponse
    {
        $keys = UserEncryptionKey::query()
            ->with(['user:id,name,email,suspended'])
            ->get()
            ->filter(fn (UserEncryptionKey $k) => $k->user && ! (bool) ($k->user->suspended ?? false))
            ->map(fn (UserEncryptionKey $k): array => [
                'user_id' => $k->user_id,
                'name' => $k->user->name,
                'email' => $k->user->email,
                'algorithm' => $k->algorithm,
                'public_key_jwk' => $k->public_key_jwk,
            ])
            ->values();

        return response()->json(['data' => $keys]);
    }

    /**
     * List key grants for a document.
     * - Any user with canView receives their own active wrapped_dek (if granted).
     * - Managers/owners also receive the list of all active collaborator grants.
     */
    public function listGrants(Request $request, string $type, string $uuid): JsonResponse
    {
        [$target, $canView, $canManage] = $this->resolveTargetAndAccess($request->user(), $type, $uuid);
        abort_unless($canView, 403, 'You do not have permission to view this document.');

        $myGrant = DocumentEncryptionKeyGrant::query()
            ->where('target_type', $type)
            ->where('target_id', $target->id)
            ->where('user_id', $request->user()->id)
            ->whereNull('revoked_at')
            ->first();

        $grants = [];
        if ($canManage) {
            $grants = DocumentEncryptionKeyGrant::query()
                ->with(['user:id,name,email', 'grantedBy:id,name'])
                ->where('target_type', $type)
                ->where('target_id', $target->id)
                ->whereNull('revoked_at')
                ->orderByDesc('updated_at')
                ->get()
                ->map(static fn (DocumentEncryptionKeyGrant $g): array => [
                    'id' => $g->id,
                    'user_id' => $g->user_id,
                    'user_name' => $g->user?->name ?? "User #{$g->user_id}",
                    'user_email' => $g->user?->email ?? '',
                    'wrap_algorithm' => $g->wrap_algorithm,
                    'granted_by_name' => $g->grantedBy?->name ?? 'System',
                    'updated_at' => $g->updated_at?->toISOString(),
                ])
                ->values()
                ->all();
        }

        return response()->json([
            'data' => [
                'my_grant' => $myGrant ? [
                    'wrapped_dek' => $myGrant->wrapped_dek,
                    'wrap_algorithm' => $myGrant->wrap_algorithm,
                    'updated_at' => $myGrant->updated_at?->toISOString(),
                ] : null,
                'grants' => $grants,
            ],
        ]);
    }

    /**
     * Grant a wrapped document DEK to an authorized collaborator.
     */
    public function storeGrant(Request $request, string $type, string $uuid): JsonResponse
    {
        [$target, , $canManage] = $this->resolveTargetAndAccess($request->user(), $type, $uuid);
        abort_unless($canManage, 403, 'Only owners or managers can share E2EE document keys.');

        $validated = $request->validate([
            'user_id' => ['required', 'integer', 'exists:users,id'],
            'wrapped_dek' => ['required', 'string', 'min:32'],
            'wrap_algorithm' => ['sometimes', 'string', 'in:RSA-OAEP-256'],
        ]);

        $recipient = User::findOrFail((int) $validated['user_id']);
        $recipientCanView = $type === DocumentEncryptionKeyGrant::TARGET_WORD
            ? $this->wordPermissionService->canView($recipient, $target)
            : $this->sheetPermissionService->canView($recipient, $target);

        abort_unless($recipientCanView, 403, 'Recipient must have document View permission before receiving an E2EE key.');

        $grant = DocumentEncryptionKeyGrant::updateOrCreate(
            [
                'target_type' => $type,
                'target_id' => $target->id,
                'user_id' => $recipient->id,
            ],
            [
                'wrapped_dek' => $validated['wrapped_dek'],
                'wrap_algorithm' => $validated['wrap_algorithm'] ?? 'RSA-OAEP-256',
                'granted_by' => $request->user()->id,
                'revoked_at' => null,
            ]
        );

        return response()->json([
            'data' => [
                'id' => $grant->id,
                'user_id' => $grant->user_id,
                'user_name' => $recipient->name,
                'user_email' => $recipient->email,
                'wrap_algorithm' => $grant->wrap_algorithm,
                'granted_by_name' => $request->user()->name,
                'updated_at' => $grant->updated_at?->toISOString(),
            ],
        ], 201);
    }

    /**
     * Revoke a collaborator's E2EE key grant.
     */
    public function revokeGrant(Request $request, string $type, string $uuid, int $userId): JsonResponse
    {
        [$target, , $canManage] = $this->resolveTargetAndAccess($request->user(), $type, $uuid);
        abort_unless($canManage, 403, 'Only owners or managers can revoke E2EE document keys.');

        DocumentEncryptionKeyGrant::query()
            ->where('target_type', $type)
            ->where('target_id', $target->id)
            ->where('user_id', $userId)
            ->delete();

        return response()->json(['revoked' => true]);
    }

    /**
     * @return array{0: CompanyWordDocument|CompanyKnowledgeSheet, 1: bool, 2: bool}
     */
    protected function resolveTargetAndAccess(User $user, string $type, string $uuid): array
    {
        if ($type === DocumentEncryptionKeyGrant::TARGET_WORD) {
            $doc = $this->wordService->findByUuidOrFail($uuid);
            return [
                $doc,
                $this->wordPermissionService->canView($user, $doc),
                $this->wordPermissionService->canManage($user, $doc),
            ];
        }

        if ($type === DocumentEncryptionKeyGrant::TARGET_SHEET) {
            $sheet = $this->sheetService->findByUuidOrFail($uuid);
            return [
                $sheet,
                $this->sheetPermissionService->canView($user, $sheet),
                $this->sheetPermissionService->canManage($user, $sheet),
            ];
        }

        abort(404, 'Unsupported E2EE target type.');
    }
}

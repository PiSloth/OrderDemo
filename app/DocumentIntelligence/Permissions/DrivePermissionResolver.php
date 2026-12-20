<?php

namespace App\DocumentIntelligence\Permissions;

use App\DocumentIntelligence\Governance\DrivePolicyService;
use App\Models\CompanyDocument;
use Carbon\Carbon;
use App\Models\Department;
use App\Models\DocumentIntelligence\CompanyDocumentFolder;
use App\Models\DocumentIntelligence\CompanyDriveAccessRemoval;
use App\Models\DocumentIntelligence\CompanyKnowledgeSheet;
use App\Models\DocumentIntelligence\CompanyWordDocument;
use App\Models\User;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Facades\DB;
use Spatie\Permission\Models\Role;

class DrivePermissionResolver
{
    public const ROLE_NONE = 'none';
    public const ROLE_VIEWER = 'viewer';
    public const ROLE_COMMENTER = 'commenter';
    public const ROLE_EDITOR = 'editor';
    public const ROLE_OWNER = 'owner';

    public const GENERAL_RESTRICTED = 'restricted';
    public const GENERAL_DEPARTMENT = 'department';
    public const GENERAL_ORGANIZATION = 'organization';
    public const GENERAL_ANYONE_WITH_LINK = 'anyone_with_link';

    public const TYPE_FOLDER = 'folder';
    public const TYPE_DOCUMENT = 'document';
    public const TYPE_SHEET = 'sheet';
    public const TYPE_WORD = 'word';

    /** @var array<string, bool|null> */
    public const DEFAULT_SECURITY_CONTROLS = [
        'allow_download' => true,
        'allow_export' => true,
        'allow_print' => true,
        'allow_copy' => true,
        'allow_duplicate' => true,
        'allow_review' => null,       // null = true for editor, false for viewer/commenter
        'allow_fill_forms' => null,   // null = true for editor, false for viewer/commenter
        'allow_modify_filter' => true,
        'allow_chat' => true,
        'allow_ai_summarize' => true,
        'apply_restrictions_to_editors' => false,
    ];

    /** @var list<string> */
    public const ACTION_PERMISSION_KEYS = [
        'can_download',
        'can_export',
        'can_print',
        'can_copy',
        'can_duplicate',
        'can_review',
        'can_fill_forms',
        'can_modify_filter',
        'can_chat',
        'can_summarize',
    ];

    /** @var array<string, int> */
    private const ROLE_RANK = [
        self::ROLE_NONE => 0,
        self::ROLE_VIEWER => 1,
        self::ROLE_COMMENTER => 2,
        self::ROLE_EDITOR => 3,
        self::ROLE_OWNER => 4,
    ];

    /** @var array<string, int> */
    private const GENERAL_ACCESS_RANK = [
        self::GENERAL_RESTRICTED => 0,
        self::GENERAL_DEPARTMENT => 1,
        self::GENERAL_ORGANIZATION => 2,
        self::GENERAL_ANYONE_WITH_LINK => 3,
    ];

    /** @var array<int, CompanyDocumentFolder>|null */
    protected static ?array $folderGraph = null;

    /** @var array<int, array<int, CompanyDriveAccessRemoval>>|null */
    protected static ?array $folderRemovals = null;

    /** @var array<int, array<int, int>> */
    protected static array $userRoleIdsCache = [];

    public function flushCache(): void
    {
        self::$folderGraph = null;
        self::$folderRemovals = null;
        self::$userRoleIdsCache = [];
        DrivePolicyService::flushCache();
    }

    protected function policyService(): DrivePolicyService
    {
        return app(DrivePolicyService::class);
    }

    /**
     * Resolve inherited governance state (sensitivity, watermark, reauth, lock, branch/IP restrictions, policy ceilings).
     *
     * @param  array<int, array{type: string, model: Model}>  $chain
     * @return array<string, mixed>
     */
    public function resolveGovernanceState(array $chain, ?int $departmentId = null): array
    {
        $sensitivity = null;
        $sensitivityRank = -1;
        $watermarkExplicit = null;
        $requireReauth = false;
        $isLocked = false;
        $lockedBy = null;
        $lockedAt = null;
        $lockReason = null;
        $lockedViaFolder = false;
        $editorsCanShare = false;
        $allowedBranchIds = null;
        $allowedIpCidrs = null;
        $lastIndex = count($chain) - 1;

        foreach ($chain as $idx => $entry) {
            $node = $entry['model'];
            $isSelf = ($idx === $lastIndex);

            $nodeLabel = DrivePolicyService::sanitizeSensitivityLabel($node->sensitivity_label ?? null);
            $nodeRank = DrivePolicyService::sensitivityRank($nodeLabel);
            if ($nodeRank > $sensitivityRank) {
                $sensitivityRank = $nodeRank;
                $sensitivity = $nodeLabel;
            }

            if ($node->watermark_enabled !== null) {
                $watermarkExplicit = (bool) $node->watermark_enabled;
            }

            if ((bool) ($node->require_reauth ?? false)) {
                $requireReauth = true;
            }

            if ((bool) ($node->is_locked ?? false) && ! $isLocked) {
                $isLocked = true;
                $lockedBy = $node->locked_by ? (int) $node->locked_by : null;
                $lockedAt = $node->locked_at ? Carbon::parse($node->locked_at)->toISOString() : null;
                $lockReason = $node->lock_reason ? (string) $node->lock_reason : null;
                $lockedViaFolder = ! $isSelf;
            }

            if ($isSelf) {
                $editorsCanShare = (bool) ($node->editors_can_share ?? false);
            } elseif ((bool) ($node->editors_can_share ?? false)) {
                $editorsCanShare = true;
            }

            $nodeBranches = DrivePolicyService::sanitizeBranchIds(is_array($node->allowed_branch_ids ?? null) ? $node->allowed_branch_ids : null);
            if ($nodeBranches !== null) {
                $allowedBranchIds = $allowedBranchIds === null
                    ? $nodeBranches
                    : array_values(array_intersect($allowedBranchIds, $nodeBranches));
            }

            $nodeCidrs = DrivePolicyService::sanitizeIpCidrs(is_array($node->allowed_ip_cidrs ?? null) ? $node->allowed_ip_cidrs : null);
            if ($nodeCidrs !== null) {
                $allowedIpCidrs = $nodeCidrs;
            }
        }

        $policyCeilings = $this->policyService()->effectivePolicyForDepartment($departmentId);

        if ($sensitivity === 'strictly_confidential') {
            $requireReauth = true;
        }

        $watermarkEnabled = (bool) ($watermarkExplicit ?? false)
            || in_array($sensitivity, ['confidential', 'strictly_confidential'], true)
            || (bool) ($policyCeilings['enforce_watermark'] ?? false);

        return [
            'sensitivity_label' => $sensitivity,
            'watermark_enabled' => $watermarkEnabled,
            'require_reauth' => $requireReauth,
            'is_locked' => $isLocked,
            'locked_by' => $lockedBy,
            'locked_at' => $lockedAt,
            'lock_reason' => $lockReason,
            'locked_via_folder' => $lockedViaFolder,
            'editors_can_share' => $editorsCanShare,
            'allowed_branch_ids' => $allowedBranchIds,
            'allowed_ip_cidrs' => $allowedIpCidrs,
            'policy_ceilings' => $policyCeilings,
        ];
    }

    protected function isGrantExpired(Model $grant): bool
    {
        $raw = $grant->expires_at ?? null;
        if ($raw === null || $raw === '') {
            return false;
        }
        try {
            return Carbon::parse($raw)->isPast();
        } catch (\Throwable) {
            return false;
        }
    }

    public function isGlobalManager(User $user): bool
    {
        if ((bool) ($user->suspended ?? false)) {
            return false;
        }

        return $this->safeHasRole($user, 'super_admin')
            || $this->safeCan($user, 'di.documents.manage');
    }

    public function isOwner(User $user, Model $item, string $itemType): bool
    {
        $userId = (int) $user->id;

        if ($itemType === self::TYPE_FOLDER) {
            return (int) ($item->created_by ?? 0) === $userId;
        }

        return ((int) ($item->owner_id ?? 0) === $userId)
            || ((int) ($item->created_by ?? 0) === $userId);
    }

    public static function roleRank(string $role): int
    {
        return self::ROLE_RANK[$role] ?? 0;
    }

    public static function normalizeRole(string $role): string
    {
        return match (strtolower(trim($role))) {
            self::ROLE_EDITOR, 'manage', 'manager' => self::ROLE_EDITOR,
            self::ROLE_COMMENTER, 'comment' => self::ROLE_COMMENTER,
            self::ROLE_VIEWER, 'view', 'reader' => self::ROLE_VIEWER,
            default => self::ROLE_VIEWER,
        };
    }

    /**
     * Normalize role from a grant payload array (supports legacy boolean flags).
     *
     * @param  array<string, mixed>  $grant
     */
    public function normalizeRoleFromGrant(array $grant): string
    {
        if (! empty($grant['role']) && is_string($grant['role'])) {
            $r = strtolower(trim($grant['role']));
            if (in_array($r, [self::ROLE_VIEWER, self::ROLE_COMMENTER, self::ROLE_EDITOR], true)) {
                return $r;
            }
        }

        if (! empty($grant['can_manage']) || ! empty($grant['can_edit'])) {
            return self::ROLE_EDITOR;
        }

        return self::ROLE_VIEWER;
    }

    public function effectiveGeneralAccess(Model $item): string
    {
        $ga = (string) ($item->general_access ?? '');
        if (in_array($ga, [
            self::GENERAL_RESTRICTED,
            self::GENERAL_DEPARTMENT,
            self::GENERAL_ORGANIZATION,
            self::GENERAL_ANYONE_WITH_LINK,
        ], true)) {
            return $ga;
        }

        return match ((string) ($item->visibility ?? self::GENERAL_RESTRICTED)) {
            'company' => self::GENERAL_ORGANIZATION,
            'department' => self::GENERAL_DEPARTMENT,
            default => self::GENERAL_RESTRICTED,
        };
    }

    /**
     * Sanitize item-level security_controls payload to allowed canonical keys.
     *
     * @param  array<string, mixed>|null  $raw
     * @return array<string, bool|null>
     */
    public static function sanitizeSecurityControls(?array $raw): array
    {
        if (! is_array($raw)) {
            return [];
        }

        $clean = [];
        foreach (self::DEFAULT_SECURITY_CONTROLS as $key => $default) {
            if (! array_key_exists($key, $raw)) {
                continue;
            }
            $value = $raw[$key];
            if ($value === null) {
                if (in_array($key, ['allow_review', 'allow_fill_forms'], true)) {
                    $clean[$key] = null;
                }
                continue;
            }
            $clean[$key] = (bool) $value;
        }

        return $clean;
    }

    /**
     * Sanitize per-grant action_permissions overrides (omitting null keys).
     *
     * @param  array<string, mixed>|null  $raw
     * @return array<string, bool>
     */
    public static function sanitizeActionPermissions(?array $raw): array
    {
        if (! is_array($raw)) {
            return [];
        }

        $clean = [];
        foreach (self::ACTION_PERMISSION_KEYS as $key) {
            if (! array_key_exists($key, $raw) || $raw[$key] === null) {
                continue;
            }
            $clean[$key] = (bool) $raw[$key];
        }

        return $clean;
    }

    /**
     * Resolve effective security_controls policy along an ancestor chain (top-down).
     * Limited Access on a child resets inherited controls before applying its own.
     *
     * @param  array<int, array{type: string, model: Model}>  $chain
     * @return array<string, bool|null>
     */
    public function resolveSecurityControls(array $chain): array
    {
        $effective = self::DEFAULT_SECURITY_CONTROLS;

        foreach ($chain as $idx => $entry) {
            $node = $entry['model'];
            if ($idx > 0 && (bool) ($node->limited_access ?? false)) {
                $effective = self::DEFAULT_SECURITY_CONTROLS;
            }
            $nodeControls = is_array($node->security_controls ?? null) ? $node->security_controls : [];
            foreach (self::DEFAULT_SECURITY_CONTROLS as $key => $default) {
                if (! array_key_exists($key, $nodeControls)) {
                    continue;
                }
                $val = $nodeControls[$key];
                if ($val === null) {
                    if (in_array($key, ['allow_review', 'allow_fill_forms'], true)) {
                        $effective[$key] = null;
                    }
                    continue;
                }
                $effective[$key] = (bool) $val;
            }
        }

        return $effective;
    }

    /**
     * Resolve security_controls inherited from parent chain only.
     *
     * @param  array<int, array{type: string, model: Model}>  $parentChain
     * @return array<string, bool|null>|null
     */
    public function resolveInheritedSecurityControls(array $parentChain): ?array
    {
        if ($parentChain === []) {
            return null;
        }

        return $this->resolveSecurityControls($parentChain);
    }

    /**
     * Resolve effective permissions for an authenticated user on any Drive item.
     *
     * @return array{
     *     role: string,
     *     can_view: bool,
     *     can_comment: bool,
     *     can_edit: bool,
     *     can_manage: bool,
     *     can_download: bool,
     *     can_summarize: bool,
     *     can_share: bool,
     *     can_delete: bool,
     *     is_owner: bool,
     *     is_explicit_shared: bool,
     *     sources: array<int, string>
     * }
     */
    public function resolveForUser(User $user, Model $item, string $itemType): array
    {
        if ((bool) ($user->suspended ?? false)) {
            return $this->emptyResult();
        }

        $chain = $this->buildAncestorChain($item, $itemType);
        $policy = $this->resolveSecurityControls($chain);
        $itemDeptId = $item->department_id ? (int) $item->department_id : null;
        $governance = $this->resolveGovernanceState($chain, $itemDeptId);
        $ceilings = $governance['policy_ceilings'];
        $isStrictlyConfidential = $governance['sensitivity_label'] === 'strictly_confidential';
        $isLocked = (bool) $governance['is_locked'];

        $isGlobalManager = $this->isGlobalManager($user);
        $isOwner = $this->isOwner($user, $item, $itemType);

        if ($isGlobalManager || $isOwner) {
            $isSuperAdmin = $this->safeHasRole($user, 'super_admin');
            $canShare = $itemType === self::TYPE_FOLDER
                ? ($isOwner || $isGlobalManager)
                : ($isOwner || $isSuperAdmin);
            $canSummarizeOwner = (bool) ($policy['allow_ai_summarize'] ?? true)
                && ! $isStrictlyConfidential
                && ! (bool) ($ceilings['block_ai_indexing'] ?? false);

            return [
                'role' => self::ROLE_OWNER,
                'can_view' => true,
                'can_comment' => ! $isLocked,
                'can_edit' => ! $isLocked,
                'can_manage' => true,
                'can_download' => ! $isStrictlyConfidential,
                'can_export' => ! $isStrictlyConfidential,
                'can_print' => ! $isStrictlyConfidential,
                'can_copy' => ! $isStrictlyConfidential,
                'can_duplicate' => ! $isStrictlyConfidential,
                'can_review' => ! $isLocked,
                'can_fill_forms' => ! $isLocked,
                'can_modify_filter' => true,
                'can_chat' => true,
                'can_summarize' => $canSummarizeOwner,
                'can_share' => $canShare,
                'can_delete' => true,
                'can_lock' => true,
                'is_owner' => $isOwner,
                'is_explicit_shared' => false,
                'sources' => [$isOwner ? 'Owner' : 'Administrator'],
                'security_controls' => $policy,
                'is_locked' => $isLocked,
                'lock_reason' => $governance['lock_reason'],
                'sensitivity_label' => $governance['sensitivity_label'],
                'watermark_enabled' => (bool) $governance['watermark_enabled'],
                'require_reauth' => (bool) $governance['require_reauth'],
                'editors_can_share' => (bool) $governance['editors_can_share'],
                'deny_reason' => null,
                'policy_ceilings' => $ceilings,
            ];
        }

        // Branch & IP restriction checks (non-owner, non-global-manager)
        if ($governance['allowed_branch_ids'] !== null) {
            $userBranchId = $user->branch_id ? (int) $user->branch_id : null;
            if ($governance['allowed_branch_ids'] === [] || $userBranchId === null || ! in_array($userBranchId, $governance['allowed_branch_ids'], true)) {
                return array_merge($this->emptyResult(), [
                    'deny_reason' => 'branch_restricted',
                    'sensitivity_label' => $governance['sensitivity_label'],
                    'policy_ceilings' => $ceilings,
                ]);
            }
        }
        if ($governance['allowed_ip_cidrs'] !== null) {
            $clientIp = app()->bound('request') ? request()->ip() : null;
            if (! $this->policyService()->matchesIpCidrs($clientIp, $governance['allowed_ip_cidrs'])) {
                return array_merge($this->emptyResult(), [
                    'deny_reason' => 'ip_restricted',
                    'sensitivity_label' => $governance['sensitivity_label'],
                    'policy_ceilings' => $ceilings,
                ]);
            }
        }

        $userId = (int) $user->id;
        $departmentId = $user->department_id ? (int) $user->department_id : null;
        $roleIds = $this->userRoleIds($user);

        /** @var array<string, array{role: string, can_download: ?bool, can_summarize: ?bool, action_permissions: array<string, bool>, is_explicit: bool, from_ancestor: bool, source: string}> $activeGrants */
        $activeGrants = [];
        $lastIndex = count($chain) - 1;

        foreach ($chain as $idx => $entry) {
            $node = $entry['model'];
            $nodeType = $entry['type'];
            $isSelf = ($idx === $lastIndex);
            $nodeLabel = $nodeType === self::TYPE_FOLDER ? (string) ($node->name ?? 'Folder') : 'This item';

            // Step A: Tightening / Limited Access on child nodes ($idx > 0)
            if ($idx > 0) {
                foreach ($activeGrants as $k => $g) {
                    $activeGrants[$k]['from_ancestor'] = true;
                }

                if ((bool) ($node->limited_access ?? false)) {
                    $activeGrants = [];
                } else {
                    $removals = $this->getNodeRemovals($node, $nodeType);
                    foreach ($removals as $removal) {
                        $rType = (string) $removal->grantee_type;
                        $rId = (int) $removal->grantee_id;

                        if ($rType === CompanyDriveAccessRemoval::GRANTEE_GENERAL_ACCESS) {
                            unset($activeGrants['general_access']);
                        } elseif ($rType === CompanyDriveAccessRemoval::GRANTEE_USER && $rId === $userId) {
                            // Remove direct user grant AND mark so ancestor department/role grants aren't erroneously kept if removed explicitly?
                            // Google Drive rule: removing a user removes their inherited user grant; explicit group/general access on THIS node still overrides!
                            unset($activeGrants["user:{$userId}"]);
                        } elseif ($rType === CompanyDriveAccessRemoval::GRANTEE_DEPARTMENT && $departmentId !== null && $rId === $departmentId) {
                            unset($activeGrants["department:{$departmentId}"]);
                        } elseif ($rType === CompanyDriveAccessRemoval::GRANTEE_ROLE && in_array($rId, $roleIds, true)) {
                            unset($activeGrants["role:{$rId}"]);
                        }
                    }
                }
            }

            // Step B: Explicit People & Groups grants on this node (overrides Step A!)
            $grants = $this->getNodePermissions($node, $nodeType);
            foreach ($grants as $grant) {
                if ($this->isGrantExpired($grant)) {
                    continue;
                }
                $gType = (string) $grant->grantee_type;
                $gId = (int) $grant->grantee_id;
                $matches = ($gType === 'user' && $gId === $userId)
                    || ($gType === 'department' && $departmentId !== null && $gId === $departmentId)
                    || ($gType === 'role' && in_array($gId, $roleIds, true));

                if (! $matches) {
                    continue;
                }

                $role = $this->grantRowRole($grant);
                if ($role === self::ROLE_NONE) {
                    continue;
                }

                $actionPerms = self::sanitizeActionPermissions(is_array($grant->action_permissions ?? null) ? $grant->action_permissions : []);
                $canDownload = array_key_exists('can_download', $actionPerms)
                    ? $actionPerms['can_download']
                    : ($grant->can_download !== null ? (bool) $grant->can_download : null);
                $canSummarize = array_key_exists('can_summarize', $actionPerms)
                    ? $actionPerms['can_summarize']
                    : (isset($grant->can_summarize) ? (bool) $grant->can_summarize : null);
                $key = "{$gType}:{$gId}";

                $activeGrants[$key] = [
                    'role' => $role,
                    'can_download' => $canDownload,
                    'can_summarize' => $canSummarize,
                    'action_permissions' => $actionPerms,
                    'is_explicit' => true,
                    'from_ancestor' => ! $isSelf,
                    'source' => $isSelf ? "Direct {$gType} access" : "Inherited from {$nodeLabel}",
                ];
            }

            // Step C: General Access on this node (overrides Step A!)
            $generalAccess = $this->effectiveGeneralAccess($node);
            $generalRole = self::normalizeRole((string) ($node->general_access_role ?? self::ROLE_VIEWER));
            $generalMatches = match ($generalAccess) {
                self::GENERAL_ANYONE_WITH_LINK => true,
                self::GENERAL_ORGANIZATION => true,
                self::GENERAL_DEPARTMENT => $departmentId !== null && $node->department_id !== null && (int) $node->department_id === $departmentId,
                default => false,
            };

            if ($generalMatches) {
                $existingGa = $activeGrants['general_access'] ?? null;
                if ($existingGa === null || self::roleRank($generalRole) >= self::roleRank($existingGa['role'])) {
                    $activeGrants['general_access'] = [
                    'role' => $generalRole,
                    'can_download' => null,
                    'can_summarize' => null,
                    'action_permissions' => [],
                    'is_explicit' => false,
                    'from_ancestor' => ! $isSelf,
                    'source' => $isSelf
                        ? 'General access: ' . $this->generalAccessLabel($generalAccess)
                        : "Inherited general access from {$nodeLabel}",
                ];
                }
            }

            // Step D: Ancestor folder creator keeps editor access to children inside their folder
            if (! $isSelf && $nodeType === self::TYPE_FOLDER && (int) ($node->created_by ?? 0) === $userId) {
                $activeGrants["owner_ancestor:{$node->id}"] = [
                    'role' => self::ROLE_EDITOR,
                    'can_download' => true,
                    'can_summarize' => true,
                    'action_permissions' => [],
                    'is_explicit' => true,
                    'from_ancestor' => true,
                    'source' => "Owner of parent folder {$nodeLabel}",
                ];
            }
        }

        if ($activeGrants === []) {
            return $this->emptyResult();
        }

        // Determine highest effective role
        $bestRole = self::ROLE_NONE;
        $hasExplicit = false;
        $anyExplicitDownload = false;
        $anyExplicitSummarize = false;
        $hasGeneralAccess = false;
        $sources = [];

        foreach ($activeGrants as $k => $g) {
            $sources[] = $g['source'];
            if (self::roleRank($g['role']) > self::roleRank($bestRole)) {
                $bestRole = $g['role'];
            }
            if ($g['is_explicit']) {
                $hasExplicit = true;
                if ($g['can_download'] === true) {
                    $anyExplicitDownload = true;
                }
                if ($g['can_summarize'] === true) {
                    $anyExplicitSummarize = true;
                }
                if ($g['can_summarize'] === null) {
                    $anyExplicitSummarize = true;
                }
            }
            if ($k === 'general_access') {
                $hasGeneralAccess = true;
            }
        }

        // Document lifecycle gate: draft / archived / superseded require Editor+
        if (
            $itemType === self::TYPE_DOCUMENT
            && in_array((string) ($item->status ?? ''), [
                CompanyDocument::STATUS_DRAFT,
                CompanyDocument::STATUS_ARCHIVED,
                CompanyDocument::STATUS_SUPERSEDED,
            ], true)
            && self::roleRank($bestRole) < self::roleRank(self::ROLE_EDITOR)
        ) {
            return $this->emptyResult();
        }

        $rank = self::roleRank($bestRole);
        $canView = $rank >= self::roleRank(self::ROLE_VIEWER);
        $canComment = $rank >= self::roleRank(self::ROLE_COMMENTER);
        $canEdit = $rank >= self::roleRank(self::ROLE_EDITOR);

        $restrictThisRole = ! $canEdit || (bool) ($policy['apply_restrictions_to_editors'] ?? false);

        $getGrantOverride = static function (string $key, bool $directOnly = false) use ($activeGrants): ?bool {
            $found = false;
            $anyTrue = false;
            foreach ($activeGrants as $g) {
                if (! $g['is_explicit']) {
                    continue;
                }
                if ($directOnly && $g['from_ancestor']) {
                    continue;
                }
                if (! array_key_exists($key, $g['action_permissions'] ?? [])) {
                    continue;
                }
                $found = true;
                if ($g['action_permissions'][$key] === true) {
                    $anyTrue = true;
                }
            }
            return $found ? $anyTrue : null;
        };

        $resolveAction = static function (
            string $grantKey,
            ?string $policyKey,
            bool $roleDefault,
        ) use ($getGrantOverride, $policy, $restrictThisRole, $canView): bool {
            if (! $canView) {
                return false;
            }
            $directOverride = $getGrantOverride($grantKey, true);
            if ($directOverride !== null) {
                return $directOverride;
            }
            $inheritedOverride = $getGrantOverride($grantKey, false);
            $value = $inheritedOverride ?? $roleDefault;
            if ($policyKey !== null && array_key_exists($policyKey, $policy)) {
                if ($policy[$policyKey] === false && $restrictThisRole) {
                    $value = false;
                } elseif (
                    $policy[$policyKey] === true
                    && $inheritedOverride === null
                    && in_array($grantKey, ['can_review', 'can_fill_forms'], true)
                ) {
                    $value = true;
                }
            }
            return $value;
        };

        // Download permission resolution (preserves separate view vs download checks + policy enforcement)
        if ($canEdit) {
            $canDownload = true;
        } elseif (! $canView) {
            $canDownload = false;
        } elseif ($hasExplicit) {
            $canDownload = $anyExplicitDownload;
        } elseif ($hasGeneralAccess) {
            if ($itemType === self::TYPE_DOCUMENT) {
                $ga = $this->effectiveGeneralAccess($item);
                $canDownload = in_array($ga, [self::GENERAL_ORGANIZATION, self::GENERAL_ANYONE_WITH_LINK], true)
                    && (string) ($item->status ?? '') === CompanyDocument::STATUS_APPROVED;
            } else {
                $canDownload = $itemType === self::TYPE_FOLDER;
            }
        } else {
            $canDownload = false;
        }

        $directDownloadOverride = $getGrantOverride('can_download', true);
        if ($directDownloadOverride !== null) {
            $canDownload = $canView && $directDownloadOverride;
        } elseif ($restrictThisRole && ($policy['allow_download'] ?? true) === false) {
            $canDownload = false;
        }

        // Export permission defaults to canDownload (preserves existing CSV/XLSX/DOCX export 403 checks)
        $canExport = $resolveAction('can_export', 'allow_export', $canDownload);
        $canPrint = $resolveAction('can_print', 'allow_print', ($canEdit && ! ($policy['apply_restrictions_to_editors'] ?? false)) ? true : (bool) ($policy['allow_print'] ?? true));
        $canCopy = $resolveAction('can_copy', 'allow_copy', ($canEdit && ! ($policy['apply_restrictions_to_editors'] ?? false)) ? true : (bool) ($policy['allow_copy'] ?? true));
        $canDuplicate = $resolveAction('can_duplicate', 'allow_duplicate', ($canEdit && ! ($policy['apply_restrictions_to_editors'] ?? false)) ? true : (bool) ($policy['allow_duplicate'] ?? true));
        $canReview = $resolveAction('can_review', 'allow_review', $canEdit ? true : (bool) ($policy['allow_review'] ?? false));
        $canFillForms = $resolveAction('can_fill_forms', 'allow_fill_forms', $canEdit ? true : (bool) ($policy['allow_fill_forms'] ?? false));
        $canModifyFilter = $resolveAction('can_modify_filter', 'allow_modify_filter', $canEdit ? true : (bool) ($policy['allow_modify_filter'] ?? true));
        $canChat = $resolveAction('can_chat', 'allow_chat', (bool) ($policy['allow_chat'] ?? true));

        // Summarize permission resolution (policy allow_ai_summarize=false blocks AI unless direct override)
        if ($canEdit) {
            $canSummarize = true;
        } elseif (! $canView) {
            $canSummarize = false;
        } elseif ($hasExplicit) {
            $canSummarize = $anyExplicitSummarize;
        } else {
            $canSummarize = true;
        }
        if (($policy['allow_ai_summarize'] ?? true) === false) {
            $directAiOverride = $getGrantOverride('can_summarize', true);
            $canSummarize = $directAiOverride === true;
        }

        // Apply Admin Policy Ceilings for non-editors
        if (! $canEdit) {
            if (! empty($ceilings['disable_viewer_download'])) {
                $canDownload = false;
            }
            if (! empty($ceilings['disable_viewer_export'])) {
                $canExport = false;
            }
            if (! empty($ceilings['disable_viewer_print'])) {
                $canPrint = false;
            }
            if (! empty($ceilings['disable_viewer_copy'])) {
                $canCopy = false;
            }
        }
        if (! empty($ceilings['block_ai_indexing'])) {
            $canSummarize = false;
        }

        // Apply Strictly Confidential label hard restrictions (overrides per-user grants & editors)
        if ($isStrictlyConfidential) {
            $canDownload = false;
            $canExport = false;
            $canPrint = false;
            $canCopy = false;
            $canDuplicate = false;
            $canSummarize = false;
        }

        // Editor sharing delegation lock (default false)
        $canShare = $canEdit && (bool) $governance['editors_can_share'];

        // File Lock / Freeze overrides write actions until unlocked by Owner/Admin
        $effectiveCanEdit = $canEdit && ! $isLocked;
        $effectiveCanComment = $canComment && ! $isLocked;
        $effectiveCanReview = $canReview && ! $isLocked;
        $effectiveCanFillForms = $canFillForms && ! $isLocked;

        return [
            'role' => $bestRole,
            'can_view' => $canView,
            'can_comment' => $effectiveCanComment,
            'can_edit' => $effectiveCanEdit,
            'can_manage' => $effectiveCanEdit,
            'can_download' => $canDownload,
            'can_export' => $canExport,
            'can_print' => $canPrint,
            'can_copy' => $canCopy,
            'can_duplicate' => $canDuplicate,
            'can_review' => $effectiveCanReview,
            'can_fill_forms' => $effectiveCanFillForms,
            'can_modify_filter' => $canModifyFilter,
            'can_chat' => $canChat,
            'can_summarize' => $canSummarize,
            'can_share' => $canShare,
            'can_delete' => false,
            'can_lock' => false,
            'is_owner' => false,
            'is_explicit_shared' => $hasExplicit,
            'sources' => array_values(array_unique($sources)),
            'security_controls' => $policy,
            'is_locked' => $isLocked,
            'lock_reason' => $governance['lock_reason'],
            'sensitivity_label' => $governance['sensitivity_label'],
            'watermark_enabled' => (bool) $governance['watermark_enabled'],
            'require_reauth' => (bool) $governance['require_reauth'],
            'editors_can_share' => (bool) $governance['editors_can_share'],
            'deny_reason' => null,
            'policy_ceilings' => $ceilings,
        ];
    }

    /**
     * Resolve unauthenticated public link access (Anyone with the link).
     *
     * @return array{allowed: bool, role: string, can_download: bool, general_access: string}
     */
    public function resolveForPublicLink(Model $item, string $itemType): array
    {
        $baseDeny = fn (string $reason) => [
            'allowed' => false,
            'role' => self::ROLE_NONE,
            'can_download' => false,
            'can_export' => false,
            'can_print' => false,
            'can_copy' => false,
            'general_access' => $this->effectiveGeneralAccess($item),
            'block_reason' => $reason,
            'has_passcode' => ! empty($item->share_link_passcode_hash),
            'requires_passcode' => false,
            'watermark_enabled' => false,
            'sensitivity_label' => null,
            'expires_at' => $item->share_link_expires_at ? Carbon::parse($item->share_link_expires_at)->toISOString() : null,
            'max_views' => $item->share_link_max_views !== null ? (int) $item->share_link_max_views : null,
            'views_count' => (int) ($item->share_link_views_count ?? 0),
            'max_downloads' => $item->share_link_max_downloads !== null ? (int) $item->share_link_max_downloads : null,
            'downloads_count' => (int) ($item->share_link_downloads_count ?? 0),
        ];

        if (
            $itemType === self::TYPE_DOCUMENT
            && in_array((string) ($item->status ?? ''), [
                CompanyDocument::STATUS_DRAFT,
                CompanyDocument::STATUS_ARCHIVED,
                CompanyDocument::STATUS_SUPERSEDED,
            ], true)
        ) {
            return $baseDeny('unpublished');
        }

        $chain = $this->buildAncestorChain($item, $itemType);
        $policy = $this->resolveSecurityControls($chain);
        $itemDeptId = $item->department_id ? (int) $item->department_id : null;
        $governance = $this->resolveGovernanceState($chain, $itemDeptId);
        $ceilings = $governance['policy_ceilings'];
        $activePublicRole = null;

        foreach ($chain as $idx => $entry) {
            $node = $entry['model'];
            $nodeType = $entry['type'];

            if ($idx > 0) {
                if ((bool) ($node->limited_access ?? false)) {
                    $activePublicRole = null;
                } else {
                    $removals = $this->getNodeRemovals($node, $nodeType);
                    foreach ($removals as $r) {
                        if ((string) $r->grantee_type === CompanyDriveAccessRemoval::GRANTEE_GENERAL_ACCESS) {
                            $activePublicRole = null;
                        }
                    }
                }
            }

            $ga = $this->effectiveGeneralAccess($node);
            if ($ga === self::GENERAL_ANYONE_WITH_LINK) {
                $gaRole = self::normalizeRole((string) ($node->general_access_role ?? self::ROLE_VIEWER));
                if ($activePublicRole === null || self::roleRank($gaRole) >= self::roleRank($activePublicRole)) {
                    $activePublicRole = $gaRole;
                }
            }
        }

        if ($activePublicRole === null) {
            return $baseDeny('restricted');
        }

        if (! empty($ceilings['block_anyone_with_link'])) {
            return $baseDeny('policy_blocked');
        }

        if (in_array($governance['sensitivity_label'], ['confidential', 'strictly_confidential'], true)) {
            return $baseDeny('sensitivity_blocked');
        }

        // Check IP CIDR restriction
        if ($governance['allowed_ip_cidrs'] !== null) {
            $clientIp = app()->bound('request') ? request()->ip() : null;
            if (! $this->policyService()->matchesIpCidrs($clientIp, $governance['allowed_ip_cidrs'])) {
                return $baseDeny('ip_restricted');
            }
        }

        // Check link expiry
        $expiresAt = $item->share_link_expires_at ? Carbon::parse($item->share_link_expires_at) : null;
        if ($expiresAt !== null && $expiresAt->isPast()) {
            return $baseDeny('link_expired');
        }
        if ($ceilings['max_public_link_days'] !== null && $item->updated_at) {
            $ceilingAt = Carbon::parse($item->updated_at)->addDays((int) $ceilings['max_public_link_days']);
            if ($expiresAt === null && $ceilingAt->isPast()) {
                return $baseDeny('link_expired');
            }
        }

        // Check max views limit
        $maxViews = $item->share_link_max_views !== null ? (int) $item->share_link_max_views : null;
        $viewsCount = (int) ($item->share_link_views_count ?? 0);
        if ($maxViews !== null && $maxViews > 0 && $viewsCount >= $maxViews) {
            return $baseDeny('max_views_reached');
        }

        $maxDownloads = $item->share_link_max_downloads !== null ? (int) $item->share_link_max_downloads : null;
        $downloadsCount = (int) ($item->share_link_downloads_count ?? 0);
        $hasPasscode = ! empty($item->share_link_passcode_hash);
        $downloadLimitHit = $maxDownloads !== null && $maxDownloads > 0 && $downloadsCount >= $maxDownloads;

        $allowDownload = (bool) ($policy['allow_download'] ?? true)
            && ! $downloadLimitHit
            && empty($ceilings['disable_viewer_download']);
        $allowExport = $allowDownload
            && (bool) ($policy['allow_export'] ?? true)
            && empty($ceilings['disable_viewer_export']);
        $allowPrint = (bool) ($policy['allow_print'] ?? true)
            && empty($ceilings['disable_viewer_print']);
        $allowCopy = (bool) ($policy['allow_copy'] ?? true)
            && empty($ceilings['disable_viewer_copy']);

        return [
            'allowed' => true,
            'role' => $activePublicRole,
            'can_download' => $allowDownload,
            'can_export' => $allowExport,
            'can_print' => $allowPrint,
            'can_copy' => $allowCopy,
            'general_access' => $this->effectiveGeneralAccess($item),
            'block_reason' => null,
            'has_passcode' => $hasPasscode,
            'requires_passcode' => $hasPasscode || ! empty($ceilings['require_passcode_for_public_link']),
            'watermark_enabled' => (bool) $governance['watermark_enabled'],
            'sensitivity_label' => $governance['sensitivity_label'],
            'expires_at' => $expiresAt?->toISOString(),
            'max_views' => $maxViews,
            'views_count' => $viewsCount,
            'max_downloads' => $maxDownloads,
            'downloads_count' => $downloadsCount,
            'download_limit_reached' => $downloadLimitHit,
        ];
    }

    /**
     * Build the full Google Drive Share panel state for an item.
     *
     * @return array<string, mixed>
     */
    public function inspectPermissions(Model $item, string $itemType, User $actor): array
    {
        $this->preloadFolderGraph();
        $chain = $this->buildAncestorChain($item, $itemType);
        $parentChain = array_slice($chain, 0, max(0, count($chain) - 1));
        $parentEntry = $parentChain !== [] ? $parentChain[count($parentChain) - 1] : null;
        $parentFolder = $parentEntry ? $parentEntry['model'] : null;

        $directGrantsRaw = $this->getNodePermissions($item, $itemType);
        $directRemovalsRaw = $this->getNodeRemovals($item, $itemType);

        // Gather all grantee IDs to batch-resolve names/emails
        $userIds = [];
        $deptIds = [];
        $roleIds = [];

        $collect = static function (string $type, int $id) use (&$userIds, &$deptIds, &$roleIds): void {
            if ($type === 'user' && $id > 0) {
                $userIds[] = $id;
            } elseif ($type === 'department' && $id > 0) {
                $deptIds[] = $id;
            } elseif ($type === 'role' && $id > 0) {
                $roleIds[] = $id;
            }
        };

        $ownerUserId = $itemType === self::TYPE_FOLDER
            ? (int) ($item->created_by ?? 0)
            : (int) ($item->owner_id ?? $item->created_by ?? 0);
        if ($ownerUserId > 0) {
            $userIds[] = $ownerUserId;
        }

        foreach ($directGrantsRaw as $g) {
            $collect((string) $g->grantee_type, (int) $g->grantee_id);
        }
        foreach ($directRemovalsRaw as $r) {
            $collect((string) $r->grantee_type, (int) $r->grantee_id);
        }
        foreach ($parentChain as $entry) {
            foreach ($this->getNodePermissions($entry['model'], $entry['type']) as $g) {
                $collect((string) $g->grantee_type, (int) $g->grantee_id);
            }
        }
        if ($item->department_id) {
            $deptIds[] = (int) $item->department_id;
        }

        $usersMap = $userIds !== []
            ? User::whereIn('id', array_values(array_unique($userIds)))
                ->with('roles:id,name')
                ->get(['id', 'name', 'email', 'department_id', 'profile_photo_path'])
                ->keyBy('id')
            : collect();
        $deptsMap = $deptIds !== []
            ? Department::whereIn('id', array_values(array_unique($deptIds)))
                ->get(['id', 'name'])
                ->keyBy('id')
            : collect();
        $rolesMap = $roleIds !== []
            ? Role::whereIn('id', array_values(array_unique($roleIds)))
                ->get(['id', 'name'])
                ->keyBy('id')
            : collect();

        $resolvePrincipal = static function (string $type, int $id) use ($usersMap, $deptsMap, $rolesMap): array {
            if ($type === 'general_access') {
                return ['name' => 'General access (inherited)', 'email' => null];
            }
            if ($type === 'user') {
                $u = $usersMap->get($id);
                return ['name' => $u?->name ?? "User #{$id}", 'email' => $u?->email];
            }
            if ($type === 'department') {
                $d = $deptsMap->get($id);
                return ['name' => $d?->name ?? "Department #{$id}", 'email' => null];
            }
            if ($type === 'role') {
                $r = $rolesMap->get($id);
                return ['name' => $r?->name ?? "Role #{$id}", 'email' => null];
            }
            return ['name' => "#{$id}", 'email' => null];
        };

        $removedKeys = [];
        foreach ($directRemovalsRaw as $r) {
            $key = $r->grantee_type === 'general_access'
                ? 'general_access'
                : "{$r->grantee_type}:{$r->grantee_id}";
            $removedKeys[$key] = true;
        }

        // Direct grants serialized
        $directGrantKeys = [];
        $directGrants = [];
        foreach ($directGrantsRaw as $g) {
            $gType = (string) $g->grantee_type;
            $gId = (int) $g->grantee_id;
            $info = $resolvePrincipal($gType, $gId);
            $role = $this->grantRowRole($g);
            $directGrantKeys["{$gType}:{$gId}"] = $role;

            $directGrants[] = [
                'id' => $g->id,
                'grantee_type' => $gType,
                'grantee_id' => $gId,
                'grantee_name' => $info['name'],
                'grantee_email' => $info['email'],
                'role' => $role,
                'action_permissions' => self::sanitizeActionPermissions(is_array($g->action_permissions ?? null) ? $g->action_permissions : []),
                'can_view' => self::roleRank($role) >= self::roleRank(self::ROLE_VIEWER),
                'can_comment' => self::roleRank($role) >= self::roleRank(self::ROLE_COMMENTER),
                'can_edit' => self::roleRank($role) >= self::roleRank(self::ROLE_EDITOR),
                'can_manage' => self::roleRank($role) >= self::roleRank(self::ROLE_EDITOR),
                'can_download' => $g->can_download !== null ? (bool) $g->can_download : (self::roleRank($role) >= self::roleRank(self::ROLE_EDITOR)),
                'can_summarize' => isset($g->can_summarize) ? (bool) $g->can_summarize : true,
                'expires_at' => $g->expires_at ? Carbon::parse($g->expires_at)->toISOString() : null,
                'is_expired' => $this->isGrantExpired($g),
                'granted_by_name' => $g->grantedBy?->name ?? 'System',
                'created_at' => $g->created_at?->toISOString(),
                'updated_at' => $g->updated_at?->toISOString(),
            ];
        }

        // Inherited grants collected across parent chain
        $inheritedMap = [];
        $inheritedGeneralAccess = null;
        foreach ($parentChain as $idx => $entry) {
            $pNode = $entry['model'];
            $pType = $entry['type'];

            if ($idx > 0 && (bool) ($pNode->limited_access ?? false)) {
                $inheritedMap = [];
                $inheritedGeneralAccess = null;
            } elseif ($idx > 0) {
                foreach ($this->getNodeRemovals($pNode, $pType) as $pr) {
                    if ($pr->grantee_type === 'general_access') {
                        $inheritedGeneralAccess = null;
                    } else {
                        unset($inheritedMap["{$pr->grantee_type}:{$pr->grantee_id}"]);
                    }
                }
            }

            foreach ($this->getNodePermissions($pNode, $pType) as $g) {
                $gType = (string) $g->grantee_type;
                $gId = (int) $g->grantee_id;
                $role = $this->grantRowRole($g);
                if ($role === self::ROLE_NONE) {
                    continue;
                }
                $info = $resolvePrincipal($gType, $gId);
                $k = "{$gType}:{$gId}";
                $inheritedMap[$k] = [
                    'source_folder_id' => (int) $pNode->id,
                    'source_folder_name' => (string) ($pNode->name ?? 'Parent folder'),
                    'grantee_type' => $gType,
                    'grantee_id' => $gId,
                    'grantee_name' => $info['name'],
                    'grantee_email' => $info['email'],
                    'role' => $role,
                    'action_permissions' => self::sanitizeActionPermissions(is_array($g->action_permissions ?? null) ? $g->action_permissions : []),
                    'expires_at' => $g->expires_at ? Carbon::parse($g->expires_at)->toISOString() : null,
                    'is_expired' => $this->isGrantExpired($g),
                    'is_removed' => isset($removedKeys[$k]) || (bool) ($item->limited_access ?? false),
                    'is_overridden_directly' => isset($directGrantKeys[$k]),
                ];
            }

            $pGa = $this->effectiveGeneralAccess($pNode);
            if ($pGa !== self::GENERAL_RESTRICTED) {
                $pGaRole = self::normalizeRole((string) ($pNode->general_access_role ?? self::ROLE_VIEWER));
                if (
                    $inheritedGeneralAccess === null
                    || (self::GENERAL_ACCESS_RANK[$pGa] ?? 0) >= (self::GENERAL_ACCESS_RANK[$inheritedGeneralAccess['general_access']] ?? 0)
                ) {
                    $inheritedGeneralAccess = [
                        'source_folder_id' => (int) $pNode->id,
                        'source_folder_name' => (string) ($pNode->name ?? 'Parent folder'),
                        'general_access' => $pGa,
                        'general_access_role' => $pGaRole,
                        'department_id' => $pNode->department_id ? (int) $pNode->department_id : null,
                        'is_removed' => isset($removedKeys['general_access']) || (bool) ($item->limited_access ?? false),
                    ];
                }
            }
        }

        // Build access_removals list with override detection (`still_has_access_via`)
        $itemGa = $this->effectiveGeneralAccess($item);
        $itemGaRole = self::normalizeRole((string) ($item->general_access_role ?? self::ROLE_VIEWER));
        $itemDeptId = $item->department_id ? (int) $item->department_id : null;

        $itemLimitedAccess = (bool) ($item->limited_access ?? false);

        $computeOverrides = function (string $rType, int $rId) use (
            $usersMap,
            $directGrants,
            $inheritedMap,
            $inheritedGeneralAccess,
            $itemLimitedAccess,
            $itemGa,
            $itemGaRole,
            $itemDeptId,
            $deptsMap
        ): array {
            $via = [];

            if ($rType === 'user') {
                $u = $usersMap->get($rId);
                $uDeptId = $u?->department_id ? (int) $u->department_id : null;
                $uRoleIds = $u ? $u->roles->pluck('id')->map(static fn ($id) => (int) $id)->all() : [];

                foreach ($directGrants as $dg) {
                    if ($dg['grantee_type'] === 'user' && (int) $dg['grantee_id'] === $rId) {
                        $via[] = 'Direct access (' . ucfirst($dg['role']) . ')';
                    } elseif ($dg['grantee_type'] === 'department' && $uDeptId !== null && (int) $dg['grantee_id'] === $uDeptId) {
                        $via[] = "Department group: {$dg['grantee_name']} (" . ucfirst($dg['role']) . ')';
                    } elseif ($dg['grantee_type'] === 'role' && in_array((int) $dg['grantee_id'], $uRoleIds, true)) {
                        $via[] = "Role group: {$dg['grantee_name']} (" . ucfirst($dg['role']) . ')';
                    }
                }

                if ($itemGa === self::GENERAL_ANYONE_WITH_LINK) {
                    $via[] = 'General access: Anyone with the link (' . ucfirst($itemGaRole) . ')';
                } elseif ($itemGa === self::GENERAL_ORGANIZATION) {
                    $via[] = 'General access: Your Organization (' . ucfirst($itemGaRole) . ')';
                } elseif ($itemGa === self::GENERAL_DEPARTMENT && $itemDeptId !== null && $uDeptId === $itemDeptId) {
                    $deptName = $deptsMap->get($itemDeptId)?->name ?? 'Department';
                    $via[] = "General access: {$deptName} Dept (" . ucfirst($itemGaRole) . ')';
                }

                if (! $itemLimitedAccess) {
                    foreach ($inheritedMap as $inh) {
                        if (! empty($inh['is_removed'])) {
                            continue;
                        }
                        if ($inh['grantee_type'] === 'department' && $uDeptId !== null && (int) $inh['grantee_id'] === $uDeptId) {
                            $via[] = "Inherited department group: {$inh['grantee_name']} from {$inh['source_folder_name']} (" . ucfirst($inh['role']) . ')';
                        } elseif ($inh['grantee_type'] === 'role' && in_array((int) $inh['grantee_id'], $uRoleIds, true)) {
                            $via[] = "Inherited role group: {$inh['grantee_name']} from {$inh['source_folder_name']} (" . ucfirst($inh['role']) . ')';
                        }
                    }

                    if ($inheritedGeneralAccess && empty($inheritedGeneralAccess['is_removed'])) {
                        $iga = $inheritedGeneralAccess['general_access'];
                        $igaRole = ucfirst((string) $inheritedGeneralAccess['general_access_role']);
                        $src = (string) $inheritedGeneralAccess['source_folder_name'];
                        if ($iga === self::GENERAL_ANYONE_WITH_LINK) {
                            $via[] = "Inherited general access: Anyone with the link from {$src} ({$igaRole})";
                        } elseif ($iga === self::GENERAL_ORGANIZATION) {
                            $via[] = "Inherited general access: Your Organization from {$src} ({$igaRole})";
                        } elseif ($iga === self::GENERAL_DEPARTMENT && $uDeptId !== null && $uDeptId === (int) ($inheritedGeneralAccess['department_id'] ?? 0)) {
                            $via[] = "Inherited general access: Department from {$src} ({$igaRole})";
                        }
                    }
                }
            } elseif ($rType === 'department') {
                if ($itemGa === self::GENERAL_ANYONE_WITH_LINK) {
                    $via[] = 'General access: Anyone with the link (' . ucfirst($itemGaRole) . ')';
                } elseif ($itemGa === self::GENERAL_ORGANIZATION) {
                    $via[] = 'General access: Your Organization (' . ucfirst($itemGaRole) . ')';
                } elseif ($itemGa === self::GENERAL_DEPARTMENT && $itemDeptId === $rId) {
                    $via[] = 'General access: Department (' . ucfirst($itemGaRole) . ')';
                }
                foreach ($directGrants as $dg) {
                    if ($dg['grantee_type'] === 'department' && (int) $dg['grantee_id'] === $rId) {
                        $via[] = 'Direct group entry (' . ucfirst($dg['role']) . ')';
                    }
                }
            } elseif ($rType === 'role') {
                if ($itemGa === self::GENERAL_ANYONE_WITH_LINK) {
                    $via[] = 'General access: Anyone with the link (' . ucfirst($itemGaRole) . ')';
                } elseif ($itemGa === self::GENERAL_ORGANIZATION) {
                    $via[] = 'General access: Your Organization (' . ucfirst($itemGaRole) . ')';
                }
                foreach ($directGrants as $dg) {
                    if ($dg['grantee_type'] === 'role' && (int) $dg['grantee_id'] === $rId) {
                        $via[] = 'Direct role entry (' . ucfirst($dg['role']) . ')';
                    }
                }
            }

            return array_values(array_unique($via));
        };

        $accessRemovals = [];
        $seenRemoved = [];
        foreach ($directRemovalsRaw as $r) {
            $rType = (string) $r->grantee_type;
            $rId = (int) $r->grantee_id;
            $info = $resolvePrincipal($rType, $rId);
            $k = $rType === 'general_access' ? 'general_access' : "{$rType}:{$rId}";
            $seenRemoved[$k] = true;

            $accessRemovals[] = [
                'id' => $r->id,
                'grantee_type' => $rType,
                'grantee_id' => $rId,
                'grantee_name' => $info['name'],
                'grantee_email' => $info['email'],
                'explicit' => true,
                'still_has_access_via' => $computeOverrides($rType, $rId),
                'removed_at' => $r->created_at?->toISOString(),
            ];
        }

        // When limited_access is enabled, also surface inherited principals blocked by limited access
        if ((bool) ($item->limited_access ?? false)) {
            foreach ($inheritedMap as $k => $inh) {
                if (isset($seenRemoved[$k]) || $inh['is_overridden_directly']) {
                    continue;
                }
                $accessRemovals[] = [
                    'id' => null,
                    'grantee_type' => $inh['grantee_type'],
                    'grantee_id' => $inh['grantee_id'],
                    'grantee_name' => $inh['grantee_name'],
                    'grantee_email' => $inh['grantee_email'],
                    'explicit' => false,
                    'from_limited_access' => true,
                    'still_has_access_via' => $computeOverrides($inh['grantee_type'], (int) $inh['grantee_id']),
                    'removed_at' => null,
                ];
            }
        }

        $ownerModel = $ownerUserId > 0 ? $usersMap->get($ownerUserId) : null;
        $shareToken = (string) ($item->share_token ?? '');

        return [
            'general_access' => $itemGa,
            'general_access_role' => $itemGaRole,
            'limited_access' => (bool) ($item->limited_access ?? false),
            'department_id' => $itemDeptId,
            'share_token' => $shareToken,
            'share_url' => $shareToken !== '' ? url("/drive/share/{$shareToken}") : null,
            'has_parent' => $parentFolder !== null,
            'parent_folder_id' => $parentFolder?->id,
            'parent_folder_name' => $parentFolder?->name,
            'owner' => $ownerModel ? [
                'id' => (int) $ownerModel->id,
                'name' => (string) $ownerModel->name,
                'email' => (string) $ownerModel->email,
            ] : null,
            'direct_grants' => $directGrants,
            'inherited_grants' => array_values($inheritedMap),
            'inherited_general_access' => $inheritedGeneralAccess,
            'access_removals' => $accessRemovals,
            'security_controls' => self::sanitizeSecurityControls(is_array($item->security_controls ?? null) ? $item->security_controls : []),
            'effective_security_controls' => $this->resolveSecurityControls($chain),
            'inherited_security_controls' => $this->resolveInheritedSecurityControls($parentChain),
            'governance' => (function () use ($item, $chain, $itemDeptId): array {
                $gov = $this->resolveGovernanceState($chain, $itemDeptId);

                return [
                    'editors_can_share' => (bool) ($item->editors_can_share ?? false),
                    'effective_editors_can_share' => (bool) $gov['editors_can_share'],
                    'sensitivity_label' => DrivePolicyService::sanitizeSensitivityLabel($item->sensitivity_label ?? null),
                    'effective_sensitivity_label' => $gov['sensitivity_label'],
                    'watermark_enabled' => $item->watermark_enabled === null ? null : (bool) $item->watermark_enabled,
                    'effective_watermark_enabled' => (bool) $gov['watermark_enabled'],
                    'require_reauth' => (bool) ($item->require_reauth ?? false),
                    'effective_require_reauth' => (bool) $gov['require_reauth'],
                    'is_locked' => (bool) $gov['is_locked'],
                    'locked_via_folder' => (bool) $gov['locked_via_folder'],
                    'locked_by' => $gov['locked_by'],
                    'locked_at' => $gov['locked_at'],
                    'lock_reason' => $gov['lock_reason'],
                    'allowed_branch_ids' => DrivePolicyService::sanitizeBranchIds(is_array($item->allowed_branch_ids ?? null) ? $item->allowed_branch_ids : null),
                    'effective_allowed_branch_ids' => $gov['allowed_branch_ids'],
                    'allowed_ip_cidrs' => DrivePolicyService::sanitizeIpCidrs(is_array($item->allowed_ip_cidrs ?? null) ? $item->allowed_ip_cidrs : null),
                    'effective_allowed_ip_cidrs' => $gov['allowed_ip_cidrs'],
                    'share_link_expires_at' => $item->share_link_expires_at ? Carbon::parse($item->share_link_expires_at)->toISOString() : null,
                    'has_share_link_passcode' => ! empty($item->share_link_passcode_hash),
                    'share_link_max_views' => $item->share_link_max_views !== null ? (int) $item->share_link_max_views : null,
                    'share_link_views_count' => (int) ($item->share_link_views_count ?? 0),
                    'share_link_max_downloads' => $item->share_link_max_downloads !== null ? (int) $item->share_link_max_downloads : null,
                    'share_link_downloads_count' => (int) ($item->share_link_downloads_count ?? 0),
                    'policy_ceilings' => $gov['policy_ceilings'],
                ];
            })(),
        ];
    }

    /**
     * IDs of all non-deleted folders where $user has at least $minRole effective access.
     *
     * @return array<int, int>
     */
    public function accessibleFolderIds(User $user, string $minRole = self::ROLE_VIEWER): array
    {
        if ((bool) ($user->suspended ?? false)) {
            return [];
        }

        $this->preloadFolderGraph();
        $minRank = self::roleRank($minRole);
        $ids = [];

        foreach (self::$folderGraph ?? [] as $folderId => $folder) {
            $access = $this->resolveForUser($user, $folder, self::TYPE_FOLDER);
            if (self::roleRank($access['role']) >= $minRank) {
                $ids[] = (int) $folderId;
            }
        }

        return $ids;
    }

    /**
     * IDs of folders owned by the active user's department that fall within their permission scope.
     *
     * @return array<int, int>
     */
    public function myDepartmentFolderIds(User $user): array
    {
        if ((bool) ($user->suspended ?? false) || ! $user->department_id) {
            return [];
        }

        $this->preloadFolderGraph();
        $deptId = (int) $user->department_id;
        $ids = [];

        foreach (self::$folderGraph ?? [] as $folderId => $folder) {
            if ((int) ($folder->department_id ?? 0) !== $deptId) {
                continue;
            }
            $access = $this->resolveForUser($user, $folder, self::TYPE_FOLDER);
            if ($access['can_view']) {
                $ids[] = (int) $folderId;
            }
        }

        return $ids;
    }

    /**
     * IDs of folders NOT created by $user that are explicitly shared with them (direct or inherited People & Groups).
     *
     * @return array<int, int>
     */
    public function sharedFolderIds(User $user): array
    {
        if ((bool) ($user->suspended ?? false)) {
            return [];
        }

        $this->preloadFolderGraph();
        $userId = (int) $user->id;
        $ids = [];

        foreach (self::$folderGraph ?? [] as $folderId => $folder) {
            if ((int) ($folder->created_by ?? 0) === $userId) {
                continue;
            }
            $access = $this->resolveForUser($user, $folder, self::TYPE_FOLDER);
            if ($access['can_view'] && $access['is_explicit_shared']) {
                $ids[] = (int) $folderId;
            }
        }

        return $ids;
    }

    /**
     * Partition items that have explicit access_removals rows (or limited_access=true) into
     * blocked_ids vs allowed_ids for $user so SQL list scopes stay accurate with overrides.
     *
     * @return array{blocked_ids: array<int, int>, allowed_ids: array<int, int>}
     */
    public function partitionRemovalsForUser(User $user, string $itemType): array
    {
        if ((bool) ($user->suspended ?? false) || $this->isGlobalManager($user)) {
            return ['blocked_ids' => [], 'allowed_ids' => []];
        }

        $removalItemIds = CompanyDriveAccessRemoval::query()
            ->where('item_type', $itemType)
            ->distinct()
            ->pluck('item_id')
            ->map(static fn ($id) => (int) $id)
            ->all();

        $modelClass = match ($itemType) {
            self::TYPE_DOCUMENT => CompanyDocument::class,
            self::TYPE_SHEET => CompanyKnowledgeSheet::class,
            self::TYPE_WORD => CompanyWordDocument::class,
            default => null,
        };

        if ($modelClass === null) {
            return ['blocked_ids' => [], 'allowed_ids' => []];
        }

        $query = $modelClass::query()
            ->with(['permissions', 'accessRemovals'])
            ->where(function ($q) use ($removalItemIds) {
                $q->where('limited_access', true);
                if ($removalItemIds !== []) {
                    $q->orWhereIn('id', $removalItemIds);
                }
            });

        $blocked = [];
        $allowed = [];
        foreach ($query->get() as $model) {
            $access = $this->resolveForUser($user, $model, $itemType);
            if ($access['can_view']) {
                $allowed[] = (int) $model->id;
            } else {
                $blocked[] = (int) $model->id;
            }
        }

        return [
            'blocked_ids' => $blocked,
            'allowed_ids' => $allowed,
        ];
    }

    /**
     * Atomically replace access_removals for an item.
     *
     * @param  array<int, array{grantee_type: string, grantee_id?: int|null}>  $removals
     */
    public function syncAccessRemovals(string $itemType, int $itemId, array $removals, User $actor): void
    {
        DB::transaction(function () use ($itemType, $itemId, $removals, $actor): void {
            CompanyDriveAccessRemoval::query()
                ->where('item_type', $itemType)
                ->where('item_id', $itemId)
                ->delete();

            $seen = [];
            foreach ($removals as $entry) {
                $type = (string) ($entry['grantee_type'] ?? '');
                if (! in_array($type, ['user', 'department', 'role', 'general_access'], true)) {
                    continue;
                }
                $id = $type === 'general_access' ? 0 : (int) ($entry['grantee_id'] ?? 0);
                if ($type !== 'general_access' && $id <= 0) {
                    continue;
                }
                $key = "{$type}:{$id}";
                if (isset($seen[$key])) {
                    continue;
                }
                $seen[$key] = true;

                CompanyDriveAccessRemoval::create([
                    'item_type' => $itemType,
                    'item_id' => $itemId,
                    'grantee_type' => $type,
                    'grantee_id' => $id,
                    'removed_by' => $actor->id,
                ]);
            }
        });

        $this->flushCache();
    }

    public function preloadFolderGraph(): void
    {
        if (self::$folderGraph !== null) {
            return;
        }

        $folders = CompanyDocumentFolder::query()
            ->with(['permissions.grantedBy:id,name'])
            ->get();

        $graph = [];
        foreach ($folders as $folder) {
            $graph[(int) $folder->id] = $folder;
        }

        $removals = CompanyDriveAccessRemoval::query()
            ->where('item_type', self::TYPE_FOLDER)
            ->get();

        $removalMap = [];
        foreach ($removals as $r) {
            $removalMap[(int) $r->item_id][] = $r;
        }

        self::$folderGraph = $graph;
        self::$folderRemovals = $removalMap;
    }

    /**
     * @return array<int, array{type: string, model: Model}>
     */
    protected function buildAncestorChain(Model $item, string $itemType): array
    {
        $this->preloadFolderGraph();
        $ancestors = [];
        $visited = [];

        $parentFolderId = $itemType === self::TYPE_FOLDER
            ? ($item->parent_id ? (int) $item->parent_id : null)
            : ($item->folder_id ? (int) $item->folder_id : null);

        if ($itemType === self::TYPE_FOLDER) {
            $visited[(int) $item->id] = true;
        }

        while ($parentFolderId !== null && ! isset($visited[$parentFolderId])) {
            $visited[$parentFolderId] = true;
            $parent = self::$folderGraph[$parentFolderId] ?? null;
            if (! $parent) {
                break;
            }
            array_unshift($ancestors, ['type' => self::TYPE_FOLDER, 'model' => $parent]);
            $parentFolderId = $parent->parent_id ? (int) $parent->parent_id : null;
        }

        $ancestors[] = ['type' => $itemType, 'model' => $item];

        return $ancestors;
    }

    /**
     * @return iterable<int, Model>
     */
    protected function getNodePermissions(Model $node, string $nodeType): iterable
    {
        if ($nodeType === self::TYPE_FOLDER && isset(self::$folderGraph[(int) $node->id])) {
            return self::$folderGraph[(int) $node->id]->permissions;
        }

        if ($node->relationLoaded('permissions')) {
            return $node->permissions;
        }

        return $node->permissions()->with('grantedBy:id,name')->get();
    }

    /**
     * @return iterable<int, CompanyDriveAccessRemoval>
     */
    protected function getNodeRemovals(Model $node, string $nodeType): iterable
    {
        if ($nodeType === self::TYPE_FOLDER) {
            return self::$folderRemovals[(int) $node->id] ?? [];
        }

        if ($node->relationLoaded('accessRemovals')) {
            return $node->accessRemovals;
        }

        return CompanyDriveAccessRemoval::query()
            ->where('item_type', $nodeType)
            ->where('item_id', $node->id)
            ->get();
    }

    protected function grantRowRole(Model $grant): string
    {
        if (! empty($grant->role) && in_array((string) $grant->role, [self::ROLE_VIEWER, self::ROLE_COMMENTER, self::ROLE_EDITOR], true)) {
            return (string) $grant->role;
        }

        if (! empty($grant->can_manage) || ! empty($grant->can_edit)) {
            return self::ROLE_EDITOR;
        }

        if (isset($grant->can_view) && ! (bool) $grant->can_view) {
            return self::ROLE_NONE;
        }

        return self::ROLE_VIEWER;
    }

    /**
     * @return array<int, int>
     */
    protected function userRoleIds(User $user): array
    {
        $uid = (int) $user->id;
        if (array_key_exists($uid, self::$userRoleIdsCache)) {
            return self::$userRoleIdsCache[$uid];
        }

        try {
            $ids = $user->roles()->pluck('id')->map(static fn ($id) => (int) $id)->all();
        } catch (\Throwable) {
            $ids = [];
        }

        return self::$userRoleIdsCache[$uid] = $ids;
    }

    protected function generalAccessLabel(string $generalAccess): string
    {
        return match ($generalAccess) {
            self::GENERAL_ANYONE_WITH_LINK => 'Anyone with the link',
            self::GENERAL_ORGANIZATION => 'Your Organization',
            self::GENERAL_DEPARTMENT => 'Department',
            default => 'Restricted',
        };
    }

    /**
     * @return array{
     *     role: string,
     *     can_view: bool,
     *     can_comment: bool,
     *     can_edit: bool,
     *     can_manage: bool,
     *     can_download: bool,
     *     can_summarize: bool,
     *     can_share: bool,
     *     can_delete: bool,
     *     is_owner: bool,
     *     is_explicit_shared: bool,
     *     sources: array<int, string>
     * }
     */
    protected function emptyResult(): array
    {
        return [
            'role' => self::ROLE_NONE,
            'can_view' => false,
            'can_comment' => false,
            'can_edit' => false,
            'can_manage' => false,
            'can_download' => false,
            'can_export' => false,
            'can_print' => false,
            'can_copy' => false,
            'can_duplicate' => false,
            'can_review' => false,
            'can_fill_forms' => false,
            'can_modify_filter' => false,
            'can_chat' => false,
            'can_summarize' => false,
            'can_share' => false,
            'can_delete' => false,
            'can_lock' => false,
            'is_owner' => false,
            'is_explicit_shared' => false,
            'sources' => [],
            'security_controls' => self::DEFAULT_SECURITY_CONTROLS,
            'is_locked' => false,
            'lock_reason' => null,
            'sensitivity_label' => null,
            'watermark_enabled' => false,
            'require_reauth' => false,
            'editors_can_share' => false,
            'deny_reason' => null,
            'policy_ceilings' => $this->policyService()->emptyPolicy(),
        ];
    }

    protected function safeHasRole(User $user, string $role): bool
    {
        try {
            return $user->hasRole($role);
        } catch (\Throwable) {
            return false;
        }
    }

    protected function safeCan(User $user, string $ability): bool
    {
        try {
            return $user->can($ability);
        } catch (\Throwable) {
            return false;
        }
    }
}

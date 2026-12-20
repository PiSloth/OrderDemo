<?php

namespace App\DocumentIntelligence\Governance;

use App\Models\DocumentIntelligence\CompanyDrivePolicyRule;
use App\Models\User;
use Carbon\Carbon;
use Illuminate\Support\Facades\Schema;
use Throwable;

class DrivePolicyService
{
    public const SENSITIVITY_LABELS = [
        'public',
        'internal',
        'confidential',
        'strictly_confidential',
    ];

    public const REAUTH_SESSION_KEY = 'drive_reauth_verified_at';
    public const REAUTH_TTL_MINUTES = 15;

    /** @var array<int|string, array<string, mixed>> */
    private static array $policyCache = [];

    /** @var array<int, CompanyDrivePolicyRule>|null */
    private static ?array $allRulesCache = null;

    public static function flushCache(): void
    {
        self::$policyCache = [];
        self::$allRulesCache = null;
    }

    /**
     * @return array{
     *     block_anyone_with_link: bool,
     *     max_public_link_days: int|null,
     *     require_passcode_for_public_link: bool,
     *     disable_viewer_download: bool,
     *     disable_viewer_export: bool,
     *     disable_viewer_print: bool,
     *     disable_viewer_copy: bool,
     *     enforce_watermark: bool,
     *     block_ai_indexing: bool,
     * }
     */
    public function emptyPolicy(): array
    {
        return [
            'block_anyone_with_link' => false,
            'max_public_link_days' => null,
            'require_passcode_for_public_link' => false,
            'disable_viewer_download' => false,
            'disable_viewer_export' => false,
            'disable_viewer_print' => false,
            'disable_viewer_copy' => false,
            'enforce_watermark' => false,
            'block_ai_indexing' => false,
        ];
    }

    /**
     * @return array<string, mixed>
     */
    public function effectivePolicyForDepartment(?int $departmentId): array
    {
        $cacheKey = $departmentId ?? 'org';
        if (array_key_exists($cacheKey, self::$policyCache)) {
            return self::$policyCache[$cacheKey];
        }

        $effective = $this->emptyPolicy();

        try {
            if (self::$allRulesCache === null) {
                if (! Schema::hasTable('company_drive_policy_rules')) {
                    self::$allRulesCache = [];
                } else {
                    self::$allRulesCache = CompanyDrivePolicyRule::query()->get()->all();
                }
            }
        } catch (Throwable) {
            self::$allRulesCache = [];
        }

        foreach (self::$allRulesCache as $rule) {
            $isOrg = $rule->scope_type === CompanyDrivePolicyRule::SCOPE_ORGANIZATION;
            $isDept = $departmentId !== null
                && $rule->scope_type === CompanyDrivePolicyRule::SCOPE_DEPARTMENT
                && (int) $rule->department_id === (int) $departmentId;

            if (! $isOrg && ! $isDept) {
                continue;
            }

            $effective['block_anyone_with_link'] = $effective['block_anyone_with_link'] || (bool) $rule->block_anyone_with_link;
            $effective['require_passcode_for_public_link'] = $effective['require_passcode_for_public_link'] || (bool) $rule->require_passcode_for_public_link;
            $effective['disable_viewer_download'] = $effective['disable_viewer_download'] || (bool) $rule->disable_viewer_download;
            $effective['disable_viewer_export'] = $effective['disable_viewer_export'] || (bool) $rule->disable_viewer_export;
            $effective['disable_viewer_print'] = $effective['disable_viewer_print'] || (bool) $rule->disable_viewer_print;
            $effective['disable_viewer_copy'] = $effective['disable_viewer_copy'] || (bool) $rule->disable_viewer_copy;
            $effective['enforce_watermark'] = $effective['enforce_watermark'] || (bool) $rule->enforce_watermark;
            $effective['block_ai_indexing'] = $effective['block_ai_indexing'] || (bool) $rule->block_ai_indexing;

            if ($rule->max_public_link_days !== null && (int) $rule->max_public_link_days > 0) {
                $days = (int) $rule->max_public_link_days;
                $effective['max_public_link_days'] = $effective['max_public_link_days'] === null
                    ? $days
                    : min($effective['max_public_link_days'], $days);
            }
        }

        return self::$policyCache[$cacheKey] = $effective;
    }

    public static function sanitizeSensitivityLabel(?string $label): ?string
    {
        if ($label === null || trim($label) === '') {
            return null;
        }
        $normalized = strtolower(trim($label));

        return in_array($normalized, self::SENSITIVITY_LABELS, true) ? $normalized : null;
    }

    public static function sensitivityRank(?string $label): int
    {
        return match ($label) {
            'public' => 0,
            'internal' => 1,
            'confidential' => 2,
            'strictly_confidential' => 3,
            default => -1,
        };
    }

    /**
     * @param  array<int, string>|null  $cidrs
     */
    public function matchesIpCidrs(?string $ip, ?array $cidrs): bool
    {
        if (empty($cidrs)) {
            return true;
        }
        if ($ip === null || trim($ip) === '') {
            return false;
        }
        $ipBin = @inet_pton(trim($ip));
        if ($ipBin === false) {
            return false;
        }

        foreach ($cidrs as $raw) {
            $cidr = trim((string) $raw);
            if ($cidr === '') {
                continue;
            }
            if (! str_contains($cidr, '/')) {
                $targetBin = @inet_pton($cidr);
                if ($targetBin !== false && $targetBin === $ipBin) {
                    return true;
                }
                continue;
            }

            [$subnet, $prefixLenRaw] = explode('/', $cidr, 2);
            $subnetBin = @inet_pton(trim($subnet));
            if ($subnetBin === false || strlen($subnetBin) !== strlen($ipBin)) {
                continue;
            }

            $maxBits = strlen($subnetBin) * 8;
            $prefixLen = (int) $prefixLenRaw;
            if ($prefixLen < 0 || $prefixLen > $maxBits) {
                continue;
            }

            $fullBytes = intdiv($prefixLen, 8);
            $remainingBits = $prefixLen % 8;

            if ($fullBytes > 0 && substr($ipBin, 0, $fullBytes) !== substr($subnetBin, 0, $fullBytes)) {
                continue;
            }
            if ($remainingBits === 0) {
                return true;
            }
            $mask = (0xFF << (8 - $remainingBits)) & 0xFF;
            if ((ord($ipBin[$fullBytes]) & $mask) === (ord($subnetBin[$fullBytes]) & $mask)) {
                return true;
            }
        }

        return false;
    }

    /**
     * @param  array<int, string|int>|null  $rawBranchIds
     * @return array<int, int>|null
     */
    public static function sanitizeBranchIds(?array $rawBranchIds): ?array
    {
        if ($rawBranchIds === null) {
            return null;
        }
        $ids = array_values(array_unique(array_filter(
            array_map(static fn ($v) => (int) $v, $rawBranchIds),
            static fn (int $id) => $id > 0
        )));

        return $ids !== [] ? $ids : null;
    }

    /**
     * @param  array<int, string>|string|null  $rawCidrs
     * @return array<int, string>|null
     */
    public static function sanitizeIpCidrs(array|string|null $rawCidrs): ?array
    {
        if ($rawCidrs === null) {
            return null;
        }
        $items = is_string($rawCidrs)
            ? preg_split('/[\r\n,;]+/', $rawCidrs) ?: []
            : $rawCidrs;

        $clean = [];
        foreach ($items as $item) {
            $val = trim((string) $item);
            if ($val === '') {
                continue;
            }
            $ipPart = str_contains($val, '/') ? trim(explode('/', $val, 2)[0]) : $val;
            if (@inet_pton($ipPart) === false) {
                continue;
            }
            $clean[] = $val;
        }

        $clean = array_values(array_unique($clean));

        return $clean !== [] ? $clean : null;
    }

    public function isReauthValid(): bool
    {
        try {
            if (app()->bound('request') && request()->hasSession()) {
                $raw = request()->session()->get(self::REAUTH_SESSION_KEY);
                if ($raw && Carbon::parse($raw)->addMinutes(self::REAUTH_TTL_MINUTES)->isFuture()) {
                    return true;
                }
            }
            $user = auth()->user();
            if ($user) {
                $cached = \Illuminate\Support\Facades\Cache::get("drive_reauth_user:{$user->id}");
                if ($cached && Carbon::parse($cached)->isFuture()) {
                    return true;
                }
            }

            return false;
        } catch (Throwable) {
            return false;
        }
    }

    public function reauthExpiresAt(): ?string
    {
        try {
            if (app()->bound('request') && request()->hasSession()) {
                $raw = request()->session()->get(self::REAUTH_SESSION_KEY);
                if ($raw) {
                    $expires = Carbon::parse($raw)->addMinutes(self::REAUTH_TTL_MINUTES);
                    if ($expires->isFuture()) {
                        return $expires->toISOString();
                    }
                }
            }
            $user = auth()->user();
            if ($user) {
                $cached = \Illuminate\Support\Facades\Cache::get("drive_reauth_user:{$user->id}");
                if ($cached && Carbon::parse($cached)->isFuture()) {
                    return Carbon::parse($cached)->toISOString();
                }
            }

            return null;
        } catch (Throwable) {
            return null;
        }
    }

    public function markReauthVerified(): string
    {
        $now = now();
        $expires = $now->copy()->addMinutes(self::REAUTH_TTL_MINUTES);
        if (app()->bound('request') && request()->hasSession()) {
            request()->session()->put(self::REAUTH_SESSION_KEY, $now->toISOString());
        }
        $user = auth()->user();
        if ($user) {
            \Illuminate\Support\Facades\Cache::put("drive_reauth_user:{$user->id}", $expires->toISOString(), $expires);
        }

        return $expires->toISOString();
    }

    public function buildWatermarkText(?User $user, ?string $ip = null): string
    {
        $ts = now()->format('Y-m-d H:i');
        if ($user) {
            $user->loadMissing('department:id,name');
            $dept = $user->department?->name ?: 'General';

            return implode(' · ', array_filter([
                (string) $user->name,
                (string) $user->email,
                $dept,
                $ts,
            ]));
        }

        return 'Public Share · ' . ($ip ?: 'Guest') . ' · ' . $ts;
    }

    /**
     * Validate and normalize share link expiry against org/dept policy ceilings.
     */
    public function enforcePublicLinkPolicy(
        string $generalAccess,
        ?string $sensitivityLabel,
        ?Carbon $expiresAt,
        bool $hasPasscode,
        ?int $departmentId,
    ): array {
        $policy = $this->effectivePolicyForDepartment($departmentId);
        $errors = [];

        if ($generalAccess === 'anyone_with_link') {
            if ($policy['block_anyone_with_link']) {
                $errors[] = 'Public "Anyone with the link" sharing is blocked by organization/department policy.';
            }
            if (in_array($sensitivityLabel, ['confidential', 'strictly_confidential'], true)) {
                $errors[] = 'Confidential and Strictly Confidential items cannot enable "Anyone with the link".';
            }
            if ($policy['require_passcode_for_public_link'] && ! $hasPasscode) {
                $errors[] = 'A passcode is required for "Anyone with the link" shares by policy.';
            }
            if ($policy['max_public_link_days'] !== null) {
                $maxAt = now()->addDays((int) $policy['max_public_link_days']);
                if ($expiresAt === null || $expiresAt->greaterThan($maxAt)) {
                    $expiresAt = $maxAt;
                }
            }
        }

        return [
            'errors' => $errors,
            'expires_at' => $expiresAt,
            'policy' => $policy,
        ];
    }

    public static function parseExpiresAt(mixed $raw): ?Carbon
    {
        if ($raw === null || $raw === '') {
            return null;
        }
        try {
            return Carbon::parse((string) $raw);
        } catch (Throwable) {
            return null;
        }
    }

    /**
     * Extract & validate governance field updates from a syncPermissions payload,
     * enforcing org/dept policy ceilings and confidentiality label rules.
     *
     * @param  array<string, mixed>  $data
     * @param  \Illuminate\Database\Eloquent\Model  $item
     * @return array{updates: array<string, mixed>, errors: array<int, string>}
     */
    public function extractGovernanceUpdates(array $data, $item, string $effectiveGeneralAccess, ?int $departmentId): array
    {
        $updates = [];

        if (array_key_exists('editors_can_share', $data)) {
            $updates['editors_can_share'] = (bool) $data['editors_can_share'];
        }
        if (array_key_exists('sensitivity_label', $data)) {
            $updates['sensitivity_label'] = self::sanitizeSensitivityLabel($data['sensitivity_label']);
        }
        if (array_key_exists('watermark_enabled', $data)) {
            $updates['watermark_enabled'] = $data['watermark_enabled'] === null ? null : (bool) $data['watermark_enabled'];
        }
        if (array_key_exists('require_reauth', $data)) {
            $updates['require_reauth'] = (bool) $data['require_reauth'];
        }
        if (array_key_exists('allowed_branch_ids', $data)) {
            $updates['allowed_branch_ids'] = self::sanitizeBranchIds(is_array($data['allowed_branch_ids']) ? $data['allowed_branch_ids'] : null);
        }
        if (array_key_exists('allowed_ip_cidrs', $data)) {
            $updates['allowed_ip_cidrs'] = self::sanitizeIpCidrs($data['allowed_ip_cidrs']);
        }
        if (array_key_exists('share_link_max_views', $data)) {
            $updates['share_link_max_views'] = ($data['share_link_max_views'] === null || $data['share_link_max_views'] === '')
                ? null
                : max(1, (int) $data['share_link_max_views']);
        }
        if (array_key_exists('share_link_max_downloads', $data)) {
            $updates['share_link_max_downloads'] = ($data['share_link_max_downloads'] === null || $data['share_link_max_downloads'] === '')
                ? null
                : max(1, (int) $data['share_link_max_downloads']);
        }
        if (array_key_exists('share_link_expires_at', $data)) {
            $updates['share_link_expires_at'] = self::parseExpiresAt($data['share_link_expires_at']);
        }

        if (! empty($data['clear_share_link_passcode'])) {
            $updates['share_link_passcode_hash'] = null;
        } elseif (! empty($data['share_link_passcode'])) {
            $updates['share_link_passcode_hash'] = \Illuminate\Support\Facades\Hash::make((string) $data['share_link_passcode']);
        }

        $effectiveLabel = array_key_exists('sensitivity_label', $updates)
            ? $updates['sensitivity_label']
            : self::sanitizeSensitivityLabel($item->sensitivity_label ?? null);

        // Also enforce inherited confidentiality label from ancestor folder chain
        if (! empty($item->folder_id)) {
            $cursorId = (int) $item->folder_id;
            $guard = [];
            while ($cursorId > 0 && ! isset($guard[$cursorId])) {
                $guard[$cursorId] = true;
                $parent = \App\Models\DocumentIntelligence\CompanyDocumentFolder::find($cursorId);
                if (! $parent) {
                    break;
                }
                $parentLabel = self::sanitizeSensitivityLabel($parent->sensitivity_label ?? null);
                if (self::sensitivityRank($parentLabel) > self::sensitivityRank($effectiveLabel)) {
                    $effectiveLabel = $parentLabel;
                }
                $cursorId = $parent->parent_id ? (int) $parent->parent_id : 0;
            }
        }

        $effectiveExpiresAt = array_key_exists('share_link_expires_at', $updates)
            ? $updates['share_link_expires_at']
            : ($item->share_link_expires_at ? Carbon::parse($item->share_link_expires_at) : null);

        $hasPasscode = array_key_exists('share_link_passcode_hash', $updates)
            ? ! empty($updates['share_link_passcode_hash'])
            : ! empty($item->share_link_passcode_hash);

        $check = $this->enforcePublicLinkPolicy(
            $effectiveGeneralAccess,
            $effectiveLabel,
            $effectiveExpiresAt,
            $hasPasscode,
            $departmentId
        );

        if ($effectiveGeneralAccess === 'anyone_with_link' && $check['expires_at'] !== $effectiveExpiresAt) {
            $updates['share_link_expires_at'] = $check['expires_at'];
        }

        return [
            'updates' => $updates,
            'errors' => $check['errors'],
        ];
    }
}

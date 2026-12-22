<?php

namespace App\Providers;

use App\AI\Contracts\AIProviderInterface;
use App\AI\Providers\GeminiProvider;
use App\AI\Providers\OpenAIProvider;
use App\AI\Transcription\Contracts\TranscriptionProvider;
use App\AI\Transcription\Providers\GeminiTranscriptionProvider;
use App\DocumentIntelligence\Contracts\EmbeddingProviderInterface;
use App\DocumentIntelligence\Contracts\VectorSearchInterface;
use App\DocumentIntelligence\Ingestion\Providers\GeminiEmbeddingProvider;
use App\DocumentIntelligence\Ingestion\Providers\OpenAIEmbeddingProvider;
use App\DocumentIntelligence\Retrieval\HybridSearchService;
use App\Models\Position;
use App\Models\User;
use App\Security\Encryption\Contracts\EncryptionProviderInterface;
use App\Security\Encryption\EncryptionKeyManager;
use App\Security\Encryption\Providers\Aes256GcmProvider;
use Illuminate\Auth\Access\Response;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    /**
     * Register any application services.
     */
    public function register(): void
    {
        $this->app->register(ShareDataComposer::class);

        $this->app->bind(AIProviderInterface::class, function () {
            $provider = strtolower((string) config('ai.default_provider', 'openai'));

            return match ($provider) {
                'gemini' => new GeminiProvider(),
                'openai' => new OpenAIProvider(),
                default => new OpenAIProvider(),
            };
        });

        $this->app->bind(EmbeddingProviderInterface::class, function () {
            $provider = strtolower((string) config('document_intelligence.embeddings.provider', 'gemini'));

            return match ($provider) {
                'openai' => new OpenAIEmbeddingProvider(),
                'gemini' => new GeminiEmbeddingProvider(),
                default => new GeminiEmbeddingProvider(),
            };
        });

        $this->app->bind(VectorSearchInterface::class, HybridSearchService::class);
        $this->app->bind(EncryptionProviderInterface::class, Aes256GcmProvider::class);
        $this->app->singleton(EncryptionKeyManager::class);

        $this->app->bind(TranscriptionProvider::class, function () {
            $provider = strtolower((string) config('ai.transcription.provider', 'gemini'));

            return match ($provider) {
                'gemini' => new GeminiTranscriptionProvider(),
                default => new GeminiTranscriptionProvider(),
            };
        });
    }

    /**
     * Bootstrap any application services.
     */
    public function boot(): void
    {
        $kpiHasPosition = static function (User $user, array $allowed): bool {
            $current = strtolower(trim((string) optional($user->position)->name));
            $allowed = array_map(
                static fn(string $value): string => strtolower(trim($value)),
                $allowed
            );

            return in_array($current, $allowed, true);
        };

        Gate::define('isSuperAdmin', function (User $user) {
            return $user->position->name == "Super Admin";
        });

        Gate::define('isAGM', function (User $user) {


            $authorizedUsers = ["Super Admin", "AGM"];
            $usr = $user->position->name;

            return in_array($usr, $authorizedUsers);
        });

        Gate::define('isSupplierDataApprover', function (User $user) {
            $authorizedUsers = ["Super Admin", "AGM", "Inventory", "Purchaser"];
            $usr = $user->position->name;

            return in_array($usr, $authorizedUsers);
        });

        Gate::define('isInventory', function (User $user) {
            // return $user->position->name == "Inventory";
            $authorizedUsers = ["Inventory", "Super Admin", "Purchaser"];

            $usr = $user->position->name;

            return in_array($usr, $authorizedUsers);
        });

        Gate::define('isPurchaser', function (User $user) {
            $authorizedUsers = ["Purchaser", "Super Admin", 'Inventory'];
            $usr = $user->position->name;

            return in_array($usr, $authorizedUsers);
        });

        Gate::define('isBranchSupervisor', function (User $user) {
            // return $user->position->name == "";

            $authorizedUsers = ["Branch Supervisor", "Super Admin"];
            $usr = $user->position->name;

            return in_array($usr, $authorizedUsers);
        });

        Gate::define('isGuest', function (User $user) {
            return $user->position->name == "Guest";
        });

        Gate::define('isAuthorizedToEndMeeting', function (User $user) {
            $authorizedUsers = ["Super Admin", "AGM", "Inventory", "Purchaser"];
            $usr = $user->position->name;

            return in_array($usr, $authorizedUsers);
        });

        Gate::define('isAuthorized', function (User $user) {
            $authorizedUsers = ["Super Admin", "AGM", "Inventory", "Purchaser", "Branch Supervisor"];

            $usr = $user->position->name;

            return in_array($usr, $authorizedUsers);
        });

        Gate::define('isCreator', function (User $user) {
            $authorizedUsers = ["Super Admin", "AGM", "Inventory", "Purchaser", "Branch Supervisor"];

            $usr = $user->position->name;

            return in_array($usr, $authorizedUsers);
        });

        Gate::define('isCanceller', function (User $user) {
            $authorizedUsers = ["Super Admin", "AGM", "Inventory", "Purchaser"];

            $usr = $user->position->name;

            return in_array($usr, $authorizedUsers);
        });

        Gate::define('isSupplierDataCreator', function (User $user) {
            $authorizedUsers = ["Super Admin", "Inventory", "Purchaser"];

            $usr = $user->position->name;

            return in_array($usr, $authorizedUsers);
        });

        Gate::define('isQuotationViewer', function (User $user) {
            $authorizedUsers = ["Super Admin", "Inventory", "AGM", "Purchaser"];

            $usr = $user->position->name;

            return in_array($usr, $authorizedUsers);
        });

        Gate::define('isOrderApprover', function (User $user) {
            $authorizedUsers = ["Super Admin", "Purchaser", "AGM", 'Inventory'];

            $usr = $user->position->name;

            return in_array($usr, $authorizedUsers);
        });

        Gate::define('isOrderMaker', function (User $user) {
            $authorizedUsers = ["Super Admin", "Purchaser", 'Inventory'];

            $usr = $user->position->name;

            return in_array($usr, $authorizedUsers);
        });

        Gate::define('isAllCommentReader', function (User $user) {
            $authorizedUsers = ["Super Admin", "Purchaser", "AGM", "Inventory"];
            $usr = $user->position->name;

            return in_array($usr, $authorizedUsers);
        });

        Gate::define('isMarketing', function (User $user) {
            $authorizedUsers = ["Super Admin", "Marketing"];
            $usr = $user->position->name;

            return in_array($usr, $authorizedUsers);
        });

        Gate::define('branchChooserInStockUpdate', function (User $user) {
            $authorizedUsers = ["Super Admin", "Branch Monitor"];
            $usr = $user->position->name;

            return in_array($usr, $authorizedUsers);
        });

        Gate::define('closeOrder', function (User $user) {
            $authorizedUsers = ["Super Admin", "Branch Supervisor"];
            $usr = $user->position->name;

            return in_array($usr, $authorizedUsers);
        });

        Gate::define('kpiManageTemplates', function (User $user) use ($kpiHasPosition) {
            return $kpiHasPosition($user, ['Super Admin', 'Assistant Manager', 'Manager']);
        });

        Gate::define('kpiManageAssignments', function (User $user) use ($kpiHasPosition) {
            return $kpiHasPosition($user, ['Super Admin', 'Assistant Manager', 'Manager']);
        });

        Gate::define('kpiManageHolidays', function (User $user) use ($kpiHasPosition) {
            return $kpiHasPosition($user, ['Super Admin', 'Assistant Manager', 'Manager']);
        });

        Gate::define('kpiManageImports', function (User $user) use ($kpiHasPosition) {
            return $kpiHasPosition($user, ['Super Admin', 'Manager']);
        });

        Gate::define('kpiApproveExclusions', function (User $user) use ($kpiHasPosition) {
            return $kpiHasPosition($user, ['Super Admin', 'Assistant Manager', 'Manager']);
        });

        Gate::define('kpiViewCompanyLeaderboard', function (User $user) use ($kpiHasPosition) {
            return $kpiHasPosition(
                $user,
                ['Super Admin', 'Supervisor', 'Assistant Manager', 'Manager', 'Assistant General Manager', 'CEO']
            );
        });

        Gate::define('kpiApproveTasks', function (User $user) use ($kpiHasPosition) {
            return $kpiHasPosition(
                $user,
                ['Super Admin', 'Supervisor', 'Assistant Manager', 'Manager', 'Assistant General Manager', 'CEO']
            );
        });

        //Allow to view certificate if user from Hr department or user is Super Admin and user itself. We use department id from user table.
        Gate::define('kpiViewCertificateDepartment', function (User $user, User $certificateOwner) {
            if ($user->id === $certificateOwner->id) {
                return true;
            }

            //if user is Super Admin, allow to view certificate
            if ($user->position->name === 'Super Admin') {
                return true;
            }

            //get user from url and add his department name to allowed departments array, then check if user department is in allowed departments array
            $authorizedDepartments = ['HR', 'Audit', optional($certificateOwner->department)->name];
            $userDepartment = optional($user->department)->name;

            return in_array($userDepartment, $authorizedDepartments, true) || $user->position->name === 'Super Admin';
        });
    }
}

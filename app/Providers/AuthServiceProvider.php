<?php

namespace App\Providers;

// use Illuminate\Support\Facades\Gate;

use App\Models\User;
use Illuminate\Foundation\Support\Providers\AuthServiceProvider as ServiceProvider;
use Illuminate\Support\Facades\Gate;

class AuthServiceProvider extends ServiceProvider
{
    /**
     * The model to policy mappings for the application.
     *
     * @var array<class-string, class-string>
     */
    protected $policies = [
        \App\Models\User::class => \App\Policies\UserPolicy::class,
        \Spatie\Permission\Models\Role::class => \App\Policies\RolePolicy::class,
        \Spatie\Permission\Models\Permission::class => \App\Policies\PermissionPolicy::class,
        \App\Models\CompanyDocument::class => \App\Policies\CompanyDocumentPolicy::class,
        \App\Models\DigitalAsset\SoftwareAccount::class => \App\Policies\DigitalAsset\SoftwareAccountPolicy::class,
        \App\Models\DigitalAsset\SoftwarePlatform::class => \App\Policies\DigitalAsset\SoftwarePlatformPolicy::class,
        \App\Models\DigitalAsset\SoftwarePropertyDefinition::class => \App\Policies\DigitalAsset\SoftwarePropertyDefinitionPolicy::class,
        \App\Models\DigitalAsset\SoftwareDevice::class => \App\Policies\DigitalAsset\SoftwareDevicePolicy::class,
        \App\Models\DigitalAsset\SoftwareAccountReview::class => \App\Policies\DigitalAsset\SoftwareAccountReviewPolicy::class,
        \App\Models\TodoList::class => \App\Policies\TodoListPolicy::class,
        \App\Models\AI\AIConversation::class => \App\Policies\AIConversationPolicy::class,
        \App\Models\AI\MeetingRecording::class => \App\Policies\MeetingRecordingPolicy::class,
    ];

    /**
     * Register any authentication / authorization services.
     */
    public function boot(): void
    {
        // Implicitly grant ONLY the Spatie "super_admin" role all permissions
        Gate::before(function ($user, $ability) {
            return ($user instanceof User && $user->hasRole('super_admin')) ? true : null;
        });

        Gate::define('isIT', function( $user){
            return optional($user->position)->name == "IT";
        });

        Gate::define('manageOperationTitles', function (User $user) {
            return $user->isAdmin() || optional($user->position)->name === 'IT';
        });

        Gate::define('training.catalog.create', function (User $user) {
            return $user->hasPermissionTo('training.catalog.create') || $user->hasPermissionTo('training.catalog.crate');
        });

        Gate::define('training.catalog.crate', function (User $user) {
            return $user->hasPermissionTo('training.catalog.create') || $user->hasPermissionTo('training.catalog.crate');
        });

        Gate::define('training-session.read', function (User $user) {
            return $user->hasPermissionTo('training-session.read')
                || $user->hasPermissionTo('training.session.read')
                || $user->hasPermissionTo('training.session.view')
                || $user->hasPermissionTo('training.catalog.view');
        });

        Gate::define('training-session.create', function (User $user) {
            return $user->hasPermissionTo('training-session.create')
                || $user->hasPermissionTo('training.session.create')
                || $user->hasPermissionTo('training.catalog.create')
                || $user->hasPermissionTo('training.catalog.crate');
        });

        Gate::define('training-session.update', function (User $user) {
            return $user->hasPermissionTo('training-session.update')
                || $user->hasPermissionTo('training.session.update')
                || $user->hasPermissionTo('training.catalog.update');
        });

        Gate::define('training-session.delete', function (User $user) {
            return $user->hasPermissionTo('training-session.delete')
                || $user->hasPermissionTo('training.session.delete')
                || $user->hasPermissionTo('training.catalog.delete');
        });
    }
}

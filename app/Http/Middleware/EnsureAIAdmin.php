<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class EnsureAIAdmin
{
    public function handle(Request $request, Closure $next): Response
    {
        $user = $request->user();

        if (! $user) {
            abort(401, 'Unauthenticated.');
        }

        if ((bool) ($user->suspended ?? false)) {
            abort(403, 'Account suspended.');
        }

        $dashboardPermission = (string) config('ai.dashboard_permission', 'ai.dashboard.view');
        $settingsPermission = (string) config('ai.settings_permission', 'ai.settings.manage');

        $isAuthorized = $user->hasRole('super_admin')
            || $user->can($dashboardPermission)
            || $user->can($settingsPermission);

        if (! $isAuthorized) {
            abort(403, 'Permission (ai.dashboard.view) is required to view the AI Usage Dashboard.');
        }

        return $next($request);
    }
}

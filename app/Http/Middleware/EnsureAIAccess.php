<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class EnsureAIAccess
{
    public function handle(Request $request, Closure $next): Response
    {
        $user = $request->user();

        if (! $user) {
            abort(401, 'Unauthenticated.');
        }

        if ((bool) ($user->suspended ?? false)) {
            abort(403, 'Your account is suspended and cannot access AI services.');
        }

        if (config('ai.require_permission', true)) {
            $permission = (string) config('ai.permission_name', 'ai.access');
            $allowed = $user->hasRole('super_admin') || $user->can($permission);

            if (! $allowed) {
                abort(403, 'You do not have permission (ai.access) to use the AI Assistant.');
            }
        }

        return $next($request);
    }
}

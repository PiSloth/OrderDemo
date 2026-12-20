<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class EnsureContentCreatorManager
{
    public function handle(Request $request, Closure $next): Response
    {
        $user = $request->user();
        abort_unless($user && ($user->hasRole('super_admin') || $user->hasRole('studio_manager') || $user->can('ai.content_creator.manage')), 403);
        return $next($request);
    }
}

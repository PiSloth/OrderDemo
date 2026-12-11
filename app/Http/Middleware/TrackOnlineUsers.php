<?php

namespace App\Http\Middleware;

use App\Support\OnlineUserTracker;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class TrackOnlineUsers
{
    public function handle(Request $request, Closure $next): Response
    {
        try {
            if ($request->user()) {
                $source = $request->is('api/v1/mobile/*') ? 'mobile' : 'web';

                OnlineUserTracker::record($request->user(), $source);
            }
        } catch (\Throwable $e) {
            // Never block a user request if cache storage fails
        }

        return $next($request);
    }
}

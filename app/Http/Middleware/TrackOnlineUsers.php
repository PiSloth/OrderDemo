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
                OnlineUserTracker::record($request->user());
            }
        } catch (\Throwable $e) {
            // Never block a user request if cache storage fails
        }

        return $next($request);
    }
}

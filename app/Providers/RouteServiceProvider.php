<?php

namespace App\Providers;

use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Foundation\Support\Providers\RouteServiceProvider as ServiceProvider;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Facades\Route;


class RouteServiceProvider extends ServiceProvider
{
    /**
     * The path to your application's "home" route.
     *
     * Typically, users are redirected here after authentication.
     *
     * @var string
     */
    public const HOME = '/sale-kpi';

    /**
     * Define your route model bindings, pattern filters, and other route configuration.
     */
    public function boot(): void
    {
        // Route::enableFragmentIdValidation();
        RateLimiter::for('api', function (Request $request) {
            return Limit::perMinute(60)->by($request->user()?->id ?: $request->ip());
        });

        RateLimiter::for('ai-api', function (Request $request) {
            $perMinute = max(1, (int) config('ai.rate_limits.api_per_minute', 60));

            return Limit::perMinute($perMinute)->by('ai-api:' . ($request->user()?->id ?: $request->ip()));
        });

        RateLimiter::for('ai-messages', function (Request $request) {
            $perMinute = max(1, (int) config('ai.rate_limits.messages_per_minute', 20));

            return Limit::perMinute($perMinute)->by('ai-messages:' . ($request->user()?->id ?: $request->ip()));
        });

        RateLimiter::for('ai-meeting-chunks', function (Request $request) {
            return Limit::perMinute(120)->by('ai-meeting-chunks:' . ($request->user()?->id ?: $request->ip()));
        });

        $this->routes(function () {
            Route::middleware('api')
                ->prefix('api')
                ->group(base_path('routes/api.php'));

            Route::middleware('web')
                ->group(base_path('routes/web.php'));
        });
    }
}

<?php

namespace App\Http\Controllers\Api\Mobile;

use App\Http\Controllers\Controller;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\ValidationException;

class MobileAuthController extends Controller
{
    /**
     * Handle mobile submitter login.
     */
    public function login(Request $request): JsonResponse
    {
        $request->validate([
            'email' => 'required|email',
            'password' => 'required',
            'device_name' => 'nullable|string',
        ]);

        $user = User::where('email', $request->email)->first();

        if (!$user || !Hash::check($request->password, $user->password)) {
            throw ValidationException::withMessages([
                'email' => ['Invalid credentials provided.'],
            ]);
        }

        if ($user->suspended) {
            return response()->json([
                'message' => 'Your account is suspended. Please contact your administrator.'
            ], 403);
        }

        $deviceName = $request->device_name ?? 'mobile_app';
        $token = $user->createToken($deviceName)->plainTextToken;

        return response()->json([
            'message' => 'Login successful',
            'token' => $token,
            'user' => $this->formatUser($user, $request),
        ]);
    }

    /**
     * Return authenticated user profile.
     */
    public function profile(Request $request): JsonResponse
    {
        return response()->json([
            'user' => $this->formatUser($request->user(), $request),
        ]);
    }

    /**
     * Upload or replace the authenticated user's profile photo.
     */
    public function uploadPhoto(Request $request): JsonResponse
    {
        $request->validate([
            'photo' => ['required', 'image', 'mimes:jpeg,png,jpg,webp', 'max:5120'],
        ]);

        $user = $request->user();

        if (!empty($user->profile_photo_path)) {
            Storage::disk('public')->delete($user->profile_photo_path);
        }

        $path = $request->file('photo')->store('profile-photos', 'public');
        $user->profile_photo_path = $path;
        $user->save();

        return response()->json([
            'message' => 'Profile photo updated.',
            'user' => $this->formatUser($user->fresh(), $request),
        ]);
    }

    protected function formatUser(User $user, ?Request $request = null): array
    {
        $user->loadMissing(['department:id,name', 'position:id,name', 'officePosition:id,name', 'branch:id,name', 'location:id,name']);

        $photoUrl = null;
        if (!empty($user->profile_photo_path)) {
            $rawPath = trim((string) $user->profile_photo_path);
            if (str_starts_with($rawPath, 'http://') || str_starts_with($rawPath, 'https://')) {
                $photoUrl = $rawPath;
            } else {
                $relativeUrl = str_starts_with($rawPath, '/storage/') || str_starts_with($rawPath, 'storage/')
                    ? '/' . ltrim($rawPath, '/')
                    : Storage::disk('public')->url($rawPath);

                if (str_starts_with($relativeUrl, 'http://') || str_starts_with($relativeUrl, 'https://')) {
                    $photoUrl = $relativeUrl;
                } else {
                    $host = $request ? rtrim($request->getSchemeAndHttpHost(), '/') : rtrim((string) config('app.url'), '/');
                    $photoUrl = $host . '/' . ltrim($relativeUrl, '/');
                }
            }

            $version = $user->updated_at?->timestamp ?? time();
            $photoUrl .= (str_contains($photoUrl, '?') ? '&' : '?') . 'v=' . $version;
        }

        return [
            'id' => $user->id,
            'name' => $user->name,
            'email' => $user->email,
            'role' => $user->role,
            'department' => $user->department?->name,
            'position' => $user->officePosition?->name ?? $user->position?->name,
            'branch' => $user->branch?->name,
            'location' => $user->location?->name,
            'employment_start_date' => $user->employment_start_date
                ? \Carbon\Carbon::parse($user->employment_start_date)->format('M j, Y')
                : null,
            'profile_photo_url' => $photoUrl,
        ];
    }

    /**
     * Update authenticated user's profile and optionally change password.
     * Revokes all other Sanctum tokens whenever the password is changed.
     */
    public function updateProfile(Request $request): JsonResponse
    {
        $user = $request->user();

        $validated = $request->validate([
            'name' => 'sometimes|required|string|max:255',
            'current_password' => 'required_with:password|string',
            'password' => 'nullable|string|min:8|confirmed',
        ]);

        if (!empty($validated['password'])) {
            if (!Hash::check($validated['current_password'], $user->password)) {
                throw ValidationException::withMessages([
                    'current_password' => ['The provided current password is incorrect.'],
                ]);
            }

            $user->password = Hash::make($validated['password']);
        }

        if (isset($validated['name'])) {
            $user->name = $validated['name'];
        }

        $user->save();

        // Revoke all other Sanctum tokens when the user changes their password
        if (!empty($validated['password'])) {
            $currentTokenId = $user->currentAccessToken()?->id;

            $user->tokens()
                ->when($currentTokenId, fn ($query) => $query->where('id', '!=', $currentTokenId))
                ->delete();
        }

        return response()->json([
            'message' => 'Profile updated successfully.',
            'user' => $this->formatUser($user, $request),
        ]);
    }

    /**
     * Register or update the authenticated user's Expo push notification token.
     */
    public function registerPushToken(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'expo_push_token' => ['nullable', 'string', 'max:255'],
        ]);

        $user = $request->user();
        $user->expo_push_token = $validated['expo_push_token'] ?: null;
        $user->save();

        return response()->json([
            'message' => 'Push token updated.',
        ]);
    }

    /**
     * Logout and revoke current token.
     */
    public function logout(Request $request): JsonResponse
    {
        $user = $request->user();
        if ($user) {
            $user->expo_push_token = null;
            $user->save();
            $user->currentAccessToken()?->delete();
        }

        return response()->json([
            'message' => 'Successfully logged out.',
        ]);
    }
}

<?php

namespace Tests\Feature\AI;

use App\Models\AI\AIConversation;
use App\Models\Branch;
use App\Models\Position;
use App\Models\User;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Laravel\Sanctum\Sanctum;
use Spatie\Permission\Models\Permission;
use Spatie\Permission\Models\Role;
use Tests\TestCase;

class AIConversationApiTest extends TestCase
{
    use DatabaseTransactions;

    protected function setUp(): void
    {
        parent::setUp();

        config()->set('ai.default_provider', 'openai');
    }

    private function createTestUser(array $overrides = [], bool $grantAiAccess = true): User
    {
        $position = Position::firstOrCreate(['name' => 'Staff']);
        $branch = Branch::firstOrCreate(['name' => 'Main Branch']);

        $user = User::factory()->create(array_merge([
            'position_id' => $position->id,
            'branch_id' => $branch->id,
            'suspended' => false,
        ], $overrides));

        if ($grantAiAccess) {
            Permission::firstOrCreate(['name' => 'ai.access', 'guard_name' => 'web']);
            $user->givePermissionTo('ai.access');
        }

        return $user;
    }

    public function test_user_without_ai_access_permission_is_forbidden(): void
    {
        $user = $this->createTestUser([], false);
        Sanctum::actingAs($user);

        $this->getJson('/api/v1/ai/conversations')->assertForbidden();
        $this->postJson('/api/v1/ai/conversations')->assertForbidden();
    }

    public function test_unauthenticated_requests_are_rejected(): void
    {
        $this->getJson('/api/v1/ai/conversations')->assertUnauthorized();
        $this->postJson('/api/v1/ai/conversations')->assertUnauthorized();
        $this->getJson('/api/v1/ai/usage')->assertUnauthorized();
    }

    public function test_suspended_user_is_forbidden(): void
    {
        $user = $this->createTestUser(['suspended' => true]);
        Sanctum::actingAs($user);

        $this->getJson('/api/v1/ai/conversations')->assertForbidden();
    }

    public function test_authenticated_user_can_create_list_view_and_delete_conversations(): void
    {
        $user = $this->createTestUser();
        $otherUser = $this->createTestUser();
        Sanctum::actingAs($user);

        // Even if client tries to spoof user_id, server must use authenticated user.
        $createRes = $this->postJson('/api/v1/ai/conversations', [
            'title' => 'Quarterly Planning',
            'model' => 'gpt-4.1-mini',
            'user_id' => $otherUser->id,
        ]);

        $createRes->assertCreated()
            ->assertJsonPath('data.title', 'Quarterly Planning')
            ->assertJsonPath('data.model', 'gpt-4.1-mini')
            ->assertJsonPath('data.provider', 'openai');

        $uuid = $createRes->json('data.uuid');
        $this->assertNotEmpty($uuid);

        $this->assertDatabaseHas('ai_conversations', [
            'uuid' => $uuid,
            'user_id' => $user->id,
        ]);

        $this->getJson("/api/v1/ai/conversations/{$uuid}")
            ->assertOk()
            ->assertJsonPath('data.uuid', $uuid);

        $this->deleteJson("/api/v1/ai/conversations/{$uuid}")
            ->assertOk();

        $this->assertDatabaseMissing('ai_conversations', ['uuid' => $uuid]);
    }

    public function test_conversation_history_is_paginated_and_isolated_per_user(): void
    {
        $userA = $this->createTestUser();
        $userB = $this->createTestUser();

        for ($i = 1; $i <= 5; $i++) {
            AIConversation::create([
                'user_id' => $userA->id,
                'title' => "Conv {$i}",
                'provider' => 'openai',
                'model' => 'gpt-4.1-mini',
                'status' => 'active',
                'last_message_at' => now()->addMinutes($i),
            ]);
        }

        AIConversation::create([
            'user_id' => $userB->id,
            'title' => 'Other User Conv',
            'provider' => 'openai',
            'model' => 'gpt-4.1-mini',
            'status' => 'active',
        ]);

        Sanctum::actingAs($userA);

        $page1 = $this->getJson('/api/v1/ai/conversations?per_page=2&page=1')
            ->assertOk();

        $this->assertCount(2, $page1->json('data'));
        $this->assertSame(5, $page1->json('meta.total'));
        $this->assertSame('Conv 5', $page1->json('data.0.title'));

        $page3 = $this->getJson('/api/v1/ai/conversations?per_page=2&page=3')
            ->assertOk();

        $this->assertCount(1, $page3->json('data'));
    }

    public function test_other_user_including_super_admin_cannot_access_or_delete_another_users_conversation(): void
    {
        $owner = $this->createTestUser();
        $otherUser = $this->createTestUser();

        $superAdminRole = Role::firstOrCreate(['name' => 'super_admin', 'guard_name' => 'web']);
        $otherUser->assignRole($superAdminRole);

        $conversation = AIConversation::create([
            'user_id' => $owner->id,
            'title' => 'Private HR Draft',
            'provider' => 'openai',
            'model' => 'gpt-4.1-mini',
            'status' => 'active',
        ]);

        Sanctum::actingAs($otherUser);

        $this->getJson("/api/v1/ai/conversations/{$conversation->uuid}")->assertNotFound();
        $this->deleteJson("/api/v1/ai/conversations/{$conversation->uuid}")->assertNotFound();
        $this->postJson("/api/v1/ai/conversations/{$conversation->uuid}/messages", [
            'content' => 'Trying to hijack conversation',
        ])->assertNotFound();

        $this->assertDatabaseHas('ai_conversations', ['id' => $conversation->id]);
    }
}

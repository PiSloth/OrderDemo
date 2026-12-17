<?php

namespace Tests\Feature\DocumentIntelligence;

use App\Models\User;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Support\Facades\DB;
use Spatie\Permission\Models\Permission;
use Tests\TestCase;
use ZipArchive;

class WordDocumentTest extends TestCase
{
    use DatabaseTransactions;

    protected function makeEmployee(string $name, ?int $departmentId = null, array $perms = []): User
    {
        $positionId = DB::table('positions')->value('id') ?? 1;
        $user = User::factory()->create([
            'name' => $name,
            'department_id' => $departmentId,
            'position_id' => $positionId,
            'suspended' => false,
        ]);

        foreach ($perms as $perm) {
            Permission::findOrCreate($perm, 'web');
            $user->givePermissionTo($perm);
        }

        return $user;
    }

    public function test_employee_can_create_autosave_and_export_docx_word_document(): void
    {
        $deptId = DB::table('departments')->value('id');
        $owner = $this->makeEmployee('Word Author', $deptId, ['di.documents.upload']);

        // Create with SOP template
        $create = $this->actingAs($owner)
            ->postJson('/api/v1/di/word-docs', [
                'title' => 'Warehouse Receiving SOP',
                'visibility' => 'department',
                'template' => 'sop',
            ]);

        $create->assertStatus(201)
            ->assertJsonPath('data.title', 'Warehouse Receiving SOP');

        $uuid = $create->json('data.uuid');
        $this->assertNotEmpty($uuid);

        // Auto-save rich HTML content
        $save = $this->actingAs($owner)
            ->putJson("/api/v1/di/word-docs/{$uuid}/autosave", [
                'title' => 'Warehouse Receiving SOP v2',
                'content_html' => '<h1>Warehouse Receiving SOP</h1><p>Always verify <strong>purchase orders</strong> before signing.</p><table><tr><th>Step</th><th>Owner</th></tr><tr><td>Inspect</td><td>Supervisor</td></tr></table>',
            ]);

        $save->assertOk()
            ->assertJsonPath('data.title', 'Warehouse Receiving SOP v2');
        $this->assertGreaterThan(5, (int) $save->json('data.word_count'));

        // Export .docx and verify it is a valid OOXML ZIP with word/document.xml
        $export = $this->actingAs($owner)
            ->get("/api/v1/di/word-docs/{$uuid}/export-docx");

        $export->assertOk();
        $this->assertStringContainsString(
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            (string) $export->headers->get('Content-Type')
        );

        $tmpZip = tempnam(sys_get_temp_dir(), 'test_docx_');
        file_put_contents($tmpZip, $export->getContent());
        $zip = new ZipArchive;
        $this->assertTrue($zip->open($tmpZip) === true);
        $docXml = $zip->getFromName('word/document.xml');
        $zip->close();
        @unlink($tmpZip);

        $this->assertIsString($docXml);
        $this->assertStringContainsString('Warehouse Receiving SOP', $docXml);
        $this->assertStringContainsString('purchase orders', $docXml);
    }

    public function test_restricted_word_document_enforces_view_and_edit_permissions(): void
    {
        $deptId = DB::table('departments')->value('id');
        $owner = $this->makeEmployee('Doc Owner', $deptId, ['di.documents.upload']);
        $other = $this->makeEmployee('Other Staff', null, []);

        $create = $this->actingAs($owner)
            ->postJson('/api/v1/di/word-docs', [
                'title' => 'Executive Confidential Memo',
                'visibility' => 'restricted',
            ]);
        $create->assertStatus(201);
        $uuid = $create->json('data.uuid');

        // Unauthorized user cannot view, autosave, or export
        $this->actingAs($other)->getJson("/api/v1/di/word-docs/{$uuid}")->assertStatus(403);
        $this->actingAs($other)->putJson("/api/v1/di/word-docs/{$uuid}/autosave", [
            'content_html' => '<p>Unauthorized</p>',
        ])->assertStatus(403);
        $this->actingAs($other)->get("/api/v1/di/word-docs/{$uuid}/export-docx")->assertStatus(403);

        // Grant view-only permission to other user
        $this->actingAs($owner)->putJson("/api/v1/di/word-docs/{$uuid}/permissions", [
            'visibility' => 'restricted',
            'grants' => [
                [
                    'grantee_type' => 'user',
                    'grantee_id' => $other->id,
                    'can_view' => true,
                    'can_edit' => false,
                    'can_manage' => false,
                ],
            ],
        ])->assertOk();

        // Can now view & export, but still cannot edit
        $this->actingAs($other)->getJson("/api/v1/di/word-docs/{$uuid}")->assertOk();
        $this->actingAs($other)->putJson("/api/v1/di/word-docs/{$uuid}/autosave", [
            'content_html' => '<p>Still blocked</p>',
        ])->assertStatus(403);
    }
}

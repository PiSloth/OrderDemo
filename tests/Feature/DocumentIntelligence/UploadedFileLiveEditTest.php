<?php

namespace Tests\Feature\DocumentIntelligence;

use App\DocumentIntelligence\Preview\DocumentPreviewDataService;
use App\Models\User;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Spatie\Permission\Models\Permission;
use Tests\TestCase;
use ZipArchive;

class UploadedFileLiveEditTest extends TestCase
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

    public function test_uploaded_excel_can_save_edited_version_and_open_as_live_sheet(): void
    {
        $deptId = DB::table('departments')->value('id');
        $owner = $this->makeEmployee('Excel Owner', $deptId, ['di.documents.upload']);
        $viewer = $this->makeEmployee('Read Only User', $deptId, []);

        /** @var DocumentPreviewDataService $previewService */
        $previewService = app(DocumentPreviewDataService::class);
        $initialXlsx = $previewService->buildXlsxBinaryFromUniverWorkbook([
            'sheetOrder' => ['sheet_1'],
            'sheets' => [
                'sheet_1' => [
                    'id' => 'sheet_1',
                    'name' => 'Sales',
                    'cellData' => [
                        0 => [0 => ['v' => 'Branch', 't' => 1], 1 => ['v' => 'Amount', 't' => 1]],
                        1 => [0 => ['v' => 'Yangon', 't' => 1], 1 => ['v' => 1500, 't' => 2]],
                    ],
                ],
            ],
        ]);

        $upload = $this->actingAs($owner)->post('/api/v1/di/documents', [
            'title' => 'Monthly Branch Sales',
            'file' => UploadedFile::fake()->createWithContent('sales.xlsx', $initialXlsx),
            'visibility' => 'department',
            'status' => 'review',
        ]);
        $upload->assertStatus(201);
        $uuid = $upload->json('data.uuid');

        // Preview-data parses uploaded .xlsx into Univer workbook
        $preview = $this->actingAs($owner)->getJson("/api/v1/di/documents/{$uuid}/preview-data");
        $preview->assertOk()
            ->assertJsonPath('data.mode', 'sheet')
            ->assertJsonPath('data.workbook_data.sheets.sheet_1.cellData.1.0.v', 'Yangon');

        // By default live_edit_enabled is OFF -> even owner cannot save live version until enabled
        $this->assertFalse((bool) $upload->json('data.live_edit_enabled'));
        $this->actingAs($owner)->postJson("/api/v1/di/documents/{$uuid}/save-edited-version", [
            'mode' => 'sheet',
            'workbook_data' => $preview->json('data.workbook_data'),
        ])->assertStatus(403);

        // Manager/Owner toggles live_edit_enabled ON
        $this->actingAs($owner)->patchJson("/api/v1/di/documents/{$uuid}", [
            'live_edit_enabled' => true,
        ])->assertOk()->assertJsonPath('data.live_edit_enabled', true);

        // Non-manager STILL cannot save new version even when live_edit_enabled is ON
        $this->actingAs($viewer)->postJson("/api/v1/di/documents/{$uuid}/save-edited-version", [
            'mode' => 'sheet',
            'workbook_data' => $preview->json('data.workbook_data'),
        ])->assertStatus(403);

        // Owner edits cells + adds formula and saves as v2
        $editedWorkbook = $preview->json('data.workbook_data');
        $editedWorkbook['sheets']['sheet_1']['cellData'][2] = [
            0 => ['v' => 'Mandalay', 't' => 1],
            1 => ['v' => 2500, 't' => 2],
        ];
        $editedWorkbook['sheets']['sheet_1']['cellData'][3] = [
            0 => ['v' => 'Total', 't' => 1],
            1 => ['f' => '=SUM(B2:B3)', 'v' => 4000, 't' => 2],
        ];

        $saved = $this->actingAs($owner)->postJson("/api/v1/di/documents/{$uuid}/save-edited-version", [
            'mode' => 'sheet',
            'workbook_data' => $editedWorkbook,
            'change_notes' => 'Added Mandalay & total formula',
        ]);
        $saved->assertStatus(201)
            ->assertJsonPath('version', 2)
            ->assertJsonPath('data.current_version.version', 2);

        // Download v2 and verify it is a valid .xlsx containing Mandalay and SUM(B2:B3)
        $download = $this->actingAs($owner)->get("/api/v1/di/documents/{$uuid}/download");
        $download->assertOk();
        $tmpZip = tempnam(sys_get_temp_dir(), 'v2_xlsx_');
        file_put_contents($tmpZip, $download->streamedContent());
        $zip = new ZipArchive;
        $this->assertTrue($zip->open($tmpZip) === true);
        $sheetXml = $zip->getFromName('xl/worksheets/sheet1.xml');
        $zip->close();
        @unlink($tmpZip);

        $this->assertIsString($sheetXml);
        $this->assertStringContainsString('Mandalay', $sheetXml);
        $this->assertStringContainsString('SUM(B2:B3)', $sheetXml);

        // Open as Live Sheet creates a collaborative Live Knowledge Sheet
        $liveRes = $this->actingAs($owner)->postJson("/api/v1/di/documents/{$uuid}/open-as-live");
        $liveRes->assertStatus(201)
            ->assertJsonPath('type', 'sheet');
        $this->assertNotEmpty($liveRes->json('uuid'));
    }

    public function test_uploaded_word_can_save_edited_version_and_open_as_live_word_doc(): void
    {
        $deptId = DB::table('departments')->value('id');
        $owner = $this->makeEmployee('Word Owner', $deptId, ['di.documents.upload']);

        $upload = $this->actingAs($owner)->post('/api/v1/di/documents', [
            'title' => 'Leave Policy Draft',
            'file' => UploadedFile::fake()->createWithContent('policy.txt', "Leave Policy\nEmployees get 10 days."),
            'visibility' => 'department',
            'status' => 'review',
        ]);
        $upload->assertStatus(201);
        $uuid = $upload->json('data.uuid');

        // Enable live edit first (default is OFF)
        $this->actingAs($owner)->patchJson("/api/v1/di/documents/{$uuid}", [
            'live_edit_enabled' => true,
        ])->assertOk();

        // Save edited Univer Docs snapshot as v2 (.docx)
        $saved = $this->actingAs($owner)->postJson("/api/v1/di/documents/{$uuid}/save-edited-version", [
            'mode' => 'doc',
            'document_data' => [
                'body' => [
                    'dataStream' => "Updated Leave Policy\rEmployees get 14 days annual leave.\r\n",
                ],
            ],
        ]);
        $saved->assertStatus(201)
            ->assertJsonPath('version', 2)
            ->assertJsonPath('data.current_version.file_extension', 'docx');

        // Open as Live Word Doc
        $liveRes = $this->actingAs($owner)->postJson("/api/v1/di/documents/{$uuid}/open-as-live");
        $liveRes->assertStatus(201)
            ->assertJsonPath('type', 'word');
        $this->assertNotEmpty($liveRes->json('uuid'));
    }
}

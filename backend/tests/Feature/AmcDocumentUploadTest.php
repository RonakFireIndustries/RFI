<?php

namespace Tests\Feature;

use App\Models\Building;
use App\Models\BuildingAmc;
use App\Models\User;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Storage;
use Illuminate\Testing\TestResponse;
use Spatie\Permission\Models\Permission;
use Spatie\Permission\PermissionRegistrar;
use Tests\TestCase;

/**
 * Covers Form A / Form B / AMC Letter uploads on building AMCs.
 *
 * Only the migrations needed by these endpoints are run against SQLite, as in
 * AccountingTest (the full migration chain is MySQL-specific in places).
 */
class AmcDocumentUploadTest extends TestCase
{
    private const MIGRATIONS = [
        '0001_01_01_000000_create_users_table.php',
        '2026_05_30_083453_create_permission_tables.php',
        '2026_08_27_000000_add_is_super_admin_to_users_table.php',
        '2026_07_17_000001_create_buildings_table.php',
        '2026_08_18_000002_create_building_amcs_table.php',
        '2026_12_28_000001_add_documents_to_building_amcs_table.php',
    ];

    protected function setUp(): void
    {
        parent::setUp();

        // `buildings.site_id` references `sites`; a stub is enough for SQLite.
        Schema::create('sites', function (Blueprint $table) {
            $table->id();
            $table->string('name');
        });

        foreach (self::MIGRATIONS as $file) {
            $migration = require __DIR__ . '/../../database/migrations/' . $file;
            $migration->up();
        }

        Storage::fake('public');
    }

    private function superAdmin(): User
    {
        return User::factory()->create(['is_super_admin' => true]);
    }

    private function userWithPermissions(array $names): User
    {
        foreach ($names as $name) {
            Permission::findOrCreate($name, 'web');
        }
        app(PermissionRegistrar::class)->forgetCachedPermissions();

        $user = User::factory()->create();
        $user->givePermissionTo($names);

        return $user;
    }

    private function buildingWithAmc(): array
    {
        $building = Building::create(['name' => 'Sunshine Tower']);
        $amc = $building->amcs()->create(['vendor_name' => 'SafeFire', 'status' => 'Active']);

        return [$building, $amc];
    }

    private function uploadUrl(Building $building, BuildingAmc $amc): string
    {
        return "/api/v1/buildings/{$building->id}/amcs/{$amc->id}/documents";
    }

    private function uploadDocument(Building $building, BuildingAmc $amc, string $type, UploadedFile $file): TestResponse
    {
        return $this->post($this->uploadUrl($building, $amc), [
            'type' => $type,
            'file' => $file,
        ], ['Accept' => 'application/json']);
    }

    public function test_it_uploads_form_a_form_b_and_amc_letter(): void
    {
        $this->actingAs($this->superAdmin());
        [$building, $amc] = $this->buildingWithAmc();

        foreach (['form_a' => 'Form A.pdf', 'form_b' => 'Form B.pdf', 'amc_letter' => 'AMC Letter.pdf'] as $type => $fileName) {
            $this->uploadDocument($building, $amc, $type, UploadedFile::fake()->create($fileName, 64, 'application/pdf'))
                ->assertCreated()
                ->assertJsonPath("data.amc.{$type}_name", $fileName);
            Storage::disk('public')->assertExists($amc->fresh()->{"{$type}_path"});
        }

        $this->assertSame('Form A.pdf', $amc->fresh()->form_a_name);
        $this->assertSame('Form B.pdf', $amc->fresh()->form_b_name);
        $this->assertSame('AMC Letter.pdf', $amc->fresh()->amc_letter_name);
    }

    public function test_it_downloads_with_the_original_file_name(): void
    {
        $this->actingAs($this->superAdmin());
        [$building, $amc] = $this->buildingWithAmc();

        $this->uploadDocument($building, $amc, 'form_a', UploadedFile::fake()->createWithContent('Fire Form A.pdf', 'form-a-content'))
            ->assertCreated();

        $download = $this->get("{$this->uploadUrl($building, $amc)}/form_a/download")
            ->assertOk()
            ->assertHeader('Content-Disposition', 'attachment; filename="Fire Form A.pdf"');

        $this->assertSame('form-a-content', $download->streamedContent());
    }

    public function test_replacing_a_document_deletes_the_previous_file(): void
    {
        $this->actingAs($this->superAdmin());
        [$building, $amc] = $this->buildingWithAmc();

        $this->uploadDocument($building, $amc, 'form_b', UploadedFile::fake()->create('old.pdf', 32, 'application/pdf'))
            ->assertCreated();
        $oldPath = $amc->fresh()->form_b_path;

        $this->uploadDocument($building, $amc, 'form_b', UploadedFile::fake()->create('new.pdf', 32, 'application/pdf'))
            ->assertCreated();
        $newPath = $amc->fresh()->form_b_path;

        $this->assertNotSame($oldPath, $newPath);
        Storage::disk('public')->assertMissing($oldPath);
        Storage::disk('public')->assertExists($newPath);
        $this->assertSame('new.pdf', $amc->fresh()->form_b_name);
    }

    public function test_it_removes_a_document_and_deletes_its_file(): void
    {
        $this->actingAs($this->superAdmin());
        [$building, $amc] = $this->buildingWithAmc();

        $this->uploadDocument($building, $amc, 'amc_letter', UploadedFile::fake()->create('letter.pdf', 32, 'application/pdf'))
            ->assertCreated();
        $path = $amc->fresh()->amc_letter_path;

        $this->delete("{$this->uploadUrl($building, $amc)}/amc_letter", [], ['Accept' => 'application/json'])
            ->assertOk()
            ->assertJsonPath('data.amc.amc_letter_path', null)
            ->assertJsonPath('data.amc.amc_letter_name', null);

        Storage::disk('public')->assertMissing($path);
    }

    public function test_it_deletes_all_documents_when_the_amc_is_deleted(): void
    {
        $this->actingAs($this->superAdmin());
        [$building, $amc] = $this->buildingWithAmc();

        $this->uploadDocument($building, $amc, 'form_a', UploadedFile::fake()->create('form-a.pdf', 32, 'application/pdf'))
            ->assertCreated();
        $this->uploadDocument($building, $amc, 'amc_letter', UploadedFile::fake()->create('letter.pdf', 32, 'application/pdf'))
            ->assertCreated();

        $paths = [$amc->fresh()->form_a_path, $amc->fresh()->amc_letter_path];

        $this->delete("/api/v1/buildings/{$building->id}/amcs/{$amc->id}")->assertOk();

        foreach ($paths as $path) {
            Storage::disk('public')->assertMissing($path);
        }
    }

    public function test_it_rejects_invalid_document_types_and_requires_permissions(): void
    {
        $viewer = $this->userWithPermissions(['buildings.view']);
        $this->actingAs($viewer);
        [$building, $amc] = $this->buildingWithAmc();

        $this->uploadDocument($building, $amc, 'form_a', UploadedFile::fake()->create('form-a.pdf', 32, 'application/pdf'))
            ->assertForbidden();

        $editor = $this->userWithPermissions(['buildings.view', 'buildings.update']);
        $this->actingAs($editor);

        $this->uploadDocument($building, $amc, 'unknown', UploadedFile::fake()->create('form-a.pdf', 32, 'application/pdf'))
            ->assertStatus(422)
            ->assertJsonPath('data.errors.type.0', 'The selected type is invalid.');

        $this->get("{$this->uploadUrl($building, $amc)}/unknown/download")->assertNotFound();
        $this->delete("{$this->uploadUrl($building, $amc)}/unknown", [], ['Accept' => 'application/json'])->assertNotFound();
    }
}

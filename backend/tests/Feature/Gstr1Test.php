<?php

namespace Tests\Feature;

use App\Models\AccountGroup;
use App\Models\CompanySetting;
use App\Models\FinancialYear;
use App\Models\LedgerAccount;
use App\Models\Unit;
use App\Models\User;
use App\Models\Voucher;
use App\Models\VoucherEntry;
use App\Models\VoucherItem;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Carbon;
use Spatie\Permission\Models\Permission;
use Spatie\Permission\PermissionRegistrar;
use Tests\TestCase;

/**
 * GSTR-1 outward-supplies generation (preview, Excel, JSON).
 *
 * Runs only the migrations this slice needs on SQLite `:memory:` and builds
 * fixtures directly. Legacy `invoices` / `invoice_items` tables are created
 * manually (with `accounting_voucher_id` inline) rather than running the
 * MySQL-specific link migration.
 */
class Gstr1Test extends TestCase
{
    private const MIGRATIONS = [
        '0001_01_01_000000_create_users_table.php',
        '2026_05_30_083453_create_permission_tables.php',
        '2026_08_27_000000_add_is_super_admin_to_users_table.php',
        '2026_10_17_000001_create_account_groups_table.php',
        '2026_10_17_000002_create_ledger_accounts_table.php',
        '2026_10_17_000003_create_financial_years_table.php',
        '2026_10_17_000004_create_vouchers_table.php',
        '2026_10_17_000005_create_voucher_entries_table.php',
        '2026_10_17_000006_create_voucher_bill_allocations_table.php',
        '2026_10_17_000007_create_voucher_items_table.php',
        '2026_10_17_000008_add_document_totals_to_vouchers_table.php',
        '2026_10_21_000002_add_bill_level_tax_discount_to_vouchers.php',
        '2026_11_03_000001_add_unit_tracking_to_stock_documents.php',
        '2026_11_03_000002_add_base_quantity_to_voucher_items.php',
    ];

    protected function setUp(): void
    {
        parent::setUp();

        foreach (self::MIGRATIONS as $file) {
            $migration = require __DIR__ . '/../../database/migrations/' . $file;
            $migration->up();
        }

        // Tables the service touches beyond the voucher migrations.
        Schema::create('units', function ($table) {
            $table->id();
            $table->string('name');
            $table->string('code', 20)->unique();
            $table->string('type')->default('quantity');
            $table->string('status')->default('active');
            $table->timestamps();
        });
        Schema::create('company_settings', function ($table) {
            $table->id();
            $table->string('company_name')->nullable();
            $table->text('address')->nullable();
            $table->string('gst_number')->nullable();
            $table->timestamps();
        });
        Schema::create('invoices', function ($table) {
            $table->id();
            $table->string('invoice_number');
            $table->foreignId('customer_ledger_id')->nullable()->constrained('ledger_accounts')->nullOnDelete();
            $table->decimal('subtotal', 15, 2)->default(0);
            $table->decimal('cgst_total', 15, 2)->default(0);
            $table->decimal('sgst_total', 15, 2)->default(0);
            $table->decimal('igst_total', 15, 2)->default(0);
            $table->decimal('grand_total', 15, 2)->default(0);
            $table->decimal('total_amount', 15, 2)->default(0);
            $table->string('gst_type')->nullable();
            $table->decimal('gst_rate', 5, 2)->default(0);
            $table->string('status')->default('posted');
            $table->date('issue_date')->nullable();
            $table->unsignedBigInteger('accounting_voucher_id')->nullable();
            $table->timestamps();
        });
        Schema::create('invoice_items', function ($table) {
            $table->id();
            $table->foreignId('invoice_id')->constrained('invoices')->cascadeOnDelete();
            $table->unsignedBigInteger('product_id')->nullable();
            $table->string('item_description');
            $table->string('hsn_code')->nullable();
            $table->decimal('quantity', 15, 3)->default(0);
            $table->decimal('unit_price', 15, 2)->default(0);
            $table->decimal('discount', 15, 2)->default(0);
            $table->decimal('total', 15, 2)->default(0);
            $table->timestamps();
        });

        FinancialYear::create([
            'name' => '2026-2027',
            'start_date' => '2026-04-01',
            'end_date' => '2027-03-31',
            'is_active' => true,
        ]);
    }

    /* ---------------------------------------------------------------- helpers */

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

    private function party(string $name, string $partyType, array $extra = []): LedgerAccount
    {
        $group = AccountGroup::create([
            'name' => $name . ' Group',
            'nature' => 'Assets',
            'is_primary' => true,
            'is_party_group' => true,
            'party_type' => $partyType,
        ]);

        return LedgerAccount::create(array_merge([
            'name' => $name,
            'group_id' => $group->id,
            'party_type' => $partyType,
        ], $extra));
    }

    private function taxLedger(string $name): LedgerAccount
    {
        $group = AccountGroup::create([
            'name' => $name . ' Group',
            'nature' => 'Liabilities',
            'is_primary' => true,
        ]);

        return LedgerAccount::create([
            'name' => $name,
            'group_id' => $group->id,
        ]);
    }

    private function unit(string $code, string $name = null): Unit
    {
        return Unit::create(['name' => $name ?? $code, 'code' => $code]);
    }

    /**
     * Create an outward voucher with item lines.
     *
     * $items: [['taxable_amount'=>.., 'tax_rate'=>.., 'cgst_amount'=>.., 'sgst_amount'=>.., 'igst_amount'=>.., 'hsn_code'=>.., 'quantity'=>.., 'item_description'=>.., 'unit_id'=>.., 'unit'=>..], ...]
     */
    private function makeVoucher(array $attrs, array $items = [], array $entries = []): Voucher
    {
        $defaults = [
            'voucher_type' => 'sales',
            'voucher_no' => 'INV-' . uniqid(),
            'voucher_date' => '2026-04-15',
            'status' => 'posted',
            'party_ledger_id' => null,
            'amount' => 0.0,
            'taxable_total' => 0.0,
            'tax_total' => 0.0,
            'gst_type' => 'intra',
            'tax_rate' => 0.0,
        ];
        $voucher = Voucher::create(array_merge($defaults, $attrs));

        $taxable = 0.0;
        $tax = 0.0;
        foreach ($items as $i => $item) {
            $taxable = bcadd((string) $taxable, (string) round((float) ($item['taxable_amount'] ?? 0), 2), 2);
            $tax = bcadd((string) $tax, (string) round((float) (($item['cgst_amount'] ?? 0) + ($item['sgst_amount'] ?? 0) + ($item['igst_amount'] ?? 0)), 2), 2);
            VoucherItem::create(array_merge([
                'voucher_id' => $voucher->id,
                'line_no' => $i + 1,
                'item_description' => 'Item ' . ($i + 1),
                'hsn_code' => '1234',
                'quantity' => 1,
                'taxable_amount' => 0.0,
                'tax_rate' => 0.0,
                'cgst_amount' => 0.0,
                'sgst_amount' => 0.0,
                'igst_amount' => 0.0,
            ], $item));
        }
        if ($entries) {
            foreach ($entries as $i => $entry) {
                VoucherEntry::create(array_merge([
                    'voucher_id' => $voucher->id,
                    'line_no' => $i + 1,
                    'ledger_id' => null,
                    'entry_type' => 'Dr',
                    'amount' => 0.0,
                ], $entry));
            }
        }

        // Re-fetch with eager loads so the service sees relations.
        return Voucher::with(['party', 'items', 'entries.ledger', 'billAllocations'])->find($voucher->id);
    }

    private function seller(array $overrides = []): void
    {
        CompanySetting::create(array_merge([
            'company_name' => 'RFI Pvt Ltd',
            'address' => 'Pune, Maharashtra 411001',
            'gst_number' => '27AAAAA0000A1Z5',
        ], $overrides));
    }

    /* ---------------------------------------------------------------- tests */

    public function test_preview_returns_structure_and_sections(): void
    {
        $this->seller();
        $buyer = $this->party('Acme Corp', 'customer', ['gst_number' => '07BBBBB0000B2Z8', 'address' => 'Delhi']);

        // Registered B2B invoice, 18% inter-state (IGST).
        $this->makeVoucher([
            'voucher_no' => 'B2B-001',
            'party_ledger_id' => $buyer->id,
            'amount' => 1180.0,
            'taxable_total' => 1000.0,
            'tax_total' => 180.0,
            'gst_type' => 'inter',
            'tax_rate' => 18.0,
        ], [
            ['taxable_amount' => 1000.0, 'tax_rate' => 18.0, 'igst_amount' => 180.0, 'cgst_amount' => 0.0, 'sgst_amount' => 0.0],
        ]);

        $response = $this->actingAs($this->superAdmin())->getJson('/api/v1/gstr1/preview?month=2026-04');
        $response->assertStatus(200);

        $body = $response->json();
        $this->assertArrayHasKey('data', $body);
        $d = $body['data'];

        $this->assertSame('2026-04', $d['month']);
        $this->assertSame('042026', $d['fp']);
        $this->assertTrue($d['is_valid_for_upload']);
        $this->assertArrayHasKey('sections', $d);
        $this->assertCount(9, $d['sections']);
        $this->assertArrayHasKey('preview', $d);
        $this->assertArrayHasKey('json', $d);
        $this->assertArrayHasKey('excel', $d);
        $this->assertArrayHasKey('warnings', $d);
        $this->assertArrayHasKey('totals', $d);

        // Section keys.
        $keys = array_column($d['sections'], 'key');
        $this->assertSame(['b2b','b2cl','b2cs','cdnr','cdnur','nil','hsn_b2b','hsn_b2c','docs'], $keys);
    }

    public function test_b2b_multi_rate_classification(): void
    {
        $this->seller();
        $buyer = $this->party('Acme Corp', 'customer', ['gst_number' => '07BBBBB0000B2Z8', 'address' => 'Delhi']);

        // One invoice, two taxable buckets (12% and 18%), inter-state.
        $this->makeVoucher([
            'voucher_no' => 'B2B-MULTI',
            'party_ledger_id' => $buyer->id,
            'amount' => 1300.0,
            'taxable_total' => 1100.0,
            'tax_total' => 130.0,
            'gst_type' => 'inter',
            'tax_rate' => 0.0,
        ], [
            ['taxable_amount' => 600.0, 'tax_rate' => 12.0, 'igst_amount' => 72.0],
            ['taxable_amount' => 500.0, 'tax_rate' => 18.0, 'igst_amount' => 90.0],
        ]);

        $d = $this->previewData('2026-04');
        $b2b = $d['preview']['b2b'];
        $this->assertCount(2, $b2b);

        // Section summary: row 3 E = Total Invoice Value counted once per distinct invoice,
        // L = sum taxable, M = sum cess.
        $s = $d['excel']['summary_values']['b2b,sez,de'];
        $this->assertSame(1, $s['A']); // 1 recipient
        $this->assertSame(1, $s['C']); // 1 invoice (distinct)
        $this->assertEquals(1300.0, $s['E']); // total invoice value (document amount)
        $this->assertEquals(1100.0, $s['L']); // sum taxable
    }

    public function test_b2cl_threshold_period(): void
    {
        $this->seller();
        $buyer = $this->party('Walkin', 'customer', ['address' => 'Tamil Nadu']); // unregistered, inter-state (pos 33 != 27)

        // Period 2026-04 (>= 2024-08) → threshold 100000.
        $this->makeVoucher([
            'voucher_no' => 'B2CL-BIG',
            'party_ledger_id' => $buyer->id,
            'amount' => 118000.0,
            'taxable_total' => 100000.0,
            'tax_total' => 18000.0,
            'gst_type' => 'inter',
            'tax_rate' => 18.0,
        ], [
            ['taxable_amount' => 100000.0, 'tax_rate' => 18.0, 'igst_amount' => 18000.0],
        ]);

        // Below threshold → B2CS.
        $this->makeVoucher([
            'voucher_no' => 'B2CS-SMALL',
            'party_ledger_id' => $buyer->id,
            'amount' => 95000.0,
            'taxable_total' => 80000.0,
            'tax_total' => 15000.0,
            'gst_type' => 'inter',
            'tax_rate' => 18.0,
        ], [
            ['taxable_amount' => 80000.0, 'tax_rate' => 18.0, 'igst_amount' => 15000.0],
        ]);

        $d = $this->previewData('2026-04');
        $this->assertCount(1, $d['preview']['b2cl']);
        $this->assertCount(1, $d['preview']['b2cs']);
        $this->assertSame('33', (string) $d['preview']['b2cl'][0]['pos']);
    }

    public function test_b2cs_consolidation_by_rate(): void
    {
        $this->seller();
        $buyer = $this->party('Walkin', 'customer', ['address' => 'Pune, Maharashtra']); // unregistered, intra-state (pos 27)

        // Two unregistered intra invoices at 12% → consolidated into one B2CS row.
        $this->makeVoucher([
            'voucher_no' => 'B2CS-1', 'party_ledger_id' => $buyer->id,
            'amount' => 1180.0, 'taxable_total' => 1000.0, 'tax_total' => 120.0,
            'gst_type' => 'intra', 'tax_rate' => 12.0,
        ], [['taxable_amount' => 1000.0, 'tax_rate' => 12.0, 'cgst_amount' => 60.0, 'sgst_amount' => 60.0]]);
        $this->makeVoucher([
            'voucher_no' => 'B2CS-2', 'party_ledger_id' => $buyer->id,
            'amount' => 1180.0, 'taxable_total' => 1000.0, 'tax_total' => 120.0,
            'gst_type' => 'intra', 'tax_rate' => 12.0,
        ], [['taxable_amount' => 1000.0, 'tax_rate' => 12.0, 'cgst_amount' => 60.0, 'sgst_amount' => 60.0]]);

        $d = $this->previewData('2026-04');
        $b2cs = $d['preview']['b2cs'];
        $this->assertCount(1, $b2cs);
        $this->assertSame('INTRA', $b2cs[0]['sply_ty']);
        $this->assertEquals(2000.0, $b2cs[0]['taxable_value']);
    }

    public function test_cdnr_registered_credit_debit_note(): void
    {
        $this->seller();
        $buyer = $this->party('Acme Corp', 'customer', ['gst_number' => '07BBBBB0000B2Z8', 'address' => 'Delhi']);

        // Credit note linked to original B2B invoice.
        $orig = $this->makeVoucher([
            'voucher_no' => 'ORIG-1', 'party_ledger_id' => $buyer->id,
            'amount' => 1180.0, 'taxable_total' => 1000.0, 'tax_total' => 180.0,
            'gst_type' => 'inter', 'tax_rate' => 18.0,
        ], [['taxable_amount' => 1000.0, 'tax_rate' => 18.0, 'igst_amount' => 180.0]]);

        // Credit note (C) with bill allocation to original.
        $cn = $this->makeVoucher([
            'voucher_type' => 'credit-note',
            'voucher_no' => 'CN-1',
            'party_ledger_id' => $buyer->id,
            'amount' => 200.0,
            'taxable_total' => 200.0,
            'tax_total' => 0.0,
            'gst_type' => 'inter',
            'tax_rate' => 0.0,
        ], [
            ['taxable_amount' => 200.0, 'tax_rate' => 0.0, 'igst_amount' => 0.0],
        ]);
        DB::table('voucher_bill_allocations')->insert([
            'voucher_id' => $cn->id,
            'ledger_id' => $buyer->id,
            'bill_type' => 'sales-voucher',
            'bill_id' => $orig->id,
            'bill_name' => 'ORIG-1',
            'amount' => 200.0,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $d = $this->previewData('2026-04');
        $cdnr = $d['preview']['cdnr'];
        $this->assertCount(1, $cdnr);
        $this->assertSame('C', $cdnr[0]['ntty']);
        $this->assertSame('CN-1', $cdnr[0]['nt_num']);
        $this->assertEquals(200.0, $cdnr[0]['val']);

        // Linked original invoice number carried into the JSON (itms present there).
        $this->assertSame('ORIG-1', $d['json']['cdnr'][0]['nt'][0]['inum']);
        $this->assertArrayHasKey('itms', $d['json']['cdnr'][0]['nt'][0]);
    }

    public function test_cdnur_only_for_b2cl_linked_original(): void
    {
        $this->seller();
        $buyer = $this->party('Walkin', 'customer', ['address' => 'Tamil Nadu']); // unregistered inter-state

        // Original B2CL-qualifying invoice (> 100000).
        $orig = $this->makeVoucher([
            'voucher_no' => 'B2CL-ORIG', 'party_ledger_id' => $buyer->id,
            'amount' => 150000.0, 'taxable_total' => 125000.0, 'tax_total' => 25000.0,
            'gst_type' => 'inter', 'tax_rate' => 18.0,
        ], [['taxable_amount' => 125000.0, 'tax_rate' => 18.0, 'igst_amount' => 25000.0]]);

        // Unregistered credit note linked to it → included in CDNUR (even though note value < threshold).
        $cn = $this->makeVoucher([
            'voucher_type' => 'credit-note',
            'voucher_no' => 'CN-UNREG',
            'party_ledger_id' => $buyer->id,
            'amount' => 10000.0,
            'taxable_total' => 10000.0,
            'tax_total' => 0.0,
            'gst_type' => 'inter',
            'tax_rate' => 0.0,
        ], [['taxable_amount' => 10000.0, 'tax_rate' => 0.0]]);
        DB::table('voucher_bill_allocations')->insert([
            'voucher_id' => $cn->id, 'ledger_id' => $buyer->id,
            'bill_type' => 'sales-voucher', 'bill_id' => $orig->id, 'bill_name' => 'B2CL-ORIG',
            'amount' => 10000.0, 'created_at' => now(), 'updated_at' => now(),
        ]);

        // Unregistered credit note NOT linked to any B2CL original → excluded + warned.
        $cn2 = $this->makeVoucher([
            'voucher_type' => 'credit-note',
            'voucher_no' => 'CN-NOLINK',
            'party_ledger_id' => $buyer->id,
            'amount' => 5000.0, 'taxable_total' => 5000.0, 'tax_total' => 0.0,
            'gst_type' => 'intra', 'tax_rate' => 0.0,
        ], [['taxable_amount' => 5000.0, 'tax_rate' => 0.0]]);

        $d = $this->previewData('2026-04');
        $cdnur = $d['preview']['cdnur'];
        $this->assertCount(1, $cdnur);
        $this->assertSame('CN-UNREG', $cdnur[0]['nt_num']);
        $this->assertSame('B2CL', $cdnur[0]['typ']);
        // CDNUR JSON must never carry inum/idt.
        $this->assertArrayNotHasKey('inum', $cdnur[0]);
        $this->assertArrayNotHasKey('idt', $cdnur[0]);

        // Warning emitted for the unlinked note.
        $codes = array_column($d['warnings'], 'code');
        $this->assertContains('cdnur_unlinked_note', $codes);
    }

    public function test_supplier_credit_note_and_purchase_debit_note_excluded(): void
    {
        $this->seller();
        $supplier = $this->party('Vendor Ltd', 'supplier', ['gst_number' => '07CCCCC0000C3Z9', 'address' => 'Delhi']);

        // Supplier credit note → excluded entirely (purchase-side).
        $this->makeVoucher([
            'voucher_type' => 'credit-note',
            'voucher_no' => 'CN-SUPP',
            'party_ledger_id' => $supplier->id,
            'amount' => 1000.0,
            'gst_type' => 'inter', 'tax_rate' => 18.0,
        ], [['taxable_amount' => 1000.0, 'tax_rate' => 18.0, 'igst_amount' => 180.0]]);

        // Debit note against a supplier → excluded (purchase debit note).
        $this->makeVoucher([
            'voucher_type' => 'debit-note',
            'voucher_no' => 'DN-SUPP',
            'party_ledger_id' => $supplier->id,
            'amount' => 1000.0,
            'gst_type' => 'inter', 'tax_rate' => 18.0,
        ], [['taxable_amount' => 1000.0, 'tax_rate' => 18.0, 'igst_amount' => 180.0]]);

        $d = $this->previewData('2026-04');
        $this->assertCount(0, $d['preview']['cdnr']);
        $this->assertCount(0, $d['preview']['cdnur']);
        $codes = array_column($d['warnings'], 'code');
        $this->assertContains('purchase_debit_note_excluded', $codes);
    }

    public function test_nil_table_and_zero_rate_excluded_from_taxable_bodies(): void
    {
        $this->seller();
        $buyer = $this->party('Acme Corp', 'customer', ['gst_number' => '07BBBBB0000B2Z8', 'address' => 'Delhi']);

        // 0% rate invoice → nil-rated, excluded from b2b/b2cl/b2cs taxable bodies but in docs.
        $this->makeVoucher([
            'voucher_no' => 'NIL-INV', 'party_ledger_id' => $buyer->id,
            'amount' => 5000.0, 'taxable_total' => 5000.0, 'tax_total' => 0.0,
            'gst_type' => 'inter', 'tax_rate' => 0.0,
        ], [['taxable_amount' => 5000.0, 'tax_rate' => 0.0, 'igst_amount' => 0.0]]);

        $d = $this->previewData('2026-04');
        $nil = $d['preview']['nil'];
        $this->assertCount(4, $nil);
        $this->assertSame('INTRB2B', $nil[0]['sply_ty']);
        $this->assertEquals(5000.0, $nil[0]['nil_amt']);

        // JSON nil section present with all 4 entries.
        $this->assertArrayHasKey('nil', $d['json']);
        $this->assertCount(4, $d['json']['nil']['inv']);

        // 0% invoice not in B2B taxable bodies.
        $this->assertCount(0, $d['preview']['b2b']);
    }

    public function test_hsn_b2b_b2c_split_and_uqc(): void
    {
        $this->seller();
        $unit = $this->unit('BOX', 'Boxes');

        // B2B registered → hsn_b2b.
        $buyer = $this->party('Acme Corp', 'customer', ['gst_number' => '07BBBBB0000B2Z8', 'address' => 'Delhi']);
        $this->makeVoucher([
            'voucher_no' => 'HSN-B2B', 'party_ledger_id' => $buyer->id,
            'amount' => 1180.0, 'taxable_total' => 1000.0, 'tax_total' => 180.0,
            'gst_type' => 'inter', 'tax_rate' => 18.0,
        ], [
            ['taxable_amount' => 1000.0, 'tax_rate' => 18.0, 'igst_amount' => 180.0,
                'hsn_code' => '1234', 'quantity' => 10, 'unit_id' => $unit->id, 'unit' => 'BOX'],
        ]);

        // Unregistered → hsn_b2c.
        $walkin = $this->party('Walkin', 'customer', ['address' => 'Pune']);
        $this->makeVoucher([
            'voucher_no' => 'HSN-B2C', 'party_ledger_id' => $walkin->id,
            'amount' => 1180.0, 'taxable_total' => 1000.0, 'tax_total' => 180.0,
            'gst_type' => 'intra', 'tax_rate' => 18.0,
        ], [
            ['taxable_amount' => 1000.0, 'tax_rate' => 18.0, 'cgst_amount' => 90.0, 'sgst_amount' => 90.0,
                'hsn_code' => '9988', 'quantity' => 5, 'unit_id' => $unit->id, 'unit' => 'BOX'],
        ]);

        $d = $this->previewData('2026-04');
        $this->assertCount(1, $d['preview']['hsn_b2b']);
        $this->assertCount(1, $d['preview']['hsn_b2c']);
        $this->assertSame('1234', $d['preview']['hsn_b2b'][0]['hsn_sc']);
        $this->assertSame('BOX', $d['preview']['hsn_b2b'][0]['uqc']);
    }

    public function test_docs_series_and_counts(): void
    {
        $this->seller();
        $buyer = $this->party('Acme Corp', 'customer', ['gst_number' => '07BBBBB0000B2Z8', 'address' => 'Delhi']);

        $this->makeVoucher([
            'voucher_no' => 'INV-100', 'party_ledger_id' => $buyer->id,
            'amount' => 1000.0, 'status' => 'posted',
        ]);
        $this->makeVoucher([
            'voucher_no' => 'INV-101', 'party_ledger_id' => $buyer->id,
            'amount' => 1000.0, 'status' => 'cancelled',
        ]);

        $d = $this->previewData('2026-04');
        $docs = $d['preview']['docs'];
        $this->assertCount(1, $docs); // one series INV-
        $this->assertSame(2, $docs[0]['totnum']);
        $this->assertSame(1, $docs[0]['cancel']);
        $this->assertSame(1, $docs[0]['net_issue']);
        $this->assertSame('INV-100', $docs[0]['from']);
        $this->assertSame('INV-101', $docs[0]['to']);
    }

    public function test_legacy_unmigrated_invoice_included(): void
    {
        $this->seller();
        $buyer = $this->party('Legacy Buyer', 'customer', ['gst_number' => '07DDDDD0000D4Z0', 'address' => 'Delhi']);
        $this->unit('PCE', 'Pieces');

        $invoiceId = DB::table('invoices')->insertGetId([
            'invoice_number' => 'LEG-001',
            'customer_ledger_id' => $buyer->id,
            'subtotal' => 1000.0,
            'cgst_total' => 0.0,
            'sgst_total' => 0.0,
            'igst_total' => 180.0,
            'grand_total' => 1180.0,
            'total_amount' => 1180.0,
            'gst_type' => 'inter',
            'gst_rate' => 18.0,
            'status' => 'posted',
            'issue_date' => '2026-04-10',
            'accounting_voucher_id' => null,
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        DB::table('invoice_items')->insert([
            'invoice_id' => $invoiceId,
            'item_description' => 'Legacy Item',
            'hsn_code' => '4444',
            'quantity' => 1,
            'unit_price' => 1000.0,
            'discount' => 0.0,
            'total' => 1000.0,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $d = $this->previewData('2026-04', includeLegacy: true);
        $this->assertCount(1, $d['preview']['b2b']);
        $codes = array_column($d['warnings'], 'code');
        $this->assertNotContains('legacy_already_migrated', $codes);
    }

    public function test_legacy_migrated_invoice_deduplicated(): void
    {
        $this->seller();
        $buyer = $this->party('Legacy Buyer', 'customer', ['gst_number' => '07DDDDD0000D4Z0', 'address' => 'Delhi']);

        $invoiceId = DB::table('invoices')->insertGetId([
            'invoice_number' => 'LEG-MIG', 'customer_ledger_id' => $buyer->id,
            'subtotal' => 1000.0, 'igst_total' => 180.0, 'grand_total' => 1180.0,
            'total_amount' => 1180.0, 'gst_type' => 'inter', 'gst_rate' => 18.0,
            'status' => 'posted', 'issue_date' => '2026-04-10',
            'accounting_voucher_id' => 999, // already migrated
            'created_at' => now(), 'updated_at' => now(),
        ]);

        $d = $this->previewData('2026-04', includeLegacy: true);
        // Already-migrated legacy invoice is not double-counted.
        $codes = array_column($d['warnings'], 'code');
        $this->assertContains('legacy_already_migrated', $codes);
        $this->assertCount(0, $d['preview']['b2b']);
    }

    public function test_invalid_buyer_gstin_treated_as_unregistered(): void
    {
        $this->seller();
        $buyer = $this->party('Bad Buyer', 'customer', ['gst_number' => 'NOT-A-GSTIN', 'address' => 'Pune, Maharashtra']);

        $this->makeVoucher([
            'voucher_no' => 'BAD-GSTIN', 'party_ledger_id' => $buyer->id,
            'amount' => 1180.0, 'taxable_total' => 1000.0, 'tax_total' => 180.0,
            'gst_type' => 'intra', 'tax_rate' => 18.0,
        ], [['taxable_amount' => 1000.0, 'tax_rate' => 18.0, 'cgst_amount' => 90.0, 'sgst_amount' => 90.0]]);

        $d = $this->previewData('2026-04');
        $codes = array_column($d['warnings'], 'code');
        $this->assertContains('buyer_gstin_invalid', $codes);
        // Treated as unregistered intra → B2CS (below threshold).
        $this->assertCount(0, $d['preview']['b2b']);
        $this->assertCount(1, $d['preview']['b2cs']);
    }

    public function test_missing_seller_gstin_json_422_but_excel_200(): void
    {
        // No company GSTIN at all.
        CompanySetting::create(['company_name' => 'No GST', 'address' => 'Pune']);

        $user = $this->superAdmin();

        // JSON export → 422.
        $this->actingAs($user)->getJson('/api/v1/gstr1/export/json?month=2026-04')
            ->assertStatus(422);

        // Excel export → 200 (always allowed).
        $this->actingAs($user)->getJson('/api/v1/gstr1/export/excel?month=2026-04')
            ->assertStatus(200);
    }

    public function test_permission_required(): void
    {
        $this->seller();
        $noPerm = $this->userWithPermissions([]);

        $this->actingAs($noPerm)->getJson('/api/v1/gstr1/preview?month=2026-04')
            ->assertStatus(403);
        $this->actingAs($noPerm)->getJson('/api/v1/gstr1/export/excel?month=2026-04')
            ->assertStatus(403);
        $this->actingAs($noPerm)->getJson('/api/v1/gstr1/export/json?month=2026-04')
            ->assertStatus(403);

        $hasPerm = $this->userWithPermissions(['finance-reports.view']);
        $this->actingAs($hasPerm)->getJson('/api/v1/gstr1/preview?month=2026-04')
            ->assertStatus(200);
    }

    public function test_super_admin_can_access(): void
    {
        $this->seller();
        $this->actingAs($this->superAdmin())->getJson('/api/v1/gstr1/preview?month=2026-04')
            ->assertStatus(200);
    }

    public function test_excel_is_valid_zip_with_21_sheets(): void
    {
        $this->seller();
        $buyer = $this->party('Acme Corp', 'customer', ['gst_number' => '07BBBBB0000B2Z8', 'address' => 'Delhi']);
        $this->makeVoucher([
            'voucher_no' => 'XLSX-1', 'party_ledger_id' => $buyer->id,
            'amount' => 1180.0, 'taxable_total' => 1000.0, 'tax_total' => 180.0,
            'gst_type' => 'inter', 'tax_rate' => 18.0,
        ], [['taxable_amount' => 1000.0, 'tax_rate' => 18.0, 'igst_amount' => 180.0]]);

        $d = $this->previewData('2026-04');
        $tmp = tempnam(sys_get_temp_dir(), 'gstr1_xlsx_test_') . '.xlsx';
        (new \App\Services\Gst\Gstr1ExcelWriter())->writeToFile($d['excel'], $tmp);

        $zip = new \ZipArchive();
        $this->assertTrue($zip->open($tmp) === true);
        // 21 sheets + [Content_Types].xml + _rels/.rels + xl/workbook.xml +
        // xl/_rels/workbook.xml.rels + xl/styles.xml + xl/sharedStrings.xml = 27
        $this->assertSame(27, $zip->numFiles);
        $zip->close();

        // Verify all 21 sheets present in order via workbook.xml.
        $zip2 = new \ZipArchive();
        $zip2->open($tmp);
        $wbXml = $zip2->getFromName('xl/workbook.xml');
        $zip2->close();

        preg_match_all('/<sheet name="([^"]+)"[^>]*\/>/', $wbXml, $matches);
        $sheetNames = $matches[1];
        $expected = ['Help Instruction', 'b2b,sez,de', 'b2ba', 'b2cl', 'b2cla', 'b2cs', 'b2csa', 'cdnr', 'cdnra', 'cdnur', 'cdnura', 'exp', 'expa', 'at', 'ata', 'atadj', 'atadja', 'exemp', 'hsn(b2b)', 'hsn(b2c)', 'docs'];
        $this->assertSame($expected, $sheetNames);

        // Row 4 headers on b2b match config (headers live in sharedStrings.xml).
        $zip3 = new \ZipArchive();
        $zip3->open($tmp);
        $sstXml = $zip3->getFromName('xl/sharedStrings.xml');
        $zip3->close();
        $this->assertStringContainsString('GSTIN/UIN of Recipient', $sstXml);
        $this->assertStringContainsString('Invoice Number', $sstXml);

        @unlink($tmp);
    }

    public function test_json_schema_constraints(): void
    {
        $this->seller();
        $buyer = $this->party('Acme Corp', 'customer', ['gst_number' => '07BBBBB0000B2Z8', 'address' => 'Delhi']);
        $this->makeVoucher([
            'voucher_no' => 'JSON-1', 'party_ledger_id' => $buyer->id,
            'amount' => 1180.0, 'taxable_total' => 1000.0, 'tax_total' => 180.0,
            'gst_type' => 'inter', 'tax_rate' => 18.0,
        ], [['taxable_amount' => 1000.0, 'tax_rate' => 18.0, 'igst_amount' => 180.0]]);

        $d = $this->previewData('2026-04');
        $json = $d['json'];

        $this->assertMatchesRegularExpression('/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/', $json['gstin']);
        $this->assertMatchesRegularExpression('/^\d{6}$/', $json['fp']);
        $this->assertSame('GST3.2.4', $json['version']);

        if (isset($json['b2b'])) {
            foreach ($json['b2b'] as $group) {
                $this->assertArrayHasKey('ctin', $group);
                $this->assertArrayHasKey('inv', $group);
                foreach ($group['inv'] as $inv) {
                    foreach (['inum','idt','val','pos','rchrg','inv_typ','itms'] as $k) {
                        $this->assertArrayHasKey($k, $inv);
                    }
                    $this->assertLessThanOrEqual(16, strlen($inv['inum']));
                    $this->assertMatchesRegularExpression('/^\d{2}-\d{2}-\d{4}$/', $inv['idt']);
                    $this->assertMatchesRegularExpression('/^(0[1-9]|[12][0-9]|3[0-8]|96|97)$/', $inv['pos']);
                    foreach ($inv['itms'] as $itm) {
                        $this->assertArrayHasKey('num', $itm);
                        $this->assertArrayHasKey('itm_det', $itm);
                        foreach (['rt','txval','iamt','camt','samt','csamt'] as $k) {
                            $this->assertArrayHasKey($k, $itm['itm_det']);
                        }
                    }
                }
            }
        }

        // CDNUR must never carry inum/idt and typ must be B2CL.
        if (isset($json['cdnur'])) {
            foreach ($json['cdnur'] as $nt) {
                $this->assertSame('B2CL', $nt['typ']);
                $this->assertArrayNotHasKey('inum', $nt);
                $this->assertArrayNotHasKey('idt', $nt);
            }
        }

        // HSN hsn_sc is a string.
        if (isset($json['hsn'])) {
            foreach (['hsn_b2b','hsn_b2c'] as $k) {
                if (isset($json['hsn'][$k])) {
                    foreach ($json['hsn'][$k] as $row) {
                        $this->assertIsString($row['hsn_sc']);
                        $this->assertLessThanOrEqual(8, strlen($row['hsn_sc']));
                    }
                }
            }
        }

        // Doc issue net_issue = totnum - cancel.
        if (isset($json['doc_issue'])) {
            foreach ($json['doc_issue']['doc_det'] as $dd) {
                $this->assertIsInt($dd['doc_num']);
                foreach ($dd['docs'] as $doc) {
                    $this->assertSame($doc['totnum'] - $doc['cancel'], $doc['net_issue']);
                }
            }
        }
    }

    /* ---------------------------------------------------------------- internals */

    /**
     * Run the preview and return the unwrapped `data` payload.
     */
    private function previewData(string $month, bool $includeLegacy = true): array
    {
        $url = '/api/v1/gstr1/preview?month=' . $month;
        if (! $includeLegacy) {
            $url .= '&include_legacy=0';
        }
        $response = $this->actingAs($this->superAdmin())->getJson($url);
        $response->assertStatus(200);
        return $response->json('data');
    }
}

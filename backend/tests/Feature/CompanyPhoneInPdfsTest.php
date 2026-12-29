<?php

namespace Tests\Feature;

use App\Models\CompanySetting;
use App\Models\Invoice;
use App\Models\PurchaseOrder;
use App\Services\InvoicePdfService;
use App\Services\PurchaseOrderPdfService;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

/**
 * Covers the company telephone printed on PO and SO (invoice) PDFs.
 *
 * Minimal SQLite tables stand in for the MySQL-specific production migration
 * chain, as in BuildingConversionTest and AccountingTest.
 */
class CompanyPhoneInPdfsTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();

        Schema::create('company_settings', function (Blueprint $table) {
            $table->id();
            $table->string('company_name')->nullable();
            $table->text('address')->nullable();
            $table->string('gst_number')->nullable();
            $table->string('contact_email')->nullable();
            $table->string('contact_phone')->nullable();
            $table->string('bank_name')->nullable();
            $table->string('bank_account_name')->nullable();
            $table->string('bank_account_number')->nullable();
            $table->string('bank_ifsc_code')->nullable();
            $table->string('bank_swift_code')->nullable();
            $table->string('bank_branch')->nullable();
            $table->string('signatory_name')->nullable();
            $table->string('signature_image')->nullable();
            $table->timestamps();
        });

        Schema::create('users', function (Blueprint $table) {
            $table->id();
            $table->string('name');
        });

        Schema::create('ledger_accounts', function (Blueprint $table) {
            $table->id();
            $table->string('name');
            $table->string('email')->nullable();
            $table->string('phone')->nullable();
            $table->text('address')->nullable();
            $table->string('gst_number')->nullable();
        });

        Schema::create('sites', function (Blueprint $table) {
            $table->id();
            $table->string('name');
        });

        Schema::create('products', function (Blueprint $table) {
            $table->id();
            $table->string('name');
            $table->string('sku')->nullable();
            $table->string('hsn_code')->nullable();
        });

        Schema::create('purchase_orders', function (Blueprint $table) {
            $table->id();
            $table->string('po_number');
            $table->unsignedBigInteger('supplier_ledger_id')->nullable();
            $table->unsignedBigInteger('site_id')->nullable();
            $table->unsignedBigInteger('requested_by')->nullable();
            $table->decimal('total_amount', 12, 2)->default(0);
            $table->decimal('tax_amount', 12, 2)->default(0);
            $table->decimal('shipping_cost', 12, 2)->default(0);
            $table->decimal('other_cost', 12, 2)->default(0);
            $table->string('gst_type')->nullable();
            $table->text('notes')->nullable();
            $table->text('terms_conditions')->nullable();
            $table->string('other_cost_note')->nullable();
            $table->timestamps();
        });

        Schema::create('purchase_order_items', function (Blueprint $table) {
            $table->id();
            $table->unsignedBigInteger('purchase_order_id');
            $table->unsignedBigInteger('product_id')->nullable();
            $table->string('custom_product_name')->nullable();
            $table->integer('quantity')->default(1);
            $table->decimal('unit_cost', 10, 2)->default(0);
            $table->decimal('gst_rate', 10, 2)->default(0);
            $table->decimal('total', 12, 2)->default(0);
            $table->string('hsn_code')->nullable();
        });

        Schema::create('sales_orders', function (Blueprint $table) {
            $table->id();
            $table->string('so_number');
            $table->string('shipping_address')->nullable();
        });

        Schema::create('invoices', function (Blueprint $table) {
            $table->id();
            $table->string('invoice_number');
            $table->unsignedBigInteger('customer_ledger_id')->nullable();
            $table->unsignedBigInteger('sales_order_id')->nullable();
            $table->unsignedBigInteger('created_by')->nullable();
            $table->decimal('subtotal', 12, 2)->default(0);
            $table->decimal('cgst_total', 12, 2)->default(0);
            $table->decimal('sgst_total', 12, 2)->default(0);
            $table->decimal('igst_total', 12, 2)->default(0);
            $table->decimal('grand_total', 12, 2)->default(0);
            $table->decimal('paid_amount', 12, 2)->default(0);
            $table->string('status')->default('Draft');
            $table->timestamps();
        });

        Schema::create('invoice_items', function (Blueprint $table) {
            $table->id();
            $table->unsignedBigInteger('invoice_id');
            $table->unsignedBigInteger('product_id')->nullable();
            $table->string('item_description')->nullable();
            $table->string('hsn_code')->nullable();
            $table->decimal('quantity', 10, 2)->default(1);
            $table->decimal('unit_price', 10, 2)->default(0);
            $table->decimal('discount', 10, 2)->default(0);
            $table->decimal('total', 12, 2)->default(0);
        });
    }

    private function poHtml(): string
    {
        $order = PurchaseOrder::create(['po_number' => 'PO-1001']);

        return app(PurchaseOrderPdfService::class)->generate($order)->getDomPDF()->output_html();
    }

    private function invoiceHtml(): string
    {
        $invoice = Invoice::create(['invoice_number' => 'INV-1001', 'status' => 'Draft']);

        return app(InvoicePdfService::class)->generate($invoice)->getDomPDF()->output_html();
    }

    public function test_po_and_invoice_pdfs_show_the_company_number(): void
    {
        CompanySetting::create([
            'company_name' => 'RFI',
            'contact_email' => 'finance@rfiglobal.com',
            'contact_phone' => '7045882206',
        ]);

        $this->assertStringContainsString('7045882206', $this->poHtml());
        $this->assertStringContainsString('7045882206', $this->invoiceHtml());
    }

    public function test_po_and_invoice_pdfs_fall_back_to_the_company_number_when_settings_phone_is_blank(): void
    {
        CompanySetting::create([
            'company_name' => 'RFI',
            'contact_email' => 'finance@rfiglobal.com',
        ]);

        $this->assertStringContainsString('7045882206', $this->poHtml());
        $this->assertStringContainsString('7045882206', $this->invoiceHtml());
    }

    public function test_the_migration_replaces_the_placeholder_company_phone(): void
    {
        $setting = CompanySetting::create([
            'company_name' => 'RFI',
            'contact_phone' => '+91 22 4123 4567',
        ]);

        $migration = require __DIR__ . '/../../database/migrations/2026_12_29_000001_set_company_contact_phone.php';
        $migration->up();

        $this->assertSame('7045882206', $setting->fresh()->contact_phone);
        $this->assertStringContainsString('7045882206', $this->poHtml());
        $this->assertStringContainsString('7045882206', $this->invoiceHtml());
    }
}

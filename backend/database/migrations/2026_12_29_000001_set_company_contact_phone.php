<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Set the company's telephone to the real number on existing installs so
     * PO and SO PDFs show 7045882206 instead of the seeded placeholder.
     */
    public function up(): void
    {
        if (! Schema::hasTable('company_settings')) {
            return;
        }

        $phone = config('company.contact_phone');

        DB::table('company_settings')->update([
            'contact_phone' => $phone,
            'updated_at' => now(),
        ]);

        if (! DB::table('company_settings')->exists()) {
            DB::table('company_settings')->insert([
                'contact_phone' => $phone,
                'created_at' => now(),
                'updated_at' => now(),
            ]);
        }
    }

    public function down(): void
    {
        // No-op: contact_phone is user-configurable company data.
    }
};

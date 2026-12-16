<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (!Schema::hasColumn('buildings', 'noc_file_path')) {
            Schema::table('buildings', function (Blueprint $table) {
                $table->string('noc_file_path')->nullable()->after('provisional_noc_details');
            });
        }
    }

    public function down(): void
    {
        if (Schema::hasColumn('buildings', 'noc_file_path')) {
            Schema::table('buildings', function (Blueprint $table) {
                $table->dropColumn('noc_file_path');
            });
        }
    }
};

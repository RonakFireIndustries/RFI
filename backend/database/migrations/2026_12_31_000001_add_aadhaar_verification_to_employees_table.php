<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('employees', function (Blueprint $table) {
            $table->string('aadhaar_number', 12)->nullable()->unique()->after('aadhaar_path');
            $table->timestamp('aadhaar_verified_at')->nullable()->after('aadhaar_number');
        });
    }

    public function down(): void
    {
        Schema::table('employees', function (Blueprint $table) {
            $table->dropUnique(['aadhaar_number']);
            $table->dropColumn(['aadhaar_number', 'aadhaar_verified_at']);
        });
    }
};

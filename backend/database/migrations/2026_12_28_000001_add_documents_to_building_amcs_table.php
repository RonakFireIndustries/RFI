<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('building_amcs', function (Blueprint $table) {
            $table->string('form_a_path')->nullable();
            $table->string('form_a_name')->nullable();
            $table->string('form_b_path')->nullable();
            $table->string('form_b_name')->nullable();
            $table->string('amc_letter_path')->nullable();
            $table->string('amc_letter_name')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('building_amcs', function (Blueprint $table) {
            $table->dropColumn([
                'form_a_path', 'form_a_name',
                'form_b_path', 'form_b_name',
                'amc_letter_path', 'amc_letter_name',
            ]);
        });
    }
};

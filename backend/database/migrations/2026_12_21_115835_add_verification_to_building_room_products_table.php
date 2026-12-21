<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('building_room_products', function (Blueprint $table) {
            $table->decimal('actual_quantity', 12, 3)->nullable()->after('quantity');
            $table->text('verification_remark')->nullable()->after('actual_quantity');
            $table->foreignId('verified_by')->nullable()->after('verification_remark')->constrained('users')->nullOnDelete();
            $table->timestamp('verified_at')->nullable()->after('verified_by');
        });
    }

    public function down(): void
    {
        Schema::table('building_room_products', function (Blueprint $table) {
            $table->dropConstrainedForeignId('verified_by');
            $table->dropColumn(['actual_quantity', 'verification_remark', 'verified_at']);
        });
    }
};

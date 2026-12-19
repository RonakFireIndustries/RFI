<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('building_room_products', function (Blueprint $table) {
            $table->id();
            $table->foreignId('building_id')->constrained()->cascadeOnDelete();
            $table->foreignId('room_id')->constrained('building_rooms')->cascadeOnDelete();
            $table->foreignId('product_id')->constrained('products')->cascadeOnDelete();
            $table->decimal('quantity', 12, 3)->default(0);
            $table->foreignId('unit_id')->nullable()->constrained('units')->nullOnDelete();
            $table->text('notes')->nullable();
            $table->timestamps();

            $table->index(['room_id', 'product_id', 'unit_id'], 'building_room_products_merge_idx');
            $table->index('building_id');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('building_room_products');
    }
};

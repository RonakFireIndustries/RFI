<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('building_rooms', function (Blueprint $table) {
            $table->id();
            $table->foreignId('building_id')->constrained()->cascadeOnDelete();
            $table->foreignId('wing_id')->nullable()->constrained('building_wings')->nullOnDelete();
            $table->foreignId('floor_id')->nullable()->constrained('building_floors')->nullOnDelete();
            $table->foreignId('flat_id')->constrained('building_flats')->cascadeOnDelete();
            $table->string('name');
            $table->text('notes')->nullable();
            $table->timestamps();

            $table->index(['building_id', 'flat_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('building_rooms');
    }
};

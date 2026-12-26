<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('activity_logs', function (Blueprint $table) {
            $table->string('ip_address', 45)->nullable()->after('description');
            $table->string('request_method', 10)->nullable()->after('ip_address');
            $table->string('request_path', 255)->nullable()->after('request_method');
            $table->string('client_id', 64)->nullable()->after('request_path');

            $table->index('created_at');
            $table->index('user_id');
            $table->index('action');
            $table->unique(['user_id', 'client_id']);
        });
    }

    public function down(): void
    {
        Schema::table('activity_logs', function (Blueprint $table) {
            $table->dropUnique(['user_id', 'client_id']);
            $table->dropIndex(['created_at']);
            $table->dropIndex(['user_id']);
            $table->dropIndex(['action']);
            $table->dropColumn(['ip_address', 'request_method', 'request_path', 'client_id']);
        });
    }
};

<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('buildings', function (Blueprint $table) {
            if (! Schema::hasColumn('buildings', 'created_by')) {
                $table->foreignId('created_by')->nullable()->after('site_id')->constrained('users')->nullOnDelete();
            }
        });

        // Backfill from the earliest "created" activity log for each building,
        // so existing records keep their original creator where logged.
        if (Schema::hasTable('activity_logs')) {
            $rows = DB::table('activity_logs')
                ->select('loggable_id', 'user_id')
                ->where('loggable_type', 'App\\Models\\Building')
                ->where('action', 'created')
                ->whereNotNull('user_id')
                ->orderBy('created_at')
                ->orderBy('id')
                ->get();

            $seen = [];
            foreach ($rows as $row) {
                if (isset($seen[$row->loggable_id])) {
                    continue;
                }
                $seen[$row->loggable_id] = true;

                DB::table('buildings')
                    ->where('id', $row->loggable_id)
                    ->whereNull('created_by')
                    ->update(['created_by' => $row->user_id]);
            }
        }
    }

    public function down(): void
    {
        Schema::table('buildings', function (Blueprint $table) {
            if (Schema::hasColumn('buildings', 'created_by')) {
                $table->dropConstrainedForeignId('created_by');
            }
        });
    }
};

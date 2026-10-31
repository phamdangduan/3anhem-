<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (!Schema::hasColumn('wallets', 'escrow_balance')) {
            Schema::table('wallets', function (Blueprint $table) {
                $table->decimal('escrow_balance', 15, 2)->default(0)->after('balance');
            });
        }
    }

    public function down(): void
    {
        if (Schema::hasColumn('wallets', 'escrow_balance')) {
            Schema::table('wallets', function (Blueprint $table) {
                $table->dropColumn('escrow_balance');
            });
        }
    }
};

<?php

namespace Database\Seeders;

use App\Models\User;
use Illuminate\Database\Console\Seeds\WithoutModelEvents;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\Hash;

class DatabaseSeeder extends Seeder
{
    use WithoutModelEvents;

    /**
     * Seed the application's database.
     */
    public function run(): void
    {
        $this->call(GeminiBotSeeder::class);

        User::firstOrCreate(
            ['email' => 'admin@gmail.com'],
            [
                'display_name' => 'Admin',
                'email'        => 'admin@gmail.com',
                'role'         => 'admin',
                'status'       => 'active',
            ]
        );

        User::firstOrCreate(
            ['email' => 'tranhoangviet.provider@gmail.com'],
            [
                'display_name' => 'Hoàng Việt Provider',
                'email'        => 'tranhoangviet.provider@gmail.com',
                'role'         => 'provider',
                'status'       => 'active',
            ]
        );

        User::firstOrCreate(
            ['email' => 'tranhoangviet@gmail.com'],
            [
                'display_name' => 'Hoàng Việt Tourist',
                'email'        => 'tranhoangviet@gmail.com',
                'role'         => 'tourist',
                'status'       => 'active',
            ]
        );
    }
}

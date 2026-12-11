<?php

namespace Database\Seeders;

use App\Models\Branch;
use App\Models\Position;
use App\Models\User;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Hash;
use Spatie\Permission\PermissionRegistrar;
use Spatie\Permission\Models\Permission;
use Spatie\Permission\Models\Role;

class AdminNexgenUserPermissionSeeder extends Seeder
{
    /**
     * Run the database seeds.
     */
    public function run(): void
    {
        // Keep resource permissions in sync with the resources installed on this deployment.
        $exitCode = Artisan::call('shield:generate', [
            '--all' => true,
            '--panel' => 'admin',
            '--option' => 'permissions',
        ]);

        if ($exitCode !== 0) {
            throw new \RuntimeException('Unable to generate Filament Shield permissions for the admin panel.');
        }

        $this->command?->line(Artisan::output());

        app(PermissionRegistrar::class)->forgetCachedPermissions();

        $defaultBranch = Branch::first() ?? Branch::create(['name' => 'HO']);
        $defaultPosition = Position::where('name', 'Super Admin')->first()
            ?? Position::first()
            ?? Position::create(['name' => 'Super Admin']);

        // 1. Target all nexgen and admin test accounts
        $targetEmails = [
            'admin@nexgen.com',
            'admin@nexgen',
            'pos@nexgen.com',
            'admin@shwetatar.com',
        ];

        // Ensure Super Admin roles exist in Spatie
        $superAdminRole = Role::firstOrCreate(['name' => 'Super Admin', 'guard_name' => 'web']);
        $superAdminRoleLower = Role::firstOrCreate(['name' => 'super_admin', 'guard_name' => 'web']);
        $adminRole = Role::firstOrCreate(['name' => 'admin', 'guard_name' => 'web']);

        // Collect all permissions currently registered in the database

        $allPermissions = Permission::query()
            ->where('guard_name', 'web')
            ->get();

        // Give all permissions to the roles
        $superAdminRole->syncPermissions($allPermissions);
        $superAdminRoleLower->syncPermissions($allPermissions);
        $adminRole->syncPermissions($allPermissions);

        $adminUsers = User::query()
            ->whereIn('email', $targetEmails)
            ->orWhereIn('role', ['admin', 'Admin', 'super_admin', 'Super Admin', 'super admin'])
            ->get();

        foreach ($targetEmails as $email) {
            $adminUsers->push(User::firstOrCreate(
                ['email' => $email],
                [
                    'name' => 'Nexgen Admin',
                    'password' => Hash::make('password'),
                    'role' => 'admin',
                    'suspended' => false,
                    'branch_id' => $defaultBranch->id,
                    'position_id' => $defaultPosition->id,
                    'email_verified_at' => now(),
                ]
            ));
        }

        foreach ($adminUsers->unique('id') as $user) {

            // Preserve the existing setup behavior for the explicitly configured accounts.
            if (in_array($user->email, $targetEmails, true)) {
                $user->update([
                    'role' => 'admin',
                    'suspended' => false,
                ]);
            }

            // Assign Super Admin Spatie roles
            $user->syncRoles(['Super Admin', 'super_admin', 'admin']);

            $this->command->info("Granted full permissions to user: {$user->email} (User ID: {$user->id})");
        }

        app(PermissionRegistrar::class)->forgetCachedPermissions();
        $this->command->info("Successfully assigned all permissions and Super Admin access to all target accounts.");
    }
}

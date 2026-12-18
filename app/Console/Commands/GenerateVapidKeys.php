<?php

namespace App\Console\Commands;

use Illuminate\Console\Command;
use Minishlink\WebPush\VAPID;

class GenerateVapidKeys extends Command
{
    protected $signature = 'notifications:vapid-generate {--force : Overwrite existing VAPID keys in .env}';

    protected $description = 'Generate Web Push VAPID keys and write them to .env.';

    public function handle(): int
    {
        $envPath = base_path('.env');
        if (!file_exists($envPath)) {
            $this->error('.env file not found.');
            return self::FAILURE;
        }

        $env = file_get_contents($envPath);
        $hasKeys = str_contains($env, 'VAPID_PUBLIC_KEY=') && str_contains($env, 'VAPID_PRIVATE_KEY=');

        if ($hasKeys && !$this->option('force')) {
            $this->info('VAPID keys already exist in .env. Use --force to regenerate.');
            return self::SUCCESS;
        }

        $this->ensureOpenSslConfig();
        $keys = VAPID::createVapidKeys();
        $subject = config('webpush.vapid.subject') ?: 'mailto:admin@shwetatar.local';

        if ($hasKeys) {
            $env = preg_replace('/^VAPID_PUBLIC_KEY=.*$/m', 'VAPID_PUBLIC_KEY=' . $keys['publicKey'], $env);
            $env = preg_replace('/^VAPID_PRIVATE_KEY=.*$/m', 'VAPID_PRIVATE_KEY=' . $keys['privateKey'], $env);
        } else {
            $env = rtrim($env) . "\n\n# Web Push VAPID Keys\n"
                . "VAPID_SUBJECT={$subject}\n"
                . "VAPID_PUBLIC_KEY={$keys['publicKey']}\n"
                . "VAPID_PRIVATE_KEY={$keys['privateKey']}\n";
        }

        file_put_contents($envPath, $env);

        $this->info('VAPID keys generated and saved to .env.');
        $this->line('Public Key: ' . $keys['publicKey']);

        return self::SUCCESS;
    }

    protected function ensureOpenSslConfig(): void
    {
        if (getenv('OPENSSL_CONF')) {
            return;
        }

        $phpDir = dirname(PHP_BINARY);
        $candidates = [
            $phpDir . DIRECTORY_SEPARATOR . 'extras' . DIRECTORY_SEPARATOR . 'ssl' . DIRECTORY_SEPARATOR . 'openssl.cnf',
            $phpDir . DIRECTORY_SEPARATOR . 'openssl.cnf',
            dirname($phpDir) . DIRECTORY_SEPARATOR . 'apache' . DIRECTORY_SEPARATOR . 'conf' . DIRECTORY_SEPARATOR . 'openssl.cnf',
        ];

        foreach ($candidates as $path) {
            if (is_file($path)) {
                putenv("OPENSSL_CONF={$path}");
                break;
            }
        }
    }
}

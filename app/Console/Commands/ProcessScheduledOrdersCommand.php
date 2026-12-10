<?php

namespace App\Console\Commands;

use App\Models\Order;
use App\Services\Order\OrderBackorderService;
use Illuminate\Console\Command;

class ProcessScheduledOrdersCommand extends Command
{
    protected $signature = 'orders:process-scheduled';

    protected $description = 'Activate scheduled reorders whose scheduled_for timestamp has been reached.';

    public function handle(OrderBackorderService $backorderService): int
    {
        $dueOrders = Order::query()
            ->where('is_scheduled', true)
            ->whereNotNull('scheduled_for')
            ->where('scheduled_for', '<=', now())
            ->get();

        $count = 0;
        foreach ($dueOrders as $order) {
            $backorderService->activateScheduledOrder($order);
            $count++;
        }

        $this->info("Activated {$count} scheduled reorder(s).");

        return self::SUCCESS;
    }
}

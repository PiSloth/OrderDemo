<?php

namespace Database\Seeders;

use App\Models\Kpi\KpiGroup;
use App\Models\Kpi\KpiTaskAssignment;
use App\Models\Kpi\KpiTaskInstance;
use App\Models\Kpi\KpiTaskSubmission;
use App\Models\Kpi\KpiTaskTemplate;
use App\Models\TaskNotification;
use App\Models\User;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\Hash;

class MobileKpiDemoSeeder extends Seeder
{
    public function run(): void
    {
        $templateUser = User::first();

        // 1. Create or update demo submitter account
        $submitter = User::updateOrCreate(
            ['email' => 'submitter@demo.com'],
            [
                'name' => 'Aung Min (Demo Staff)',
                'password' => Hash::make('password'),
                'role' => 'user',
                'suspended' => false,
                'position_id' => $templateUser?->position_id ?? 1,
                'branch_id' => $templateUser?->branch_id ?? 1,
                'department_id' => $templateUser?->department_id ?? 1,
            ]
        );

        $approver = User::where('email', 'admin@shwetatar.com')->first()
            ?? User::where('id', '!=', $submitter->id)->first()
            ?? $submitter;

        // 2. Create realistic KPI Groups
        $showroomGroup = KpiGroup::firstOrCreate(
            ['code' => 'DEMO-SHOWROOM'],
            [
                'name' => 'Showroom Operations',
                'description' => 'Daily showroom display, pricing, and customer readiness KPIs.',
                'is_active' => true,
            ]
        );

        $securityGroup = KpiGroup::firstOrCreate(
            ['code' => 'DEMO-SECURITY'],
            [
                'name' => 'Vault & Security Audit',
                'description' => 'Branch security, vault seals, and CCTV compliance checks.',
                'is_active' => true,
            ]
        );

        $financeGroup = KpiGroup::firstOrCreate(
            ['code' => 'DEMO-FINANCE'],
            [
                'name' => 'POS & Cash Control',
                'description' => 'Daily POS cash drawer reconciliation and sign-offs.',
                'is_active' => true,
            ]
        );

        $now = now();
        $today = $now->copy()->startOfDay();
        $monthStart = $now->copy()->startOfMonth();
        $monthEnd = $now->copy()->endOfMonth();
        $weekStart = $now->copy()->startOfWeek();
        $weekEnd = $now->copy()->endOfWeek();

        // 3. Seed Templates, Assignments, and Instances covering all UI states
        $definitions = [
            [
                'slug' => 'demo-morning-showcase-check',
                'group' => $showroomGroup,
                'title' => 'Morning Showcase & Gold Tray Display Check',
                'description' => 'Inspect all gold display trays before opening and capture clear evidence photos.',
                'guideline' => 'Ensure lighting is bright and price tags are aligned neatly.',
                'frequency' => 'daily',
                'requires_images' => true,
                'min_images' => 2,
                'max_images' => 4,
                'image_remark_required' => false,
                'period_type' => 'daily',
                'task_date' => $today->toDateString(),
                'period_start' => $today->toDateString(),
                'period_end' => $today->toDateString(),
                'due_at' => $now->copy()->subHours(3),
                'status' => 'pending',
                'submitted_at' => null,
                'failure_reason' => null,
                'rejection_reason' => null,
            ],
            [
                'slug' => 'demo-vault-seal-verification',
                'group' => $securityGroup,
                'title' => 'Vault Seal & Security Log Verification',
                'description' => 'Verify vault seal number matches the morning logbook and upload photo proof.',
                'guideline' => 'Capture the seal serial number clearly in focus.',
                'frequency' => 'daily',
                'requires_images' => true,
                'min_images' => 1,
                'max_images' => 2,
                'image_remark_required' => true,
                'period_type' => 'daily',
                'task_date' => $today->toDateString(),
                'period_start' => $today->toDateString(),
                'period_end' => $today->toDateString(),
                'due_at' => $now->copy()->addHours(2),
                'status' => 'rejected',
                'submitted_at' => $now->copy()->subHours(4),
                'failure_reason' => 'Photo of vault seal number was blurry. Please retake with clear lighting.',
                'rejection_reason' => 'Photo of vault seal number was blurry. Please retake with clear lighting.',
            ],
            [
                'slug' => 'demo-afternoon-price-board',
                'group' => $showroomGroup,
                'title' => 'Afternoon Gold Price Board Audit',
                'description' => 'Confirm branch gold rate board matches HQ afternoon announcement.',
                'guideline' => 'Take 1 full-frame photo of the main price board.',
                'frequency' => 'daily',
                'requires_images' => true,
                'min_images' => 1,
                'max_images' => 3,
                'image_remark_required' => false,
                'period_type' => 'daily',
                'task_date' => $today->toDateString(),
                'period_start' => $today->toDateString(),
                'period_end' => $today->toDateString(),
                'due_at' => $today->copy()->setTime(17, 30),
                'status' => 'pending',
                'submitted_at' => null,
                'failure_reason' => null,
                'rejection_reason' => null,
            ],
            [
                'slug' => 'demo-pos-cash-drawer-signoff',
                'group' => $financeGroup,
                'title' => 'Daily POS Cash Drawer Balance Sign-off',
                'description' => 'Confirm opening float and POS terminal sync are balanced.',
                'guideline' => 'No photo required — use Quick Submit once verified.',
                'frequency' => 'daily',
                'requires_images' => false,
                'min_images' => 0,
                'max_images' => null,
                'image_remark_required' => false,
                'period_type' => 'daily',
                'task_date' => $today->toDateString(),
                'period_start' => $today->toDateString(),
                'period_end' => $today->toDateString(),
                'due_at' => $today->copy()->setTime(18, 0),
                'status' => 'pending',
                'submitted_at' => null,
                'failure_reason' => null,
                'rejection_reason' => null,
            ],
            [
                'slug' => 'demo-weekly-diamond-showcase',
                'group' => $showroomGroup,
                'title' => 'Weekly Diamond Showcase Cleaning & Count',
                'description' => 'Deep clean diamond counters and verify SKU tray counts.',
                'guideline' => 'Upload before & after showcase photos.',
                'frequency' => 'weekly',
                'requires_images' => true,
                'min_images' => 2,
                'max_images' => 4,
                'image_remark_required' => false,
                'period_type' => 'weekly',
                'task_date' => null,
                'period_start' => $weekStart->toDateString(),
                'period_end' => $weekEnd->toDateString(),
                'due_at' => $weekEnd->copy()->setTime(17, 0),
                'status' => 'pending',
                'submitted_at' => null,
                'failure_reason' => null,
                'rejection_reason' => null,
            ],
            [
                'slug' => 'demo-monthly-cctv-checklist',
                'group' => $securityGroup,
                'title' => 'Monthly Branch Security & CCTV Health Check',
                'description' => 'Verify all camera feeds and 30-day NVR recording retention.',
                'guideline' => 'Capture photo of the NVR monitor showing all channels online.',
                'frequency' => 'monthly',
                'requires_images' => true,
                'min_images' => 1,
                'max_images' => 2,
                'image_remark_required' => false,
                'period_type' => 'monthly',
                'task_date' => null,
                'period_start' => $monthStart->toDateString(),
                'period_end' => $monthEnd->toDateString(),
                'due_at' => $monthEnd->copy()->setTime(17, 0),
                'status' => 'pending',
                'submitted_at' => null,
                'failure_reason' => null,
                'rejection_reason' => null,
            ],
            [
                'slug' => 'demo-opening-lighting-ac-check',
                'group' => $showroomGroup,
                'title' => 'Opening Branch Lighting & AC Readiness',
                'description' => 'Confirm all showroom spotlights and AC units are running smoothly.',
                'guideline' => 'Already submitted — waiting for supervisor approval.',
                'frequency' => 'daily',
                'requires_images' => true,
                'min_images' => 1,
                'max_images' => 2,
                'image_remark_required' => false,
                'period_type' => 'daily',
                'task_date' => $today->toDateString(),
                'period_start' => $today->toDateString(),
                'period_end' => $today->toDateString(),
                'due_at' => $today->copy()->setTime(9, 30),
                'status' => 'waiting_first_approval',
                'submitted_at' => $now->copy()->subHours(2),
                'failure_reason' => null,
                'rejection_reason' => null,
            ],
        ];

        foreach ($definitions as $def) {
            $template = KpiTaskTemplate::updateOrCreate(
                ['slug' => $def['slug']],
                [
                    'kpi_group_id' => $def['group']->id,
                    'created_by_user_id' => $approver->id,
                    'title' => $def['title'],
                    'description' => $def['description'],
                    'guideline' => $def['guideline'],
                    'frequency' => $def['frequency'],
                    'monthly_required_count' => 1,
                    'cutoff_time' => '17:30:00',
                    'requires_images' => $def['requires_images'],
                    'requires_table' => false,
                    'min_images' => $def['min_images'],
                    'max_images' => $def['max_images'],
                    'image_remark_required' => $def['image_remark_required'],
                    'is_active' => true,
                ]
            );

            $assignment = KpiTaskAssignment::updateOrCreate(
                [
                    'task_template_id' => $template->id,
                    'user_id' => $submitter->id,
                ],
                [
                    'first_approver_user_id' => $approver->id,
                    'final_approver_user_id' => $approver->id,
                    'assignment_source' => 'manual',
                    'starts_on' => $monthStart->toDateString(),
                    'is_active' => true,
                    'calendar_push_enabled' => false,
                ]
            );

            $instance = KpiTaskInstance::updateOrCreate(
                [
                    'task_assignment_id' => $assignment->id,
                    'period_type' => $def['period_type'],
                    'period_start' => $def['period_start'],
                    'period_end' => $def['period_end'],
                    'period_index' => 1,
                ],
                [
                    'task_template_id' => $template->id,
                    'kpi_group_id' => $def['group']->id,
                    'user_id' => $submitter->id,
                    'task_date' => $def['task_date'],
                    'due_at' => $def['due_at'],
                    'submitted_at' => $def['submitted_at'],
                    'status' => $def['status'],
                    'failure_reason' => $def['failure_reason'],
                ]
            );

            if ($def['rejection_reason']) {
                KpiTaskSubmission::updateOrCreate(
                    [
                        'task_instance_id' => $instance->id,
                        'sequence' => 1,
                    ],
                    [
                        'submitted_by_user_id' => $submitter->id,
                        'submitted_at' => $now->copy()->subHours(4),
                        'is_late' => false,
                        'status' => 'rejected',
                        'employee_remark' => 'Initial vault seal photo uploaded.',
                        'rejection_reason' => $def['rejection_reason'],
                    ]
                );
            } elseif ($def['status'] === 'waiting_first_approval') {
                KpiTaskSubmission::updateOrCreate(
                    [
                        'task_instance_id' => $instance->id,
                        'sequence' => 1,
                    ],
                    [
                        'submitted_by_user_id' => $submitter->id,
                        'submitted_at' => $now->copy()->subHours(2),
                        'is_late' => false,
                        'status' => 'submitted',
                        'employee_remark' => 'All showroom lights and AC units verified.',
                    ]
                );
            }
        }

        // 4. Seed sample In-App Notifications
        TaskNotification::where('user_id', $submitter->id)->delete();

        $notifications = [
            [
                'type' => 'task_rejected',
                'title' => 'Task Needs Resubmission',
                'message' => 'Vault Seal & Security Log Verification was rejected: Photo of vault seal number was blurry.',
                'read' => false,
                'created_at' => $now->copy()->subMinutes(25),
            ],
            [
                'type' => 'task_due_soon',
                'title' => 'Overdue KPI Reminder',
                'message' => 'Morning Showcase & Gold Tray Display Check is past its cutoff time. Please submit soon.',
                'read' => false,
                'created_at' => $now->copy()->subHour(),
            ],
            [
                'type' => 'task_submitted',
                'title' => 'Task Submitted Successfully',
                'message' => 'Opening Branch Lighting & AC Readiness has been sent to KPI Admin for review.',
                'read' => true,
                'created_at' => $now->copy()->subHours(2),
            ],
        ];

        foreach ($notifications as $notif) {
            TaskNotification::create([
                'user_id' => $submitter->id,
                'type' => $notif['type'],
                'title' => $notif['title'],
                'message' => $notif['message'],
                'read' => $notif['read'],
                'created_at' => $notif['created_at'],
                'updated_at' => $notif['created_at'],
            ]);
        }
    }
}

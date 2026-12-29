<?php

namespace Database\Seeders;

use App\Models\CompanyDocument;
use App\Models\Department;
use App\Models\OfficePosition;
use App\Models\Training\Test;
use App\Models\Training\TestAnswer;
use App\Models\Training\TestAttempt;
use App\Models\Training\TestOption;
use App\Models\Training\TestQuestion;
use App\Models\Training\Training;
use App\Models\Training\TrainingAssignment;
use App\Models\Training\TrainingCategory;
use App\Models\Training\TrainingScope;
use App\Models\Training\TrainingSession;
use App\Models\Training\TrainingSessionParticipant;
use App\Models\Training\TrainingTrigger;
use App\Models\User;
use Carbon\Carbon;
use Illuminate\Database\Seeder;

class TrainingCatalogSampleSeeder extends Seeder
{
    public function run(): void
    {
        // 1. Ensure Departments
        $deptNames = [
            'Management',
            'Audit & Compliance',
            'IT & Systems',
            'Finance & Treasury',
            'Store Operations',
            'Operations Department',
            'Customer Service',
        ];

        $departments = [];
        foreach ($deptNames as $name) {
            $departments[$name] = Department::firstOrCreate(['name' => $name]);
        }

        // 2. Seed Office Positions
        $positionDefs = [
            'Branch Manager' => 'Oversees branch daily operations, staff supervision, and compliance.',
            'Internal Auditor' => 'Conducts stock reconciliations, compliance checks, and SOP audits.',
            'IT Support Engineer' => 'Manages POS systems, network security, and technical support.',
            'Finance Officer' => 'Handles cash settlement, treasury reporting, and invoice reconciliation.',
            'Sales Executive' => 'Assists showroom customers and processes retail orders.',
            'Operations Coordinator' => 'Coordinates order fulfillment, dispatch schedules, and branch logistics.',
        ];

        $positions = [];
        foreach ($positionDefs as $name => $description) {
            $positions[$name] = OfficePosition::firstOrCreate(
                ['name' => $name],
                ['description' => $description]
            );
        }

        // 3. Assign Office Positions (and missing Departments) to active users without firing observer
        $userPositionMap = [
            'pos@nexgen.com' => ['position' => 'Branch Manager', 'department' => 'Management'],
            'admin@shwetatar.com' => ['position' => 'Internal Auditor', 'department' => 'Audit & Compliance'],
            'auditor@shwetatar.com' => ['position' => 'Internal Auditor', 'department' => 'Audit & Compliance'],
            'it.support@shwetatar.com' => ['position' => 'IT Support Engineer', 'department' => 'IT & Systems'],
            'finance@shwetatar.com' => ['position' => 'Finance Officer', 'department' => 'Finance & Treasury'],
            'admin@nexgen.com' => ['position' => 'Sales Executive', 'department' => 'Store Operations'],
            'admin@nexgen' => ['position' => 'Operations Coordinator', 'department' => 'Operations Department'],
        ];

        User::withoutEvents(function () use ($userPositionMap, $positions, $departments) {
            $activeUsers = User::where('suspended', false)->get();
            foreach ($activeUsers as $user) {
                $updates = [];
                $mapped = $userPositionMap[$user->email] ?? null;

                if ($mapped) {
                    if (empty($user->department_id)) {
                        $updates['department_id'] = $departments[$mapped['department']]->id;
                    }
                    if ($user->office_position_id !== $positions[$mapped['position']]->id) {
                        $updates['office_position_id'] = $positions[$mapped['position']]->id;
                    }
                } else {
                    if (empty($user->department_id)) {
                        $updates['department_id'] = $departments['Store Operations']->id;
                    }
                    if (empty($user->office_position_id)) {
                        $updates['office_position_id'] = $positions['Sales Executive']->id;
                    }
                }

                if (empty($user->employment_start_date)) {
                    $updates['employment_start_date'] = Carbon::now()->subMonths(6)->toDateString();
                }

                if (!empty($updates)) {
                    $user->update($updates);
                }
            }
        });

        // Pick a trainer / creator user
        $trainer = User::where('email', 'pos@nexgen.com')->first()
            ?? User::where('suspended', false)->orderBy('id')->first();

        if (!$trainer) {
            $this->command?->warn('No active users found. Skipping training assignments and sessions.');
            return;
        }

        // 4. Training Categories
        $categoryDefs = [
            'Core Operations' => 'Essential daily store operations, safety, and fulfillment workflows.',
            'IT & Security' => 'POS access security, ERP reliability, and incident response.',
            'Audit & Compliance' => 'Inventory auditing, reconciliation controls, and SOP compliance.',
            'Finance & Treasury' => 'Cash handling, settlement verification, and treasury safeguards.',
            'Customer Service & Sales' => 'Customer consultation, showroom standards, and dispute resolution.',
        ];

        $categories = [];
        foreach ($categoryDefs as $name => $description) {
            $categories[$name] = TrainingCategory::firstOrCreate(
                ['name' => $name],
                ['description' => $description]
            );
        }

        // Existing Company Documents (optional links)
        $existingDocIds = CompanyDocument::query()->orderBy('id')->limit(2)->pluck('id')->all();

        // 5. Training Catalog Definitions
        $catalogDefs = [
            [
                'code' => 'TRN-OPS-001',
                'title' => 'Standard Store Operations & Floor Safety',
                'description' => 'Daily opening/closing routines, showroom floor safety procedures, and emergency escalation paths.',
                'category' => 'Core Operations',
                'retrain_interval' => 6,
                'retrain_unit' => 'month',
                'duration_days' => 2,
                'passing_score' => 80.00,
                'status' => 'active',
                'link_docs' => true,
                'scopes' => [
                    ['dept' => 'Management', 'pos' => 'Branch Manager'],
                    ['dept' => 'Store Operations', 'pos' => 'Sales Executive'],
                    ['dept' => 'Operations Department', 'pos' => 'Operations Coordinator'],
                ],
                'scenario' => 'completed',
                'questions' => [
                    [
                        'question' => 'When must the daily opening floor safety inspection be completed?',
                        'marks' => 50.00,
                        'options' => [
                            ['answer' => 'Before opening the showroom doors to customers', 'is_correct' => true],
                            ['answer' => 'After the lunch break', 'is_correct' => false],
                            ['answer' => 'Only on Mondays and Fridays', 'is_correct' => false],
                        ],
                    ],
                    [
                        'question' => 'Who is responsible for escalating an unresolved safety hazard during a shift?',
                        'marks' => 50.00,
                        'options' => [
                            ['answer' => 'The Branch Manager or Duty Supervisor immediately', 'is_correct' => true],
                            ['answer' => 'Wait until the end-of-month review meeting', 'is_correct' => false],
                            ['answer' => 'External delivery vendors', 'is_correct' => false],
                        ],
                    ],
                ],
            ],
            [
                'code' => 'TRN-IT-001',
                'title' => 'Information Security & POS Access Control',
                'description' => 'Password hygiene, role-based POS access, phishing prevention, and workstation locking policies.',
                'category' => 'IT & Security',
                'retrain_interval' => 12,
                'retrain_unit' => 'month',
                'duration_days' => 1,
                'passing_score' => 90.00,
                'status' => 'active',
                'link_docs' => false,
                'scopes' => [
                    ['dept' => 'IT & Systems', 'pos' => 'IT Support Engineer'],
                    ['dept' => 'Management', 'pos' => 'Branch Manager'],
                ],
                'scenario' => 'in_progress',
                'questions' => [
                    [
                        'question' => 'What should you do when stepping away from an active POS terminal?',
                        'marks' => 50.00,
                        'options' => [
                            ['answer' => 'Lock the screen or sign out immediately', 'is_correct' => true],
                            ['answer' => 'Leave it open if you return within 10 minutes', 'is_correct' => false],
                            ['answer' => 'Share your PIN with the nearest colleague', 'is_correct' => false],
                        ],
                    ],
                    [
                        'question' => 'How should suspicious phishing emails requesting login credentials be handled?',
                        'marks' => 50.00,
                        'options' => [
                            ['answer' => 'Do not click links and report immediately to IT Support', 'is_correct' => true],
                            ['answer' => 'Reply to ask the sender for confirmation', 'is_correct' => false],
                            ['answer' => 'Forward the email to all branches for feedback', 'is_correct' => false],
                        ],
                    ],
                ],
            ],
            [
                'code' => 'TRN-AUD-001',
                'title' => 'Inventory Audit & Gold Stock Reconciliation',
                'description' => 'Physical count verification, variance reporting, and tag integrity audits for high-value inventory.',
                'category' => 'Audit & Compliance',
                'retrain_interval' => 6,
                'retrain_unit' => 'month',
                'duration_days' => 2,
                'passing_score' => 85.00,
                'status' => 'active',
                'link_docs' => false,
                'scopes' => [
                    ['dept' => 'Audit & Compliance', 'pos' => 'Internal Auditor'],
                    ['dept' => 'Management', 'pos' => 'Branch Manager'],
                ],
                'scenario' => 'completed',
                'questions' => [
                    [
                        'question' => 'What is the required immediate step when an inventory weight variance is found?',
                        'marks' => 50.00,
                        'options' => [
                            ['answer' => 'Log the variance, recount with a witness, and escalate to Internal Audit', 'is_correct' => true],
                            ['answer' => 'Adjust the system figure directly without approval', 'is_correct' => false],
                            ['answer' => 'Ignore minor differences under 50 grams', 'is_correct' => false],
                        ],
                    ],
                    [
                        'question' => 'Why must barcode tags remain attached during physical reconciliation?',
                        'marks' => 50.00,
                        'options' => [
                            ['answer' => 'To preserve SKU traceability and prevent miscounts', 'is_correct' => true],
                            ['answer' => 'Only for decorative showroom display', 'is_correct' => false],
                            ['answer' => 'Tags are optional during quarterly audits', 'is_correct' => false],
                        ],
                    ],
                ],
            ],
            [
                'code' => 'TRN-FIN-001',
                'title' => 'Cash Settlement & Treasury Controls',
                'description' => 'Register cash drops, dual-control safe verification, and end-of-day bank deposit reconciliations.',
                'category' => 'Finance & Treasury',
                'retrain_interval' => 12,
                'retrain_unit' => 'month',
                'duration_days' => 1,
                'passing_score' => 85.00,
                'status' => 'active',
                'link_docs' => false,
                'scopes' => [
                    ['dept' => 'Finance & Treasury', 'pos' => 'Finance Officer'],
                    ['dept' => 'Audit & Compliance', 'pos' => 'Internal Auditor'],
                ],
                'scenario' => 'in_progress',
                'questions' => [
                    [
                        'question' => 'Which control is mandatory when opening the main cash safe?',
                        'marks' => 50.00,
                        'options' => [
                            ['answer' => 'Dual-control verification with two authorized staff present', 'is_correct' => true],
                            ['answer' => 'Single-person access without a log sheet', 'is_correct' => false],
                            ['answer' => 'Verbal confirmation only after closing', 'is_correct' => false],
                        ],
                    ],
                    [
                        'question' => 'When must daily settlement receipts be archived and reconciled?',
                        'marks' => 50.00,
                        'options' => [
                            ['answer' => 'At the end of every business day before branch close', 'is_correct' => true],
                            ['answer' => 'Once per quarter during external audit', 'is_correct' => false],
                            ['answer' => 'Only when a customer requests a copy', 'is_correct' => false],
                        ],
                    ],
                ],
            ],
            [
                'code' => 'TRN-CS-001',
                'title' => 'Customer Consultation & Dispute Handling',
                'description' => 'Active listening, transparent product explanations, and structured escalation for customer complaints.',
                'category' => 'Customer Service & Sales',
                'retrain_interval' => 12,
                'retrain_unit' => 'month',
                'duration_days' => 1,
                'passing_score' => 80.00,
                'status' => 'active',
                'link_docs' => false,
                'scopes' => [
                    ['dept' => 'Store Operations', 'pos' => 'Sales Executive'],
                    ['dept' => 'Customer Service', 'pos' => null], // All positions in Customer Service
                ],
                'scenario' => 'pending_full',
                'questions' => [
                    [
                        'question' => 'What is the first step in handling a dissatisfied customer complaint?',
                        'marks' => 50.00,
                        'options' => [
                            ['answer' => 'Listen calmly without interrupting and acknowledge the concern', 'is_correct' => true],
                            ['answer' => 'Immediately transfer the customer away without explanation', 'is_correct' => false],
                            ['answer' => 'Argue the store policy before hearing the issue', 'is_correct' => false],
                        ],
                    ],
                    [
                        'question' => 'When should a dispute be escalated to the Branch Manager?',
                        'marks' => 50.00,
                        'options' => [
                            ['answer' => 'Whenever the requested resolution exceeds staff authorization limits', 'is_correct' => true],
                            ['answer' => 'Never escalate complaints to management', 'is_correct' => false],
                            ['answer' => 'Only after the customer leaves negative public feedback', 'is_correct' => false],
                        ],
                    ],
                ],
            ],
            [
                'code' => 'TRN-OPS-002',
                'title' => 'Order Fulfillment & Dispatch Workflow 2.0',
                'description' => 'Updated cross-branch fulfillment steps, status transitions, and digital dispatch confirmation.',
                'category' => 'Core Operations',
                'retrain_interval' => 1,
                'retrain_unit' => 'year',
                'duration_days' => 2,
                'passing_score' => 80.00,
                'status' => 'active',
                'link_docs' => false,
                'scopes' => [
                    ['dept' => 'Operations Department', 'pos' => 'Operations Coordinator'],
                    ['dept' => 'Store Operations', 'pos' => 'Sales Executive'],
                ],
                'scenario' => 'pending_test_only',
                'questions' => [
                    [
                        'question' => 'What must be verified before marking an order as arrived at a branch?',
                        'marks' => 50.00,
                        'options' => [
                            ['answer' => 'Physical item count, actual weight, and matching order reference', 'is_correct' => true],
                            ['answer' => 'Only the courier phone number', 'is_correct' => false],
                            ['answer' => 'Nothing, mark arrival automatically on dispatch', 'is_correct' => false],
                        ],
                    ],
                    [
                        'question' => 'Who confirms dispatch readiness for cross-branch transfers?',
                        'marks' => 50.00,
                        'options' => [
                            ['answer' => 'Operations Coordinator after quality verification', 'is_correct' => true],
                            ['answer' => 'Unassigned guest accounts', 'is_correct' => false],
                            ['answer' => 'External marketing agency', 'is_correct' => false],
                        ],
                    ],
                ],
            ],
            [
                'code' => 'TRN-IT-002',
                'title' => 'ERP Backup & Incident Response Playbook',
                'description' => 'Draft playbook covering automated database backups, disaster recovery drills, and outage communications.',
                'category' => 'IT & Security',
                'retrain_interval' => 12,
                'retrain_unit' => 'month',
                'duration_days' => 1,
                'passing_score' => 85.00,
                'status' => 'draft',
                'link_docs' => false,
                'scopes' => [
                    ['dept' => 'IT & Systems', 'pos' => 'IT Support Engineer'],
                ],
                'scenario' => null,
                'questions' => [],
            ],
            [
                'code' => 'TRN-AUD-002',
                'title' => 'Legacy Quarterly Compliance Checklist',
                'description' => 'Archived legacy checklist replaced by TRN-AUD-001.',
                'category' => 'Audit & Compliance',
                'retrain_interval' => 12,
                'retrain_unit' => 'month',
                'duration_days' => 1,
                'passing_score' => 75.00,
                'status' => 'archived',
                'link_docs' => false,
                'scopes' => [
                    ['dept' => 'Audit & Compliance', 'pos' => 'Internal Auditor'],
                ],
                'scenario' => null,
                'questions' => [],
            ],
        ];

        $scopeCount = 0;
        $assignmentCount = 0;
        $sessionCount = 0;
        $attemptCount = 0;

        foreach ($catalogDefs as $def) {
            $training = Training::updateOrCreate(
                ['code' => $def['code']],
                [
                    'title' => $def['title'],
                    'description' => $def['description'],
                    'training_category_id' => $categories[$def['category']]->id,
                    'retrain_interval' => $def['retrain_interval'],
                    'retrain_unit' => $def['retrain_unit'],
                    'duration_days' => $def['duration_days'],
                    'passing_score' => $def['passing_score'],
                    'status' => $def['status'],
                    'created_by' => $trainer->id,
                    'updated_by' => $trainer->id,
                ]
            );

            // Attach existing company documents if requested
            if (!empty($def['link_docs']) && !empty($existingDocIds)) {
                $training->companyDocuments()->syncWithoutDetaching($existingDocIds);
            }

            // Create Scopes (handle nullable office_position_id safely to avoid MySQL duplicate NULLs)
            $createdScopes = [];
            foreach ($def['scopes'] as $scopeDef) {
                $deptId = $departments[$scopeDef['dept']]->id;
                $posId = $scopeDef['pos'] ? $positions[$scopeDef['pos']]->id : null;

                if ($posId === null) {
                    $scope = TrainingScope::where('training_id', $training->id)
                        ->where('department_id', $deptId)
                        ->whereNull('office_position_id')
                        ->first();

                    if (!$scope) {
                        $scope = TrainingScope::create([
                            'training_id' => $training->id,
                            'department_id' => $deptId,
                            'office_position_id' => null,
                        ]);
                    }
                } else {
                    $scope = TrainingScope::firstOrCreate([
                        'training_id' => $training->id,
                        'department_id' => $deptId,
                        'office_position_id' => $posId,
                    ]);
                }

                $createdScopes[] = $scope;
                $scopeCount++;
            }

            // Skip tests/assignments for draft & archived trainings
            if ($def['status'] !== 'active' || !$def['scenario']) {
                continue;
            }

            // 6. Test, Questions & Options
            $test = Test::firstOrCreate(
                ['training_id' => $training->id],
                [
                    'title' => $training->title . ' Assessment',
                    'description' => 'Evaluation test for ' . $training->title,
                    'passing_score' => $training->passing_score,
                    'attempt_limit' => 1,
                    'status' => 'active',
                ]
            );

            $seededQuestions = [];
            foreach ($def['questions'] as $qIdx => $qDef) {
                $question = TestQuestion::firstOrCreate(
                    [
                        'test_id' => $test->id,
                        'question' => $qDef['question'],
                    ],
                    [
                        'training_id' => $training->id,
                        'scope' => 'catalog',
                        'question_type' => 'MULTIPLE_CHOICE',
                        'marks' => $qDef['marks'],
                        'sort_order' => $qIdx + 1,
                        'created_by' => $trainer->id,
                        'updated_by' => $trainer->id,
                    ]
                );

                $correctOption = null;
                foreach ($qDef['options'] as $oIdx => $optDef) {
                    $option = TestOption::firstOrCreate(
                        [
                            'test_question_id' => $question->id,
                            'answer' => $optDef['answer'],
                        ],
                        [
                            'is_correct' => $optDef['is_correct'],
                            'sort_order' => $oIdx + 1,
                        ]
                    );
                    if ($optDef['is_correct']) {
                        $correctOption = $option;
                    }
                }

                $seededQuestions[] = [
                    'question' => $question,
                    'correct_option' => $correctOption,
                ];
            }

            // 7. Find active users matching this training's scopes
            $scopedUsers = User::query()
                ->where('suspended', false)
                ->where(function ($q) use ($createdScopes) {
                    foreach ($createdScopes as $scope) {
                        $q->orWhere(function ($sub) use ($scope) {
                            $sub->where('department_id', $scope->department_id);
                            if (!is_null($scope->office_position_id)) {
                                $sub->where('office_position_id', $scope->office_position_id);
                            }
                        });
                    }
                })
                ->orderBy('id')
                ->get();

            if ($scopedUsers->isEmpty()) {
                continue;
            }

            $trigger = TrainingTrigger::firstOrCreate(
                [
                    'training_id' => $training->id,
                    'trigger_type' => 'MANUAL',
                    'reason' => "Sample scope-based assignment for {$training->code}",
                ],
                [
                    'status' => 'ACTIVE',
                    'created_by' => $trainer->id,
                ]
            );

            $scenario = $def['scenario'];
            $session = null;

            if (in_array($scenario, ['completed', 'in_progress', 'pending_full'], true)) {
                $sessionCode = 'SES-' . $training->code . '-01';
                $isCompletedSession = in_array($scenario, ['completed', 'in_progress'], true);
                $sessionDate = $isCompletedSession
                    ? Carbon::now()->subDays(5)
                    : Carbon::now()->addDays(3);

                $session = TrainingSession::updateOrCreate(
                    ['session_code' => $sessionCode],
                    [
                        'training_id' => $training->id,
                        'trainer_id' => $trainer->id,
                        'title' => $training->title . ' - Batch 1',
                        'scheduled_at' => $sessionDate->copy()->setTime(10, 0),
                        'start_date' => $sessionDate->toDateString(),
                        'end_date' => $sessionDate->copy()->addDays(max(0, $training->duration_days - 1))->toDateString(),
                        'duration_days' => $training->duration_days,
                        'venue' => 'HQ Training Room A',
                        'status' => $isCompletedSession ? 'COMPLETED' : 'OPEN',
                        'created_by' => $trainer->id,
                        'approved_by' => $isCompletedSession ? $trainer->id : null,
                        'approved_at' => $isCompletedSession ? $sessionDate->copy()->setTime(16, 0) : null,
                        'approval_notes' => $isCompletedSession ? 'Attendance verified for all scoped participants.' : null,
                    ]
                );
                $sessionCount++;
            }

            foreach ($scopedUsers as $uIdx => $user) {
                $assignmentType = $scenario === 'pending_test_only' ? 'TEST_ONLY' : 'FULL_TRAINING';
                $status = match ($scenario) {
                    'completed' => 'COMPLETED',
                    'in_progress' => 'IN_PROGRESS',
                    default => 'PENDING',
                };
                $dueDate = match ($scenario) {
                    'completed' => Carbon::now()->addDays(30)->toDateString(),
                    'in_progress' => Carbon::now()->addDays(14)->toDateString(),
                    'pending_test_only' => Carbon::now()->addDays(10)->toDateString(),
                    default => Carbon::now()->addDays(21)->toDateString(),
                };
                $completedAt = $scenario === 'completed' ? Carbon::now()->subDays(2) : null;

                $assignment = TrainingAssignment::updateOrCreate(
                    [
                        'training_id' => $training->id,
                        'user_id' => $user->id,
                    ],
                    [
                        'training_trigger_id' => $trigger->id,
                        'assignment_type' => $assignmentType,
                        'due_date' => $dueDate,
                        'status' => $status,
                        'completed_at' => $completedAt,
                    ]
                );
                $assignmentCount++;

                if ($session) {
                    $attended = in_array($scenario, ['completed', 'in_progress'], true);
                    TrainingSessionParticipant::updateOrCreate(
                        [
                            'training_session_id' => $session->id,
                            'training_assignment_id' => $assignment->id,
                            'user_id' => $user->id,
                        ],
                        [
                            'attendance_status' => $attended ? 'ATTENDED' : 'REGISTERED',
                            'attended_at' => $attended ? Carbon::now()->subDays(5)->setTime(10, 5) : null,
                            'notes' => $attended
                                ? 'Attended sample training session.'
                                : 'Registered for upcoming session.',
                        ]
                    );
                }

                if ($scenario === 'completed') {
                    $attempt = TestAttempt::firstOrCreate(
                        [
                            'test_id' => $test->id,
                            'user_id' => $user->id,
                            'training_assignment_id' => $assignment->id,
                            'attempt_number' => 1,
                        ],
                        [
                            'training_session_id' => $session?->id,
                            'started_at' => Carbon::now()->subDays(2)->setTime(14, 0),
                            'submitted_at' => Carbon::now()->subDays(2)->setTime(14, 20),
                            'score' => 100.00,
                            'max_score' => 100.00,
                            'percentage' => 100.00,
                            'result' => 'PASSED',
                        ]
                    );

                    foreach ($seededQuestions as $sq) {
                        if ($sq['question'] && $sq['correct_option']) {
                            TestAnswer::firstOrCreate(
                                [
                                    'test_attempt_id' => $attempt->id,
                                    'test_question_id' => $sq['question']->id,
                                ],
                                [
                                    'selected_option_id' => $sq['correct_option']->id,
                                    'is_correct' => true,
                                    'marks_obtained' => $sq['question']->marks,
                                ]
                            );
                        }
                    }

                    $attemptCount++;
                }
            }
        }

        $this->command?->info(
            "Seeded Training Catalog sample data: " .
            count($positions) . " office positions, " .
            count($categories) . " categories, " .
            count($catalogDefs) . " trainings, " .
            "{$scopeCount} scopes, " .
            "{$assignmentCount} scoped assignments, " .
            "{$sessionCount} sessions, " .
            "{$attemptCount} completed test attempts."
        );
    }
}

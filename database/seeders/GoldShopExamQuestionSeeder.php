<?php

namespace Database\Seeders;

use App\Models\CompanyDocument;
use App\Models\CompanyDocumentType;
use App\Models\Department;
use App\Models\OfficePosition;
use App\Models\Training\Test;
use App\Models\Training\TestOption;
use App\Models\Training\TestQuestion;
use App\Models\Training\TestSection;
use App\Models\Training\Training;
use App\Models\Training\TrainingCategory;
use App\Models\Training\TrainingScope;
use App\Models\User;
use Illuminate\Database\Seeder;
use Illuminate\Support\Str;

class GoldShopExamQuestionSeeder extends Seeder
{
    public function run(): void
    {
        $dept = Department::firstOrCreate(['name' => 'Store Operations']);
        $pos = OfficePosition::firstOrCreate(
            ['name' => 'Sales Executive'],
            ['description' => 'Assists showroom customers and processes retail orders.']
        );
        $category = TrainingCategory::firstOrCreate(
            ['name' => 'Customer Service & Sales'],
            ['description' => 'Customer consultation, showroom standards, and dispute resolution.']
        );
        $docType = CompanyDocumentType::query()->orderBy('id')->first()
            ?? CompanyDocumentType::create(['name' => 'SOP']);

        $owner = User::where('email', 'pos@nexgen.com')->first()
            ?? User::where('suspended', false)->orderBy('id')->first();

        $graderIds = User::where('suspended', false)
            ->whereIn('email', ['pos@nexgen.com', 'admin@shwetatar.com'])
            ->pluck('id')
            ->all();
        if (empty($graderIds) && $owner) {
            $graderIds = [$owner->id];
        }

        // 1. Reference Company Document
        $docTitle = 'ရွှေဆိုင်အရောင်းဝန်ထမ်း ၇ ရက်တာ Training လက်စွဲနှင့် SOP';
        $doc = CompanyDocument::updateOrCreate(
            ['title' => $docTitle],
            [
                'uuid' => CompanyDocument::where('title', $docTitle)->value('uuid') ?: (string) Str::uuid(),
                'description' => 'ရွှေရည်အမျိုးအစား၊ လက်တွေ့တွက်ချက်မှု စည်းမျဉ်းများနှင့် ဆိုင်တွင်းလုံခြုံရေး SOP',
                'company_document_type_id' => $docType->id,
                'department_id' => $dept->id,
                'owner_id' => $owner?->id,
                'source_type' => 'editor',
                'status' => 'approved',
                'visibility' => 'company',
                'body' => '<h1>ရွှေဆိုင်အရောင်းဝန်ထမ်း ၇ ရက်တာ Training လက်စွဲနှင့် SOP</h1>'
                    . '<h2>အပိုင်း (၁) - ရွှေရည်အမျိုးအစားနှင့် အခေါ်အဝေါ်များ</h2>'
                    . '<p>၁၆ ပဲရည် (မီလ္လာရွှေ/အခေါက်ရွှေ)၊ ၁၅ ပဲရည် (ပဲစပ်ရည်)၊ ဒင်္ဂါးရွှေရည် (၁၂ ရွေးစပ်)၊ ၆၄ ရွေး = ၈ ပဲ၊ ၁ ပဲ = 1.02g (စနစ်သစ် gram ချိန်)။</p>'
                    . '<h2>အပိုင်း (၂) - လက်တွေ့ တွက်ချက်မှု စည်းမျဉ်းများ</h2>'
                    . '<p>ရွှေပေါက်ဈေးတွက်ချက်ခြင်း၊ ကျပ်သားဖွဲ့ခြင်း၊ အလျော့တွက်၊ ပြန်လဲ/ပြန်သွင်းနှင့် အပေါင်တန်ဖိုး/အတိုးနှုန်း တွက်ချက်မှုများ။</p>'
                    . '<h2>အပိုင်း (၃) - ဆိုင်တွင်း လုပ်ထုံးလုပ်နည်းနှင့် လုံခြုံရေး SOP</h2>'
                    . '<p>မှန်ဘီရိုမှ ရွှေထည်ထုတ်ပြခြင်း၊ ဗန်းထဲပြန်မထည့်မီ စစ်ဆေးရမည့် အချက်များ၊ အရောင်းဘောင်ချာဖွင့်ခြင်းနှင့် ပစ္စည်းကွာဟမှု တင်ပြခြင်း SOP။</p>',
                'content_text' => 'ရွှေဆိုင်အရောင်းဝန်ထမ်း ၇ ရက်တာ Training လက်စွဲနှင့် SOP — ရွှေရည်အမျိုးအစား၊ လက်တွေ့တွက်ချက်မှု၊ ဆိုင်တွင်း လုပ်ထုံးလုပ်နည်းနှင့် လုံခြုံရေး SOP',
                'created_by' => $owner?->id,
                'updated_by' => $owner?->id,
            ]
        );

        // 2. Training Catalog (TRN-SLS-001)
        $training = Training::updateOrCreate(
            ['code' => 'TRN-SLS-001'],
            [
                'title' => 'ရွှေဆိုင်အရောင်းဝန်ထမ်း ၇ ရက်တာ Training',
                'description' => 'ရွှေရည်အမျိုးအစားနှင့် အခေါ်အဝေါ်၊ လက်တွေ့တွက်ချက်မှုနှင့် ဆိုင်တွင်း လုပ်ထုံးလုပ်နည်း/လုံခြုံရေး SOP',
                'training_category_id' => $category->id,
                'retrain_interval' => 12,
                'retrain_unit' => 'month',
                'duration_days' => 7,
                'passing_score' => 70.00,
                'status' => 'active',
                'created_by' => $owner?->id,
                'updated_by' => $owner?->id,
            ]
        );

        TrainingScope::firstOrCreate([
            'training_id' => $training->id,
            'department_id' => $dept->id,
            'office_position_id' => $pos->id,
        ]);

        $training->companyDocuments()->syncWithoutDetaching([$doc->id]);
        if (!empty($graderIds)) {
            $training->graders()->syncWithoutDetaching($graderIds);
        }

        // 3. Test Assessment (45 minutes, 100 marks)
        $testTitle = 'ရွှေဆိုင်အရောင်းဝန်ထမ်း ၇ ရက်တာ Training အပြီး စစ်ဆေးရေးမေးခွန်းလွှာ';
        $test = Test::updateOrCreate(
            ['training_id' => $training->id, 'title' => $testTitle],
            [
                'description' => 'ခွင့်ပြုချိန် ၄၅ မိနစ် · စုစုပေါင်းရမှတ် ၁၀၀ မှတ် (အပိုင်း ၁ - ၁၀ မှတ်၊ အပိုင်း ၂ - ၅၀ မှတ်၊ အပိုင်း ၃ - ၄၀ မှတ်)',
                'passing_score' => 70.00,
                'attempt_limit' => 1,
                'time_limit_minutes' => 45,
                'status' => 'active',
            ]
        );

        // 4. Exam Sections (3 Parts)
        $sectionDefs = [
            1 => [
                'ref' => 'အပိုင်း (၁)',
                'title' => 'အပိုင်း (၁) - ရွှေရည်အမျိုးအစားနှင့် အခေါ်အဝေါ်ဆိုင်ရာ မေးခွန်းများ',
                'description' => '၁၀ မှတ်',
            ],
            2 => [
                'ref' => 'အပိုင်း (၂)',
                'title' => 'အပိုင်း (၂) - လက်တွေ့ တွက်ချက်မှု စစ်ဆေးခြင်း',
                'description' => '၅၀ မှတ်',
            ],
            3 => [
                'ref' => 'အပိုင်း (၃)',
                'title' => 'အပိုင်း (၃) - ဆိုင်တွင်း လုပ်ထုံးလုပ်နည်းနှင့် လုံခြုံရေး SOP',
                'description' => '၄၀ မှတ်',
            ],
        ];

        $sections = [];
        foreach ($sectionDefs as $order => $def) {
            $sections[$order] = TestSection::updateOrCreate(
                ['test_id' => $test->id, 'title' => $def['title']],
                [
                    'description' => $def['description'],
                    'sort_order' => $order,
                ]
            );
        }

        // 5. All 19 PDF Questions (Document-scoped, owned by $doc)
        $questions = [
            // ── Part 1 (5 × 2 = 10 pts) ──
            [
                'section' => 1,
                'type' => 'MULTIPLE_CHOICE',
                'marks' => 2.0,
                'question' => '၁၆ ပဲရည် (အခေါက်ရွှေ) ကို မြန်မာရွှေအခေါ်အဝေါ်အရ အောက်ပါတို့အနက် မည်သို့ခေါ်ဆိုသနည်း။',
                'options' => [
                    ['answer' => '(က) ပုပိုက်ရွှေ', 'is_correct' => false],
                    ['answer' => '(ခ) မိုးကြိုးရွှေ', 'is_correct' => false],
                    ['answer' => '(ဂ) မီလ္လာရွှေ', 'is_correct' => true],
                ],
            ],
            [
                'section' => 1,
                'type' => 'MULTIPLE_CHOICE',
                'marks' => 2.0,
                'question' => '၁၅ ပဲရည်ကို မြန်မာရွှေအခေါ်အဝေါ်အရ အောက်ပါတို့အနက် မည်သို့ခေါ်ဆိုသနည်း။',
                'options' => [
                    ['answer' => '(က) ပဲစပ်ရည်', 'is_correct' => true],
                    ['answer' => '(ခ) မူးစပ်ရည်', 'is_correct' => false],
                    ['answer' => '(ဂ) ၁၄ ပဲ ၂ ပြားရည်', 'is_correct' => false],
                ],
            ],
            [
                'section' => 1,
                'type' => 'MULTIPLE_CHOICE',
                'marks' => 2.0,
                'question' => 'ဒင်္ဂါးရွှေရည်ကို မြန်မာရွှေအခေါ်အဝေါ်အရ အောက်ပါတို့အနက် မည်သို့ခေါ်ဆိုသနည်း။',
                'options' => [
                    ['answer' => '(က) ၈ ရွေးစပ်', 'is_correct' => false],
                    ['answer' => '(ခ) ၁၂ ရွေးစပ်', 'is_correct' => true],
                    ['answer' => '(ဂ) ၁၄ ရွေးစပ်', 'is_correct' => false],
                ],
            ],
            [
                'section' => 1,
                'type' => 'MULTIPLE_CHOICE',
                'marks' => 2.0,
                'question' => '၆၄ ရွေးသည် ရွှေချိန်မည်မျှဖြင့် ညီမျှသနည်း။',
                'options' => [
                    ['answer' => '(က) ၅ ပဲ', 'is_correct' => false],
                    ['answer' => '(ခ) ၁၀ ပဲ', 'is_correct' => false],
                    ['answer' => '(ဂ) ၈ ပဲ', 'is_correct' => true],
                ],
            ],
            [
                'section' => 1,
                'type' => 'MULTIPLE_CHOICE',
                'marks' => 2.0,
                'question' => '၁ ပဲကို စနစ်သစ် gram ချိန်ဖြင့် တွက်ချက်ပါက မည်မျှဖြစ်သနည်း။',
                'options' => [
                    ['answer' => '(က) 1.02g', 'is_correct' => true],
                    ['answer' => '(ခ) 1.04g', 'is_correct' => false],
                    ['answer' => '(ဂ) 1.06g', 'is_correct' => false],
                ],
            ],

            // ── Part 2 (10 × 5 = 50 pts) ──
            [
                'section' => 2,
                'type' => 'FILL_IN_BLANKS',
                'marks' => 5.0,
                'question' => 'ရွှေရည်အမျိုးအစားအလိုက် ရွှေပေါက်ဈေးတွက်ချက်ပေးပါရန်။ (မှတ်ချက် - သတ်မှတ်ရွှေဈေးနှုန်း 7,150,000 ဖြင့် အစားထိုးတွက်ချက်ပါ။ တွက်ချက်ပုံ အဆင့်ဆင့်ကို Formula ရေးပြရမည်)',
                'answer_config' => [
                    'blanks' => [
                        ['key' => 'p16_price', 'label' => 'ယနေ့ ၁၆ ပဲရည် ဈေးနှုန်း', 'input_type' => 'number', 'unit' => 'ကျပ်', 'expected_answer' => '7150000'],
                        ['key' => 'p15_price', 'label' => '၁၅ ပဲရည် ဈေးနှုန်း', 'input_type' => 'number', 'unit' => 'ကျပ်', 'expected_answer' => ''],
                        ['key' => 'dingar_price', 'label' => 'ဒင်္ဂါးရွှေရည် ဈေးနှုန်း', 'input_type' => 'number', 'unit' => 'ကျပ်', 'expected_answer' => ''],
                    ],
                    'require_working' => true,
                    'auto_grade' => false,
                    'case_sensitive' => false,
                ],
                'reference_answer' => '၁၆ ပဲရည် = 7,150,000 ကျပ်။ ၁၅ ပဲရည်နှင့် ဒင်္ဂါးရွှေရည်ကို ဆိုင်သတ်မှတ် Formula အတိုင်း အဆင့်ဆင့် တွက်ချက်ပြထားခြင်း ရှိ/မရှိ စစ်ဆေးပါ။',
                'requires_manual_grading' => true,
            ],
            [
                'section' => 2,
                'type' => 'MULTIPLE_CHOICE',
                'marks' => 5.0,
                'question' => 'ရွှေအလေးချိန် ၆ ပဲ ၄ ရွေး ကို ကျပ်သားဖွဲ့လျှင် ဒသမကိန်းဖြင့် မည်မျှရမည်နည်း။',
                'options' => [
                    ['answer' => '(က) ၀.၄၀၆၂၅ ကျပ်', 'is_correct' => true],
                    ['answer' => '(ခ) ၁.၁၂၆၃၅ ကျပ်', 'is_correct' => false],
                    ['answer' => '(ဂ) ၁.၂၆၈၉၅ ကျပ်', 'is_correct' => false],
                ],
            ],
            [
                'section' => 2,
                'type' => 'MULTIPLE_CHOICE',
                'marks' => 5.0,
                'question' => 'ဝယ်သူက အလေးချိန် ၃ ပဲ ၂ ရွေး ရှိသော ၁၅ ပဲရည် လက်စွပ်တစ်ကွင်းကို ဝယ်ယူပါသည်။ အလျော့တွက် ၃ ရွေး ကျသင့်ပါက စုစုပေါင်း ကျသင့်ငွေ မည်မျှဖြစ်မည်နည်း။',
                'options' => [
                    ['answer' => '(က) ၁၃၇၅၅၀၀ ကျပ်', 'is_correct' => false],
                    ['answer' => '(ခ) ၁၅၂၄၇၀၀ ကျပ်', 'is_correct' => true],
                    ['answer' => '(ဂ) ၁၂၇၄၅၀၀ ကျပ်', 'is_correct' => false],
                ],
            ],
            [
                'section' => 2,
                'type' => 'MULTIPLE_CHOICE',
                'marks' => 5.0,
                'question' => 'ဝယ်သူက အလေးချိန် ၃ ပဲ ၂ ရွေး ရှိသော ၁၅ ပဲရည် လက်စွပ်တစ်ကွင်းကို ဝယ်ယူပါသည်။ အလျော့တွက် ၃ ရွေး ကျသင့်ပါက စုစုပေါင်း ကျသင့်ငွေ မည်မျှဖြစ်မည်နည်း။ (gram ဖြင့်တွက်ပေးရန် point 0.223)',
                'options' => [
                    ['answer' => '(က) 1865100 ကျပ်', 'is_correct' => false],
                    ['answer' => '(ခ) 1975500 ကျပ်', 'is_correct' => false],
                    ['answer' => '(ဂ) 1847500 ကျပ်', 'is_correct' => true],
                ],
            ],
            [
                'section' => 2,
                'type' => 'FILL_IN_BLANKS',
                'marks' => 5.0,
                'question' => 'ဝယ်သူသည် ဆိုင်မှဝယ်ထားသော အလေးချိန် ၄ ပဲ ရှိသည့် ၁၆ ပဲရည် ဆွဲကြိုးဟောင်းကို ပြန်လာလဲပါသည်။ (အလျော့ ၃ ရွေး၊ အထည်မပျက်စီး ဆိုင်၏ ပြန်သွင်း/အလဲအထပ် စည်းကမ်းအတိုင်း ဖြတ်တောက်ပြီး ကျသင့်မည့် တန်ဖိုးကို တွက်ပြပါ)',
                'answer_config' => [
                    'blanks' => [
                        ['key' => 'exchange_value', 'label' => 'အထည် ပြန်လဲတန်ဖိုး', 'input_type' => 'number', 'unit' => 'ကျပ်', 'expected_answer' => ''],
                        ['key' => 'buyback_value', 'label' => 'အထည် ပြန်သွင်းတန်ဖိုး', 'input_type' => 'number', 'unit' => 'ကျပ်', 'expected_answer' => ''],
                    ],
                    'require_working' => true,
                    'auto_grade' => false,
                    'case_sensitive' => false,
                ],
                'reference_answer' => 'ဆိုင်၏ ပြန်သွင်း/အလဲအထပ် စည်းကမ်းအတိုင်း ဖြတ်တောက်မှုနှင့် တွက်ချက်ပုံအဆင့်ဆင့် မှန်ကန်မှုကို စစ်ဆေးပါ။',
                'requires_manual_grading' => true,
            ],
            [
                'section' => 2,
                'type' => 'LONG_ANSWER',
                'marks' => 5.0,
                'question' => 'မောင်ကျော်ထွန်းသည် ၁၉.၅.၂၀၂၆ တွင် ၁၈ ကာရတ်ဆွဲကြိုးတစ်ကုံးအား ၃,၁၇၅,၀၀၀ ဖြင့် ဝယ်ယူထားပြီး ၂၁.၅.၂၀၂၆ တွင် ၁,၀၇၅,၀၀၀ ဆွဲကြိုးဖြင့် လာရောက်လဲလှယ်ပါက ကာစတမ်မာ ပြန်ရမည့်ငွေပမာဏမှာ မည်မျှနည်း။ ထို့နောက် ၂၂.၅.၂၀၂၆ တွင် လာရောက်လဲလှယ်ပါက မည်မျှရမည်နည်း။ (တွက်ချက်ပုံအဆင့်ဆင့်ကို ရေးပေးပါရန်။)',
                'answer_config' => ['placeholder' => '၂၁.၅.၂၀၂၆ နှင့် ၂၂.၅.၂၀၂၆ အတွက် တွက်ချက်ပုံအဆင့်ဆင့်ကို ရေးပါ...'],
                'reference_answer' => '၁၈ ကာရတ် လဲလှယ်ရက်အလိုက် (၂ ရက်အတွင်း နှင့် ၃ ရက်အကြာ) ရာခိုင်နှုန်းဖြတ်တောက်မှုနှင့် ပြန်ရမည့်ငွေပမာဏကို စစ်ဆေးပါ။',
                'requires_manual_grading' => true,
            ],
            [
                'section' => 2,
                'type' => 'LONG_ANSWER',
                'marks' => 5.0,
                'question' => 'မခင်မြသည် ၁၃.၈.၂၀၂၆ တွင် ရာခိုင်နှုန်းကောင်တာထဲမှ ရွှေလက်စွပ်တစ်ကွင်းအား ၅၈၀,၀၀၀ ကျပ်ဖြင့် ဝယ်ယူထားပြီး ၁၃.၉.၂၀၂၆ တွင် အထည်မပျက်စီးဘဲ ၃၀၀,၀၀၀ တန်လက်စွပ်ဖြင့် ပြန်လဲလှယ်ရာ ကာစတမ်မာ ပြန်ရမည့်ငွေပမာဏမှာ မည်မျှဖြစ်သနည်း။',
                'answer_config' => ['placeholder' => 'တွက်ချက်ပုံအဆင့်ဆင့်နှင့် ပြန်ရမည့်ငွေပမာဏကို ရေးပါ...'],
                'reference_answer' => 'ရာခိုင်နှုန်းကောင်တာ အထည်မပျက်စီး ပြန်လဲလှယ်မှု (၁ လအကြာ) စည်းမျဉ်းအတိုင်း တွက်ချက်မှုမှန်ကန်ခြင်း ရှိ/မရှိ စစ်ဆေးပါ။',
                'requires_manual_grading' => true,
            ],
            [
                'section' => 2,
                'type' => 'LONG_ANSWER',
                'marks' => 5.0,
                'question' => 'ဒေါ်ခင်မြသည် ၁၉.၈.၂၀၂၆ တွင် ရွှေလက်ကောက် ၅ ကွင်းအား ၁၇,၃၄၈,၅၀၀ ကျပ်ဖြင့် အပေါင်ထားခဲ့ပြီး ၂၅.၁၀.၂၀၂၆ တွင် လာရောက်ရွေးပါက တိုးရင်းပေါင်း မည်မျှ ကျသင့်မည်နည်း။',
                'answer_config' => ['placeholder' => 'ရက်/လ ရေတွက်ပုံ၊ အတိုးတွက်ချက်ပုံနှင့် တိုးရင်းပေါင်းကို ရေးပါ...'],
                'reference_answer' => '၁၉.၈.၂၀၂၆ မှ ၂၅.၁၀.၂၀၂၆ အထိ အပေါင်ကာလ ရေတွက်မှု၊ အတိုးနှုန်းနှင့် စုစုပေါင်းတိုးရင်းပေါင်း မှန်ကန်မှုကို စစ်ဆေးပါ။',
                'requires_manual_grading' => true,
            ],
            [
                'section' => 2,
                'type' => 'FILL_IN_BLANKS',
                'marks' => 5.0,
                'question' => 'ဦးတိုးကျော်သည် ရွှေတံတားမှ ဝယ်ယူထားသော ၃ ပဲ ၄ ရွေး ၁၅ ပဲရည် လက်ကောက်တစ်ကွင်းအား မီးလင်းပေါက်ဈေး ၇,၁၅၀,၀၀၀ တွင် အပေါင်လာရောက်ထားရာ ကာစတမ်မာရမည့် ငွေပမာဏ၊ အတိုးနှုန်း၊ အာမခံကာလ မှာ မည်မျှဖြစ်သနည်း။',
                'answer_config' => [
                    'blanks' => [
                        ['key' => 'loan_amount', 'label' => 'ကာစတမ်မာရမည့် ငွေပမာဏ', 'input_type' => 'number', 'unit' => 'ကျပ်', 'expected_answer' => ''],
                        ['key' => 'interest_rate', 'label' => 'အတိုးနှုန်း', 'input_type' => 'text', 'unit' => '%', 'expected_answer' => ''],
                        ['key' => 'warranty_period', 'label' => 'အာမခံကာလ', 'input_type' => 'text', 'unit' => '', 'expected_answer' => ''],
                    ],
                    'require_working' => true,
                    'auto_grade' => false,
                    'case_sensitive' => false,
                ],
                'reference_answer' => 'ရွှေတံတားမှ ဝယ်ယူထားသော အထည်အပေါင်နှံမှုအတွက် အပေါင်တန်ဖိုးတွက်ချက်ပုံ၊ အတိုးနှုန်းနှင့် အာမခံကာလကို စစ်ဆေးပါ။',
                'requires_manual_grading' => true,
            ],
            [
                'section' => 2,
                'type' => 'FILL_IN_BLANKS',
                'marks' => 5.0,
                'question' => 'ကိုနေကျော်သည် ဝိန့်စိန်မှ ရွှေဆွဲကြိုးတစ်ကုံးအား လာရောက်ပေါင်နှံရာ ပြန်သွင်းငွေပမာဏမှ ရာခိုင်နှုန်းမည်မျှ နှုတ်ရမည်နည်း။ အတိုးနှုန်းနှင့် အာမခံကာလကို ဖော်ပြပေးပါ။',
                'answer_config' => [
                    'blanks' => [
                        ['key' => 'deduction_pct', 'label' => 'ပြန်သွင်းငွေမှ နှုတ်ရမည့် ရာခိုင်နှုန်း', 'input_type' => 'text', 'unit' => '%', 'expected_answer' => ''],
                        ['key' => 'interest_rate', 'label' => 'အတိုးနှုန်း', 'input_type' => 'text', 'unit' => '%', 'expected_answer' => ''],
                        ['key' => 'warranty_period', 'label' => 'အာမခံကာလ', 'input_type' => 'text', 'unit' => '', 'expected_answer' => ''],
                    ],
                    'require_working' => true,
                    'auto_grade' => false,
                    'case_sensitive' => false,
                ],
                'reference_answer' => 'အခြားဆိုင် (ဝိန့်စိန်) မှ အထည်အပေါင်နှံမှုအတွက် နှုတ်ရမည့် ရာခိုင်နှုန်း၊ အတိုးနှုန်းနှင့် အာမခံကာလကို စစ်ဆေးပါ။',
                'requires_manual_grading' => true,
            ],

            // ── Part 3 (4 × 10 = 40 pts) ──
            [
                'section' => 3,
                'type' => 'LONG_ANSWER',
                'marks' => 10.0,
                'question' => 'မှန်ဘီရိုထဲမှ ရွှေထည်ကို ဝယ်သူဆီ ထုတ်ပြသည့်အခါ လိုက်နာရမည့် အဆင့်ဆင့် (SOP) နှင့် တစ်ကြိမ်လျှင် အများဆုံး ထုတ်ပြခွင့်ရှိသော အရေအတွက်ကို ရေးပါ။',
                'answer_config' => ['placeholder' => 'မှန်ဘီရိုမှ ထုတ်ပြသည့် SOP အဆင့်ဆင့်နှင့် အများဆုံးထုတ်ပြခွင့် အရေအတွက်ကို ရေးပါ...'],
                'reference_answer' => 'မှန်ဘီရိုသော့ဖွင့်/ပိတ်စည်းကမ်း၊ ဗန်းအသုံးပြုပုံ၊ စောင့်ကြည့်မှု SOP အဆင့်ဆင့်နှင့် တစ်ကြိမ်လျှင် အများဆုံးထုတ်ပြခွင့် အရေအတွက် မှန်ကန်စွာ ဖော်ပြခြင်းကို စစ်ဆေးပါ။',
                'requires_manual_grading' => true,
            ],
            [
                'section' => 3,
                'type' => 'FILL_IN_BLANKS',
                'marks' => 10.0,
                'question' => 'ဝယ်သူကြည့်ပြီး ပြန်ပေးသော ရွှေထည်ကို ဗန်းထဲပြန်မထည့်မီ မဖြစ်မနေ စစ်ဆေးရမည့် အချက် ၄ ချက်ကို ရေးပါ။',
                'answer_config' => [
                    'blanks' => [
                        ['key' => 'check_1', 'label' => '(၁)', 'input_type' => 'text', 'unit' => '', 'expected_answer' => ''],
                        ['key' => 'check_2', 'label' => '(၂)', 'input_type' => 'text', 'unit' => '', 'expected_answer' => ''],
                        ['key' => 'check_3', 'label' => '(၃)', 'input_type' => 'text', 'unit' => '', 'expected_answer' => ''],
                        ['key' => 'check_4', 'label' => '(၄)', 'input_type' => 'text', 'unit' => '', 'expected_answer' => ''],
                    ],
                    'require_working' => false,
                    'auto_grade' => false,
                    'case_sensitive' => false,
                ],
                'reference_answer' => 'အရေအတွက်၊ အထည်အပျက်အစီး/ချို့ယွင်းချက်၊ ကျောက်/တံဆိပ်/အလေးချိန်နှင့် ဘားကုဒ်တဂ် တိုက်ဆိုင်စစ်ဆေးခြင်း စသည့် အချက် ၄ ချက်ကို အမှတ်ခွဲပေးပါ (၁ ချက် ၂.၅ မှတ်)။',
                'requires_manual_grading' => true,
            ],
            [
                'section' => 3,
                'type' => 'FILL_IN_BLANKS',
                'marks' => 10.0,
                'question' => 'အရောင်းဘောင်ချာတစ်စောင် ဖွင့်တိုင်း မဖြစ်မနေ ရေးသွင်းရမည့် အချက်အလက် ၅ ခုကို ဖော်ပြပါ။',
                'answer_config' => [
                    'blanks' => [
                        ['key' => 'inv_1', 'label' => '(၁)', 'input_type' => 'text', 'unit' => '', 'expected_answer' => ''],
                        ['key' => 'inv_2', 'label' => '(၂)', 'input_type' => 'text', 'unit' => '', 'expected_answer' => ''],
                        ['key' => 'inv_3', 'label' => '(၃)', 'input_type' => 'text', 'unit' => '', 'expected_answer' => ''],
                        ['key' => 'inv_4', 'label' => '(၄)', 'input_type' => 'text', 'unit' => '', 'expected_answer' => ''],
                        ['key' => 'inv_5', 'label' => '(၅)', 'input_type' => 'text', 'unit' => '', 'expected_answer' => ''],
                    ],
                    'require_working' => false,
                    'auto_grade' => false,
                    'case_sensitive' => false,
                ],
                'reference_answer' => 'ဝယ်သူအမည်/ဖုန်းနံပါတ်၊ ရက်စွဲ၊ ပစ္စည်းအမျိုးအစား/ရွှေရည်၊ အလေးချိန်/အလျော့တွက်/လက်ခ၊ စုစုပေါင်းကျသင့်ငွေ/အရောင်းဝန်ထမ်းလက်မှတ် စသည့် အချက် ၅ ခု (၁ ချက် ၂ မှတ်)။',
                'requires_manual_grading' => true,
            ],
            [
                'section' => 3,
                'type' => 'LONG_ANSWER',
                'marks' => 10.0,
                'question' => 'ပစ္စည်းတစ်ခုခု ပျောက်ဆုံးနေခြင်း သို့မဟုတ် အရေအတွက် ကွာဟနေခြင်းကို သတိထားမိပါက ပထမဆုံး မည်သို့ လုပ်ဆောင်ရမည်နည်း။',
                'answer_config' => ['placeholder' => 'ပစ္စည်းပျောက်ဆုံး/ကွာဟမှု သတိထားမိပါက ပထမဆုံးလုပ်ဆောင်ရမည့် အဆင့်ဆင့်ကို ရေးပါ...'],
                'reference_answer' => 'ချက်ချင်းလုပ်ငန်းရပ်တန့်၍ မည်သူမျှမထွက်ခွာစေရန် အသိပေးခြင်း၊ ဆိုင်မန်နေဂျာ/တာဝန်ခံထံ ချက်ချင်းတင်ပြခြင်း၊ မျက်မြင်သက်သေဖြင့် ပြန်လည်ရေတွက်ခြင်းနှင့် CCTV/မှတ်တမ်းစစ်ဆေးခြင်း SOP ကို စစ်ဆေးပါ။',
                'requires_manual_grading' => true,
            ],
        ];

        $pivotSync = [];
        foreach ($questions as $idx => $qDef) {
            $sortOrder = $idx + 1;
            $section = $sections[$qDef['section']];
            $sectionRef = $sectionDefs[$qDef['section']]['ref'];
            $isObjective = in_array($qDef['type'], TestQuestion::OBJECTIVE_TYPES, true);

            $q = TestQuestion::updateOrCreate(
                [
                    'company_document_id' => $doc->id,
                    'question' => $qDef['question'],
                ],
                [
                    'test_id' => null,
                    'training_id' => null,
                    'scope' => 'document',
                    'document_section_reference' => $sectionRef,
                    'question_type' => $qDef['type'],
                    'answer_config' => $isObjective ? null : ($qDef['answer_config'] ?? null),
                    'reference_answer' => $isObjective ? null : ($qDef['reference_answer'] ?? null),
                    'requires_manual_grading' => $isObjective ? false : (bool) ($qDef['requires_manual_grading'] ?? true),
                    'marks' => $qDef['marks'],
                    'sort_order' => $sortOrder,
                    'created_by' => $owner?->id,
                    'updated_by' => $owner?->id,
                ]
            );

            if ($isObjective) {
                $keptOptionIds = [];
                foreach ($qDef['options'] as $oIdx => $optDef) {
                    $opt = TestOption::updateOrCreate(
                        [
                            'test_question_id' => $q->id,
                            'answer' => $optDef['answer'],
                        ],
                        [
                            'is_correct' => (bool) $optDef['is_correct'],
                            'sort_order' => $oIdx + 1,
                        ]
                    );
                    $keptOptionIds[] = $opt->id;
                }
                TestOption::where('test_question_id', $q->id)->whereNotIn('id', $keptOptionIds)->delete();
            } else {
                TestOption::where('test_question_id', $q->id)->delete();
            }

            $pivotSync[$q->id] = [
                'marks' => $qDef['marks'],
                'sort_order' => $sortOrder,
                'is_mandatory' => true,
                'test_section_id' => $section->id,
            ];
        }

        $test->questions()->sync($pivotSync);

        $this->command?->info(
            "Seeded Gold Shop Exam: {$training->code} | Document ID {$doc->id} | 3 sections | " . count($pivotSync) . ' questions (100 marks).'
        );
    }
}

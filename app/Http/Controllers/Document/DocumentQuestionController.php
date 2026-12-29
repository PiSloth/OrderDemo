<?php

namespace App\Http\Controllers\Document;

use App\Http\Controllers\Controller;
use App\Models\CompanyDocument;
use App\Models\Training\TestQuestion;
use App\Services\Training\QuestionPersistenceService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;

class DocumentQuestionController extends Controller
{
    /**
     * Get all test questions associated with a document.
     */
    public function index(Request $request, CompanyDocument $document): JsonResponse
    {
        abort_unless($request->user()->can('test-question.view'), 403, 'Unauthorized to view test questions.');

        $questions = $document->questions()
            ->with(['options', 'creator:id,name', 'updater:id,name'])
            ->orderBy('sort_order')
            ->get();

        return response()->json([
            'document_id' => $document->id,
            'title' => $document->title,
            'questions' => $questions,
        ]);
    }

    /**
     * Store a single question for this document.
     */
    public function store(
        Request $request,
        CompanyDocument $document,
        QuestionPersistenceService $questionService
    ): RedirectResponse|JsonResponse {
        abort_unless($request->user()->can('test-question.create'), 403, 'Unauthorized to create test questions.');

        $validated = $request->validate($questionService->validationRules(''));

        $semanticError = $questionService->validateSemanticRules([$validated]);
        if ($semanticError !== null) {
            if ($request->wantsJson()) {
                return response()->json(['message' => $semanticError], 422);
            }
            return back()->withErrors(['options' => $semanticError]);
        }

        $maxOrder = (int) $document->questions()->max('sort_order');
        $question = $questionService->upsertQuestion(
            $validated,
            $request->user(),
            [
                'company_document_id' => $document->id,
                'scope' => 'document',
            ],
            $maxOrder + 1
        )->load('options');

        if ($request->wantsJson()) {
            return response()->json([
                'message' => 'Question created successfully.',
                'question' => $question,
            ], 201);
        }

        return back()->with('message', 'Assessment question created successfully.');
    }

    /**
     * Update an existing test question.
     */
    public function update(
        Request $request,
        TestQuestion $question,
        QuestionPersistenceService $questionService
    ): RedirectResponse|JsonResponse {
        abort_unless($request->user()->can('test-question.update'), 403, 'Unauthorized to update test questions.');

        $validated = $request->validate($questionService->validationRules(''));

        $semanticError = $questionService->validateSemanticRules([$validated]);
        if ($semanticError !== null) {
            if ($request->wantsJson()) {
                return response()->json(['message' => $semanticError], 422);
            }
            return back()->withErrors(['options' => $semanticError]);
        }

        $question = $questionService->upsertQuestion(
            $validated,
            $request->user(),
            [],
            (int) ($question->sort_order ?: 1),
            $question
        );

        if ($request->wantsJson()) {
            return response()->json([
                'message' => 'Question updated successfully.',
                'question' => $question->fresh(['options']),
            ]);
        }

        return back()->with('message', 'Assessment question updated successfully.');
    }

    /**
     * Delete a question.
     */
    public function destroy(Request $request, TestQuestion $question): RedirectResponse|JsonResponse
    {
        abort_unless($request->user()->can('test-question.delete'), 403, 'Unauthorized to delete test questions.');

        $question->delete();

        if ($request->wantsJson()) {
            return response()->json(['message' => 'Question deleted successfully.']);
        }

        return back()->with('message', 'Assessment question deleted successfully.');
    }

    /**
     * Bulk save / sync all questions analyzed for a document.
     */
    public function sync(
        Request $request,
        CompanyDocument $document,
        QuestionPersistenceService $questionService
    ): RedirectResponse|JsonResponse {
        abort_unless(
            $request->user()->can('test-question.create') || $request->user()->can('test-question.update'),
            403,
            'Unauthorized to modify test questions.'
        );

        $validated = $request->validate(array_merge([
            'questions' => ['present', 'array'],
        ], $questionService->validationRules('questions.*.')));

        $semanticError = $questionService->validateSemanticRules($validated['questions']);
        if ($semanticError !== null) {
            if ($request->wantsJson()) {
                return response()->json(['message' => $semanticError], 422);
            }
            return back()->withErrors(['questions' => $semanticError]);
        }

        $questions = $questionService->syncDocumentQuestions($document, $validated['questions'], $request->user());

        if ($request->wantsJson()) {
            return response()->json([
                'message' => 'Document test questions synchronized successfully.',
                'questions' => $questions,
            ]);
        }

        return back()->with('message', 'Document test questions updated successfully.');
    }
}

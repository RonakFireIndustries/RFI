<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\Building;
use App\Traits\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Barryvdh\DomPDF\Facade\Pdf;

class ReportController extends Controller
{
    use ApiResponse;

    public function buildingReport(Request $request, Building $building): mixed
    {
        try {
            $this->authorize('buildings.view');

            $relations = ['wings', 'statuses', 'fireSystems', 'contacts', 'siteVisits', 'opportunities'];
            foreach (array_merge($relations, ['siteVisits.photos', 'siteVisits.voiceNotes', 'opportunities.workTypes']) as $relation) {
                try {
                    $building->loadMissing($relation);
                } catch (\Throwable $e) {
                    // If relation can't be loaded, set safe default so the view doesn't crash.
                    $name = str_contains($relation, '.') ? explode('.', $relation)[0] : $relation;
                    if (! $building->relationLoaded($name)) {
                        $building->setRelation($name, collect());
                    }
                }
            }
            // Ensure view always has collections even if something was skipped.
            foreach (['wings', 'statuses', 'fireSystems', 'contacts', 'siteVisits', 'opportunities'] as $relation) {
                if (! $building->relationLoaded($relation)) {
                    $building->setRelation($relation, collect());
                }
            }

            $format = $request->input('format', 'pdf');

            if ($format === 'pdf') {
                $pdf = Pdf::loadView('reports.building', compact('building'));
                $pdf->setPaper('a4', 'portrait');

                return $pdf->download("building-report-{$building->id}.pdf");
            }

            return $this->success('Building report data', ['building' => $building]);
        } catch (\Throwable $e) {
            report($e);
            $message = config('app.debug') ? $e->getMessage() : 'Failed to generate building report.';
            return $this->error($message, [], 500);
        }
    }

    public function opportunityReport(Request $request): JsonResponse
    {
        $this->authorize('buildings.view');

        $query = \App\Models\Opportunity::with(['building', 'user', 'workTypes']);

        if ($request->filled('stage')) {
            $query->where('stage', $request->stage);
        }
        if ($request->filled('date_from')) {
            $query->whereDate('created_at', '>=', $request->date_from);
        }
        if ($request->filled('date_to')) {
            $query->whereDate('created_at', '<=', $request->date_to);
        }

        $opportunities = $query->get();

        $summary = [
            'total_opportunities' => $opportunities->count(),
            'total_value' => $opportunities->sum('estimated_value'),
            'won_value' => $opportunities->where('stage', 'Won')->sum('actual_final_value'),
            'lost_count' => $opportunities->where('stage', 'Lost')->count(),
            'by_stage' => $opportunities->groupBy('stage')->map(fn ($items) => [
                'count' => $items->count(),
                'value' => $items->sum('estimated_value'),
            ]),
        ];

        return $this->success('Opportunity report', [
            'summary' => $summary,
            'opportunities' => $opportunities,
        ]);
    }
}

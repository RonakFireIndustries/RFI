<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use Illuminate\Http\Request;
use App\Models\LedgerAccount;
use App\Models\Product;
use App\Models\Invoice;
use App\Models\SalesOrder;
use App\Models\PurchaseOrder;
use App\Models\Site;
use App\Models\Employee;
use App\Models\Building;
use App\Models\Quotation;
use App\Models\SiteVisit;
use App\Models\Opportunity;
use App\Models\DailyReport;

class SearchController extends Controller
{
    private function escapeLike(string $value): string
    {
        return str_replace(['\\', '%', '_'], ['\\\\', '\\%', '\\_'], $value);
    }

    private function can(Request $request, string $permission): bool
    {
        $user = $request->user();
        if (! $user) {
            return false;
        }

        try {
            return (bool) $user->can($permission);
        } catch (\Throwable $e) {
            return false;
        }
    }

    public function search(Request $request)
    {
        $query = $request->query('q');

        if (!$query || strlen($query) < 2) {
            return response()->json([]);
        }

        if (strlen($query) > 100) {
            return response()->json([]);
        }

        $safe = $this->escapeLike($query);
        $results = [];

        $run = function (callable $fn) {
            try {
                $fn();
            } catch (\Throwable $e) {
                report($e);
            }
        };

        $run(function () use ($request, $safe, &$results) {
            if (! $this->can($request, 'sites.view')) return;
            $sites = Site::query()
                ->where(function ($q) use ($safe) {
                    $q->where('name', 'like', "%{$safe}%")
                        ->orWhere('code', 'like', "%{$safe}%")
                        ->orWhere('city', 'like', "%{$safe}%")
                        ->orWhere('address', 'like', "%{$safe}%");
                })
                ->limit(5)
                ->get(['id', 'name', 'code', 'city', 'status']);

            foreach ($sites as $site) {
                $results[] = [
                    'type' => 'Site',
                    'id' => $site->id,
                    'title' => $site->name,
                    'subtitle' => trim(($site->code ? $site->code . ' · ' : '') . ($site->city ?? $site->status ?? '')),
                    'url' => "/dashboard/sites/{$site->id}",
                ];
            }
        });

        $run(function () use ($request, $safe, &$results) {
            if (! $this->can($request, 'employees.view')) return;
            $employees = Employee::query()
                ->where(function ($q) use ($safe) {
                    $q->where('full_name', 'like', "%{$safe}%")
                        ->orWhere('emp_id', 'like', "%{$safe}%")
                        ->orWhere('contact_number', 'like', "%{$safe}%");
                })
                ->limit(5)
                ->get(['id', 'full_name', 'emp_id', 'contact_number']);

            foreach ($employees as $employee) {
                $results[] = [
                    'type' => 'Employee',
                    'id' => $employee->id,
                    'title' => $employee->full_name,
                    'subtitle' => $employee->emp_id ?: ($employee->contact_number ?? 'Employee'),
                    'url' => "/dashboard/employees/{$employee->id}",
                ];
            }
        });

        $run(function () use ($request, $safe, &$results) {
            if (! $this->can($request, 'buildings.view')) return;
            $buildings = Building::query()
                ->where(function ($q) use ($safe) {
                    $q->where('name', 'like', "%{$safe}%")
                        ->orWhere('society_name', 'like', "%{$safe}%")
                        ->orWhere('address', 'like', "%{$safe}%")
                        ->orWhere('city', 'like', "%{$safe}%")
                        ->orWhere('contact_name', 'like', "%{$safe}%");
                })
                ->limit(5)
                ->get(['id', 'name', 'society_name', 'city', 'building_type']);

            foreach ($buildings as $building) {
                $title = $building->name ?: ($building->society_name ?: 'Building #' . $building->id);
                $results[] = [
                    'type' => 'Building',
                    'id' => $building->id,
                    'title' => $title,
                    'subtitle' => trim(($building->building_type ? $building->building_type . ' · ' : '') . ($building->city ?? '')),
                    'url' => "/dashboard/buildings/{$building->id}",
                ];
            }
        });

        $run(function () use ($request, $safe, &$results) {
            if (! $this->can($request, 'quotations.view')) return;
            $quotations = Quotation::query()
                ->where(function ($q) use ($safe) {
                    $q->where('quotation_no', 'like', "%{$safe}%")
                        ->orWhere('building_name', 'like', "%{$safe}%");
                })
                ->limit(5)
                ->get(['id', 'quotation_no', 'building_name', 'status']);

            foreach ($quotations as $quotation) {
                $results[] = [
                    'type' => 'Quotation',
                    'id' => $quotation->id,
                    'title' => $quotation->quotation_no ?: ('Quotation #' . $quotation->id),
                    'subtitle' => trim(($quotation->building_name ?? '') . ($quotation->status ? " · {$quotation->status}" : '')),
                    'url' => '/dashboard/quotations',
                ];
            }
        });

        $run(function () use ($request, $safe, &$results) {
            if (! $this->can($request, 'accounting.view')) return;
            $customers = LedgerAccount::where('party_type', 'customer')
                ->where(function ($q) use ($safe) {
                    $q->where('name', 'like', "%{$safe}%")
                        ->orWhere('email', 'like', "%{$safe}%")
                        ->orWhere('phone', 'like', "%{$safe}%");
                })
                ->limit(5)
                ->get();

            foreach ($customers as $c) {
                $results[] = [
                    'type' => 'Customer',
                    'id' => $c->id,
                    'title' => $c->name,
                    'subtitle' => $c->email ?? $c->phone ?? 'No contact info',
                    'url' => '/dashboard/accounting/ledgers',
                ];
            }

            $suppliers = LedgerAccount::where('party_type', 'supplier')
                ->where(function ($q) use ($safe) {
                    $q->where('name', 'like', "%{$safe}%")
                        ->orWhere('email', 'like', "%{$safe}%")
                        ->orWhere('phone', 'like', "%{$safe}%");
                })
                ->limit(5)
                ->get();

            foreach ($suppliers as $s) {
                $results[] = [
                    'type' => 'Supplier',
                    'id' => $s->id,
                    'title' => $s->name,
                    'subtitle' => $s->email ?? $s->phone ?? 'No contact info',
                    'url' => '/dashboard/accounting/ledgers',
                ];
            }
        });

        $run(function () use ($request, $safe, &$results) {
            if (! $this->can($request, 'products.view')) return;
            $products = Product::where('name', 'like', "%{$safe}%")
                ->orWhere('sku', 'like', "%{$safe}%")
                ->limit(5)
                ->get();

            foreach ($products as $p) {
                $results[] = [
                    'type' => 'Product',
                    'id' => $p->id,
                    'title' => $p->name,
                    'subtitle' => $p->sku ? "SKU: {$p->sku}" : 'Product',
                    'url' => "/dashboard/products/{$p->id}",
                ];
            }
        });

        $run(function () use ($request, $safe, &$results) {
            if (! $this->can($request, 'invoices.view')) return;
            $invoices = Invoice::where('invoice_number', 'like', "%{$safe}%")
                ->limit(5)
                ->get();

            foreach ($invoices as $i) {
                $results[] = [
                    'type' => 'Invoice',
                    'id' => $i->id,
                    'title' => $i->invoice_number,
                    'subtitle' => "Status: {$i->status}",
                    'url' => "/dashboard/invoices/{$i->id}",
                ];
            }
        });

        $run(function () use ($request, $safe, &$results) {
            if (! $this->can($request, 'sales-orders.view')) return;
            $salesOrders = SalesOrder::where('order_number', 'like', "%{$safe}%")
                ->limit(5)
                ->get();

            foreach ($salesOrders as $so) {
                $results[] = [
                    'type' => 'Sales Order',
                    'id' => $so->id,
                    'title' => $so->order_number,
                    'subtitle' => "Status: {$so->status}",
                    'url' => "/dashboard/sales/{$so->id}",
                ];
            }
        });

        $run(function () use ($request, $safe, &$results) {
            if (! $this->can($request, 'purchase-orders.view')) return;
            $purchaseOrders = PurchaseOrder::where('po_number', 'like', "%{$safe}%")
                ->limit(5)
                ->get();

            foreach ($purchaseOrders as $po) {
                $results[] = [
                    'type' => 'Purchase Order',
                    'id' => $po->id,
                    'title' => $po->po_number,
                    'subtitle' => "Status: {$po->status}",
                    'url' => "/dashboard/purchases/{$po->id}",
                ];
            }
        });

        $run(function () use ($request, $safe, &$results) {
            if (! $this->can($request, 'site-visits.view')) return;
            $visits = SiteVisit::query()
                ->with('building:id,name,society_name')
                ->where(function ($q) use ($safe) {
                    $q->where('purpose', 'like', "%{$safe}%")
                        ->orWhereHas('building', function ($b) use ($safe) {
                            $b->where('name', 'like', "%{$safe}%")
                                ->orWhere('society_name', 'like', "%{$safe}%");
                        });
                })
                ->latest('visit_date')
                ->limit(5)
                ->get(['id', 'building_id', 'visit_date', 'purpose']);

            foreach ($visits as $visit) {
                $buildingName = $visit->building?->name ?: ($visit->building?->society_name ?? 'Site Visit');
                $results[] = [
                    'type' => 'Site Visit',
                    'id' => $visit->id,
                    'title' => $buildingName,
                    'subtitle' => trim(($visit->visit_date?->format('Y-m-d') ?? '') . ($visit->purpose ? " · {$visit->purpose}" : '')),
                    'url' => "/dashboard/site-visits/{$visit->id}",
                ];
            }
        });

        $run(function () use ($request, $safe, &$results) {
            if (! $this->can($request, 'opportunities.view')) return;
            $opportunities = Opportunity::query()
                ->where(function ($q) use ($safe) {
                    $q->where('name', 'like', "%{$safe}%")
                        ->orWhere('stage', 'like', "%{$safe}%")
                        ->orWhere('notes', 'like', "%{$safe}%");
                })
                ->limit(5)
                ->get(['id', 'name', 'stage', 'status']);

            foreach ($opportunities as $opportunity) {
                $results[] = [
                    'type' => 'Opportunity',
                    'id' => $opportunity->id,
                    'title' => $opportunity->name ?: ('Opportunity #' . $opportunity->id),
                    'subtitle' => $opportunity->stage ?: ($opportunity->status ?? 'Opportunity'),
                    'url' => "/dashboard/opportunities/{$opportunity->id}",
                ];
            }
        });

        $run(function () use ($request, $safe, &$results) {
            if (! $this->can($request, 'daily-reports.view')) return;
            $reports = DailyReport::query()
                ->where(function ($q) use ($safe) {
                    $q->where('work_description', 'like', "%{$safe}%")
                        ->orWhere('date', 'like', "%{$safe}%");
                })
                ->latest('date')
                ->limit(5)
                ->get(['id', 'date', 'work_description', 'status']);

            foreach ($reports as $report) {
                $summary = trim((string) $report->work_description);
                $short = function_exists('mb_strimwidth') ? mb_strimwidth($summary, 0, 60, '...') : substr($summary, 0, 60);
                $date = $report->date ? \Illuminate\Support\Carbon::parse($report->date)->format('Y-m-d') : '';
                $results[] = [
                    'type' => 'Daily Report',
                    'id' => $report->id,
                    'title' => 'Report #' . $report->id . ($date ? ' · ' . $date : ''),
                    'subtitle' => $summary !== '' ? $short : ($report->status ?? 'Daily report'),
                    'url' => "/dashboard/daily-reports/{$report->id}",
                ];
            }
        });

        return response()->json($results);
    }
}
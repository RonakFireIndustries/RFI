<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\Building;
use App\Models\BuildingContact;
use App\Models\BuildingAmc;
use App\Models\BuildingStatus;
use App\Models\BuildingWing;
use App\Models\BuildingFloor;
use App\Models\BuildingFlat;
use App\Models\BuildingFlatProduct;
use App\Models\BuildingRoom;
use App\Models\BuildingRoomProduct;
use App\Models\FireSystem;
use App\Http\Resources\BuildingResource;
use App\Traits\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\StreamedResponse;

class BuildingDetailController extends Controller
{
    use ApiResponse;

    public function wings(Building $building): JsonResponse
    {
        $this->authorize('buildings.view');
        $wings = $building->wings()->get();
        return $this->success('Wings retrieved', ['wings' => $wings]);
    }

    public function storeWing(Request $request, Building $building): JsonResponse
    {
        $this->authorize('buildings.update');

        $validated = $request->validate([
            'name' => ['required', 'string', 'max:255'],
            'floors' => ['nullable', 'integer', 'min:0'],
            'flats_per_floor' => ['nullable', 'integer', 'min:0'],
            'flat_configuration' => ['nullable', 'string'],
            'total_flats' => ['nullable', 'integer', 'min:0'],
        ]);

        $wing = $building->wings()->create($validated);
        return $this->success('Wing created', ['wing' => $wing], [], 201);
    }

    public function updateWing(Request $request, Building $building, BuildingWing $wing): JsonResponse
    {
        $this->authorize('buildings.update');

        $validated = $request->validate([
            'name' => ['sometimes', 'string', 'max:255'],
            'floors' => ['nullable', 'integer', 'min:0'],
            'flats_per_floor' => ['nullable', 'integer', 'min:0'],
            'flat_configuration' => ['nullable', 'string'],
            'total_flats' => ['nullable', 'integer', 'min:0'],
        ]);

        $wing->update($validated);
        return $this->success('Wing updated', ['wing' => $wing]);
    }

    public function destroyWing(Building $building, BuildingWing $wing): JsonResponse
    {
        $this->authorize('buildings.delete');
        $wing->delete();
        return $this->success('Wing deleted');
    }

    public function floors(Building $building): JsonResponse
    {
        $this->authorize('buildings.view');
        $floors = $building->floors()->with('wing')->get();
        return $this->success('Floors retrieved', ['floors' => $floors]);
    }

    public function storeFloor(Request $request, Building $building): JsonResponse
    {
        $this->authorize('buildings.update');

        $validated = $request->validate([
            'wing_id' => ['required', 'exists:building_wings,id'],
            'name' => ['required', 'string', 'max:255'],
            'floor_number' => ['nullable', 'integer'],
            'type' => ['nullable', 'string', 'max:255'],
            'area' => ['nullable', 'numeric', 'min:0'],
            'count' => ['nullable', 'integer', 'min:0'],
        ]);

        $floor = $building->floors()->create($validated);
        return $this->success('Floor created', ['floor' => $floor], [], 201);
    }

    public function updateFloor(Request $request, Building $building, BuildingFloor $floor): JsonResponse
    {
        $this->authorize('buildings.update');

        $validated = $request->validate([
            'wing_id' => ['sometimes', 'exists:building_wings,id'],
            'name' => ['sometimes', 'string', 'max:255'],
            'floor_number' => ['nullable', 'integer'],
            'type' => ['nullable', 'string', 'max:255'],
            'area' => ['nullable', 'numeric', 'min:0'],
            'count' => ['nullable', 'integer', 'min:0'],
        ]);

        $floor->update($validated);
        return $this->success('Floor updated', ['floor' => $floor]);
    }

    public function destroyFloor(Building $building, BuildingFloor $floor): JsonResponse
    {
        $this->authorize('buildings.delete');
        $floor->delete();
        return $this->success('Floor deleted');
    }

    public function flats(Building $building): JsonResponse
    {
        $this->authorizeRoomComponentView();
        $flats = $building->flats()->with(['wing', 'floor'])->get();
        return $this->success('Flats retrieved', ['flats' => $flats]);
    }

    public function storeFlat(Request $request, Building $building): JsonResponse
    {
        $this->authorize('buildings.update');

        $validated = $request->validate([
            'wing_id' => ['required', 'exists:building_wings,id'],
            'floor_id' => ['required', 'exists:building_floors,id'],
            'name' => ['required', 'string', 'max:255'],
            'flat_number' => ['nullable', 'string', 'max:255'],
            'bhk_type' => ['nullable', 'string', 'max:50'],
            'area' => ['nullable', 'numeric', 'min:0'],
        ]);

        $flat = $building->flats()->create($validated);
        return $this->success('Flat created', ['flat' => $flat], [], 201);
    }

    public function updateFlat(Request $request, Building $building, BuildingFlat $flat): JsonResponse
    {
        $this->authorize('buildings.update');

        $validated = $request->validate([
            'wing_id' => ['sometimes', 'exists:building_wings,id'],
            'floor_id' => ['sometimes', 'exists:building_floors,id'],
            'name' => ['sometimes', 'string', 'max:255'],
            'flat_number' => ['nullable', 'string', 'max:255'],
            'bhk_type' => ['nullable', 'string', 'max:50'],
            'area' => ['nullable', 'numeric', 'min:0'],
        ]);

        $flat->update($validated);
        return $this->success('Flat updated', ['flat' => $flat]);
    }

    public function destroyFlat(Building $building, BuildingFlat $flat): JsonResponse
    {
        $this->authorize('buildings.delete');
        $flat->delete();
        return $this->success('Flat deleted');
    }

    /**
     * Per-flat product details are a post-conversion feature: they describe the
     * equipment installed in each room once the building is operating as a site.
     */
    public function flatProducts(Building $building): JsonResponse
    {
        $this->authorize('buildings.view');
        $this->ensureConverted($building);

        $products = $building->flatProducts()->with(['flat.wing', 'flat.floor'])->get();
        return $this->success('Room products retrieved', ['flat_products' => $products]);
    }

    public function storeFlatProduct(Request $request, Building $building): JsonResponse
    {
        $this->authorize('buildings.update');
        $this->ensureConverted($building);

        $validated = $request->validate([
            'flat_id' => ['required', 'exists:building_flats,id'],
            'product_name' => ['required', 'string', 'max:255'],
            'brand' => ['nullable', 'string', 'max:255'],
            'model' => ['nullable', 'string', 'max:255'],
            'quantity' => ['nullable', 'integer', 'min:0'],
            'notes' => ['nullable', 'string'],
        ]);

        // The flat must belong to this building.
        $building->flats()->findOrFail($validated['flat_id']);

        $product = $building->flatProducts()->create(array_merge($validated, [
            'site_id' => $building->site_id,
        ]));

        return $this->success('Room product created', ['flat_product' => $product], [], 201);
    }

    public function updateFlatProduct(Request $request, Building $building, BuildingFlatProduct $flatProduct): JsonResponse
    {
        $this->authorize('buildings.update');
        $this->ensureConverted($building);
        $this->ensureOwned($building, $flatProduct);

        $validated = $request->validate([
            'flat_id' => ['sometimes', 'exists:building_flats,id'],
            'product_name' => ['sometimes', 'required', 'string', 'max:255'],
            'brand' => ['nullable', 'string', 'max:255'],
            'model' => ['nullable', 'string', 'max:255'],
            'quantity' => ['nullable', 'integer', 'min:0'],
            'notes' => ['nullable', 'string'],
        ]);

        if (array_key_exists('flat_id', $validated)) {
            $building->flats()->findOrFail($validated['flat_id']);
        }

        $flatProduct->update($validated);
        return $this->success('Room product updated', ['flat_product' => $flatProduct]);
    }

    public function destroyFlatProduct(Building $building, BuildingFlatProduct $flatProduct): JsonResponse
    {
        $this->authorize('buildings.update');
        $this->ensureConverted($building);
        $this->ensureOwned($building, $flatProduct);

        $flatProduct->delete();
        return $this->success('Room product deleted');
    }

    private function ensureConverted(Building $building): void
    {
        abort_unless(
            $building->isConverted(),
            422,
            'Room product details are available only after the building is converted to a site.'
        );
    }

    private function ensureOwned(Building $building, BuildingFlatProduct $flatProduct): void
    {
        abort_unless($flatProduct->building_id === $building->id, 404, 'Product not found for this building.');
    }

    public function fireSystems(Building $building): JsonResponse
    {
        $this->authorize('buildings.view');
        $systems = $building->fireSystems()->get();
        return $this->success('Fire systems retrieved', ['fire_systems' => $systems]);
    }

    public function storeFireSystem(Request $request, Building $building): JsonResponse
    {
        $this->authorize('buildings.update');

        $validated = $request->validate([
            'system_type' => ['required', 'string', 'max:255'],
            'sub_type' => ['nullable', 'string', 'max:255'],
            'quantity' => ['nullable', 'integer', 'min:0'],
            'capacity' => ['nullable', 'string', 'max:255'],
            'brand' => ['nullable', 'string', 'max:255'],
            'installation_year' => ['nullable', 'integer', 'min:1900', 'max:' . (date('Y') + 1)],
            'last_testing_date' => ['nullable', 'date'],
        ]);

        $system = $building->fireSystems()->create($validated);
        return $this->success('Fire system created', ['fire_system' => $system], [], 201);
    }

    public function updateFireSystem(Request $request, Building $building, FireSystem $fireSystem): JsonResponse
    {
        $this->authorize('buildings.update');

        $validated = $request->validate([
            'system_type' => ['sometimes', 'string', 'max:255'],
            'sub_type' => ['nullable', 'string', 'max:255'],
            'quantity' => ['nullable', 'integer', 'min:0'],
            'capacity' => ['nullable', 'string', 'max:255'],
            'brand' => ['nullable', 'string', 'max:255'],
            'installation_year' => ['nullable', 'integer', 'min:1900', 'max:' . (date('Y') + 1)],
            'last_testing_date' => ['nullable', 'date'],
        ]);

        $fireSystem->update($validated);
        return $this->success('Fire system updated', ['fire_system' => $fireSystem]);
    }

    public function destroyFireSystem(Building $building, FireSystem $fireSystem): JsonResponse
    {
        $this->authorize('buildings.delete');
        $fireSystem->delete();
        return $this->success('Fire system deleted');
    }

    public function contacts(Building $building): JsonResponse
    {
        $this->authorize('buildings.view');
        $contacts = $building->contacts()->get();
        return $this->success('Contacts retrieved', ['contacts' => $contacts]);
    }

    public function storeContact(Request $request, Building $building): JsonResponse
    {
        $this->authorize('buildings.update');

        $validated = $request->validate([
            'full_name' => ['required', 'string', 'max:255'],
            'role' => ['required', 'string', 'max:255'],
            'role_category' => ['sometimes', 'string', 'in:society,developer,architect,pmc,secretary,chairman,treasurer,security,other'],
            'mobile_number' => ['nullable', 'string', 'max:20'],
            'whatsapp_number' => ['nullable', 'string', 'max:20'],
            'email' => ['nullable', 'email', 'max:255'],
            'notes' => ['nullable', 'string'],
        ]);

        $contact = $building->contacts()->create($validated);
        return $this->success('Contact created', ['contact' => $contact], [], 201);
    }

    public function updateContact(Request $request, Building $building, BuildingContact $contact): JsonResponse
    {
        $this->authorize('buildings.update');

        $validated = $request->validate([
            'full_name' => ['sometimes', 'string', 'max:255'],
            'role' => ['sometimes', 'string', 'max:255'],
            'role_category' => ['sometimes', 'string', 'in:society,developer,architect,pmc,secretary,chairman,treasurer,security,other'],
            'mobile_number' => ['nullable', 'string', 'max:20'],
            'whatsapp_number' => ['nullable', 'string', 'max:20'],
            'email' => ['nullable', 'email', 'max:255'],
            'notes' => ['nullable', 'string'],
        ]);

        $contact->update($validated);
        return $this->success('Contact updated', ['contact' => $contact]);
    }

    public function destroyContact(Building $building, BuildingContact $contact): JsonResponse
    {
        $this->authorize('buildings.delete');
        $contact->delete();
        return $this->success('Contact deleted');
    }

    public function amcs(Building $building): JsonResponse
    {
        $this->authorize('buildings.view');
        $amcs = $building->amcs()->get();
        return $this->success('AMCs retrieved', ['amcs' => $amcs]);
    }

    public function storeAmc(Request $request, Building $building): JsonResponse
    {
        $this->authorize('buildings.update');

        $validated = $request->validate([
            'vendor_name' => ['nullable', 'string', 'max:255'],
            'contract_number' => ['nullable', 'string', 'max:255'],
            'contract_type' => ['nullable', 'string', 'max:255'],
            'start_date' => ['nullable', 'date'],
            'end_date' => ['nullable', 'date'],
            'amount' => ['nullable', 'numeric', 'min:0'],
            'frequency' => ['nullable', 'string', 'max:50'],
            'status' => ['nullable', 'string', 'max:50'],
            'scope' => ['nullable', 'string'],
            'last_service_date' => ['nullable', 'date'],
            'next_service_date' => ['nullable', 'date'],
            'notes' => ['nullable', 'string'],
        ]);

        $amc = $building->amcs()->create($validated);
        return $this->success('AMC created', ['amc' => $amc], [], 201);
    }

    public function updateAmc(Request $request, Building $building, BuildingAmc $amc): JsonResponse
    {
        $this->authorize('buildings.update');

        $validated = $request->validate([
            'vendor_name' => ['sometimes', 'string', 'max:255'],
            'contract_number' => ['sometimes', 'string', 'max:255'],
            'contract_type' => ['sometimes', 'string', 'max:255'],
            'start_date' => ['sometimes', 'date'],
            'end_date' => ['sometimes', 'date'],
            'amount' => ['sometimes', 'numeric', 'min:0'],
            'frequency' => ['sometimes', 'string', 'max:50'],
            'status' => ['sometimes', 'string', 'max:50'],
            'scope' => ['sometimes', 'string'],
            'last_service_date' => ['sometimes', 'date'],
            'next_service_date' => ['sometimes', 'date'],
            'notes' => ['sometimes', 'string'],
        ]);

        $amc->update($validated);
        return $this->success('AMC updated', ['amc' => $amc]);
    }

    public function destroyAmc(Building $building, BuildingAmc $amc): JsonResponse
    {
        $this->authorize('buildings.delete');
        abort_unless($amc->building_id === $building->id, 404);

        foreach (array_keys(BuildingAmc::DOCUMENT_TYPES) as $type) {
            if ($path = $amc->documentPath($type)) {
                Storage::disk('public')->delete($path);
            }
        }

        $amc->delete();
        return $this->success('AMC deleted');
    }

    public function uploadAmcDocument(Request $request, Building $building, BuildingAmc $amc): JsonResponse
    {
        $this->authorize('buildings.update');
        abort_unless($amc->building_id === $building->id, 404);

        $validated = $request->validate([
            'type' => ['required', Rule::in(array_keys(BuildingAmc::DOCUMENT_TYPES))],
            // 500MB, matching sales documents (Laravel measures `max` in kilobytes).
            'file' => ['required', 'file', 'max:512000'],
        ]);

        $type = $validated['type'];
        $file = $request->file('file');
        $path = $file->store("building-amcs/{$building->id}/{$amc->id}", 'public');
        $oldPath = $amc->documentPath($type);

        $amc->update([
            "{$type}_path" => $path,
            "{$type}_name" => $file->getClientOriginalName(),
        ]);

        if ($oldPath && $oldPath !== $path) {
            Storage::disk('public')->delete($oldPath);
        }

        return $this->success(BuildingAmc::DOCUMENT_TYPES[$type] . ' uploaded', ['amc' => $amc], [], 201);
    }

    public function downloadAmcDocument(Building $building, BuildingAmc $amc, string $type): StreamedResponse
    {
        $this->authorize('buildings.view');
        abort_unless($amc->building_id === $building->id, 404);
        abort_unless(array_key_exists($type, BuildingAmc::DOCUMENT_TYPES), 404);

        $path = $amc->documentPath($type);
        abort_unless($path && Storage::disk('public')->exists($path), 404);

        $name = (string) ($amc->documentName($type) ?: basename($path));
        if (pathinfo($name, PATHINFO_EXTENSION) === '') {
            $extension = pathinfo($path, PATHINFO_EXTENSION);
            if ($extension !== '') {
                $name .= '.' . $extension;
            }
        }

        return Storage::disk('public')->download($path, $name);
    }

    public function destroyAmcDocument(Building $building, BuildingAmc $amc, string $type): JsonResponse
    {
        $this->authorize('buildings.update');
        abort_unless($amc->building_id === $building->id, 404);
        abort_unless(array_key_exists($type, BuildingAmc::DOCUMENT_TYPES), 404);

        $path = $amc->documentPath($type);
        $amc->update([
            "{$type}_path" => null,
            "{$type}_name" => null,
        ]);

        if ($path) {
            Storage::disk('public')->delete($path);
        }

        return $this->success(BuildingAmc::DOCUMENT_TYPES[$type] . ' removed', ['amc' => $amc]);
    }

    public function statuses(): JsonResponse
    {
        $this->authorize('buildings.view');
        $statuses = BuildingStatus::all();
        return $this->success('Statuses retrieved', ['statuses' => $statuses]);
    }

    public function assignStatus(Request $request, Building $building): JsonResponse
    {
        $this->authorize('buildings.update');

        $validated = $request->validate([
            'building_status_id' => ['required', 'exists:building_statuses,id'],
        ]);

        $building->statuses()->syncWithoutDetaching([$validated['building_status_id']]);
        return $this->success('Status assigned', ['statuses' => $building->statuses]);
    }

    public function removeStatus(Building $building, BuildingStatus $buildingStatus): JsonResponse
    {
        $this->authorize('buildings.update');
        $building->statuses()->detach($buildingStatus->id);
        return $this->success('Status removed');
    }

    public function dashboardStats(): JsonResponse
    {
        $this->authorize('buildings.view');

        $totalBuildings = Building::count();
        $totalOpportunities = \App\Models\Opportunity::where('status', 'Active')->count();
        $totalSiteVisits = \App\Models\SiteVisit::count();
        $totalFollowUps = \App\Models\FollowUp::where('status', 'Pending')->count();

        $pipeline = \App\Models\Opportunity::where('status', 'Active')
            ->selectRaw('stage, count(*) as count, sum(estimated_value) as value')
            ->groupBy('stage')
            ->get();

        $user = request()->user();
        $recentActivity = $user && \App\Support\Access::isSuperAdmin($user)
            ? \App\Models\ActivityLog::with('user')->latest()->limit(10)->get()
            : collect();

        $upcomingFollowUps = \App\Models\FollowUp::where('status', 'Pending')
            ->where('reminder_date', '>=', now())
            ->with(['building', 'user'])
            ->orderBy('reminder_date')
            ->limit(10)
            ->get();

        return $this->success('Dashboard stats retrieved', [
            'total_buildings' => $totalBuildings,
            'total_opportunities' => $totalOpportunities,
            'total_site_visits' => $totalSiteVisits,
            'total_pending_follow_ups' => $totalFollowUps,
            'pipeline' => $pipeline,
            'recent_activity' => $recentActivity,
            'upcoming_follow_ups' => $upcomingFollowUps,
        ]);
    }

    public function siteVisits(Building $building): JsonResponse
    {
        $this->authorize('buildings.view');
        $visits = $building->siteVisits()->with('user')->latest('visit_date')->get();
        return $this->success('Site visits retrieved', ['site_visits' => $visits]);
    }

    public function followUps(Building $building): JsonResponse
    {
        $this->authorize('buildings.view');
        $followUps = $building->followUps()->with('user')->latest('reminder_date')->get();
        return $this->success('Follow-ups retrieved', ['follow_ups' => $followUps]);
    }

    public function opportunities(Building $building): JsonResponse
    {
        $this->authorize('buildings.view');
        $opportunities = $building->opportunities()->latest()->get();
        return $this->success('Opportunities retrieved', ['opportunities' => $opportunities]);
    }

    public function invoices(Building $building): JsonResponse
    {
        $this->authorize('buildings.view');

        $invoices = collect();

        if ($building->site_id) {
            $salesOrderIds = \App\Models\SalesOrder::where('site_id', $building->site_id)->pluck('id');
            if ($salesOrderIds->isNotEmpty()) {
                $invoices = \App\Models\Invoice::whereIn('sales_order_id', $salesOrderIds)
                    ->with('customer')
                    ->latest()
                    ->get();
            }
        }

        return $this->success('Invoices retrieved', ['invoices' => $invoices]);
    }

    // ==================== Building Rooms & Room Components ====================

    public function rooms(Building $building): JsonResponse
    {
        $this->authorizeRoomComponentView();

        $rooms = $building->rooms()
            ->with(['flat.wing', 'flat.floor', 'floor', 'wing'])
            ->orderBy('name')
            ->get();

        return $this->success('Rooms retrieved', ['rooms' => $rooms]);
    }

    public function storeRoom(Request $request, Building $building): JsonResponse
    {
        $this->authorize('buildings.update');

        $validated = $request->validate([
            'flat_id' => ['required', 'exists:building_flats,id'],
            'name' => ['required', 'string', 'max:255'],
            'notes' => ['nullable', 'string'],
        ]);

        $flat = $building->flats()->with(['floor', 'wing'])->findOrFail($validated['flat_id']);

        $room = $building->rooms()->create([
            'flat_id' => $flat->id,
            'floor_id' => $flat->floor_id,
            'wing_id' => $flat->wing_id,
            'name' => $validated['name'],
            'notes' => $validated['notes'] ?? null,
        ]);

        $room->load(['flat.wing', 'flat.floor', 'floor', 'wing']);

        return $this->success('Room created', ['room' => $room], [], 201);
    }

    public function storeRoomsBulk(Request $request, Building $building): JsonResponse
    {
        $this->authorize('buildings.update');

        $validated = $request->validate([
            'flat_ids' => ['required', 'array', 'min:1'],
            'flat_ids.*' => ['integer', 'distinct', 'exists:building_flats,id'],
            'rooms' => ['required', 'array', 'min:1'],
            'rooms.*.name' => ['required', 'string', 'max:255'],
            'rooms.*.notes' => ['nullable', 'string'],
        ]);

        $flats = $building->flats()->with(['floor', 'wing'])->whereIn('id', $validated['flat_ids'])->get()->keyBy('id');
        if ($flats->count() !== count($validated['flat_ids'])) {
            return $this->error('One or more selected flats do not belong to this building.', [], 422);
        }

        $created = 0;
        $skipped = 0;
        $createdRooms = [];

        foreach ($validated['flat_ids'] as $flatId) {
            $flat = $flats->get($flatId);
            if (!$flat) continue;

            $existingNames = $building->rooms()
                ->where('flat_id', $flat->id)
                ->pluck('name')
                ->map(fn ($n) => mb_strtolower(trim((string) $n)))
                ->filter()
                ->unique()
                ->values()
                ->all();
            $existingLookup = array_fill_keys($existingNames, true);

            foreach ($validated['rooms'] as $roomInput) {
                $name = trim((string) ($roomInput['name'] ?? ''));
                if ($name === '') continue;
                $key = mb_strtolower($name);
                if (isset($existingLookup[$key])) {
                    $skipped++;
                    continue;
                }

                $room = $building->rooms()->create([
                    'flat_id' => $flat->id,
                    'floor_id' => $flat->floor_id,
                    'wing_id' => $flat->wing_id,
                    'name' => $name,
                    'notes' => $roomInput['notes'] ?? null,
                ]);
                $existingLookup[$key] = true;
                $created++;
                $createdRooms[] = $room;
            }
        }

        $message = "Rooms created: {$created}. Skipped duplicates: {$skipped}.";
        return $this->success($message, [
            'created_count' => $created,
            'skipped_count' => $skipped,
            'created_ids' => collect($createdRooms)->pluck('id')->values(),
        ], [], 201);
    }

    public function updateRoom(Request $request, Building $building, BuildingRoom $room): JsonResponse
    {
        $this->authorize('buildings.update');
        $this->ensureRoomOwned($building, $room);

        $validated = $request->validate([
            'flat_id' => ['sometimes', 'required', 'exists:building_flats,id'],
            'name' => ['sometimes', 'required', 'string', 'max:255'],
            'notes' => ['nullable', 'string'],
        ]);

        if (array_key_exists('flat_id', $validated)) {
            $flat = $building->flats()->with(['floor', 'wing'])->findOrFail($validated['flat_id']);
            $validated['floor_id'] = $flat->floor_id;
            $validated['wing_id'] = $flat->wing_id;
        }

        $room->update($validated);
        $room->load(['flat.wing', 'flat.floor', 'floor', 'wing']);

        return $this->success('Room updated', ['room' => $room]);
    }

    public function destroyRoom(Building $building, BuildingRoom $room): JsonResponse
    {
        $this->authorize('buildings.update');
        $this->ensureRoomOwned($building, $room);

        $room->delete();
        return $this->success('Room deleted');
    }

    public function roomProducts(Building $building): JsonResponse
    {
        $this->authorizeRoomComponentView();

        $products = $building->roomProducts()
            ->with(['room.flat.wing', 'room.flat.floor', 'room.floor', 'room.wing', 'product.unit', 'unit', 'verifier'])
            ->latest()
            ->get();

        return $this->success('Room products retrieved', ['room_products' => $products]);
    }

    public function storeRoomProduct(Request $request, Building $building): JsonResponse
    {
        $this->authorize('buildings.update');

        $validated = $request->validate([
            'room_id' => ['required', 'exists:building_rooms,id'],
            'product_id' => ['required', 'exists:products,id'],
            'quantity' => ['required', 'numeric', 'min:0'],
            'unit_id' => ['nullable', 'exists:units,id'],
            'notes' => ['nullable', 'string'],
        ]);

        $room = $building->rooms()->findOrFail($validated['room_id']);

        $unitId = $validated['unit_id'] ?? null;

        // Merge: same room + product + unit => sum quantity.
        $existing = $building->roomProducts()
            ->where('room_id', $room->id)
            ->where('product_id', $validated['product_id'])
            ->where(function ($q) use ($unitId) {
                if ($unitId === null) {
                    $q->whereNull('unit_id');
                } else {
                    $q->where('unit_id', $unitId);
                }
            })
            ->first();

        if ($existing) {
            $existing->quantity = (float) $existing->quantity + (float) $validated['quantity'];
            if (!empty($validated['notes'])) {
                $existing->notes = trim(($existing->notes ? $existing->notes . "\n" : '') . $validated['notes']);
            }
            $existing->save();
            $roomProduct = $existing;
        } else {
            $roomProduct = $building->roomProducts()->create([
                'room_id' => $room->id,
                'product_id' => $validated['product_id'],
                'quantity' => $validated['quantity'],
                'unit_id' => $unitId,
                'notes' => $validated['notes'] ?? null,
            ]);
        }

        $roomProduct->load(['room.flat.wing', 'room.flat.floor', 'room.floor', 'room.wing', 'product.unit', 'unit']);

        return $this->success($existing ? 'Room product merged' : 'Room product created', ['room_product' => $roomProduct], [], $existing ? 200 : 201);
    }

    public function updateRoomProduct(Request $request, Building $building, BuildingRoomProduct $roomProduct): JsonResponse
    {
        $this->authorize('buildings.update');
        $this->ensureRoomProductOwned($building, $roomProduct);

        $validated = $request->validate([
            'room_id' => ['sometimes', 'required', 'exists:building_rooms,id'],
            'product_id' => ['sometimes', 'required', 'exists:products,id'],
            'quantity' => ['sometimes', 'required', 'numeric', 'min:0'],
            'unit_id' => ['nullable', 'exists:units,id'],
            'notes' => ['nullable', 'string'],
        ]);

        if (array_key_exists('room_id', $validated)) {
            $building->rooms()->findOrFail($validated['room_id']);
        }

        $roomProduct->update($validated);
        $roomProduct->load(['room.flat.wing', 'room.flat.floor', 'room.floor', 'room.wing', 'product.unit', 'unit']);

        return $this->success('Room product updated', ['room_product' => $roomProduct]);
    }

    public function destroyRoomProduct(Building $building, BuildingRoomProduct $roomProduct): JsonResponse
    {
        $this->authorize('buildings.update');
        $this->ensureRoomProductOwned($building, $roomProduct);

        $roomProduct->delete();
        return $this->success('Room product deleted');
    }

    public function verifyRoomProduct(Request $request, Building $building, BuildingRoomProduct $roomProduct): JsonResponse
    {
        $user = $request->user();
        $isWorker = $user && method_exists($user, 'hasAnyRole') && $user->hasAnyRole(['Fitter', 'Welder', 'Electrician', 'Helper']);
        $canUpdate = $this->canPermission($user, 'buildings.update')
            || $this->canPermission($user, 'room-components.verify')
            || $this->canPermission($user, 'room-components.update');
        abort_unless($isWorker || $canUpdate, 403, 'You are not allowed to verify room components.');
        $this->ensureRoomProductOwned($building, $roomProduct);

        $validated = $request->validate([
            'actual_quantity' => ['nullable', 'numeric', 'min:0'],
            'verification_remark' => ['nullable', 'string', 'max:1000'],
        ]);

        $roomProduct->update([
            'actual_quantity' => array_key_exists('actual_quantity', $validated) ? $validated['actual_quantity'] : null,
            'verification_remark' => array_key_exists('verification_remark', $validated) ? $validated['verification_remark'] : null,
            'verified_by' => $user?->id,
            'verified_at' => now(),
        ]);

        $roomProduct->load(['room.flat.wing', 'room.flat.floor', 'room.floor', 'room.wing', 'product.unit', 'unit', 'verifier']);
        return $this->success('Room component verified', ['room_product' => $roomProduct]);
    }

    public function storeRoomProductsBulk(Request $request, Building $building): JsonResponse
    {
        $this->authorize('buildings.update');

        $validated = $request->validate([
            'room_ids' => ['required', 'array', 'min:1'],
            'room_ids.*' => ['integer', 'distinct', 'exists:building_rooms,id'],
            'product_id' => ['required', 'exists:products,id'],
            'quantity' => ['required', 'numeric', 'min:0'],
            'unit_id' => ['nullable', 'exists:units,id'],
            'notes' => ['nullable', 'string'],
        ]);

        $rooms = $building->rooms()->whereIn('id', $validated['room_ids'])->get()->keyBy('id');
        if ($rooms->count() !== count($validated['room_ids'])) {
            return $this->error('One or more selected rooms do not belong to this building.', [], 422);
        }

        $unitId = $validated['unit_id'] ?? null;
        $created = 0;
        $merged = 0;

        $createdIds = [];
        foreach ($validated['room_ids'] as $roomId) {
            $room = $rooms->get($roomId);
            if (!$room) continue;
            $existing = $building->roomProducts()
                ->where('room_id', $room->id)
                ->where('product_id', $validated['product_id'])
                ->where(function ($q) use ($unitId) {
                    if ($unitId === null) $q->whereNull('unit_id');
                    else $q->where('unit_id', $unitId);
                })->first();

            if ($existing) {
                $existing->quantity = (float) $existing->quantity + (float) $validated['quantity'];
                $existing->notes = $existing->notes ?: ($validated['notes'] ?? null);
                $existing->save();
                $merged++;
            } else {
                $rp = $building->roomProducts()->create([
                    'room_id' => $room->id,
                    'product_id' => $validated['product_id'],
                    'quantity' => $validated['quantity'],
                    'unit_id' => $unitId,
                    'notes' => $validated['notes'] ?? null,
                ]);
                $createdIds[] = $rp->id;
                $created++;
            }
        }

        return $this->success("Components added: {$created}. Merged into existing: {$merged}.", [
            'created_count' => $created,
            'merged_count' => $merged,
            'created_ids' => $createdIds,
        ]);
    }

    public function copyRoomsToFlats(Request $request, Building $building): JsonResponse
    {
        $this->authorize('buildings.update');

        $validated = $request->validate([
            'source_flat_id' => ['required', 'integer', 'exists:building_flats,id'],
            'target_flat_ids' => ['required', 'array', 'min:1'],
            'target_flat_ids.*' => ['integer', 'distinct', 'exists:building_flats,id'],
            'include_components' => ['nullable', 'boolean'],
        ]);

        $includeComponents = (bool) ($validated['include_components'] ?? false);
        $flatIds = array_values(array_unique(array_merge([$validated['source_flat_id']], $validated['target_flat_ids'])));
        $flats = $building->flats()->with(['floor', 'wing'])->whereIn('id', $flatIds)->get()->keyBy('id');
        if (!$flats->has($validated['source_flat_id'])) {
            return $this->error('Source flat does not belong to this building.', [], 422);
        }
        foreach ($validated['target_flat_ids'] as $fid) {
            if (!$flats->has($fid)) return $this->error('One or more target flats do not belong to this building.', [], 422);
        }

        $sourceRooms = $building->rooms()->where('flat_id', $validated['source_flat_id'])->orderBy('name')->get();
        if ($sourceRooms->isEmpty()) {
            return $this->error('Source flat has no rooms to copy.', [], 422);
        }

        $roomsCreated = 0; $roomsSkipped = 0; $componentsCreated = 0; $componentsMerged = 0;
        foreach ($validated['target_flat_ids'] as $targetFlatId) {
            if ((int) $targetFlatId === (int) $validated['source_flat_id']) continue;
            $targetFlat = $flats->get($targetFlatId);
            if (!$targetFlat) continue;

            $existingRooms = $building->rooms()->where('flat_id', $targetFlat->id)->get();
            $existingRoomLookup = [];
            foreach ($existingRooms as $er) $existingRoomLookup[mb_strtolower(trim((string)$er->name))] = $er;

            foreach ($sourceRooms as $sourceRoom) {
                $key = mb_strtolower(trim((string) $sourceRoom->name));
                $targetRoom = $existingRoomLookup[$key] ?? null;
                if (!$targetRoom) {
                    $targetRoom = $building->rooms()->create([
                        'flat_id' => $targetFlat->id,
                        'floor_id' => $targetFlat->floor_id,
                        'wing_id' => $targetFlat->wing_id,
                        'name' => $sourceRoom->name,
                        'notes' => $sourceRoom->notes,
                    ]);
                    $existingRoomLookup[$key] = $targetRoom;
                    $roomsCreated++;
                } else {
                    $roomsSkipped++;
                }

                if ($includeComponents) {
                    $sourceComponents = $building->roomProducts()->where('room_id', $sourceRoom->id)->get();
                    foreach ($sourceComponents as $sc) {
                        $unitId = $sc->unit_id;
                        $existing = $building->roomProducts()
                            ->where('room_id', $targetRoom->id)
                            ->where('product_id', $sc->product_id)
                            ->where(function ($q) use ($unitId) {
                                if ($unitId === null) $q->whereNull('unit_id'); else $q->where('unit_id', $unitId);
                            })->first();
                        if ($existing) {
                            $existing->quantity = (float)$existing->quantity + (float)$sc->quantity;
                            if (!$existing->notes && $sc->notes) $existing->notes = $sc->notes;
                            $existing->save();
                            $componentsMerged++;
                        } else {
                            $building->roomProducts()->create([
                                'room_id' => $targetRoom->id,
                                'product_id' => $sc->product_id,
                                'quantity' => $sc->quantity,
                                'unit_id' => $sc->unit_id,
                                'notes' => $sc->notes,
                            ]);
                            $componentsCreated++;
                        }
                    }
                }
            }
        }

        return $this->success("Copy complete. Rooms created: {$roomsCreated}, skipped: {$roomsSkipped}. Components created: {$componentsCreated}, merged: {$componentsMerged}.", [
            'rooms_created' => $roomsCreated,
            'rooms_skipped' => $roomsSkipped,
            'components_created' => $componentsCreated,
            'components_merged' => $componentsMerged,
        ]);
    }

    public function roomComponentsSummary(Building $building): JsonResponse
    {
        $this->authorizeRoomComponentView();

        $rows = $building->roomProducts()
            ->with(['room.floor', 'room.wing', 'product', 'unit'])
            ->get();

        $byFloor = [];
        $buildingTotals = [];

        foreach ($rows as $row) {
            $floorId = $row->room?->floor_id ?? 0;
            $floorName = $row->room?->floor?->name ?? 'Unassigned Floor';
            $wingName = $row->room?->wing?->name;
            $floorLabel = $wingName ? ($wingName . ' - ' . $floorName) : $floorName;
            $productName = $row->product?->name ?? 'Unknown Product';
            $unitName = $row->unit?->name ?? ($row->product?->unit?->name ?? '—');
            $key = $row->product_id . '|' . ($row->unit_id ?? 'null');

            if (!isset($byFloor[$floorId])) {
                $byFloor[$floorId] = [
                    'floor_id' => $row->room?->floor_id,
                    'floor_name' => $floorName,
                    'wing_name' => $wingName,
                    'label' => $floorLabel,
                    'items' => [],
                ];
            }
            if (!isset($byFloor[$floorId]['items'][$key])) {
                $byFloor[$floorId]['items'][$key] = [
                    'product_id' => $row->product_id,
                    'product_name' => $productName,
                    'unit_id' => $row->unit_id,
                    'unit_name' => $unitName,
                    'quantity' => 0,
                ];
            }
            $byFloor[$floorId]['items'][$key]['quantity'] += (float) $row->quantity;

            if (!isset($buildingTotals[$key])) {
                $buildingTotals[$key] = [
                    'product_id' => $row->product_id,
                    'product_name' => $productName,
                    'unit_id' => $row->unit_id,
                    'unit_name' => $unitName,
                    'quantity' => 0,
                ];
            }
            $buildingTotals[$key]['quantity'] += (float) $row->quantity;
        }

        $floorSummary = array_values(array_map(function ($floor) {
            $floor['items'] = array_values($floor['items']);
            return $floor;
        }, $byFloor));

        return $this->success('Room components summary retrieved', [
            'floor_totals' => $floorSummary,
            'building_totals' => array_values($buildingTotals),
        ]);
    }

    private function canPermission($user, string $permission): bool
    {
        if (!$user || !method_exists($user, 'can')) return false;
        try {
            return (bool) $user->can($permission);
        } catch (\Throwable $e) {
            return false;
        }
    }

    private function authorizeRoomComponentView(): void
    {
        $user = request()->user();
        $canView = $this->canPermission($user, 'buildings.view') || $this->canPermission($user, 'room-components.view');
        $isWorker = $user && method_exists($user, 'hasAnyRole') && $user->hasAnyRole(['Fitter', 'Welder', 'Electrician', 'Helper']);
        abort_unless($canView || $isWorker, 403, 'You are not allowed to view room components.');
    }

    private function ensureRoomOwned(Building $building, BuildingRoom $room): void
    {
        abort_unless($room->building_id === $building->id, 404, 'Room not found for this building.');
    }

    private function ensureRoomProductOwned(Building $building, BuildingRoomProduct $roomProduct): void
    {
        abort_unless($roomProduct->building_id === $building->id, 404, 'Room product not found for this building.');
    }
}

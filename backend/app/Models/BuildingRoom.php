<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class BuildingRoom extends Model
{
    use HasFactory;

    protected $fillable = [
        'building_id',
        'wing_id',
        'floor_id',
        'flat_id',
        'name',
        'notes',
    ];

    public function building(): BelongsTo
    {
        return $this->belongsTo(Building::class);
    }

    public function wing(): BelongsTo
    {
        return $this->belongsTo(BuildingWing::class, 'wing_id');
    }

    public function floor(): BelongsTo
    {
        return $this->belongsTo(BuildingFloor::class, 'floor_id');
    }

    public function flat(): BelongsTo
    {
        return $this->belongsTo(BuildingFlat::class, 'flat_id');
    }

    public function products(): HasMany
    {
        return $this->hasMany(BuildingRoomProduct::class, 'room_id');
    }
}

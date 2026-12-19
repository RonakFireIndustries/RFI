<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class BuildingRoomProduct extends Model
{
    use HasFactory;

    protected $fillable = [
        'building_id',
        'room_id',
        'product_id',
        'quantity',
        'unit_id',
        'notes',
    ];

    protected $casts = [
        'quantity' => 'decimal:3',
        'product_id' => 'integer',
        'unit_id' => 'integer',
    ];

    public function building(): BelongsTo
    {
        return $this->belongsTo(Building::class);
    }

    public function room(): BelongsTo
    {
        return $this->belongsTo(BuildingRoom::class, 'room_id');
    }

    public function product(): BelongsTo
    {
        return $this->belongsTo(Product::class);
    }

    public function unit(): BelongsTo
    {
        return $this->belongsTo(Unit::class);
    }
}

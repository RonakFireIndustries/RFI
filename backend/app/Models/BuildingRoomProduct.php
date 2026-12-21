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
        'actual_quantity',
        'verification_remark',
        'verified_by',
        'verified_at',
    ];

    protected $casts = [
        'quantity' => 'decimal:3',
        'actual_quantity' => 'decimal:3',
        'product_id' => 'integer',
        'unit_id' => 'integer',
        'verified_by' => 'integer',
        'verified_at' => 'datetime',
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

    public function verifier(): BelongsTo
    {
        return $this->belongsTo(User::class, 'verified_by');
    }
}

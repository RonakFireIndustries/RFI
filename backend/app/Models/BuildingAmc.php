<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class BuildingAmc extends Model
{
    use HasFactory;

    /** Uploadable document slots, keyed by the `type` sent by the client. */
    public const DOCUMENT_TYPES = [
        'form_a' => 'Form A',
        'form_b' => 'Form B',
        'amc_letter' => 'AMC Letter',
    ];

    protected $fillable = [
        'building_id', 'vendor_name', 'contract_number', 'contract_type',
        'start_date', 'end_date', 'amount', 'frequency', 'status',
        'scope', 'last_service_date', 'next_service_date', 'notes',
        'form_a_path', 'form_a_name',
        'form_b_path', 'form_b_name',
        'amc_letter_path', 'amc_letter_name',
    ];

    protected $casts = [
        'amount' => 'decimal:2',
        'start_date' => 'date',
        'end_date' => 'date',
        'last_service_date' => 'date',
        'next_service_date' => 'date',
    ];

    public function building(): BelongsTo
    {
        return $this->belongsTo(Building::class);
    }

    public function documentPath(string $type): ?string
    {
        return array_key_exists($type, self::DOCUMENT_TYPES)
            ? $this->{"{$type}_path"}
            : null;
    }

    public function documentName(string $type): ?string
    {
        return array_key_exists($type, self::DOCUMENT_TYPES)
            ? $this->{"{$type}_name"}
            : null;
    }
}

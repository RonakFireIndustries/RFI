<?php

namespace App\Rules;

use Closure;
use Illuminate\Contracts\Validation\ValidationRule;

class ValidAadhaar implements ValidationRule
{
    /**
     * Verhoeff algorithm tables.
     */
    private const D = [
        [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
        [1, 2, 3, 4, 0, 6, 7, 8, 9, 5],
        [2, 3, 4, 0, 1, 7, 8, 9, 5, 6],
        [3, 4, 0, 1, 2, 8, 9, 5, 6, 7],
        [4, 0, 1, 2, 3, 9, 5, 6, 7, 8],
        [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
        [6, 5, 9, 8, 7, 1, 0, 4, 3, 2],
        [7, 6, 5, 9, 8, 2, 1, 0, 4, 3],
        [8, 7, 6, 5, 9, 3, 2, 1, 0, 4],
        [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
    ];

    private const P = [
        [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
        [1, 5, 7, 6, 2, 8, 3, 0, 9, 4],
        [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
        [8, 9, 1, 6, 0, 4, 3, 5, 2, 7],
        [9, 4, 5, 3, 1, 2, 6, 8, 7, 0],
        [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
        [2, 7, 9, 3, 8, 0, 6, 4, 1, 5],
        [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
    ];

    public function validate(string $attribute, mixed $value, Closure $fail): void
    {
        $number = preg_replace('/\s+/', '', (string) $value);

        if (!preg_match('/^[2-9][0-9]{11}$/', $number)) {
            $fail('The :attribute must be a valid 12-digit Aadhaar number.');
            return;
        }

        if (!$this->passesVerhoeff($number)) {
            $fail('The :attribute is not a valid Aadhaar number (checksum failed).');
        }
    }

    private function passesVerhoeff(string $number): bool
    {
        $digits = array_map('intval', str_split(strrev($number)));
        $checksum = 0;

        foreach ($digits as $index => $digit) {
            $checksum = self::D[$checksum][self::P[$index % 8][$digit]];
        }

        return $checksum === 0;
    }

    public static function isValid(string $number): bool
    {
        $number = preg_replace('/\s+/', '', $number);
        if (!preg_match('/^[2-9][0-9]{11}$/', $number)) {
            return false;
        }

        $rule = new self();
        $digits = array_map('intval', str_split(strrev($number)));
        $checksum = 0;
        foreach ($digits as $index => $digit) {
            $checksum = self::D[$checksum][self::P[$index % 8][$digit]];
        }
        return $checksum === 0;
    }
}

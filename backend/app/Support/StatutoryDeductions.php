<?php

namespace App\Support;

use App\Models\SalaryStructure;

/**
 * Indian statutory salary deductions (employee share only).
 *
 *   PF   - 12% of Basic salary, applied only when Basic salary is between
 *          ₹15,000 and ₹25,000 (inclusive). Outside this range PF is ₹0.
 *   ESIC - 0.75% of monthly gross, charged only while the gross wage stays at
 *          or below the ESIC ceiling (₹21,000). Statutory rounding is upwards
 *          to the next rupee.
 *
 * The employer's matching contributions are intentionally not modelled: this
 * app only deducts the employee's share from salary.
 */
class StatutoryDeductions
{
    /** Employee Provident Fund rate. */
    public const PF_RATE = 0.12;

    /** PF applies only when Basic salary is within this inclusive range. */
    public const PF_MIN_BASIC = 15000.0;
    public const PF_MAX_BASIC = 25000.0;

    /** Employee ESIC rate. */
    public const ESIC_EMPLOYEE_RATE = 0.0075;

    /** ESIC applies only while monthly gross stays at or below this. */
    public const ESIC_WAGE_CEILING = 21000.0;

    /**
     * Full-month gross earnings of a structure (no overtime, no bonus). Used
     * as the ESIC wage base.
     */
    public static function monthlyGross(SalaryStructure $structure): float
    {
        return (float) $structure->basic_salary
            + (float) $structure->hra
            + (float) $structure->conveyance
            + (float) $structure->medical_allowance
            + (float) $structure->special_allowance
            + (float) $structure->site_allowance
            + (float) $structure->travel_allowance
            + (float) $structure->food_allowance
            + (float) $structure->other_earnings;
    }

    /** PF on Basic: 12% of Basic salary, only when Basic is between ₹15,000 and ₹25,000 (inclusive). */
    public static function pf(float $basicSalary): float
    {
        $basic = max($basicSalary, 0.0);

        if ($basic < self::PF_MIN_BASIC || $basic > self::PF_MAX_BASIC) {
            return 0.0;
        }

        return round($basic * self::PF_RATE, 2);
    }

    /** ESIC on gross, zero above the ceiling, rounded up to the next rupee. */
    public static function esic(float $monthlyGross): float
    {
        if ($monthlyGross <= 0 || $monthlyGross > self::ESIC_WAGE_CEILING) {
            return 0.0;
        }

        return (float) ceil($monthlyGross * self::ESIC_EMPLOYEE_RATE);
    }

    /**
     * @return array{pf: float, esic: float} the statutory amounts for a structure
     */
    public static function forStructure(SalaryStructure $structure): array
    {
        return [
            'pf' => self::pf((float) $structure->basic_salary),
            'esic' => self::esic(self::monthlyGross($structure)),
        ];
    }
}

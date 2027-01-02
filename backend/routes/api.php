<?php

use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;
use App\Http\Controllers\Api\V1\DesignationController;
use App\Http\Controllers\Api\V1\ShiftController;
use App\Http\Controllers\Api\V1\AttendanceController;
use App\Http\Controllers\Api\V1\DailyReportController;
use App\Http\Controllers\Api\V1\LeaveTypeController;
use App\Http\Controllers\Api\V1\LeaveBalanceController;
use App\Http\Controllers\Api\V1\LeaveController;
use App\Http\Controllers\Api\InvoiceController;
use App\Http\Controllers\DashboardController;
use App\Http\Controllers\PermissionController;
use App\Http\Controllers\TestController;
use App\Http\Controllers\Api\SearchController;
use App\Http\Controllers\Api\CompanySettingController;
use App\Http\Controllers\Api\RoleConfigController;
use App\Http\Controllers\PayrollController;
use App\Http\Controllers\InventoryController;
use App\Http\Controllers\ProductController;
use App\Http\Controllers\ReportsController;
use App\Http\Controllers\ReportsModuleController;
use App\Http\Controllers\ModuleReportController;
use App\Http\Controllers\RoleController;
use App\Http\Controllers\UserAccessController;
use App\Http\Controllers\SalaryStructureController;
use App\Http\Controllers\CashVoucherController;
use App\Http\Controllers\PayrollPeriodController;
use App\Http\Controllers\PayslipController;
use App\Http\Controllers\InventoryLocationController;
use App\Http\Controllers\UnitController;
use App\Http\Controllers\UnitConversionController;
use App\Http\Controllers\ProductStockController;
use App\Http\Controllers\TransactionLedgerController;
use App\Http\Controllers\StockRequestController;
use App\Http\Controllers\InventoryDashboardController;
use App\Http\Controllers\Api\V1\AccessControlController;
use App\Http\Controllers\Api\V1\HolidayController;
use App\Http\Controllers\Accounting\AccountGroupController;
use App\Http\Controllers\Accounting\LedgerAccountController;
use App\Http\Controllers\Accounting\FinancialYearController;
use App\Http\Controllers\Accounting\VoucherController;
use App\Http\Controllers\Accounting\StockReceiptController;
use App\Http\Controllers\Accounting\BankReconciliationController;
use App\Http\Controllers\Accounting\AccountingReportController;
use App\Http\Controllers\Accounting\Gstr1Controller;


Route::prefix('v1')->group(function () {
    Route::post('/login', [\App\Http\Controllers\Api\V1\AuthController::class, 'login'])->middleware('throttle:login');
    Route::post('/forgot-password', [\App\Http\Controllers\Api\V1\PasswordResetController::class, 'sendResetLinkEmail'])->middleware('throttle:login');
    Route::post('/reset-password', [\App\Http\Controllers\Api\V1\PasswordResetController::class, 'reset'])->middleware('throttle:login');

    // Scheduler-free daily notification scan for hosts without `schedule:run`
    // (BigRock). Token comes from NOTIFICATION_SCAN_TOKEN in .env.
    Route::get('/notifications/daily-scan', [\App\Http\Controllers\Api\V1\DailyNotificationScanController::class, '__invoke'])
        ->middleware('throttle:6,1');

    Route::get('/test', [TestController::class, 'test'])->middleware('role:Admin');

    Route::middleware(['auth:sanctum', 'throttle:api'])->group(function () {
        Route::get('/user', [\App\Http\Controllers\Api\V1\AuthController::class, 'user']);
        Route::post('/logout', [\App\Http\Controllers\Api\V1\AuthController::class, 'logout']);
        Route::put('/profile', [\App\Http\Controllers\Api\V1\ProfileController::class, 'update']);
        Route::post('/change-password', [\App\Http\Controllers\Api\V1\AuthController::class, 'changePassword']);
        Route::post('/push-subscriptions', [\App\Http\Controllers\Api\V1\PushSubscriptionController::class, 'store']);
        
        Route::get('/search', [SearchController::class, 'search']);

    // Company Settings
    Route::get('/company-settings', [CompanySettingController::class, 'show']);
    Route::post('/company-settings', [CompanySettingController::class, 'update']);

    // Dashboard
    Route::get('/dashboard/summary', [DashboardController::class, 'summary']);
    Route::get('/dashboard/my', [DashboardController::class, 'my']);
    Route::get('/dashboard', [DashboardController::class, 'index']);

    // Core HR
    // Role & Permission Management
    Route::apiResource('roles', RoleController::class);
    Route::apiResource('permissions', PermissionController::class);

    // Role Configuration (Settings)
    Route::get('/role-config/scopes', [RoleConfigController::class, 'scopes']);
    Route::get('/role-config/templates', [RoleConfigController::class, 'templates']);
    Route::post('/role-config/roles/{role}/apply-template', [RoleConfigController::class, 'applyTemplate']);
    Route::get('/role-config/exceptions', [RoleConfigController::class, 'exceptions']);
    Route::put('/role-config/exceptions/{exception}', [RoleConfigController::class, 'updateException']);
    Route::get('/role-config/roles/{role}/audit', [RoleConfigController::class, 'auditSettings']);
    Route::put('/role-config/roles/{role}/audit', [RoleConfigController::class, 'updateAuditSettings']);
    Route::get('/role-config/roles/{role}/summary', [RoleConfigController::class, 'roleSummary']);
    Route::get('/role-config/permissions-by-module', [RoleConfigController::class, 'permissionsByModule']);
    Route::get('/role-config/permissions-report', [RoleConfigController::class, 'permissionsReport']);
    Route::get('/role-config/dependencies', [RoleConfigController::class, 'dependencies']);

    // User Access Management
    Route::get('/users', [UserAccessController::class, 'index']);
    Route::get('/users/{user}/roles', [UserAccessController::class, 'getRoles']);
    Route::post('/users/{user}/roles', [UserAccessController::class, 'assignRole']);
    Route::delete('/users/{user}/roles/{role}', [UserAccessController::class, 'removeRole']);
    
    Route::get('/users/{user}/permissions', [UserAccessController::class, 'getPermissions']);
    Route::post('/users/{user}/permissions', [UserAccessController::class, 'assignPermission']);
    Route::delete('/users/{user}/permissions/{permission}', [UserAccessController::class, 'removePermission']);

    // ==================== Access Control (config-driven, super admin) ====================
    Route::get('/access-control/definitions', [AccessControlController::class, 'definitions']);
    Route::get('/access-control/users', [AccessControlController::class, 'users']);
    Route::get('/access-control/users/{user}/permissions', [AccessControlController::class, 'userPermissions']);
    Route::put('/access-control/users/{user}/permissions', [AccessControlController::class, 'updatePermissions']);
    Route::post('/access-control/users/{user}/permissions/grant', [AccessControlController::class, 'grantPermission']);
    Route::post('/access-control/users/{user}/permissions/revoke', [AccessControlController::class, 'revokePermission']);
    Route::put('/access-control/users/{user}/dashboard', [AccessControlController::class, 'updateDashboard']);

    Route::post('employees/verify-aadhaar', [\App\Http\Controllers\Api\V1\EmployeeController::class, 'verifyAadhaar']);
    Route::post('employees/{employee}/verify-aadhaar', [\App\Http\Controllers\Api\V1\EmployeeController::class, 'verifyAndSaveAadhaar']);
    Route::apiResource('employees', \App\Http\Controllers\Api\V1\EmployeeController::class);
    Route::get('employees/{employee}/subordinates', [\App\Http\Controllers\Api\V1\EmployeeController::class, 'subordinates']);
    Route::get('employees/{employee}/manager', [\App\Http\Controllers\Api\V1\EmployeeController::class, 'manager']);

    // Employee Documents
    Route::get('documents/expiring', [\App\Http\Controllers\Api\V1\EmployeeDocumentController::class, 'expiring']);
    Route::get('employees/{employee}/documents', [\App\Http\Controllers\Api\V1\EmployeeDocumentController::class, 'index']);
    Route::post('employees/{employee}/documents', [\App\Http\Controllers\Api\V1\EmployeeDocumentController::class, 'store']);
    Route::get('documents/{document}', [\App\Http\Controllers\Api\V1\EmployeeDocumentController::class, 'show']);
    Route::put('documents/{document}', [\App\Http\Controllers\Api\V1\EmployeeDocumentController::class, 'update']);
    Route::delete('documents/{document}', [\App\Http\Controllers\Api\V1\EmployeeDocumentController::class, 'destroy']);
    Route::get('documents/{document}/download', [\App\Http\Controllers\Api\V1\EmployeeDocumentController::class, 'download']);
    Route::get('documents/{document}/preview', [\App\Http\Controllers\Api\V1\EmployeeDocumentController::class, 'preview']);

    // Attendance & Shifts
    Route::apiResource('shifts', \App\Http\Controllers\Api\V1\ShiftController::class);
    Route::get('/attendances', [\App\Http\Controllers\Api\V1\AttendanceController::class, 'index']);
    Route::post('/attendances', [\App\Http\Controllers\Api\V1\AttendanceController::class, 'store']);
    Route::get('/attendances/{attendance}', [\App\Http\Controllers\Api\V1\AttendanceController::class, 'show']);
    Route::put('/attendances/{attendance}', [\App\Http\Controllers\Api\V1\AttendanceController::class, 'update']);
    Route::delete('/attendances/{attendance}', [\App\Http\Controllers\Api\V1\AttendanceController::class, 'destroy']);
    Route::post('/attendance/check-in', [\App\Http\Controllers\Api\V1\AttendanceController::class, 'checkIn']);
    Route::post('/attendance/check-out', [\App\Http\Controllers\Api\V1\AttendanceController::class, 'checkOut']);
    Route::get('/my-attendance', [\App\Http\Controllers\Api\V1\AttendanceController::class, 'myAttendance']);
    Route::get('/my-attendance/monthly', [\App\Http\Controllers\Api\V1\AttendanceController::class, 'myMonthlyReport']);
    Route::get('/attendance/location-audit', [\App\Http\Controllers\Api\V1\AttendanceController::class, 'locationAudit']);

    // Sites / Construction
    Route::apiResource('sites', \App\Http\Controllers\Api\V1\SiteController::class);
    Route::apiResource('buildings', \App\Http\Controllers\Api\V1\BuildingController::class);
    Route::post('buildings/{building}/convert-to-site', [\App\Http\Controllers\Api\V1\BuildingController::class, 'convertToSite']);
    Route::get('employees/{employee}/sites', [\App\Http\Controllers\Api\V1\EmployeeSiteAssignmentController::class, 'index']);
    Route::get('employees/{employee}/sites/history', [\App\Http\Controllers\Api\V1\EmployeeSiteAssignmentController::class, 'history']);
    Route::post('employees/{employee}/sites', [\App\Http\Controllers\Api\V1\EmployeeSiteAssignmentController::class, 'assign']);
    Route::post('employees/{employee}/sites/bulk', [\App\Http\Controllers\Api\V1\EmployeeSiteAssignmentController::class, 'bulkAssign']);
    Route::post('employees/{employee}/sites/transfer', [\App\Http\Controllers\Api\V1\EmployeeSiteAssignmentController::class, 'transfer']);
    Route::delete('employees/{employee}/sites/{site}', [\App\Http\Controllers\Api\V1\EmployeeSiteAssignmentController::class, 'remove']);
    Route::get('employees/{employee}/current-site', [\App\Http\Controllers\Api\V1\EmployeeSiteAssignmentController::class, 'currentSite']);
    Route::get('sites/{site}/employees', [\App\Http\Controllers\Api\V1\EmployeeSiteAssignmentController::class, 'siteEmployees']);

    Route::apiResource('employee-sites', \App\Http\Controllers\EmployeeSiteController::class)->only(['index','store','destroy']);

    // Employee Shift Assignments
    Route::get('employees/{employee}/shift', [\App\Http\Controllers\Api\V1\EmployeeShiftAssignmentController::class, 'index']);
    Route::get('employees/{employee}/shifts/history', [\App\Http\Controllers\Api\V1\EmployeeShiftAssignmentController::class, 'history']);
    Route::post('employees/{employee}/shift', [\App\Http\Controllers\Api\V1\EmployeeShiftAssignmentController::class, 'assign']);
    Route::post('employees/{employee}/shifts/transfer', [\App\Http\Controllers\Api\V1\EmployeeShiftAssignmentController::class, 'transfer']);
    Route::delete('employees/{employee}/shifts/{shift?}', [\App\Http\Controllers\Api\V1\EmployeeShiftAssignmentController::class, 'remove']);
    Route::delete('employees/{employee}/shift', [\App\Http\Controllers\Api\V1\EmployeeShiftAssignmentController::class, 'remove']);
    Route::get('employees/{employee}/current-shift', [\App\Http\Controllers\Api\V1\EmployeeShiftAssignmentController::class, 'currentShift']);
    Route::get('shifts/{shift}/employees', [\App\Http\Controllers\Api\V1\EmployeeShiftAssignmentController::class, 'shiftEmployees']);

    // Daily Reports
    Route::apiResource('daily-reports', DailyReportController::class);
    Route::post('daily-reports/{daily_report}/approve', [DailyReportController::class, 'approve']);
    Route::post('daily-reports/{daily_report}/reject', [DailyReportController::class, 'reject']);
    Route::post('daily-reports/{daily_report}/rework', [DailyReportController::class, 'rework']);

    // Inventory Dashboard (MUST be before /inventory/{inventory} wildcard)
    Route::get('/inventory/dashboard', [InventoryDashboardController::class, 'index']);
    Route::post('/inventory/transaction', [InventoryController::class, 'transaction']);
    Route::get('/inventory/transactions', [InventoryController::class, 'transactions']);
    Route::get('/inventory/transfers', [\App\Http\Controllers\InventoryTransferController::class, 'index']);
    Route::post('/inventory/transfers', [\App\Http\Controllers\InventoryTransferController::class, 'store']);
    Route::put('/inventory/transfers/{transfer}/status', [\App\Http\Controllers\InventoryTransferController::class, 'updateStatus']);
    Route::get('/inventory', [InventoryController::class, 'index']);
    Route::post('/inventory', [InventoryController::class, 'store']);
    Route::get('/inventory/{inventory}', [InventoryController::class, 'show']);
    Route::put('/inventory/{inventory}', [InventoryController::class, 'update']);
    Route::patch('/inventory/{inventory}', [InventoryController::class, 'update']);
    Route::delete('/inventory/{inventory}', [InventoryController::class, 'destroy']);

    // Inventory Categories & Products
    Route::apiResource('categories', \App\Http\Controllers\Api\CategoryController::class);
    Route::apiResource('products', ProductController::class);

    // Inventory Locations (using sites - polymorphic)
    Route::get('/locations', [InventoryLocationController::class, 'index']);
    Route::post('/locations', [InventoryLocationController::class, 'store']);
    Route::get('/locations/{location}', [InventoryLocationController::class, 'show']);
    Route::put('/locations/{location}', [InventoryLocationController::class, 'update']);
    Route::delete('/locations/{location}', [InventoryLocationController::class, 'destroy']);

    // Units
    Route::apiResource('units', UnitController::class);

    // Unit Conversions
    Route::apiResource('unit-conversions', UnitConversionController::class);
    Route::get('/unit-conversions/convert/{from}/{to}/{quantity}', [UnitConversionController::class, 'convert']);

    // Transaction Ledger (must be before wildcard {stock})
    Route::get('/stock/transactions', [TransactionLedgerController::class, 'index']);
    Route::post('/stock/transactions', [TransactionLedgerController::class, 'store']);
    Route::get('/stock/transactions/{transactionLedger}', [TransactionLedgerController::class, 'show']);
    Route::get('/stock/transactions-summary', [TransactionLedgerController::class, 'summary']);

    // Stock Requests (must be before wildcard {stock})
    Route::get('/stock/requests', [StockRequestController::class, 'index']);
    Route::post('/stock/requests', [StockRequestController::class, 'store']);
    Route::get('/stock/requests/{stockRequest}', [StockRequestController::class, 'show']);
    Route::post('/stock/requests/{stockRequest}/approve', [StockRequestController::class, 'approve']);
    Route::post('/stock/requests/{stockRequest}/issue', [StockRequestController::class, 'issue']);
    Route::post('/stock/requests/{stockRequest}/receive', [StockRequestController::class, 'receive']);

    // Product Stock (wildcard {stock} â€” keep at end)
    Route::get('/stock/by-product/{product}', [ProductStockController::class, 'byProduct']);
    Route::get('/stock/by-location/{locationType}/{locationId}', [ProductStockController::class, 'byLocation']);
    Route::get('/stock', [ProductStockController::class, 'index']);
    Route::get('/stock/{stock}', [ProductStockController::class, 'show']);

    // CRM & Sales
    // Purchases Management
    Route::name('purchases.')->group(function () {
        // Purchase orders (CRUD enabled).
        Route::apiResource('purchases/orders', \App\Http\Controllers\PurchaseOrderController::class);
        Route::post('purchases/orders/{id}/approve', [\App\Http\Controllers\PurchaseOrderController::class, 'approve'])->name('orders.approve');
        Route::post('purchases/orders/{id}/reject', [\App\Http\Controllers\PurchaseOrderController::class, 'reject'])->name('orders.reject');
        Route::post('purchases/orders/{id}/confirm-receipt', [\App\Http\Controllers\PurchaseOrderController::class, 'confirmReceipt'])->name('orders.confirm-receipt');
        Route::get('purchases/orders/{id}/pdf', [\App\Http\Controllers\PurchaseOrderController::class, 'generatePDF'])->name('orders.pdf');

        Route::apiResource('purchases/grns', \App\Http\Controllers\GoodsReceiptNoteController::class);
        Route::apiResource('purchases/returns', \App\Http\Controllers\PurchaseReturnController::class);
    });

    // Payments â€” the payments recorded against legacy purchase / sales orders.
    // Retired with the documents they settle (slice 8); reads stay open.
    Route::middleware(\App\Http\Middleware\BlockLegacyDocumentWrites::class)->group(function () {
        Route::apiResource('payments', \App\Http\Controllers\PaymentController::class);
    });

    // Notes and Documents
    Route::apiResource('notes', \App\Http\Controllers\NoteController::class)->only(['store', 'destroy']);
    Route::post('documents', [\App\Http\Controllers\DocumentController::class, 'store']);

    // Sales Management
    Route::name('sales.')->group(function () {
        // Sales orders (CRUD enabled).
        Route::apiResource('sales/orders', \App\Http\Controllers\SalesOrderController::class);
        Route::post('sales/orders/{id}/approve', [\App\Http\Controllers\SalesOrderController::class, 'approve'])->name('orders.approve');
        Route::post('sales/orders/{id}/reject', [\App\Http\Controllers\SalesOrderController::class, 'reject'])->name('orders.reject');
        Route::post('sales/orders/{id}/confirm-delivery', [\App\Http\Controllers\SalesOrderController::class, 'confirmDelivery'])->name('orders.confirm-delivery');

        Route::apiResource('sales/deliveries', \App\Http\Controllers\DeliveryNoteController::class);
        Route::apiResource('sales/returns', \App\Http\Controllers\SalesReturnController::class);
    });

    /*
     * Retired (slice 8) â€” invoices are sales vouchers now, so their write
     * endpoints are closed. `index` / `show` stay open, and so do the pdf /
     * preview / validate / email routes below: sending an existing invoice
     * changes nothing in the books.
     */
    Route::middleware(\App\Http\Middleware\BlockLegacyDocumentWrites::class)->group(function () {
        Route::apiResource('invoices', \App\Http\Controllers\Api\InvoiceController::class);
    });
    Route::get('/invoices/{invoice}/pdf', [\App\Http\Controllers\Api\InvoiceController::class, 'generatePDF']);
    Route::get('/invoices/{invoice}/preview', [\App\Http\Controllers\Api\InvoicePreviewController::class, 'preview']);
    Route::get('/invoices/{invoice}/validate', [\App\Http\Controllers\Api\InvoicePreviewController::class, 'validateInvoice']);
    Route::post('/invoices/{invoice}/email', [\App\Http\Controllers\Api\InvoicePreviewController::class, 'email'])->middleware('throttle:sensitive');

    // HR Organization Structure
    Route::apiResource('departments', \App\Http\Controllers\Api\V1\DepartmentController::class);
    Route::apiResource('designations', \App\Http\Controllers\Api\V1\DesignationController::class);
    // Payroll Management System
    Route::apiResource('salary-structures', SalaryStructureController::class);
    Route::apiResource('payroll-periods', PayrollPeriodController::class);
    
    Route::get('/payroll', [PayrollController::class, 'index']);
    Route::get('/my-payroll', [PayrollController::class, 'myPayroll']);
    Route::get('/payroll/{payroll}', [PayrollController::class, 'show']);
    Route::post('/payroll/generate', [PayrollController::class, 'generate'])->middleware('throttle:sensitive');
    Route::post('/payroll/regenerate', [PayrollController::class, 'regenerate']);
    Route::post('/payroll/{payroll}/approve', [PayrollController::class, 'approve']);
    Route::post('/payroll/{payroll}/lock', [PayrollController::class, 'lock']);
    Route::post('/payroll/{payroll}/unlock', [PayrollController::class, 'unlock']);
    Route::delete('/payroll/{payroll}', [PayrollController::class, 'destroy']);

    Route::get('/payslips', [PayslipController::class, 'index']);
    Route::get('/payslips/{payslip}', [PayslipController::class, 'show']);
    Route::post('/payrolls/{payroll}/payslips/generate', [PayslipController::class, 'generate']);
    Route::get('/payslips/{payslip}/download', [PayslipController::class, 'download']);

    // Finance - petty cash vouchers
    Route::apiResource('cash-vouchers', CashVoucherController::class);
    Route::post('/cash-vouchers/{cash_voucher}/approve', [CashVoucherController::class, 'approve']);
    Route::post('/cash-vouchers/{cash_voucher}/reject', [CashVoucherController::class, 'reject']);
    Route::post('/cash-vouchers/{cash_voucher}/mark-paid', [CashVoucherController::class, 'markPaid']);

    // Finance - Tally-style double-entry accounting
    // /financial-years/current must precede the {financialYear} wildcard.
    Route::get('/financial-years/current', [FinancialYearController::class, 'current']);
    Route::post('/financial-years/{financialYear}/activate', [FinancialYearController::class, 'activate']);
    Route::apiResource('financial-years', FinancialYearController::class);
    Route::apiResource('account-groups', AccountGroupController::class);
    Route::apiResource('ledgers', LedgerAccountController::class);

    // Finance - Tally-style vouchers (Contra, Payment, Receipt, Journal).
    // party-outstanding carries an extra segment so it never shadows
    // /vouchers/{voucher}; it is declared first for clarity anyway.
    Route::get('/vouchers/meta', [VoucherController::class, 'meta']);
    Route::get('/vouchers/products', [VoucherController::class, 'products']);

    /*
     * Warehouse receipt / delivery tracking on item vouchers, plus the read-only
     * stock availability the voucher form shows per line. Declared before the
     * `vouchers/{voucher}` wildcard so the extra segments never get swallowed.
     */
    Route::get('/vouchers/{voucher}/stock-availability', [VoucherController::class, 'stockAvailability']);
    Route::get('/vouchers/{voucher}/receipts', [StockReceiptController::class, 'forVoucher']);
    Route::post('/vouchers/{voucher}/receipts', [StockReceiptController::class, 'store']);

    Route::get('/vouchers/party-outstanding/{ledger}', [VoucherController::class, 'partyOutstanding']);
    Route::apiResource('vouchers', VoucherController::class);

    // Goods received against purchase / debit note vouchers. A receipt may be
    // reversed while the books and the warehouse disagree; the rows are kept.
    Route::get('/stock-receipts', [StockReceiptController::class, 'index']);
    Route::get('/stock-receipts/{receipt}', [StockReceiptController::class, 'show']);
    Route::delete('/stock-receipts/{receipt}', [StockReceiptController::class, 'destroy']);

    // Finance - Bank reconciliation (slice 4). The ledger is bound by id.
    Route::get('/bank-reconciliation', [BankReconciliationController::class, 'index']);
    Route::get('/bank-reconciliation/{ledger}', [BankReconciliationController::class, 'show']);
    Route::post('/bank-reconciliation/{ledger}/reconcile', [BankReconciliationController::class, 'reconcile']);
    Route::post('/bank-reconciliation/{ledger}/unreconcile', [BankReconciliationController::class, 'unreconcile']);

    // Finance - financial report pack (slice 5). The ledger sub-path carries a
    // concrete segment so it can never shadow the static reports below.
    Route::get('/accounting-reports/ledger/{ledger}', [AccountingReportController::class, 'ledgerStatement']);
    Route::get('/accounting-reports/day-book', [AccountingReportController::class, 'dayBook']);
    Route::get('/accounting-reports/outstanding', [AccountingReportController::class, 'outstanding']);
    Route::get('/accounting-reports/profit-loss', [AccountingReportController::class, 'profitAndLoss']);
    Route::get('/accounting-reports/balance-sheet', [AccountingReportController::class, 'balanceSheet']);
    Route::get('/accounting-reports/cash-bank-book', [AccountingReportController::class, 'cashBankBook']);
    Route::get('/accounting-reports/trial-balance', [AccountingReportController::class, 'trialBalance']);
    Route::get('/accounting-reports/receipt-breakdown', [AccountingReportController::class, 'receiptBreakdown']);

    // GSTR-1 outward-supplies return (Excel + JSON for the GST Offline Tool / portal).
    Route::get('/gstr1/preview', [Gstr1Controller::class, 'preview']);
    Route::get('/gstr1/export/excel', [Gstr1Controller::class, 'exportExcel']);
    Route::get('/gstr1/export/json', [Gstr1Controller::class, 'exportJson']);

    // Reports
    Route::get('/reports/sales', [ReportsController::class, 'salesReport']);
    Route::get('/reports/payments', [ReportsController::class, 'paymentReport']);
    Route::get('/reports/attendance', [ReportsController::class, 'attendanceReport']);
    Route::get('/reports/leaves', [ReportsController::class, 'leaveReport']);
    Route::get('/reports/employees', [ReportsController::class, 'employeeReport']);

    // Reports Module (catalog, schedules, generations)
    Route::get('/reports-module/categories', [ReportsModuleController::class, 'categories']);
    Route::get('/reports-module/stats', [ReportsModuleController::class, 'stats']);
    Route::get('/reports-module/reports', [ReportsModuleController::class, 'index']);
    Route::post('/reports-module/reports', [ReportsModuleController::class, 'store']);
    Route::get('/reports-module/reports/{report}', [ReportsModuleController::class, 'show']);
    Route::put('/reports-module/reports/{report}', [ReportsModuleController::class, 'update']);
    Route::delete('/reports-module/reports/{report}', [ReportsModuleController::class, 'destroy']);
    Route::post('/reports-module/reports/{report}/generate', [ReportsModuleController::class, 'generate']);
    Route::get('/reports-module/generations', [ReportsModuleController::class, 'generations']);
    Route::get('/reports-module/generations/{generation}/download', [ReportsModuleController::class, 'downloadGeneration']);
    Route::get('/reports-module/schedules', [ReportsModuleController::class, 'schedules']);
    Route::post('/reports-module/schedules', [ReportsModuleController::class, 'storeSchedule']);
    Route::put('/reports-module/schedules/{schedule}', [ReportsModuleController::class, 'updateSchedule']);
    Route::delete('/reports-module/schedules/{schedule}', [ReportsModuleController::class, 'destroySchedule']);
    Route::post('/reports-module/schedules/{schedule}/toggle', [ReportsModuleController::class, 'toggleSchedule']);

    // Module report pack (declarative registry - see app/Support/Reports).
    // One endpoint serves every report in the application: the catalogue
    // lists what the signed-in user may open, and each report is then run by
    // its own registry key. Access is decided per report, by the permission
    // the report declares.
    Route::get('/module-reports', [ModuleReportController::class, 'catalog']);
    Route::get('/module-reports/{module}/{report}/export', [ModuleReportController::class, 'export']);
    Route::get('/module-reports/{module}/{report}', [ModuleReportController::class, 'run']);

    // Generic Admin Routes (removed - SuperAdmin no longer supported)

    // Company holiday calendar.
    // `/holidays/years` is a static segment, so it has to be declared before
    // the apiResource - whose {holiday} wildcard would otherwise swallow it.
    Route::get('/holidays/years', [HolidayController::class, 'years']);
    Route::apiResource('holidays', HolidayController::class);

    // Leave Types
    Route::apiResource('leave-types', LeaveTypeController::class);

        // Leave Balances
        Route::get('leave-balances', [LeaveBalanceController::class, 'index']);
        Route::post('employees/{employee}/leave-balances/initialize', [LeaveBalanceController::class, 'initialize']);

    // Leave Requests
    Route::apiResource('leave-requests', LeaveController::class);
    Route::get('leave-requests/request/{leave}', [LeaveController::class, 'request']);
    Route::post('leave-requests/{leave}/approve', [LeaveController::class, 'approve']);
    Route::post('leave-requests/{leave}/reject', [LeaveController::class, 'reject']);
    Route::post('leave-requests/{leave}/cancel', [LeaveController::class, 'cancel']);

    // Notifications
    Route::get('/notifications/unread-count', [\App\Http\Controllers\Api\V1\NotificationController::class, 'unreadCount']);
    Route::get('/notifications/modules', [\App\Http\Controllers\Api\V1\NotificationController::class, 'modules']);
    Route::put('/notifications/read-all', [\App\Http\Controllers\Api\V1\NotificationController::class, 'markAllRead']);
    Route::get('/notifications', [\App\Http\Controllers\Api\V1\NotificationController::class, 'index']);
    Route::post('/notifications/send', [\App\Http\Controllers\Api\V1\NotificationController::class, 'send'])->middleware('throttle:notifications');
    Route::put('/notifications/{notification}/read', [\App\Http\Controllers\Api\V1\NotificationController::class, 'markRead']);
    Route::delete('/notifications/{notification}', [\App\Http\Controllers\Api\V1\NotificationController::class, 'destroy']);

    // Chat
    Route::get('/chat/channels', [\App\Http\Controllers\Api\V1\ChatController::class, 'channels']);
    Route::post('/chat/channels', [\App\Http\Controllers\Api\V1\ChatController::class, 'storeChannel']);
    Route::post('/chat/channels/{channel}/members', [\App\Http\Controllers\Api\V1\ChatController::class, 'addMembers']);
    Route::delete('/chat/channels/{channel}/members/{userId}', [\App\Http\Controllers\Api\V1\ChatController::class, 'removeMember']);
    Route::get('/chat/channels/{channel}/messages', [\App\Http\Controllers\Api\V1\ChatController::class, 'messages']);
    Route::post('/chat/channels/{channel}/messages', [\App\Http\Controllers\Api\V1\ChatController::class, 'sendMessage']);
    Route::post('/chat/channels/{channel}/read', [\App\Http\Controllers\Api\V1\ChatController::class, 'markRead']);
    Route::post('/chat/channels/{channel}/typing', [\App\Http\Controllers\Api\V1\ChatController::class, 'typing']);
    Route::get('/chat/channels/{channel}/members', [\App\Http\Controllers\Api\V1\ChatController::class, 'members']);

    // My Leave Requests (employee self-service)
    Route::get('/my-leave-requests', [LeaveController::class, 'myLeaves']);
    Route::post('/my-leave-requests', [LeaveController::class, 'myStore']);

    // My Leave Balances (employee self-service)
    Route::get('/my-leave-balances', [LeaveBalanceController::class, 'myBalances']);

    // ==================== Sales & Building Survey Module ====================

    // Dashboard Stats
    Route::get('/sales/dashboard', [\App\Http\Controllers\Api\V1\BuildingDetailController::class, 'dashboardStats']);

    // Building Statuses
    Route::get('/building-statuses', [\App\Http\Controllers\Api\V1\BuildingDetailController::class, 'statuses']);
    Route::post('/buildings/{building}/statuses', [\App\Http\Controllers\Api\V1\BuildingDetailController::class, 'assignStatus']);
    Route::delete('/buildings/{building}/statuses/{buildingStatus}', [\App\Http\Controllers\Api\V1\BuildingDetailController::class, 'removeStatus']);

    // Building Wings
    Route::get('/buildings/{building}/wings', [\App\Http\Controllers\Api\V1\BuildingDetailController::class, 'wings']);
    Route::post('/buildings/{building}/wings', [\App\Http\Controllers\Api\V1\BuildingDetailController::class, 'storeWing']);
    Route::put('/buildings/{building}/wings/{wing}', [\App\Http\Controllers\Api\V1\BuildingDetailController::class, 'updateWing']);
    Route::delete('/buildings/{building}/wings/{wing}', [\App\Http\Controllers\Api\V1\BuildingDetailController::class, 'destroyWing']);

    // Floors
    Route::get('/buildings/{building}/floors', [\App\Http\Controllers\Api\V1\BuildingDetailController::class, 'floors']);
    Route::post('/buildings/{building}/floors', [\App\Http\Controllers\Api\V1\BuildingDetailController::class, 'storeFloor']);
    Route::put('/buildings/{building}/floors/{floor}', [\App\Http\Controllers\Api\V1\BuildingDetailController::class, 'updateFloor']);
    Route::delete('/buildings/{building}/floors/{floor}', [\App\Http\Controllers\Api\V1\BuildingDetailController::class, 'destroyFloor']);

    // Flats
    Route::get('/buildings/{building}/flats', [\App\Http\Controllers\Api\V1\BuildingDetailController::class, 'flats']);
    Route::post('/buildings/{building}/flats', [\App\Http\Controllers\Api\V1\BuildingDetailController::class, 'storeFlat']);
    Route::put('/buildings/{building}/flats/{flat}', [\App\Http\Controllers\Api\V1\BuildingDetailController::class, 'updateFlat']);
    Route::delete('/buildings/{building}/flats/{flat}', [\App\Http\Controllers\Api\V1\BuildingDetailController::class, 'destroyFlat']);

    // Room (flat) Product Details â€” available only after conversion to a site
    Route::get('/buildings/{building}/flat-products', [\App\Http\Controllers\Api\V1\BuildingDetailController::class, 'flatProducts']);
    Route::post('/buildings/{building}/flat-products', [\App\Http\Controllers\Api\V1\BuildingDetailController::class, 'storeFlatProduct']);
    Route::put('/buildings/{building}/flat-products/{flatProduct}', [\App\Http\Controllers\Api\V1\BuildingDetailController::class, 'updateFlatProduct']);
    Route::delete('/buildings/{building}/flat-products/{flatProduct}', [\App\Http\Controllers\Api\V1\BuildingDetailController::class, 'destroyFlatProduct']);

    // Building Rooms & Components (designer/admin) - available for all buildings
    Route::get('/buildings/{building}/rooms', [\App\Http\Controllers\Api\V1\BuildingDetailController::class, 'rooms']);
    Route::post('/buildings/{building}/rooms', [\App\Http\Controllers\Api\V1\BuildingDetailController::class, 'storeRoom']);
    Route::post('/buildings/{building}/rooms/bulk', [\App\Http\Controllers\Api\V1\BuildingDetailController::class, 'storeRoomsBulk']);
    Route::post('/buildings/{building}/rooms/copy', [\App\Http\Controllers\Api\V1\BuildingDetailController::class, 'copyRoomsToFlats']);
    Route::put('/buildings/{building}/rooms/{room}', [\App\Http\Controllers\Api\V1\BuildingDetailController::class, 'updateRoom']);
    Route::delete('/buildings/{building}/rooms/{room}', [\App\Http\Controllers\Api\V1\BuildingDetailController::class, 'destroyRoom']);
    Route::get('/buildings/{building}/room-products', [\App\Http\Controllers\Api\V1\BuildingDetailController::class, 'roomProducts']);
    Route::post('/buildings/{building}/room-products', [\App\Http\Controllers\Api\V1\BuildingDetailController::class, 'storeRoomProduct']);
    Route::post('/buildings/{building}/room-products/bulk', [\App\Http\Controllers\Api\V1\BuildingDetailController::class, 'storeRoomProductsBulk']);
    Route::put('/buildings/{building}/room-products/{roomProduct}', [\App\Http\Controllers\Api\V1\BuildingDetailController::class, 'updateRoomProduct']);
    Route::put('/buildings/{building}/room-products/{roomProduct}/verify', [\App\Http\Controllers\Api\V1\BuildingDetailController::class, 'verifyRoomProduct']);
    Route::delete('/buildings/{building}/room-products/{roomProduct}', [\App\Http\Controllers\Api\V1\BuildingDetailController::class, 'destroyRoomProduct']);
    Route::get('/buildings/{building}/room-components-summary', [\App\Http\Controllers\Api\V1\BuildingDetailController::class, 'roomComponentsSummary']);

    // Fire Systems
    Route::get('/buildings/{building}/fire-systems', [\App\Http\Controllers\Api\V1\BuildingDetailController::class, 'fireSystems']);
    Route::post('/buildings/{building}/fire-systems', [\App\Http\Controllers\Api\V1\BuildingDetailController::class, 'storeFireSystem']);
    Route::put('/buildings/{building}/fire-systems/{fireSystem}', [\App\Http\Controllers\Api\V1\BuildingDetailController::class, 'updateFireSystem']);
    Route::delete('/buildings/{building}/fire-systems/{fireSystem}', [\App\Http\Controllers\Api\V1\BuildingDetailController::class, 'destroyFireSystem']);

    // Fire Extinguishers
    Route::get('/extinguishers', [\App\Http\Controllers\Api\V1\FireExtinguisherController::class, 'index']);
    Route::post('/extinguishers', [\App\Http\Controllers\Api\V1\FireExtinguisherController::class, 'store']);
    Route::put('/extinguishers/{fireSystem}', [\App\Http\Controllers\Api\V1\FireExtinguisherController::class, 'update']);
    Route::delete('/extinguishers/{fireSystem}', [\App\Http\Controllers\Api\V1\FireExtinguisherController::class, 'destroy']);

    // Extinguisher refill tracking
    Route::get('/extinguishers/{fireSystem}/movements', [\App\Http\Controllers\Api\V1\FireExtinguisherController::class, 'movements']);
    Route::post('/extinguishers/{fireSystem}/take-for-refilling', [\App\Http\Controllers\Api\V1\FireExtinguisherController::class, 'takeForRefilling']);
    Route::post('/extinguishers/{fireSystem}/return-from-refilling', [\App\Http\Controllers\Api\V1\FireExtinguisherController::class, 'returnFromRefilling']);
    Route::post('/extinguishers/{fireSystem}/mark-status', [\App\Http\Controllers\Api\V1\FireExtinguisherController::class, 'markStatus']);
    Route::post('/extinguishers/{fireSystem}/restore', [\App\Http\Controllers\Api\V1\FireExtinguisherController::class, 'restore']);

    // Fire Extinguisher Certificates (per building)
    Route::get('/extinguishers/certificates', [\App\Http\Controllers\Api\V1\FireExtinguisherController::class, 'listCertificates']);
    Route::post('/extinguishers/certificates', [\App\Http\Controllers\Api\V1\FireExtinguisherController::class, 'uploadCertificate']);
    Route::get('/extinguishers/certificates/{document}/download', [\App\Http\Controllers\Api\V1\FireExtinguisherController::class, 'downloadCertificate']);
    Route::delete('/extinguishers/certificates/{document}', [\App\Http\Controllers\Api\V1\FireExtinguisherController::class, 'deleteCertificate']);

    // Quotations / BOQ
    Route::get('/quotations', [\App\Http\Controllers\Api\V1\QuotationController::class, 'index']);
    Route::post('/quotations', [\App\Http\Controllers\Api\V1\QuotationController::class, 'store']);
    Route::get('/quotations/{quotation}', [\App\Http\Controllers\Api\V1\QuotationController::class, 'show']);
    Route::put('/quotations/{quotation}', [\App\Http\Controllers\Api\V1\QuotationController::class, 'update']);
    Route::delete('/quotations/{quotation}', [\App\Http\Controllers\Api\V1\QuotationController::class, 'destroy']);
    Route::get('/quotations/{quotation}/pdf', [\App\Http\Controllers\Api\V1\QuotationController::class, 'pdf']);

    // Building Contacts
    Route::get('/buildings/{building}/contacts', [\App\Http\Controllers\Api\V1\BuildingDetailController::class, 'contacts']);
    Route::post('/buildings/{building}/contacts', [\App\Http\Controllers\Api\V1\BuildingDetailController::class, 'storeContact']);
    Route::put('/buildings/{building}/contacts/{contact}', [\App\Http\Controllers\Api\V1\BuildingDetailController::class, 'updateContact']);
    Route::delete('/buildings/{building}/contacts/{contact}', [\App\Http\Controllers\Api\V1\BuildingDetailController::class, 'destroyContact']);

    // Building AMCs
    Route::get('/buildings/{building}/amcs', [\App\Http\Controllers\Api\V1\BuildingDetailController::class, 'amcs']);
    Route::post('/buildings/{building}/amcs', [\App\Http\Controllers\Api\V1\BuildingDetailController::class, 'storeAmc']);
    Route::put('/buildings/{building}/amcs/{amc}', [\App\Http\Controllers\Api\V1\BuildingDetailController::class, 'updateAmc']);
    Route::delete('/buildings/{building}/amcs/{amc}', [\App\Http\Controllers\Api\V1\BuildingDetailController::class, 'destroyAmc']);

    // Building Site Visits, Follow-ups, Opportunities, Invoices
    Route::get('/buildings/{building}/site-visits', [\App\Http\Controllers\Api\V1\BuildingDetailController::class, 'siteVisits']);
    Route::get('/buildings/{building}/follow-ups', [\App\Http\Controllers\Api\V1\BuildingDetailController::class, 'followUps']);
    Route::get('/buildings/{building}/opportunities', [\App\Http\Controllers\Api\V1\BuildingDetailController::class, 'opportunities']);
    Route::get('/buildings/{building}/invoices', [\App\Http\Controllers\Api\V1\BuildingDetailController::class, 'invoices']);

    // Site Visits
    Route::get('/site-visits', [\App\Http\Controllers\Api\V1\SiteVisitController::class, 'index']);
    Route::post('/site-visits', [\App\Http\Controllers\Api\V1\SiteVisitController::class, 'store']);
    Route::get('/site-visits/{siteVisit}', [\App\Http\Controllers\Api\V1\SiteVisitController::class, 'show']);
    Route::put('/site-visits/{siteVisit}', [\App\Http\Controllers\Api\V1\SiteVisitController::class, 'update']);
    Route::delete('/site-visits/{siteVisit}', [\App\Http\Controllers\Api\V1\SiteVisitController::class, 'destroy']);
    Route::post('/site-visits/{siteVisit}/photos', [\App\Http\Controllers\Api\V1\SiteVisitController::class, 'uploadPhotos']);
    Route::delete('/site-visits/{siteVisit}/photos/{photo}', [\App\Http\Controllers\Api\V1\SiteVisitController::class, 'deletePhoto']);
    Route::post('/site-visits/{siteVisit}/voice-notes', [\App\Http\Controllers\Api\V1\SiteVisitController::class, 'uploadVoiceNotes']);
    Route::delete('/site-visits/{siteVisit}/voice-notes/{voiceNote}', [\App\Http\Controllers\Api\V1\SiteVisitController::class, 'deleteVoiceNote']);

    // Opportunities
    Route::get('/opportunities', [\App\Http\Controllers\Api\V1\OpportunityController::class, 'index']);
    Route::post('/opportunities', [\App\Http\Controllers\Api\V1\OpportunityController::class, 'store']);
    Route::get('/opportunities/{opportunity}', [\App\Http\Controllers\Api\V1\OpportunityController::class, 'show']);
    Route::put('/opportunities/{opportunity}', [\App\Http\Controllers\Api\V1\OpportunityController::class, 'update']);
    Route::delete('/opportunities/{opportunity}', [\App\Http\Controllers\Api\V1\OpportunityController::class, 'destroy']);

    // Follow-ups
    Route::get('/follow-ups', [\App\Http\Controllers\Api\V1\FollowUpController::class, 'index']);
    Route::post('/follow-ups', [\App\Http\Controllers\Api\V1\FollowUpController::class, 'store']);
    Route::get('/follow-ups/{followUp}', [\App\Http\Controllers\Api\V1\FollowUpController::class, 'show']);
    Route::put('/follow-ups/{followUp}', [\App\Http\Controllers\Api\V1\FollowUpController::class, 'update']);
    Route::delete('/follow-ups/{followUp}', [\App\Http\Controllers\Api\V1\FollowUpController::class, 'destroy']);
    Route::post('/follow-ups/{followUp}/complete', [\App\Http\Controllers\Api\V1\FollowUpController::class, 'markComplete']);
    Route::get('/my-follow-ups', [\App\Http\Controllers\Api\V1\FollowUpController::class, 'myFollowUps']);

    // Sales Documents
    Route::get('/sales-documents', [\App\Http\Controllers\Api\V1\SalesDocumentController::class, 'index']);
    Route::post('/sales-documents', [\App\Http\Controllers\Api\V1\SalesDocumentController::class, 'store']);
    Route::get('/sales-documents/{salesDocument}', [\App\Http\Controllers\Api\V1\SalesDocumentController::class, 'show']);
    Route::get('/sales-documents/{salesDocument}/download', [\App\Http\Controllers\Api\V1\SalesDocumentController::class, 'download']);
    Route::delete('/sales-documents/{salesDocument}', [\App\Http\Controllers\Api\V1\SalesDocumentController::class, 'destroy']);

    // Issue Reports (employees reporting app issues with screenshots)
    Route::get('/issue-reports', [\App\Http\Controllers\Api\V1\IssueReportController::class, 'index']);
    Route::post('/issue-reports', [\App\Http\Controllers\Api\V1\IssueReportController::class, 'store']);
    Route::get('/issue-reports/{issueReport}', [\App\Http\Controllers\Api\V1\IssueReportController::class, 'show']);
    Route::put('/issue-reports/{issueReport}', [\App\Http\Controllers\Api\V1\IssueReportController::class, 'update']);
    Route::delete('/issue-reports/{issueReport}', [\App\Http\Controllers\Api\V1\IssueReportController::class, 'destroy']);

    // Activity Logs
    Route::post('/activity-logs/batch', [\App\Http\Controllers\Api\V1\ActivityLogController::class, 'batch']);
    Route::get('/activity-logs', [\App\Http\Controllers\Api\V1\ActivityLogController::class, 'index']);
    Route::get('/activity-logs/{activityLog}', [\App\Http\Controllers\Api\V1\ActivityLogController::class, 'show']);

    // Reports
    Route::get('/reports/building/{building}', [\App\Http\Controllers\Api\V1\ReportController::class, 'buildingReport']);
    Route::get('/reports/opportunities', [\App\Http\Controllers\Api\V1\ReportController::class, 'opportunityReport']);

});

});

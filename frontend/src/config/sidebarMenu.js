import {
  LayoutDashboard, Users, Calendar, ClipboardList, MapPin, Clock, FileText, Briefcase,
  DollarSign, Layers, Package, Boxes, Warehouse, ShoppingCart, Shield, Settings,
  Ruler, GitCompare, Move3D, FileSpreadsheet, FileClock, FileInput, Building2,
  TrendingUp, Target, Bell, BarChart3, PenTool, Flame, LifeBuoy, Wallet,
  BookOpen, ListTree, CalendarRange, ArrowLeftRight, Banknote, Receipt, ScrollText,
  Landmark, Calculator, PackageCheck, CalendarDays, UserPlus,ShoppingBag, History
} from 'lucide-react';
import { VOUCHER_SHORTCUTS } from './voucherShortcuts';

/* Tally's voucher keys, resolved by voucher type (config/voucherShortcuts.js)
 * so the sidebar hints and the shortcut handler can never drift apart. */
const VOUCHER_KEYS = Object.fromEntries(VOUCHER_SHORTCUTS.map((s) => [s.type, s.combo]));

/*
 * Sidebar menu is now permission-first.
 *
 * Every item that requires access declares the canonical permission name(s)
 * needed to view it. In nearly all cases that is "<module>.view".
 *
 *   - "public" items (self-service, dashboard) have permissions: ['*'].
 *   - Access Control is restricted to super admins / access-control.manage.
 *
 * canAccess() in DashboardLayout resolves an item using the user's permission
 * list ONLY. Role names are no longer used for permission decisions.
 *
 * A flag can additionally declare visibility rules that permissions cannot
 * express. Currently supported:
 *
 *   - hideForAdmin: true   hidden for users holding the Admin role (or the
 *                          super-admin flag); for admins the role dashboard
 *                          already covers everything, so the self-scoped
 *                          "My Dashboard" is redundant.
 *
 *   - hideForPersonal: true hidden for anyone whose "Dashboard" entry already
 *                          IS the personal dashboard (i.e. they hold no
 *                          dashboard.<type> grant). Without it a basic
 *                          employee sees two entries pointing at identical
 *                          content, and pressing "Dashboard" looks like a
 *                          redirect to "My Dashboard".
 *
 * Permission names here MUST match config/access.php in the backend.
 */
export const menuCategories = [
  {
    title: 'Overview',
    items: [
      { name: 'Dashboard', path: '/dashboard', icon: LayoutDashboard, permissions: ['*'] },
      { name: 'My Dashboard', path: '/dashboard/my-dashboard', icon: LayoutDashboard, permissions: ['*'], hideForAdmin: true, hideForPersonal: true },
    ],
  },
  {
    title: 'Human Resources',
    items: [
      { name: 'Employees', path: '/dashboard/employees', icon: Users, permissions: ['employees.view'] },
      { name: 'Attendance', path: '/dashboard/attendance', icon: Calendar, permissions: ['attendance.view'] },
      { name: 'My Attendance', path: '/dashboard/my-attendance', icon: MapPin, permissions: ['*'] },
      { name: 'Shifts', path: '/dashboard/shifts', icon: Clock, permissions: ['shifts.view'] },
      { name: 'Daily Reports', path: '/dashboard/daily-reports', icon: FileText, permissions: ['*'] },
      { name: 'Leave', path: '/dashboard/leave-management', icon: Briefcase, permissions: ['leaves.approve', 'leaves.reject'] },
      { name: 'My Leaves', path: '/dashboard/my-leaves', icon: FileText, permissions: ['*'] },
      { name: 'Holidays', path: '/dashboard/holidays', icon: CalendarDays, permissions: ['holidays.view'] },
    ],
  },
  {
    title: 'Payroll',
    items: [
      { name: 'Payroll Dashboard', path: '/dashboard/payroll', icon: DollarSign, permissions: ['payroll.view'] },
      { name: 'Salary Structures', path: '/dashboard/salary-structures', icon: DollarSign, permissions: ['salary-structures.view'] },
      { name: 'Payroll Periods', path: '/dashboard/period-payroll', icon: Calendar, permissions: ['payroll.manage'] },
      { name: 'Process Payroll', path: '/dashboard/process-payroll', icon: ClipboardList, permissions: ['payroll.manage'] },
      { name: 'My Payroll', path: '/dashboard/my-payroll', icon: FileText, permissions: ['*'] },
    ],
  },
  {
    title: 'Finance',
    items: [
      { name: 'Cash Vouchers', path: '/dashboard/cash-vouchers', icon: Wallet, permissions: ['cash-vouchers.view'] },
      { name: 'Chart of Accounts', path: '/dashboard/accounting/chart-of-accounts', icon: BookOpen, permissions: ['account-groups.view'] },
      { name: 'Ledgers', path: '/dashboard/accounting/ledgers', icon: ListTree, permissions: ['ledgers.view'] },
      { name: 'Contra', path: '/dashboard/accounting/contra', icon: ArrowLeftRight, permissions: ['contra.view'], keyHint: VOUCHER_KEYS.contra },
      { name: 'Payment', path: '/dashboard/accounting/payment', icon: Banknote, permissions: ['payment-vouchers.view'], keyHint: VOUCHER_KEYS.payment },
      { name: 'Receipt', path: '/dashboard/accounting/receipt', icon: Receipt, permissions: ['receipt-vouchers.view'], keyHint: VOUCHER_KEYS.receipt },
      { name: 'Journal', path: '/dashboard/accounting/journal', icon: ScrollText, permissions: ['journal.view'], keyHint: VOUCHER_KEYS.journal },
      { name: 'Purchase Orders', path: '/dashboard/purchases', icon: ClipboardList, permissions: ['purchase-orders.view'] },
      { name: 'Purchase', path: '/dashboard/accounting/purchase', icon: ShoppingCart, permissions: ['purchase-vouchers.view'], keyHint: VOUCHER_KEYS.purchase },
      { name: 'Sales Orders', path: '/dashboard/sales', icon: ShoppingBag, permissions: ['sales-orders.view'] },
      { name: 'Sales', path: '/dashboard/accounting/sales', icon: TrendingUp, permissions: ['sales-vouchers.view'], keyHint: VOUCHER_KEYS.sales },
      { name: 'Credit Note', path: '/dashboard/accounting/credit-note', icon: FileInput, permissions: ['credit-notes.view'], keyHint: VOUCHER_KEYS['credit-note'] },
      { name: 'Debit Note', path: '/dashboard/accounting/debit-note', icon: FileSpreadsheet, permissions: ['debit-notes.view'], keyHint: VOUCHER_KEYS['debit-note'] },
      { name: 'Bank Reconciliation', path: '/dashboard/accounting/bank-reconciliation', icon: Landmark, permissions: ['bank-reconciliation.view'] },
      { name: 'Financial Reports', path: '/dashboard/accounting/reports', icon: Calculator, permissions: ['finance-reports.view'] },
      { name: 'GSTR-1', path: '/dashboard/accounting/reports/gstr-1', icon: FileSpreadsheet, permissions: ['finance-reports.view'] },
      { name: 'Financial Years', path: '/dashboard/accounting/financial-years', icon: CalendarRange, permissions: ['financial-years.view'] },
    ],
  },
  {
    title: 'Organization',
    items: [
      { name: 'Departments', path: '/dashboard/departments', icon: Layers, permissions: ['departments.view'] },
      { name: 'Designations', path: '/dashboard/designations', icon: Briefcase, permissions: ['designations.view'] },
      { name: 'Sites', path: '/dashboard/sites', icon: MapPin, permissions: ['sites.view'] },
      { name: 'Site Assignments', path: '/dashboard/site-assignments', icon: UserPlus, permissions: ['sites.assign'] },
    ],
  },
  {
    title: 'Sales & Survey',
    items: [
      { name: 'Sales Dashboard', path: '/dashboard/sales-dashboard', icon: BarChart3, permissions: ['buildings.view'] },
      { name: 'Buildings', path: '/dashboard/buildings', icon: Building2, permissions: ['buildings.view'] },
      { name: 'Room Components', path: '/dashboard/room-components', icon: Package, permissions: ['buildings.view', 'room-components.view'] },
      { name: 'Fire Extinguishers', path: '/dashboard/extinguishers', icon: Flame, permissions: ['extinguishers.view'] },
      { name: 'Quotations / BOQ', path: '/dashboard/quotations', icon: FileText, permissions: ['quotations.view'] },
      { name: 'Buildings Map', path: '/dashboard/buildings-map', icon: MapPin, permissions: ['buildings.view'] },
      { name: 'Site Visits', path: '/dashboard/site-visits', icon: Calendar, permissions: ['buildings.view'] },
      { name: 'Opportunities', path: '/dashboard/opportunities', icon: Target, permissions: ['buildings.view'] },
      { name: 'Follow-ups', path: '/dashboard/follow-ups', icon: Bell, permissions: ['buildings.view'] },
    ],
  },
  {
    title: 'Inventory',
    items: [
      { name: 'Dashboard', path: '/dashboard/inventory', icon: LayoutDashboard, permissions: ['inventory.view'] },
      // Gated on `products.view` only. The BOQ section also hands out a
      // read-only `boq-products.view` grant (see config/access.php) so BOQ
      // users can pick products without this entry appearing.
      { name: 'Products', path: '/dashboard/products', icon: Boxes, permissions: ['products.view'] },
      { name: 'Categories', path: '/dashboard/categories', icon: Layers, permissions: ['categories.view'] },
      { name: 'Locations', path: '/dashboard/inventory/locations', icon: MapPin, permissions: ['inventory-locations.view'] },
      { name: 'Units', path: '/dashboard/inventory/units', icon: Ruler, permissions: ['units.view'] },
      { name: 'Conversions', path: '/dashboard/inventory/conversions', icon: GitCompare, permissions: ['unit-conversions.view'] },
      { name: 'Stock', path: '/dashboard/inventory/stock', icon: Package, permissions: ['stock.view'] },
      { name: 'Goods Receipts', path: '/dashboard/inventory/receipts', icon: PackageCheck, permissions: ['stock-receipts.view'] },
      { name: 'Transfers', path: '/dashboard/inventory/transfers', icon: Move3D, permissions: ['stock-transfers.view'] },
      { name: 'Transactions', path: '/dashboard/inventory/transactions', icon: FileSpreadsheet, permissions: ['stock-transactions.view'] },
      { name: 'Stock Requests', path: '/dashboard/inventory/requests', icon: FileInput, permissions: ['stock-requests.view'] },
    ],
  },
  {
    title: 'Masters',
    items: [],
  },
  {
    title: 'System',
    items: [
      { name: 'Reports', path: '/dashboard/reports', icon: ClipboardList, permissions: ['reports.view'] },
      { name: 'Issue Reports', path: '/dashboard/issue-reports', icon: LifeBuoy, permissions: ['issue-reports.update'] },
      { name: 'Access Control', path: '/dashboard/access-control', icon: Shield, permissions: ['access-control.manage', '__super_admin__'] },
      { name: 'Attendance Correction', path: '/dashboard/attendance-correction', icon: FileClock, permissions: ['*'], onlyForAttendanceCorrector: true },
      { name: 'Activity Logs', path: '/dashboard/activity-logs', icon: History, permissions: ['__super_admin__'] },
    ],
  },
];

/**
 * Every role dashboard type, i.e. everything except the personal one.
 * `dashboard.employee` is deliberately absent: it is baseline for every
 * account, so it can never tell us whether the user has a distinct role
 * dashboard.
 *
 * Mirrors DashboardService::TYPES in the backend minus 'employee'.
 */
export const ROLE_DASHBOARD_TYPES = [
  'admin',
  'executive',
  'hr',
  'finance',
  'inventory',
  'production',
  'sales',
  'it',
  'design',
];

import { Link, useLocation, Outlet, Routes, Route, useNavigate, Navigate } from 'react-router-dom';
import { useAuthStore } from '../../store/authStore';
import { can, isSuperAdmin as isSuperAdminUser, canCorrectAttendance } from '../../utils/permissions';
import { useState, useEffect, useRef } from 'react';
import api from '../../services/api';
import { 
  Menu, X, LogOut, ChevronDown, 
  Home, Users, Settings, Package, ShoppingCart, 
  FileText, Activity, ShieldAlert, Truck, ChevronLeft,
  ChevronRight, ArrowLeft, ArrowRight, Wallet, Calculator,
  LifeBuoy, Fingerprint, Calendar, DollarSign, PenTool, Key,
  Shield, Network, HardHat, FileSignature, MapPin, Search, Plus,
  LayoutDashboard, ShoppingBag, Layers, Building, Factory, Pickaxe, UserCheck, 
  HelpCircle, MoreVertical, Sliders, User, 
  Lock, Globe, BellRing, Database, Smartphone, ShieldCheck, Mail, WifiOff, Download
} from 'lucide-react';
import { menuCategories, ROLE_DASHBOARD_TYPES } from '../../config/sidebarMenu';
import PermissionGuard from '../Guards/PermissionGuard';
import AccessDenied from '../Guards/AccessDenied';
import ShortcutKey from '../Accounting/ShortcutKey';
import { useVoucherShortcuts } from '../../hooks/useVoucherShortcuts';
import { shortcutsLiveFor } from '../../config/voucherShortcuts';

// Import all pages
import DashboardRenderer from '../Dashboard/DashboardRenderer';
import InventoryDashboard from '../../pages/Inventory/InventoryDashboard';
import InventoryDetail from '../../pages/Inventory/InventoryDetail';
import ProductCatalog from '../../pages/Products/ProductCatalog';
import ProductDetail from '../../pages/Products/ProductDetail';
import EmployeesPage from '../../pages/Employees/EmployeesPage';
import EmployeeDetail from '../../pages/Employees/EmployeeDetail';
import DepartmentsPage from '../../pages/Departments/DepartmentsPage';
import DesignationsPage from '../../pages/Designations/DesignationsPage';
import PermissionManagement from '../../pages/Admin/PermissionManagement';
import RoleList from '../../pages/Admin/Roles/RoleList';
import RoleForm from '../../pages/Admin/Roles/RoleForm';
import AccessControl from '../../pages/Admin/AccessControl';
import ActivityLogsPage from '../../pages/Admin/ActivityLogsPage';
import AttendanceCorrectionPage from '../../pages/Admin/AttendanceCorrectionPage';
import PermissionList from '../../pages/Admin/Permissions/PermissionList';
import PermissionForm from '../../pages/Admin/Permissions/PermissionForm';
import { usePwaInstall } from '@/hooks/usePwaInstall';
import OfflineBanner from '../Pwa/OfflineBanner';
import InstallBanner from '../Pwa/InstallBanner';
import PurchaseOrdersPage from '../../pages/Purchases/PurchaseOrdersPage';
import PurchaseOrderDetail from '../../pages/Purchases/PurchaseOrderDetail';
import SalesOrdersPage from '../../pages/Sales/SalesOrdersPage';
import SalesOrderDetail from '../../pages/Sales/SalesOrderDetail';
import CategoryDirectory from '../../pages/Categories/CategoryDirectory';
import InvoiceList from '../../pages/Sales/InvoiceList';
import InvoiceBuilder from '../../pages/Sales/InvoiceBuilder';
import InvoicePreviewPage from '../../pages/Sales/InvoicePreviewPage';
import Attendance from '../../pages/Attendance/Attendance';
import EmployeeDashboard from '../../pages/Attendance/EmployeeDashboard';
import EmployeeAttendanceHistory from '../../pages/Attendance/EmployeeAttendanceHistory';
import SalaryStructuresPage from '../../pages/Payroll/SalaryStructuresPage';
import PayrollPeriodsPage from '../../pages/Payroll/PayrollPeriodsPage';
import PayrollGenerationPage from '../../pages/Payroll/PayrollGenerationPage';
import PayrollDashboardPage from '../../pages/Payroll/PayrollDashboardPage';
import EmployeePayrollPage from '../../pages/Payroll/EmployeePayrollPage';
import PayslipPage from '../../pages/Payroll/PayslipPage';
import CashVouchersPage from '../../pages/Finance/CashVouchersPage';
import ChartOfAccountsPage from '../../pages/Finance/ChartOfAccountsPage';
import FinancialYearsPage from '../../pages/Finance/FinancialYearsPage';
import VoucherRegisterPage from '../../pages/Finance/VoucherRegisterPage';
import VoucherFormPage from '../../pages/Finance/VoucherFormPage';
import VoucherFormSwitch from '../../pages/Finance/VoucherFormSwitch';
import BankReconciliationPage from '../../pages/Finance/BankReconciliationPage';
import FinanceReportsPage from '../../pages/Finance/FinanceReportsPage';
import Sites from '@/pages/Sites/Sites';
import SiteDetail from '@/pages/Sites/SiteDetail';
import SiteAssignments from '@/pages/Sites/SiteAssignments';
import Buildings from '@/pages/Buildings/Buildings';
import RoomComponents from '@/pages/Buildings/RoomComponents';
import FireExtinguishers from '@/pages/FireExtinguishers/FireExtinguishers';
import QuotationsPage from '@/pages/Quotations/QuotationsPage';
import ChatPage from '@/pages/Chat/ChatPage';
import NotificationBell from '../Notifications/NotificationBell';
import IssueReportButton from '../IssueReports/IssueReportButton';
import IssueReportsPage from '../../pages/Support/IssueReportsPage';
import NotificationsPage from '../../pages/Notifications/NotificationsPage';
import ShiftListPage from '../../pages/Attendance/ShiftListPage';
import DailyReportsPage from '../../pages/DailyReports/DailyReportsPage';
import DailyReportDetail from '../../pages/DailyReports/DailyReportDetail';
import DailyReportForm from '../../pages/DailyReports/DailyReportForm';
import LeaveDashboardPage from '../../pages/LeaveManagement/LeaveDashboardPage';
import HolidaysPage from '../../pages/Holidays/HolidaysPage';
import LeaveTypesPage from '../../pages/LeaveManagement/LeaveTypesPage';
import LeaveBalancesPage from '../../pages/LeaveManagement/LeaveBalancesPage';
import LeaveRequestsPage from '../../pages/LeaveManagement/LeaveRequestsPage';
import LeaveRequestForm from '../../pages/LeaveManagement/LeaveRequestForm';
import LeaveApprovalPage from '../../pages/LeaveManagement/LeaveApprovalPage';
import MyLeaveRequestsPage from '../../pages/LeaveManagement/MyLeaveRequestsPage';
import MyLeaveRequestForm from '../../pages/LeaveManagement/MyLeaveRequestForm';
import MyLeaveDetailPage from '../../pages/LeaveManagement/MyLeaveDetailPage';

// Sales & Building Survey Module
import SalesDashboard from '../../pages/Sales/SalesDashboard';
import SiteVisits from '../../pages/Sales/SiteVisits';
import SiteVisitDetail from '../../pages/Sales/SiteVisitDetail';
import NewSiteVisit from '../../pages/Sales/NewSiteVisit';
import Opportunities from '../../pages/Sales/Opportunities';
import OpportunityDetail from '../../pages/Sales/OpportunityDetail';
import NewOpportunity from '../../pages/Sales/NewOpportunity';
import FollowUps from '../../pages/Sales/FollowUps';
import NewFollowUp from '../../pages/Sales/NewFollowUp';
import BuildingSurveyDetail from '../../pages/Sales/BuildingDetail';
import BuildingsMap from '../../pages/Sales/components/BuildingsMap';

// Inventory Management Pages
import LocationsPage from '../../pages/Inventory/Locations/LocationsPage';
import LocationDetail from '../../pages/Inventory/Locations/LocationDetail';
import UnitsPage from '../../pages/Inventory/Units/UnitsPage';
import ConversionsPage from '../../pages/Inventory/Conversions/ConversionsPage';
import StockPage from '../../pages/Inventory/Stock/StockPage';
import TransactionsPage from '../../pages/Inventory/Transactions/TransactionsPage';
import RecordTransactionPage from '../../pages/Inventory/Transactions/RecordTransactionPage';
import TransfersPage from '../../pages/Inventory/Transfers/TransfersPage';
import StockRequestsPage from '../../pages/Inventory/Requests/StockRequestsPage';
import StockRequestDetail from '../../pages/Inventory/Requests/StockRequestDetail';
import StockReceiptsPage from '../../pages/Inventory/Receipts/StockReceiptsPage';
import ReportsIndexPage from '../../pages/ReportPack/ReportsIndexPage';
import ReportViewPage from '../../pages/ReportPack/ReportViewPage';
import SettingsPage from '../../pages/Settings/SettingsPage';
import UserSettingsPage from '../../pages/Settings/UserSettingsPage';

export default function DashboardLayout() {
  const { user, roles, permissions, logout } = useAuthStore();
  const location = useLocation();
  // Tally-style voucher keys (F4…F9, Alt+F8/F9). `shortcutsLiveFor` is the
  // same predicate the handler uses, so the sidebar hints can only advertise
  // what pressing the key will actually do.
  const inFinance = shortcutsLiveFor(location.pathname);
  useVoucherShortcuts();
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [collapsedCategories, setCollapsedCategories] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('sidebar-collapsed-categories') || '{}');
    } catch {
      return {};
    }
  });

  const toggleCategory = (title) => {
    setCollapsedCategories((prev) => {
      const next = { ...prev, [title]: !prev[title] };
      try { localStorage.setItem('sidebar-collapsed-categories', JSON.stringify(next)); } catch {}
      return next;
    });
  };
  const [isOffline, setIsOffline] = useState(!navigator.onLine);

  useEffect(() => {
    if (isMobileMenuOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => { document.body.style.overflow = ''; };
  }, [isMobileMenuOpen]);

  const { isInstallable, handleInstall } = usePwaInstall();
  const navigate = useNavigate();
  const searchRef = useRef(null);
  const searchInputRef = useRef(null);
  const touchStartX = useRef(0);

  useEffect(() => {
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  useEffect(() => {
    const handleTouchStart = (e) => { touchStartX.current = e.touches[0].clientX; };
    const handleTouchEnd = (e) => {
      const diff = e.changedTouches[0].clientX - touchStartX.current;
      if (diff > 80 && touchStartX.current < 40 && window.innerWidth < 768) {
        setIsMobileMenuOpen(true);
      }
      if (diff < -80 && window.innerWidth < 768) {
        setIsMobileMenuOpen(false);
      }
    };
    window.addEventListener('touchstart', handleTouchStart, { passive: true });
    window.addEventListener('touchend', handleTouchEnd, { passive: true });
    return () => {
      window.removeEventListener('touchstart', handleTouchStart);
      window.removeEventListener('touchend', handleTouchEnd);
    };
  }, []);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [isSearching, setIsSearching] = useState(false);
  const [showResults, setShowResults] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (searchRef.current && !searchRef.current.contains(event.target)) {
        setShowResults(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    const handleGlobalKeyDown = (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        searchInputRef.current?.focus();
        setShowResults(true);
      }
      if (event.key === 'Escape') {
        setShowResults(false);
        setActiveIndex(-1);
        if (document.activeElement === searchInputRef.current) {
          searchInputRef.current?.blur();
        }
      }
    };
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, []);

  useEffect(() => {
    setShowResults(false);
    setActiveIndex(-1);
  }, [location.pathname]);

  useEffect(() => {
    const q = searchQuery.trim();
    const navMatches = getNavMatches(q);

    if (q.length < 2) {
      setSearchResults([]);
      setActiveIndex(-1);
      setIsSearching(false);
      return;
    }

    // Show local page matches immediately.
    setSearchResults(navMatches);
    setActiveIndex(-1);

    let cancelled = false;
    const fetchSearchResults = async () => {
      setIsSearching(true);
      try {
        const response = await api.get(`/search?q=${encodeURIComponent(q)}`);
        const raw = Array.isArray(response.data?.data) ? response.data.data : (response.data?.results ?? response.data);
        const apiResults = Array.isArray(raw) ? raw : [];
        if (cancelled) return;

        const seen = new Set(navMatches.map((r) => `${r.type}:${r.url}`));
        const merged = [...navMatches];
        for (const item of apiResults) {
          const key = `${item.type}:${item.url}`;
          if (!seen.has(key)) {
            seen.add(key);
            merged.push(item);
          }
        }
        setSearchResults(merged);
      } catch (error) {
        console.error('Search failed', error);
        if (!cancelled) setSearchResults(navMatches);
      } finally {
        if (!cancelled) setIsSearching(false);
      }
    };

    const debounceTimer = setTimeout(() => {
      fetchSearchResults();
    }, 250);

    return () => {
      cancelled = true;
      clearTimeout(debounceTimer);
    };
  }, [searchQuery]);

  const isSuperAdmin = isSuperAdminUser(user, permissions);

  // Single shared implementation so the sidebar gate and the in-page
  // PermissionGate buttons can never drift apart.
  const permissionContext = { user, permissions };
  const canAccess = (required) => can(permissionContext, required);

  // Role visibility rules that permissions cannot express. `isSuperAdmin`
  // already covers the super-admin flag; `roles` is normalised to plain
  // role-name strings by the auth store. See hideForAdmin in sidebarMenu.js.
  const isAdmin = isSuperAdmin || (roles || []).includes('Admin');

  // True when the user holds at least one role-dashboard grant. Those grants
  // come from Access Control (see identity_grants in config/access.php).
  // Without one, /dashboard resolves to the personal dashboard too - so for
  // such a user "My Dashboard" is a second door to the same room. See
  // hideForPersonal in sidebarMenu.js.
  const hasRoleDashboard = ROLE_DASHBOARD_TYPES.some((type) =>
    (permissions || []).includes(`dashboard.${type}`)
  );

  const navSearchItems = menuCategories.flatMap((category) =>
    (category.items || [])
      .filter((item) => {
        if (item.onlyForAttendanceCorrector) return canCorrectAttendance(user);
        if (item.hideForAdmin && isAdmin) return false;
        if (item.hideForPersonal && !hasRoleDashboard) return false;
        return canAccess(item.permissions);
      })
      .map((item) => ({
        type: 'Page',
        id: `nav-${item.path}`,
        title: item.name,
        subtitle: category.title,
        url: item.path,
      }))
  );

  const getNavMatches = (q) => {
    const needle = q.trim().toLowerCase();
    if (needle.length < 2) return [];
    return navSearchItems.filter((item) => {
      const hay = `${item.title} ${item.subtitle}`.toLowerCase();
      return hay.includes(needle);
    }).slice(0, 8);
  };

    return (
    <div className="min-h-screen bg-background flex font-sans text-foreground">
      {/* Mobile backdrop */}
      {isMobileMenuOpen && (
        <div
          className="fixed inset-0 bg-black/50 z-40 md:hidden transition-opacity"
          onClick={() => setIsMobileMenuOpen(false)}
        />
      )}

      {/* Sticky Sidebar */}
      <div className={`
        fixed left-0 top-0 h-screen bg-sidebar border-r border-border flex flex-col z-50 transition-all duration-300
        ${isMobileMenuOpen ? 'translate-x-0' : '-translate-x-full'}
        md:translate-x-0
        ${isSidebarOpen ? 'w-64' : 'w-20'}
        print:hidden
      `}>
        <div className="h-16 flex items-center justify-between px-6 border-b border-border">
          {isSidebarOpen ? (
            <div className="flex items-center gap-3 min-w-0">
              <img src="/logo.png" alt="RFI" className="h-10 w-auto max-w-full object-contain shrink-0" />
              <span className="text-[10px] text-sidebar-muted font-medium uppercase tracking-wider leading-tight">Management Suite</span>
            </div>
          ) : (
            <img src="/logo.png" alt="RFI" className="max-h-8 max-w-full w-auto h-auto object-contain" />
          )}
          <button
            onClick={() => {
              if (window.innerWidth < 768) {
                setIsMobileMenuOpen(false);
              } else {
                setIsSidebarOpen(!isSidebarOpen);
              }
            }}
            className="text-sidebar-muted hover:text-sidebar-foreground"
          >
            {isSidebarOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>

        <div className="flex-1 py-4 overflow-y-auto">
          <div className="px-3 space-y-6">
            {menuCategories.map((category, index) => {
              const visibleItems = category.items.filter((item) => {
                if (item.onlyForAttendanceCorrector) return canCorrectAttendance(user);
                if (item.hideForAdmin && isAdmin) return false;
                if (item.hideForPersonal && !hasRoleDashboard) return false;
                return canAccess(item.permissions);
              });

              if (visibleItems.length === 0) return null;

              const isCollapsed = isSidebarOpen && !!collapsedCategories[category.title];

              return (
                <div key={index} className="flex flex-col">
                  {isSidebarOpen ? (
                    <button
                      type="button"
                      onClick={() => toggleCategory(category.title)}
                      className="w-full flex items-center justify-between px-3 mb-2 text-[11px] font-bold text-sidebar-muted uppercase tracking-wider hover:text-sidebar-foreground transition-colors"
                      aria-expanded={!isCollapsed}
                    >
                      <span>{category.title}</span>
                      {isCollapsed ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                    </button>
                  ) : (
                    <div className="mx-2 mb-2 border-t border-border/60" />
                  )}
                  {!isCollapsed && (
                    <ul className="space-y-1">
                      {visibleItems.map((item) => {
                        const isActive = location.pathname === item.path || (item.path !== '/dashboard' && location.pathname.startsWith(item.path));
                        return (
                          <li key={item.name}>
                            <Link
                              to={item.path}
                              title={!isSidebarOpen ? item.name : ''}
                              className={`flex items-center px-3 py-2 rounded-md text-sm font-medium transition-colors ${isActive
                                ? 'bg-sidebar-active text-sidebar-active-foreground'
                                : 'text-sidebar-foreground hover:bg-sidebar-hover hover:text-foreground'
                                }`}
                            >
                              <item.icon className={`w-5 h-5 flex-shrink-0 ${!isSidebarOpen ? '' : 'mr-3'} ${isActive ? 'text-sidebar-active-foreground' : 'text-sidebar-muted'}`} />
                              {isSidebarOpen && (
                                <span className="flex items-center gap-2 flex-1 min-w-0">
                                  <span className="truncate">{item.name}</span>
                                  {item.keyHint && inFinance && (
                                    <ShortcutKey className="ml-auto shrink-0 border-current/40 text-current opacity-70">
                                      {item.keyHint}
                                    </ShortcutKey>
                                  )}
                                </span>
                              )}
                            </Link>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <div className="p-4 border-t border-border">
          {isSuperAdmin && (
            <Link
              to="/dashboard/settings"
              title={!isSidebarOpen ? 'Settings' : ''}
              className={`flex items-center px-3 py-2 rounded-md text-sm font-medium transition-colors ${location.pathname.startsWith('/dashboard/settings')
                ? 'bg-sidebar-active text-sidebar-active-foreground'
                : 'text-sidebar-foreground hover:bg-sidebar-hover hover:text-foreground'
                }`}
            >
              <Settings className="w-5 h-5 flex-shrink-0" />
              {isSidebarOpen && <span className="ml-3">Settings</span>}
            </Link>
          )}
          {isInstallable && (
            <button
              onClick={handleInstall}
              title={!isSidebarOpen ? 'Install' : ''}
              className="flex items-center px-3 py-2 rounded-md text-sm font-medium text-sidebar-foreground hover:bg-sidebar-hover hover:text-foreground transition-colors w-full"
            >
              <Download className="w-5 h-5 flex-shrink-0" />
              {isSidebarOpen && <span className="ml-3">Install</span>}
            </button>
          )}
        </div>
        <div className="p-4 border-t border-border bg-background flex items-center justify-center">
          <div className="w-8 h-8 rounded-full bg-primary/10 text-primary flex items-center justify-center font-bold flex-shrink-0">
            {user?.name?.substring(0, 2).toUpperCase() || 'JD'}
          </div>
          {isSidebarOpen && (
            <div className="flex-1 min-w-0 ml-3">
              <p className="text-sm font-medium text-foreground truncate">
                {user?.name || 'John Doe'}
              </p>
              <p className="text-xs text-muted-foreground truncate">
                {typeof roles?.[0] === 'object' ? roles[0].name || 'User' : roles?.[0] || 'User'}
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Main Content Area with offset for sidebar */}
      <div className={`flex-1 flex flex-col min-w-0 overflow-hidden transition-all duration-300 ${isSidebarOpen ? 'md:ml-64' : 'md:ml-20'} print:ml-0 print:w-full`}>
        <OfflineBanner />
        {/* Top Navbar */}
        <header className="h-16 bg-header-bg border-b border-header-border flex items-center justify-between px-4 md:px-6 z-10 sticky top-0 print:hidden">
          <div className="flex items-center flex-1 min-w-0">
            <button
              onClick={() => setIsMobileMenuOpen(true)}
              className="md:hidden mr-2 text-muted-foreground hover:text-foreground flex-shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="w-full max-w-md lg:max-w-2xl relative" ref={searchRef}>
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                <Search className="h-4 w-4 text-muted-foreground" />
              </div>
              <input
                ref={searchInputRef}
                className="block w-full pl-10 pr-3 py-2 border border-input rounded-md leading-5 bg-muted placeholder-muted-foreground focus:outline-none focus:placeholder-muted-foreground focus:ring-1 focus:ring-ring focus:border-ring sm:text-sm transition duration-150 ease-in-out"
                placeholder="Search anything (Ctrl+K)"
                type="search"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setShowResults(true);
                  setActiveIndex(-1);
                }}
                onFocus={() => {
                  if (searchQuery.length >= 2) setShowResults(true);
                }}
                onKeyDown={(e) => {
                  if (!showResults) return;
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setActiveIndex((prev) => Math.min(prev + 1, searchResults.length - 1));
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setActiveIndex((prev) => Math.max(prev - 1, 0));
                  } else if (e.key === 'Enter') {
                    const selected = searchResults[activeIndex] || searchResults[0];
                    if (selected) {
                      e.preventDefault();
                      setShowResults(false);
                      setSearchQuery('');
                      setActiveIndex(-1);
                      navigate(selected.url);
                    }
                  } else if (e.key === 'Escape') {
                    setShowResults(false);
                    setActiveIndex(-1);
                  }
                }}
              />

              {showResults && searchQuery.length >= 2 && (
                <div className="absolute top-full left-0 right-0 mt-1 bg-card rounded-md shadow-lg border border-border overflow-hidden z-50">
                  <div className="max-h-96 overflow-y-auto">
                    {searchResults.length > 0 ? (
                      <>
                        <ul>
                          {searchResults.map((result, idx) => (
                            <li key={`${result.type}-${result.id}-${idx}`}>
                              <button
                                className={`w-full text-left px-4 py-3 border-b border-border last:border-b-0 focus:outline-none ${idx === activeIndex ? 'bg-muted' : 'hover:bg-muted'}`}
                                onMouseEnter={() => setActiveIndex(idx)}
                                onClick={() => {
                                  setShowResults(false);
                                  setSearchQuery('');
                                  setActiveIndex(-1);
                                  navigate(result.url);
                                }}
                              >
                                <div className="flex justify-between items-start gap-3">
                                  <div className="min-w-0">
                                    <p className="text-sm font-medium text-foreground truncate">{result.title}</p>
                                    <p className="text-xs text-muted-foreground mt-0.5 truncate">{result.subtitle}</p>
                                  </div>
                                  <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-1 bg-muted text-muted-foreground rounded shrink-0">
                                    {result.type}
                                  </span>
                                </div>
                              </button>
                            </li>
                          ))}
                        </ul>
                        {isSearching && (
                          <div className="px-4 py-2 text-xs text-muted-foreground border-t border-border">Searching more results...</div>
                        )}
                      </>
                    ) : isSearching ? (
                      <div className="p-4 text-center text-sm text-muted-foreground">Searching...</div>
                    ) : (
                      <div className="p-4 text-center text-sm text-muted-foreground">No results found for "{searchQuery}"</div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
          <div className="ml-2 md:ml-4 flex items-center space-x-2 md:space-x-4">

            <NotificationBell />
            {canAccess('issue-reports.create') && <IssueReportButton />}
            <button className="text-muted-foreground hover:text-foreground">
              <span className="sr-only">Help</span>
              <HelpCircle className="h-5 w-5" />
            </button>
            <Link to="/dashboard/user-settings" className="text-muted-foreground hover:text-foreground">
              <span className="sr-only">User Settings</span>
              <User className="h-5 w-5" />
            </Link>
            <div className="relative border-l border-border pl-4">
              <button
                onClick={logout}
                className="flex items-center text-sm font-medium text-muted-foreground hover:text-foreground focus:outline-none"
              >
                <LogOut className="h-5 w-5 mr-1" />
                <span className="hidden sm:block">Logout</span>
              </button>
            </div>
          </div>
        </header>

        {/* Page Content */}
        <main className="flex-1 overflow-y-auto bg-background p-3 sm:p-4 md:p-6 safe-bottom">
          <div className="max-w-7xl mx-auto">
            <Routes>
              <Route index element={<DashboardRenderer />} />
              <Route path="my-dashboard" element={<DashboardRenderer scope="my" />} />
              <Route path="inventory" element={<InventoryDashboard />} />
              <Route path="inventory/:id" element={<InventoryDetail />} />
              <Route path="inventory/dashboard" element={<InventoryDashboard />} />
              <Route path="inventory/locations" element={<LocationsPage />} />
              <Route path="inventory/locations/:id" element={<LocationDetail />} />
              <Route path="inventory/units" element={<UnitsPage />} />
              <Route path="inventory/conversions" element={<ConversionsPage />} />
              <Route path="inventory/stock" element={<StockPage />} />
              <Route path="inventory/transactions" element={<TransactionsPage />} />
              <Route path="inventory/record-transaction" element={<RecordTransactionPage />} />
              <Route path="inventory/transfers" element={<TransfersPage />} />
              <Route path="inventory/requests" element={<StockRequestsPage />} />
              <Route path="inventory/requests/:id" element={<StockRequestDetail />} />
              <Route path="inventory/receipts" element={<StockReceiptsPage />} />
              <Route path="products" element={<ProductCatalog />} />
              <Route path="products/:id" element={<ProductDetail />} />
              <Route path="employees" element={<EmployeesPage />} />
              <Route path="employees/:id" element={<EmployeeDetail />} />
              <Route path="departments" element={<DepartmentsPage />} />
              <Route path="designations" element={<DesignationsPage />} />
              <Route path="attendance" element={<Attendance />} />
              <Route path="my-attendance" element={<EmployeeDashboard />} />
              <Route path="attendance/history" element={<EmployeeAttendanceHistory />} />
              <Route path="shifts" element={<ShiftListPage />} />
              <Route path="daily-reports" element={<DailyReportsPage />} />
              <Route path="daily-reports/new" element={<DailyReportForm />} />
              <Route path="daily-reports/:id" element={<DailyReportDetail />} />
              <Route path="daily-reports/:id/edit" element={<DailyReportForm />} />
              <Route path="holidays" element={<HolidaysPage />} />

              <Route path="leave-management" element={<LeaveDashboardPage />} />
              <Route path="leave-management/types" element={<LeaveTypesPage />} />
              <Route path="leave-management/balances" element={<LeaveBalancesPage />} />
              <Route path="leave-management/requests" element={<LeaveRequestsPage />} />
              <Route path="leave-management/requests/new" element={<LeaveRequestForm />} />
              <Route path="leave-management/requests/:id" element={<LeaveApprovalPage />} />

              <Route path="my-leaves" element={<MyLeaveRequestsPage />} />
              <Route path="my-leaves/new" element={<MyLeaveRequestForm />} />
              <Route path="my-leaves/:id" element={<MyLeaveDetailPage />} />

              {/* Management payroll overview. `payroll.view` is retired from the
                  baseline (see access.php) so a plain employee cannot open it or
                  list other people's pay; their own pay is at /my-payroll. */}
              <Route
                path="payroll"
                element={
                  <PermissionGuard
                    permission="payroll.view"
                    fallback={<AccessDenied title="Payroll Dashboard" permission="payroll.view" />}
                  >
                    <PayrollDashboardPage />
                  </PermissionGuard>
                }
              />
              <Route path="salary-structures" element={<SalaryStructuresPage />} />
              <Route path="period-payroll" element={<PayrollPeriodsPage />} />
              <Route path="process-payroll" element={<PayrollGenerationPage />} />
              <Route path="my-payroll" element={<EmployeePayrollPage />} />
              <Route path="cash-vouchers" element={<CashVouchersPage />} />
              {/* Tally-style double-entry accounting (slice 1: foundation). */}
              <Route path="accounting/chart-of-accounts" element={<ChartOfAccountsPage />} />
              <Route path="accounting/ledgers" element={<ChartOfAccountsPage defaultTab="ledgers" />} />
              <Route path="accounting/financial-years" element={<FinancialYearsPage />} />
              {/* Tally-style vouchers (slice 2). */}
              <Route path="accounting/contra" element={<VoucherRegisterPage voucherType="contra" />} />
              <Route path="accounting/payment" element={<VoucherRegisterPage voucherType="payment" />} />
              <Route path="accounting/receipt" element={<VoucherRegisterPage voucherType="receipt" />} />
              <Route path="accounting/journal" element={<VoucherRegisterPage voucherType="journal" />} />
              {/* Item-based vouchers (slice 3): purchase / sales / notes. */}
              <Route path="accounting/purchase" element={<VoucherRegisterPage voucherType="purchase" />} />
              <Route path="accounting/sales" element={<VoucherRegisterPage voucherType="sales" />} />
              <Route path="accounting/credit-note" element={<VoucherRegisterPage voucherType="credit-note" />} />
              <Route path="accounting/debit-note" element={<VoucherRegisterPage voucherType="debit-note" />} />
              <Route path="accounting/vouchers/new/:type" element={<VoucherFormSwitch />} />
              <Route path="accounting/vouchers/:id/edit/:type" element={<VoucherFormSwitch />} />
              <Route path="accounting/vouchers/:id/edit" element={<VoucherFormPage />} />
              {/* Bank reconciliation (slice 4). */}
              <Route path="accounting/bank-reconciliation" element={<BankReconciliationPage />} />
              <Route path="accounting/bank-reconciliation/:ledgerId" element={<BankReconciliationPage />} />
              {/* Financial report pack. Deep links land here directly, so the
                  guard renders a proper AccessDenied screen instead of the raw
                  403 banner the API would otherwise surface. */}
              <Route
                path="accounting/reports"
                element={
                  <PermissionGuard
                    permission="finance-reports.view"
                    fallback={<AccessDenied title="Financial Reports" permission="finance-reports.view" />}
                  >
                    <FinanceReportsPage />
                  </PermissionGuard>
                }
              />
              <Route
                path="accounting/reports/:tab"
                element={
                  <PermissionGuard
                    permission="finance-reports.view"
                    fallback={<AccessDenied title="Financial Reports" permission="finance-reports.view" />}
                  >
                    <FinanceReportsPage />
                  </PermissionGuard>
                }
              />
              <Route path="payslip/:id" element={<PayslipPage />} />
              {/* Same report, rendered straight from the payroll row so an
                  employee can view their own pay even before a payslip is
                  generated. */}
              <Route path="payroll-report/:id" element={<PayslipPage />} />
              <Route path="categories" element={<CategoryDirectory />} />
              <Route path="purchases" element={<PurchaseOrdersPage />} />
              <Route path="purchases/:id" element={<PurchaseOrderDetail />} />
              <Route path="sales" element={<SalesOrdersPage />} />
              <Route path="sales/:id" element={<SalesOrderDetail />} />
              <Route path="invoices" element={<InvoiceList />} />
              <Route path="invoices/create" element={<InvoiceBuilder />} />
              <Route path="invoices/:id" element={<InvoicePreviewPage />} />
              {/* The module report pack. One catalogue page and one generic
                  viewer: every module report is described by the backend, so
                  there is no page per report. See pages/ReportPack. */}
              <Route
                path="reports"
                element={
                  <PermissionGuard
                    permission="reports.view"
                    fallback={<AccessDenied title="Reports" permission="reports.view" />}
                  >
                    <ReportsIndexPage />
                  </PermissionGuard>
                }
              />
              {/* One page draws every module report; the module and report
                  keys tell it which one. See pages/ReportPack. */}
              <Route
                path="reports/:module/:report"
                element={
                  <PermissionGuard
                    permission="reports.view"
                    fallback={<AccessDenied title="Reports" permission="reports.view" />}
                  >
                    <ReportViewPage />
                  </PermissionGuard>
                }
              />
              <Route path="settings" element={<SettingsPage />} />
              <Route path="user-settings" element={<UserSettingsPage />} />
              <Route path="access-control" element={<AccessControl />} />
              <Route path="attendance-correction" element={<AttendanceCorrectionPage />} />
              <Route path="activity-logs" element={<ActivityLogsPage />} />
              <Route path="permissions" element={<PermissionManagement />} />
              <Route path="roles" element={<RoleList />} />
              <Route path="roles/create" element={<RoleForm />} />
              <Route path="roles/:id/edit" element={<RoleForm />} />
              <Route path="permissions-list" element={<PermissionList />} />
              <Route path="permissions-list/create" element={<PermissionForm />} />
              <Route path="permissions-list/:id/edit" element={<PermissionForm />} />
              <Route path="sites" element={<Sites />} />
              <Route path="sites/:id" element={<SiteDetail />} />
              <Route
                path="site-assignments"
                element={
                  <PermissionGuard
                    permission="sites.assign"
                    fallback={<AccessDenied title="Site Assignments" permission="sites.assign" />}
                  >
                    <SiteAssignments />
                  </PermissionGuard>
                }
              />
              <Route path="buildings" element={<Buildings />} />
              <Route
                path="room-components"
                element={
                  (isSuperAdminUser(user) || can(permissions, 'buildings.view') || can(permissions, 'room-components.view') || (roles || []).some((r) => ['Fitter', 'Welder', 'Electrician', 'Helper'].includes(r)))
                    ? <RoomComponents />
                    : <AccessDenied title="Room Components" permission="buildings.view" />
                }
              />
              <Route path="extinguishers" element={<FireExtinguishers />} />
              <Route path="quotations" element={<QuotationsPage />} />
              <Route path="buildings/new" element={<Navigate to="/dashboard/buildings" replace />} />
              <Route path="buildings/:id" element={<BuildingSurveyDetail />} />
              {/* Gated on buildings.view because that is exactly what the page's
                  own data endpoint authorises (BuildingDetailController::
                  dashboardStats), so the entry, the URL and the API all agree. */}
              <Route
                path="sales-dashboard"
                element={
                  <PermissionGuard
                    permission="buildings.view"
                    fallback={<AccessDenied title="Sales Dashboard" permission="buildings.view" />}
                  >
                    <SalesDashboard />
                  </PermissionGuard>
                }
              />
              <Route path="buildings-map" element={<BuildingsMap />} />
              <Route path="site-visits" element={<SiteVisits />} />
              <Route path="site-visits/new" element={<NewSiteVisit />} />
              <Route path="site-visits/:id" element={<SiteVisitDetail />} />
              <Route path="opportunities" element={<Opportunities />} />
              <Route path="opportunities/new" element={<NewOpportunity />} />
              <Route path="opportunities/:id" element={<OpportunityDetail />} />
              <Route path="follow-ups" element={<FollowUps />} />
              <Route path="follow-ups/new" element={<NewFollowUp />} />
              <Route path="chat" element={<ChatPage />} />
              <Route path="notifications" element={<NotificationsPage />} />
              <Route path="issue-reports" element={<IssueReportsPage />} />
            </Routes>
          </div>
        </main>
      </div>
      <InstallBanner />
    </div>
  );
}

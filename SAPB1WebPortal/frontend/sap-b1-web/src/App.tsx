import Messages,{CustomerPortal} from './WhatsApp'
import { lazy, Suspense } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { Compass, Loader2 } from 'lucide-react';
import MainLayout from './layouts/MainLayout';
import ProtectedRoute from './components/ProtectedRoute';
import Login from './pages/Login';
const Crm = lazy(() => import('./features/crm/Crm'));
const Projects = lazy(() => import('./features/projects/Projects'));

// Route-level code splitting: Login (the first thing every visitor loads,
// authenticated or not) stays eager and small; everything behind
// authentication loads on demand, so e.g. recharts (only used by Dashboard)
// never blocks the login screen from becoming interactive.
const Dashboard = lazy(() => import('./pages/Dashboard'));
const Customers = lazy(() => import('./pages/Customers'));
const CustomerDetail = lazy(() => import('./pages/CustomerDetail'));
const Suppliers = lazy(() => import('./pages/Suppliers'));
const SupplierDetail = lazy(() => import('./pages/SupplierDetail'));
const Items = lazy(() => import('./pages/Items'));
const ItemDetail = lazy(() => import('./pages/ItemDetail'));
const Inventory = lazy(() => import('./pages/Inventory'));
const FieldService = lazy(() => import('./features/service/pages/FieldService'));
const ServiceControlTower = lazy(() => import('./features/service/pages/ControlTower'));
const ServiceTickets = lazy(() => import('./features/service/pages/Tickets'));
const ServiceAssignmentBoard = lazy(() => import('./features/service/pages/AssignmentBoard'));
const ServiceCalendar = lazy(() => import('./features/service/pages/MaintenanceCalendar'));
const ServiceModuleRoutes = lazy(() => import('./features/service/pages/ModuleRoute'));
const ServiceItems = lazy(() => import('./features/service/pages/Items'));
const AmcContracts = lazy(() => import('./features/service/pages/AmcContracts'));
const Holidays = lazy(() => import('./features/service/pages/Holidays'));
const SupportDesk = lazy(() => import("./features/service/pages/SupportDesk"));
const SpareParts = lazy(() => import('./features/service/pages/SpareParts'));
const ServiceOrders = lazy(() => import('./features/service/pages/ServiceOrders'));
const RegionalTickets = lazy(() => import('./features/service/pages/RegionalTickets'));
const ServiceTechnicians = lazy(() => import('./features/service/pages/Technicians'));
const CustomerHome = lazy(() => import('./features/customer/CustomerHome'));
const PayPage = lazy(() => import('./features/customer/PayPage'));
const ServiceMessaging = lazy(() => import('./features/service/pages/Messaging'));
const ServiceInspection = lazy(() => import('./features/service/pages/Inspection'));
const ServiceRegions = lazy(() => import('./features/service/pages/Regions'));
const ServiceEquipment = lazy(() => import('./features/service/pages/Equipment'));
const ServiceEquipmentScan = lazy(() => import('./features/service/pages/Equipment').then(m => ({ default: m.EquipmentScan })));
const ProjectPagesModule = () => import('./features/workspace/project/ProjectPages');
const CrmPagesModule = () => import('./features/workspace/crm/CrmPages');
const pp = <K extends string>(k: K) => lazy(() => ProjectPagesModule().then((m) => ({ default: (m as any)[k] as React.ComponentType<any> })));
const cp = <K extends string>(k: K) => lazy(() => CrmPagesModule().then((m) => ({ default: (m as any)[k] as React.ComponentType<any> })));
const ProjectDashboard = pp('ProjectDashboard'), ProjectList = pp('ProjectList'), ProjectWorkspace = pp('ProjectWorkspace'), MyTasks = pp('MyTasks'), ProjectBoards = pp('ProjectBoards'), MilestonesPage = pp('MilestonesPage'), ProjectCalendarPage = pp('CalendarPage'), ProjectGantt = pp('ProjectGantt'), ResourcesPage = pp('ResourcesPage'), TimesheetsPage = pp('TimesheetsPage'), ProjectDocuments = pp('ProjectDocuments'), ProjectReports = pp('ProjectReports'), ProjectSettings = pp('ProjectSettings');
const CrmDashboard = cp('CrmDashboard'), CrmLeads = cp('Leads'), LeadDetail = cp('LeadDetail'), CrmContacts = cp('Contacts'), CrmAccounts = cp('Accounts'), Account360 = cp('Account360'), CrmOpportunities = cp('Opportunities'), OpportunityDetail = cp('OpportunityDetail'), CrmPipeline = cp('Pipeline'), CrmActivities = cp('Activities'), CrmCampaigns = cp('Campaigns'), CrmQuotations = cp('Quotations'), CrmCalendar = cp('CrmCalendar'), CrmTimeline = cp('CustomerTimeline'), CrmReports = cp('CrmReports'), CrmSettings = cp('CrmSettings');


// Purchase module — real, API-backed (see backend/SAPB1.Api/Controllers/PurchaseController.cs)
const PurchaseDashboard = lazy(() => import('./pages/purchase/PurchaseDashboard'));
const PurchaseRequests = lazy(() => import('./pages/purchase/PurchaseRequests'));
const DocumentCreate = lazy(() => import('./components/create/DocumentCreate'));
const PurchaseCreateRoute = lazy(() => import('./components/create/PurchaseCreateRoute'));
const SalesCreateRoute = lazy(() => import('./components/create/SalesCreateRoute'));
const CreatePurchaseRequest = lazy(() => import('./pages/purchase/CreatePurchaseRequest'));
const PurchaseRequestDetail = lazy(() => import('./pages/purchase/PurchaseRequestDetail'));
const PurchaseQuotations = lazy(() => import('./pages/purchase/PurchaseQuotations'));
const PurchaseQuotationDetail = lazy(() => import('./pages/purchase/PurchaseQuotationDetail'));
const PurchaseOrders = lazy(() => import('./pages/purchase/PurchaseOrders'));
const PurchaseOrderDetail = lazy(() => import('./pages/purchase/PurchaseOrderDetail'));
const Grpo = lazy(() => import('./pages/purchase/Grpo'));
const GrpoDetail = lazy(() => import('./pages/purchase/GrpoDetail'));
const ApInvoices = lazy(() => import('./pages/purchase/ApInvoices'));
const ApInvoiceDetail = lazy(() => import('./pages/purchase/ApInvoiceDetail'));
const ApCreditMemos = lazy(() => import('./pages/purchase/ApCreditMemos'));
const ApCreditMemoDetail = lazy(() => import('./pages/purchase/ApCreditMemoDetail'));
const OutgoingPayments = lazy(() => import('./pages/purchase/OutgoingPayments'));
const OutgoingPaymentDetail = lazy(() => import('./pages/purchase/OutgoingPaymentDetail'));
const PurchaseAnalytics = lazy(() => import('./pages/purchase/PurchaseAnalytics'));
const MrpPurchaseRequests = lazy(() => import('./pages/purchase/MrpPurchaseDocs').then((m) => ({ default: m.MrpPurchaseRequests })));
const MrpPurchaseRequestDetail = lazy(() => import('./pages/purchase/MrpPurchaseDocs').then((m) => ({ default: m.MrpPurchaseRequestDetail })));
const MrpPurchaseOrders = lazy(() => import('./pages/purchase/MrpPurchaseDocs').then((m) => ({ default: m.MrpPurchaseOrders })));
const MrpPurchaseOrderDetail = lazy(() => import('./pages/purchase/MrpPurchaseDocs').then((m) => ({ default: m.MrpPurchaseOrderDetail })));

// Sales module — real, API-backed (see backend/SAPB1.Api/Controllers/SalesController.cs)
const SalesDashboard = lazy(() => import('./pages/sales/SalesDashboard'));
const SalesOverview = lazy(() => import('./pages/sales/SalesOverview'));
const SalesReportsHub = lazy(() => import('./pages/sales/reports/SalesReports').then((m) => ({ default: m.SalesReportsHub })));
const SalesReportPage = lazy(() => import('./pages/sales/reports/SalesReports').then((m) => ({ default: m.SalesReportPage })));
const SalesQuotations = lazy(() => import('./pages/sales/SalesQuotations'));
const SalesQuotationDetail = lazy(() => import('./pages/sales/SalesQuotationDetail'));
const SalesOrders = lazy(() => import('./pages/sales/SalesOrders'));
const SalesOrderDetail = lazy(() => import('./pages/sales/SalesOrderDetail'));
const Deliveries = lazy(() => import('./pages/sales/Deliveries'));
const DeliveryDetail = lazy(() => import('./pages/sales/DeliveryDetail'));
const ArInvoices = lazy(() => import('./pages/sales/ArInvoices'));
const ArInvoiceDetail = lazy(() => import('./pages/sales/ArInvoiceDetail'));
const ArCreditMemos = lazy(() => import('./pages/sales/ArCreditMemos'));
const ArCreditMemoDetail = lazy(() => import('./pages/sales/ArCreditMemoDetail'));
const IncomingPayments = lazy(() => import('./pages/sales/IncomingPayments'));
const IncomingPaymentDetail = lazy(() => import('./pages/sales/IncomingPaymentDetail'));
const SalesAnalytics = lazy(() => import('./pages/sales/SalesAnalytics'));
const SalespersonTargets = lazy(() => import('./pages/sales/SalespersonTargets'));
const TargetManagement = lazy(() => import('./pages/sales/TargetManagement'));

// Production module — real, API-backed (see backend/SAPB1.Api/Controllers/ProductionController.cs)
// Production planning (PPC / MRP) — src/features/ppc
const PpcDashboard = lazy(() => import('./features/ppc/pages/PpcDashboard'));
const PpcDemand = lazy(() => import('./features/ppc/pages/PpcDemand'));
const PpcPlanDetail = lazy(() => import('./features/ppc/pages/PpcPlanDetail'));
const PpcProductionPlan = lazy(() => import('./features/ppc/pages/PpcProductionPlan'));
const PpcMrp = lazy(() => import('./features/ppc/pages/PpcMrp'));
const PpcOrders = lazy(() => import('./features/ppc/pages/PpcOrders'));
const PpcGantt = lazy(() => import('./features/ppc/pages/PpcGantt'));
const PpcProposals = lazy(() => import('./features/ppc/pages/PpcProposals'));
const PpcBoms = lazy(() => import('./features/ppc/pages/PpcBoms'));
const PpcInventory = lazy(() => import('./features/ppc/pages/PpcInventory'));
const PpcSupply = lazy(() => import('./features/ppc/pages/PpcSupply'));
const PpcRoutingDetail = lazy(() => import('./features/ppc/pages/PpcRoutingDetail'));
const masterPage = (name: 'PpcOperations' | 'PpcWorkstations' | 'PpcDepartments' | 'PpcShifts' | 'PpcOperators' | 'PpcCalendar' | 'PpcBatchSafetyInstructions' | 'PpcBatchParameters' | 'PpcBatchProcessSteps' | 'PpcBatchMaterialCategories' | 'PpcDistillationCategories' | 'PpcDistillationVessels') =>
  lazy(() => import('./features/ppc/pages/PpcMasters').then((m) => ({ default: m[name] })));
const PpcDepartments = masterPage('PpcDepartments');
const PpcShifts = masterPage('PpcShifts');
const PpcOperators = masterPage('PpcOperators');
const PpcCalendar = masterPage('PpcCalendar');
const PpcBatchSafetyInstructions = masterPage('PpcBatchSafetyInstructions');
const PpcBatchParameters = masterPage('PpcBatchParameters');
const PpcBatchProcessSteps = masterPage('PpcBatchProcessSteps');
const PpcBatchMaterialCategories = masterPage('PpcBatchMaterialCategories');
const PpcDistillationCategories = masterPage('PpcDistillationCategories');
const PpcDistillationVessels = masterPage('PpcDistillationVessels');
const PpcMfgDashboard = lazy(() => import('./features/ppc/pages/PpcMfgDashboard'));
const PpcReports = lazy(() => import('./features/ppc/pages/PpcReports'));
const PpcProductionGantt = lazy(() => import('./features/ppc/pages/PpcProductionGantt'));
const PpcControlTower = lazy(() => import('./features/ppc/pages/PpcControlTower'));
const PpcWorkstationCalendar = lazy(() => import('./features/ppc/pages/PpcWorkstationCalendar'));
const PpcProductionEntry = lazy(() => import('./features/ppc/pages/PpcProductionEntry'));
const PpcMaterialRegister = lazy(() => import('./features/ppc/pages/PpcMaterials').then((m) => ({ default: m.PpcMaterialRegister })));
const PpcMaterialAvailability = lazy(() => import('./features/ppc/pages/PpcMaterials').then((m) => ({ default: m.PpcMaterialAvailability })));
const PpcFinishedGoods = lazy(() => import('./features/ppc/pages/PpcMaterials').then((m) => ({ default: m.PpcFinishedGoods })));
const PpcQualityTemplates = lazy(() => import('./features/ppc/pages/PpcQualityPages').then((m) => ({ default: m.PpcQualityTemplates })));
const PpcInspections = lazy(() => import('./features/ppc/pages/PpcQualityPages').then((m) => ({ default: m.PpcInspections })));
const PpcScrapRegister = lazy(() => import('./features/ppc/pages/PpcQualityPages').then((m) => ({ default: m.PpcScrapRegister })));
const PpcReworkRegister = lazy(() => import('./features/ppc/pages/PpcQualityPages').then((m) => ({ default: m.PpcReworkRegister })));
const PpcMyJobCards = lazy(() => import('./features/ppc/pages/PpcJobCards').then((m) => ({ default: m.PpcMyJobCards })));
const PpcJobCardDetail = lazy(() => import('./features/ppc/pages/PpcJobCardDetail'));
const PpcMrpWorkspace = lazy(() => import('./features/ppc/pages/PpcMrpWorkspace'));
const PpcMrpRuns = lazy(() => import('./features/ppc/pages/PpcMrpWorkspace').then((m) => ({ default: m.PpcMrpRuns })));
const PpcMrpPreview = lazy(() => import('./features/ppc/pages/PpcMrpPreview'));
const PpcMachineRecommendations = lazy(() => import('./features/ppc/pages/PpcMachineRecommendations'));
const PpcItemPlanning = lazy(() => import('./features/ppc/pages/PpcItemPlanning'));
const PpcCapacity = lazy(() => import('./features/ppc/pages/PpcCapacity'));
const PpcSystemStatus = lazy(() => import('./features/ppc/pages/PpcSystemStatus'));
const PpcMaterialTransferDoc = lazy(() => import('./features/ppc/pages/PpcMaterialTransferDoc'));
const PpcMaterialRequests = lazy(() => import('./features/ppc/pages/PpcMaterialRequests'));
const PpcBatchTrace = lazy(() => import('./features/ppc/pages/PpcBatchTrace'));
const PpcManufacturingSettings = lazy(() => import('./features/ppc/pages/PpcManufacturingSettings'));
const PpcTransferDocuments = lazy(() => import('./features/ppc/pages/PpcMaterialTransferDoc').then((m) => ({ default: m.PpcTransferDocuments })));
const PpcBomEditor = lazy(() => import('./features/ppc/pages/PpcBomEditor'));
const PpcWorkOrderWizard = lazy(() => import('./features/ppc/pages/PpcWorkOrderWizard'));
const PpcWorkOrderDetail = lazy(() => import('./features/ppc/pages/PpcWorkOrderDetail'));
const PpcClosureApprovals = lazy(() => import('./features/ppc/pages/PpcClosureApprovals'));
const PpcShopFloor = lazy(() => import('./features/ppc/pages/PpcJobCards').then((m) => ({ default: m.PpcShopFloor })));
const PpcDocumentPage = lazy(() => import('./features/ppc/pages/PpcDocumentPage'));
const PpcSalesOrderRef = lazy(() => import('./features/ppc/pages/PpcDocumentPage').then((m) => ({ default: m.PpcSalesOrderRef })));
const PpcBomByCode = lazy(() => import('./features/ppc/pages/PpcDocumentPage').then((m) => ({ default: m.PpcBomByCode })));
const ProductionDashboard = lazy(() => import('./pages/production/ProductionDashboard'));
const Boms = lazy(() => import('./pages/production/Boms'));
const BomDetail = lazy(() => import('./pages/production/BomDetail'));
const ProductionOrders = lazy(() => import('./pages/production/ProductionOrders'));
const ProductionOrderDetail = lazy(() => import('./pages/production/ProductionOrderDetail'));
const MaterialRequirements = lazy(() => import('./pages/production/MaterialRequirements'));
const Consumption = lazy(() => import('./pages/production/Consumption'));
const Receipts = lazy(() => import('./pages/production/Receipts'));
const ProductionAnalytics = lazy(() => import('./pages/production/ProductionAnalytics'));

// Finance module — real, API-backed (see backend/SAPB1.Api/Controllers/FinanceController.cs)
const FinanceDashboard = lazy(() => import('./pages/finance/FinanceDashboard'));
const ChartOfAccounts = lazy(() => import('./pages/finance/ChartOfAccounts'));
const GeneralLedger = lazy(() => import('./pages/finance/GeneralLedger'));
const JournalEntries = lazy(() => import('./pages/finance/JournalEntries'));
const JournalEntryDetail = lazy(() => import('./pages/finance/JournalEntryDetail'));
const BpLedger = lazy(() => import('./pages/finance/BpLedger'));
const Receivables = lazy(() => import('./pages/finance/Receivables'));
const Payables = lazy(() => import('./pages/finance/Payables'));
const FinanceIncomingPayments = lazy(() => import('./pages/finance/IncomingPayments'));
const FinanceOutgoingPayments = lazy(() => import('./pages/finance/OutgoingPayments'));
const BankCash = lazy(() => import('./pages/finance/BankCash'));
const TrialBalance = lazy(() => import('./pages/finance/TrialBalance'));
const ProfitLoss = lazy(() => import('./pages/finance/ProfitLoss'));
const BalanceSheet = lazy(() => import('./pages/finance/BalanceSheet'));
const Tax = lazy(() => import('./pages/finance/Tax'));
const FinanceAnalytics = lazy(() => import('./pages/finance/FinanceAnalytics'));

// Reports Center — real, API-backed (see backend/SAPB1.Api/Controllers/ReportsController.cs
// and src/data/reportCatalog.ts, which reuses the Sales/Purchase/Production/Finance/Inventory APIs above)
const ReportsCenter = lazy(() => import('./pages/reports/ReportsCenter'));
const ReportCategoryPage = lazy(() => import('./pages/reports/ReportCategoryPage'));
const ReportPage = lazy(() => import('./pages/reports/ReportPage'));
const ManagementSummaryReport = lazy(() => import('./pages/reports/ManagementSummary'));

// Administration (RBAC) — real, API-backed (see backend/SAPB1.Api/Controllers/Admin/*)
const AdminUsers = lazy(() => import('./pages/administration/Users'));
const AdminRoles = lazy(() => import('./pages/administration/Roles'));
const AdminPermissions = lazy(() => import('./pages/administration/Permissions'));
const ManufacturingListRedirect = lazy(() => import('./features/erpdoc/ManufacturingListRedirect'));
const ErpList = lazy(() => import('./features/erpdoc/ErpList'));
const ErpDocument = lazy(() => import('./features/erpdoc/ErpDocument'));
const InventoryItemRoute = lazy(() => import('./features/erpdoc/InventoryItemRoute'));
const ErpFormLab = lazy(() => import('./features/erpdoc/ErpFormLab'));
const DraftRedirect = lazy(() => import('./features/erpdoc/DraftRedirect'));
const DraftDocument = lazy(() => import('./features/erpdoc/DraftDocument'));
import { unified } from './features/erpdoc/unifiedRoutes';
const QuotationCompare = lazy(() => import('./features/erpdoc/QuotationCompare'));
const ModulePage = lazy(() => import('./features/erpmod/ModulePage'));
const OrgHierarchy = lazy(() => import('./features/service/org/OrgHierarchy'));
const ErpNext = lazy(() => import('./pages/administration/ErpNext'));
const AdminServerConfiguration = lazy(() => import('./pages/administration/ServerConfiguration'));
const AdminEmailConfiguration = lazy(() => import('./pages/administration/EmailConfiguration'));
const AdminEmailNotifications = lazy(() => import('./pages/administration/EmailNotifications'));
const AdminSeriesCreation = lazy(() => import('./pages/administration/SeriesCreation'));

function RouteFallback() {
  return (
    <div role="status" className="portal-load flex items-center justify-center py-24 text-ink-secondary text-sm">
      <Loader2 className="h-4 w-4 animate-spin mr-2 text-brand-600 dark:text-brand-400" />
      Loading…
    </div>
  );
}

const USalesQuotations = unified.salesQuotations(SalesQuotations);
const USalesOrders = unified.salesOrders(SalesOrders);
const UDeliveries = unified.salesDeliveries(Deliveries);
const UArInvoices = unified.salesInvoices(ArInvoices);
const UArCreditMemos = unified.salesCredit(ArCreditMemos);
const UIncomingPayments = unified.salesPayments(IncomingPayments);
const UPurchaseRequests = unified.purchRequests(PurchaseRequests);
const UPurchaseQuotations = unified.purchQuotations(PurchaseQuotations);
const UPurchaseOrders = unified.purchOrders(PurchaseOrders);
const UGrpo = unified.purchGrpo(Grpo);
const UApInvoices = unified.purchInvoices(ApInvoices);
const UApCreditMemos = unified.purchCredit(ApCreditMemos);
const UOutgoingPayments = unified.purchPayments(OutgoingPayments);

export default function App() {
  return (
    <Suspense fallback={<RouteFallback />}>
      <Routes>
        <Route path="/my-service" element={<CustomerPortal/>}/>
        <Route path="/customer/*" element={<Suspense fallback={null}><CustomerHome /></Suspense>}/>
        <Route path="/pay/:token" element={<Suspense fallback={null}><PayPage /></Suspense>}/>
        <Route path="/login" element={<Login />} />

        <Route
          path="/"
          element={
            <ProtectedRoute>
              <MainLayout />
            </ProtectedRoute>
          }
        >
          <Route index element={<Dashboard />} />
          {/* Shell-style aliases — existing routes above/below keep working unchanged. */}
          <Route path="dashboard" element={<Dashboard />} />
          <Route path="business-partners/customers" element={<Customers />} />
          <Route path="business-partners/customers/:cardCode" element={<CustomerDetail />} />
          <Route path="business-partners/suppliers" element={<Suppliers />} />
          <Route path="business-partners/suppliers/:cardCode" element={<SupplierDetail />} />
          <Route path="inventory/items" element={<InventoryItemRoute legacy={<Items />} />} />
          <Route path="inventory/items/:itemCode" element={<InventoryItemRoute detail legacy={<ItemDetail />} />} />
          <Route path="inventory/spares" element={<ServiceItems spareOnly />} />
          <Route path="inventory/stock" element={<Inventory />} />
          <Route path="finance/accounts" element={<ChartOfAccounts />} />
          <Route path="customers" element={<Customers />} />
          <Route path="customers/:cardCode" element={<CustomerDetail />} />
          <Route path="suppliers" element={<Suppliers />} />
          <Route path="suppliers/:cardCode" element={<SupplierDetail />} />
          <Route path="items" element={<InventoryItemRoute legacy={<Items />} />} />
          <Route path="items/:itemCode" element={<InventoryItemRoute detail legacy={<ItemDetail />} />} />
          <Route path="inventory" element={<Inventory />} />

          {/* Purchase — real SAP B1 data via GET /api/purchase/* */}
          <Route path="purchase" element={<PurchaseDashboard />} />
          <Route path="purchase/requests" element={<UPurchaseRequests />} />
          <Route path="purchase/quotations/new" element={<PurchaseCreateRoute key="purchase-quotations" kind="quotations" />} />
          <Route path="purchase/orders/new" element={<PurchaseCreateRoute key="purchase-orders" kind="orders" />} />
          <Route path="purchase/grpo/new" element={<PurchaseCreateRoute key="purchase-grpo" kind="grpo" />} />
          <Route path="purchase/invoices/new" element={<PurchaseCreateRoute key="purchase-invoices" kind="invoices" />} />
          <Route path="purchase/credit-memos/new" element={<PurchaseCreateRoute key="purchase-credit-memos" kind="credit-memos" />} />
          <Route path="sales/quotations/new" element={<SalesCreateRoute key="sales-quotations" kind="quotations" />} />
          <Route path="sales/orders/new" element={<SalesCreateRoute key="sales-orders" kind="orders" />} />
          <Route path="sales/deliveries/new" element={<SalesCreateRoute key="sales-deliveries" kind="deliveries" />} />
          <Route path="sales/invoices/new" element={<SalesCreateRoute key="sales-invoices" kind="invoices" />} />
          <Route path="sales/credit-memos/new" element={<SalesCreateRoute key="sales-credit-memos" kind="credit-memos" />} />
          <Route
            path="purchase/requests/new"
            element={
              <ProtectedRoute requiredAction="Create">
                <CreatePurchaseRequest />
              </ProtectedRoute>
            }
          />
          <Route path="purchase/requests/:docEntry" element={<PurchaseRequestDetail />} />
          <Route path="purchase/quotations" element={<UPurchaseQuotations />} />
          <Route path="purchase/quotations/:docEntry" element={<PurchaseQuotationDetail />} />
          <Route path="purchase/orders" element={<UPurchaseOrders />} />
          <Route path="purchase/orders/:docEntry" element={<PurchaseOrderDetail />} />
          <Route path="purchase/grpo" element={<UGrpo />} />
          <Route path="purchase/grpo/:docEntry" element={<GrpoDetail />} />
          <Route path="purchase/invoices" element={<UApInvoices />} />
          <Route path="purchase/invoices/:docEntry" element={<ApInvoiceDetail />} />
          {/* portal documents from approved MRP buy quantities; never SAP documents */}
          <Route path="purchase/mrp-requests" element={<MrpPurchaseRequests />} />
          <Route path="purchase/mrp-requests/:id" element={<MrpPurchaseRequestDetail />} />
          <Route path="purchase/mrp-orders" element={<MrpPurchaseOrders />} />
          <Route path="purchase/mrp-orders/:id" element={<MrpPurchaseOrderDetail />} />
          <Route path="purchase/credit-memos" element={<UApCreditMemos />} />
          <Route path="purchase/credit-memos/:docEntry" element={<ApCreditMemoDetail />} />
          <Route path="purchase/payments" element={<UOutgoingPayments />} />
          <Route path="purchase/payments/:docEntry" element={<OutgoingPaymentDetail />} />
          <Route path="purchase/analytics" element={<PurchaseAnalytics />} />

          {/* Sales — real SAP B1 data via GET /api/sales/* */}
          <Route path="crm/:page?" element={<Crm />} />
          <Route path="projects/:page?" element={<Projects />} />
          <Route path="sales" element={<SalesDashboard />} />
          <Route path="sales/overview" element={<SalesOverview />} />
          <Route path="sales/reports" element={<SalesReportsHub />} />
          <Route path="sales/reports/:reportId" element={<SalesReportPage />} />
          <Route path="sales/quotations" element={<USalesQuotations />} />
          <Route path="sales/quotations/:docEntry" element={<SalesQuotationDetail />} />
          <Route path="sales/orders" element={<USalesOrders />} />
          <Route path="sales/orders/:docEntry" element={<SalesOrderDetail />} />
          <Route path="sales/deliveries" element={<UDeliveries />} />
          <Route path="sales/deliveries/:docEntry" element={<DeliveryDetail />} />
          <Route path="sales/invoices" element={<UArInvoices />} />
          <Route path="sales/invoices/:docEntry" element={<ArInvoiceDetail />} />
          <Route path="sales/credit-memos" element={<UArCreditMemos />} />
          <Route path="sales/credit-memos/:docEntry" element={<ArCreditMemoDetail />} />
          <Route path="sales/payments" element={<UIncomingPayments />} />
          <Route path="sales/payments/:docEntry" element={<IncomingPaymentDetail />} />
          <Route path="sales/targets" element={<SalespersonTargets />} />
          <Route path="sales/target-management" element={<TargetManagement />} />
          <Route path="sales/analytics" element={<SalesAnalytics />} />

          {/* Production planning — GET/POST /api/ppc/*; SAP is read only */}
          <Route path="ppc" element={<PpcDashboard />} />
          <Route path="ppc/demand" element={<PpcDemand />} />
          <Route path="ppc/plans" element={<ManufacturingListRedirect doctype="Production Plan" />} />
          <Route path="ppc/plans/new" element={<PpcProductionPlan />} />
          <Route path="ppc/plans/:id" element={<PpcPlanDetail />} />
          <Route path="ppc/plans/:id/production" element={<PpcProductionPlan />} />
          <Route path="ppc/mrp" element={<PpcMrp />} />
          <Route path="ppc/mrp-workspace" element={<PpcMrpWorkspace />} />
          <Route path="ppc/mrp-runs" element={<PpcMrpRuns />} />
          <Route path="ppc/mrp-runs/:id" element={<PpcMrpPreview />} />
          <Route path="ppc/mrp-runs/:id/machine-recommendations" element={<PpcMachineRecommendations />} />
          <Route path="ppc/item-planning" element={<PpcItemPlanning />} />
          <Route path="ppc/capacity" element={<PpcCapacity />} />
          <Route path="ppc/system-status" element={<PpcSystemStatus />} />
          <Route path="ppc/orders" element={<PpcOrders />} />
          <Route path="ppc/gantt" element={<PpcGantt />} />
          <Route path="ppc/proposals" element={<PpcProposals />} />
          <Route path="ppc/items" element={<ManufacturingListRedirect doctype="Item" />} />
          <Route path="ppc/boms" element={<PpcBoms />} />
          <Route path="ppc/bom" element={<ManufacturingListRedirect doctype="BOM" />} />
          <Route path="ppc/bom/new" element={<ProtectedRoute><ErpDocument newDoctype="BOM" /></ProtectedRoute>} />
          <Route path="ppc/bom/portal/new" element={<PpcBomEditor />} />
          <Route path="ppc/bom/portal/:id" element={<PpcBomEditor />} />
          <Route path="ppc/bom/sap/:code" element={<PpcBomEditor />} />
          <Route path="ppc/inventory" element={<PpcInventory />} />
          <Route path="ppc/supply" element={<PpcSupply />} />
          <Route path="ppc/operations" element={<ManufacturingListRedirect doctype="Operation" />} />
          <Route path="ppc/workstations" element={<ManufacturingListRedirect doctype="Workstation" />} />
          <Route path="ppc/routings" element={<ManufacturingListRedirect doctype="Routing" />} />
          <Route path="ppc/routings/:id" element={<PpcRoutingDetail />} />
          <Route path="ppc/departments" element={<PpcDepartments />} />
          <Route path="ppc/shifts" element={<PpcShifts />} />
          <Route path="ppc/calendar" element={<PpcCalendar />} />
          <Route path="ppc/operators" element={<PpcOperators />} />
          <Route path="ppc/batch-safety-instructions" element={<PpcBatchSafetyInstructions />} />
          <Route path="ppc/batch-parameters" element={<PpcBatchParameters />} />
          <Route path="ppc/batch-process-steps" element={<PpcBatchProcessSteps />} />
          <Route path="ppc/batch-material-categories" element={<PpcBatchMaterialCategories />} />
          <Route path="ppc/distillation-categories" element={<PpcDistillationCategories />} />
          <Route path="ppc/distillation-vessels" element={<PpcDistillationVessels />} />
          <Route path="service" element={<ServiceControlTower />} />
          <Route path="administration/whatsapp" element={<Messages/>}/>
          <Route path="service/whatsapp" element={<Messages/>}/>
          <Route path="service/tickets" element={<ServiceTickets />} />
          <Route path="service/assignment" element={<ServiceAssignmentBoard />} />
          <Route path="service/calendar" element={<ServiceCalendar />} />
          <Route path="service/customers" element={<FieldService />} />
          <Route path="service/holidays" element={<Holidays />} />
          <Route path="service/spares" element={<SpareParts />} />
          <Route path="service/orders" element={<ServiceOrders />} />
          <Route path="service/preventive" element={<Navigate to="/service/schedule" replace />} />
          <Route path="service/corrective" element={<Navigate to="/service/schedule?repair=1" replace />} />
          <Route path="service/amc" element={<AmcContracts />} />
          <Route path="service/amc/:id" element={<AmcContracts />} />
          <Route path="service/schedule" element={<FieldService />} />
          <Route path="service/standby" element={<SupportDesk />} /><Route path="service/hierarchy" element={<OrgHierarchy />} /><Route path="service/customer-hierarchy" element={<SupportDesk />} />
<Route path="service/calls" element={<FieldService />} />
          <Route path="service/items" element={<ServiceItems />} />
          <Route path="service/regions" element={<ServiceRegions />} />
          <Route path="service/technicians" element={<ServiceTechnicians />} />
          <Route path="service/messaging" element={<ServiceMessaging />} />
          <Route path="service/inspection/:id" element={<ServiceInspection />} />
          <Route path="service/requests" element={<RegionalTickets />} />
          <Route path="service/equipment" element={<ServiceEquipment />} />
          <Route path="service/equipment/scan/:token" element={<ServiceEquipmentScan />} />
          <Route path="service/:page" element={<ServiceModuleRoutes />} />
          <Route path="ppc/work-orders" element={<ManufacturingListRedirect doctype="Work Order" />} />
          <Route path="ppc/work-orders/closure-approvals" element={<PpcClosureApprovals />} />
          <Route path="ppc/work-orders/:id" element={<PpcWorkOrderDetail />} />
          <Route path="ppc/work-orders/new" element={<PpcWorkOrderWizard />} />
          <Route path="ppc/work-orders/:id/edit" element={<PpcWorkOrderWizard />} />
          <Route path="ppc/work-orders/:id/transfer" element={<PpcMaterialTransferDoc />} />
          <Route path="ppc/material-transfers" element={<PpcTransferDocuments />} />
          <Route path="ppc/manufacturing-settings" element={<PpcManufacturingSettings />} />
          <Route path="ppc/batch-trace" element={<PpcBatchTrace />} />
          <Route path="ppc/material-requests" element={<PpcMaterialRequests />} />
          <Route path="ppc/job-cards" element={<ManufacturingListRedirect doctype="Job Card" />} />
          <Route path="ppc/job-cards/:id" element={<PpcJobCardDetail />} />
          <Route path="ppc/my-job-cards" element={<PpcMyJobCards />} />
          <Route path="ppc/production" element={<PpcMfgDashboard />} />
          <Route path="ppc/reports" element={<PpcReports />} />
          <Route path="ppc/gantt-production" element={<PpcProductionGantt />} />
          <Route path="ppc/control-tower" element={<PpcControlTower />} />
          <Route path="ppc/workstation-calendar" element={<PpcWorkstationCalendar />} />
          <Route path="ppc/production-entry" element={<PpcProductionEntry />} />
          <Route path="ppc/materials/availability" element={<PpcMaterialAvailability />} />
          <Route path="ppc/materials/:kind" element={<PpcMaterialRegister />} />
          <Route path="ppc/finished-goods" element={<PpcFinishedGoods />} />
          <Route path="ppc/quality/templates" element={<PpcQualityTemplates />} />
          <Route path="ppc/quality/inspections" element={<PpcInspections />} />
          <Route path="ppc/quality/scrap" element={<PpcScrapRegister />} />
          <Route path="ppc/quality/rework" element={<PpcReworkRegister />} />
          <Route path="ppc/shop-floor" element={<PpcShopFloor />} />
          <Route path="ppc/material-requests/:id" element={<PpcDocumentPage key="material-request" kind="material-request" />} />
          <Route path="ppc/material-transfers/:id" element={<PpcDocumentPage key="material-transfer" kind="material-transfer" />} />
          <Route path="ppc/quality/inspections/:id" element={<PpcDocumentPage key="inspection" kind="inspection" />} />
          <Route path="ppc/quality/rework/:id" element={<PpcDocumentPage key="rework" kind="rework" />} />
          <Route path="ppc/quality/scrap/:id" element={<PpcDocumentPage key="scrap" kind="scrap" />} />
          <Route path="ppc/production-entries/:id" element={<PpcDocumentPage key="production-entry" kind="production-entry" />} />
          <Route path="ppc/finished-goods/:id" element={<PpcDocumentPage key="receipt" kind="receipt" />} />
          <Route path="ppc/sales-order/:docNum" element={<PpcSalesOrderRef />} />
          <Route path="ppc/bom/code/:code" element={<PpcBomByCode />} />

          {/* Production — real SAP B1 data via GET /api/production/* */}
          <Route path="production" element={<ProductionDashboard />} />
          <Route path="production/boms" element={<Boms />} />
          <Route path="production/boms/:code" element={<BomDetail />} />
          <Route path="production/orders" element={<ProductionOrders />} />
          <Route path="production/orders/:docEntry" element={<ProductionOrderDetail />} />
          <Route path="production/material-requirements" element={<MaterialRequirements />} />
          <Route path="production/consumption" element={<Consumption />} />
          <Route path="production/receipts" element={<Receipts />} />
          <Route path="production/analytics" element={<ProductionAnalytics />} />

          {/* Finance — real SAP B1 data via GET /api/finance/* */}
          <Route path="finance" element={<FinanceDashboard />} />
          <Route path="finance/chart-of-accounts" element={<ChartOfAccounts />} />
          <Route path="finance/ledger" element={<GeneralLedger />} />
          <Route path="finance/journal-entries" element={<JournalEntries />} />
          <Route path="finance/journal-entries/:transId" element={<JournalEntryDetail />} />
          <Route path="finance/bp-ledger" element={<BpLedger />} />
          <Route path="finance/receivables" element={<Receivables />} />
          <Route path="finance/payables" element={<Payables />} />
          <Route path="finance/incoming-payments" element={<FinanceIncomingPayments />} />
          <Route path="finance/outgoing-payments" element={<FinanceOutgoingPayments />} />
          <Route path="finance/bank-cash" element={<BankCash />} />
          <Route path="finance/trial-balance" element={<TrialBalance />} />
          <Route path="finance/profit-loss" element={<ProfitLoss />} />
          <Route path="finance/balance-sheet" element={<BalanceSheet />} />
          <Route path="finance/tax" element={<Tax />} />
          <Route path="finance/analytics" element={<FinanceAnalytics />} />

          {/* Project Management and CRM: real modules over the portal API (migrations 061-063). */}
          <Route path="adv-project" element={<ProjectDashboard />} />
          <Route path="adv-project/projects" element={<ProjectList />} />
          <Route path="adv-project/projects/:id" element={<ProjectWorkspace />} />
          <Route path="adv-project/my-projects" element={<ProjectList mine />} />
          <Route path="adv-project/my-tasks" element={<MyTasks />} />
          <Route path="adv-project/boards" element={<ProjectBoards />} />
          <Route path="adv-project/milestones" element={<MilestonesPage />} />
          <Route path="adv-project/calendar" element={<ProjectCalendarPage />} />
          <Route path="adv-project/gantt" element={<ProjectGantt />} />
          <Route path="adv-project/resources" element={<ResourcesPage />} />
          <Route path="adv-project/timesheets" element={<TimesheetsPage />} />
          <Route path="adv-project/documents" element={<ProjectDocuments />} />
          <Route path="adv-project/reports" element={<ProjectReports />} />
          <Route path="adv-project/settings" element={<ProjectSettings />} />
          <Route path="adv-crm" element={<CrmDashboard />} />
          <Route path="adv-crm/leads" element={<CrmLeads />} />
          <Route path="adv-crm/leads/:id" element={<LeadDetail />} />
          <Route path="adv-crm/contacts" element={<CrmContacts />} />
          <Route path="adv-crm/accounts" element={<CrmAccounts />} />
          <Route path="adv-crm/accounts/:id" element={<Account360 />} />
          <Route path="adv-crm/opportunities" element={<CrmOpportunities />} />
          <Route path="adv-crm/opportunities/:id" element={<OpportunityDetail />} />
          <Route path="adv-crm/pipeline" element={<CrmPipeline />} />
          <Route path="adv-crm/activities" element={<CrmActivities />} />
          <Route path="adv-crm/follow-ups" element={<CrmActivities followUps />} />
          <Route path="adv-crm/campaigns" element={<CrmCampaigns />} />
          <Route path="adv-crm/quotations" element={<CrmQuotations />} />
          <Route path="adv-crm/calendar" element={<CrmCalendar />} />
          <Route path="adv-crm/timeline" element={<CrmTimeline />} />
          <Route path="adv-crm/reports" element={<CrmReports />} />
          <Route path="adv-crm/settings" element={<CrmSettings />} />
          {/* Reports Center — real SAP B1 data, reusing the Sales/Purchase/
              Production/Finance/Inventory APIs above via src/data/reportCatalog.ts,
              plus the small set of genuinely new GET /api/reports/* endpoints. */}
          <Route path="reports" element={<ReportsCenter />} />
          <Route path="reports/management/summary" element={<ManagementSummaryReport />} />
          <Route path="reports/:categoryId" element={<ReportCategoryPage />} />
          <Route path="reports/:categoryId/:reportId" element={<ReportPage />} />

          {/* Administration — RBAC: Users / Roles / Permissions. Each route also
              requires Administration.View; the menu item itself is hidden without it. */}
          <Route
            path="administration"
            element={
              <ProtectedRoute>
                <Navigate to="/administration/users" replace />
              </ProtectedRoute>
            }
          />
          <Route
            path="administration/users"
            element={
              <ProtectedRoute>
                <AdminUsers />
              </ProtectedRoute>
            }
          />
          <Route
            path="administration/roles"
            element={
              <ProtectedRoute>
                <AdminRoles />
              </ProtectedRoute>
            }
          />
          <Route
            path="administration/series"
            element={
              <ProtectedRoute>
                <AdminSeriesCreation />
              </ProtectedRoute>
            }
          />
          <Route
            path="administration/permissions"
            element={
              <ProtectedRoute>
                <AdminPermissions />
              </ProtectedRoute>
            }
          />
          <Route path="erp-lab/leads" element={<ProtectedRoute><ErpFormLab key="Lead" type="Lead" /></ProtectedRoute>} />
          <Route path="erp-lab/companies" element={<ProtectedRoute><ErpFormLab key="Company" type="Company" /></ProtectedRoute>} />
          <Route path="erp/docs/:doctype" element={<ProtectedRoute><ErpList /></ProtectedRoute>} />
          <Route path="erp/docs/:doctype/new" element={<ProtectedRoute><ErpDocument /></ProtectedRoute>} />
          <Route path="erp/docs/:doctype/:name" element={<ProtectedRoute><ErpDocument /></ProtectedRoute>} />
          <Route path="erp/m/:area" element={<ProtectedRoute><ModulePage /></ProtectedRoute>} />
          <Route path="erp/m/:area/:page" element={<ProtectedRoute><ModulePage /></ProtectedRoute>} />
          <Route path="erp/compare" element={<ProtectedRoute><QuotationCompare /></ProtectedRoute>} />
          <Route path="erp/draft/:id" element={<ProtectedRoute><DraftRedirect /></ProtectedRoute>} />
          <Route path="sales/draft/:id" element={<ProtectedRoute><DraftDocument /></ProtectedRoute>} />
          <Route path="purchase/draft/:id" element={<ProtectedRoute><DraftDocument /></ProtectedRoute>} />
          <Route
            path="administration/erpnext" element={<ProtectedRoute><ErpNext /></ProtectedRoute>} />
          <Route path="administration/server-configuration"
            element={
              <ProtectedRoute>
                <AdminServerConfiguration />
              </ProtectedRoute>
            }
          />
          <Route
            path="administration/email-configuration"
            element={
              <ProtectedRoute>
                <AdminEmailConfiguration />
              </ProtectedRoute>
            }
          />
          <Route
            path="administration/email-notifications"
            element={
              <ProtectedRoute>
                <AdminEmailNotifications />
              </ProtectedRoute>
            }
          />

          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </Suspense>
  );
}

function NotFound() {
  return (
    <div className="flex flex-col items-center justify-center py-24 text-center px-4">
      <div className="h-12 w-12 rounded-2xl bg-surface-tertiary text-ink-tertiary flex items-center justify-center mb-4">
        <Compass className="h-5 w-5" />
      </div>
      <h1 className="text-xl font-semibold text-ink-primary mb-1.5">Page not found</h1>
      <p className="text-ink-secondary text-sm">The page you're looking for doesn't exist.</p>
    </div>
  );
}

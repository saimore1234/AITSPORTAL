import {
  Home,
  Users,
  Handshake,
  ShoppingCart,
  ShoppingBag,
  Warehouse,
  Factory,
  Wallet,
  Landmark,
  FileBarChart,
  ShieldCheck,
  CalendarRange,
  Wrench,
  KanbanSquare,
  Contact,
  FolderKanban,
  type LucideIcon
} from 'lucide-react';
import { crmSections } from '../../features/crm/catalog';
import { projectSections } from '../../features/projects/catalog';

/** A link in the mega-menu. `to` omitted = the screen doesn't exist yet; it's
 *  shown disabled with a "Soon" tag rather than linking to a fake page. */
export interface ShellLink {
  label: string;
  to?: string;
  requiredPermission?: string;
}

export interface ShellSection {
  title: string;
  links: ShellLink[];
}

export interface ShellModule {
  key: string;
  label: string;
  icon: LucideIcon;
  /** Where the module bar tab navigates. */
  to: string;
  /** Route prefixes that make this module "active" in the module bar. */
  match: string[];
  sections: ShellSection[];
  requiredPermission?: string;
}

export const shellModules: ShellModule[] = [
  {
    key: 'home',
    label: 'Home',
    icon: Home,
    to: '/',
    match: ['/', '/dashboard'],
    sections: [
      {
        title: 'General',
        links: [{ label: 'Home', to: '/' }]
      }
    ]
  },
  {
    key: 'business-partners',
    label: 'Business Partners',
    icon: Users,
    to: '/customers',
    match: ['/customers', '/suppliers', '/business-partners'],
    sections: [
      {
        title: 'Business Partners',
        links: [
          { label: 'Customers', to: '/customers' },
          { label: 'Suppliers', to: '/suppliers' },
          { label: 'Business Partner Ledger', to: '/finance/bp-ledger' }
        ]
      }
    ]
  },
  {
    key: 'crm', label: 'CRM', icon: Handshake, to: '/crm', match: ['/crm'],
    sections: crmSections
  },
  {
    key: 'sales',
    label: 'Sales',
    icon: ShoppingCart,
    to: '/sales',
    match: ['/sales', '/erp/docs/Quotation', '/erp/docs/Sales%20Order', '/erp/docs/Delivery%20Note', '/erp/docs/Sales%20Invoice', '/erp/docs/Customer'],
    sections: [
      {
        title: 'Sales',
        links: [
          { label: 'Sales Dashboard', to: '/sales' },
          { label: 'Sales Quotations', to: '/sales/quotations' },
          { label: 'Sales Orders', to: '/sales/orders' },
          { label: 'Deliveries', to: '/sales/deliveries' },
          { label: 'A/R Invoices', to: '/sales/invoices' },
          { label: 'A/R Credit Memos', to: '/sales/credit-memos' },
          { label: 'Incoming Payments', to: '/sales/payments' }
        ]
      }
    ]
  },
  {
    key: 'purchase',
    label: 'Purchasing',
    icon: ShoppingBag,
    to: '/purchase',
    match: ['/purchase', '/erp/compare', '/erp/docs/Supplier', '/erp/docs/Material%20Request', '/erp/docs/Request%20for%20Quotation', '/erp/docs/Supplier%20Quotation', '/erp/docs/Purchase%20Order', '/erp/docs/Purchase%20Receipt', '/erp/docs/Purchase%20Invoice'],
    sections: [
      {
        title: 'Purchasing',
        links: [
          { label: 'Purchase Dashboard', to: '/purchase' },
          { label: 'Purchase Requests', to: '/purchase/requests' },
          { label: 'MRP Purchase Requests', to: '/purchase/mrp-requests' },
          { label: 'MRP Purchase Orders (draft)', to: '/purchase/mrp-orders' },
          { label: 'Purchase Quotations', to: '/purchase/quotations' },
          { label: 'Purchase Orders', to: '/purchase/orders' },
          { label: 'GRPO', to: '/purchase/grpo' },
          { label: 'A/P Invoices', to: '/purchase/invoices' },
          { label: 'A/P Credit Memos', to: '/purchase/credit-memos' },
          { label: 'Outgoing Payments', to: '/purchase/payments' },
          { label: 'Requests for Quotation', to: '/erp/docs/Request%20for%20Quotation' },
          { label: 'Quotation Comparison', to: '/erp/compare' }
        ]
      }
    ]
  },
  {
    key: 'inventory',
    label: 'Inventory',
    icon: Warehouse,
    to: '/inventory',
    match: ['/inventory', '/items', '/erp/m/inventory', '/erp/docs/Item', '/erp/docs/Item%20Group', '/erp/docs/Warehouse', '/erp/docs/Brand', '/erp/docs/UOM', '/erp/docs/Stock%20Entry', '/erp/docs/Stock%20Reconciliation', '/erp/docs/Batch', '/erp/docs/Serial%20No', '/erp/docs/Quality%20Inspection', '/erp/docs/Landed%20Cost%20Voucher'],
    sections: [
      {
        title: 'Inventory',
        links: [
          { label: 'Inventory Dashboard', to: '/inventory' },
          { label: 'Spare Parts', to: '/inventory/spares' },
          { label: 'Items', to: '/items' },
          { label: 'Stock', to: '/inventory' },
          { label: 'Inventory Reports', to: '/reports/inventory' }
        ]
      },
      {
        title: 'Stock Management',
        links: [
          { label: 'Stock Dashboard', to: '/erp/m/inventory/dashboard' },
          { label: 'Item Master', to: '/erp/m/inventory/items' },
          { label: 'Item Groups', to: '/erp/m/inventory/item-groups' },
          { label: 'Warehouse Tree', to: '/erp/m/inventory/warehouse-tree' },
          { label: 'Warehouses', to: '/erp/m/inventory/warehouses' },
          { label: 'Units of Measure', to: '/erp/m/inventory/uom' },
          { label: 'Price Lists', to: '/erp/m/inventory/price-lists' },
          { label: 'Item Prices', to: '/erp/m/inventory/item-prices' },
          { label: 'Batches', to: '/erp/m/inventory/batches' },
          { label: 'Serial Numbers', to: '/erp/m/inventory/serials' }
        ]
      },
      {
        title: 'Stock Transactions',
        links: [
          { label: 'Stock Entries', to: '/erp/m/inventory/stock-entries' },
          { label: 'Material Receipt', to: '/erp/m/inventory/material-receipt' },
          { label: 'Material Issue', to: '/erp/m/inventory/material-issue' },
          { label: 'Material Transfer', to: '/erp/m/inventory/material-transfer' },
          { label: 'Stock Reconciliation', to: '/erp/m/inventory/reconciliation' },
          { label: 'Quality Inspection', to: '/erp/m/inventory/quality' }
        ]
      },
      {
        title: 'Stock Reports',
        links: [
          { label: 'Stock Balance', to: '/erp/m/inventory/stock-balance' },
          { label: 'Stock Ledger', to: '/erp/m/inventory/stock-ledger' },
          { label: 'Stock Ageing', to: '/erp/m/inventory/stock-ageing' },
          { label: 'Reorder Management', to: '/erp/m/inventory/reorder' }
        ]
      }
    ]
  },
  {
    key: 'production',
    label: 'Production',
    icon: Factory,
    to: '/production',
    match: ['/production'],
    sections: [
      {
        title: 'Production',
        links: [
          { label: 'Production Dashboard', to: '/production' },
          { label: 'Bill of Materials', to: '/production/boms' },
          { label: 'Production Orders', to: '/production/orders' },
          { label: 'Material Issue', to: '/production/consumption' },
          { label: 'Receipt from Production', to: '/production/receipts' },
          { label: 'Production Reports', to: '/reports/production' }
        ]
      }
    ]
  },
  {
    key: 'ppc',
    label: 'Manufacturing',
    icon: CalendarRange,
    to: '/ppc',
    match: ['/ppc', '/erp/m/manufacturing', '/erp/docs/BOM', '/erp/docs/Work%20Order', '/erp/docs/Job%20Card', '/erp/docs/Production%20Plan', '/erp/docs/Workstation', '/erp/docs/Operation', '/erp/docs/Routing'],
    requiredPermission: 'PPC.View',
    sections: [
      {
        title: 'Manufacturing',
        links: [
          { label: 'Manufacturing Dashboard', to: '/ppc' },
          { label: 'Production Dashboard', to: '/ppc/production' },
          { label: 'Production Control Board', to: '/erp/m/manufacturing/dashboard' },
          { label: 'BOM Explorer', to: '/erp/m/manufacturing/bom-tree' },
          { label: 'Production Plans', to: '/erp/m/manufacturing/production-plans' },
          { label: 'Work Orders', to: '/erp/m/manufacturing/work-orders' },
          { label: 'Job Cards', to: '/erp/m/manufacturing/job-cards' },
          { label: 'Material Consumption', to: '/erp/m/manufacturing/material-consumption' },
          { label: 'Finished Goods Receipt', to: '/erp/m/manufacturing/finished-goods' },
          { label: 'Operations & Routing', to: '/erp/m/manufacturing/operations' },
          { label: 'Workstations', to: '/erp/m/manufacturing/workstations' },
          { label: 'Subcontracting', to: '/erp/m/manufacturing/subcontracting' },
          { label: 'Material Requirement Planning', to: '/erp/m/manufacturing/planning-report' },
          { label: 'BOM Costing', to: '/erp/m/manufacturing/bom-stock' },
          { label: 'Production Costing', to: '/erp/m/manufacturing/production-analytics' }
        ]
      },
      {
        title: 'Masters',
        links: [
          { label: 'Item Master', to: '/ppc/items' },
          { label: 'Bill of Materials', to: '/erp/docs/BOM' },
          { label: 'Portal BOMs (PPC)', to: '/ppc/bom' },
          { label: 'BOM Explorer', to: '/ppc/boms' },
          { label: 'Operation Master', to: '/ppc/operations' },
          { label: 'Workstation Master', to: '/ppc/workstations' },
          { label: 'Routing Master', to: '/ppc/routings' },
          { label: 'Department Master', to: '/ppc/departments' },
          { label: 'Shift Master', to: '/ppc/shifts' },
          { label: 'Production Calendar', to: '/ppc/calendar' },
          { label: 'Operator Assignment', to: '/ppc/operators' },
          { label: 'Batch Safety Instructions', to: '/ppc/batch-safety-instructions' },
          { label: 'Batch Parameters', to: '/ppc/batch-parameters' },
          { label: 'Batch Process Instructions', to: '/ppc/batch-process-steps' },
          { label: 'Batch Material Categories', to: '/ppc/batch-material-categories' },
          { label: 'Distillation Output Categories', to: '/ppc/distillation-categories' },
          { label: 'Distillation Vessels', to: '/ppc/distillation-vessels' },
          { label: 'Manufacturing Settings', to: '/ppc/manufacturing-settings' }
        ]
      },
      {
        title: 'MRP',
        links: [
          { label: 'Material Initiate', to: '/ppc/mrp' },
          { label: 'MRP Dashboard', to: '/ppc/mrp-workspace' },
          { label: 'MRP (Material Planning)', to: '/ppc/demand' },
          { label: 'MRP Runs & Approvals', to: '/ppc/mrp-runs' },
          { label: 'Item Planning (Make / Buy)', to: '/ppc/item-planning' },
          { label: 'MRP Proposals', to: '/ppc/proposals' }
        ]
      },
      {
        title: 'Planning',
        links: [
          { label: 'New Production Plan', to: '/ppc/plans/new' },
          { label: 'Production Plans', to: '/ppc/plans' },
          { label: 'Capacity Planning', to: '/ppc/capacity' },
          { label: 'Gantt Planning', to: '/ppc/gantt' },
          { label: 'Open Supply', to: '/ppc/supply' },
          { label: 'Inventory by Warehouse', to: '/ppc/inventory' },
          { label: 'Material Availability', to: '/ppc/materials/availability' }
        ]
      },
      {
        title: 'Production Execution',
        links: [
          { label: 'Work Orders', to: '/ppc/work-orders' },
          { label: 'Closure Approvals', to: '/ppc/work-orders/closure-approvals' },
          { label: 'Job Cards', to: '/ppc/job-cards' },
          { label: 'My Job Cards', to: '/ppc/my-job-cards' },
          { label: 'Shop Floor', to: '/ppc/shop-floor' },
          { label: 'Material Requests', to: '/ppc/material-requests' },
          { label: 'Material Transfer', to: '/ppc/materials/transfer' },
          { label: 'Transfer Documents', to: '/ppc/material-transfers' },
          { label: 'Material Issue', to: '/ppc/materials/issue' },
          { label: 'Material Consumption', to: '/ppc/materials/consumption' },
          { label: 'Material Return', to: '/ppc/materials/return' },
          { label: 'Production Entry', to: '/ppc/production-entry' },
          { label: 'Finished Goods Receipt', to: '/ppc/finished-goods' },
          { label: 'Stock Movement', to: '/ppc/materials/movements' },
          { label: 'Batch Traceability', to: '/ppc/batch-trace' },
          { label: 'Production Gantt', to: '/ppc/gantt-production' },
          { label: 'PPC Control Tower', to: '/ppc/control-tower' },
          { label: 'Workstation Calendar', to: '/ppc/workstation-calendar' },
          { label: 'SAP Production Orders', to: '/ppc/orders' }
        ]
      },
      {
        title: 'Quality',
        links: [
          { label: 'Quality Templates', to: '/ppc/quality/templates' },
          { label: 'Quality Inspection', to: '/ppc/quality/inspections' },
          { label: 'Scrap Entry', to: '/ppc/quality/scrap' },
          { label: 'Rework Orders', to: '/ppc/quality/rework' }
        ]
      },
      {
        title: 'Reports',
        links: [
          { label: 'Manufacturing Reports', to: '/ppc/reports' },
          { label: 'System Status', to: '/ppc/system-status' }
        ]
      }
    ]
  },
  {
    key: 'projects', label: 'Project', icon: FolderKanban, to: '/projects', match: ['/projects'],
    sections: projectSections
  },
  {
    key: 'service',
    label: 'Service',
    icon: Wrench,
    to: '/service',
    match: ['/service'],
    sections: [
      {
        title: 'Overview',
        links: [
          { label: 'Control Tower', to: '/service' },
          { label: 'Tickets', to: '/service/tickets' },
          { label: 'Technician Assignment Board', to: '/service/assignment' },
          { label: 'Maintenance Calendar', to: '/service/calendar' }
        ]
      },
      {
        title: 'Operations',
        links: [
          { label: 'Service Items', to: '/service/items' },
          { label: 'Regions and Routing', to: '/service/regions' },
          { label: 'Technicians', to: '/service/technicians' },
          { label: 'Messaging', to: '/service/messaging' },
          { label: 'Regional Ticket Queue', to: '/service/requests' },
          { label: 'Standby Service', to: '/service/standby' },
          { label: 'Hierarchy', to: '/service/hierarchy' },
{ label: 'Service Calls', to: '/service/calls' },
          { label: 'Work Orders', to: '/service/work-orders' },
          { label: 'Preventive Maintenance', to: '/service/schedule' },
          { label: 'Corrective Maintenance', to: '/service/schedule?repair=1' },
          { label: 'Breakdowns', to: '/service/breakdowns' },
          { label: 'Installation & Warranty', to: '/service/installation' },
          { label: 'Spare Parts Requests', to: '/service/spares' },
          { label: 'Pending Customer OTP', to: '/service/pending-otp' }
        ]
      },
      {
        title: 'Contracts and customers',
        links: [
          { label: 'AMC Contracts', to: '/service/amc' },
          { label: 'Holidays', to: '/service/holidays' },
          { label: 'Spare parts', to: '/service/spares' },
          { label: 'Sales orders', to: '/service/orders' },
          { label: 'Visit Planner', to: '/service/schedule' },
          { label: 'Equipment 360°', to: '/service/equipment' },
          { label: 'Customer 360°', to: '/service/customers' },
          { label: 'Technicians', to: '/service/technicians' }
        ]
      },
      {
        title: 'Quality and reporting',
        links: [
          { label: 'SLA & Escalations', to: '/service/sla' },
          { label: 'Customer Feedback', to: '/service/feedback' },
          { label: 'Reports & Analytics', to: '/service/reports' }
        ]
      }
    ]
  },
  {
    key: 'advproject',
    label: 'Project Workspace',
    icon: KanbanSquare,
    to: '/adv-project',
    match: ['/adv-project'],
    requiredPermission: 'AdvProject.View',
    sections: [
      {
        title: 'Overview',
        links: [
          { label: 'Project Dashboard', to: '/adv-project' },
          { label: 'All Projects', to: '/adv-project/projects' },
          { label: 'My Projects', to: '/adv-project/my-projects' },
          { label: 'My Tasks', to: '/adv-project/my-tasks' }
        ]
      },
      {
        title: 'Planning',
        links: [
          { label: 'Project Boards', to: '/adv-project/boards' },
          { label: 'Milestones', to: '/adv-project/milestones' },
          { label: 'Task Calendar', to: '/adv-project/calendar' },
          { label: 'Gantt Chart', to: '/adv-project/gantt' },
          { label: 'Resource Management', to: '/adv-project/resources' }
        ]
      },
      {
        title: 'Delivery',
        links: [
          { label: 'Timesheets', to: '/adv-project/timesheets' },
          { label: 'Project Documents', to: '/adv-project/documents' },
          { label: 'Project Reports', to: '/adv-project/reports' },
          { label: 'Project Settings', to: '/adv-project/settings' }
        ]
      }
    ]
  },
  {
    key: 'advcrm',
    label: 'CRM Workspace',
    icon: Contact,
    to: '/adv-crm',
    match: ['/adv-crm'],
    requiredPermission: 'AdvCrm.View',
    sections: [
      {
        title: 'Sales',
        links: [
          { label: 'CRM Dashboard', to: '/adv-crm' },
          { label: 'Leads', to: '/adv-crm/leads' },
          { label: 'Contacts', to: '/adv-crm/contacts' },
          { label: 'Accounts / Customers', to: '/adv-crm/accounts' },
          { label: 'Opportunities', to: '/adv-crm/opportunities' },
          { label: 'Sales Pipeline', to: '/adv-crm/pipeline' },
          { label: 'Quotations', to: '/adv-crm/quotations' }
        ]
      },
      {
        title: 'Engagement',
        links: [
          { label: 'Activities', to: '/adv-crm/activities' },
          { label: 'Follow-ups', to: '/adv-crm/follow-ups' },
          { label: 'Campaigns', to: '/adv-crm/campaigns' },
          { label: 'CRM Calendar', to: '/adv-crm/calendar' },
          { label: 'Customer Timeline', to: '/adv-crm/timeline' }
        ]
      },
      {
        title: 'Insight',
        links: [
          { label: 'CRM Reports', to: '/adv-crm/reports' },
          { label: 'CRM Settings', to: '/adv-crm/settings' }
        ]
      }
    ]
  },
  {
    key: 'finance',
    label: 'Finance',
    icon: Wallet,
    to: '/finance',
    match: ['/finance', '/erp/m/accounting', '/erp/m/assets', '/erp/docs/Payment%20Entry', '/erp/docs/Journal%20Entry', '/erp/docs/Account', '/erp/docs/Cost%20Center', '/erp/docs/Fiscal%20Year', '/erp/docs/Mode%20of%20Payment', '/erp/docs/Bank%20Account', '/erp/docs/Budget', '/erp/docs/Asset', '/erp/docs/Asset%20Category', '/erp/docs/Asset%20Movement', '/erp/docs/Asset%20Maintenance', '/erp/docs/Asset%20Repair', '/erp/docs/Asset%20Value%20Adjustment', '/erp/docs/Location'],
    sections: [
      {
        title: 'Finance',
        links: [
          { label: 'Finance Dashboard', to: '/finance' },
          { label: 'Chart of Accounts', to: '/finance/chart-of-accounts' },
          { label: 'Journal Entries', to: '/finance/journal-entries' },
          { label: 'General Ledger', to: '/finance/ledger' },
          { label: 'Receivables (A/R)', to: '/finance/receivables' },
          { label: 'Payables (A/P)', to: '/finance/payables' },
          { label: 'Trial Balance', to: '/finance/trial-balance' },
          { label: 'Profit & Loss', to: '/finance/profit-loss' },
          { label: 'Balance Sheet', to: '/finance/balance-sheet' },
        ]
      },
      {
        title: 'Accounting',
        links: [
          { label: 'Accounting Dashboard', to: '/erp/m/accounting/dashboard' },
          { label: 'Chart of Accounts Tree', to: '/erp/m/accounting/chart-of-accounts' },
          { label: 'Cost Centre Tree', to: '/erp/m/accounting/cost-centres' },
          { label: 'Journal Entry', to: '/erp/m/accounting/journals' },
          { label: 'Incoming Payments', to: '/erp/m/accounting/incoming' },
          { label: 'Outgoing Payments', to: '/erp/m/accounting/outgoing' },
          { label: 'Bank Accounts', to: '/erp/m/accounting/bank-accounts' },
          { label: 'Bank Reconciliation', to: '/erp/m/accounting/bank-reconciliation' }
        ]
      },
      {
        title: 'Financial Reports',
        links: [
          { label: 'General Ledger', to: '/erp/m/accounting/general-ledger' },
          { label: 'Trial Balance', to: '/erp/m/accounting/trial-balance' },
          { label: 'Profit and Loss', to: '/erp/m/accounting/profit-loss' },
          { label: 'Balance Sheet', to: '/erp/m/accounting/balance-sheet' },
          { label: 'Cash Flow', to: '/erp/m/accounting/cash-flow' },
          { label: 'Accounts Receivable', to: '/erp/m/accounting/receivable' },
          { label: 'Accounts Payable', to: '/erp/m/accounting/payable' },
          { label: 'Customer Ledger', to: '/erp/m/accounting/receivable-summary' },
          { label: 'Supplier Ledger', to: '/erp/m/accounting/payable-summary' },
          { label: 'GST Sales Register', to: '/erp/m/accounting/gst-sales' },
          { label: 'GST Purchase Register', to: '/erp/m/accounting/gst-purchase' }
        ]
      },
      {
        title: 'Fixed Assets',
        links: [
          { label: 'Assets Dashboard', to: '/erp/m/assets/dashboard' },
          { label: 'Asset Master', to: '/erp/m/assets/assets' },
          { label: 'Asset Categories', to: '/erp/m/assets/categories' },
          { label: 'Asset Locations', to: '/erp/m/assets/locations' },
          { label: 'Asset Register', to: '/erp/m/assets/register' },
          { label: 'Capitalization', to: '/erp/m/assets/capitalization' },
          { label: 'Movement & Assignment', to: '/erp/m/assets/movements' },
          { label: 'Maintenance', to: '/erp/m/assets/maintenance' },
          { label: 'Repairs', to: '/erp/m/assets/repairs' },
          { label: 'Depreciation Schedule', to: '/erp/m/assets/depreciation-ledger' },
          { label: 'Value Adjustment', to: '/erp/m/assets/value-adjustments' },
          { label: 'Asset Sale', to: '/erp/m/assets/disposals' }
        ]
      }
    ]
  },
  {
    key: 'banking',
    label: 'Banking',
    icon: Landmark,
    to: '/finance/bank-cash',
    match: ['/finance/bank-cash', '/finance/incoming-payments', '/finance/outgoing-payments'],
    sections: [
      {
        title: 'Banking',
        links: [
          { label: 'Bank / Cash', to: '/finance/bank-cash' },
          { label: 'Incoming Payments', to: '/finance/incoming-payments' },
          { label: 'Outgoing Payments', to: '/finance/outgoing-payments' }
        ]
      }
    ]
  },
  {
    key: 'reports',
    label: 'Reports',
    icon: FileBarChart,
    to: '/reports',
    match: ['/reports'],
    sections: [
      {
        title: 'Reports',
        links: [
          { label: 'Report Center', to: '/reports' },
          { label: 'Sales Reports', to: '/reports/sales' },
          { label: 'Purchase Reports', to: '/reports/purchase' },
          { label: 'Inventory Reports', to: '/reports/inventory' },
          { label: 'Production Reports', to: '/reports/production' },
          { label: 'Finance Reports', to: '/reports/finance' },
          { label: 'Tax / GST Reports', to: '/reports/tax' },
          { label: 'Business Partner Reports', to: '/reports/business-partners' }
        ]
      }
    ]
  },
  {
    key: 'administration',
    label: 'Administration',
    icon: ShieldCheck,
    to: '/administration/users',
    match: ['/administration'],
    requiredPermission: 'Administration.View',
    sections: [
      {
        title: 'Administration',
        links: [
          { label: 'Users', to: '/administration/users' },
          { label: 'Roles', to: '/administration/roles' },
          { label: 'Permissions', to: '/administration/permissions' },
          { label: 'ERPNext Configuration', to: '/administration/erpnext', requiredPermission: 'ServerConfiguration.View' },
          { label: 'SAP B1 Server Configuration', to: '/administration/server-configuration', requiredPermission: 'ServerConfiguration.View' },
          { label: 'Email Configuration', to: '/administration/email-configuration', requiredPermission: 'EmailConfiguration.View' },
          { label: 'Email Notifications', to: '/administration/email-notifications', requiredPermission: 'Notification.View' },
          { label: 'Audit Log' }
        ]
      }
    ]
  }
];

export function isModuleActive(m: ShellModule, pathname: string): boolean {
  if (m.key === 'home') return pathname === '/' || pathname === '/dashboard';
  return m.match.some((p) => pathname === p || pathname.startsWith(p + '/'));
}

/** Banking claims its three finance routes, so Finance must not light up for them. */
export function activeModuleKey(pathname: string): string | null {
  const banking = shellModules.find((m) => m.key === 'banking')!;
  if (isModuleActive(banking, pathname)) return 'banking';
  return shellModules.find((m) => isModuleActive(m, pathname))?.key ?? null;
}

/** Human title for a route, used by Recent Documents and Favorites. */
const TITLES: Array<[RegExp, string]> = [
  [/^\/customers\/(.+)$/, 'Customer $1'],
  [/^\/suppliers\/(.+)$/, 'Supplier $1'],
  [/^\/items\/(.+)$/, 'Item $1'],
  [/^\/sales\/quotations\/(.+)$/, 'Sales Quotation $1'],
  [/^\/sales\/orders\/(.+)$/, 'Sales Order $1'],
  [/^\/sales\/deliveries\/(.+)$/, 'Delivery $1'],
  [/^\/sales\/invoices\/(.+)$/, 'A/R Invoice $1'],
  [/^\/sales\/credit-memos\/(.+)$/, 'A/R Credit Memo $1'],
  [/^\/sales\/payments\/(.+)$/, 'Incoming Payment $1'],
  [/^\/purchase\/requests\/(?!new$)(.+)$/, 'Purchase Request $1'],
  [/^\/purchase\/quotations\/(.+)$/, 'Purchase Quotation $1'],
  [/^\/purchase\/orders\/(.+)$/, 'Purchase Order $1'],
  [/^\/purchase\/grpo\/(.+)$/, 'GRPO $1'],
  [/^\/purchase\/invoices\/(.+)$/, 'A/P Invoice $1'],
  [/^\/purchase\/credit-memos\/(.+)$/, 'A/P Credit Memo $1'],
  [/^\/purchase\/payments\/(.+)$/, 'Outgoing Payment $1'],
  [/^\/production\/boms\/(.+)$/, 'BOM $1'],
  [/^\/production\/orders\/(.+)$/, 'Production Order $1'],
  [/^\/finance\/journal-entries\/(.+)$/, 'Journal Entry $1']
];

/** Document-detail routes get a title; list/dashboard pages return null (not tracked as "documents"). */
export function documentTitle(pathname: string): string | null {
  for (const [re, tpl] of TITLES) {
    const m = pathname.match(re);
    if (m) return tpl.replace('$1', decodeURIComponent(m[1]));
  }
  return null;
}

/** Title for any route, for Favorites. Falls back to the matching mega-menu link, then the path. */
export function pageTitle(pathname: string): string {
  const doc = documentTitle(pathname);
  if (doc) return doc;
  for (const m of shellModules) {
    for (const s of m.sections) {
      const l = s.links.find((x) => x.to === pathname);
      if (l) return l.label;
    }
  }
  return pathname === '/' ? 'Home' : pathname;
}

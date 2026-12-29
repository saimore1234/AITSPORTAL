import {
  LayoutDashboard,
  Users,
  Handshake,
  Package,
  Warehouse,
  ShoppingCart,
  ShoppingBag,
  Factory,
  Wallet,
  Contact,
  FileBarChart,
  ShieldCheck,
  CalendarRange,
  Wrench,
  KanbanSquare,
  FolderKanban,
  type LucideIcon
} from 'lucide-react';

/**
 * THE application registry. The sidebar, mobile menu, route guard, button
 * permissions and Administration > Roles all derive from this one tree (see
 * src/permissions/registry.ts) — adding a module or page here is the ONLY step
 * needed for it to appear in the menu AND in the Roles permission matrix.
 *
 * Permission metadata is all optional and has generic defaults:
 *  - module key  = item.permissionModule, else PascalCase(item.key)
 *  - page key    = child.key, else derived from the route relative to its module
 *  - actions     = item.actions / child.actions, else View, Create, Edit, Delete, Export, Approve
 * A child that sets its own `permissionModule` becomes a permission module of its own
 * (e.g. a menu group that bundles several independent modules).
 */
export interface NavChild {
  to: string;
  label: string;
  end?: boolean;
  /** Stable page key used in permission records. Defaults to the route path below the module. */
  key?: string;
  /** Makes this child its own permission module instead of a page of its parent item. */
  permissionModule?: string;
  /** Actions this page/module supports. Defaults to the six standard actions. */
  actions?: string[];
  /** Heading this page sits under in the menu tree. Display only. */
  group?: string;
}

export interface NavItem {
  key: string;
  label: string;
  icon: LucideIcon;
  to?: string;
  end?: boolean;
  children?: NavChild[];
  /** Screens that are not built yet, shown greyed out under their group. */
  planned?: { group: string; label: string }[];
  /** true = a real, working module backed by the current API.
   *  false = shown in the UI (per the requested navigation structure) but
   *  routes to a "Coming soon" page because the backend doesn't expose this
   *  module yet — see README section 14 / the roadmap. Never fabricated data. */
  available: boolean;
  /** Stable permission module key. Defaults to PascalCase(key). */
  permissionModule?: string;
  /** Actions this module supports. Defaults to the six standard actions. */
  actions?: string[];
}

export const navItems: NavItem[] = [
  { key: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, to: '/', end: true, available: true },
  {
    key: 'business-partners',
    label: 'Business Partners',
    icon: Users,
    available: true,
    children: [
      { to: '/customers', label: 'Customers', permissionModule: 'Customers' },
      { to: '/suppliers', label: 'Suppliers', permissionModule: 'Suppliers' }
    ]
  },
  { key: 'items', label: 'Items', icon: Package, to: '/items', available: true },
  { key: 'inventory', label: 'Inventory', icon: Warehouse, to: '/inventory', available: true },
  {
    key: 'crm', label: 'CRM', icon: Handshake, to: '/crm', available: true,
    permissionModule: 'CRM', actions: ['View', 'Create', 'Edit', 'Delete', 'Export']
  },
  {
    key: 'sales',
    label: 'Sales',
    icon: ShoppingCart,
    available: true,
    children: [
      { to: '/sales', label: 'Dashboard', end: true, key: 'dashboard' },
      { to: '/sales/overview', label: 'Sales Overview' },
      { to: '/sales/reports', label: 'Reports' },
      { to: '/sales/quotations', label: 'Quotations' },
      { to: '/sales/orders', label: 'Orders' },
      { to: '/sales/deliveries', label: 'Deliveries' },
      { to: '/sales/invoices', label: 'A/R Invoices' },
      { to: '/sales/credit-memos', label: 'Credit Memos' },
      { to: '/sales/payments', label: 'Payments' },
      { to: '/sales/targets', label: 'Salesperson Targets' },
      { to: '/sales/target-management', label: 'Target Management' },
      { to: '/sales/analytics', label: 'Analytics' }
    ]
  },
  {
    key: 'purchase',
    label: 'Purchase',
    icon: ShoppingBag,
    available: true,
    children: [
      { to: '/purchase', label: 'Dashboard', end: true, key: 'dashboard' },
      { to: '/purchase/requests', label: 'Requests' },
      { to: '/purchase/mrp-requests', label: 'MRP Requests' },
      { to: '/purchase/mrp-orders', label: 'MRP Orders (draft)' },
      { to: '/purchase/quotations', label: 'Quotations' },
      { to: '/purchase/orders', label: 'Orders' },
      { to: '/purchase/grpo', label: 'GRPO' },
      { to: '/purchase/invoices', label: 'A/P Invoices' },
      { to: '/purchase/credit-memos', label: 'Credit Memos' },
      { to: '/purchase/payments', label: 'Payments' },
      { to: '/purchase/analytics', label: 'Analytics' }
    ]
  },
  {
    key: 'production',
    label: 'Production',
    icon: Factory,
    available: true,
    children: [
      { to: '/production', label: 'Dashboard', end: true, key: 'dashboard' },
      { to: '/production/boms', label: 'BOM' },
      { to: '/production/orders', label: 'Production Orders' },
      { to: '/production/material-requirements', label: 'Material Requirements' },
      { to: '/production/consumption', label: 'Consumption' },
      { to: '/production/receipts', label: 'Receipts' },
      { to: '/production/analytics', label: 'Analytics' }
    ]
  },
  {
    key: 'ppc',
    label: 'Manufacturing',
    icon: CalendarRange,
    available: true,
    permissionModule: 'PPC',
    children: [
      { to: '/ppc', label: 'Dashboard', end: true, key: 'dashboard' },
      { to: '/ppc/production', label: 'Production Dashboard', group: 'Manufacturing' },
      { to: '/ppc/items', label: 'Item Master', group: 'Masters' },
      { to: '/ppc/bom', label: 'Bill of Materials', group: 'Masters' },
      { to: '/ppc/boms', label: 'BOM Explorer', group: 'Masters' },
      { to: '/ppc/operations', label: 'Operation Master', group: 'Masters' },
      { to: '/ppc/workstations', label: 'Workstation Master', group: 'Masters' },
      { to: '/ppc/routings', label: 'Routing Master', group: 'Masters' },
      { to: '/ppc/departments', label: 'Department Master', group: 'Masters' },
      { to: '/ppc/shifts', label: 'Shift Master', group: 'Masters' },
      { to: '/ppc/calendar', label: 'Production Calendar', group: 'Masters' },
      { to: '/ppc/operators', label: 'Operator Assignment', group: 'Masters' },
      { to: '/ppc/batch-safety-instructions', label: 'Batch Safety Instructions', group: 'Masters' },
      { to: '/ppc/batch-parameters', label: 'Batch Parameters', group: 'Masters' },
      { to: '/ppc/batch-process-steps', label: 'Batch Process Instructions', group: 'Masters' },
      { to: '/ppc/batch-material-categories', label: 'Batch Material Categories', group: 'Masters' },
      { to: '/ppc/distillation-categories', label: 'Distillation Output Categories', group: 'Masters' },
      { to: '/ppc/distillation-vessels', label: 'Distillation Vessels', group: 'Masters' },
      { to: '/ppc/manufacturing-settings', label: 'Manufacturing Settings', group: 'Masters' },
      { to: '/ppc/mrp', label: 'Material Initiate', group: 'MRP' },
      { to: '/ppc/mrp-workspace', label: 'MRP Dashboard', group: 'MRP' },
      { to: '/ppc/demand', label: 'MRP (Material Planning)', group: 'MRP' },
      { to: '/ppc/mrp-runs', label: 'MRP Runs & Approvals', group: 'MRP' },
      { to: '/ppc/item-planning', label: 'Item Planning (Make / Buy)', group: 'MRP' },
      { to: '/ppc/proposals', label: 'MRP Proposals', group: 'MRP' },
      { to: '/ppc/plans/new', label: 'New Production Plan', group: 'Planning' },
      { to: '/ppc/plans', label: 'Production Plans', group: 'Planning' },
      { to: '/ppc/capacity', label: 'Capacity Planning', group: 'Planning' },
      { to: '/ppc/gantt', label: 'Gantt Planning', group: 'Planning' },
      { to: '/ppc/supply', label: 'Open Supply', group: 'Planning' },
      { to: '/ppc/inventory', label: 'Inventory by Warehouse', group: 'Planning' },
      { to: '/ppc/materials/availability', label: 'Material Availability', group: 'Planning' },
      { to: '/ppc/work-orders', label: 'Work Orders', group: 'Production Execution' },
      { to: '/ppc/work-orders/closure-approvals', label: 'Closure Approvals', group: 'Production Execution' },
      { to: '/ppc/job-cards', label: 'Job Cards', group: 'Production Execution' },
      { to: '/ppc/my-job-cards', label: 'My Job Cards', group: 'Production Execution' },
      { to: '/ppc/shop-floor', label: 'Shop Floor', group: 'Production Execution' },
      { to: '/ppc/material-requests', label: 'Material Requests', group: 'Production Execution' },
      { to: '/ppc/materials/transfer', label: 'Material Transfer', group: 'Production Execution' },
      { to: '/ppc/material-transfers', label: 'Transfer Documents', group: 'Production Execution' },
      { to: '/ppc/materials/issue', label: 'Material Issue', group: 'Production Execution' },
      { to: '/ppc/materials/consumption', label: 'Material Consumption', group: 'Production Execution' },
      { to: '/ppc/materials/return', label: 'Material Return', group: 'Production Execution' },
      { to: '/ppc/production-entry', label: 'Production Entry', group: 'Production Execution' },
      { to: '/ppc/finished-goods', label: 'Finished Goods Receipt', group: 'Production Execution' },
      { to: '/ppc/materials/movements', label: 'Stock Movement', group: 'Production Execution' },
      { to: '/ppc/batch-trace', label: 'Batch Traceability', group: 'Production Execution' },
      { to: '/ppc/gantt-production', label: 'Production Gantt', group: 'Production Execution' },
      { to: '/ppc/control-tower', label: 'PPC Control Tower', group: 'Production Execution' },
      { to: '/ppc/workstation-calendar', label: 'Workstation Calendar', group: 'Production Execution' },
      { to: '/ppc/orders', label: 'SAP Production Orders', group: 'Production Execution' },
      { to: '/ppc/quality/templates', label: 'Quality Templates', group: 'Quality' },
      { to: '/ppc/quality/inspections', label: 'Quality Inspection', group: 'Quality' },
      { to: '/ppc/quality/scrap', label: 'Scrap Entry', group: 'Quality' },
      { to: '/ppc/quality/rework', label: 'Rework Orders', group: 'Quality' },
      { to: '/ppc/reports', label: 'Manufacturing Reports', group: 'Reports' },
      { to: '/ppc/system-status', label: 'System Status', group: 'Reports' }
    ],
    // listed so people can see what is coming; they are not links and not permissions
    planned: [
      { group: 'Masters', label: 'Workstation Group' },
      { group: 'Subcontracting', label: 'Subcontracting Orders' }
    ]
  },
  {
    key: 'projects', label: 'Project', icon: FolderKanban, to: '/projects', available: true,
    permissionModule: 'Project', actions: ['View', 'Create', 'Edit', 'Delete', 'Export']
  },
  {
    key: 'service',
    label: 'Service',
    icon: Wrench,
    available: true,
    permissionModule: 'Service',
    // The AMC planner and service calls use the portal service API.
    children: [
      { to: '/service', label: 'Control Tower', end: true, key: 'dashboard', group: 'Overview' },
      { to: '/service/tickets', label: 'Tickets', group: 'Overview' },
      { to: '/service/assignment', label: 'Technician Assignment Board', group: 'Overview' },
      { to: '/service/calendar', label: 'Maintenance Calendar', group: 'Overview' },
      { to: '/service/items', label: 'Service Items', group: 'Contracts and customers' },
      { to: '/service/regions', label: 'Regions and Routing', group: 'Contracts and customers' },
      { to: '/service/technicians', label: 'Technicians', group: 'Contracts and customers' },
      { to: '/service/messaging', label: 'Messaging', group: 'Contracts and customers' },
      { to: '/service/requests', label: 'Regional Ticket Queue', group: 'Contracts and customers' },
      { to: '/service/standby', label: 'Standby Service', group: 'Operations' },
      { to: '/service/hierarchy', label: 'Hierarchy', group: 'Operations' },
{ to: '/service/calls', label: 'Service Calls', group: 'Operations' },
      { to: '/service/work-orders', label: 'Work Orders', group: 'Operations' },
      { to: '/service/schedule', label: 'Preventive Maintenance', group: 'Operations' },
      { to: '/service/schedule?repair=1', label: 'Corrective Maintenance', group: 'Operations' },
      { to: '/service/breakdowns', label: 'Breakdowns', group: 'Operations' },
      { to: '/service/installation', label: 'Installation & Warranty', group: 'Operations' },
      { to: '/service/spares', label: 'Spare Parts Requests', group: 'Operations' },
      { to: '/service/pending-otp', label: 'Pending Customer OTP', group: 'Operations' },
      { to: '/service/amc', label: 'AMC Contracts', group: 'Contracts and customers' },
      { to: '/service/holidays', label: 'Holidays', group: 'Contracts and customers' },
      { to: '/service/spares', label: 'Spare parts', group: 'Contracts and customers' },
      { to: '/service/orders', label: 'Sales orders', group: 'Contracts and customers' },
      { to: '/service/schedule', label: 'Visit Planner', group: 'Contracts and customers' },
      { to: '/service/equipment', label: 'Equipment 360°', group: 'Contracts and customers' },
      { to: '/service/customers', label: 'Customer 360°', group: 'Contracts and customers' },
      { to: '/service/technicians', label: 'Technicians', group: 'Contracts and customers' },
      ...(typeof document!=='undefined'&&document.documentElement.dataset.waLab?[{to:'/service/whatsapp',label:'WhatsApp Notifications',group:'Quality and reporting'}]:[]),
      { to: '/service/sla', label: 'SLA & Escalations', group: 'Quality and reporting' },
      { to: '/service/feedback', label: 'Customer Feedback', group: 'Quality and reporting' },
      { to: '/service/reports', label: 'Reports & Analytics', group: 'Quality and reporting' }
    ]
  },
  {
    key: 'finance',
    label: 'Finance',
    icon: Wallet,
    available: true,
    children: [
      { to: '/finance', label: 'Dashboard', end: true, key: 'dashboard' },
      { to: '/finance/chart-of-accounts', label: 'Chart of Accounts' },
      { to: '/finance/ledger', label: 'General Ledger' },
      { to: '/finance/journal-entries', label: 'Journal Entries' },
      { to: '/finance/bp-ledger', label: 'BP Ledger' },
      { to: '/finance/receivables', label: 'Receivables' },
      { to: '/finance/payables', label: 'Payables' },
      { to: '/finance/incoming-payments', label: 'Incoming Payments' },
      { to: '/finance/outgoing-payments', label: 'Outgoing Payments' },
      { to: '/finance/bank-cash', label: 'Bank / Cash' },
      { to: '/finance/trial-balance', label: 'Trial Balance' },
      { to: '/finance/profit-loss', label: 'Profit & Loss' },
      { to: '/finance/balance-sheet', label: 'Balance Sheet' },
      { to: '/finance/tax', label: 'Tax / GST' },
      { to: '/finance/analytics', label: 'Analytics' }
    ]
  },
  {
    key: 'advproject',
    label: 'Project Workspace',
    icon: KanbanSquare,
    available: true,
    permissionModule: 'AdvProject',
    actions: ['View', 'Create', 'Edit', 'Delete', 'Assign', 'Submit', 'Approve', 'Reject', 'Close', 'Export', 'Print', 'Configure'],
    children: [
      { to: '/adv-project', label: 'Project Dashboard', end: true, key: 'dashboard' },
      { to: '/adv-project/projects', label: 'All Projects' },
      { to: '/adv-project/my-projects', label: 'My Projects' },
      { to: '/adv-project/my-tasks', label: 'My Tasks' },
      { to: '/adv-project/boards', label: 'Project Boards' },
      { to: '/adv-project/milestones', label: 'Milestones' },
      { to: '/adv-project/calendar', label: 'Task Calendar' },
      { to: '/adv-project/gantt', label: 'Gantt Chart' },
      { to: '/adv-project/resources', label: 'Resource Management' },
      { to: '/adv-project/timesheets', label: 'Timesheets' },
      { to: '/adv-project/documents', label: 'Project Documents' },
      { to: '/adv-project/reports', label: 'Project Reports' },
      { to: '/adv-project/settings', label: 'Project Settings' }
    ]
  },
  {
    key: 'advcrm',
    label: 'CRM Workspace',
    icon: Contact,
    available: true,
    permissionModule: 'AdvCrm',
    actions: ['View', 'Create', 'Edit', 'Delete', 'Assign', 'Submit', 'Approve', 'Reject', 'Close', 'Export', 'Print', 'Configure'],
    children: [
      { to: '/adv-crm', label: 'CRM Dashboard', end: true, key: 'dashboard' },
      { to: '/adv-crm/leads', label: 'Leads' },
      { to: '/adv-crm/contacts', label: 'Contacts' },
      { to: '/adv-crm/accounts', label: 'Accounts / Customers' },
      { to: '/adv-crm/opportunities', label: 'Opportunities' },
      { to: '/adv-crm/pipeline', label: 'Sales Pipeline' },
      { to: '/adv-crm/activities', label: 'Activities' },
      { to: '/adv-crm/follow-ups', label: 'Follow-ups' },
      { to: '/adv-crm/campaigns', label: 'Campaigns' },
      { to: '/adv-crm/quotations', label: 'Quotations' },
      { to: '/adv-crm/calendar', label: 'CRM Calendar' },
      { to: '/adv-crm/timeline', label: 'Customer Timeline' },
      { to: '/adv-crm/reports', label: 'CRM Reports' },
      { to: '/adv-crm/settings', label: 'CRM Settings' }
    ]
  },
  {
    key: 'reports',
    label: 'Reports',
    icon: FileBarChart,
    available: true,
    children: [
      { to: '/reports', label: 'All Reports', end: true },
      { to: '/reports/sales', label: 'Sales' },
      { to: '/reports/purchase', label: 'Purchase' },
      { to: '/reports/inventory', label: 'Inventory' },
      { to: '/reports/production', label: 'Production' },
      { to: '/reports/finance', label: 'Finance' },
      { to: '/reports/business-partners', label: 'Business Partners' },
      { to: '/reports/tax', label: 'Tax / GST' },
      { to: '/reports/warehouse', label: 'Warehouse' },
      { to: '/reports/items', label: 'Items' },
      { to: '/reports/management', label: 'Management' },
      { to: '/reports/operational', label: 'Operations' }
    ]
  },
  {
    key: 'administration',
    label: 'Administration',
    icon: ShieldCheck,
    available: true,
    children: [
      ...(typeof document!=='undefined'&&document.documentElement.dataset.waLab?[{to:'/administration/whatsapp',label:'WhatsApp',group:'Integrations'}]:[]),
      { to: '/administration/users', label: 'Users' },
      { to: '/administration/roles', label: 'Roles' },
      { to: '/administration/permissions', label: 'Permissions' },
      {
        to: '/administration/erpnext', label: 'Connection configuration', permissionModule: 'ServerConfiguration', actions: ['View','Edit','TestConnection']
      },
      {
        to: '/administration/server-configuration',
        label: 'SAP B1 Server Configuration',
        permissionModule: 'ServerConfiguration',
        actions: ['View', 'Create', 'Edit', 'Delete', 'TestConnection']
      },
      {
        to: '/administration/email-configuration',
        label: 'Email Configuration',
        permissionModule: 'EmailConfiguration',
        actions: ['View', 'Edit', 'SendTest', 'ManageMappings']
      },
      {
        to: '/administration/email-notifications',
        label: 'Email Notifications',
        permissionModule: 'Notification',
        actions: ['View', 'Create', 'Edit', 'Activate', 'Delete', 'Test', 'QueueView', 'QueueRetry', 'HistoryView', 'LogsView', 'SettingsManage', 'ExternalEnable']
      },
      {
        to: '/administration/series',
        label: 'Series Creation',
        permissionModule: 'Series',
        actions: ['View', 'Create', 'Edit', 'Activate', 'SetDefault', 'SelectInDocuments']
      }
    ]
  }
];

/** Primary routes shown directly in the mobile bottom tab bar; everything
 * else (including "Coming soon" modules) lives behind the "More" sheet. */
export const mobilePrimaryKeys = ['dashboard', 'business-partners', 'items', 'inventory'];

// End-to-end scenario against the real API and the demo database (TEST-ORG data). Idempotent.
import { call, check, results } from './lib.mjs';
const lk = (await call('GET', '/lookups')).d;
check('lookups load', !!lk && lk.companies.length > 0 && lk.manage === true, `${lk.companies.length} companies`);
const company = lk.companies.find((c) => c.name.includes('Kaveri')) ?? lk.companies[0];
const projects = (await call('GET', '/projects')).d;
check('existing projects are listed', projects.length >= 3, projects.map((p) => p.name).join(' | '));
const depts = {}; const emps = {};
const dept = async (code, name, parentCode, extra = {}) => {
  const all = (await call('GET', '/departments')).d; let d = all.find((x) => x.code === code);
  if (!d) { const r = await call('POST', '/departments', { code, name, parentId: parentCode ? depts[parentCode] : null, customerId: company.id, location: 'Mumbai', email: `${code.toLowerCase()}@demo.test`, phone: '+91 22 5555 0100', ...extra }); if (r.s !== 200) throw new Error(code + ' ' + r.m); depts[code] = r.d.id; return r.d.id; }
  depts[code] = d.id; return d.id;
};
await dept('HO', 'Head Office');
for (const [c, n] of [['ACC', 'Accounts Department'], ['PUR', 'Purchase Department'], ['HR', 'HR Department'], ['CON', 'Contract Department'], ['OPS', 'Operations Department'], ['IT', 'IT Department']]) await dept(c, n, 'HO');
await dept('ACC-AP', 'Accounts Payable (sub-department)', 'ACC');
check('departments incl. sub-department created', Object.keys(depts).length === 8);
const emp = async (no, name, type, desig, dep, mgr, extra = {}) => {
  const all = (await call('GET', '/employees?size=200')).d.rows; let e = all.find((x) => x.empNo === no);
  if (!e) { const r = await call('POST', '/employees', { empNo: no, fullName: name, empType: type, designation: desig, departmentId: depts[dep], customerId: company.id, reportsToId: mgr ? emps[mgr] : null, email: `${no.toLowerCase()}@demo.test`, mobile: '+91 98765 4' + no.slice(-3).padStart(4, '0'), location: 'Mumbai', joinDate: '2024-04-01', ...extra }); if (r.s !== 200) throw new Error(no + ' ' + r.m); emps[no] = r.d.id; return; }
  emps[no] = e.id;
};
await emp('ORG001', 'Anil Kapoor', 'Director', 'Managing Director', 'HO', null);
await emp('ORG002', 'Meera Iyer', 'Department Head', 'Head - Accounts', 'ACC', 'ORG001');
await emp('ORG003', 'Rohit Sen', 'Department Head', 'Head - Purchase', 'PUR', 'ORG001');
await emp('ORG004', 'Sunita Rao', 'Department Head', 'Head - HR', 'HR', 'ORG001');
await emp('ORG005', 'Vikram Shah', 'Department Head', 'Head - Contracts', 'CON', 'ORG001');
await emp('ORG006', 'Neha Soni', 'Senior Manager', 'Senior Project Manager', 'OPS', 'ORG001');
await emp('ORG007', 'Akshay Joshi', 'Manager', 'Project Manager', 'OPS', 'ORG006');
await emp('ORG008', 'Pooja Nair', 'Manager', 'Project Manager', 'OPS', 'ORG006');
await emp('ORG009', 'Imran Qureshi', 'Executive', 'Site Engineer', 'OPS', 'ORG007');
await emp('ORG010', 'Deepa Menon', 'Executive', 'Supervisor', 'OPS', 'ORG007');
await emp('ORG011', 'Karan Malhotra', 'Executive', 'Accounts Executive', 'ACC', 'ORG002');
await emp('ORG012', 'Latha Krishnan', 'Senior Executive', 'IT Administrator', 'IT', 'ORG001');
await emp('ORG013', 'Farhan Ali', 'External Consultant', 'Safety Consultant', 'OPS', 'ORG006');
check('13 employees exist', Object.keys(emps).length === 13);
for (const [dc, en] of [['ACC', 'ORG002'], ['PUR', 'ORG003'], ['HR', 'ORG004'], ['CON', 'ORG005'], ['OPS', 'ORG006'], ['IT', 'ORG012']]) {
  const d = (await call('GET', '/departments')).d.find((x) => x.code === dc);
  if (d.headId !== emps[en]) { const r = await call('PUT', '/departments/' + d.id, { code: d.code, name: d.name, parentId: d.parentId, customerId: d.customerId, headEmployeeId: emps[en], email: d.email, phone: d.phone, location: d.location, active: d.active }); if (r.s !== 200) throw new Error(r.m); }
}
const dl = (await call('GET', '/departments')).d; check('department heads assigned', dl.filter((d) => d.headId).length >= 6);
// negative cases
let r = await call('POST', '/employees', { empNo: 'ORG099', fullName: 'Dup Mail', empType: 'Executive', email: 'org001@demo.test' }); check('duplicate email rejected', r.s === 400 && /already used/.test(r.m), r.m);
r = await call('POST', '/employees', { empNo: 'ORG001', fullName: 'Dup No', empType: 'Executive' }); check('duplicate employee ID rejected', r.s === 400, r.m);
r = await call('POST', '/employees', { empNo: 'ORG098', fullName: 'Bad Mail', empType: 'Executive', email: 'nope' }); check('invalid email rejected', r.s === 400, r.m);
r = await call('POST', `/employees/${emps.ORG001}/manager`, { managerId: emps.ORG009 }); check('circular reporting (director under site engineer) rejected', r.s === 400 && /circular/.test(r.m), r.m);
r = await call('POST', `/employees/${emps.ORG001}/manager`, { managerId: emps.ORG001 }); check('self-reporting rejected', r.s === 400, r.m);
const d2 = dl.find((d) => d.code === 'HO'); r = await call('PUT', '/departments/' + d2.id, { code: 'HO', name: 'Head Office', parentId: depts.ACC }); check('circular department tree rejected', r.s === 400 && /under itself/.test(r.m), r.m);
// external contacts
const cats = (await call('GET', '/lookups')).d.categories; check('built-in contact categories exist', ['Account Office', 'Purchase Office', 'Contract Office'].every((n) => cats.some((c) => c.name === n)));
let cat = cats.find((c) => c.name === 'Site Security'); if (!cat) { r = await call('POST', '/contact-categories', { name: 'Site Security' }); cat = { id: r.d.id }; }
const contacts = {}; const ctc = async (key, catName, name, email, phone, desig) => {
  const all = (await call('GET', '/contacts')).d; let c = all.find((x) => x.email === email);
  if (!c) { const cc = cats.find((x) => x.name === catName) ?? cat; r = await call('POST', '/contacts', { customerId: company.id, categoryId: cc.id, name, email, phone, designation: desig }); if (r.s !== 200) throw new Error(r.m); contacts[key] = r.d.id; } else contacts[key] = c.id;
};
await ctc('acc', 'Account Office', 'Ramesh Pillai', 'ramesh.pillai@client.test', '+91 99000 11111', 'Accounts Manager');
await ctc('pur', 'Purchase Office', 'Shalini Verma', 'shalini.verma@client.test', '+91 99000 22222', 'Purchase Officer');
await ctc('con', 'Contract Office', 'Girish Bhat', 'girish.bhat@client.test', '+91 99000 33333', 'Contracts Lead');
await ctc('c1', 'Site Security', 'Bharat Contractors Pvt Ltd', 'ops@bharatcontractors.test', '+91 99000 44444', 'Contractor');
await ctc('c2', 'Site Security', 'Shree Electricals', 'info@shreeelectricals.test', '+91 99000 55555', 'Electrical contractor');
check('external contacts created (incl. custom category)', Object.keys(contacts).length === 5);
// project teams: three projects
const [p1, p2, p3] = projects;
const asg = async (p, o) => { const t = (await call('GET', `/projects/${p.id}`)).d.team; const dup = t.find((x) => x.role === o.role && (o.employeeId ? x.employeeId === o.employeeId : x.contactId === o.contactId)); if (dup) return dup.id; r = await call('POST', `/assignments`, { projectId: p.id, ...o }); if (r.s !== 200) throw new Error(p.name + ' ' + o.role + ': ' + r.m); return r.d.id; };
const aSpm1 = await asg(p1, { employeeId: emps.ORG006, role: 'Senior Project Manager' });
const aPm1 = await asg(p1, { employeeId: emps.ORG007, role: 'Project Manager', parentAssignmentId: aSpm1 });
await asg(p1, { employeeId: emps.ORG009, role: 'Site Engineer', parentAssignmentId: aPm1 });
await asg(p1, { employeeId: emps.ORG010, role: 'Supervisor', parentAssignmentId: aPm1 });
await asg(p1, { contactId: contacts.c1, role: 'Contractor', parentAssignmentId: aPm1 });
const aSpm2 = await asg(p2, { employeeId: emps.ORG006, role: 'Senior Project Manager' });
const aPm2 = await asg(p2, { employeeId: emps.ORG008, role: 'Project Manager', parentAssignmentId: aSpm2 });
await asg(p2, { employeeId: emps.ORG009, role: 'Site Engineer', parentAssignmentId: aPm2 });   // ORG009 is on two projects
await asg(p2, { contactId: contacts.c2, role: 'Contractor', parentAssignmentId: aPm2 });
const aSpm3 = await asg(p3, { employeeId: emps.ORG006, role: 'Senior Project Manager' });
await asg(p3, { employeeId: emps.ORG007, role: 'Project Manager', parentAssignmentId: aSpm3 });   // ORG007 PM on projects 1 and 3
await asg(p3, { contactId: contacts.c1, role: 'Contractor' });                                   // contractor on two projects
await asg(p3, { contactId: contacts.acc, role: 'Consultant' });
const t1 = (await call('GET', `/projects/${p1.id}`)).d; check('project 1 has SPM, PM, engineer, supervisor, contractor', ['Senior Project Manager', 'Project Manager', 'Site Engineer', 'Supervisor', 'Contractor'].every((x) => t1.team.some((m) => m.role === x)));
const prof = (await call('GET', `/employees/${emps.ORG009}`)).d; check('one employee on multiple projects, one master record', prof.projects.filter((x) => x.active).length === 2, prof.projects.map((x) => x.project).join(' | '));
r = await call('POST', '/assignments', { projectId: p1.id, employeeId: emps.ORG009, role: 'Site Engineer' }); check('same role twice on one project rejected', r.s === 400, r.m);
const chart = (await call('GET', `/chart?mode=project&projectId=${p1.id}`)).d.nodes; check('project chart builds a tree (PM under SPM, contractor under PM)', chart.length === 5 && chart.find((n) => n.role === 'Project Manager').parentId === chart.find((n) => n.role === 'Senior Project Manager').id && chart.find((n) => n.role === 'Contractor').parentId === chart.find((n) => n.role === 'Project Manager').id);
// reporting change + history
const before = (await call('GET', `/employees/${emps.ORG010}`)).d.employee.managerId;
r = await call('POST', `/employees/${emps.ORG010}/manager`, { managerId: before === emps.ORG008 ? emps.ORG007 : emps.ORG008 }); check('reporting manager reassigned', r.s === 200, r.m);
const rels = (await call('GET', `/relationships?type=Employee&id=${emps.ORG010}`)).d.filter((x) => x.relType === 'ReportsTo'); check('hierarchy history keeps the old manager row (ended) and a new active row', rels.some((x) => !x.active && x.endDate) && rels.filter((x) => x.active).length === 1, JSON.stringify(rels.map((x) => [x.active, x.toName])));
const hist = (await call('GET', `/history?entity=Employee&id=${emps.ORG010}`)).d; check('change history recorded', hist.some((h) => /manager changed/i.test(h.action)));
// relationship engine
r = await call('POST', '/relationships', { fromType: 'Contact', fromId: contacts.pur, relType: 'Represents', toType: 'Department', toId: depts.PUR }); check('relationship engine: contact represents department', r.s === 200, r.m);
r = await call('POST', '/relationships', { fromType: 'Employee', fromId: emps.ORG011, relType: 'WorksWithDepartment', toType: 'Department', toId: depts.PUR }); check('relationship engine: works with department', r.s === 200, r.m);
r = await call('POST', '/relationships', { fromType: 'Employee', fromId: emps.ORG001, relType: 'ReportsTo', toType: 'Employee', toId: emps.ORG010 }); check('relationship engine blocks circular ReportsTo', r.s === 400 && /circular/.test(r.m), r.m);
await call('POST', `/employees/${emps.ORG003}/manager`, { managerId: emps.ORG001 });
r = await call('POST', '/relationships', { fromType: 'Employee', fromId: emps.ORG011, relType: 'ReportsTo', toType: 'Department', toId: depts.PUR }); check('relationship engine rejects wrong target type', r.s === 400, r.m);
// search + filters
const s = (await call('GET', '/search?q=Imran')).d; check('global search finds employee by name', s.employees.some((e) => e.id === emps.ORG009));
const s2 = (await call('GET', '/search?q=bharat')).d; check('global search finds contractor', s2.contacts.length === 1);
const f = (await call('GET', `/employees?departmentId=${depts.OPS}&type=Manager`)).d; check('filters: department + type', f.total === 2, 'total=' + f.total);
const f2 = (await call('GET', `/employees?projectId=${p1.id}`)).d; check('filter by project', f2.total === 4, 'total=' + f2.total);
const ov = (await call('GET', '/overview')).d; check('overview KPIs', ov.kpis.employees >= 13 && ov.kpis.departments >= 8 && ov.kpis.externalContacts >= 5, JSON.stringify(ov.kpis));
// import dry run
const imp = await call('POST', '/import/employees', { commit: false, rows: [{ 'Employee ID': 'IMP001', 'Full Name': 'Imp One', 'Email': 'imp1@demo.test', 'Department Code': 'IT', 'Employee Type': 'Executive' }, { 'Employee ID': 'ORG001', 'Full Name': 'Dup', 'Email': 'x@demo.test' }, { 'Employee ID': 'IMP003', 'Full Name': 'Bad', 'Email': 'bad' }, { 'Employee ID': 'IMP004', 'Full Name': 'Missing dept', 'Department Code': 'NOPE' }] });
console.log('import status', imp.s, imp.m ?? '');
check('import dry-run validates rows and keeps nothing', imp.d.accepted === 1 && imp.d.rejected === 3 && (await call('GET', '/employees?q=IMP001')).d.total === 0, JSON.stringify(imp.d.results.map((x) => x.error ?? 'ok')));
console.log(`\n${results.filter((x) => x.ok).length}/${results.length} passed`); process.exit(results.every((x) => x.ok) ? 0 : 1);

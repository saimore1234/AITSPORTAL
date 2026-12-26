import { API, H, check } from './lib.mjs';
const g = async (m, p, b) => { const r = await fetch(API + p, { method: m, headers: H, body: b === undefined ? undefined : JSON.stringify(b) }); const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; } return { s: r.status, j: j?.data ?? j, raw: j }; };
const wo = (await g('GET', '/ppc/work-orders/2')).j;
console.log('WO2', wo.number, wo.status, wo.bomSource, wo.bomRef, wo.bomVersion, wo.quantity, wo.executionMode, 'materials', wo.materials?.length, 'ops', wo.operations?.length, 'cards', wo.jobCards?.length);
// read-only preview from the approved BOM, no write
const p = await g('POST', '/ppc/work-orders/preview', { quantity: 2900, version: 0, itemCode: wo.itemCode, bomSource: wo.bomSource, bomRef: wo.bomRef, bomVersion: wo.bomVersion, executionMode: 'JobCard' });
console.log('preview', p.s, JSON.stringify(p.raw).slice(0,400));
const blocked = p.s === 400 && /does not exist in SAP/.test(JSON.stringify(p.raw));
if (blocked) console.log("BLOCKED standard preview/create: the seeded item is not in SAP and SAP writes are off, so BOM -> WO generation cannot be run for a new order here. Needs an SAP item + approved BOM, or an owner-approved portal-only item path.");
else { check("preview resolves BOM materials", p.j.materials?.length === wo.materials.length); check("preview resolves operations", p.j.operations?.length === wo.operations.length); }
check('every operation has a card in the WO', wo.operations.every(o => wo.jobCards.some(c => c.operationRowId === o.id || c.sequence === o.sequence)));
const dup = await g('POST', '/ppc/work-orders/2/job-cards/generate', { version: wo.version });
check('card generation never duplicates', dup.s === 409 || dup.s === 400, String(dup.s) + ' ' + JSON.stringify(dup.raw).slice(0, 160));
const wsAll = new Set(wo.jobCards.map(c => c.workstationId)); console.log('distinct workstations on cards', wsAll.size);

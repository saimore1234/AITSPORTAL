// Adds the logsheet fields found on the seven scanned PDFs that the first templates did not cover.
// Field lists come from docs/manufacturing/batch135/transcription and are structure only: no scanned value is entered.
import { call } from './lib.mjs';
const f = (key, label, type = 'text', unit, required = false) => ({ key, label, type, unit, required });
const n = (key, label, unit = 'kg') => f(key, label, 'number', unit);
const t = (key, label) => f(key, label, 'time', 'hh:mm');
const defs = [
  { code: 'DS-RUN-HEADER', title: 'Distillation run header (F-PR-57)', formRef: 'F-PR-57', sourcePages: '18-06-44 p2,p5; 18-58-31 p2', kind: 'Sheet', intervalMinutes: null, fields: [
    f('product', 'Product'), f('batch', 'Batch', 'text', undefined, true), f('ds', 'Distillation vessel', 'text', undefined, true), f('vacuumPump', 'Vacuum pump'), f('hvp', 'High vacuum pump (HVP)'),
    n('chargeQtyKg', 'Charge quantity'), f('chargeMaterial', 'Charge material'), f('chargeBy', 'Charged by'), f('distBy', 'Distillation by'),
    f('heatingGivenAt', 'Heating given (date / time)'), f('vacuumGivenAt', 'Vacuum given (date / time)'), f('vacuumStartedForDrop', 'Vacuum started for drop'), f('boiler', 'Boiler'),
    t('distStart', 'Distillation start'), t('chargeTime', 'Charge time'), f('vacuumLocked', 'Vacuum locked'), f('heatingStoppedAt', 'Heating stopped (date / time)'), f('vacuumStopped', 'Vacuum stopped'),
    f('totalCycle', 'Total cycle time'), f('residueUnloadingCompleted', 'Residue unloading completed'), n('sbcKg', 'SBC') ] },
  { code: 'DS-SUMMARY', title: 'Distillation summary and mass balance', formRef: 'F-PR-57', sourcePages: '18-06-44 p3,p6; 18-58-31 p3', kind: 'Sheet', intervalMinutes: null, fields: [
    n('waterMaterialKg', 'Water + material'), n('acetophenoneKg', 'Stb. aldehyde acetophenone'), n('ciRiKg', 'CI / RI'), n('ciiRiiKg', 'CII / RII'), n('pureLfRejectKg', 'Pure (LF reject)'), n('residueKg', 'Residue'), n('vapourLossKg', 'Vapour loss'),
    n('inputKg', 'Total input', 'kg'), n('outputKg', 'Total output', 'kg'), f('remarks', 'Remarks') ] },
  { code: 'COLUMN-BALANCE', title: 'Column / FFE-03 shift record, operators and material balance', formRef: 'F-PR-68 / F-PR-67', sourcePages: '18-11-10 p1-2; 18-15-14 p1-2; 19-00-19 p1-2', kind: 'Sheet', intervalMinutes: null, fields: [
    f('batchRef', 'Batch cell as written (for example 134+135, 135+136)', 'text', undefined, true), f('sapAdd', 'SAP add / receipt number'), f('operatorsA', 'Shift A operators'), f('operatorsB', 'Shift B operators'), f('operatorsC', 'Shift C operators'),
    n('lfKg', 'LF'), n('waterPlusLfKg', 'Water + LF'), n('ciRiKg', 'CI / RI'), n('ciiRiiKg', 'CII / RII'), n('rIIIKg', 'R-III'), n('pureKg', 'Pure'), n('residueKg', 'Residue'), n('vapourLossKg', 'Vapour loss'),
    n('inputKg', 'Total input'), n('outputKg', 'Total output'), f('remarks', 'Remarks (feed stops, receiver lots)') ] },
  { code: 'BATCH39-HEADER', title: 'Strawberry aldehyde batch header, checklist and raw materials (F-PR-39)', formRef: 'F-PR-39', sourcePages: '18-52-36 p1', kind: 'Sheet', intervalMinutes: null, fields: [
    f('batch', 'Batch', 'text', undefined, true), f('reactor', 'Reactor'), f('sapAdd', 'SAP add'), f('batchDate', 'Batch date'), f('checkedBy', 'Checklist checked by'), f('checklistInitials', 'Checklist initials'),
    n('naoetKg', 'Sodium ethoxide powder'), n('acetophenoneFreshKg', 'Acetophenone fresh (F)'), n('acetophenoneRecoveredKg', 'Acetophenone recovered (R)'), n('emcaKg', 'Ethyl chloro acetate (EMCA)'), n('sodaAshKg', 'Soda ash'), n('saltKg', 'Salt') ] },
  { code: 'BATCH39-SUMMARY', title: 'Strawberry aldehyde batch summary, recovery and batch weight (F-PR-39)', formRef: 'F-PR-39', sourcePages: '18-52-36 p3', kind: 'Sheet', intervalMinutes: null, fields: [
    n('naoetAdditionTempC', 'Sodium ethoxide addition temperature', 'C'), f('naoetAdditionTime', 'Sodium ethoxide addition time'), n('reducerRecoveredKg', 'Reducer recovered quantity'), f('reducerRecoveredTime', 'Reducer recovered time'),
    n('gcConversionPct', 'GC conversion', '%'), f('totalCycleTime', 'Total time cycle'), n('batchWeightKg', 'Batch weight', 'kg'), n('batchWeightLevelFromCm', 'Tank level from', 'cm'), n('batchWeightLevelToCm', 'Tank level to', 'cm'),
    f('batchWeightBasis', 'How the weight was derived (calibration chart reference; do not guess a factor)'), f('preparedBy', 'Prepared by'), f('approvedBy', 'Approved by') ] },
  { code: 'BATCH39-CHECKLIST', title: 'Strawberry aldehyde safety / pre-charge checklist (F-PR-39, 13 printed items)', formRef: 'F-PR-39', sourcePages: '18-52-36 p1', kind: 'Checklist', intervalMinutes: null, fields: [
    ...[ 'Use PPE while handling the chemicals', 'Check reactor inside and outside, clean and dry, before charging', 'Check RM quantity and quality before charging any material', 'Use nitrogen blanketing during sodium ethoxide addition',
      'Bottom valve of reactor is closed before charging', 'Condenser vent valve is open before charging', 'Sodium ethoxide hazards understood (flammable, moisture/air sensitive, reacts with water)', 'Fire: use dry CO2 / DCP / dry sand extinguisher only',
      'Keep chilling in the jacket during addition / reflux; stop if chilling pump fails', 'Stop the operation if stirrer trips or power / utility fails', 'During RM charging: bottom valve closed, vent open, chilling on', 'Check TI is working and calibrate locally if needed',
      'Batch size changes keep the same proportions' ].map((l, i) => f('item' + (i + 1), (i + 1) + '. ' + l, 'check', undefined, true)),
    f('checkedBy', 'Checked by'), f('signaturePresent', 'Signature present', 'check') ] },
];
const have = (await call('GET', '/templates')).j;
for (const d of defs) {
  if (have.some(x => x.code === d.code)) { console.log('exists', d.code); continue; }
  const r = await call('POST', '/templates', d); if (r.s !== 200) { console.log('FAIL', d.code, r.s, r.j); continue; }
  await call('POST', `/templates/${r.j.id}/activate`); console.log('added', d.code, 'v' + r.j.version);
}
// DS-FRACTION lacked the fraction number column printed on every distillation sheet.
const ds = have.filter(x => x.code === 'DS-FRACTION').sort((a, b) => b.version - a.version)[0];
const fields = JSON.parse(ds.fields);
if (!fields.some(x => x.key === 'fractionNo')) {
  const r = await call('POST', '/templates', { code: 'DS-FRACTION', title: ds.title, formRef: ds.formRef, sourcePages: ds.sourcePages, kind: ds.kind, intervalMinutes: ds.intervalMinutes, fields: [f('fractionNo', 'Fraction no', 'number', undefined, true), ...fields] });
  if (r.s === 200) { await call('POST', `/templates/${r.j.id}/activate`); console.log('DS-FRACTION v' + r.j.version + ' activated (adds fraction no)'); } else console.log('FAIL DS-FRACTION', r.s, r.j);
}

// F-PR-39 summary also prints an Acid Value (mg KOH/g) remark line that v1 left out.
const b39 = (await call('GET', '/templates')).j.filter(x => x.code === 'BATCH39-SUMMARY').sort((a, b) => b.version - a.version)[0];
const bf = JSON.parse(b39.fields);
if (!bf.some(x => x.key === 'acidValueMgKoh')) {
  const r = await call('POST', '/templates', { code: 'BATCH39-SUMMARY', title: b39.title, formRef: b39.formRef, sourcePages: b39.sourcePages, kind: b39.kind, intervalMinutes: b39.intervalMinutes, fields: [...bf, n('acidValueMgKoh', 'Acid value', 'mg KOH/g'), f('remarks', 'Remarks')] });
  if (r.s === 200) { await call('POST', `/templates/${r.j.id}/activate`); console.log('BATCH39-SUMMARY v' + r.j.version + ' activated (adds acid value, remarks)'); } else console.log('FAIL', r.s, r.j);
}

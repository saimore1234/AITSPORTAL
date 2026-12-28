import test from 'node:test';
import assert from 'node:assert/strict';
import {fieldVisible} from './fieldVisibility.ts';
test('simple Frappe conditions',()=>{
  assert.equal(fieldVisible('eval:doc.customer_type == "Company"',{customer_type:'Individual'},true),false);
  assert.equal(fieldVisible('eval:doc.customer_type == "Company"',{customer_type:'Company'},true),true);
  assert.equal(fieldVisible('eval:!doc.__islocal',{},true),false);
  assert.equal(fieldVisible('eval:!doc.__islocal',{},false),true);
  assert.equal(fieldVisible('eval:doc.is_return && doc.docstatus == 0',{is_return:'0'},true),false);
  assert.equal(fieldVisible('eval:doc.is_return || doc.is_group',{is_group:1},true),true);
  assert.equal(fieldVisible('customer_type',{customer_type:'Company'},true),true);
});
test('unsupported expressions remain visible without executing code',()=>{
  assert.equal(fieldVisible('eval:globalThis.process.exit()',{},true),true);
});

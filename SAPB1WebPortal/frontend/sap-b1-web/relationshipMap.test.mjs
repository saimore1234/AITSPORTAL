import test from 'node:test';
import assert from 'node:assert/strict';
import {layout} from './src/features/erpdoc/relationshipLayout.ts';
function draw(ids, links, collapsed=''){
  return layout({nodes:[...ids].map(id=>({id,number:id})),edges:links.map(([from,to])=>({from,to})),notes:[]},new Set(collapsed));
}
test('order, two deliveries and one shared invoice',()=>{
 const g=draw('ABCD',['AB','AC','BD','CD'],'B');
 assert.equal(g.nodes.length,4);
 assert.deepEqual(g.edges.map(e=>e.from.id+e.to.id),['AB','AC','CD']);
 assert.equal(g.nodes.find(n=>n.id==='D').level,2);
});
test('collapsing both deliveries hides invoice',()=>assert.equal(draw('ABCD',['AB','AC','BD','CD'],'BC').nodes.length,3));
test('rootless references remain alongside an independent chain',()=>{
 const g=draw('EDCAB',['AB','CD','DC','DE','AA','AZ']);
 assert.equal(g.nodes.length,5);
 assert.equal(g.edges.length,4);
 assert.equal(new Set(g.nodes.map(n=>[n.x,n.y].join())).size,5);
});
test('multiple independent cycles',()=>assert.equal(draw('ABCD',['AB','BA','CD','DC']).nodes.length,4));
test('empty document map',()=>assert.deepEqual(draw('',[]).nodes,[]));

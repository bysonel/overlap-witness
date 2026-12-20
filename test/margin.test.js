'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { analyze } = require('../engine.js');
const run = data => analyze(JSON.stringify(data));

// Compute the cost of one complete assignment directly from the timestamps.
// Negative transit times stay impossible however much we widen the bounds.
function cost(links, c) {
  let needed = 0;
  for (const [a,s,b,t,l,h] of links) {
    const delay = t+c[b]-s-c[a];
    if (delay < 0) return Infinity;
    needed = Math.max(needed, l-delay, delay-h);
  }
  return needed;
}

function check(data, counts) {
  const {jobs, clocks, links} = data;
  const [[a,s,e],[b,t,f]] = jobs;
  const prices = [Infinity, Infinity];
  for (let x=-2; x<=2; x++) for (let y=-2; y<=2; y++) for (let z=-2; z<=2; z++) {
    const c = {x,y,z};
    const hit = Number(Math.max(s+c[a],t+c[b]) < Math.min(e+c[a],f+c[b]));
    prices[hit] = Math.min(prices[hit], cost(links,c));
  }
  const result = run(data);
  const expected = ['inconsistent','never','always','ambiguous'][
    Number(prices[0]===0) + 2*Number(prices[1]===0)];
  counts.add(expected);
  assert.equal(result.verdict, expected);
  const next = Math.min(...prices.filter(n=>n>0));
  const stress = result.stress;
  assert.equal(stress.firstChangeMs, Number.isFinite(next) ? next : null);
  if (!Number.isFinite(next)) return;
  const {before, after} = stress;
  assert.equal(before.verdict, expected);
  assert.equal(before.slackMs, next-1);
  const w = after.example;
  for (const [id,[l,h]] of Object.entries(clocks)) {
    assert.ok(Number.isInteger(w.corrections[id]) && w.corrections[id]>=l && w.corrections[id]<=h);
  }
  assert.equal(cost(links,w.corrections),next);
  assert.equal(prices[Number(w.overlap>0)],next);
  assert.equal(after.verdict, prices.every(n=>n<=next) ? 'ambiguous' :
    prices[0]<=next ? 'never' : 'always');
  assert.deepEqual(w.jobs,jobs.map(([k,u,v])=>[u+w.corrections[k],v+w.corrections[k]]));
  assert.deepEqual(after.changedLinks,links.flatMap(([a,s,b,t,l,h],i)=>{
    const delay = t+w.corrections[b]-s-w.corrections[a];
    return delay<l || delay>h ? [{index:i,delay,original:[l,h]}] : [];
  }));
}

test('first change matches direct costs on 1,200 networks of 125 assignments each',()=>{
  let seed=85;
  const random=n=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)>>>8)%n;
  const name=()=>['x','y','z'][random(3)];
  const counts=new Set();
  for(let i=0;i<1200;i++){
    const clocks={x:[-2,2],y:[-2,2],z:[-2,2]};
    const jobs=Array.from({length:2},()=>{
      const s=random(9);
      return [name(),s,s+1+random(5)];
    });
    const links=Array.from({length:random(6)},()=>{
      const l=random(4);
      return [name(),random(6),name(),random(6),l,l+random(3)];
    });
    check({clocks,jobs,links},counts);
  }
  assert.equal(counts.size,4);
});

test('upper and lower delay limits, one tick, causality and shared clocks',()=>{
  const d={clocks:{a:[0,0],b:[0,1]},jobs:[['a',0,1],['b',0,1]],links:[]};
  const margin=(...links)=>run({...d,links}).stress.firstChangeMs;
  assert.equal(margin(),null);
  assert.equal(margin(['a',0,'b',0,0,0]),1);
  assert.equal(margin(['a',0,'b',0,1,1]),1);
  assert.equal(margin(['a',2,'b',0,0,1]),null);
  assert.equal(margin(['a',0,'a',1,3,3]),2);
  assert.equal(margin(['b',0,'a',0,0,0]),null);
  const alarm=run(require('../examples/never.json'));
  assert.equal(alarm.stress.firstChangeMs,86);
  assert.deepEqual(alarm.stress.after.example.jobs,[[232,259],[258,285]]);
  assert.equal(alarm.stress.after.changedLinks[0].delay,87);
  assert.equal(run(require('../examples/always.json')).stress.firstChangeMs,86);
  assert.equal(run(require('../examples/conflict.json')).stress.firstChangeMs,2);
});

test('saturation still admits a corrected transit of four times the input limit',()=>{
  const M=4_000_000_000_000;
  const d={clocks:{a:[-M,-M],b:[M,M]},jobs:[['a',0,1],['b',0,1]],
    links:[['a',-M,'b',M,0,0]]};
  const stress=run(d).stress;
  assert.equal(stress.firstChangeMs,4*M);
  assert.equal(stress.before.conflict.reduce((sum,e)=>sum+e.limit,0),-1);
  assert.equal(stress.after.changedLinks[0].delay,4*M);
});

test('32 clocks with 256 constraints, redundant paths and a large negative cycle',()=>{
  const M=4_000_000_000_000;
  const clocks=Object.fromEntries(Array.from({length:32},(_,i)=>['x'+i,[-M,M]]));
  const links=Array.from({length:256},(_,i)=>['x'+(i%32),0,'x'+((i+1)%32),0,M,M]);
  const result=run({clocks,links,jobs:[['x0',0,1],['x1',1,2]]});
  assert.deepEqual(result.pivotal,[]);
  assert.equal(result.stress.firstChangeMs,M);
  assert.equal(result.stress.after.verdict,'never');
  assert.equal(result.stress.after.changedLinks.length,256);
  assert.equal(result.stress.before.conflict.reduce((sum,e)=>sum+e.limit,0),-32);
});

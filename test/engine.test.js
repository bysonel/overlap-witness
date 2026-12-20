'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { analyze } = require('../engine.js');
const sample = require('../examples/retry.json');
const run = data => analyze(JSON.stringify(data));

function valid({clocks,links}, c) {
  return Object.keys(clocks).every(k => Number.isInteger(c[k]) &&
    clocks[k][0] <= c[k] && c[k] <= clocks[k][1]) &&
    links.every(([a,t,b,u,l,h]) => {
      const d = u + c[b] - (t + c[a]);
      return l <= d && d <= h;
    });
}

// Independent oracle: shift both intervals and directly count shared ticks.
function shared(jobs, c) {
  const [[a,x,y],[b,z,w]] = jobs;
  let n = 0;
  for (let k=x+c[a]; k<y+c[a]; k++) if (z+c[b] <= k && k < w+c[b]) n++;
  return n;
}

function proof(data, steps, from, to) {
  let sum = 0;
  for (const e of steps) {
    assert.equal(e.from, from);
    let options;
    if (e.source.startsWith('clocks.')) {
      const k = e.source.slice(7);
      const [l,h] = data.clocks[k];
      options = [['@zero',k,h],[k,'@zero',-l]];
    } else {
      const [a,t,b,u,l,h] = data.links[Number(/^links\[(\d+)\]$/.exec(e.source)[1])];
      options = [[a,b,h-(u-t)],[b,a,(u-t)-l]];
    }
    assert(options.some(([a,b,v]) => a===e.from && b===e.to && v===e.limit));
    from = e.to;
    sum += e.limit;
  }
  assert.equal(from,to);
  return sum;
}

function oracle(data) {
  const ids = Object.keys(data.clocks);
  const feasible = new Map();
  const [[a],[b]] = data.jobs;
  function visit(i,c) {
    if (i === ids.length) {
      if (valid(data,c)) feasible.set(c[b]-c[a], shared(data.jobs,c));
      return;
    }
    const k = ids[i];
    for (let n=data.clocks[k][0]; n<=data.clocks[k][1]; n++) visit(i+1,{...c,[k]:n});
  }
  visit(0,{});
  const r = run(data);
  // Check the certificate just below the first change against the input,
  // independently of the search and of any generated example.
  if (r.stress.firstChangeMs !== null) {
    const {before} = r.stress;
    const k = before.slackMs;
    const links = data.links.map(([a,s,b,t,l,h])=>[a,s,b,t,Math.max(0,l-k),h+k]);
    const wide = {...data,links};
    if (before.conflict) {
      const start = before.conflict[0].from;
      assert(proof(wide,before.conflict,start,start)<0);
    } else {
      assert.equal(proof(wide,before.evidence.upper,a,b),before.range[1]);
      assert.equal(0-proof(wide,before.evidence.lower,b,a),before.range[0]);
    }
  }
  if (!feasible.size) {
    assert.equal(r.verdict,'inconsistent');
    const start=r.conflict[0].from;
    assert(proof(data,r.conflict,start,start)<0);
    return r.verdict;
  }
  const lo = Math.min(...feasible.keys()), hi = Math.max(...feasible.keys());
  assert.deepEqual(r.range,[lo,hi]);
  assert.equal(proof(data,r.evidence.upper,a,b),hi);
  assert.equal(0-proof(data,r.evidence.lower,b,a),lo);
  const ticks = [...feasible.values()];
  assert.deepEqual(r.overlapMs, [Math.min(...ticks),Math.max(...ticks)]);
  const hits=[];
  for (let d=lo; d<=hi; d++) {
    const w=r.witness(d);
    assert(valid(data,w.corrections));
    assert.equal(w.corrections[b]-w.corrections[a],d);
    assert.equal(w.overlap,feasible.get(d));
    assert.deepEqual(w.jobs,data.jobs.map(([id,x,y])=>[x+w.corrections[id],y+w.corrections[id]]));
    if (feasible.get(d)) hits.push(d);
  }
  assert.deepEqual(r.collision,hits.length ? [hits[0],hits.at(-1)] : null);
  assert.equal(r.verdict,!hits.length ? 'never' : hits.length===feasible.size ? 'always':'ambiguous');
  if (r.verdict==='ambiguous') assert.equal(new Set(r.examples.map(w=>!!w.overlap)).size,2);
  assert.throws(()=>r.witness(lo-1));
  assert.throws(()=>r.witness(hi+1));
  return r.verdict;
}

test('2,400 seeded networks against all clock assignments, including every witness and proof edge',()=>{
  let seed=12345;
  const random=n => ((seed=(Math.imul(1664525,seed)+1013904223)>>>0)>>>7)%n;
  const results = new Set();
  for(let i=0;i<2400;i++){
    const ids=['x','y','z','w'].slice(0,2+random(3));
    const id=()=>ids[random(ids.length)];
    const clocks=Object.fromEntries(ids.map(k=>[k,[-random(3),random(3)]]));
    const jobs=Array.from({length:2},()=>{
      const start=random(11)-5;
      return [id(),start,start+random(7)+1];
    });
    const links=Array.from({length:random(6)},()=>{
      const min=random(3);
      return [id(),random(7),id(),random(7),min,min+random(6)];
    });
    results.add(oracle({clocks,jobs,links}));
  }
  assert.equal(results.size,4);
});

test('same clock, exact touch, one tick, and overlap only in the interior',()=>{
  const a={clocks:{x:[-3,3]},jobs:[['x',0,10],['x',10,20]],links:[]};
  assert.equal(oracle(a),'never');
  a.jobs[1][1]=9;
  assert.equal(oracle(a),'always');
  assert.equal(oracle({clocks:{x:[-3,3],y:[-3,3]},jobs:[['x',0,1],['y',0,1]],links:[]}),
    'ambiguous');
});

test('a direct constraint and a relay tighten independent clocks',()=>{
  const t=run(sample);
  assert.deepEqual(t.range,[-3,12]);
  assert.equal(t.witness(6).overlap,1);
  assert.equal(t.witness(7).overlap,0);
  for (const label of ['always','never']) {
    const d = require('../examples/'+label+'.json');
    assert.equal(run({...d,links:[]}).verdict,'ambiguous');
    assert.equal(run(d).verdict,label);
  }
  const direct={...sample,links:[['worker',0,'retry',0,7,7]]};
  assert.equal(run(direct).verdict,'never');
  assert.equal(run({...direct,links:direct.links.concat(direct.links)}).verdict,'never');
});

test('inconsistent evidence on unrelated hosts still invalidates the input',()=>{
  const d={...sample,clocks:{...sample.clocks,z:[0,0]},links:[['z',0,'z',2,0,1]]};
  assert.equal(run(d).verdict,'inconsistent');
  const c=require('../examples/conflict.json');
  assert.equal(run(c).verdict,'inconsistent');
  for (let j=0;j<3;j++) assert.notEqual(run({...c,links:c.links.filter((_,i)=>i!==j)}).verdict,
    'inconsistent');
});

test('maximum sizes, negative epochs, prototype-like name, translation invariance',()=>{
  const M=4_000_000_000_000;
  const clocks=Object.fromEntries(Array.from({length:31},(_,i)=>['x'+i,[-M,M]]));
  clocks.constructor=[-M,M];
  const links=Array.from({length:256},()=>['constructor',-M,'x0',M,0,0]);
  const jobs=[['constructor',-M,0],['x0',M-1,M]];
  const r=run({clocks,jobs,links});
  assert.deepEqual(r.range,[-2*M,-2*M]);
  assert.equal(r.verdict,'never');
  assert.throws(()=>run({clocks,jobs,links:[...links,links[0]]}));
  assert.throws(()=>run({clocks:{...clocks,extra:[0,0]},jobs,links}));
  for(const shift of [-100000,2300000]){
    const moved=sample.jobs.map(([k,a,b])=>[k,a+shift,b+shift]);
    assert.deepEqual(run({...sample,jobs:moved}).collision,run(sample).collision);
  }
});

test('malformed, ambiguous and oversize documents',()=>{
  const s=JSON.stringify(sample);
  const bad=['','{','null','[]','true','0','"hi"',s+s,'['.repeat(5000)+']'.repeat(5000),
    s.replace('100','100.00000000000000000001'),s.replace('100','1e2'),
    s.replace('100','4000000000001'),s.replace('100','"100"'),s.replace('100','false'),
    s.replace('100','160'),s.replace('100','-4000000000001'),s.replace('[2,','[3,')+'!',
    s.replace('2,8','2,1'),s.replace('2,8','-1,8'),s.replace('-30,30','4,1'),
    s.replace('worker','__proto__'),s.replace('worker','x\\n'),s.replace('worker','unknown'),
    s.replace('{"clocks"', '{"cloc\\u006bs":{},"clocks"'),
    s.replace('{"worker"', '{"worker":[0,0],"work\\u0065r"'),s.replace('{','{"extra":1,'),
    ' '.repeat(65537-s.length)+s];
  for(const item of bad) assert.throws(()=>analyze(item));
  assert.equal(analyze(s.padEnd(65536)).verdict,'ambiguous');
});

test('CLI files, stdin, exit codes and invalid UTF-8',()=>{
  const cli=(args,input)=>spawnSync(process.execPath,['check.js',...args],{input,encoding:'utf8'});
  for(const [args,input,status] of [
    [['-'],JSON.stringify(sample),0],[['examples/always.json'],undefined,0],
    [['examples/conflict.json'],undefined,2],[['-'],Buffer.from([0xff]),1],
    [['-'],'x'.repeat(100000),1],[['missing.json'],undefined,1],[[],undefined,1],[['-'],'',1]
  ]) {
    const r=cli(args,input);
    assert.equal(r.status,status,r.stderr);
    if(status===1) { assert(r.stderr); assert(!r.stderr.includes(' at ')); assert.equal(r.stdout,''); }
    else assert(JSON.parse(r.stdout).verdict);
  }
});

test('dropping each link independently agrees with the proof shortcut',()=>{
  for(const d of [sample, ...['always','never','conflict'].map(n=>require('../examples/'+n+'.json'))]){
    for(const links of [d.links,[...d.links,...d.links],d.links.slice(1)]){
      const r=run({...d,links});
      const expected=links.flatMap((_,i)=>{
        const without=run({...d,links:links.filter((_,k)=>k!==i)}).verdict;
        return r.verdict===without?[]:[{source:'links['+i+']',without}];
      });
      assert.deepEqual(r.pivotal.sort((a,b)=>a.source.localeCompare(b.source)),expected);
    }
  }
});

test('each host alone can be wrong by hundreds of ms even when their difference is known',()=>{
  for(const label of ['always','never']){
    const d = require('../examples/'+label+'.json');
    const clocks={...d.clocks,hub:[-500,500]};
    const r=run({...d,clocks});
    assert.equal(r.verdict,label);
    const c=r.examples[0].corrections;
    const lows=-500-Math.min(...Object.values(c));
    const highs=500-Math.max(...Object.values(c));
    const translate=x=>Object.fromEntries(Object.entries(c).map(([k,v])=>[k,v+x]));
    assert(valid({...d,clocks},translate(lows)));
    assert(valid({...d,clocks},translate(highs)));
    const margins=Object.fromEntries(Object.entries(c).map(([k,v])=>[k,[v+lows,v+highs]]));
    // Even this subset of each host's feasible range loses the correlation.
    assert.equal(run({...d,clocks:margins,links:[]}).verdict,'ambiguous');
    assert.equal(r.pivotal.length,2);
  }
});

test('JSON literal errors are distinct from decimal input',()=>{
  for (const value of ['true','false','null']) {
    const raw=JSON.stringify(sample).replace('100',value);
    assert.throws(()=>analyze(raw),/integer times/);
  }
  assert.throws(()=>analyze(JSON.stringify(sample).replace('100','1e2')),/exponents/);
});

'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { analyze } = require('../engine.js');
const { compare } = require('../lab/http.js');
const records = require('../lab/recordings.json');

test('both HTTP timeouts, including the midpoint estimates that were correct',()=>{
  assert.equal(records.length,4);
  const expected = [
    [true,false,true,'always',28], [true,false,false,'ambiguous',null],
    [false,true,false,'never',34], [false,true,true,'ambiguous',null]
  ];
  for (const [i,r] of records.entries()) {
    assert.equal(r.cause,i<2?'work':'response');
    assert.equal(r.probe,i%2?'delayed':'short');
    const {truth,trace,shifts} = r;
    assert.deepEqual(truth,records[i^1].truth);
    assert.deepEqual(trace.jobs,records[i^1].trace.jobs);
    for (const [j,[name,s,e]] of trace.jobs.entries()) {
      assert.deepEqual([s-shifts[j],e-shifts[j]],truth[j]);
      const [from,t,to,u,min,max] = trace.links[j];
      assert.equal(from,'client');
      assert.equal(to,name);
      const actual=u-shifts[j]-t;
      assert.ok(min<=actual && actual<=max);
    }
    const {overlap,raw,midpoint,verdict,firstChangeMs}=compare(r);
    assert.deepEqual([overlap,raw,midpoint,verdict,firstChangeMs],expected[i]);
    const report=analyze(JSON.stringify(trace));
    if(i===0) assert.deepEqual(report.overlapMs,[28,32]);
    if(i===2) assert.equal(trace.jobs[1][1]+report.range[0]-trace.jobs[0][2],33);
    if(firstChangeMs===null) continue;
    for (const slack of [firstChangeMs-1,firstChangeMs]) {
      const links=trace.links.map(([a,s,b,t,l,h])=>[a,s,b,t,Math.max(0,l-slack),h+slack]);
      const widened=analyze(JSON.stringify({...trace,links}));
      assert.equal(widened.verdict,slack<firstChangeMs ? verdict : 'ambiguous');
    }
  }
});

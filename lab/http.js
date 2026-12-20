'use strict';
// Two logical workers on loopback share one monotonic clock. Record truth
// before shifting the worker timestamps. No requests leave this machine.
const http = require('node:http');
const { once } = require('node:events');
const { setTimeout: sleep } = require('node:timers/promises');
const { performance } = require('node:perf_hooks');
const { analyze } = require('../engine.js');

const { measure } = require('./measure.js');

function compare(record) {
  const {overlap,raw,midpoint} = measure(record);
  const result = analyze(JSON.stringify(record.trace));
  const expected = overlap ? 'always' : 'never';
  if (result.verdict !== expected && result.verdict !== 'ambiguous') {
    throw new Error('Verdict excludes the original intervals.');
  }
  return { overlap, raw, midpoint, verdict: result.verdict, firstChangeMs: result.stress.firstChangeMs };
}

async function replay(slowWork) {
  const start = performance.now();
  const now = () => Math.floor(performance.now() - start);
  const truth = [[],[]];
  const names = ['first','retry'];
  const shifts = [0, slowWork ? 100 : -50];
  let finish;
  const complete = new Promise(resolve=>{finish=resolve;});
  const server = http.createServer(async (req,res) => {
    const [,action,id,lag] = req.url.split('/');
    const i = names.indexOf(id);
    if (i<0 || !['job','probe'].includes(action) ||
        (action==='probe' && !['0','110'].includes(lag))) {
      res.writeHead(404).end();
      return;
    }
    if (action === 'probe') {
      const stamp = now();
      await sleep(Number(lag));
      res.end(String(stamp));
      return;
    }
    truth[i].push(now());
    await sleep(i ? 45 : slowWork ? 85 : 18);
    truth[i].push(now());
    // A lost response cannot tell the client whether work has finished.
    if (!i) {
      await sleep(90);
      finish();
    }
    res.end('done');
  });
  server.listen(0,'127.0.0.1');
  try {
    await once(server,'listening');
    const url = 'http://127.0.0.1:'+server.address().port;
    const request = async (path,ms=3000) => {
      const response = await fetch(url+path,{signal:AbortSignal.timeout(ms)});
      return response.text();
    };
    await request('/probe/first/0');
    const probes = [];
    for (const asymmetric of [false,true]) {
      const links = [];
      for (const [i,id] of names.entries()) {
        const hold = asymmetric && i === Number(slowWork) ? 110 : 0;
        const sent = now();
        const received = Number(await request('/probe/'+id+'/'+hold));
        links.push(['client',sent,id,received+shifts[i],0,now()-sent]);
      }
      probes.push(links);
    }
    await request('/job/first',52).then(
      () => {throw new Error('First request unexpectedly completed.');},
      e => {if (e.name !== 'TimeoutError') throw e;}
    );
    await request('/job/retry');
    await Promise.race([complete, sleep(2000,null,{ref:false}).then(()=>{
      throw new Error('First request did not reach its handler.');
    })]);
    if (truth.some(row=>row.length!==2) || (truth[0][1]>truth[1][0]) !== slowWork) {
      throw new Error('Scheduling changed the intended ordering. Run again on an idle host.');
    }
    return probes.map((links,i)=>({
      cause:slowWork?'work':'response', probe:i?'delayed':'short',
      truth, shifts,
      trace:{
        clocks:{first:[-500,500],retry:[-500,500],client:[0,0]},
        jobs:names.map((id,j)=>[id,...truth[j].map(t=>t+shifts[j])]), links
      }
    }));
  } finally {
    server.close();
    server.closeAllConnections();
  }
}

async function main() {
  const records = [...await replay(true), ...await replay(false)];
  if (process.argv[2] === '--json') {
    console.log(JSON.stringify(records,null,2));
  } else {
    console.table(records.map(r=>({cause:r.cause,probe:r.probe,...compare(r)})));
  }
}
if (require.main === module) main().catch(e=>{console.error(e);process.exitCode=1;});
module.exports = { compare };

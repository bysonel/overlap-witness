'use strict';
// A controlled two-process experiment on one machine. Inject clock errors
// after capture so the original timestamps remain available as an oracle.
const { fork } = require('node:child_process');
const { once } = require('node:events');
const { setTimeout: wait } = require('node:timers/promises');
const { writeFileSync } = require('node:fs');
const { analyze } = require('../engine.js');

const now = () => Number(process.hrtime.bigint() / 1000000n);
if (process.argv[2] === 'child') {
  process.on('message', () => process.send(now()));
  process.send('ready');
} else {
  capture().catch(e => { console.error(e.message); process.exitCode = 1; });
}

async function capture() {
  const children = ['blue', 'green'].map(() => fork(__filename, ['child']));
  const stamp = async child => {
    const response = once(child, 'message', { signal: AbortSignal.timeout(5000) });
    child.send('stamp');
    return (await response)[0];
  };
  try {
    await Promise.all(children.map(c => once(c, 'message', { signal: AbortSignal.timeout(5000) })));
    const base = now();
    const [a, b] = children;
    for (const together of [true, false]) {
      const links = [];
      const shifts = { blue: 0, green: together ? 200 : -110 };
      for (const [i, id] of ['blue','green'].entries()) {
        const send = now();
        const echo = await stamp(children[i]);
        const returnTime = now();
        links.push(['hub', send-base, id, echo-base+shifts[id], 0, returnTime-send]);
      }
      const a0 = await stamp(a);
      await wait(25);
      const middle = await stamp(together ? b : a);
      await wait(85);
      const later = await stamp(together ? a : b);
      await wait(25);
      const b1 = await stamp(b);
      const truth = [[a0-base, (together ? later : middle)-base],
                     [(together ? middle : later)-base, b1-base]];
      const jobs = ['blue','green'].map((id, i) => [id,...truth[i].map(x=>x+shifts[id])]);
      const data = { clocks: { blue: [-500,500], green: [-500,500], hub: [0,0] }, jobs, links };
      const direct = analyze(JSON.stringify({...data, links: []}));
      const result = analyze(JSON.stringify(data));
      const expected = truth[0][1] > truth[1][0] ? 'always' : 'never';
      console.log(JSON.stringify({truth, shifts, direct: direct.verdict, inferred:result.verdict}));
      if (direct.verdict !== 'ambiguous' || result.verdict !== expected) {
        throw new Error('The measured timing bounds did not distinguish the jobs.');
      }
      if (process.argv[2] === 'save') {
        writeFileSync('examples/' + expected + '.json', JSON.stringify(data,null,2)+'\n');
      }
    }
  } finally {
    children.forEach(c => c.kill());
  }
}

'use strict';

function measure({ truth, trace }) {
  const hit = ([[a,b],[c,d]]) => Math.max(a,c) < Math.min(b,d);
  const raw = trace.jobs.map(([,s,e])=>[s,e]);
  const midpoint = trace.links.map(([,s,,t,,rtt],i)=>raw[i].map(x=>x+s-t+rtt/2));
  const intersection = ([[a,b],[c,d]]) => Math.min(b,d) - Math.max(a,c);
  return { overlap: hit(truth), raw: hit(raw), midpoint: hit(midpoint),
    measuredMs: intersection(truth), estimatedMs: intersection(midpoint) };
}
if (typeof module !== 'undefined') module.exports = { measure };

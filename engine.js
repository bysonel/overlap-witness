'use strict';

const Witness = (() => {
  const byteLimit = 65536;
  const maxTime = 4_000_000_000_000;
  const origin = '@zero';

  function requireInput(condition, message) {
    if (!condition) throw new Error(message);
  }

  // Check the spelling before conversion. JSON.parse alone rounds long fractions
  // and keeps just the last occurrence of a repeated key.
  function decode(raw) {
    requireInput(typeof raw === 'string' && raw.length <= byteLimit &&
      new TextEncoder().encode(raw).length <= byteLimit, 'Expected at most 65536 bytes of text.');
    let data;
    try {
      data = JSON.parse(raw);
    } catch {
      throw new Error('Expected one valid JSON document.');
    }
    const stack = [];
    const token = /"(?:[^"\\]|\\.)*"|[{}\[\]]|true|false|null|[-0-9.eE+]+/g;
    for (const hit of raw.matchAll(token)) {
      const t = hit[0];
      if (t === '[' || t === '{') {
        requireInput(stack.length < 3, 'Too many nested objects or arrays.');
        stack.push(new Set());
      } else if (t === ']' || t === '}') {
        stack.pop();
      } else if (t.startsWith('"')) {
        if (stack.length && /^\s*:/.test(raw.slice(hit.index + t.length))) {
          const key = JSON.parse(t);
          requireInput(!stack.at(-1).has(key), 'Duplicate JSON key.');
          stack.at(-1).add(key);
        }
      } else if (t !== 'true' && t !== 'false' && t !== 'null') {
        requireInput(/^-?\d+$/.test(t), 'Use whole milliseconds without exponents.');
      }
    }
    return data;
  }

  const record = x => x !== null && typeof x === 'object' && !Array.isArray(x);
  const time = x => Number.isSafeInteger(x) && Math.abs(x) <= maxTime;
  const row = (x, n) => Array.isArray(x) && x.length === n;

  function read(raw) {
    const data = decode(raw);
    requireInput(record(data) && Object.keys(data).sort().join(' ') === 'clocks jobs links',
      'Provide exactly clocks, jobs and links.');
    const { clocks, jobs, links } = data;
    requireInput(record(clocks) && Object.keys(clocks).length >= 1 &&
      Object.keys(clocks).length <= 32, 'Use 1 to 32 named clocks.');
    for (const [id, pair] of Object.entries(clocks)) {
      requireInput(/^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(id), 'Invalid clock name.');
      requireInput(row(pair, 2) && pair.every(time) && pair[0] <= pair[1],
        'Check the correction bounds for ' + id + '.');
    }
    const known = id => typeof id === 'string' && Object.hasOwn(clocks, id);
    requireInput(row(jobs, 2), 'Provide exactly two jobs.');
    jobs.forEach((j, i) => {
      requireInput(row(j, 3) && known(j[0]) && time(j[1]) && time(j[2]) && j[1] < j[2],
        'Job ' + (i + 1) + ' needs a known clock and increasing integer times.');
    });
    requireInput(Array.isArray(links) && links.length <= 256, 'Provide at most 256 links.');
    links.forEach((l, i) => {
      requireInput(row(l, 6) && known(l[0]) && known(l[2]) &&
        [l[1], l[3], l[4], l[5]].every(time) && 0 <= l[4] && l[4] <= l[5],
        'Check the clocks, timestamps and delay bounds in links[' + i + '].');
    });
    return networkFor(data, 0);
  }

  function networkFor(data, slack) {
    const { clocks, links } = data;
    const edges = [];
    function bound(u, v, min, max, source) {
      edges.push({ from: u, to: v, limit: max, source });
      edges.push({ from: v, to: u, limit: -min, source });
    }
    for (const [id, pair] of Object.entries(clocks)) {
      bound(origin, id, ...pair, 'clocks.' + id);
    }
    links.forEach(([u, sent, v, received, min, max], i) => {
      const low = Math.max(0, min - slack);
      const high = max + slack;
      bound(u, v, sent - received + low, sent - received + high, 'links[' + i + ']');
    });
    return { data, edges, nodes: [origin, ...Object.keys(clocks)] };
  }

  // Every edge says correction[to] - correction[from] <= limit.
  // Freeze each pass so a path grows by at most one edge. After N passes
  // even the worst inconsistent input uses at most N * 7 * maxTime.
  function shortest(nodes, edges, start) {
    let paths = new Map([[start, { cost: 0, steps: [] }]]);
    for (let pass = 1; pass <= nodes.length; pass++) {
      const next = new Map(paths);
      let last;
      for (const edge of edges) {
        const old = paths.get(edge.from);
        if (!old) continue;
        const cost = old.cost + edge.limit;
        if (cost >= (next.get(edge.to)?.cost ?? Infinity)) continue;
        last = [...old.steps, edge];
        next.set(edge.to, { cost, steps: last });
      }
      if (!last) return { paths };
      if (pass === nodes.length) {
        // An improving N-edge path repeats a node. Removing that loop would
        // otherwise give an equally good path in the previous pass.
        const seen = new Map([[start, 0]]);
        for (const [i, edge] of last.entries()) {
          if (seen.has(edge.to)) return { conflict: last.slice(seen.get(edge.to), i + 1) };
          seen.set(edge.to, i + 1);
        }
      }
      paths = next;
    }
    throw new Error('Path invariant failed.');
  }

  function solve({ data, nodes, edges }) {
    const [[a, a0, a1], [b, b0, b1]] = data.jobs;
    const forward = shortest(nodes, edges, a);
    if (forward.conflict) {
      return { verdict: 'inconsistent', conflict: forward.conflict };
    }
    const A = forward.paths;
    const B = shortest(nodes, edges, b).paths;
    const lo = 0 - B.get(a).cost, hi = A.get(b).cost;
    // Half-open jobs overlap iff a0 - b1 < delta < a1 - b0.
    const first = Math.max(lo, a0 - b1 + 1);
    const last = Math.min(hi, a1 - b0 - 1);
    const verdict = first > last ? 'never' :
      first === lo && last === hi ? 'always' : 'ambiguous';

    function witness(delta) {
      requireInput(Number.isSafeInteger(delta) && lo <= delta && delta <= hi,
        'Choose a feasible integer correction difference.');
      // Both candidate potentials satisfy every edge, so their pointwise
      // minimum does too. The anchors then read 0 and delta respectively.
      const value = id => Math.min(A.get(id).cost, delta + B.get(id).cost);
      const offset = value(origin);
      const corrections = Object.fromEntries(nodes.slice(1).map(k => [k, value(k) - offset]));
      const jobs = data.jobs.map(([id, start, end]) =>
        [start + corrections[id], end + corrections[id]]);
      const [[s, e], [t, f]] = jobs;
      return { delta, corrections, jobs, overlap: Math.max(0, Math.min(e, f) - Math.max(s, t)) };
    }
    // Overlap grows toward aligned starts, possibly with a flat top.
    // The extremes occur at an endpoint or the closest feasible alignment.
    const samples = new Set([lo, hi]);
    if (first <= last) samples.add(Math.max(first, Math.min(last, a0 - b0)));
    const examples = [...samples].sort((x, y) => x - y).map(witness);
    const lengths = examples.map(item => item.overlap);
    return {
      verdict, range: [lo, hi], collision: first > last ? null : [first, last],
      evidence: { lower: B.get(a).steps, upper: A.get(b).steps },
      overlapMs: [Math.min(...lengths), Math.max(...lengths)], examples, witness
    };
  }

  // A wider interval can admit assignments but cannot remove any. An assignment
  // already in evidence stays valid, so a changed verdict never changes back.
  function stress(network, original) {
    const { data } = network;
    if (original.verdict === 'ambiguous' || !data.links.length) return { firstChangeMs: null };
    const trial = ms => solve(networkFor(data, ms));

    // Two timestamps and two corrections give a physical ceiling of 4M.
    // At that point only causality and the original clock bounds remain.
    let hi = 4 * maxTime;
    let after = trial(hi);
    if (after.verdict === original.verdict) return { firstChangeMs: null };
    let lo = 0, before = original;
    while (lo+1 < hi) {
      const mid = Math.floor((lo+hi)/2);
      const candidate = trial(mid);
      if (candidate.verdict === original.verdict) {
        lo = mid;
        before = candidate;
      } else {
        hi = mid;
        after = candidate;
      }
    }
    const example = after.examples.find(w =>
      original.verdict === 'inconsistent' || (w.overlap > 0) !== (original.verdict === 'always'));
    const c = example.corrections;
    const changedLinks = data.links.flatMap(([a,s,b,t,l,h],index) => {
      const delay = t+c[b] - (s+c[a]);
      return delay < l || delay > h ? [{ index, delay, original: [l,h] }] : [];
    });
    return {
      firstChangeMs: hi,
      before: {
        slackMs: lo, verdict: before.verdict,
        ...(before.conflict ? { conflict: before.conflict } :
          { range: before.range, evidence: before.evidence })
      },
      after: { verdict: after.verdict, example, changedLinks }
    };
  }

  function analyze(raw) {
    const network = read(raw);
    const result = solve(network);
    // Removing a link outside these paths cannot invalidate the proof.
    // Relaxing constraints cannot eliminate either witness to ambiguity.
    const proof = result.conflict || [...result.evidence.lower, ...result.evidence.upper];
    const candidates = new Set(proof.map(edge => edge.source));
    result.pivotal = [];
    if (result.verdict !== 'ambiguous') {
      for (const source of candidates) {
        if (!source.startsWith('links[')) continue;
        const edges = network.edges.filter(edge => edge.source !== source);
        const { verdict } = solve({ ...network, edges });
        if (verdict !== result.verdict) result.pivotal.push({ source, without: verdict });
      }
    }
    result.stress = stress(network, result);
    return result;
  }

  return { analyze, byteLimit };
})();
if (typeof module !== 'undefined') module.exports = Witness;

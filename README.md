# Overlap Witness

**Code Olympics Winter 2026 / Precision**

A worker timed out. Its replacement started. Did they both hold the job at once?

Open **False alarm**. The raw timestamps show 24 ms of overlap. Two messages through a third clock put the retry at least 85 ms after the first job ended. Take either message away and both outcomes become possible.

## Run it

Use Node.js 22 or 25. There are no packages to install. From the repository root, run the tests with one command.

```sh
node --test
```

Build the offline viewer and open `release/index.html` in a browser. You can also open a downloaded copy of the HTML file directly.

```sh
node build.js
```

In **Retry race**, switch between **Show overlap** and **Show separation**. Both timelines fit the same trace. Move the slider from +6 to +7 ms. A one-millisecond overlap becomes an exact handoff. Expand **Check the evidence** for the corrections and the observations behind the bounds.

To use the CLI, pass a path or use `-` for standard input.

```sh
node check.js examples/retry.json
node check.js - < examples/always.json
```

Exit 0 means a consistent trace. The verdict is `always`, `never` or `ambiguous`. Exit 2 means the observations contradict each other. Exit 1 means the input could not be read or failed validation. Successful and inconsistent reports go to stdout as JSON. Input errors go to stderr.

## Bring your own trace

```json
{
  "clocks": {"worker": [-30,30], "retry": [-30,30], "queue": [-4,4]},
  "jobs": [["worker",100,160], ["retry",153,213]],
  "links": [["worker",80,"queue",87,2,8], ["queue",90,"retry",89,1,10]]
}
```

Use one common time origin. All numbers are whole milliseconds. A clock correction is the number to **add** to a timestamp. A clock running 5 ms fast needs a correction of −5.

- `clocks` gives inclusive lower and upper corrections for 1 to 32 hosts. Use 1 to 32 ASCII letters, digits, hyphens or underscores per name, starting with a letter.
- `jobs` contains two [host, start, end] rows. Start is inclusive and end exclusive. Each job must last at least one tick.
- `links` contains up to 256 [sender, sent, receiver, received, minimum delay, maximum delay] rows, with inclusive nonnegative delays. Use an empty array if no messages were recorded. Only include bounds you can defend.

Use exactly these three fields. The CLI accepts up to 65,536 bytes of UTF-8 JSON without a byte order mark. Duplicate keys, decimals and exponents are rejected. Each integer must be within ±4,000,000,000,000. The viewer checks the UTF-8 size of the text in its editor.

## How to verify a verdict

Each clock has one unknown correction. A message gives two bounds on the difference between the receiver and sender corrections. The graph stores each upper bound as an edge. The clock ranges connect every host to a reference called `@zero`.

Two Bellman-Ford searches from the job clocks give the tightest upper bounds in both directions. A negative cycle is a contradiction. Follow the edges in `conflict` and sum their limits. All corrections cancel and the sum is negative.

Let d be B's correction minus A's. The jobs overlap exactly when the following condition holds.

```text
startA - endB < d < endA - startB
```

Intersect those strict inequalities with the feasible integer interval in `range`. The result, `collision`, is inclusive or null. A strict subset means the evidence permits both answers.

For any feasible d, take the smaller of the distances from A and the distances from B plus d at every vertex. Both sets of distances obey every edge and so does their pointwise minimum. The new values at A and B are 0 and d. Subtract the value at the reference from all vertices to restore the absolute bounds. The report includes concrete assignments in `examples`.

The `pivotal` list shows which single message removals change the verdict. It suffices to try the links in a proof. Removing other links leaves that proof intact. Removing a constraint from an ambiguous trace preserves both witnesses.

## What the tests check

The test suite enumerates every correction assignment on 2,400 seeded small networks and counts shared ticks independently. It checks the feasible range, every witness, the proof edges, and contradictions. Other tests cover exact handoffs, same-host jobs, overlap confined to the interior of a range, duplicate records, input limits, malformed JSON and CLI failures.

To reproduce the two-process experiment, run `node lab/capture.js`. Two child processes on one host timestamp intervals using the same monotonic clock. A parent bounds each probe's one-way delay by the measured round trip. The experiment then adds known clock errors and checks the verdict against the original intervals. Scheduling affects the timings. A very slow host can make the experiment inconclusive and the command will exit with an error.

The saved **Hidden overlap** trace came from intervals [0,113) and [27,139) with 200 ms added to the second clock. **False alarm** came from [145,172) and [258,285) with 110 ms subtracted from the second clock. These are controlled examples. They do not establish accuracy on production logs.

## Limits and AI use

The model assumes constant corrections over one short trace. Split traces at clock resets. Clock drift, rounding below one tick, incorrect delay estimates and missing evidence can affect the result. Overlap of recorded intervals alone does not establish that a side effect happened twice.

OpenAI Codex designed and implemented the solver, viewer, experiments and tests, ran the checks, and drafted this README. The graph algorithm is standard. The application pairs each conclusion with clock assignments or a contradictory cycle that a reviewer can check.

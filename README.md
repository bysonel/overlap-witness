# Overlap Witness

**Code Olympics Winter 2026 / Precision**

[Download the offline viewer](https://github.com/bysonel/overlap-witness/releases/latest/download/index.html) and open it in a browser. It runs locally without an account.

An HTTP request timed out after 52 ms. When the client retried, the first worker was still busy. On a second run only the reply was late. The client saw a timeout both times.

Choose **HTTP replay**. In **Slow work**, switch from **Short probe** to **Delayed probe**. The two jobs stay fixed. A clock probe now spends most of its round trip waiting for a reply. A midpoint estimate changes from 30 ms of overlap to a 25 ms gap. The trace now permits both answers. Use **Show overlap** and **Show separation** to inspect them.

## What one more millisecond can change

In **False alarm**, the raw timestamps show 24 ms of overlap. Two messages through a third clock put the retry at least 85 ms after the first job ended. Take either message away and both outcomes become possible.

How far can you widen the delay bounds before overlap becomes possible? Expand **Delay bounds** below the timeline. Widening each interval by 85 ms on both sides still rules out overlap. At 86 ms the first message can take 87 ms instead of its original 0 to 1 ms. The corrected jobs can then run from 232 to 259 and from 258 to 285. They share one millisecond.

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

## Check the two timeouts

Run a fresh experiment on loopback with Node.js. The client aborts its first HTTP request and retries against another handler. The first handler continues after disconnect. Both handlers use the same monotonic clock, so we can record the answer before shifting either clock. Only the trace goes into the solver.

```sh
node lab/http.js
node lab/http.js --json
```

These are the [saved recordings](lab/recordings.json) in the viewer. Each pair of rows shares one execution. A probe records a client send, a worker timestamp and a client return. Each worker gets a delay bound from zero to the measured round trip. For the midpoint estimate, assume the worker stamped its clock halfway through that trip. A hit means the jobs overlapped.

```text
Late     Probe    Measured    Raw       Midpoint      Feasible            First change
Work     Short    30 ms hit   Separate  30 ms hit     28 to 32 ms hit     +28 ms
Work     Delayed  30 ms hit   Separate  25 ms gap     Both possible       Already ambiguous
Reply    Short    35 ms gap   Overlap   35.5 ms gap   At least 33 ms gap  +34 ms
Reply    Delayed  35 ms gap   Overlap   20 ms hit     Both possible       Already ambiguous
```

The midpoint gets both short probes right. We deliberately held one probe reply for 110 ms in each delayed case to expose its symmetry assumption. These two local runs with injected clock offsets demonstrate a failure mode. They say nothing about how often it occurs in production. New measurements will vary. A heavily loaded host may miss the intended ordering, in which case the experiment reports an error.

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

The minimum and maximum overlap in milliseconds appear in `overlapMs`. As the second job moves toward aligned starts, overlap increases or stays flat. It decreases or stays flat on the other side. Check the two endpoints and the feasible shift closest to alignment to get both extremes.

### Verify the first change

For a slack of k milliseconds, replace every message delay interval [l,h] with [max(0,l−k),h+k]. Keep the clock bounds fixed. This tests one specific assumption about uncertainty. It cannot estimate drift or tell you how likely a delay is.

- `stress.firstChangeMs` gives the smallest integer k that changes the verdict. A null value means that widening the bounds cannot change it. Once both answers are possible, they stay possible.
- `stress.before` contains a path proof or contradictory cycle for k−1. Check those edges against the widened bounds at k−1.
- `stress.after.example` gives a newly feasible assignment at k. Add each correction to its timestamps and subtract send time from receive time. Compare the delays with the original intervals in `changedLinks`. The largest excursion must equal k.

Widening can only add assignments. Binary search therefore finds the first change. If M is the integer limit, a corrected transit time cannot exceed 4M because it combines two timestamps and two corrections. At that ceiling, even an arbitrarily large allowance cannot rescue a message that must travel backward in time.

## What the tests check

The test suite enumerates every correction assignment on 2,400 seeded small networks and counts shared ticks independently. It checks the feasible range, every witness, the proof edges, and contradictions. Other tests cover exact handoffs, same-host jobs, overlap confined to the interior of a range, duplicate records, input limits, malformed JSON and CLI failures.

A separate test enumerates 125 assignments on each of 1,200 additional networks. For each assignment it computes the delay allowance directly and compares the cheapest change with the binary search. The tests also replay the four saved rows and check the last unchanged tick and the first changed tick.

To reproduce the two-process experiment, run `node lab/capture.js`. Two child processes on one host timestamp intervals using the same monotonic clock. A parent bounds each probe's one-way delay by the measured round trip. The experiment then adds known clock errors and checks the verdict against the original intervals. Scheduling affects the timings. A very slow host can make the experiment inconclusive and the command will exit with an error.

The saved **Hidden overlap** trace came from intervals [0,113) and [27,139) with 200 ms added to the second clock. **False alarm** came from [145,172) and [258,285) with 110 ms subtracted from the second clock. These are controlled examples. They do not establish accuracy on production logs.

## Limits and AI use

The model assumes constant corrections over one short trace. Split traces at clock resets. Clock drift, rounding below one tick, incorrect delay estimates and missing evidence can affect the result. Even when the jobs overlap, the logs alone cannot prove that a side effect happened twice.

OpenAI Codex designed and implemented the solver, viewer, experiments and tests, ran the checks, and drafted this README. The graph algorithm is standard. The application pairs each conclusion with clock assignments or a contradictory cycle that a reviewer can check.

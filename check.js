#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const { analyze, byteLimit } = require('./engine.js');

async function main(args) {
  if (args.length !== 1) throw new Error('Usage: node check.js FILE.json (or - for stdin)');
  const stream = args[0] === '-' ? process.stdin : fs.createReadStream(args[0]);
  const parts = [];
  let size = 0;
  for await (const part of stream) {
    size += part.length;
    if (size > byteLimit) throw new Error('Input exceeds 65536 bytes.');
    parts.push(part);
  }
  const raw = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(Buffer.concat(parts));
  const report = analyze(raw);
  process.stdout.write(JSON.stringify(report, null, 2) + '\n');
  if (report.verdict === 'inconsistent') process.exitCode = 2;
}

main(process.argv.slice(2)).catch(error => {
  console.error(error.code || error.message);
  process.exitCode = 1;
});

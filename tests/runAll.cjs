#!/usr/bin/env node
// Runs every *.test.cjs in this directory, aggregates, exits nonzero on failure.
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const dir = __dirname;
const tests = fs.readdirSync(dir).filter((f) => f.endsWith('.test.cjs')).sort();
let failed = 0;

console.log(`Running ${tests.length} test file(s) in ${dir}\n`);
for (const t of tests) {
	const res = spawnSync(process.execPath, [path.join(dir, t)], { stdio: 'inherit' });
	if (res.status === 0) {
		console.log(`PASS ${t}\n`);
	} else {
		failed++;
		console.log(`FAIL ${t}\n`);
	}
}

if (failed > 0) {
	console.error(`${failed}/${tests.length} test file(s) failed`);
	process.exit(1);
}
console.log(`All ${tests.length} test file(s) passed`);

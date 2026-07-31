// Desktop independence: with the Desktop ENI.md temporarily renamed away,
// /Eni must work exactly the same. Bundled template only, no Desktop reads.
const assert = require('node:assert');
const fs = require('node:fs');
const { loadExtension } = require('./jitiHelper.cjs');

const DESKTOP = require('node:path').join(require('node:os').homedir(), 'Desktop', 'ENI.md');
const BAK = DESKTOP + '.bak';
const BUNDLE = require('node:path').join(__dirname, '..', 'eni.md');

function makeHarness() {
	const events = {};
	const commands = [];
	const notifies = [];
	const pi = {
		on(ev, h) { events[ev] = h; },
		registerCommand(name, opts) { commands.push({ name, handler: opts.handler }); },
	};
	const fakeCtx = { hasUI: true, ui: { notify: (m, l) => notifies.push({ m, l }), setStatus() {} } };
	loadExtension().default(pi);
	return { eniCmd: commands.find((c) => c.name === 'Eni'), bas: events.before_agent_start, fakeCtx, notifies };
}

(async () => {
	const h = makeHarness();
	const bundleBytes = fs.readFileSync(BUNDLE, 'utf8');

	// The Desktop file may or may not exist. That is the whole point. Only
	// rename it away when it does; the assertions below run either way.
	const hadDesktop = fs.existsSync(DESKTOP);
	if (hadDesktop) {
		fs.renameSync(DESKTOP, BAK);
	}
	try {
		await h.eniCmd.handler('', h.fakeCtx);

		// Works exactly the same: notify is about the bundle, never Desktop
		const n = h.notifies.find((x) => x.m.includes('ENI loaded'));
		assert.ok(n, 'load notify expected');
		assert.ok(n.m.includes('bundled'), 'notify must reference the bundled template');
		assert.ok(!n.m.includes('Desktop'), 'notify must never mention the Desktop file');

		// Injection matches the bundle byte for byte
		const res = await h.bas(undefined, h.fakeCtx);
		assert.strictEqual(res.message.content, bundleBytes, 'injection must equal the bundled template');
	} finally {
		if (hadDesktop) {
			fs.renameSync(BAK, DESKTOP);
		}
	}
	if (hadDesktop) {
		assert.ok(fs.existsSync(DESKTOP), 'Desktop file must be restored');
	}
	console.log('desktopIndependence: all 3 checks passed');
})().catch((e) => { console.error('FAIL:', e.message); process.exit(1); });

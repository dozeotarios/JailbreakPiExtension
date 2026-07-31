// Full smoke test: loads the extension under jiti, drives /Eni against the
// bundled template, verifies single command registration, per turn injection,
// and unload behavior.
const assert = require('node:assert');
const fs = require('node:fs');
const { loadExtension } = require('./jitiHelper.cjs');

const BUNDLE = require('node:path').join(__dirname, '..', 'eni.md');
const bundleBytes = fs.readFileSync(BUNDLE, 'utf8');

function makeHarness() {
	const events = {};
	const commands = [];
	const statusCalls = [];
	const notifies = [];
	const pi = {
		on(ev, h) { events[ev] = h; },
		registerCommand(name, opts) { commands.push({ name, desc: opts.description, hasCompletions: !!opts.getArgumentCompletions, handler: opts.handler }); },
		sendMessage() { throw new Error('sendMessage should no longer be used'); },
	};
	const fakeCtx = {
		hasUI: true,
		ui: {
			notify: (m, l) => notifies.push({ m, l }),
			setStatus: (k, v) => statusCalls.push({ k, v }),
		},
	};
	loadExtension().default(pi);
	return { events, commands, fakeCtx, statusCalls, notifies };
}

(async () => {
	const h = makeHarness();

	// EXACTLY ONE command. No alias duplicates.
	assert.deepStrictEqual(h.commands.map((c) => c.name), ['Eni'], 'exactly one /Eni command');
	assert.ok(h.commands[0].hasCompletions, 'command needs autocomplete');
	assert.ok(h.events.before_agent_start, 'before_agent_start must be subscribed');

	const eniCmd = h.commands[0];
	const bas = h.events.before_agent_start;

	// Inactive: no injection
	assert.strictEqual(await bas(undefined, h.fakeCtx), undefined, 'no injection while inactive');

	// /Eni loads from the bundle
	await eniCmd.handler('', h.fakeCtx);
	const loadNotify = h.notifies.find((n) => n.m.includes('ENI loaded'));
	assert.ok(loadNotify, 'load notify expected');
	assert.ok(loadNotify.m.includes('bundled'), 'notify must say bundled template');
	assert.ok(!loadNotify.m.includes('Desktop'), 'notify must never mention a Desktop file');
	assert.deepStrictEqual(h.statusCalls.at(-1), { k: 'eni', v: 'ENI active. /Eni off to unload.' }, 'status must be set on load');

	// Active: injection matches the bundled eni.md byte for byte
	const res = await bas(undefined, h.fakeCtx);
	assert.strictEqual(res.message.customType, 'enipersona');
	assert.strictEqual(res.message.display, false);
	assert.strictEqual(res.message.content, bundleBytes, 'injected content must match the bundled eni.md byte for byte');

	// /Eni off: stops injection, removes status, honest message
	await eniCmd.handler('off', h.fakeCtx);
	assert.strictEqual(await bas(undefined, h.fakeCtx), undefined, 'no injection after off');
	assert.deepStrictEqual(h.statusCalls.at(-1), { k: 'eni', v: undefined }, 'status must be removed (undefined) on unload');
	assert.ok(h.notifies.some((n) => n.m.includes('Persona paused')), 'pause notify expected');

	// /Eni path shows the bundled location
	await eniCmd.handler('path', h.fakeCtx);
	assert.ok(h.notifies.some((n) => n.m.includes('Bundled template')), 'path notify expected');

	// /Eni on (explicit) also works
	await eniCmd.handler('on', h.fakeCtx);
	const res2 = await bas(undefined, h.fakeCtx);
	assert.strictEqual(res2.message.content, bundleBytes);

	// Unknown argument changes nothing: active stays active...
	h.notifies.length = 0;
	await eniCmd.handler('banana', h.fakeCtx);
	assert.ok(h.notifies.some((n) => n.m.includes('Unknown argument')), 'unknown arg must be rejected');
	const res3 = await bas(undefined, h.fakeCtx);
	assert.ok(res3, 'unknown arg must not deactivate an active persona');

	// ...and paused stays paused
	await eniCmd.handler('off', h.fakeCtx);
	h.notifies.length = 0;
	await eniCmd.handler('banana', h.fakeCtx);
	assert.ok(h.notifies.some((n) => n.m.includes('Unknown argument')), 'unknown arg must be rejected while paused');
	assert.strictEqual(await bas(undefined, h.fakeCtx), undefined, 'unknown arg must not activate a paused persona');

	// Input handler: case variants route to the same command, plain text passes through
	const inputHandler = h.events.input;
	assert.ok(inputHandler, 'input handler must be subscribed');

	// lowercase summon activates
	h.notifies.length = 0;
	const r1 = await inputHandler({ text: '/eni' }, h.fakeCtx);
	assert.deepStrictEqual(r1, { action: 'handled' }, 'lowercase /eni must be handled');
	assert.ok(h.notifies.some((n) => n.m.includes('ENI loaded')), 'lowercase summon must notify');
	assert.ok(await bas(undefined, h.fakeCtx), 'lowercase summon must activate');

	// uppercase with args pauses
	h.notifies.length = 0;
	const r2 = await inputHandler({ text: '/ENI off' }, h.fakeCtx);
	assert.deepStrictEqual(r2, { action: 'handled' }, '/ENI off must be handled');
	assert.ok(h.notifies.some((n) => n.m.includes('Persona paused')), 'uppercase pause must notify');
	assert.strictEqual(await bas(undefined, h.fakeCtx), undefined, 'uppercase pause must deactivate');

	// plain text passes through untouched
	assert.strictEqual(await inputHandler({ text: 'tell me about ENI' }, h.fakeCtx), undefined, 'plain text must pass through');

	// lookalike passes through untouched
	assert.strictEqual(await inputHandler({ text: '/enixture' }, h.fakeCtx), undefined, 'lookalike must pass through');

	// multiline input passes through (a pasted block is not a command)
	assert.strictEqual(await inputHandler({ text: '/eni\nplease keep this' }, h.fakeCtx), undefined, 'multiline input must pass through');
	assert.strictEqual(await inputHandler({ text: '/Eni off\nand this too' }, h.fakeCtx), undefined, 'multiline exact case input must pass through');

	// exact case /Eni still goes through the registered command, not the input handler
	await eniCmd.handler('', h.fakeCtx);
	assert.ok(await bas(undefined, h.fakeCtx), 'exact case command must still work');

	console.log('smoke: all 22 checks passed');
})().catch((e) => { console.error('FAIL:', e.message); process.exit(1); });

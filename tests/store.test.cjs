// createTemplateStore: mtime gated caching on the bundled template, no external reads.
const assert = require('node:assert');
const { loadExtension } = require('./jitiHelper.cjs');

const { createTemplateStore } = loadExtension();

function makeFakeFs() {
	const files = new Map(); // path to { content: Buffer, mtimeMs }
	const brokenReads = new Set(); // paths whose READ throws (stat still works)
	let reads = 0;
	let stats = 0;
	return {
		fs: {
			stat(p) {
				stats++;
				const f = files.get(p);
				return f ? { mtimeMs: f.mtimeMs, size: f.content.length } : null;
			},
			read(p) {
				reads++;
				if (brokenReads.has(p)) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
				const f = files.get(p);
				if (!f) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
				return f.content;
			},
		},
		readCount: () => reads,
		statCount: () => stats,
		set(path, content, mtimeMs) {
			files.set(path, { content: Buffer.from(content), mtimeMs });
		},
		remove(path) {
			files.delete(path);
		},
		// True TOCTOU simulation: stat succeeds, read throws.
		breakRead(path) {
			brokenReads.add(path);
		},
		unbreakRead(path) {
			brokenReads.delete(path);
		},
	};
}

const B = '/ext/eni.md';

// 1. Reads the bundled template with correct content/source/path
{
	const fake = makeFakeFs();
	fake.set(B, 'persona v1', 1000);
	const store = createTemplateStore({ path: B, stat: fake.fs.stat, read: fake.fs.read });
	const t = store.load();
	assert.strictEqual(t.source, 'file');
	assert.strictEqual(t.content, 'persona v1');
	assert.strictEqual(t.path, B);
	assert.strictEqual(t.size, Buffer.byteLength('persona v1'), 'size must reflect raw bytes');
}

// 2. Cache hit: second load does not reread
{
	const fake = makeFakeFs();
	fake.set(B, 'persona v1', 1000);
	const store = createTemplateStore({ path: B, stat: fake.fs.stat, read: fake.fs.read });
	store.load();
	store.load();
	assert.strictEqual(fake.readCount(), 1, 'unchanged bundle must not be reread');
	assert.strictEqual(fake.statCount(), 2, 'cache gate is a stat, not a read');
}

// 3. mtime change triggers a reread (live edit of the bundle)
{
	const fake = makeFakeFs();
	fake.set(B, 'persona v1', 1000);
	const store = createTemplateStore({ path: B, stat: fake.fs.stat, read: fake.fs.read });
	assert.strictEqual(store.load().content, 'persona v1');
	fake.set(B, 'persona v2 ⚡', 2000);
	const t = store.load();
	assert.strictEqual(t.content, 'persona v2 ⚡');
	assert.strictEqual(t.size, Buffer.byteLength('persona v2 ⚡', 'utf8'), 'size must be bytes, not chars');
	assert.strictEqual(fake.readCount(), 2, 'mtime change must trigger a reread');
}

// 4. size change with same mtime triggers a reread (size is part of the key)
{
	const fake = makeFakeFs();
	fake.set(B, 'persona v1', 1000);
	const store = createTemplateStore({ path: B, stat: fake.fs.stat, read: fake.fs.read });
	store.load();
	fake.set(B, 'persona v1 longer', 1000);
	assert.strictEqual(store.load().content, 'persona v1 longer');
}

// 5. Bundle deleted: placeholder, never throws. Returns: file again
{
	const fake = makeFakeFs();
	fake.set(B, 'persona v1', 1000);
	const store = createTemplateStore({ path: B, stat: fake.fs.stat, read: fake.fs.read });
	fake.remove(B);
	const t1 = store.load();
	assert.strictEqual(t1.source, 'missing');
	assert.ok(t1.content.includes('unavailable'), 'placeholder must say the template is unavailable');
	fake.set(B, 'persona back', 3000);
	const t2 = store.load();
	assert.strictEqual(t2.source, 'file');
	assert.strictEqual(t2.content, 'persona back');
}

// 6. True TOCTOU: stat sees the file, read throws. Placeholder, no throw. Heals after.
{
	const fake = makeFakeFs();
	fake.set(B, 'persona v1', 1000);
	const store = createTemplateStore({ path: B, stat: fake.fs.stat, read: fake.fs.read });
	fake.breakRead(B);
	const t = store.load();
	assert.strictEqual(t.source, 'missing');
	fake.unbreakRead(B);
	fake.set(B, 'persona v2', 1000);
	const t2 = store.load();
	assert.strictEqual(t2.source, 'file');
	assert.strictEqual(t2.content, 'persona v2');
}

// 7. Empty bundle loads cleanly as empty content (the command layer warns)
{
	const fake = makeFakeFs();
	fake.set(B, '', 1000);
	const store = createTemplateStore({ path: B, stat: fake.fs.stat, read: fake.fs.read });
	const t = store.load();
	assert.strictEqual(t.source, 'file');
	assert.strictEqual(t.content, '');
}

// 8. Bundle never existed: placeholder, no throw, repeated loads are stable
{
	const fake = makeFakeFs();
	const store = createTemplateStore({ path: B, stat: fake.fs.stat, read: fake.fs.read });
	const t1 = store.load();
	const t2 = store.load();
	assert.strictEqual(t1.source, 'missing');
	assert.strictEqual(t2.source, 'missing');
}

console.log('store: all 8 checks passed');

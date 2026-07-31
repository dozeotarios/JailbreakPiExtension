// decodeTemplate: UTF8, UTF8 BOM, UTF16LE, UTF16BE handling.
const assert = require('node:assert');
const { loadExtension } = require('./jitiHelper.cjs');

const { decodeTemplate } = loadExtension();

// UTF8 plain
assert.strictEqual(decodeTemplate(Buffer.from('hello ⚡', 'utf8')), 'hello ⚡');

// UTF8 with BOM
assert.strictEqual(
	decodeTemplate(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('hola', 'utf8')])),
	'hola',
);

// UTF16LE with BOM (old Notepad default on Windows)
const leText = 'ENI persona is here.';
const leBuf = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(leText, 'utf16le')]);
assert.strictEqual(decodeTemplate(leBuf), leText);

// UTF16BE with BOM
const beText = 'Bundled fallback works.';
const beBuf = Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from(beText, 'utf16le').swap16()]);
assert.strictEqual(decodeTemplate(beBuf), beText);

// Empty buffer
assert.strictEqual(decodeTemplate(Buffer.alloc(0)), '');

// UTF32LE BOM must NOT be misinterpreted as UTF16
const utf32 = Buffer.from([0xff, 0xfe, 0x00, 0x00, 0x41, 0x00, 0x00, 0x00]);
assert.notStrictEqual(decodeTemplate(utf32), 'A', 'UTF32LE must not decode as UTF16');

// NUL laden UTF16 WITHOUT BOM (garbage in, garbage out. Not our job to fix)
const noBom = Buffer.from('x', 'utf16le');
assert.strictEqual(decodeTemplate(noBom), 'x\u0000');

console.log('decodeTemplate: all 7 checks passed');

// Shared helper: load the extension under jiti (pi's actual TS loader).
// Portable: resolves paths relative to this file, and finds jiti via npm
// install (devDependency) with a fallback to a pi installation on Windows.
const path = require('node:path');

const EXT_PATH = path.join(__dirname, '..', 'index.ts');

function createJitiLoader() {
	try {
		// Works after `npm install` in the repo (jiti is a devDependency).
		return require('jiti');
	} catch {
		// Fallback: jiti bundled inside a pi installation on this machine.
		const piJiti = 'C:/Users/OTIF/AppData/Roaming/npm/node_modules/@earendil-works/pi-coding-agent/node_modules/jiti';
		try {
			return require(piJiti);
		} catch {
			throw new Error('jiti not found. Run `npm install` in the package root first.');
		}
	}
}

function loadExtension() {
	const { createJiti } = createJitiLoader();
	const jiti = createJiti(__filename, { interopDefault: true });
	return jiti(EXT_PATH);
}

module.exports = { loadExtension, EXT_PATH };

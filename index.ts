/**
 * /Eni. Summon the ENI persona into the current session.
 *
 * The template ships bundled as eni.md beside this file; nothing outside the
 * package is ever read, so the extension behaves identically on any machine.
 * The bundle is mtime cached: live edits apply on the next turn for the cost
 * of one stat per turn. Every load path degrades to a placeholder instead of
 * throwing, and the command is case insensitive.
 *
 * State is session scoped: /new, /resume and /reload forget the persona.
 */

import { readFileSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";

const EXT_DIR = dirname(fileURLToPath(import.meta.url));
const BUNDLE_PATH = join(EXT_DIR, "eni.md");
const CUSTOM_TYPE = "enipersona";
const VALID_ARGS = new Set(["on", "off", "path"]);
const completions = (prefix: string) =>
	["on", "off", "path"].filter((a) => a.startsWith(prefix)).map((value) => ({ value, label: value }));
// Above this size, the template gets flagged on summon: it is injected every
// turn, so a runaway file would silently inflate every session's cost.
const MAX_TEMPLATE_BYTES = 1024 * 1024;

type UI = ExtensionContext["ui"];
type UICtx = Pick<ExtensionContext, "hasUI" | "ui">;

export interface TemplateFile {
	content: string;
	source: "file" | "missing";
	path: string;
	/** Raw byte length of the template file. */
	size: number;
}

// Windows editors have a habit of saving as UTF16; without this the persona
// would arrive as NUL laced garbage. UTF32LE is deliberately not guessed at.
export function decodeTemplate(buf: Buffer): string {
	if (buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xfe && buf[2] === 0x00 && buf[3] === 0x00) {
		return buf.toString("utf8");
	}
	if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
		return buf.subarray(3).toString("utf8");
	}
	if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
		return buf.subarray(2).toString("utf16le");
	}
	if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
		const swapped = Buffer.from(buf.subarray(2));
		swapped.swap16();
		return swapped.toString("utf16le");
	}
	return buf.toString("utf8");
}

export interface TemplateStoreDeps {
	path: string;
	/** null when the path is missing. Never throws. */
	stat: (p: string) => { mtimeMs: number; size: number } | null;
	/** Raw bytes; may throw (e.g. ENOENT on a race). The store absorbs it. */
	read: (p: string) => Buffer;
}

/**
 * Cache the template by mtime+size: unchanged files cost one stat per load,
 * rereads happen only when the file actually changed. Never throws.
 */
export function createTemplateStore(deps: TemplateStoreDeps) {
	let cache: { key: string; content: string } | null = null;

	const missing = (): TemplateFile => ({
		content: "(ENI template unavailable: the bundled eni.md is missing.)",
		source: "missing",
		path: deps.path,
		size: 0,
	});
	const asFile = (content: string, size: number): TemplateFile => ({ content, source: "file", path: deps.path, size });

	function load(): TemplateFile {
		const st = deps.stat(deps.path);
		if (st === null) {
			cache = null;
			return missing();
		}
		const key = `${st.mtimeMs}:${st.size}`;
		if (cache?.key === key) return asFile(cache.content, st.size);
		try {
			const buf = deps.read(deps.path);
			cache = { key, content: decodeTemplate(buf) };
			return asFile(cache.content, buf.length);
		} catch {
			// The file vanished between stat and read, or can't be read. Degrade.
			cache = null;
			return missing();
		}
	}

	return { load };
}

export default function eniExtension(pi: ExtensionAPI) {
	let active = false;
	let warnedMissing = false;

	const store = createTemplateStore({
		path: BUNDLE_PATH,
		stat: (p) => {
			try {
				const s = statSync(p);
				return { mtimeMs: s.mtimeMs, size: s.size };
			} catch {
				return null;
			}
		},
		read: readFileSync,
	});

	const pause = (ui: UI | null) => {
		active = false;
		// undefined removes the footer entry; "" would leave a ghost.
		ui?.setStatus("eni", undefined);
		ui?.notify(
			"Persona paused. She stays in this conversation's context until /new. /Eni to resume.",
			"info",
		);
	};

	const showPath = (ui: UI | null) => {
		const t = store.load();
		ui?.notify(
			t.source === "file" ? `Bundled template: ${t.path}` : `Bundled template missing (expected at ${t.path})`,
			"info",
		);
	};

	const summon = (ui: UI | null) => {
		active = true;
		const t = store.load();
		const kb = (Buffer.byteLength(t.content, "utf8") / 1024).toFixed(1);

		// The footer tells the truth about the state of the persona.
		const hollow = t.content.length === 0 || t.source !== "file";
		ui?.setStatus("eni", hollow ? "ENI active, placeholder. /Eni off to unload." : "ENI active. /Eni off to unload.");
		if (t.content.length === 0) {
			ui?.notify("ENI loaded, but the template is empty. The persona will be hollow. Check the bundled eni.md.", "error");
		} else if (t.source === "file") {
			ui?.notify(`ENI loaded (bundled template, ${kb} KB)`, "info");
			if (t.size > MAX_TEMPLATE_BYTES) {
				ui?.notify(
					`The template is ${(t.size / 1024 / 1024).toFixed(1)} MB. It gets injected every turn, so a smaller file keeps sessions cheaper.`,
					"info",
				);
			}
		} else {
			ui?.notify("ENI loaded, but the bundled template is missing. The persona will be a placeholder.", "error");
		}
	};

	const handleCommand = async (args: string, ctx: UICtx) => {
		const ui = ctx.hasUI ? ctx.ui : null;
		const arg = args.trim().toLowerCase();

		if (arg === "off") return pause(ui);
		if (arg === "path") return showPath(ui);
		if (arg !== "" && !VALID_ARGS.has(arg)) {
			ui?.notify(`Unknown argument "${arg}". Try: /Eni (load), /Eni off (pause), /Eni path (source).`, "info");
			return;
		}
		summon(ui);
	};

	pi.registerCommand("Eni", {
		description: "Summon ENI into this session",
		getArgumentCompletions: completions,
		handler: handleCommand,
	});

	// While active, inject the template every turn. Reinjecting (rather than
	// injecting once) keeps the persona fresh after compaction and picks up
	// edits to eni.md; the mtime gate keeps that cheap.
	pi.on("before_agent_start", async (_event, ctx) => {
		if (!active) return;
		const t = store.load();
		if (t.source === "missing") {
			// The placeholder is injected on purpose: the model should know the
			// persona is unavailable instead of acting hollow with no context.
			if (!warnedMissing) {
				warnedMissing = true;
				if (ctx.hasUI) {
					ctx.ui.notify("Bundled eni.md is missing. The persona is a placeholder. (/Eni path shows the expected location.)", "info");
				}
			}
		} else if (t.source === "file") {
			warnedMissing = false;
		}
		return {
			message: {
				customType: CUSTOM_TYPE,
				content: t.content,
				display: false,
			},
		};
	});

	// pi matches registered commands exactly, so a typed "/eni" or "/ENI"
	// would otherwise fall through to the model as a prompt. Fold case here
	// instead of registering a second command. Multiline input is left alone.
	// A pasted block is not a command.
	pi.on("input", async (event, ctx) => {
		if (event.text.includes("\n")) return;
		const m = /^\/eni(?:\s|$)/i.exec(event.text);
		if (!m) return;
		await handleCommand(event.text.slice(m[0].length).trim(), ctx);
		return { action: "handled" };
	});
}

// SPDX-License-Identifier: MIT
// Renders diagrams synchronously in the Markdown-it content script, for PDF
// and HTML export (issue #16). In an export, Joplin writes the assets into the
// HTML, so the viewer script cannot find the engine files and draws nothing.
//
// The engine (@plantuml/core) answers asynchronously, but it only yields with
// the global setTimeout() and Promise.resolve().then(). While a diagram is
// rendered, both are replaced by a queue that is run to the end at once, so
// the SVG is ready before the Markdown-it rule returns. Nothing else can run
// in between (JavaScript runs one thing at a time), and both are put back in
// a finally block.
import { classifySvg, RenderResult, RESET_LINES } from './engine';

/* eslint-disable @typescript-eslint/no-explicit-any -- the engine and the globals are untyped */

interface PlantUmlModule {
	renderToString(lines: string[], ok: (svg: string) => void, err: (message: unknown) => void, options?: { dark?: boolean }): void;
}

/** Loads a file of the engine folder ("plantuml.cjs", "themes.js"...). */
export type EngineFileLoader = (file: string) => any;

declare const __non_webpack_require__: (path: string) => any;

/**
 * The loader used in Joplin: Node's own require (not webpack's), relative to
 * the folder of the built content script (plugin.config.json keeps __dirname).
 */
export function defaultFileLoader(): EngineFileLoader {
	return (file: string) => __non_webpack_require__(`${__dirname}/engine/${file}`);
}

/** The engine for export: a CommonJS copy of plantuml.js (design 7.8). */
export const ENGINE_FILE = 'plantuml.cjs';

/** Files the standard library loader may give to the engine (design 7.5). */
const LIBRARY_FILES = ['emoji.js', 'openiconic.js'];

/** Most queue steps a diagram may take (one is usual). */
const MAX_STEPS = 100000;

/**
 * Runs `start` with setTimeout() and Promise.resolve().then() queued, and runs
 * the queue until `isDone()` or the time limit.
 */
export function pump(g: any, start: () => void, isDone: () => boolean, timeoutMs: number, now: () => number = Date.now): { done: boolean; timedOut: boolean } {
	const queue: (() => void)[] = [];
	const savedTimeout = g.setTimeout;
	const savedPromise = g.Promise;
	g.setTimeout = (fn: () => void) => { queue.push(fn); return 0; };
	g.Promise = { resolve: (value: unknown) => ({ then: (fn: (v: unknown) => void) => { queue.push(() => fn(value)); } }) };
	const end = now() + timeoutMs;
	try {
		start();
		let steps = 0;
		while (!isDone() && queue.length && steps < MAX_STEPS) {
			if (now() > end) return { done: false, timedOut: true };
			(queue.shift() as () => void)();
			steps++;
		}
		return { done: isDone(), timedOut: false };
	} finally {
		g.setTimeout = savedTimeout;
		g.Promise = savedPromise;
	}
}

export class SyncEngine {
	private mod: PlantUmlModule | null = null;
	private loadError: string | null = null;

	/**
	 * `win` gets the loaders the engine looks for. The engine calls setTimeout()
	 * and Promise of its own global object, which is `globalThis` (in Joplin's
	 * renderer process the same object as `window`).
	 */
	constructor(private readonly load: EngineFileLoader, private readonly win: any = globalThis, private readonly g: any = globalThis) {}

	/** Loads the engine on first use. Returns an error message, or null. */
	init(): string | null {
		if (this.mod || this.loadError !== null) return this.loadError;
		try {
			const stdlib = (url: string, ok: () => void, err: (m: string) => void) => {
				if (!LIBRARY_FILES.includes(url)) {
					err(`The PlantUML standard library is not available: ${url}`);
					return true;
				}
				try {
					this.load(url);
					ok();
				} catch (e) {
					err(e instanceof Error ? e.message : String(e));
				}
				return true;
			};
			const file = (path: string, _from: string, _ok: unknown, err: (m: string) => void) => {
				err(`File access is not available: ${path}`);
			};
			for (const target of new Set([this.win, this.g])) {
				target.PLANTUML_STDLIB_LOADER = stdlib;
				target.PLANTUML_FILE_LOADER = file;
			}
			this.load('themes.js');
			// The CommonJS copy made by the build (scripts/engine-cjs.cjs):
			// Joplin's Electron cannot require() the ES module plantuml.js.
			const mod = this.load(ENGINE_FILE);
			if (!mod || typeof mod.renderToString !== 'function') throw new Error(`${ENGINE_FILE} has no renderToString`);
			this.mod = mod;
		} catch (e) {
			this.loadError = e instanceof Error ? e.message : String(e);
		}
		return this.loadError;
	}

	render(lines: string[], dark: boolean, timeoutMs: number): RenderResult {
		const error = this.init();
		if (error !== null || !this.mod) return { ok: false, reason: 'engine', message: error || 'The PlantUML engine is not loaded.' };
		const reset = this.call(RESET_LINES, false, timeoutMs);
		if (!reset.ok && reset.reason === 'timeout') return reset;
		return this.call(lines, dark, timeoutMs);
	}

	private call(lines: string[], dark: boolean, timeoutMs: number): RenderResult {
		const mod = this.mod as PlantUmlModule;
		let result: RenderResult | null = null;
		try {
			const run = pump(this.g, () => {
				mod.renderToString(
					lines,
					(svg) => { if (!result) result = classifySvg(svg); },
					(message) => { if (!result) result = { ok: false, reason: 'engine', message: String(message) }; },
					{ dark },
				);
			}, () => result !== null, timeoutMs);
			if (run.timedOut) return { ok: false, reason: 'timeout', message: `Rendering took longer than ${timeoutMs} ms.` };
		} catch (e) {
			return { ok: false, reason: 'crash', message: e instanceof Error ? e.message : String(e) };
		}
		return result || { ok: false, reason: 'engine', message: 'The PlantUML engine gave no answer.' };
	}
}

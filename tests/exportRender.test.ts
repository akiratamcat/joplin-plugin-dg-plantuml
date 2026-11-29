// SPDX-License-Identifier: MIT
// Synchronous rendering for PDF and HTML export (issue #16).
import { pump, SyncEngine } from '../src/contentScript/exportRender';

/* eslint-disable @typescript-eslint/no-explicit-any -- fake globals */

const SVG = '<svg xmlns="http://www.w3.org/2000/svg"><text>ok</text></svg>';

/** A global object with its own setTimeout and Promise, like the engine's. */
function fakeGlobal(): any {
	return { setTimeout: () => { throw new Error('real setTimeout used'); }, Promise: { tag: 'real' } };
}

/** A fake engine that answers the way @plantuml/core does: after a timer and a promise. */
function fakeModule(g: any, answer: (lines: string[], ok: (svg: string) => void, err: (m: unknown) => void) => void) {
	return {
		renderToString(lines: string[], ok: (svg: string) => void, err: (m: unknown) => void) {
			g.setTimeout(() => {
				g.Promise.resolve(null).then(() => answer(lines, ok, err));
			}, 0);
		},
	};
}

describe('pump', () => {
	test('runs the queued timers and promises at once, and puts the globals back', () => {
		const g = fakeGlobal();
		const saved = { setTimeout: g.setTimeout, Promise: g.Promise };
		const order: string[] = [];
		let done = false;
		const run = pump(g, () => {
			g.setTimeout(() => {
				order.push('timer');
				g.Promise.resolve(1).then((v: number) => { order.push(`promise ${v}`); done = true; });
			}, 100);
		}, () => done, 1000);
		expect(run).toEqual({ done: true, timedOut: false });
		expect(order).toEqual(['timer', 'promise 1']);
		expect(g.setTimeout).toBe(saved.setTimeout);
		expect(g.Promise).toBe(saved.Promise);
	});

	test('puts the globals back when the work throws', () => {
		const g = fakeGlobal();
		const saved = g.setTimeout;
		expect(() => pump(g, () => { throw new Error('boom'); }, () => false, 1000)).toThrow('boom');
		expect(g.setTimeout).toBe(saved);
		expect(g.Promise.tag).toBe('real');
	});

	test('stops at the time limit', () => {
		const g = fakeGlobal();
		let t = 0;
		const forever = () => g.setTimeout(forever, 0);
		const run = pump(g, forever, () => false, 50, () => (t += 10));
		expect(run).toEqual({ done: false, timedOut: true });
		expect(g.Promise.tag).toBe('real');
	});

	test('nothing queued and not done: not done, not timed out', () => {
		expect(pump(fakeGlobal(), () => undefined, () => false, 1000)).toEqual({ done: false, timedOut: false });
	});
});

describe('SyncEngine', () => {
	function engineWith(answer: Parameters<typeof fakeModule>[1], extraFiles: Record<string, () => void> = {}) {
		const g = fakeGlobal();
		const win: any = {};
		const loaded: string[] = [];
		const calls: string[][] = [];
		const mod = fakeModule(g, (lines, ok, err) => { calls.push(lines); answer(lines, ok, err); });
		const load = (file: string) => {
			loaded.push(file);
			if (file === 'plantuml.cjs') return mod;
			if (file === 'themes.js') return {};
			if (extraFiles[file]) return extraFiles[file]();
			throw new Error(`no file ${file}`);
		};
		return { engine: new SyncEngine(load, win, g), g, win, loaded, calls };
	}

	test('returns the SVG synchronously, after the reset diagram', () => {
		const { engine, loaded, calls } = engineWith((_l, ok) => ok(SVG));
		expect(engine.init()).toBeNull();
		expect(loaded).toEqual(['themes.js', 'plantuml.cjs']);
		expect(engine.render(['@startuml', 'A -> B', '@enduml'], false, 1000)).toEqual({ ok: true, svg: SVG });
		expect(calls).toEqual([['@startuml', 'participant Reset', '@enduml'], ['@startuml', 'A -> B', '@enduml']]);
	});

	test('an engine error and a crash', () => {
		expect(engineWith((_l, _ok, err) => err('bad')).engine.render(['x'], false, 1000)).toEqual({ ok: false, reason: 'engine', message: 'bad' });
		const crash = engineWith(() => { throw new Error('crashed'); }).engine.render(['x'], false, 1000);
		expect(crash).toEqual({ ok: false, reason: 'crash', message: 'crashed' });
	});

	test('no answer at all', () => {
		expect(engineWith(() => undefined).engine.render(['x'], false, 1000)).toEqual({ ok: false, reason: 'engine', message: 'The PlantUML engine gave no answer.' });
	});

	test('a load error is kept and returned', () => {
		const engine = new SyncEngine(() => { throw new Error('cannot require'); }, {}, fakeGlobal());
		expect(engine.init()).toBe('cannot require');
		expect(engine.init()).toBe('cannot require');
		expect(engine.render(['x'], false, 1000)).toEqual({ ok: false, reason: 'engine', message: 'cannot require' });
	});

	test('the loaders: bundled library files load synchronously, nothing else does', () => {
		let emoji = 0;
		const { engine, g, win } = engineWith((_l, ok) => ok(SVG), { 'emoji.js': () => { emoji++; } });
		engine.init();
		expect(win.PLANTUML_STDLIB_LOADER).toBe(g.PLANTUML_STDLIB_LOADER);
		const results: string[] = [];
		win.PLANTUML_STDLIB_LOADER('emoji.js', () => results.push('ok'), (m: string) => results.push(`err ${m}`));
		win.PLANTUML_STDLIB_LOADER('C4/C4_Container.puml', () => results.push('ok'), (m: string) => results.push(`err ${m}`));
		win.PLANTUML_STDLIB_LOADER('openiconic.js', () => results.push('ok'), (m: string) => results.push(`err ${m}`));
		win.PLANTUML_FILE_LOADER('common.puml', '', () => results.push('ok'), (m: string) => results.push(`err ${m}`));
		expect(emoji).toBe(1);
		expect(results).toEqual([
			'ok',
			'err The PlantUML standard library is not available: C4/C4_Container.puml',
			'err no file openiconic.js',
			'err File access is not available: common.puml',
		]);
	});
});

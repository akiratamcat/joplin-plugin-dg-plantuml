/**
 * @jest-environment jsdom
 */
// SPDX-License-Identifier: MIT
// HTML of PlantUML blocks in PDF and HTML export (issue #16).
import { clearExportCache, ExportEngine, isExporting, renderExportBlock, settingValues, translatorFor } from '../src/contentScript/exportBlock';
import { RenderResult } from '../src/contentScript/engine';
import { KEYS } from '../src/settings';
import MarkdownIt from 'markdown-it';
import contentScript from '../src/contentScript/markdownItPlugin';

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="50"><text>Alice</text></svg>';

/** A fake engine that records the lines it gets. */
function fakeEngine(result: RenderResult | ((lines: string[]) => RenderResult), loadError: string | null = null) {
	const calls: { lines: string[]; dark: boolean }[] = [];
	const engine: ExportEngine = {
		init: () => loadError,
		render: (lines, dark) => {
			calls.push({ lines, dark });
			return typeof result === 'function' ? result(lines) : result;
		},
	};
	return { engine, calls };
}

function options(settings: Record<string, unknown> = {}) {
	return { plainResourceRendering: false, theme: { noteViewerFontSize: 15 }, settingValue: (key: string) => settings[key] };
}

const token = (content: string, info = 'plantuml') => ({ info, markup: '```', content: `${content}\n` });

beforeEach(() => clearExportCache());

describe('export detection and settings', () => {
	test('isExporting: plainResourceRendering is only in the options of an export', () => {
		expect(isExporting({ plainResourceRendering: false })).toBe(true);
		expect(isExporting({ whiteBackgroundNoteRendering: false })).toBe(false);
		expect(isExporting(null)).toBe(false);
		expect(isExporting(undefined)).toBe(false);
	});

	test('settingValues reads every key; a throwing settingValue gives the defaults', () => {
		const values = settingValues(options({ [KEYS.themeMode]: 'dark' }));
		expect(Object.keys(values).sort()).toEqual(Object.values(KEYS).sort());
		expect(values[KEYS.themeMode]).toBe('dark');
		expect(settingValues({ settingValue: () => { throw new Error('x'); } })).toEqual({});
		expect(settingValues(null)).toEqual({});
	});

	test('translatorFor uses the copied display language, English otherwise', () => {
		expect(translatorFor(options({ [KEYS.locale]: 'ja' }))._('PlantUML error')).toBe('PlantUML のエラー');
		expect(translatorFor(options({ [KEYS.locale]: 'xx' }))._('PlantUML error')).toBe('PlantUML error');
		expect(translatorFor(null).locale).toBe('en');
	});
});

describe('renderExportBlock', () => {
	test('a diagram: the SVG in a static block, the source kept for the editor', () => {
		const { engine, calls } = fakeEngine({ ok: true, svg: SVG });
		const html = renderExportBlock(token('Alice -> Bob : <hi> & "x"'), options(), engine, window);
		expect(html).toMatch(/^<div class="joplin-editable joplin-plantuml" data-plantuml-static="1">/);
		expect(html).toContain('<pre class="joplin-source" data-joplin-language="plantuml" data-joplin-source-open="```plantuml&#10;" data-joplin-source-close="&#10;```">');
		expect(html).toContain('Alice -&gt; Bob : &lt;hi&gt; &amp; &quot;x&quot;</pre>');
		expect(html).toContain('<div class="joplin-plantuml-output" data-plantuml-state="done"><svg');
		expect(html).toContain('<text>Alice</text>');
		// Light style (the engine's dark option is off), Smetana and the note font size.
		expect(calls).toHaveLength(1);
		expect(calls[0].dark).toBe(false);
		expect(calls[0].lines).toContain('!pragma layout smetana');
		expect(calls[0].lines).toContain('skinparam defaultFontSize 15');
	});

	test('the SVG is sanitised', () => {
		const { engine } = fakeEngine({ ok: true, svg: '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script><rect onclick="x()" fill="url(https://example.com/a.png)"/></svg>' });
		const html = renderExportBlock(token('A -> B'), options(), engine, window);
		expect(html).not.toMatch(/script|onclick|example\.com/);
	});

	test('a syntax error: an error box with the line the user wrote, translated', () => {
		// The engine counts the added @startuml and preamble lines; the box shows the user's line.
		const { engine } = fakeEngine((lines) => ({ ok: false, reason: 'syntax', message: 'Syntax Error?', line: lines.indexOf('this is bad') + 1 }));
		const html = renderExportBlock(token('A -> B\nthis is bad'), options({ [KEYS.locale]: 'ja' }), engine, window);
		expect(html).toContain('<div class="joplin-plantuml-error" role="alert"><div class="joplin-plantuml-error-title">PlantUML のエラー</div>');
		expect(html).toContain('<div class="joplin-plantuml-error-message">2 行目: Syntax Error?</div>');
		expect(html).not.toContain('<svg');
	});

	test('timeout, crash and engine errors', () => {
		const timeout = renderExportBlock(token('a'), options({ [KEYS.renderTimeoutMs]: 3000 }), fakeEngine({ ok: false, reason: 'timeout', message: '' }).engine, window);
		expect(timeout).toContain('Rendering timed out.');
		expect(timeout).toContain('Rendering took longer than 3000 ms.');
		expect(renderExportBlock(token('b'), options(), fakeEngine({ ok: false, reason: 'crash', message: 'NPE' }).engine, window)).toContain('The PlantUML engine crashed.');
		expect(renderExportBlock(token('c'), options(), fakeEngine({ ok: false, reason: 'engine', message: '<b>' }).engine, window)).toContain('&lt;b&gt;');
	});

	test('the engine cannot be loaded: an error box, details in the console', () => {
		const spy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
		const { engine, calls } = fakeEngine({ ok: true, svg: SVG }, 'Cannot find module');
		const html = renderExportBlock(token('A -> B'), options(), engine, window);
		expect(html).toContain('Could not load the PlantUML engine.');
		expect(calls).toHaveLength(0);
		expect(spy.mock.calls[0].join(' ')).toContain('Cannot find module');
		spy.mockRestore();
	});

	test('too large: not rendered', () => {
		const { engine, calls } = fakeEngine({ ok: true, svg: SVG });
		const html = renderExportBlock(token('x'.repeat(2000)), options({ [KEYS.maxSourceLength]: 1000 }), engine, window);
		expect(html).toContain('The diagram is too large.');
		expect(html).toContain('The source has 2000 characters. The limit is 1000.');
		expect(calls).toHaveLength(0);
	});

	test('block options: theme=dark gets the dark style and a backdrop, align=left', () => {
		const { engine, calls } = fakeEngine({ ok: true, svg: SVG });
		const html = renderExportBlock(token('A -> B', 'plantuml theme=dark align=left'), options(), engine, window);
		expect(html).toMatch(/^<div class="joplin-editable joplin-plantuml joplin-plantuml-align-left joplin-plantuml-backdrop-dark"/);
		expect(calls[0].dark).toBe(true);
	});

	test('the setting "dark theme" is used; "auto" gives the light style on paper', () => {
		const dark = fakeEngine({ ok: true, svg: SVG });
		renderExportBlock(token('A -> B'), options({ [KEYS.themeMode]: 'dark' }), dark.engine, window);
		expect(dark.calls[0].dark).toBe(true);
		const auto = fakeEngine({ ok: true, svg: SVG });
		renderExportBlock(token('A -> B'), options({ [KEYS.themeMode]: 'auto' }), auto.engine, window);
		expect(auto.calls[0].dark).toBe(false);
	});

	test('the same block again comes from the cache; other settings render again', () => {
		const { engine, calls } = fakeEngine({ ok: true, svg: SVG });
		const first = renderExportBlock(token('A -> B'), options(), engine, window);
		expect(renderExportBlock(token('A -> B'), options(), engine, window)).toBe(first);
		expect(calls).toHaveLength(1);
		renderExportBlock(token('A -> B'), options({ [KEYS.fontFamily]: 'Noto Sans' }), engine, window);
		expect(calls).toHaveLength(2);
	});
});

describe('markdownItPlugin in an export', () => {
	test('PlantUML fences go to the export rendering; other fences stay', () => {
		// In Jest there is no Node require for the engine files: the block shows the load error.
		const spy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
		const md = new MarkdownIt();
		contentScript(null).plugin(md, options() as never);
		const html = md.render('```plantuml\nA -> B\n```\n\n```json\n{}\n```\n');
		expect(html).toMatch(/^<div class="joplin-editable joplin-plantuml" data-plantuml-static="1">/);
		expect(html).toContain('Could not load the PlantUML engine.');
		expect(html).toContain('<code class="language-json">');
		spy.mockRestore();
	});
});

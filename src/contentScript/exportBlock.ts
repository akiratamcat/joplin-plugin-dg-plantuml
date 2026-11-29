// SPDX-License-Identifier: MIT
// HTML of a PlantUML block in a PDF or HTML export (issue #16): the diagram
// is rendered in the Markdown-it content script (exportRender.ts) and put
// into the HTML as an SVG. The viewer script leaves such blocks alone
// (data-plantuml-static).
import { buildViewerConfig, KEYS } from '../settings';
import { parseInfo } from '../shared/fence';
import { Catalog, Translator } from '../i18n/gettext';
import catalogs from '../i18n/catalog/catalogs.json';
import { cacheKey, LruCache } from './cache';
import { ENGINE_VERSION } from './engine';
import { escapeHtml } from './htmlEscape';
import { prepareSource, toUserLine } from './preamble';
import { sanitizeSvg } from './sanitize';
import { RenderResult } from './engine';

export interface ExportOptions {
	settingValue?: (key: string) => unknown;
	theme?: { noteViewerFontSize?: unknown };
	plainResourceRendering?: unknown;
}

/** True when Joplin renders the note for a PDF or HTML export (dg-echarts lessons 1.3). */
export function isExporting(options: unknown): boolean {
	return !!options && typeof options === 'object' && 'plainResourceRendering' in (options as object);
}

/** The plugin's settings, read through settingValue. */
export function settingValues(options: ExportOptions | null | undefined): Record<string, unknown> {
	const values: Record<string, unknown> = {};
	if (!options || typeof options.settingValue !== 'function') return values;
	for (const key of Object.values(KEYS)) {
		try {
			values[key] = options.settingValue(key);
		} catch {
			// Unknown or unreadable setting: the default is used.
		}
	}
	return values;
}

/** Translator for the display language the main script copied into the settings. */
export function translatorFor(options: ExportOptions | null | undefined): Translator {
	let locale = 'en';
	try {
		const value = options && typeof options.settingValue === 'function' ? options.settingValue(KEYS.locale) : '';
		if (typeof value === 'string' && value) locale = value;
	} catch {
		// The default language is used.
	}
	const catalog = (catalogs as Record<string, Catalog>)[locale];
	return new Translator(catalog ? locale : 'en', catalog || null);
}

/** The engine as used here (SyncEngine in exportRender.ts; a fake in the tests). */
export interface ExportEngine {
	/** Loads the engine on first use. Returns an error message, or null. */
	init(): string | null;
	render(lines: string[], dark: boolean, timeoutMs: number): RenderResult;
}

/** Outputs already rendered for an export (an export renders every block again). */
const cache = new LruCache<string>(50);

/** Empties the cache (tests). */
export function clearExportCache(): void {
	cache.clear();
}

interface FenceToken {
	info: string;
	markup: string;
	content: string;
}

function sourceAttributes(token: FenceToken, info: string): string {
	return ` data-joplin-language="${escapeHtml(info)}"`
		+ ` data-joplin-source-open="${escapeHtml(token.markup + info)}&#10;"`
		+ ` data-joplin-source-close="&#10;${escapeHtml(token.markup)}"`;
}

function errorHtml(title: string, message: string): string {
	return '<div class="joplin-plantuml-error" role="alert">'
		+ `<div class="joplin-plantuml-error-title">${escapeHtml(title)}</div>`
		+ (message ? `<div class="joplin-plantuml-error-message">${escapeHtml(message)}</div>` : '')
		+ '</div>';
}

function outputFor(result: RenderResult, userLine: (line: number) => number | null, t: Translator, timeoutMs: number, win: Window): string {
	if (result.ok) return sanitizeSvg(result.svg, win);
	switch (result.reason) {
	case 'syntax': {
		const line = result.line === undefined ? null : userLine(result.line);
		return errorHtml(t._('PlantUML error'), line !== null ? t._('Line {line}: {message}', { line, message: result.message }) : result.message);
	}
	case 'timeout':
		return errorHtml(t._('Rendering timed out.'), t._('Rendering took longer than {ms} ms.', { ms: timeoutMs }));
	case 'crash':
		return errorHtml(t._('The PlantUML engine crashed.'), result.message);
	default:
		return errorHtml(t._('PlantUML error'), result.message);
	}
}

/** HTML of one block for an export. */
export function renderExportBlock(token: FenceToken, options: ExportOptions, engine: ExportEngine, win: Window): string {
	const info = (token.info || '').trim();
	const source = token.content.replace(/\n$/, '');
	const config = buildViewerConfig(settingValues(options));
	const t = translatorFor(options);
	const block = parseInfo(info).options;
	// Exports are printed on white paper: Joplin always passes the light appearance.
	const theme = block.theme || (config.themeMode === 'dark' ? 'dark' : 'light');
	const preset = theme === 'none' ? { lines: [], engineDark: false, theme: undefined } : config.presets[theme];
	const noteFont = options.theme && typeof options.theme.noteViewerFontSize === 'number' ? options.theme.noteViewerFontSize : 0;
	const classes = ['joplin-editable', 'joplin-plantuml'];
	if (block.align === 'left' || block.align === 'right') classes.push(`joplin-plantuml-align-${block.align}`);
	if (theme === 'dark') classes.push('joplin-plantuml-backdrop-dark');

	let output: string;
	if (source.length > config.maxSourceLength) {
		output = errorHtml(t._('The diagram is too large.'), t.ngettext(
			'The source has {count} character. The limit is {limit}.',
			'The source has {count} characters. The limit is {limit}.',
			source.length,
			{ limit: config.maxSourceLength },
		));
	} else {
		const prepared = prepareSource(source, {
			presetLines: preset.lines,
			presetTheme: preset.theme,
			transparentBackground: config.transparentBackground,
			fontFamily: config.fontFamily,
			fontSizePx: config.matchNoteFontSize ? noteFont : 0,
			smetana: true,
			noStyle: theme === 'none',
		});
		const key = cacheKey({
			source,
			theme: `${theme}${preset.engineDark ? '+engine-dark' : ''}+${t.locale}`,
			preamble: prepared.lines.slice(prepared.startLine, prepared.startLine + prepared.inserted).join('\n'),
			baseFontSizePx: config.matchNoteFontSize ? noteFont : 0,
			settingsVersion: config.settingsVersion,
			engineVersion: ENGINE_VERSION,
		});
		const cached = cache.get(key);
		if (cached !== undefined) {
			output = cached;
		} else {
			const loadError = engine.init();
			if (loadError !== null) {
				// Details for a bug report.
				console.error('dg-plantuml: could not load the PlantUML engine for the export:', loadError);
				output = errorHtml(t._('Could not load the PlantUML engine.'), t._('See the developer tools console for details.'));
			} else {
				output = outputFor(engine.render(prepared.lines, preset.engineDark, config.renderTimeoutMs), (line) => toUserLine(line, prepared), t, config.renderTimeoutMs, win);
				cache.set(key, output);
			}
		}
	}
	return [
		`<div class="${classes.join(' ')}" data-plantuml-static="1">`,
		`<pre class="joplin-source"${sourceAttributes(token, info)}>`,
		escapeHtml(source),
		'</pre>',
		`<div class="joplin-plantuml-output" data-plantuml-state="done">${output}</div>`,
		'</div>\n',
	].join('');
}

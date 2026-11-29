// SPDX-License-Identifier: MIT
import { buildViewerConfig, defaultText, KEYS, parseCustomPreamble, resolvePreset, settingItems, settingsSection, SETTINGS } from '../src/settings';
import { SettingItemType } from 'api/types';
import { CONTEXT_SEPARATOR, Translator } from '../src/i18n/gettext';
import { DEFAULT_VIEWER_CONFIG, normalizeConfig } from '../src/contentScript/viewerConfig';
import { THIRD_PARTY } from '../src/thirdParty';

/** Setting values as Joplin returns them, from the defaults of SETTINGS. */
function defaults(): Record<string, unknown> {
	return Object.fromEntries(Object.entries(SETTINGS).map(([k, v]) => [k, v.value]));
}

describe('SETTINGS', () => {
	test('every key is registered once, in the plugin section', () => {
		expect(Object.keys(SETTINGS).sort()).toEqual(Object.values(KEYS).sort());
		for (const item of Object.values(SETTINGS)) {
			expect(item.section).toBe('dgPlantuml');
			expect(item.public).toBe(item !== SETTINGS[KEYS.locale]);
			expect(item.label.length).toBeGreaterThan(0);
		}
	});

	test('enum defaults are among the options', () => {
		for (const item of Object.values(SETTINGS)) {
			if (item.isEnum) expect(Object.keys(item.options || {})).toContain(item.value);
		}
	});

	test('the default style of each theme is marked as default, and only that one', () => {
		for (const key of [KEYS.lightPreset, KEYS.darkPreset]) {
			const item = SETTINGS[key];
			const marked = Object.entries(item.options || {}).filter(([, label]) => /\bdefault\)$/.test(label)).map(([id]) => id);
			expect(marked).toEqual([item.value]);
		}
	});

	test('the default settings give the viewer defaults (design 9, D-08)', () => {
		const config = buildViewerConfig(defaults());
		expect({ ...config, settingsVersion: '' }).toEqual({ ...DEFAULT_VIEWER_CONFIG, settingsVersion: '' });
	});
});

describe('default values in the descriptions (design 9, issue #18)', () => {
	test('every shown setting ends its description with its default value', () => {
		for (const [key, item] of Object.entries(SETTINGS)) {
			if (!item.public || key === KEYS.thirdParty) continue;
			expect({ key, description: item.description }).toEqual({ key, description: expect.stringMatching(/(^| )Default: [^\n]+$/) });
			expect(item.description?.match(/Default:/g)).toHaveLength(1);
		}
	});

	test('the default texts', () => {
		expect(SETTINGS[KEYS.themeMode].description).toMatch(/ Default: Auto \(follow Joplin's theme\)$/);
		expect(SETTINGS[KEYS.lightPreset].description).toMatch(/ Default: PlantUML standard \(light colours, default\)$/);
		expect(SETTINGS[KEYS.darkPreset].description).toMatch(/ Default: PlantUML dark \(dark colours, default\)$/);
		expect(SETTINGS[KEYS.transparentBackground].description).toBe('Default: on');
		expect(SETTINGS[KEYS.minFontSizePx].description).toMatch(/ 0: no limit\. Default: 11$/);
		expect(SETTINGS[KEYS.lightCustomPreamble].description).toMatch(/ Default: empty$/);
		expect(SETTINGS[KEYS.fontFamily].description).toMatch(/ Default: empty$/);
		expect(SETTINGS[KEYS.renderTimeoutMs].description).toBe('Default: 10000');
		expect(SETTINGS[KEYS.maxSourceLength].description).toBe('Default: 100000');
		expect(SETTINGS[KEYS.cacheSize].description).toBe('Default: 100');
		expect(defaultText({ value: false, type: SettingItemType.Bool, public: true, label: 'x' })).toBe('Default: off');
	});

	test('the list of bundled software gets no default text', () => {
		expect(SETTINGS[KEYS.thirdParty].description).not.toMatch(/Default:/);
	});

	test('the default texts are translated', () => {
		const t = new Translator('ja', {
			'Default: {value}': ['初期値: {value}'],
			'Default: on': ['初期値: オン'],
			'Auto (follow Joplin\'s theme)': ['自動（Joplin のテーマに合わせる）'],
		});
		const items = settingItems(t);
		expect(items[KEYS.themeMode].description).toMatch(/ 初期値: 自動（Joplin のテーマに合わせる）$/);
		expect(items[KEYS.showToolbar].description).toMatch(/ 初期値: オン$/);
		expect(items[KEYS.cacheSize].description).toBe('初期値: 100');
		expect(items[KEYS.fontFamily].description).toMatch(/ Default: empty$/); // untranslated: English
	});
});

describe('translations (design 10)', () => {
	test('labels, descriptions and option names use the translator', () => {
		const t = new Translator('ja', {
			'PlantUML diagram theme': ['PlantUML の図のテーマ'],
			[`Diagram theme${CONTEXT_SEPARATOR}Dark`]: ['ダーク'],
			'PlantUML theme: {name}': ['PlantUML のテーマ: {name}'],
		});
		const items = settingItems(t);
		expect(items[KEYS.themeMode].label).toBe('PlantUML の図のテーマ');
		expect(items[KEYS.themeMode].options?.dark).toBe('ダーク');
		expect(items[KEYS.themeMode].options?.light).toBe('Light'); // untranslated: English
		expect(items[KEYS.darkPreset].options?.['builtin:cyborg']).toBe('PlantUML のテーマ: Cyborg');
		expect(items[KEYS.themeMode].value).toBe(SETTINGS[KEYS.themeMode].value);
	});

	test('the bundled third-party software is the last item, one option per component (design 20.4)', () => {
		const keys = Object.keys(SETTINGS);
		expect(keys[keys.length - 1]).toBe(KEYS.thirdParty);
		const item = SETTINGS[KEYS.thirdParty];
		expect(item.advanced).toBeFalsy();
		expect(Object.keys(item.options || {})).toEqual(THIRD_PARTY.map((c) => c.id));
		expect(item.options?.plantuml).toBe('PlantUML (@plantuml/core) 1.2026.10 - MIT - https://plantuml.com/');
		for (const c of THIRD_PARTY) expect(c.url).toMatch(/^https:\/\//);
		expect(settingsSection().description).not.toMatch(/third-party/i);
	});

	test('the viewer gets the locale and the catalog; the settings version follows the locale', () => {
		const en = buildViewerConfig(defaults());
		const ja = buildViewerConfig(defaults(), { locale: 'ja', catalog: { 'PlantUML error': ['PlantUML のエラー'] } });
		expect(ja.locale).toBe('ja');
		expect(ja.catalog['PlantUML error']).toEqual(['PlantUML のエラー']);
		expect(ja.settingsVersion).not.toBe(en.settingsVersion);
		expect(normalizeConfig(JSON.parse(JSON.stringify(ja)))).toEqual(ja);
	});
});

describe('buildViewerConfig', () => {
	test('any change gives a new settings version; the same values the same one', () => {
		const base = buildViewerConfig(defaults());
		expect(buildViewerConfig(defaults()).settingsVersion).toBe(base.settingsVersion);
		for (const [key, value] of [[KEYS.themeMode, 'dark'], [KEYS.transparentBackground, false], [KEYS.minFontSizePx, 0], [KEYS.fontFamily, 'Noto Sans']] as const) {
			expect(buildViewerConfig({ ...defaults(), [key]: value }).settingsVersion).not.toBe(base.settingsVersion);
		}
	});

	test('custom presets', () => {
		const config = buildViewerConfig({
			...defaults(),
			[KEYS.lightPreset]: 'custom',
			[KEYS.lightCustomPreamble]: 'skinparam ArrowColor #888\\nskinparam shadowing false',
			[KEYS.darkPreset]: 'custom',
			[KEYS.darkCustomPreamble]: '',
		});
		expect(config.presets.light).toEqual({ lines: ['skinparam ArrowColor #888', 'skinparam shadowing false'], engineDark: false });
		expect(config.presets.dark).toEqual({ lines: [], engineDark: false });
	});

	test('wrong types fall back to the defaults', () => {
		const config = buildViewerConfig({ [KEYS.themeMode]: 'blue', [KEYS.cacheSize]: 'many', [KEYS.fontFamily]: 3 });
		expect(config.themeMode).toBe('auto');
		expect(config.cacheSize).toBe(DEFAULT_VIEWER_CONFIG.cacheSize);
		expect(config.fontFamily).toBe('');
	});
});

describe('parseCustomPreamble / resolvePreset', () => {
	test('\\n (backslash n) and real line breaks separate lines; blank lines are dropped', () => {
		expect(parseCustomPreamble('a\\nb\n c \r\n\\n')).toEqual(['a', 'b', 'c']);
		expect(parseCustomPreamble('')).toEqual([]);
	});

	test('presets', () => {
		expect(resolvePreset('plantuml-default', '', 'dark')).toEqual({ lines: [], engineDark: false });
		expect(resolvePreset('plantuml-dark', '', 'light')).toEqual({ lines: [], engineDark: true });
		expect(resolvePreset('unknown', '', 'light')).toEqual({ lines: [], engineDark: false });
		expect(resolvePreset('unknown', '', 'dark')).toEqual({ lines: [], engineDark: true });
	});
});

describe('normalizeConfig', () => {
	test('a valid config is kept', () => {
		const config = buildViewerConfig({ ...defaults(), [KEYS.themeMode]: 'light' });
		expect(normalizeConfig(JSON.parse(JSON.stringify(config)))).toEqual(config);
	});

	test('bad values are replaced by the defaults', () => {
		const config = normalizeConfig({
			themeMode: 'x', presets: { light: { lines: ['ok', 3], engineDark: 'no' } }, minFontSizePx: -1,
			renderTimeoutMs: 1.5, cacheSize: 0, settingsVersion: 7,
		});
		expect(config.themeMode).toBe('auto');
		expect(config.presets.light).toEqual({ lines: ['ok'], engineDark: false });
		expect(config.presets.dark).toEqual(DEFAULT_VIEWER_CONFIG.presets.dark);
		expect(config.minFontSizePx).toBe(DEFAULT_VIEWER_CONFIG.minFontSizePx);
		expect(config.renderTimeoutMs).toBe(DEFAULT_VIEWER_CONFIG.renderTimeoutMs);
		expect(config.cacheSize).toBe(DEFAULT_VIEWER_CONFIG.cacheSize);
		expect(config.settingsVersion).toBe(DEFAULT_VIEWER_CONFIG.settingsVersion);
		expect(normalizeConfig(null)).toEqual(DEFAULT_VIEWER_CONFIG);
	});
});

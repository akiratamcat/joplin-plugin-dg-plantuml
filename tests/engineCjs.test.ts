// SPDX-License-Identifier: MIT
// The CommonJS copy of the engine for PDF and HTML export (issue #16, design 7.8).
import * as fs from 'fs';
import * as path from 'path';
import * as vm from 'vm';

// eslint-disable-next-line @typescript-eslint/no-require-imports -- plain CommonJS build script
const { toCommonJs } = require('../scripts/engine-cjs.cjs') as { toCommonJs: (source: string) => string };

describe('toCommonJs', () => {
	test('replaces the export list at the end with module.exports', () => {
		const out = toCommonJs('"use strict";let C=1,D=()=>2;\nexport{C as render,D as renderToString};\n');
		expect(out).toBe('"use strict";let C=1,D=()=>2;\nmodule.exports={render:C,renderToString:D};\n');
		const module = { exports: {} as Record<string, unknown> };
		vm.runInNewContext(out, { module });
		expect(module.exports.render).toBe(1);
		expect((module.exports.renderToString as () => number)()).toBe(2);
	});

	test('keeps names without "as"', () => {
		expect(toCommonJs('let a=1;export { a };')).toBe('let a=1;module.exports={a:a};\n');
	});

	test('refuses a source without an export list at the end', () => {
		expect(() => toCommonJs('let a=1;')).toThrow('does not end with an export list');
	});

	test('refuses other ES module syntax', () => {
		expect(() => toCommonJs('import {x} from "y";export{x};')).toThrow('more ES module syntax');
		expect(() => toCommonJs('let u=import.meta.url;export{u};')).toThrow('more ES module syntax');
	});

	test('the bundled plantuml.js converts and keeps everything before the export list', () => {
		const source = fs.readFileSync(path.join(__dirname, '..', 'vendor', 'plantuml', 'plantuml.js'), 'utf8');
		const out = toCommonJs(source);
		expect(out.endsWith('module.exports={render:C,renderToString:D};\n')).toBe(true);
		const kept = out.slice(0, out.lastIndexOf('module.exports='));
		expect(source.startsWith(kept)).toBe(true);
		expect(source.slice(kept.length).trim()).toBe('export{C as render,D as renderToString};');
	});
});

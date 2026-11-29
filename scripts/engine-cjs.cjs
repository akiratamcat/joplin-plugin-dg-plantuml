// SPDX-License-Identifier: MIT
// Makes the CommonJS copy of the PlantUML engine for PDF and HTML export
// (issue #16, design 7.8). The export path loads the engine with Node's
// require(), and Joplin's Electron cannot require an ES module. plantuml.js has
// one ES module statement, the export list at the end; it is replaced by
// module.exports. Everything else stays byte for byte as in vendor/plantuml.
'use strict';

const EXPORT_LIST = /export\s*\{([^}]*)\}\s*;?\s*$/;

/** Returns the CommonJS version of the engine source. Throws if the source has an unexpected shape. */
function toCommonJs(source) {
	const match = EXPORT_LIST.exec(source);
	if (!match) throw new Error('engine-cjs: plantuml.js does not end with an export list');
	const before = source.slice(0, match.index);
	if (/(^|[;}\s])(export|import)\s*[{*]/.test(before) || /\bimport\.meta\b/.test(before)) {
		throw new Error('engine-cjs: plantuml.js has more ES module syntax than the export list at the end');
	}
	const pairs = match[1].split(',').map((item) => item.trim()).filter(Boolean).map((item) => {
		const names = /^([A-Za-z_$][\w$]*)(?:\s+as\s+([A-Za-z_$][\w$]*))?$/.exec(item);
		if (!names) throw new Error(`engine-cjs: unexpected export item: ${item}`);
		return `${names[2] || names[1]}:${names[1]}`;
	});
	return `${before}module.exports={${pairs.join(',')}};\n`;
}

module.exports = { toCommonJs };

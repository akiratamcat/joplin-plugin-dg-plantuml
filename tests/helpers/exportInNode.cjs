// SPDX-License-Identifier: MIT
/* eslint-disable @typescript-eslint/no-require-imports -- plain Node.js script */
/* global require, process, __dirname, global */
// Renders a note the way Joplin does for a PDF or HTML export (issue #16): the
// built Markdown-it content script runs in plain Node with a DOM window (Joplin
// runs it in Electron's renderer process) and loads the real engine with
// Node's require. Used by the rendering tests in a child process, because
// Jest's module system cannot require the engine (an ES module).
//
//   node --no-experimental-require-module tests/helpers/exportInNode.cjs <note.md> [settings.json]   -> HTML on stdout
//
// --no-experimental-require-module makes Node refuse to require() an ES
// module, as Joplin's Electron does (manual test E-2, 2026-11-29), so the test
// checks that the export path loads only CommonJS files.
//
// jsdom has no layout: text is measured as 7 px per character. The diagrams
// are therefore not laid out as in Joplin, but they are complete SVGs.
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const { JSDOM } = require('jsdom');
const MarkdownIt = require('markdown-it');

const dom = new JSDOM('<!doctype html><html><body></body></html>');
const w = dom.window;
const width = (text) => (text || '').length * 7;
w.HTMLCanvasElement.prototype.getContext = function () {
	return { font: '', measureText: (s) => ({ width: width(s), actualBoundingBoxAscent: 10, actualBoundingBoxDescent: 3, fontBoundingBoxAscent: 10, fontBoundingBoxDescent: 3 }) };
};
w.SVGElement.prototype.getBBox = function () { return { x: 0, y: 0, width: width(this.textContent), height: 14 }; };
w.SVGElement.prototype.getComputedTextLength = function () { return width(this.textContent); };
// In Electron's renderer process these are globals.
Object.assign(global, { window: w, document: w.document, XMLSerializer: w.XMLSerializer, DOMParser: w.DOMParser, Node: w.Node });

const note = fs.readFileSync(process.argv[2], 'utf8');
const settings = process.argv[3] ? JSON.parse(fs.readFileSync(process.argv[3], 'utf8')) : {};
const plugin = require(path.join(ROOT, 'dist', 'contentScript', 'markdownItPlugin.js'));
const md = new MarkdownIt();
const options = { plainResourceRendering: false, theme: { appearance: 'light', noteViewerFontSize: 15 }, settingValue: (key) => settings[key] };
(plugin.default || plugin)({}).plugin(md, options);
const savedTimeout = global.setTimeout;
const savedPromise = global.Promise;
const html = md.render(note);
if (global.setTimeout !== savedTimeout || global.Promise !== savedPromise) throw new Error('setTimeout or Promise was not put back');
process.stdout.write(html);

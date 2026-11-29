// SPDX-License-Identifier: MIT

/** Escapes text for HTML text and double-quoted attributes. */
export function escapeHtml(s: string): string {
	return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

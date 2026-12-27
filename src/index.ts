import type { ReactNode } from 'react';
import type { SnapshotSerializer } from 'vitest';
import { isValidElement } from 'react';
import formatHTML from './format-html/index.ts';
import {
	assertSynchronousReactTree,
	createSuspensionErrorMessage,
	getReactSuspensionError,
	renderStaticMarkup,
} from './react-compatibility/index.ts';

/**
 * Snapshots React elements as rendered HTML.
 */
export default {
	serialize(
		value: unknown,
		config?: { readonly indent?: string; readonly min?: boolean },
		indentation = ''
	): string {
		let minified: string;

		try {
			assertSynchronousReactTree(value);
			minified = renderStaticMarkup(value as ReactNode);
		} catch (error) {
			const suspension = getReactSuspensionError(error);

			if (suspension) {
				throw new TypeError(createSuspensionErrorMessage(suspension), {
					cause: error,
				});
			}

			throw error;
		}

		// Treat an empty `indent` as `min`. The formatter rejects zero widths.
		if (config?.indent === '' || config?.min) {
			return minified;
		}

		// React escapes `<` in text, so output without it contains no markup.
		// Skip formatting to keep whitespace the formatter would collapse.
		const formatted = minified.includes('<')
			? formatHTML(minified, config?.indent?.length)
			: minified;

		if (indentation === '') {
			return formatted;
		}

		// Vitest normalizes CRLF and lone CR to LF after serialization. Use the
		// enclosing indentation for non-empty continuation lines and for
		// Vitest’s next delimiter after a final line break.
		return formatted.replaceAll(
			/[\n\r](?=[^\n\r]|$)/gu,
			(lineBreak) => lineBreak + indentation
		);
	},
	test(value: unknown): boolean {
		return isValidElement(value);
	},
} as const satisfies SnapshotSerializer;

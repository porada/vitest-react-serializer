import type { ReactNode } from 'react';
import type { SnapshotSerializer } from 'vitest';
import { isValidElement } from 'react';
import formatHTML from './format-html/index.ts';
import {
	assertSynchronousReactTree,
	createSuspensionErrorMessage,
	isReactSuspensionError,
	renderStaticMarkup,
} from './react-compatibility/index.ts';

export default {
	serialize(
		value,
		config?: { readonly indent?: string; readonly min?: boolean },
		indentation = ''
	) {
		let minified: string;

		try {
			assertSynchronousReactTree(value);
			minified = renderStaticMarkup(value as ReactNode);
		} catch (error) {
			if (isReactSuspensionError(error)) {
				throw new TypeError(createSuspensionErrorMessage(error), {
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

		// Vitest normalizes CRLF and lone CR to LF after serialization. Apply the
		// enclosing indentation to non-empty continuation lines and after a final
		// line break, where Vitest prints the next delimiter.
		return formatted.replaceAll(
			/[\n\r](?=[^\n\r]|$)/gu,
			(lineBreak) => lineBreak + indentation
		);
	},
	test(value) {
		return isValidElement(value as unknown);
	},
} as const satisfies SnapshotSerializer;

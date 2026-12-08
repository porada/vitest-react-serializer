const { format } = await loadFormatter();

/**
 * Selects the formatter by module URL because Vitest resolves browser
 * serializers in Node.
 */
async function loadFormatter() {
	if (import.meta.url.startsWith('file:')) {
		return import('@wasm-fmt/web_fmt/node');
	}

	const formatter = await import('@wasm-fmt/web_fmt/vite');
	await formatter.default();
	return formatter;
}

/**
 * Formats rendered HTML to match Vitest’s snapshot style.
 */
export default function formatHTML(text: string, indentWidth = 2): string {
	try {
		const formatted = format(text, 'index.html', {
			indentStyle: 'space',
			indentWidth,
			markup: {
				'closingTagLineBreakForEmpty': 'never',
				'html.void.selfClosing': true,
				'maxAttrsPerLine': 1,
				'scriptIndent': true,
				'singleAttrSameLine': false,
				'styleIndent': true,
			},
		});

		// Preserve non-breaking spaces by trimming only ASCII whitespace. The
		// lookbehind prevents repeated scans of the same whitespace run.
		return formatted.replaceAll(
			/^[\t\n\f\r ]+|(?<![\t\n\f\r ])[\t\n\f\r ]+$/gu,
			''
		);
	} catch (error) {
		throw new SyntaxError(
			`[vitest-react-serializer] Failed to format rendered component HTML:\n\n${String(error)}`,
			{ cause: error }
		);
	}
}

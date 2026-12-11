const { format } = await loadFormatter();

// Ignore HTML separators at either end of the class list when checking for
// other Unicode whitespace.
const CLASS_EDGE_WHITESPACE =
	/^[\t\n\f\r ]*[^\P{White_Space}\t\n\f\r ]|[^\P{White_Space}\t\n\f\r ][\t\n\f\r ]*$/u;

// Skip whole comments and CDATA sections when scanning for start tags.
const MARKUP_START_TAG =
	/<!--[\s\S]*?(?:-->|$)|<!\[CDATA\[[\s\S]*?(?:\]\]>|$)|<([a-z][^\t\n\f\r />]*)((?:"[^"]*"|'[^']*'|[^"'>])*)>/giu;

// Skip the contents of these elements when scanning for attributes.
const RAW_TEXT_ELEMENT = /^(?:script|style|textarea)$/iu;

// React uses these character references in attribute values.
const REACT_CHARACTER_REFERENCE = /&(?:#x27|amp|gt|lt|quot);/gu;

// Read each attribute name together with its value, if present.
const START_TAG_ATTRIBUTE =
	/([^\t\n\f\r "'/=>]+)(?:([\t\n\f\r ]*=[\t\n\f\r ]*)("[^"]*"|'[^']*'|[^\t\n\f\r >]*))?/gu;

const STYLE_STRING_START = /^(?:&quot;|&#x27;|')/u;

// Skip over CSS comments and backslash escapes so quotes inside them cannot
// open a string. A backslash consumes the next character or reference. Match
// quoted strings and standalone character references separately.
const STYLE_TOKEN =
	/\/\*[\s\S]*?(?:\*\/|$)|&quot;(?:\\[\s\S]|(?!&quot;)[^\\])*(?:&quot;|$)|(?:&#x27;|')(?:\\[\s\S]|(?!&#x27;|')[^\\])*(?:&#x27;|'|$)|\\(?:&(?:#x27|amp|gt|lt|quot);|[\s\S])|&(?:amp|gt|lt);/gu;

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
 * Detects a self-closing start tag. A slash at the end of an unquoted attribute
 * value belongs to the value.
 */
function closesStartTag(attributes: string) {
	let end = 0;

	for (const attribute of attributes.matchAll(START_TAG_ATTRIBUTE)) {
		end = attribute.index + attribute[0].length;
	}

	return attributes.endsWith('/') && end < attributes.length;
}

/**
 * Protects class names and attribute text the formatter could misread. The
 * formatter parses inline CSS and treats attributes starting with lowercase
 * `on` as JavaScript before decoding HTML character references.
 */
function protectAttributes(html: string) {
	let prefix = 'vrs';

	while (html.includes(prefix)) {
		prefix += '_';
	}

	const tokens: string[] = [];

	// Pad short placeholders to the requested width. A wider placeholder can
	// change where the formatter breaks a line.
	const createPlaceholder = (token: string, width: number) => {
		const index = String(tokens.push(token) - 1);
		const padding = '_'.repeat(
			Math.max(0, width - index.length - prefix.length * 2)
		);
		return `${prefix}${index}${padding}${prefix}`;
	};

	const protectStyleToken = (token: string) => {
		// Leave CSS comments intact. A backslash and the character it escapes
		// can pass through together unless the escape contains an ampersand.
		if (
			token.startsWith('/*') ||
			(token.startsWith('\\') && !token.includes('&'))
		) {
			return token;
		}

		// Use single quotes inside the double-quoted HTML attribute.
		return STYLE_STRING_START.test(token)
			? `'${createPlaceholder(token, token.length - 2)}'`
			: createPlaceholder(token, token.length);
	};

	const protectAttribute = (
		match: string,
		name: string,
		separator?: string,
		value?: string
	) => {
		if (separator === undefined || value === undefined) {
			return match;
		}

		const quote = /^["']/u.exec(value)?.[0] ?? '';
		const text = value.slice(quote.length, value.length - quote.length);

		if (name.toLowerCase() === 'style' && text.includes('&')) {
			// Protect tokens only in a double-quoted value where every
			// ampersand starts a React character reference. Other references
			// can decode to quotes or comment delimiters. Rename the attribute
			// in all other cases to preserve its value.
			if (
				quote !== '"' ||
				text.replaceAll(REACT_CHARACTER_REFERENCE, '').includes('&')
			) {
				return `${createPlaceholder(name, name.length)}${separator}${value}`;
			}

			return `${name}${separator}"${text.replaceAll(STYLE_TOKEN, protectStyleToken)}"`;
		}

		// The formatter trims Unicode whitespace at both ends of a class list.
		// Temporarily rename the attribute when that would change a class name.
		if (name.toLowerCase() === 'class') {
			return CLASS_EDGE_WHITESPACE.test(text)
				? `${createPlaceholder(name, name.length)}${separator}${value}`
				: match;
		}

		if (!name.startsWith('on')) {
			return match;
		}

		// A temporary name without the `on` prefix skips JavaScript formatting.
		return `${createPlaceholder(name, name.length)}${separator}${value}`;
	};

	const placeholderPattern = new RegExp(
		`(['"]?)${prefix}(\\d+)_*${prefix}\\1`,
		'gu'
	);

	const protectMarkup = (markup: string) => {
		const pattern = new RegExp(MARKUP_START_TAG);
		let result = '';
		let cursor = 0;

		for (
			let match = pattern.exec(markup);
			match !== null;
			match = pattern.exec(markup)
		) {
			const [, name, attributes] = match;

			// Comments and CDATA sections have no attributes.
			if (name === undefined || attributes === undefined) {
				continue;
			}

			result += `${markup.slice(cursor, match.index)}<${name}${attributes.replaceAll(START_TAG_ATTRIBUTE, protectAttribute)}>`;
			cursor = pattern.lastIndex;

			// Skip to the end tag of a raw text element unless its start tag
			// closes itself, which the formatter reads as an empty element.
			if (RAW_TEXT_ELEMENT.test(name) && !closesStartTag(attributes)) {
				const endTag = new RegExp(`</${name}[\\t\\n\\f\\r />]`, 'giu');
				endTag.lastIndex = cursor;
				pattern.lastIndex = endTag.exec(markup)?.index ?? markup.length;
			}
		}

		return result + markup.slice(cursor);
	};

	return {
		html: protectMarkup(html),
		restore: (formatted: string) =>
			formatted.replaceAll(
				placeholderPattern,
				(match, _quote, index: string) => {
					/* v8 ignore next -- @preserve */
					return tokens[Number(index)] ?? match;
				}
			),
	};
}

/**
 * Formats rendered HTML to match Vitest’s snapshot style.
 */
export default function formatHTML(text: string, indentWidth = 2): string {
	const { html, restore } = protectAttributes(text);

	try {
		const formatted = format(html, 'index.html', {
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
			style: {
				hexCase: 'ignore',
			},
		});

		// Preserve non-breaking spaces by trimming only ASCII whitespace. The
		// lookbehind prevents repeated scans of the same whitespace run.
		return restore(formatted).replaceAll(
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

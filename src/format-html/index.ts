const { format } = await loadFormatter();

const ASCII_WHITESPACE = new Set(['\t', '\n', '\f', '\r', ' ']);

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

// Removing ASCII whitespace after these delimiters keeps tokens separate.
const STYLE_SPACE_REMOVABLE_AFTER = new Set(['!', '(', ',', ':', ';', '[']);

// Removing ASCII whitespace before these delimiters keeps tokens separate.
const STYLE_SPACE_REMOVABLE_BEFORE = new Set([')', ',', ':', ';', ']']);

const STYLE_STRING_START = /^(?:&quot;|&#x27;|')/u;

// Skip over CSS comments and backslash escapes so quotes inside them cannot
// open a string. A backslash consumes the next character or reference. Match
// quoted strings and standalone character references separately.
const STYLE_TOKEN =
	/\/\*[\s\S]*?(?:\*\/|$)|&quot;(?:\\[\s\S]|(?!&quot;)[^\\])*(?:&quot;|$)|(?:&#x27;|')(?:\\[\s\S]|(?!&#x27;|')[^\\])*(?:&#x27;|'|$)|\\(?:&(?:#x27|amp|gt|lt|quot);|[\s\S])|&(?:amp|gt|lt);/gu;

// Match `STYLE_TOKEN` at the current index without scanning ahead.
const STYLE_TOKEN_AT = new RegExp(STYLE_TOKEN.source, 'uy');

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
 * Checks whether formatting changes only ASCII whitespace and an optional
 * trailing semicolon in a `style` value. Tokens must stay separate.
 */
function changesOnlyLayout(value: string, formatted: string) {
	let index = skipWhitespace(value, 0);
	let formattedIndex = skipWhitespace(formatted, 0);
	let spaced = false;
	let formattedSpaced = false;
	let previous = '';

	while (index < value.length && formattedIndex < formatted.length) {
		const unit = readStyleUnit(value, index);

		if (unit !== readStyleUnit(formatted, formattedIndex)) {
			break;
		}

		if (
			spaced &&
			!formattedSpaced &&
			!STYLE_SPACE_REMOVABLE_AFTER.has(previous) &&
			!STYLE_SPACE_REMOVABLE_BEFORE.has(unit)
		) {
			return false;
		}

		const end = index + unit.length;
		const formattedEnd = formattedIndex + unit.length;

		index = skipWhitespace(value, end);
		formattedIndex = skipWhitespace(formatted, formattedEnd);
		spaced = index > end;
		formattedSpaced = formattedIndex > formattedEnd;
		previous = unit;
	}

	return (
		endsStyle(value.slice(index)) &&
		endsStyle(formatted.slice(formattedIndex))
	);
}

/**
 * Checks for the end of a `style` value at a unit boundary, allowing one
 * trailing semicolon and any ASCII whitespace that follows.
 */
function endsStyle(rest: string) {
	const start = rest.startsWith(';') ? 1 : 0;
	return skipWhitespace(rest, start) === rest.length;
}

/**
 * Returns the markup after applying `replacer` to each start tag attribute.
 */
function replaceAttributes(
	markup: string,
	replacer: (
		match: string,
		name: string,
		separator?: string,
		value?: string
	) => string
) {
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

		result += `${markup.slice(cursor, match.index)}<${name}${attributes.replaceAll(START_TAG_ATTRIBUTE, replacer)}>`;
		cursor = pattern.lastIndex;

		// Skip to the end tag of a raw text element unless its start tag closes
		// itself, which the formatter reads as an empty element.
		if (RAW_TEXT_ELEMENT.test(name) && !closesStartTag(attributes)) {
			const endTag = new RegExp(`</${name}[\\t\\n\\f\\r />]`, 'giu');
			endTag.lastIndex = cursor;
			pattern.lastIndex = endTag.exec(markup)?.index ?? markup.length;
		}
	}

	return result + markup.slice(cursor);
}

/**
 * Lists `style` values in document order. Keeps the original spelling for
 * retries and removes surrounding quotes for comparison.
 */
function readStyleAttributes(markup: string) {
	const styles: Array<{ text: string; value: string }> = [];

	replaceAttributes(markup, (match, name, _separator, value = '') => {
		if (name.toLowerCase() === 'style') {
			styles.push({ text: unquote(value), value });
		}

		return match;
	});

	return styles;
}

/**
 * Returns the full `STYLE_TOKEN` match at `index` or one UTF-16 code unit.
 */
function readStyleUnit(value: string, index: number) {
	const character = value.charAt(index);

	if (!['&', "'", '/', '\\'].includes(character)) {
		return character;
	}

	STYLE_TOKEN_AT.lastIndex = index;
	return STYLE_TOKEN_AT.exec(value)?.[0] ?? character;
}

/**
 * Returns the index just past any ASCII whitespace at the given position.
 */
function skipWhitespace(text: string, index: number) {
	let end = index;

	while (ASCII_WHITESPACE.has(text.charAt(end))) {
		end++;
	}

	return end;
}

/**
 * Returns the attribute value without any surrounding quotes.
 */
function unquote(value: string) {
	const quote = /^["']/u.exec(value)?.[0] ?? '';
	return value.slice(quote.length, value.length - quote.length);
}

/**
 * Protects class names and attribute text the formatter could misread.
 * Preserves the `style` values at the indexes in `keptStyles`.
 */
function protectAttributes(html: string, keptStyles: ReadonlySet<number>) {
	const text = html.toLowerCase();
	let prefix = 'vrs';

	// A change of case must never turn existing text into a placeholder.
	while (text.includes(prefix)) {
		prefix += '_';
	}

	const tokens: string[] = [];
	let styleIndex = 0;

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

	// A temporary name prevents attribute-specific formatting.
	const renameAttribute = (name: string, separator: string, value: string) =>
		`${createPlaceholder(name, name.length)}${separator}${value}`;

	// The formatter parses inline CSS and treats attributes starting with
	// lowercase `on` as JavaScript before decoding HTML character references.
	const protectAttribute = (
		match: string,
		name: string,
		separator?: string,
		value?: string
	) => {
		const isStyle = name.toLowerCase() === 'style';
		const isKeptStyle = isStyle && keptStyles.has(styleIndex++);

		if (separator === undefined || value === undefined) {
			return match;
		}

		const quote = /^["']/u.exec(value)?.[0] ?? '';
		const text = value.slice(quote.length, value.length - quote.length);

		if (isKeptStyle) {
			return renameAttribute(name, separator, value);
		}

		if (isStyle && text.includes('&')) {
			// Protect tokens only in a double-quoted value where every
			// ampersand starts a React character reference. Other references
			// can decode to quotes or comment delimiters. Rename the attribute
			// in all other cases to preserve its value.
			if (
				quote !== '"' ||
				text.replaceAll(REACT_CHARACTER_REFERENCE, '').includes('&')
			) {
				return renameAttribute(name, separator, value);
			}

			return `${name}${separator}"${text.replaceAll(STYLE_TOKEN, protectStyleToken)}"`;
		}

		// The formatter trims Unicode whitespace at both ends of a class list.
		// Temporarily rename the attribute when that would change a class name.
		if (name.toLowerCase() === 'class') {
			return CLASS_EDGE_WHITESPACE.test(text)
				? renameAttribute(name, separator, value)
				: match;
		}

		if (!name.startsWith('on')) {
			return match;
		}

		// A temporary name without the `on` prefix skips JavaScript formatting.
		return renameAttribute(name, separator, value);
	};

	const placeholderPattern = new RegExp(
		`(['"]?)${prefix}(\\d+)_*${prefix}\\1`,
		'gu'
	);

	return {
		html: replaceAttributes(html, protectAttribute),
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
 * Formats HTML and restores protected attribute names and CSS tokens.
 */
function formatMarkup(
	html: string,
	indentWidth: number,
	keptStyles: ReadonlySet<number> = new Set()
) {
	const { html: protectedHTML, restore } = protectAttributes(
		html,
		keptStyles
	);

	return restore(
		format(protectedHTML, 'index.html', {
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
		})
	);
}

/**
 * Formats HTML and keeps each inline style as written if the CSS parser rejects
 * it or the formatted value fails the layout check.
 */
function formatStyles(html: string, indentWidth: number) {
	const styles = readStyleAttributes(html);
	const keptStyles = new Set<number>();
	let formatted: string;

	try {
		formatted = formatMarkup(html, indentWidth);
	} catch (error) {
		// Test each style in isolation and preserve the ones that fail. Report
		// the original error if the retry also fails.
		for (const [index, style] of styles.entries()) {
			try {
				formatMarkup(`<i style=${style.value}></i>`, indentWidth);
			} catch {
				keptStyles.add(index);
			}
		}

		try {
			formatted = formatMarkup(html, indentWidth, keptStyles);
		} catch {
			throw error;
		}
	}

	// Compare after restoring placeholders to catch changes made during
	// restoration. Pair styles by index because the formatter preserves
	// attribute order. If the counts differ, keep all the original values.
	for (;;) {
		const formattedStyles = readStyleAttributes(formatted);
		const keptCount = keptStyles.size;

		for (const [index, style] of styles.entries()) {
			/* v8 ignore next -- @preserve */
			const formattedStyle =
				formattedStyles.length === styles.length
					? formattedStyles[index]
					: undefined;

			if (
				!keptStyles.has(index) &&
				(formattedStyle === undefined ||
					!changesOnlyLayout(style.text, formattedStyle.text))
			) {
				keptStyles.add(index);
			}
		}

		if (keptStyles.size === keptCount) {
			return formatted;
		}

		formatted = formatMarkup(html, indentWidth, keptStyles);
	}
}

/**
 * Formats rendered HTML to match Vitest’s snapshot style.
 */
export default function formatHTML(text: string, indentWidth = 2): string {
	try {
		// Preserve non-breaking spaces by trimming only ASCII whitespace. The
		// lookbehind prevents repeated scans of the same whitespace run.
		return formatStyles(text, indentWidth).replaceAll(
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

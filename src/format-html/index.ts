import decodeReactEscapes from '../decode-react-escapes/index.ts';

const { format } = await loadFormatter();

const ASCII_WHITESPACE = new Set(['\t', '\n', '\f', '\r', ' ']);

// Trimming non-ASCII whitespace can change the first or last token in a list.
const EDGE_WHITESPACE =
	/^[\t\n\f\r ]*[^\P{White_Space}\t\n\f\r ]|[^\P{White_Space}\t\n\f\r ][\t\n\f\r ]*$/u;

// Skip comments, CDATA sections, and doctypes when looking for start tags and
// text that resembles a template tag. Replacing `{@` immediately after `<` with
// a word would create a start tag. Match unquoted text in runs so long
// attribute values don’t exhaust the regex engine’s stack.
const MARKUP =
	/(?<!<)\{@|<!--[\s\S]*?(?:-->|$)|<!\[CDATA\[[\s\S]*?(?:\]\]>|$)|<!doctype[^<>][^>]*>|<([a-z][^\t\n\f\r /<>]*)([^"'>]*(?:(?:"[^"]*"|'[^']*')[^"'>]*)*)>/giu;

// Skip the contents of these elements when scanning for attributes.
const RAW_TEXT_ELEMENT = /^(?:script|style|textarea)$/iu;

// Read each attribute name together with its value, if present.
const START_TAG_ATTRIBUTE =
	/([^\t\n\f\r "'/=>]+)(?:([\t\n\f\r ]*=[\t\n\f\r ]*)("[^"]*"|'[^']*'|[^\t\n\f\r >]*))?/gu;

// Removing ASCII whitespace after these delimiters keeps tokens separate.
const STYLE_SPACE_REMOVABLE_AFTER = new Set(['!', '(', ',', ':', ';', '[']);

// Removing ASCII whitespace before these delimiters keeps tokens separate.
const STYLE_SPACE_REMOVABLE_BEFORE = new Set([')', ',', ':', ';', ']']);

// Quotes in CSS comments and escapes don’t start strings. A hexadecimal escape
// consumes up to six digits and one optional whitespace character.
const STYLE_TOKEN =
	/\/\*[\s\S]*?(?:\*\/|$)|(&quot;|&#x27;|')|\\(?:&(?:#x27|amp|gt|lt|quot);|[\da-fA-F]{1,6}(?:\r\n|[\t\n\f\r ])?|[\s\S])|&(?:amp|gt|lt);/gu;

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
 * Checks for CSS parse errors that placeholders could hide. Accepts only
 * character references React uses to escape attribute values.
 */
function canFormatEscapedStyle(text: string) {
	const { decoded, hasOtherAmpersands } = decodeReactEscapes(text);

	if (hasOtherAmpersands) {
		return false;
	}

	try {
		format(decoded, 'style.css');
		return true;
	} catch {
		return false;
	}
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
 * Yields start tag attributes and template openers with their offsets in the
 * original markup.
 */
function* readMarkup(markup: string) {
	const pattern = new RegExp(MARKUP);

	for (
		let match = pattern.exec(markup);
		match !== null;
		match = pattern.exec(markup)
	) {
		const [, name, attributes] = match;

		if (name === undefined || attributes === undefined) {
			if (match[0] === '{@') {
				yield { index: match.index, text: match[0] };
			}

			continue;
		}

		const start = match.index + 1 + name.length;
		let end = 0;

		for (const attribute of attributes.matchAll(START_TAG_ATTRIBUTE)) {
			const [text, attributeName, separator, value] = attribute;
			end = attribute.index + text.length;
			yield {
				index: start + attribute.index,
				name: attributeName!,
				separator,
				text,
				value,
			};
		}

		// A slash at the end of an unquoted value belongs to that value.
		const selfClosing = attributes.endsWith('/') && end < attributes.length;

		// The formatter treats self-closing tags as empty, so the text that
		// follows them is outside the element.
		if (selfClosing) {
			continue;
		}

		if (name.toLowerCase() === 'pre') {
			// The formatter counts nested `<pre>` tags even inside comments.
			const tags = /<(\/?)pre(?=[\t\n\f\r />])/giu;
			tags.lastIndex = pattern.lastIndex;
			let depth = 1;

			while (depth > 0) {
				const tag = tags.exec(markup);

				if (!tag) {
					pattern.lastIndex = markup.length;
					break;
				}

				depth += tag[1] ? -1 : 1;
				pattern.lastIndex = tags.lastIndex;
			}
		} else if (RAW_TEXT_ELEMENT.test(name)) {
			const endTag = new RegExp(`</${name}[\\t\\n\\f\\r />]`, 'giu');
			endTag.lastIndex = pattern.lastIndex;
			pattern.lastIndex = endTag.exec(markup)?.index ?? markup.length;
		}
	}
}

/**
 * Lists formatted `style` values in document order for comparison.
 */
function readStyleAttributes(markup: string) {
	const styles: string[] = [];

	for (const { name, value = '' } of readMarkup(markup)) {
		if (name?.toLowerCase() === 'style') {
			styles.push(unquote(value));
		}
	}

	return styles;
}

/**
 * Returns the matched token or, for an opening quote, the entire CSS string.
 * Returns `undefined` for an unterminated string. Scanning iteratively avoids
 * exhausting the regex engine’s stack on long strings.
 */
function readStyleToken(value: string, match: RegExpExecArray) {
	const [token, quote] = match;

	if (!quote) {
		return token;
	}

	const pattern =
		quote === '&quot;' ? /\\[\s\S]|&quot;/gu : /\\[\s\S]|&#x27;|'/gu;

	pattern.lastIndex = match.index + quote.length;

	for (let next = pattern.exec(value); next; next = pattern.exec(value)) {
		if (!next[0].startsWith('\\')) {
			return value.slice(match.index, pattern.lastIndex);
		}
	}

	return undefined;
}

/**
 * Reads a CSS string, comment, escape, or character reference at `index`.
 * Otherwise, returns one UTF-16 code unit.
 */
function readStyleUnit(value: string, index: number) {
	const character = value.charAt(index);

	if (!['&', "'", '/', '\\'].includes(character)) {
		return character;
	}

	STYLE_TOKEN_AT.lastIndex = index;
	const match = STYLE_TOKEN_AT.exec(value);
	return (match && readStyleToken(value, match)) ?? character;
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
	return /^["']/u.test(value) ? value.slice(1, -1) : value;
}

/**
 * Protects text and attributes the formatter could misread. Saves the original
 * `style` values for comparison and retries.
 */
function protectAttributes(html: string, keptStyles?: ReadonlySet<number>) {
	const text = html.toLowerCase();
	let prefix = 'vrs';

	// A change of case must never turn existing text into a placeholder.
	while (text.includes(prefix)) {
		prefix += '_';
	}

	const styles: string[] = [];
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

	const protectStyleTokens = (value: string) => {
		const pattern = new RegExp(STYLE_TOKEN);
		let result = '';
		let start = 0;

		for (
			let match = pattern.exec(value);
			match;
			match = pattern.exec(value)
		) {
			const token = readStyleToken(value, match);

			// Leave unmatched quotes and comments intact. Protect backslash
			// escapes only when they contain a character reference.
			if (
				!token ||
				token.startsWith('/*') ||
				(token.startsWith('\\') && !token.includes('&'))
			) {
				continue;
			}

			result += value.slice(start, match.index);
			// Use single quotes inside the double-quoted HTML attribute.
			result += match[1]
				? `'${createPlaceholder(token, token.length - 2)}'`
				: createPlaceholder(token, token.length);
			start = match.index + token.length;
			pattern.lastIndex = start;
		}

		return result + value.slice(start);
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
		const attribute = name.toLowerCase();

		// Count bare `style` attributes so the indexes match after formatting.
		if (attribute === 'style') {
			styles.push(value ?? '');
		}

		if (separator === undefined || value === undefined) {
			return match;
		}

		if (attribute === 'style') {
			if (keptStyles?.has(styles.length - 1)) {
				return renameAttribute(name, separator, value);
			}

			if (!value.includes('&')) {
				return match;
			}

			const text = unquote(value);

			if (!value.startsWith('"') || !canFormatEscapedStyle(text)) {
				return renameAttribute(name, separator, value);
			}

			return `${name}${separator}"${protectStyleTokens(text)}"`;
		}

		// The formatter treats names starting with `on` as event handlers,
		// trims token lists, and discards empty file types.
		const text = unquote(value);

		if (
			name.startsWith('on') ||
			EDGE_WHITESPACE.test(text) ||
			(attribute === 'accept' &&
				text
					.split(',')
					.some((type) => !type.trim() || EDGE_WHITESPACE.test(type)))
		) {
			return renameAttribute(name, separator, value);
		}

		return match;
	};

	const opener = `${prefix}at`;

	const restore = (formatted: string) => {
		if (tokens.length === 0) {
			return formatted.replaceAll(opener, '{@');
		}

		const pattern = new RegExp(
			`(['"]?)${prefix}(\\d+)_*${prefix}\\1`,
			'gu'
		);
		return formatted
			.replaceAll(pattern, (match, _quote, index: string) => {
				/* v8 ignore next -- @preserve */
				return tokens[Number(index)] ?? match;
			})
			.replaceAll(opener, '{@');
	};

	let result = '';
	let cursor = 0;

	for (const attribute of readMarkup(html)) {
		const { index, name, separator, text, value } = attribute;
		const replacement =
			name === undefined
				? opener
				: protectAttribute(text, name, separator, value);

		if (replacement !== text) {
			result += html.slice(cursor, index) + replacement;
			cursor = index + text.length;
		}
	}

	return { html: result + html.slice(cursor), restore, styles };
}

/**
 * Formats HTML and restores protected attribute names and CSS tokens.
 */
function formatMarkup(
	{ html, restore }: ReturnType<typeof protectAttributes>,
	indentWidth: number
) {
	return restore(
		format(html, 'index.html', {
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
	const markup = protectAttributes(html);
	const { styles } = markup;

	if (styles.length === 0) {
		return formatMarkup(markup, indentWidth);
	}

	const keptStyles = new Set<number>();
	const retry = () =>
		formatMarkup(protectAttributes(html, keptStyles), indentWidth);
	let formatted: string;

	try {
		formatted = formatMarkup(markup, indentWidth);
	} catch (error) {
		// Test each style in isolation and preserve the ones that fail. Report
		// the original error if the retry also fails.
		for (const [index, style] of styles.entries()) {
			try {
				formatMarkup(
					protectAttributes(`<i style=${style}></i>`),
					indentWidth
				);
			} catch {
				keptStyles.add(index);
			}
		}

		try {
			formatted = retry();
		} catch {
			throw error;
		}
	}

	// Compare after restoring placeholders to catch changes made during
	// restoration. Pair styles by index because the formatter preserves
	// attribute order. If the counts differ, keep all the original values.
	while (keptStyles.size < styles.length) {
		const formattedStyles = readStyleAttributes(formatted);
		const keptCount = keptStyles.size;

		for (const [index, style] of styles.entries()) {
			const formattedStyle =
				formattedStyles.length === styles.length
					? formattedStyles[index]
					: undefined;

			if (
				!keptStyles.has(index) &&
				(formattedStyle === undefined ||
					!changesOnlyLayout(unquote(style), formattedStyle))
			) {
				keptStyles.add(index);
			}
		}

		if (keptStyles.size === keptCount) {
			break;
		}

		formatted = retry();
	}

	return formatted;
}

/**
 * Formats rendered HTML to match Vitest’s snapshot style.
 */
export default function formatHTML(text: string, indentWidth = 2): string {
	try {
		// The formatter turns CR followed by CRLF into one CRLF. Vitest then
		// records a single break, which a CSS hex escape can consume entirely.
		const normalized = text.replaceAll(/(?<!\r)\r{2,}\n/gu, (breaks) =>
			'\n'.repeat(breaks.length - 1)
		);

		// A leading space keeps `---` from opening front matter.
		const html = normalized.startsWith('---')
			? ` ${normalized}`
			: normalized;

		// Trim only ASCII whitespace to preserve non-breaking spaces.
		// Lookbehind prevents repeated scans of the same run.
		return formatStyles(html, indentWidth).replaceAll(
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

const HTML_ESCAPES: Readonly<Record<string, string>> = {
	'&#x27;': "'",
	'&amp;': '&',
	'&gt;': '>',
	'&lt;': '<',
	'&quot;': '"',
};

/**
 * Decodes React’s character references once, turning `&amp;quot;` into
 * `&quot;`. Reports any ampersands outside those references.
 */
export default function decodeReactEscapes(text: string): {
	decoded: string;
	hasOtherAmpersands: boolean;
} {
	let hasOtherAmpersands = false;
	const decoded = text.replaceAll(/&(?:#?[a-zA-Z0-9]+;)?/gu, (reference) => {
		const character = HTML_ESCAPES[reference];

		if (character === undefined) {
			hasOtherAmpersands = true;
			return reference;
		}

		return character;
	});

	return { decoded, hasOtherAmpersands };
}

import { assert, expect, test } from 'vitest';
import formatHTML from './index.ts';

test('breaks block-level children onto indented lines', () => {
	expect(formatHTML('<ul><li>foo</li><li>bar</li></ul>'))
		.toMatchInlineSnapshot(`
		"<ul>
		  <li>foo</li>
		  <li>bar</li>
		</ul>"
	`);
});

test('formats void elements with a closing slash', () => {
	expect(formatHTML('<p>foo<br>bar</p>')).toMatchInlineSnapshot(
		`"<p>foo<br />bar</p>"`
	);
});

test('preserves leading and trailing non-breaking spaces', () => {
	expect(formatHTML('\u00A0foo\u00A0')).toBe('\u00A0foo\u00A0');
});

test('rejects malformed markup', () => {
	let result: unknown;

	try {
		formatHTML('<div><span>foo</div>');
	} catch (error) {
		result = error;
	}

	assert.instanceOf(result, SyntaxError);

	expect(result.cause).toBeTypeOf('string');
	expect(result.message.split('\n')[0]).toMatchInlineSnapshot(
		`"[vitest-react-serializer] Failed to format rendered component HTML:"`
	);
});

test('rejects an unclosed `<pre>` element', () => {
	expect(() => formatHTML('<pre>foo')).toThrow(SyntaxError);
});

test('rejects unclosed raw text elements', () => {
	expect(() => formatHTML('<script>foo(')).toThrow(SyntaxError);
});

test('preserves Unicode whitespace at the ends of class lists', () => {
	expect(
		formatHTML(
			'<b CLASS="foo\u00A0"></b><i class=\'\u2003foo\'></i><s class=\u00A0foo></s><u class="foo \v"></u>'
		)
	).toMatchInlineSnapshot(`
		"<b CLASS="foo\u00A0"></b><i class="\u2003foo"></i><s class="\u00A0foo"></s><u
		  class="foo \v"
		></u>"
	`);
});

test('preserves the case of hex colors in inline styles and style blocks', () => {
	expect(
		formatHTML(
			'<div style="color:#FFF;--foo:#Bar"><style>p{color:#ABCDEF}</style></div>'
		)
	).toMatchInlineSnapshot(`
		"<div style="color: #FFF; --foo: #Bar">
		  <style>
		    p {
		      color: #ABCDEF;
		    }
		  </style>
		</div>"
	`);
});

test('formats whitespace next to delimiters in inline styles', () => {
	expect(
		formatHTML('<div style="color : rgb( 1 , 2 , 3 ) ! important ;"></div>')
	).toMatchInlineSnapshot(
		`"<div style="color: rgb(1, 2, 3) !important"></div>"`
	);
});

test('keeps an inline style as written if formatting removes a space after a slash', () => {
	expect(formatHTML('<div style="width:/ 1px"></div>')).toMatchInlineSnapshot(
		`"<div style="width:/ 1px"></div>"`
	);
});

test('keeps an inline style as written if formatting drops an escaped space', () => {
	expect(
		formatHTML('<div style="--foo:bar\\ "></div>')
	).toMatchInlineSnapshot(`"<div style="--foo:bar\\ "></div>"`);
});

test('preserves styles that fail parsing or layout checks and formats the next one', () => {
	expect(
		formatHTML(
			'<div><p style></p><p style="--foo:$"></p><p style="width:1PX"></p><p style="color:red"></p></div>'
		)
	).toMatchInlineSnapshot(`
		"<div>
		  <p style></p>
		  <p style="--foo:$"></p>
		  <p style="width:1PX"></p>
		  <p style="color: red"></p>
		</div>"
	`);
});

test('keeps each line break before CRLF and preserves isolated carriage returns', () => {
	const input =
		'<b title="foo\rbar"></b><i style="font-family:-\\41\r\r\r\nbaz"></i>';

	expect(formatHTML(input)).toBe(
		'<b title="foo\rbar"></b><i\n  style="font-family:-\\41\n\n\nbaz"\n></i>'
	);
});

test('formats styles with spaces around `=` unless parsing or layout checks fail', () => {
	expect(formatHTML('<p style = "color:red"></p>')).toBe(
		'<p style="color: red"></p>'
	);
	expect(formatHTML('<p style = "width:1PX"></p>')).toBe(
		'<p style="width:1PX"></p>'
	);
	expect(formatHTML('<p style = "--foo:$"></p>')).toBe(
		'<p style="--foo:$"></p>'
	);
});

test('preserves the later style value when retrying with the first unchanged', () => {
	const input = String.raw`<pre style='foo:"\""'>STYLE='foo:url("bar")'</pre><b STYLE='foo:url("bar")'></b>"><pre style=""></pre>`;

	expect(formatHTML(input)).toContain(`<b\n  STYLE='foo:url("bar")'\n></b>`);
});

test('reports the original closing tag position when formatting fails twice', () => {
	const input = '<div><span style="--foo:$">bar</div>';
	let result: unknown;

	try {
		formatHTML(input);
	} catch (error) {
		result = error;
	}

	assert.instanceOf(result, SyntaxError);

	// Renaming the `style` attribute on retry shifts the closing tag.
	expect(result.cause).toContain(`pos: ${input.indexOf('</div>') + 1},`);
});

test('preserves character references outside strings in inline styles', () => {
	expect(
		formatHTML('<div style="--foo:bar&amp;baz;--bar:qux &lt; quux"></div>')
	).toMatchInlineSnapshot(
		`"<div style="--foo: bar&amp;baz; --bar: qux &lt; quux"></div>"`
	);
});

test('formats inline styles without decoding character references twice', () => {
	expect(
		formatHTML('<i style="background-image:url(foo?bar=&amp;quot;)"></i>')
	).toMatchInlineSnapshot(
		`"<i style="background-image: url(foo?bar=&amp;quot;)"></i>"`
	);
});

test('preserves unterminated CSS strings and formats valid inline styles', () => {
	expect(
		formatHTML(
			'<div><p style="color:red;--foo:&#x27;bar"></p><p style="--foo:&quot;bar\\&quot;"></p><p style="--foo:&quot;bar\nbaz&quot;"></p><p style="--foo:&quot;bar&quot;"></p></div>'
		)
	).toMatchInlineSnapshot(`
		"<div>
		  <p style="color:red;--foo:&#x27;bar"></p>
		  <p style="--foo:&quot;bar\\&quot;"></p>
		  <p
		    style="--foo:&quot;bar
		baz&quot;"
		  ></p>
		  <p style="--foo: &quot;bar&quot;"></p>
		</div>"
	`);
});

test('formats an unquoted style and preserves one with character references', () => {
	expect(formatHTML('<i style=color:red></i>')).toBe(
		'<i style="color: red"></i>'
	);
	expect(formatHTML('<i style=content:&quot;foo&quot;></i>')).toBe(
		'<i style="content:&quot;foo&quot;"></i>'
	);
});

test(
	'processes long styles with escaped strings without exhausting the stack',
	{ timeout: 20_000 },
	() => {
		// Test long runs of escapes and plain text with both quote styles.
		const path = '\\a'.repeat(3_500_000) + 'a'.repeat(5_000_000);
		const content = `&quot;${path}&quot;`;
		const url = `&#x27;${path}&#x27;`;

		expect(formatHTML(`<i style=content:${content}></i>`)).toBe(
			`<i\n  style="content:${content}"\n></i>`
		);
		expect(formatHTML(`<i style="background-image:url(${url})"></i>`)).toBe(
			`<i\n  style="background-image: url(${url})"\n></i>`
		);
	}
);

test('normalizes ASCII whitespace between inline style tokens', () => {
	const input = '<i style="color:\tred;\nmargin:\f0;\rwidth:1px"></i>';

	expect(formatHTML(input)).toBe(
		'<i style="color: red; margin: 0; width: 1px"></i>'
	);
});

test('measures a protected attribute name at its original width', () => {
	const value = 'x'.repeat(50);

	expect(formatHTML(`<i onanimationiteration="${value}"></i>`)).toBe(
		`<i\n  onanimationiteration="${value}"\n></i>`
	);
});

test('measures a quoted style string at its original width', () => {
	const url = `&quot;${'a'.repeat(28)}&quot;`;

	expect(formatHTML(`<i style="background-image:url(${url})"></i>`)).toBe(
		`<i style="background-image: url(${url})"></i>`
	);
});

test('formats and protects uppercase `STYLE` attributes', () => {
	const invalid = '<p STYLE="--foo:)"></p>';

	expect(formatHTML(invalid)).toBe(invalid);
	expect(formatHTML('<p STYLE="--foo:bar"></p>')).toBe(
		'<p STYLE="--foo: bar"></p>'
	);
});

test('keeps quotes inside CSS strings and comments when comparing style tokens', () => {
	expect(
		formatHTML(String.raw`<p style="--foo:&quot;foo\&quot;,bar&quot;"></p>`)
	).toBe(String.raw`<p style="--foo: &quot;foo\&quot;,bar&quot;"></p>`);
	expect(
		formatHTML(String.raw`<p style="--foo:&#x27;foo\&#x27;,bar&#x27;"></p>`)
	).toBe(String.raw`<p style="--foo: &#x27;foo\&#x27;,bar&#x27;"></p>`);
	expect(
		formatHTML(`<p style="--foo:&quot;foo'bar&quot;,'foo&quot;bar'"></p>`)
	).toBe(`<p style="--foo: &quot;foo'bar&quot;, 'foo&quot;bar'"></p>`);
	expect(
		formatHTML(`<p style="--foo:'foo&quot;bar',&quot;foo'bar&quot;"></p>`)
	).toBe(`<p style="--foo: 'foo&quot;bar', &quot;foo'bar&quot;"></p>`);
	expect(
		formatHTML(`<p style="--foo:/*&quot;*/url(foo)'foo&quot;bar'"></p>`)
	).toBe(`<p style="--foo: /*&quot;*/ url(foo)'foo&quot;bar'"></p>`);
});

test('preserves all styles when formatting changes the attribute count', () => {
	const raw = String.raw`<p style='content:"a\"b"'></p>`;
	const sibling = '<b style="color:red;margin:0"></b>';

	expect(formatHTML(sibling + raw)).toBe(sibling + raw);
	expect(formatHTML(sibling)).toBe('<b style="color: red; margin: 0"></b>');
});

test('ignores quotes in comments in inline styles', () => {
	expect(
		formatHTML(
			'<div style="--foo:bar /* baz&#x27;s */ qux;font-family:&quot;quux&quot;"></div>'
		)
	).toMatchInlineSnapshot(`
		"<div
		  style="--foo: bar /* baz&#x27;s */ qux; font-family: &quot;quux&quot;"
		></div>"
	`);
});

test('keeps an inline style as written if an ampersand isn’t protected', () => {
	const bare = '<p style="--foo:&"></p>';

	expect(formatHTML(bare)).toBe(bare);
	expect(
		formatHTML(
			'<div><p style="--foo:&#34;"></p><p style="--foo:bar\\&#34;baz"></p><p style="color:red;/*&#42;&#47;color:blue;/**/"></p><p style="content:&quot;foo&#34;bar&quot;"></p><p style="content:&quot;foo&quot;"></p></div>'
		)
	).toMatchInlineSnapshot(`
		"<div>
		  <p style="--foo:&#34;"></p>
		  <p style="--foo:bar\\&#34;baz"></p>
		  <p style="color:red;/*&#42;&#47;color:blue;/**/"></p>
		  <p style="content:&quot;foo&#34;bar&quot;"></p>
		  <p style="content: &quot;foo&quot;"></p>
		</div>"
	`);
});

test('restores CSS references next to text that resembles a placeholder', () => {
	expect(
		formatHTML('<p style="background-image:url(foo?bar=1&amp;attr=2)"></p>')
	).toBe('<p style="background-image: url(foo?bar=1&amp;attr=2)"></p>');
});

test('preserves a literal template opener after a less-than sign', () => {
	const html = '<div><{@foo}></div>';

	expect(formatHTML(html)).toBe(html);
});

test('locates styles after preformatted markup', () => {
	const suffix = '<p style="width:1PX"></p>';
	const uppercase = '<PRE><!-- foo --!></PRE>';
	const child = '<pre><prefoo/></pre>';

	expect(formatHTML(uppercase + suffix)).toBe(
		`<pre><!-- foo --!></pre>${suffix}`
	);
	expect(formatHTML(child + suffix)).toBe(child + suffix);
	expect(formatHTML(`<pre/>${suffix}`)).toBe(`<pre />${suffix}`);
});

test('protects styles and text after unexpected markup in `<pre>`', () => {
	const suffix = '</pre><p style="width:1PX">{@foo a;}</p>';
	const nested = `<pre><pre></pre><!--${suffix}`;
	const empty = `<pre><!-->${suffix}`;
	const dash = `<pre><!--->${suffix}`;
	const bang = `<pre><!-- foo --!>${suffix}`;
	const doubleBang = `<pre><!-- --!!>${suffix}`;
	const cdata = `<pre><![CDATA[foo>${suffix}`;
	const instruction = `<pre><?foo <textarea>${suffix}`;

	expect(formatHTML(nested)).toBe(nested);
	expect(formatHTML(empty)).toBe(empty);
	expect(formatHTML(dash)).toBe(dash);
	expect(formatHTML(bang)).toBe(bang);
	expect(formatHTML(doubleBang)).toBe(doubleBang);
	expect(formatHTML(cdata)).toBe(cdata);
	expect(formatHTML(instruction)).toBe(instruction);
});

test('protects styles after a malformed `<pre>` tag', () => {
	const html = '<pre<b><?foo <textarea></pre><p style="width:1PX"></p>';

	expect(formatHTML(html)).toBe(
		'<pre <b><?foo <textarea></pre><p style="width:1PX"></p>'
	);
});

test('preserves empty entries in `accept` lists', () => {
	const uppercase = '<input ACCEPT=".png,,.jpg" />';
	const spaces = '<input accept=".png, ,.jpg" />';

	expect(formatHTML(uppercase)).toBe(uppercase);
	expect(formatHTML(spaces)).toBe(spaces);
});

test('preserves inline styles after SVG CDATA sections', () => {
	const html = '<svg><![CDATA[<textarea>]]></svg><p style="width:1PX"></p>';

	expect(formatHTML(html)).toBe(html);
});

test('preserves inline styles after consecutive `<textarea>` elements', () => {
	const html =
		'<textarea>foo</textarea><textarea>bar</textarea><p style="width:1PX"></p>';

	expect(formatHTML(html)).toBe(html);
});

test('ignores tag-like text when locating styles', () => {
	const suffix = '<p style="width:1PX"></p>"<br>';
	const expected = '<p style="width:1PX"></p>"<br />';
	const doctype = '<!DOCTYPE html SYSTEM "<textarea>">';
	const joinedDoctype = '<!doctypehtml "<textarea>">';
	const openQuote = '<!-- <b title=" -->';
	const earlyClose = '<!--><textarea> -->';
	const script = "<script>const foo = '<b title=\"';</script>";
	const unquotedSource =
		"<script src=/foo/>const foo = '<b title=\"';</script>";
	const style = `<style>p::before{content:'<b title="'}</style>`;
	const textarea = '<textarea><b title="</textarea>';
	const uppercase = '<TEXTAREA><b title="</TextArea>';

	expect(formatHTML(doctype + suffix)).toContain(expected);
	expect(formatHTML(joinedDoctype + suffix)).toContain(expected);
	expect(formatHTML(openQuote + suffix)).toContain(expected);
	expect(formatHTML(earlyClose + suffix)).toContain(expected);
	expect(formatHTML(script + suffix)).toContain(expected);
	expect(formatHTML(unquotedSource + suffix)).toContain(expected);
	expect(formatHTML(style + suffix)).toContain(expected);
	expect(formatHTML(textarea + suffix)).toContain(expected);
	expect(formatHTML(uppercase + suffix)).toContain(expected);
});

test('preserves text resembling a `style` attribute in a script string', () => {
	expect(
		formatHTML(
			'<script>const foo = \'<b style="font-family:&quot;bar&quot;">\';</script>'
		)
	).toMatchInlineSnapshot(`
		"<script>
		  const foo = '<b style="font-family:&quot;bar&quot;">';
		</script>"
	`);
});

test('keeps an inline style with escaped spaces on one line', () => {
	expect(
		formatHTML(
			'<div style="--y:&amp;;--x:a\\ b\\ c\\ d\\ e\\ f\\ g\\ h\\ i\\ j\\ k\\ l\\ m\\ n"></div>'
		)
	).toMatchInlineSnapshot(
		`"<div style="--y: &amp;; --x: a\\ b\\ c\\ d\\ e\\ f\\ g\\ h\\ i\\ j\\ k\\ l\\ m\\ n"></div>"`
	);
});

test('preserves escaped character references in inline styles', () => {
	expect(
		formatHTML('<div style="--foo:bar\\&quot;baz\\&amp;qux"></div>')
	).toMatchInlineSnapshot(
		`"<div style="--foo: bar\\&quot;baz\\&amp;qux"></div>"`
	);
});

test('keeps the semicolon of an escaped character reference at the end of a style', () => {
	expect(formatHTML('<div style="--foo:bar\\&#x27;"></div>')).toBe(
		'<div style="--foo: bar\\&#x27;"></div>'
	);
	expect(formatHTML('<div style="--foo:bar\\&amp;"></div>')).toBe(
		'<div style="--foo: bar\\&amp;"></div>'
	);
	expect(formatHTML('<div style="--foo:bar\\&gt;"></div>')).toBe(
		'<div style="--foo: bar\\&gt;"></div>'
	);
	expect(formatHTML('<div style="--foo:bar\\&lt;"></div>')).toBe(
		'<div style="--foo: bar\\&lt;"></div>'
	);
	expect(formatHTML('<div style="--foo:bar\\&quot;"></div>')).toBe(
		'<div style="--foo: bar\\&quot;"></div>'
	);
});

test('preserves text that resembles inline style placeholders', () => {
	expect(
		formatHTML(
			'<p>vrs0vrs vrs_0vrs_</p><div style="font-family:&quot;foo&quot;"></div>'
		)
	).toMatchInlineSnapshot(
		`"<p>vrs0vrs vrs_0vrs_</p><div style="font-family: &quot;foo&quot;"></div>"`
	);
});

test('preserves `on` before escaped characters in inline styles', () => {
	expect(
		formatHTML(
			'<div style="--foo:version&gt;=&quot;2&quot;;--bar:on&gt;=" onclick="foo(1 &lt; 2)"></div>'
		)
	).toMatchInlineSnapshot(`
		"<div
		  style="--foo: version&gt;=&quot;2&quot;; --bar: on&gt;="
		  onclick="foo(1 &lt; 2)"
		></div>"
	`);
});

test('preserves text in attributes starting with `on`', () => {
	expect(
		formatHTML(
			'<div hidden on=foo:bar onbegin=\'foo  bar\' onboarding="Step 1: Welcome!"></div>'
		)
	).toMatchInlineSnapshot(`
		"<div
		  hidden
		  on="foo:bar"
		  onbegin="foo  bar"
		  onboarding="Step 1: Welcome!"
		></div>"
	`);
});

test('preserves raw event handlers and their HTML escaping', () => {
	expect(
		formatHTML(
			'<button onblur="foo &&  bar" onclick="foo( bar )" onfocus="foo( \'bar\' )" oninput="foo( &quot;bar&quot; )"></button>'
		)
	).toMatchInlineSnapshot(`
		"<button
		  onblur="foo &&  bar"
		  onclick="foo( bar )"
		  onfocus="foo( 'bar' )"
		  oninput="foo( &quot;bar&quot; )"
		></button>"
	`);
});

test('preserves handler-like text in text nodes and attribute values', () => {
	expect(
		formatHTML(
			'<p title=\' onclick="foo(&quot;&lt;b&gt;&quot;)"\'> onclick="foo(&quot;&lt;b&gt;&quot;)"</p>'
		)
	).toMatchInlineSnapshot(`
		"<p title=' onclick="foo(&quot;&lt;b&gt;&quot;)"'>
		  onclick="foo(&quot;&lt;b&gt;&quot;)"
		</p>"
	`);
});

test('preserves handler-like text in comments and raw text elements', () => {
	expect(
		formatHTML('<!-- <b onclick="foo(&quot;--&gt;  bar&quot;)"> -->')
	).toMatchInlineSnapshot(
		`"<!-- <b onclick="foo(&quot;--&gt;  bar&quot;)"> -->"`
	);
	expect(
		formatHTML(
			'<textarea><b onclick="foo(&quot;&lt;/textarea&gt;  bar&quot;)"></textarea>'
		)
	).toMatchInlineSnapshot(
		`"<textarea><b onclick="foo(&quot;&lt;/textarea&gt;  bar&quot;)"></textarea>"`
	);
	expect(
		formatHTML(
			'<script>foo(\' onclick="bar(&quot;&lt;/script&gt;  baz&quot;)"\');</script>'
		)
	).toMatchInlineSnapshot(`
		"<script>
		  foo(' onclick="bar(&quot;&lt;/script&gt;  baz&quot;)"');
		</script>"
	`);
});

test('preserves attribute values and CSS after self-closing SVG scripts and styles', () => {
	expect(
		formatHTML(
			'<svg><script>foo(\' onclick="bar(&quot;&lt;/script&gt;  baz&quot;)"\');</script><script/><g onfoo="foo  bar"></g><style/><g onfoo="foo  bar"></g></svg>'
		)
	).toMatchInlineSnapshot(`
		"<svg>
		  <script>
		    foo(' onclick="bar(&quot;&lt;/script&gt;  baz&quot;)"');
		  </script>
		  <script />
		  <g onfoo="foo  bar"></g>
		  <style />
		  <g onfoo="foo  bar"></g>
		</svg>"
	`);
	expect(
		formatHTML(
			'<svg><script/><style>p::before { content: \'</script> <b onclick="foo( &quot;bar&quot; )">\'; }</style></svg>'
		)
	).toMatchInlineSnapshot(`
		"<svg>
		  <script />
		  <style>
		    p::before {
		      content: "</script> <b onclick=\\"foo( &quot;bar&quot; )\\">";
		    }
		  </style>
		</svg>"
	`);
});

test('treats a slash that ends an unquoted value as part of the value', () => {
	expect(
		formatHTML(
			'<script src=/foo/>const bar = \'<b onclick="baz( &quot;qux&quot; )">\';</script>'
		)
	).toMatchInlineSnapshot(`
		"<script src="/foo/">
		  const bar = '<b onclick="baz( &quot;qux&quot; )">';
		</script>"
	`);
	expect(
		formatHTML(
			'<style media=/foo/>p::before { content: \'<b onclick="baz( &quot;qux&quot; )">\'; }</style>'
		)
	).toMatchInlineSnapshot(`
		"<style media="/foo/">
		  p::before {
		    content: "<b onclick=\\"baz( &quot;qux&quot; )\\">";
		  }
		</style>"
	`);
	expect(
		formatHTML('<svg><script src="/foo/"/><g onbar="baz  qux"></g></svg>')
	).toMatchInlineSnapshot(`
		"<svg>
		  <script src="/foo/" />
		  <g onbar="baz  qux"></g>
		</svg>"
	`);
});

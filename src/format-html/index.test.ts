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

test('preserves text that resembles inline style placeholders', () => {
	expect(
		formatHTML(
			'<p>vrs0vrs</p><div style="font-family:&quot;foo&quot;"></div>'
		)
	).toMatchInlineSnapshot(
		`"<p>vrs0vrs</p><div style="font-family: &quot;foo&quot;"></div>"`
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

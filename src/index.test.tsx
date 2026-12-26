import type { ReactNode } from 'react';
import { createElement, lazy, Suspense, use } from 'react';
import { renderToStaticMarkup, renderToString } from 'react-dom/server';
import { assert, beforeAll, expect, expectTypeOf, test, vi } from 'vitest';
import serializer, * as exports from './index.ts';

const TEST_JSX = (
	<ul>
		<li>foo</li>
		<li>bar</li>
	</ul>
);

beforeAll(() => {
	expect.addSnapshotSerializer(serializer);
});

test('exposes correct public API', () => {
	expectTypeOf(serializer).toEqualTypeOf<{
		readonly serialize: (
			value: unknown,
			config?: { readonly indent?: string; readonly min?: boolean },
			indentation?: string
		) => string;
		readonly test: (value: unknown) => boolean;
	}>();

	expect({ ...exports }).toMatchInlineSnapshot(`
		{
		    "default": {
		        "serialize": [Function],
		        "test": [Function],
		    },
		}
	`);
});

test('identifies React elements', () => {
	expect(serializer.test(<div />)).toBe(true);
	expect(serializer.test('div')).toBe(false);
});

test.each([
	['an `Error`', new Error('Expected component error')],
	[
		'an `Error` that mentions suspension',
		new Error('Request suspended while responding to synchronous input'),
	],
	['a string', 'foo'],
	['an object', { foo: 'bar' }],
	['`null`', null],
	['`undefined`', undefined],
])('rethrows %s from a component', (_label, error) => {
	const ThrowsAtRuntime = () => {
		throw error;
	};

	let result: unknown = Symbol('no error');

	try {
		serializer.serialize(<ThrowsAtRuntime />);
	} catch (caughtError) {
		result = caughtError;
	}

	expect(result).toBe(error);
});

test('rejects async components', () => {
	const AsyncComponent = async () => {
		await Promise.resolve();

		return <strong>foo</strong>;
	};

	expect(() => serializer.serialize(<AsyncComponent />)).toThrow(TypeError);
});

test('rejects lazy components even after they load', async () => {
	const component = Promise.resolve({ default: () => <strong>foo</strong> });
	const load = vi.fn<() => typeof component>().mockReturnValue(component);
	const LazyComponent = lazy(load);
	const element = <LazyComponent />;

	renderToStaticMarkup(<Suspense>{element}</Suspense>);
	await component;

	expect(renderToString(element)).toBe('<strong>foo</strong>');
	expect(() => serializer.serialize(element)).toThrow(TypeError);
});

test('rejects components that suspend', () => {
	const SuspendsAtRuntime = () => use(Promise.resolve(<strong>foo</strong>));

	let result: unknown;

	try {
		serializer.serialize(<SuspendsAtRuntime />);
	} catch (error) {
		result = error;
	}

	assert.instanceOf(result, TypeError);

	expect(result.cause).toBeInstanceOf(Error);
	expect(result.message.split('\n')[0]).toMatchInlineSnapshot(
		`"[vitest-react-serializer] Failed to render component. Snapshot serializers run synchronously, but a component suspended:"`
	);
});

test('rejects promises passed as children', () => {
	const promisedChild = Promise.resolve(<strong>foo</strong>);

	expect(() =>
		serializer.serialize(<div>{promisedChild}</div>)
	).toThrowErrorMatchingInlineSnapshot(
		`[TypeError: [vitest-react-serializer] Failed to render component. Promise children can’t be serialized because synchronous access to their values isn’t guaranteed]`
	);
});

test('rejects resolved promises passed as children', async () => {
	const promisedChild = Promise.resolve(<strong>foo</strong>);

	renderToStaticMarkup(<Suspense>{promisedChild}</Suspense>);
	await promisedChild;

	const element = <div>{promisedChild}</div>;

	expect(renderToString(element)).toBe('<div><strong>foo</strong></div>');
	expect(() =>
		serializer.serialize(element)
	).toThrowErrorMatchingInlineSnapshot(
		`[TypeError: [vitest-react-serializer] Failed to render component. Promise children can’t be serialized because synchronous access to their values isn’t guaranteed]`
	);
});

test('rejects a promise child before rendering an earlier sibling that would throw', () => {
	const ThrowsAtRuntime = () => {
		throw new Error('Expected component error');
	};

	const element = (
		<div>
			<ThrowsAtRuntime />
			{Promise.resolve('foo')}
		</div>
	);

	expect(() => renderToString(element)).toThrow('Expected component error');
	expect(() => serializer.serialize(element)).toThrow('Promise children');
});

test('renders children from single-use iterables', () => {
	const iterator = new Map([
		['foo', <li key="foo">foo</li>],
		['bar', <li key="bar">bar</li>],
	]).values();

	// Avoid React’s iterator warning while keeping the iterable single-use.
	const items = { [Symbol.iterator]: () => iterator };

	expect(serializer.serialize(<ul>{items}</ul>)).toMatchInlineSnapshot(`
		"<ul>
		  <li>foo</li>
		  <li>bar</li>
		</ul>"
	`);
});

test('serializes synchronous `Suspense` content', () => {
	expect(
		serializer.serialize(
			<Suspense fallback={<em>bar</em>}>
				<strong>foo</strong>
			</Suspense>
		)
	).toMatchInlineSnapshot(`"<strong>foo</strong>"`);
});

test('rejects `Suspense` fallbacks inside components', () => {
	const SuspendsAtRuntime = () => use(new Promise<string>(() => {}));

	const Page = () => (
		<Suspense fallback={<em>foo</em>}>
			<SuspendsAtRuntime />
		</Suspense>
	);

	expect(() => serializer.serialize(<Page />)).toThrow(TypeError);
});

test('rejects `Suspense` fallbacks for errors that mention suspension', () => {
	const ThrowsAtRuntime = () => {
		throw new Error(
			'Request suspended while responding to synchronous input'
		);
	};

	expect(() =>
		serializer.serialize(
			<Suspense fallback={<em>foo</em>}>
				<ThrowsAtRuntime />
			</Suspense>
		)
	).toThrowErrorMatchingInlineSnapshot(`
		[TypeError: [vitest-react-serializer] Failed to render component. \`Suspense\` fallbacks can’t be serialized because they conceal suspended or failed renders:

		Switched to client rendering because the server rendering errored:

		Request suspended while responding to synchronous input]
	`);
});

test('formats rendered components as indented HTML', () => {
	const Button = () => {
		const handleClick = () => {
			alert('You clicked me!');
		};

		return (
			<button type="button" onClick={handleClick}>
				Click me
			</button>
		);
	};

	const Form = () => (
		<form
			action="/login"
			method="post"
			name="login"
			autoComplete="on"
			noValidate
		>
			<div className="form-field">
				<label htmlFor="username">
					Email address
					<input
						id="username"
						type="email"
						name="username"
						autoComplete="username webauthn"
						required
						autoFocus
					/>
				</label>
			</div>
			<button type="submit">Continue</button>
			<footer>
				<p className="form-notice">
					Don’t have an account?{' '}
					<a className="form-notice-link" href="/sign-up">
						Sign up
					</a>
					.
				</p>
			</footer>
		</form>
	);

	const Profile = () => (
		<section>
			<h1>Hedy Lamarr</h1>
			<ul>
				<li>
					<strong>Profession:</strong> Actress and inventor
				</li>
				<li>
					<strong>Awards:</strong> National Inventors Hall of Fame
				</li>
				<li>
					<strong>Born:</strong> November 9, 1914
				</li>
			</ul>
			<p>
				Hedy Lamarr was an Austrian-born American actress and inventor
				who pioneered early techniques for spread spectrum
				communications.
			</p>
		</section>
	);

	const Signature = () => (
		<footer>
			<address>
				Hedy Lamarr Foundation
				<br />
				Vienna, Austria
			</address>
			<hr />
			<img src="logo.svg" alt="Hedy Lamarr Foundation" loading="lazy" />
		</footer>
	);

	expect(<Button />).toMatchInlineSnapshot(
		`<button type="button">Click me</button>`
	);

	expect(<Form />).toMatchInlineSnapshot(`
		<form
		    name="login"
		    autoComplete="on"
		    noValidate=""
		    action="/login"
		    method="post"
		>
		    <div class="form-field">
		        <label for="username">Email address<input
		                id="username"
		                type="email"
		                autoComplete="username webauthn"
		                required=""
		                autofocus=""
		                name="username"
		            /></label>
		    </div>
		    <button type="submit">Continue</button>
		    <footer>
		        <p class="form-notice">
		            Don’t have an account? <a
		                class="form-notice-link"
		                href="/sign-up"
		            >Sign up</a>.
		        </p>
		    </footer>
		</form>
	`);

	expect(<Profile />).toMatchInlineSnapshot(`
		<section>
		    <h1>Hedy Lamarr</h1>
		    <ul>
		        <li><strong>Profession:</strong> Actress and inventor</li>
		        <li><strong>Awards:</strong> National Inventors Hall of Fame</li>
		        <li><strong>Born:</strong> November 9, 1914</li>
		    </ul>
		    <p>
		        Hedy Lamarr was an Austrian-born American actress and inventor who
		        pioneered early techniques for spread spectrum communications.
		    </p>
		</section>
	`);

	expect(<Signature />).toMatchInlineSnapshot(`
		<footer>
		    <address>Hedy Lamarr Foundation<br />Vienna, Austria</address>
		    <hr /><img
		        src="logo.svg"
		        alt="Hedy Lamarr Foundation"
		        loading="lazy"
		    />
		</footer>
	`);
});

test('respects `snapshotFormat.indent` in external snapshots', () => {
	expect({ list: TEST_JSX }).toMatchSnapshot();
});

test('renders React elements as HTML in file snapshots', async () => {
	await expect(TEST_JSX).toMatchFileSnapshot(
		'./__snapshots__/list.html.snap'
	);
});

test('preserves attributes when leading dashes resemble front matter', () => {
	const style: Record<string, string> = { '--foo': '$' };
	const element = (
		<>
			---
			<pre>
				---
				<i style={{ width: '1PX' }} />
				<i style={style} />
				{createElement('my-el', { onfoo: 'foo  bar' })}
				<i className={'\u00A0foo'} />
			</pre>
		</>
	);

	expect(serializer.serialize(element, { min: true })).toBe(
		renderToString(element)
	);
	expect(element).toMatchInlineSnapshot(
		`---<pre>---<i style="width:1PX"></i><i style="--foo:$"></i><my-el onfoo="foo  bar"></my-el><i class="\u00A0foo"></i></pre>`
	);
});

test('keeps words separated across a carriage return between dashes', () => {
	expect(
		<>
			{'---\r---'}
			<b />
		</>
	).toMatchInlineSnapshot(`--- ---<b></b>`);
});

test('preserves text that resembles a template tag', () => {
	expect(<p>{'{@'}</p>).toMatchInlineSnapshot(`<p>{@</p>`);
	expect(<code>{'{@link "foo"} vrsat'}</code>).toMatchInlineSnapshot(
		`<code>{@link &quot;foo&quot;} vrsat</code>`
	);
	expect(<p>{'{@foo a;}'}</p>).toMatchInlineSnapshot(`<p>{@foo a;}</p>`);
});

test('puts the space after the comma in an `accept` attribute', () => {
	expect(<input accept=".png ,.jpg" />).toMatchInlineSnapshot(
		`<input accept=".png, .jpg" />`
	);
});

test('preserves empty file types and Unicode whitespace in token lists', () => {
	expect(<a rel={' \u00A0foo'} />).toMatchInlineSnapshot(
		`<a rel=" \u00A0foo"></a>`
	);
	expect(<input accept=".png,,.jpg," />).toMatchInlineSnapshot(
		`<input accept=".png,,.jpg," />`
	);
	expect(<input accept={'.png\u00A0,\u2003.jpg'} />).toMatchInlineSnapshot(
		`<input accept=".png\u00A0,\u2003.jpg" />`
	);
	expect(<input accept={'.png,\u0085.jpg'} />).toMatchInlineSnapshot(
		`<input accept=".png,\u0085.jpg" />`
	);
});

test('preserves Unicode whitespace at the ends of class lists', () => {
	expect(<p className={'foo\u00A0 '} />).toMatchInlineSnapshot(
		`<p class="foo\u00A0 "></p>`
	);
	expect(<p className={'\u0085foo'} />).toMatchInlineSnapshot(
		`<p class="\u0085foo"></p>`
	);

	const element = (
		<>
			<p className={'\u00A0foo'} />
			<p className={'foo \u2003'} />
			<p className={'\tfoo\nbar\fbaz\r qux\u00A0'} />
			<p className={' \tfoo\u00A0bar\u2003baz\n'} />
		</>
	);

	expect(serializer.serialize(element, { min: true })).toBe(
		renderToString(element)
	);
	expect(element).toMatchInlineSnapshot(`
		<p class="\u00A0foo"></p><p class="foo \u2003"></p><p
		    class="\tfoo
		bar\fbaz
		 qux\u00A0"
		></p><p class="foo\u00A0bar\u2003baz"></p>
	`);
});

test('keeps CSS tokens separate after a hexadecimal escape', () => {
	expect(<i style={{ fontFamily: '-\\41  foo' }} />).toMatchInlineSnapshot(
		`<i style="font-family:-\\41  foo"></i>`
	);
	expect(<i style={{ fontFamily: '-\\4a  foo' }} />).toMatchInlineSnapshot(
		`<i style="font-family:-\\4a  foo"></i>`
	);
	expect(
		<i style={{ fontFamily: '-\\00004A  foo' }} />
	).toMatchInlineSnapshot(`<i style="font-family:-\\00004A  foo"></i>`);
});

test('treats CRLF as one line break after a hexadecimal CSS escape', () => {
	expect(<i style={{ color: 'a\\41\r\nb c' }} />).toMatchInlineSnapshot(`
		<i
		    style="color:a\\41
		b c"
		></i>
	`);
});

test('keeps CSS tokens separate across a carriage return followed by CRLF', () => {
	expect(<i style={{ fontFamily: '-\\41\r\r\nfoo' }} />)
		.toMatchInlineSnapshot(`
		<i
		    style="font-family:-\\41

		foo"
		></i>
	`);
});

test('preserves quoted strings in inline styles', () => {
	const element = (
		<div
			style={{
				backgroundImage: 'image-set("foo.png" 1x)',
				fontFamily: '"Helvetica Neue", \'Segoe UI\', sans-serif',
			}}
		/>
	);

	expect(serializer.serialize(element, { min: true })).toBe(
		renderToString(element)
	);
	expect(element).toMatchInlineSnapshot(`
		<div
		    style="background-image: image-set(&quot;foo.png&quot; 1x); font-family: &quot;Helvetica Neue&quot;, &#x27;Segoe UI&#x27;, sans-serif"
		></div>
	`);
});

test('keeps inline styles as written if the decoded CSS fails to parse', () => {
	const style: Record<string, string> = { '--foo': '"bar', 'color': 'red' };
	const element = (
		<>
			<i style={style} />
			<i style={{ color: '&foo' }} />
		</>
	);

	expect(serializer.serialize(element, { min: true })).toBe(
		renderToString(element)
	);
	expect(element).toMatchInlineSnapshot(
		`<i style="--foo:&quot;bar;color:red"></i><i style="color:&amp;foo"></i>`
	);
});

test('keeps raw inline styles as written if an ampersand isn’t protected', () => {
	const referenceStyle: Record<string, string> = { '--foo': '<' };
	const commentStyle: Record<string, string> = {
		'--foo': '1 /* bar & baz */',
		'color': 'red',
	};
	const element = (
		<>
			<p style={referenceStyle} />
			<p style={commentStyle} />
			<div
				dangerouslySetInnerHTML={{
					__html: '<p style=\'--foo:&lt;\'></p><p style=\'--foo:&lt;;color:red\'></p><p style=\'font-family: &quot;foo bar&quot;\'></p><p style="font-family: &#34;foo bar&#34;"></p><p style=font-family:&quot;foo&quot;></p><p style="--foo:&quot;bar&#34; &#x27;&quot;  ,  &#x27;"></p><p style="--foo:&quot;bar&#34;/*&quot;  ,  baz*/"></p>',
				}}
			/>
		</>
	);

	expect(serializer.serialize(element, { min: true })).toBe(
		renderToString(element)
	);
	expect(element).toMatchInlineSnapshot(`
		<p style="--foo: &lt;"></p><p
		    style="--foo:1 /* bar &amp; baz */;color:red"
		></p><div>
		    <p style="--foo:&lt;"></p>
		    <p style="--foo:&lt;;color:red"></p>
		    <p style="font-family: &quot;foo bar&quot;"></p>
		    <p style="font-family: &#34;foo bar&#34;"></p>
		    <p style="font-family:&quot;foo&quot;"></p>
		    <p style="--foo:&quot;bar&#34; &#x27;&quot;  ,  &#x27;"></p>
		    <p style="--foo:&quot;bar&#34;/*&quot;  ,  baz*/"></p>
		</div>
	`);
});

test('preserves CSS unit case, non-ASCII whitespace, and declaration separators', () => {
	const blockStyle: Record<string, string> = {
		'--foo': 'a{}',
		'color': 'red',
	};
	const element = (
		<>
			<p style={blockStyle} />
			<p style={{ fontFamily: 'foo\u0085' }} />
			<p style={{ width: '1PX' }} />
			<p style={{ color: 'red' }} />
			<div
				dangerouslySetInnerHTML={{
					__html: '<p style="--foo:a{};color:red"></p>',
				}}
			/>
		</>
	);

	expect(serializer.serialize(element, { min: true })).toBe(
		renderToString(element)
	);
	expect(element).toMatchInlineSnapshot(`
		<p style="--foo:a{};color:red"></p><p style="font-family:foo\u0085"></p><p
		    style="width:1PX"
		></p><p style="color: red"></p><div><p style="--foo:a{};color:red"></p></div>
	`);
});

test('removes whitespace next to semicolons and brackets in inline styles', () => {
	const element = (
		<>
			<p style={{ gridTemplateColumns: '[ foo ] 1fr' }} />
			<div
				dangerouslySetInnerHTML={{
					__html: '<p style="color:red ;width:1px"></p>',
				}}
			/>
		</>
	);

	expect(serializer.serialize(element, { min: true })).toBe(
		renderToString(element)
	);
	expect(element).toMatchInlineSnapshot(`
		<p style="grid-template-columns: [foo] 1fr"></p><div>
		    <p style="color: red; width: 1px"></p>
		</div>
	`);
});

test('removes a single trailing semicolon from inline styles', () => {
	const element = (
		<div
			dangerouslySetInnerHTML={{
				__html: '<i style=";"></i><i style="  ; "></i><i style="@media all{};"></i><i style="color:red;"></i><i style="--foo:{bar:baz;};"></i><i style=";color:red"></i><i style="color:red;;"></i>',
			}}
		/>
	);

	expect(serializer.serialize(element, { min: true })).toBe(
		renderToString(element)
	);
	expect(element).toMatchInlineSnapshot(`
		<div>
		    <i style=""></i><i style=""></i><i style="@media all {}"></i><i
		        style="color: red"
		    ></i><i style="--foo: {bar:baz; }"></i><i style=";color:red"></i><i
		        style="color:red;;"
		    ></i>
		</div>
	`);
});

test('keeps an inline style as written if the CSS parser rejects it', () => {
	const markupStyle: Record<string, string> = { '--foo': '<!--' };
	const symbolStyle: Record<string, string> = { '--foo': '$' };
	const element = (
		<>
			<p style={markupStyle} />
			<p style={symbolStyle} />
			<p style={{ color: 'red' }} />
		</>
	);

	expect(serializer.serialize(element, { min: true })).toBe(
		renderToString(element)
	);
	expect(element).toMatchInlineSnapshot(`
		<p style="--foo:&lt;!--"></p><p style="--foo:$"></p><p
		    style="color: red"
		></p>
	`);
});

test('matches inline styles in document order across unformatted `<pre>` content', () => {
	const blockStyle: Record<string, string> = {
		'--foo': 'a{}',
		'color': 'red',
	};
	const element = (
		<>
			<p style={blockStyle} />
			<p style={{ color: 'red' }} />
			<pre>
				<span style={blockStyle} />
				<span style={{ color: 'red' }} />
			</pre>
			<p style={blockStyle} />
			<p style={{ color: 'red' }} />
		</>
	);

	expect(serializer.serialize(element, { min: true })).toBe(
		renderToString(element)
	);
	expect(element).toMatchInlineSnapshot(`
		<p style="--foo:a{};color:red"></p><p
		    style="color: red"
		></p><pre><span style="--foo:a{};color:red"></span><span style="color:red"></span></pre><p
		    style="--foo:a{};color:red"
		></p><p style="color: red"></p>
	`);
});

test('adds a missing space before `+` in an inline `calc()` expression', () => {
	const element = <div style={{ width: 'calc(1px+ 2px)' }} />;

	expect(serializer.serialize(element, { min: true })).toBe(
		renderToString(element)
	);
	expect(element).toMatchInlineSnapshot(
		`<div style="width: calc(1px + 2px)"></div>`
	);
});

test('preserves the case of hex colors in inline styles', () => {
	const style: Record<string, string> = { '--foo': '#Bar', 'color': '#FFF' };
	const element = <div style={style} />;

	expect(serializer.serialize(element, { min: true })).toBe(
		renderToString(element)
	);
	expect(element).toMatchInlineSnapshot(
		`<div style="--foo: #Bar; color: #FFF"></div>`
	);
});

test('avoids placeholder collisions when formatting changes letter case', () => {
	const style: Record<string, string> = { '--foo': '"bar" #VRS0VRS' };
	const element = (
		<>
			<style>{'p{VRS0VRS:red}'}</style>
			<p style={style} />
		</>
	);

	expect(serializer.serialize(element, { min: true })).toBe(
		renderToString(element)
	);
	expect(element).toMatchInlineSnapshot(`
		<style>
		    p {
		        vrs0vrs: red;
		    }
		</style><p style="--foo: &quot;bar&quot; #VRS0VRS"></p>
	`);
});

test('preserves `on` before escaped characters in inline styles', () => {
	const style: Record<string, string> = { '--rule': 'version>="2"' };
	const element = <div style={style} />;

	expect(serializer.serialize(element, { min: true })).toBe(
		renderToString(element)
	);
	expect(element).toMatchInlineSnapshot(
		`<div style="--rule: version&gt;=&quot;2&quot;"></div>`
	);
});

test('preserves text in attributes starting with `on`', () => {
	const element = createElement('my-el', {
		on: 'https://example.com/foo/bar',
		onafterprint: 'foo  bar',
		onboarding: 'Step 1: Welcome!',
	});

	expect(serializer.serialize(element, { min: true })).toBe(
		renderToString(element)
	);
	expect(element).toMatchInlineSnapshot(`
		<my-el
		    on="https://example.com/foo/bar"
		    onafterprint="foo  bar"
		    onboarding="Step 1: Welcome!"
		></my-el>
	`);
});

test('preserves event handler props and their HTML escaping', () => {
	const element = createElement('my-el', {
		onclick: 'foo.filter((bar)=>bar>1,"baz")',
		oninput: "alert('foo')",
	});

	expect(serializer.serialize(element, { min: true })).toBe(
		renderToString(element)
	);
	expect(element).toMatchInlineSnapshot(`
		<my-el
		    onclick="foo.filter((bar)=&gt;bar&gt;1,&quot;baz&quot;)"
		    oninput="alert(&#x27;foo&#x27;)"
		></my-el>
	`);
});

test('preserves event handlers and their HTML escaping in raw HTML', () => {
	const element = (
		<div
			dangerouslySetInnerHTML={{
				__html: '<button onclick="foo();bar()" onfocus=\'foo("bar")\'>baz</button>',
			}}
		/>
	);

	expect(serializer.serialize(element, { min: true })).toBe(
		renderToString(element)
	);
	expect(element).toMatchInlineSnapshot(`
		<div>
		    <button
		        onclick="foo();bar()"
		        onfocus='foo("bar")'
		    >
		        baz
		    </button>
		</div>
	`);
});

test('preserves `onboarding` values after self-closing SVG scripts and styles', () => {
	const element = (
		<svg
			dangerouslySetInnerHTML={{
				__html: '<script/><g onboarding="foo  bar"></g><style/><g onboarding="foo  bar"></g>',
			}}
		/>
	);

	expect(serializer.serialize(element, { min: true })).toBe(
		renderToString(element)
	);
	expect(element).toMatchInlineSnapshot(`
		<svg>
		    <script />
		    <g onboarding="foo  bar"></g>
		    <style />
		    <g onboarding="foo  bar"></g>
		</svg>
	`);
});

test('indents multi-line output to its depth in a nested snapshot', () => {
	const Code = () => (
		<figure>
			<pre>
				<code>
					{'function foo(bar, baz) {\n\treturn bar + baz;\n}'}
				</code>
			</pre>
		</figure>
	);

	const Head = () => (
		<head>
			<title>Foo</title>
			<style>{'.foo{color:red}'}</style>
			<script>{'const foo=1;console.log(foo)'}</script>
		</head>
	);

	const nest = (children: ReactNode) => ({
		props: {
			children,
		},
	});

	expect(nest(<Code />)).toMatchInlineSnapshot(`
		{
		    "props": {
		        "children": <figure>
		            <pre><code>function foo(bar, baz) {
		        \treturn bar + baz;
		        }</code></pre>
		        </figure>,
		    },
		}
	`);

	expect(nest(<Head />)).toMatchInlineSnapshot(`
		{
		    "props": {
		        "children": <head>
		            <title>Foo</title>
		            <style>
		                .foo {
		                    color: red;
		                }
		            </style>
		            <script>
		                const foo = 1;
		                console.log(foo);
		            </script>
		        </head>,
		    },
		}
	`);
});

test('leaves empty lines unindented in a nested snapshot', () => {
	expect({
		children: <pre>{'foo\n\n  bar'}</pre>,
	}).toMatchInlineSnapshot(`
		{
		    "children": <pre>foo

		      bar</pre>,
		}
	`);
});

test('indents lines after a lone carriage return in a nested snapshot', () => {
	expect({
		children: <pre>{'foo\rbar\r\rbaz'}</pre>,
	}).toMatchInlineSnapshot(`
		{
		    "children": <pre>foo
		    bar

		    baz</pre>,
		}
	`);
});

test('indents the delimiter after a final line break in a nested snapshot', () => {
	expect({
		cr: <>{'foo\r\r'}</>,
		crlf: <>{'foo\r\n\r\n'}</>,
		lf: <>{'foo\n\n'}</>,
	}).toMatchInlineSnapshot(`
		{
		    "cr": foo

		    ,
		    "crlf": foo

		    ,
		    "lf": foo

		    ,
		}
	`);
});

test('preserves whitespace in text-only output', () => {
	const Label = () => '  foo   bar  ';

	expect({
		component: <Label />,
		empty: <></>,
		fragments: (
			<>
				{'foo '}
				{' bar'}
			</>
		),
		whitespace: <>{'   '}</>,
	}).toMatchInlineSnapshot(`
		{
		    "component":   foo   bar  ,
		    "empty": ,
		    "fragments": foo  bar,
		    "whitespace":    ,
		}
	`);
});

test('respects `indent`', () => {
	expect(serializer.serialize(TEST_JSX, { indent: '    ' }))
		.toMatchInlineSnapshot(`
		"<ul>
		    <li>foo</li>
		    <li>bar</li>
		</ul>"
	`);
});

test('respects `min`', () => {
	expect(serializer.serialize(TEST_JSX, { min: true })).toMatchInlineSnapshot(
		`"<ul><li>foo</li><li>bar</li></ul>"`
	);
});

test('minifies output for an empty `indent`', () => {
	expect(serializer.serialize(TEST_JSX, { indent: '', min: false })).toBe(
		serializer.serialize(TEST_JSX, { min: true })
	);
});

test('omits React markers and enclosing indentation in minified output', () => {
	const element = (
		<Suspense fallback={null}>
			<pre>
				{'foo\n'}
				bar
			</pre>
		</Suspense>
	);
	const expected = renderToStaticMarkup(element);

	expect(renderToString(element)).not.toBe(expected);
	expect(
		serializer.serialize(element, { indent: '', min: true }, '    ')
	).toBe(expected);
});

test('accepts the maximum `indent` width', () => {
	const indent = ' '.repeat(255);
	const element = (
		<ul>
			<li />
			<li />
		</ul>
	);

	expect(serializer.serialize(element, { indent })).toBe(
		`<ul>\n${indent}<li></li>\n${indent}<li></li>\n</ul>`
	);
});

test('rejects `indent` widths beyond the formatter’s limit', () => {
	expect(() =>
		serializer.serialize(TEST_JSX, { indent: ' '.repeat(256) })
	).toThrow(SyntaxError);
});

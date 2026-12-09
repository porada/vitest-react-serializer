import type { ReactNode } from 'react';
import { createElement, Suspense, use } from 'react';
import { renderToStaticMarkup, renderToString } from 'react-dom/server';
import { expect, expectTypeOf, test } from 'vitest';
import serializer, * as exports from './index.ts';

const TEST_JSX = (
	<ul>
		<li>foo</li>
		<li>bar</li>
	</ul>
);

test('exposes correct public API', () => {
	expectTypeOf(serializer).toEqualTypeOf<{
		readonly serialize: (
			value: any,
			config?: { readonly indent?: string; readonly min?: boolean },
			indentation?: string
		) => string;
		readonly test: (value: any) => boolean;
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

test('preserves component errors', () => {
	const error = new Error('Expected component error');

	const ThrowsAtRuntime = () => {
		throw error;
	};

	let result: unknown;

	try {
		serializer.serialize(<ThrowsAtRuntime />);
	} catch (caughtError) {
		result = caughtError;
	}

	expect(result).toBe(error);
});

test('preserves component errors that mention suspension', () => {
	const error = new Error(
		'Request suspended while responding to synchronous input'
	);

	const ThrowsAtRuntime = () => {
		throw error;
	};

	let result: unknown;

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

test('rejects components that suspend', () => {
	const SuspendsAtRuntime = () => use(Promise.resolve(<strong>foo</strong>));

	let result: unknown;

	try {
		serializer.serialize(<SuspendsAtRuntime />);
	} catch (error) {
		result = error;
	}

	expect(result).toBeInstanceOf(TypeError);
	expect((result as Error).cause).toBeInstanceOf(Error);
	expect((result as Error).message.split('\n')[0]).toMatchInlineSnapshot(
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

	expect(() =>
		serializer.serialize(<div>{promisedChild}</div>)
	).toThrowErrorMatchingInlineSnapshot(
		`[TypeError: [vitest-react-serializer] Failed to render component. Promise children can’t be serialized because synchronous access to their values isn’t guaranteed]`
	);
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
		<Suspense fallback={<em>bar</em>}>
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

	expect.addSnapshotSerializer(serializer);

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
		    Hedy Lamarr was an Austrian-born American actress and inventor who pioneered
		    early techniques for spread spectrum communications.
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

test('preserves Unicode whitespace at the ends of class lists', () => {
	const element = (
		<section>
			<p className={'\u00A0foo'} />
			<p className={'foo \u2003'} />
			<p className={'\tfoo\nbar\fbaz\r qux\u00A0'} />
			<p className={' \tfoo\u00A0bar\u2003baz\n'} />
		</section>
	);

	expect.addSnapshotSerializer(serializer);

	expect(serializer.serialize(element, { min: true })).toBe(
		renderToString(element)
	);
	expect(element).toMatchInlineSnapshot(`
		<section>
		  <p class="\u00A0foo"></p>
		  <p class="foo \u2003"></p>
		  <p
		    class="\tfoo
		bar\fbaz
		 qux\u00A0"
		  ></p>
		  <p class="foo\u00A0bar\u2003baz"></p>
		</section>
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

	expect.addSnapshotSerializer(serializer);

	expect(serializer.serialize(element, { min: true })).toBe(
		renderToString(element)
	);
	expect(element).toMatchInlineSnapshot(`
		<div
		  style="background-image: image-set(&quot;foo.png&quot; 1x); font-family: &quot;Helvetica Neue&quot;, &#x27;Segoe UI&#x27;, sans-serif"
		></div>
	`);
});

test('keeps raw inline styles as written if an ampersand isn’t protected', () => {
	const referenceStyle: Record<string, string> = { '--foo': '<' };
	const commentStyle: Record<string, string> = {
		'--foo': '1 /* bar & baz */',
		'color': 'red',
	};
	const element = (
		<section>
			<p style={referenceStyle} />
			<p style={commentStyle} />
			<div
				dangerouslySetInnerHTML={{
					__html: '<p style=\'--foo:&lt;\'></p><p style=\'--foo:&lt;;color:red\'></p><p style=\'font-family: &quot;foo bar&quot;\'></p><p style="font-family: &#34;foo bar&#34;"></p><p style=font-family:&quot;foo&quot;></p><p style="--foo:&quot;bar&#34; &#x27;&quot;  ,  &#x27;"></p><p style="--foo:&quot;bar&#34;/*&quot;  ,  baz*/"></p>',
				}}
			/>
		</section>
	);

	expect.addSnapshotSerializer(serializer);

	expect(serializer.serialize(element, { min: true })).toBe(
		renderToString(element)
	);
	expect(element).toMatchInlineSnapshot(`
		<section>
		  <p style="--foo: &lt;"></p>
		  <p style="--foo: 1; color: red"></p>
		  <div>
		    <p style="--foo:&lt;"></p>
		    <p style="--foo:&lt;;color:red"></p>
		    <p style="font-family: &quot;foo bar&quot;"></p>
		    <p style="font-family: &#34;foo bar&#34;"></p>
		    <p style="font-family:&quot;foo&quot;"></p>
		    <p style="--foo:&quot;bar&#34; &#x27;&quot;  ,  &#x27;"></p>
		    <p style="--foo:&quot;bar&#34;/*&quot;  ,  baz*/"></p>
		  </div>
		</section>
	`);
});

test('preserves `on` before escaped characters in inline styles', () => {
	const style: Record<string, string> = { '--rule': 'version>="2"' };
	const element = <div style={style} />;

	expect.addSnapshotSerializer(serializer);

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

	expect.addSnapshotSerializer(serializer);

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

	expect.addSnapshotSerializer(serializer);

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

	expect.addSnapshotSerializer(serializer);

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

	expect.addSnapshotSerializer(serializer);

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

	expect.addSnapshotSerializer(serializer);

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
		    	return bar + baz;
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
	expect.addSnapshotSerializer(serializer);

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
	expect.addSnapshotSerializer(serializer);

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
	expect.addSnapshotSerializer(serializer);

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

	expect.addSnapshotSerializer(serializer);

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

test('rejects `indent` widths beyond the formatter’s limit', () => {
	expect(() =>
		serializer.serialize(TEST_JSX, { indent: ' '.repeat(999) })
	).toThrow(SyntaxError);
});

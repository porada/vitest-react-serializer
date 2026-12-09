# Project Documentation

See [`AGENTS.md`](../AGENTS.md) for project instructions.

## Accepted Limitations

### Embedded Content, Inline CSS, and Raw Markup

The [HTML formatter](../src/format-html/index.ts) uses `@wasm-fmt/web_fmt` to lay out markup and format embedded CSS and JavaScript. React escapes the string child `"<br>"` in a `<title>` as `&lt;br&gt;`. When the same text comes from `dangerouslySetInnerHTML`, the formatter can read it as a tag and rewrite it to `<br />`. Raw markup with omitted end tags such as `<p>a<p>b` or an unquoted attribute value ending in a multi-byte UTF-8 character can cause a `SyntaxError`, which Vitest reports as a `PrettyFormatPluginError`.

Formatting a script or style block can change the program it contains. In a `<script>`, the formatter can split a legacy `<!--` line comment into a comment and an executable statement, or rewrite `<!--` after code on the same line as operators. In SVG it can split the closing `]]>` of a script’s CDATA section or reject a style wrapped in CDATA. In a `<style>` block it can remove legacy `<!--` and `-->` delimiters or reject CSS it cannot parse, even with `type="text/plain"`.

The formatter’s choice of parser can also affect script data. It rewrites `a b` in a `<script type="text/jsx">` block as two statements. For payloads it leaves unparsed, such as a `text/plain` block, it can add a newline and indentation before `</script>`. Another unparsed example is `type="text/javascript; charset=utf-8"`. The [HTML Standard](https://html.spec.whatwg.org/multipage/scripting.html#scriptingLanguages) includes parameters when matching the `type` attribute against JavaScript MIME type names, so the browser leaves that block unevaluated.

For inline CSS, the formatter can remove comments and normalize value spellings. For example, it writes `--x:#FFF` as `--x: #fff`. The CSSOM method `getPropertyValue('--x')` then returns `#fff`, and a container style query for `--x: #FFF` can stop matching. In a CSS custom property, both inline and in a style block, the formatter can collapse whitespace between tokens or insert a space, as when `a,b` becomes `a, b`.

The serializer can throw a `SyntaxError` when the formatter’s own CSS parser rejects the declaration after HTML character references are decoded. That parser rejects `--x:$`, a valid custom property declaration. For a quoted font family, it accepts `font-family: "A B"` directly as CSS, and the serializer formats React’s `font-family:&quot;A B&quot;` as `font-family: &quot;A B&quot;`.

The serializer protects React’s character references while formatting double-quoted `style` values. If an ampersand appears in a single-quoted or unquoted value, or if a double-quoted value contains an ampersand that does not begin `&amp;`, `&lt;`, `&gt;`, `&quot;`, or `&#x27;`, it temporarily renames the attribute and keeps the entire value as written. This includes an alternate spelling such as `&#34;` inside a CSS string or comment.

### Indent Width and Line Endings

Vitest’s `snapshotFormat.indent` specifies spaces per level. At `0`, the serializer skips HTML formatting and enclosing indentation. Vitest rejects `min: true` with its default indent of `2` before invoking the serializer. The formatter accepts an indent width of `255` and rejects `256` because its width parameter is an unsigned byte. For a direct call to `serialize` with an indent string, the serializer passes the string’s length as the width, so a tab counts as one space.

In a nested value, the serializer prefixes non-empty continuation lines with the element’s enclosing indentation. This also adds spaces inside multi-line attribute values, script strings, and preformatted text. Empty lines stay unindented. A final line break is followed by indentation for the enclosing delimiter. The formatter can normalize CRLF to LF even inside `<pre>` or `<textarea>`. Vitest normalizes both CRLF and lone CR to LF when recording a snapshot.

### Layout and Attribute Formatting

Putting adjacent elements on separate indented lines can introduce whitespace between them in the browser. For example, adjacent buttons with labels `a` and `b` can display as `a b` after formatting. Text can also lose leading or trailing whitespace or have internal whitespace collapsed, including under CSS `white-space: pre` or SVG `xml:space="preserve"`. Indentation after a backslash continuation can become part of a JavaScript or CSS string even in a top-level snapshot.

The formatter can skip part of a document. For example, the same JSX `style` prop can be formatted on a `<span>` and kept as written on a `<span>` inside `<pre>`. A directive such as `<!-- markup-fmt-ignore -->` can leave the following element unformatted.

The serializer temporarily replaces some attribute names and parts of values before formatting. A placeholder wider than the HTML it replaces can change line breaks in the tag, its enclosing markup, or nearby text. Temporarily renaming attributes whose names start with lowercase `on`, including `onclick` and `onboarding`, preserves their contents and HTML escaping during that stage. The quotes around a preserved value can change.

In a `class` value, tab, line feed, form feed, carriage return, and space separate names. The formatter can trim or collapse these separators. For multi-line layout, it splits at literal line feeds and keeps names from the same source line together. If the first name starts or the last ends with other literal Unicode whitespace, such as a non-breaking space (`U+00A0`), the serializer skips class formatting to keep that character in the name.

### Synchronous Rendering and Suspension Detection

Before rendering, the [serializer](../src/react-compatibility/index.ts) inspects arrays and follows `props.children` according to the element’s outer type. It rejects a thenable child or a lazy component element it inspects directly, even when its value is ready. This can include an object React would otherwise stringify in `<title>` or `<style>`. A resolved lazy object passed directly as a child can render synchronously.

The serializer leaves custom component rendering, context reads, and non-array iteration to React. For example, it checks the children of a plain `<div>` or a context provider, but for `memo('div')` or a memoized provider it checks the wrapped type and leaves the children to React. An already-fulfilled thenable or a loaded lazy element can render on those paths.

Inspection can run user code before React renders. The serializer reads array children through their iterator. A custom iterator can change an indexed child or yield a value React would never read. A `then` getter can also change the value React later sees or throw during inspection. The check for async functions observes `Symbol.toStringTag`. A tag of `"AsyncFunction"` can cause a synchronous function to be rejected.

Outside `Suspense`, the serializer classifies an application error as suspension if `error instanceof Error` holds in its realm and the message exactly matches the [React suspension diagnostic](../src/react-compatibility/index.ts#L12). It throws a `TypeError` with the original error as its `cause`. A partial message match leaves the original error intact. A proxy trap or a getter on the thrown value can itself throw during classification.

The serializer checks for fallback markers and removes React comment markers from the rendered HTML before formatting. Literal `<!-- -->`, `<!--$-->`, `<!--&-->`, `<!--/$-->`, and `<!--/&-->` sequences are removed wherever they occur, including in raw markup, scripts, or styles. A literal `<!--$` without an immediately following `-->` can therefore trigger a fallback error even on a synchronous render.

## Formatter Loading

The [HTML formatter](../src/format-html/index.ts) imports the `node` and `vite` entries of `@wasm-fmt/web_fmt` directly. This avoids the package root’s `import source` syntax in Vite. The `vite` entry loads WebAssembly through a `?init` import that still works after Vite pre-bundles the dependency.

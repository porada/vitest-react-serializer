# Project Documentation

See [`AGENTS.md`](../AGENTS.md) for project instructions.

## Accepted Limitations

### Embedded Content and Raw Markup

The [HTML formatter](../src/format-html/index.ts) parses markup from `dangerouslySetInnerHTML` as HTML. It can rewrite `<br>` inside a `<title>` as `<br />`. React escapes that text when supplied as a JSX child. Omitted end tags and unquoted attribute values ending in a multi-byte UTF-8 character can cause a `SyntaxError`. Invalid unquoted values, such as `style=--foo:a=b`, can be rejected or split into separate attributes. [Vitest wraps formatter errors](#errors-in-snapshot-assertions).

Inside a raw `<pre>` element, the formatter counts literal `<pre>` and `</pre>` tags even in quoted attribute values. A value such as `style="content:'<pre>'"` can cause a `SyntaxError`. React escapes `<` in JSX prop values.

A malformed comment such as `<?a <script>` can make the formatter read subsequent markup as embedded code. The same can happen with `</pre><script>` in a quoted attribute inside a raw `<pre>` element, or with literal `<script>` or `<style>` text in elements such as `<title>` and `<iframe>`. The formatter can reject that markup or rewrite it as JavaScript or CSS, including valid `style` attributes.

The formatter chooses how to parse embedded code independently of the browser. It can turn `a b` into two statements in a `text/jsx` script or reject CSS even in `<style type="text/plain">`. It can add a newline and indentation before `</script>` even for unparsed data, including `text/plain` and `text/javascript; charset=utf-8`. The [HTML Standard](https://html.spec.whatwg.org/multipage/scripting.html#scriptingLanguages) includes parameters when matching the script type against JavaScript MIME type names.

Formatting can change what runs. In scripts, a legacy `<!--` comment can become operators or expose a statement. In styles, the formatter can remove legacy comment delimiters. In SVG, it can split a script’s closing `]]>` or reject CSS wrapped in CDATA.

### Errors in Snapshot Assertions

In Vitest 5.1.2, `@vitest/pretty-format` reads the thrown value’s `message` at each plugin boundary and throws a `PrettyFormatPluginError` without a `cause`. An `Error` keeps its message. A thrown string yields an empty message.

Reading `message` on `null` or `undefined` throws a `TypeError`. When a component throws either value outside `Suspense`, a top-level snapshot assertion reports that `TypeError`. An enclosing plugin, as in `expect.arrayContaining([element])`, wraps it in a `PrettyFormatPluginError` with the same message.

### Indent Width and Line Endings

Vitest’s `snapshotFormat.indent` counts spaces per level. At `0`, the serializer skips formatting and enclosing indentation. Vitest rejects `min: true` with its default indent of `2` before serialization. The formatter accepts widths up to `255` because it stores the width in an unsigned byte. For direct calls to `serialize`, the indent string’s length sets the width, so a tab counts as one space.

Enclosing indentation applies to non-empty continuation lines and follows a final line break before the enclosing delimiter. It can add spaces inside attribute values, script strings, and preformatted text. The formatter can normalize CRLF to LF even in `<pre>` or `<textarea>`. Vitest normalizes both CRLF and lone CR to LF when recording snapshots.

### Layout and Attribute Formatting

Reflow can add whitespace between elements or trim it from adjacent text nodes, joining words even in SVG. The formatter can collapse whitespace despite `white-space: pre` or `xml:space="preserve"`. Indentation after a backslash continuation can become part of a JavaScript or CSS string even at the top level.

The formatter can lowercase HTML element names in any namespace. For example, it lowercases SVG `A` but preserves SVG `Rect`, MathML `Mi`, and custom names such as `X-FOO`. Its void elements include `area`, `base`, `br`, `col`, `embed`, `hr`, `img`, `input`, `link`, `meta`, `param`, `source`, `track`, and `wbr`. It formats `<Param>x</Param>` as `<param />x</Param>` but keeps `Keygen` and `Frame` paired.

The formatter can skip markup inside `<pre>` or after `<!-- markup-fmt-ignore -->`. [Temporary placeholders](#attribute-protection) can change line breaks in a tag, its enclosing markup, or nearby text when they’re wider than the text they replace. Quotes around protected values can change.

### Resource Exhaustion

Very deep React trees can exhaust the JavaScript stack during the synchronous rendering check, even for unformatted snapshots. Deeply nested markup or CSS expressions and repeated formatting errors can exhaust the WebAssembly formatter’s memory. A trap can leave the shared [formatter instance](#formatter-loading) unusable, so later formatted snapshots in the same process can fail until the instance is reloaded.

### Synchronous Rendering and Suspension Detection

Before rendering, the [serializer](../src/react-compatibility/index.ts) checks arrays and follows `props.children` based on the outer element type. For example, it checks the children of a plain `<div>` or context provider directly. It skips the children of a hidden `Activity`. If it finds an async or lazy component element or a thenable child, it throws a `TypeError` even if the component has loaded or the thenable has settled. This includes children React would stringify or skip in elements such as `<title>` or `<style>`. The check takes precedence over render errors anywhere in the tree.

React handles custom component output, context reads, and non-array iterables. A fulfilled thenable or loaded lazy component can render on those paths. With `memo`, the serializer checks the wrapped component type but leaves the children to React. A resolved lazy object passed directly as a child can also render.

Inspection can run user code. Array iterators and `then` getters can throw, change the input, or expose children React would skip. A synchronous function whose `Symbol.toStringTag` is `"AsyncFunction"` can fail the async check.

Outside `Suspense`, the serializer treats an error as suspension when it passes `instanceof Error` in the serializer’s realm and its message exactly matches React’s diagnostic in [`REACT_SUSPENSION_MESSAGE`](../src/react-compatibility/index.ts). It throws a `TypeError` with the original error as its `cause`. Partial matches pass through unchanged. Getters or proxy traps can throw during classification.

If a component outside `Suspense` throws a string that exactly matches React’s internal abort reason, React replaces it with the suspension error. The reason differs between the [Node and browser builds](../AGENTS.md#guarantees). At every indent width, the resulting `TypeError` has React’s error as its `cause` and the original string is lost.

Before formatting, the serializer scans all rendered HTML for React markers, including raw markup, scripts, and styles. It removes literal `<!-- -->`, `<!--$-->`, `<!--&-->`, `<!--/$-->`, and `<!--/&-->` sequences. A literal `<!--$` without an immediate `-->` can trigger a fallback error on a synchronous render.

## Attribute Protection

The serializer temporarily renames attributes starting with lowercase `on` to prevent JavaScript formatting from changing their contents or HTML escaping. This applies even to names such as `onboarding`.

In `class` values, tabs, line feeds, form feeds, carriage returns, and spaces separate names. The formatter can trim or collapse these separators. For multi-line layouts, it splits at line feeds and groups names from the same source line. The serializer skips attribute-specific formatting when other Unicode whitespace at either edge belongs to a token. It also preserves `accept` lists with empty entries because formatting would remove their commas.

In double-quoted `style` values, the serializer protects React’s `&amp;`, `&lt;`, `&gt;`, `&quot;`, and `&#x27;` references. It leaves the entire value intact if it finds another ampersand, even in `&#34;`. In single-quoted or unquoted values, any ampersand triggers this safeguard.

After restoring placeholders, the serializer checks inline styles against [the layout rules](../AGENTS.md#guarantees), including those it recognizes in raw markup. If the parser rejects a value or formatting would change more than layout and one optional trailing semicolon, the serializer keeps that value intact. For example, a change from `1PX` to `1px` prevents formatting that attribute. If the number of style attributes changes during formatting, the serializer can’t match them by position and keeps all their original values. In both inline styles and `<style>` blocks, formatting preserves hex color case but can change spacing between tokens in custom properties.

## Formatter Loading

The [HTML formatter](../src/format-html/index.ts) imports the `node` and `vite` entries of `@wasm-fmt/web_fmt` directly. This avoids the package root’s `import source` syntax in Vite. The `vite` entry loads WebAssembly through a `?init` import that still works after Vite pre-bundles the dependency.

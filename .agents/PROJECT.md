# Project Documentation

See [`AGENTS.md`](../AGENTS.md) for project instructions.

## Accepted Limitations

### Embedded Content, Inline CSS, and Raw Markup

The [HTML formatter](../src/format-html/index.ts) uses `@wasm-fmt/web_fmt` to lay out markup and format embedded CSS and JavaScript. React escapes the string child `"<br>"` in a `<title>` as `&lt;br&gt;`. When the same text comes from `dangerouslySetInnerHTML`, the formatter can read it as a tag and rewrite it to `<br />`. Raw markup with omitted end tags such as `<p>a<p>b` or an unquoted attribute value ending in a multi-byte UTF-8 character can cause a `SyntaxError`, which [Vitest wraps](#errors-in-snapshot-assertions).

Formatting a script or style block can change the program it contains. In a `<script>`, the formatter can split a legacy `<!--` line comment into a comment and an executable statement, or rewrite `<!--` after code on the same line as operators. In SVG it can split the closing `]]>` of a script’s CDATA section or reject a style wrapped in CDATA. In a `<style>` block it can remove legacy `<!--` and `-->` delimiters or reject CSS it cannot parse, even with `type="text/plain"`.

The formatter’s choice of parser can also affect script data. It rewrites `a b` in a `<script type="text/jsx">` block as two statements. For payloads it leaves unparsed, such as a `text/plain` block, it can add a newline and indentation before `</script>`. Another unparsed example is `type="text/javascript; charset=utf-8"`. The [HTML Standard](https://html.spec.whatwg.org/multipage/scripting.html#scriptingLanguages) includes parameters when matching the `type` attribute against JavaScript MIME type names, so the browser leaves that block unevaluated.

After restoring placeholders, the serializer compares each formatted `style` attribute value with React’s output. It leaves the entire value unformatted if formatting would remove a comment, change `1PX` to `1px`, or drop the semicolon between declarations in `--x:a{};color:red`. It also keeps values the CSS parser rejects, such as `--x:$`. The serializer still formats the rest of the document, including other `style` attributes.

The formatter preserves the case of hex colors in both `style` attributes and `<style>` blocks. For example, it formats `--x:#FFF` as `--x: #FFF`. In either context, it can collapse whitespace between tokens in a custom property or insert a space, as when `a,b` becomes `a, b`.

The serializer protects React’s character references while formatting double-quoted `style` values. For example, it formats `font-family:&quot;A B&quot;` as `font-family: &quot;A B&quot;`. If an ampersand appears in a single-quoted or unquoted value, or if a double-quoted value contains an ampersand that does not begin `&amp;`, `&lt;`, `&gt;`, `&quot;`, or `&#x27;`, the serializer temporarily renames the attribute and keeps the entire value as written. This includes an alternate spelling such as `&#34;` inside a CSS string or comment.

### Errors in Snapshot Assertions

In Vitest 5.1.2, `@vitest/pretty-format` reads the thrown value’s `message` at each plugin boundary and throws a `PrettyFormatPluginError` without a `cause`. An `Error` keeps its message. A thrown string yields an empty message.

Reading `message` on `null` or `undefined` throws a `TypeError`. When a component throws either value outside `Suspense`, a top-level snapshot assertion reports that `TypeError`. An enclosing plugin, as in `expect.arrayContaining([element])`, wraps it in a `PrettyFormatPluginError` with the same message.

### Indent Width and Line Endings

Vitest’s `snapshotFormat.indent` specifies spaces per level. At `0`, the serializer skips HTML formatting and enclosing indentation. Vitest rejects `min: true` with its default indent of `2` before invoking the serializer. The formatter accepts an indent width of `255` and rejects `256` because its width parameter is an unsigned byte. For a direct call to `serialize` with an indent string, the serializer passes the string’s length as the width, so a tab counts as one space.

In a nested value, the serializer prefixes non-empty continuation lines with the element’s enclosing indentation. This also adds spaces inside multi-line attribute values, script strings, and preformatted text. Empty lines stay unindented. A final line break is followed by indentation for the enclosing delimiter. The formatter can normalize CRLF to LF even inside `<pre>` or `<textarea>`. Vitest normalizes both CRLF and lone CR to LF when recording a snapshot.

### Layout and Attribute Formatting

Putting adjacent elements on separate indented lines can introduce whitespace between them in the browser. For example, adjacent buttons with labels `a` and `b` can display as `a b` after formatting. Conversely, the formatter removes the space after `a` in `<svg><text><tspan>a </tspan>b</text></svg>`, leaving no space between the two letters.

The formatter can trim or collapse whitespace even under CSS `white-space: pre` or SVG `xml:space="preserve"`. Indentation after a backslash continuation can become part of a JavaScript or CSS string even in a top-level snapshot.

The formatter lowercases `Div` in HTML and `A` in `<svg><A>x</A></svg>`. It preserves the case of the unknown name `Foo`, the custom element name `X-FOO`, `Rect` in SVG, and `Mi` in MathML.

The names the formatter recognizes as void include `area`, `base`, `br`, `col`, `embed`, `hr`, `img`, `input`, `link`, `meta`, `param`, `source`, `track`, and `wbr`. It formats `<Param>x</Param>` as `<param />x</Param>` but keeps the opening and closing tags of `Keygen` and `Frame` paired.

The formatter can skip part of a document. For example, the same JSX `style` prop can be formatted on a `<span>` and kept as written on a `<span>` inside `<pre>`. A directive such as `<!-- markup-fmt-ignore -->` can leave the following element unformatted.

The serializer temporarily replaces some attribute names and parts of values before formatting. A placeholder wider than the HTML it replaces can change line breaks in the tag, its enclosing markup, or nearby text. Temporarily renaming attributes whose names start with lowercase `on`, including `onclick` and `onboarding`, preserves their contents and HTML escaping during that stage. The quotes around a preserved value can change.

In a `class` value, tab, line feed, form feed, carriage return, and space separate names. The formatter can trim or collapse these separators. For multi-line layout, it splits at literal line feeds and keeps names from the same source line together. If the first name starts or the last ends with other literal Unicode whitespace, such as a non-breaking space (`U+00A0`), the serializer skips class formatting to keep that character in the name.

### Synchronous Rendering and Suspension Detection

Before rendering, the [serializer](../src/react-compatibility/index.ts) checks arrays and follows `props.children` based on the outer element type. It skips the children of a hidden `Activity`. If it finds an async or lazy component element or a thenable child, it throws a `TypeError` even if the component has loaded or the thenable has settled. This includes children React would stringify or skip in elements such as `<title>` or `<style>`. The check takes precedence over render errors anywhere in the tree.

React handles custom component output, context reads, and non-array iterables. A fulfilled thenable or loaded lazy component can render on those paths. For example, the serializer checks the children of a plain `<div>` or context provider directly. With `memo`, it checks the wrapped component type but leaves the children to React. A resolved lazy object passed directly as a child can also render.

Inspection can run user code. Array iterators and `then` getters can throw, change the input, or expose children React would skip. A synchronous function whose `Symbol.toStringTag` is `"AsyncFunction"` can fail the async check.

Outside `Suspense`, the serializer treats an error as suspension when it passes `instanceof Error` in the serializer’s realm and its message exactly matches React’s diagnostic in [`REACT_SUSPENSION_MESSAGE`](../src/react-compatibility/index.ts). It throws a `TypeError` with the original error as its `cause`. Partial matches pass through unchanged. Getters or proxy traps can throw during classification.

If a component outside `Suspense` throws a string that exactly matches React’s internal abort reason, React replaces it with the suspension error. The reason differs between the [Node and browser builds](../AGENTS.md#guarantees). At every indent width, the resulting `TypeError` has React’s error as its `cause` and the original string is lost.

Before formatting, the serializer scans all rendered HTML for React markers, including raw markup, scripts, and styles. It removes literal `<!-- -->`, `<!--$-->`, `<!--&-->`, `<!--/$-->`, and `<!--/&-->` sequences. A literal `<!--$` without an immediate `-->` can trigger a fallback error on a synchronous render.

## Formatter Loading

The [HTML formatter](../src/format-html/index.ts) imports the `node` and `vite` entries of `@wasm-fmt/web_fmt` directly. This avoids the package root’s `import source` syntax in Vite. The `vite` entry loads WebAssembly through a `?init` import that still works after Vite pre-bundles the dependency.

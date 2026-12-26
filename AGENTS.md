# Agent Instructions

| Source | Authority and Ownership |
| --- | --- |
| `AGENTS.md` | Defines project instructions, scope, and documentation authority. Applicable project instructions override global defaults. |
| [`.agents/PROJECT.md`](.agents/PROJECT.md) | Consult the relevant sections for project constraints, durable facts, maintenance decisions, and rationale. This file doesn’t override agent instructions. |

## General

- **Disclosure:** The repository is public and open source.
- **Accepted limitations:** Record an accepted exception to a guarantee in [Accepted Limitations](.agents/PROJECT.md#accepted-limitations). Describe the input conditions and their full observable effect. One entry can cover a class, with links to details documented elsewhere. For a discrepancy already covered by an excluded class, add an entry only when its example helps decide similar cases.
- **Current behavior:** Describe what the serializer does in documentation, comments, and test titles. Include dependency versions only when they identify a compatibility requirement or the versions on which a specific result was observed.
- **Inline styles:** Keep formatting ordinary inline styles. When a new case would require additional CSS parsing or syntax-specific handling, prefer preserving the original attribute value. Extend formatting only when it materially improves the readability of typical React snapshots.
- **Regression tests:** Choose inputs that distinguish the behavior under test from the fallback. For example, when testing that the serializer preserves an inline style, use a value the formatter would otherwise change or reject.

## Review Snapshot Serialization

### Guarantees

These guarantees apply whenever a Vitest snapshot assertion invokes the serializer, including `toMatchSnapshot`, `toMatchInlineSnapshot`, and `toMatchFileSnapshot`. The React element can be the top-level value or nested in another value Vitest serializes, such as an object, an array, or a `Map`.

The two [test projects](vitest.config.ts), Node and Vitest browser mode, define the supported scope for review. Both use the dependency versions the repository installs and load the development builds of React and React DOM. For the `chromium` instance, Playwright’s `chrome` channel selects the version of Google Chrome installed on the machine. Production builds of React or React DOM, other test environments, and other versions within the [peer dependency ranges](package.json) are outside the supported scope.

The serializer returns a snapshot for a React element that renders synchronously, including inside `Suspense`. It rejects an async render or an emitted `Suspense` fallback. For an ordinary component error outside `Suspense`, `serialize` rethrows the exact value the component threw, whatever its type. [How Vitest reports that value](.agents/PROJECT.md#errors-in-snapshot-assertions) falls outside this guarantee.

For HTML that React serializes from JSX props and children, Vitest’s `snapshotFormat.indent` selects the output. At `0`, the serializer returns the HTML from React’s `renderToString` with React’s comment markers removed. Otherwise, it formats that HTML and applies the enclosing value’s indentation. The formatted snapshot preserves elements and their nesting, attribute names and values, and text. This guarantee applies to the string `serialize` returns, before Vitest writes or compares it.

In a `style` attribute value, formatting can change only the layout and add or remove one semicolon at the end of the value. This is allowed regardless of what precedes the semicolon, even if the change affects how a browser reads the value. Character references retain their spelling. If the CSS parser rejects the value or formatting would change anything else, the serializer keeps the entire value as React rendered it. A `style` value alone can’t make formatting fail. These rules apply to `style` attributes rendered from JSX props regardless of the attribute name’s case.

These guarantees are subject to the exclusions below and the [accepted limitations](.agents/PROJECT.md#accepted-limitations). Project documentation and source comments explain mechanisms and limitations without extending those guarantees. Tests establish behavior for the cases they exercise.

### Excluded Classes

- **Layout:** Formatted snapshots can change the quotes around attribute values or the syntax of void elements and leave content unformatted. The layout allowance includes the effects on how a browser parses, renders, or executes the snapshot.
    - Formatting can add, remove, or replace ASCII whitespace anywhere, including inside attribute values. For example, `calc(1px+ 2px)` can become `calc(1px + 2px)`. Layout changes must preserve every other character in text and attribute values.
    - Formatting can trim either end of a text node even if the browser then [displays words from different nodes as one](.agents/PROJECT.md#layout-and-attribute-formatting). Words separated by whitespace within a single text node must stay separate, as must tokens separated by whitespace within a single attribute value. In `accept` attributes, commas separate entries. Formatting can move or remove ASCII whitespace around those commas.
    - Formatting can lowercase an element name if it matches an HTML element name without regard to case. This rule applies [even inside SVG and MathML](.agents/PROJECT.md#layout-and-attribute-formatting) and includes `svg`, `math`, and obsolete HTML names such as `menuitem`. All other element names and all attribute names keep their case.
- **Element names with uppercase letters:** Formatting can change more than the name if React emits a spelling that matches [a void element name the formatter recognizes](.agents/PROJECT.md#layout-and-attribute-formatting), `script`, `style`, or `textarea` only when case is ignored.
    - For a void element, the formatter can write the opening tag as a lowercase void tag, leaving any children outside the element. The stray closing tag keeps its original case. If the element is nested in another element, the serializer can throw a `SyntaxError` instead.
    - For `script` and `style`, the formatter can treat the contents as code. The **Embedded content and raw markup** exclusion allows it to rewrite the contents, including character references such as `&lt;`, or reject them.
    - For `textarea`, the formatter reads up to the first closing tag. Nesting elements such as `<Textarea>` can leave an unmatched closing tag and cause a `SyntaxError`.
- **Embedded content and raw markup:** The formatter can rewrite or reject `<script>` and `<style>` contents and markup supplied through `dangerouslySetInnerHTML`, including `style` attributes in that markup.
- **Ill-formed strings:** In text and attribute values, the HTML formatter replaces each lone UTF-16 surrogate it receives with `U+FFFD`. A UTF-8 snapshot file can’t represent a lone surrogate.
- **Inspected values:** Exclude errors and side effects caused by getters, iterators, or proxy traps that run when the serializer checks a value for synchronous rendering or examines a thrown error for suspension. This includes changes to the rendered output caused by that access.
- **Indent width:** The supported range for formatted snapshots is 1 through 255 spaces per level.

### Review Findings

- **Defects:** Report a broken guarantee unless an excluded class or an [accepted limitation](.agents/PROJECT.md#accepted-limitations) covers both the input conditions and the full observable effect. Examples illustrate that scope. An unlisted element, attribute, or React wrapper can meet the same conditions. For a related defect, identify the condition or consequence that differs, or the separate guarantee it breaks.
- **Evidence:** Give the smallest React element that reproduces the problem, the relevant Vitest snapshot settings, and the expected and actual output or error. For a rendering or formatting discrepancy, compare React’s `renderToString` output with the string `serialize` returns at `snapshotFormat: { indent: 0, min: true }`, then compare that string with the formatted result. If indentation depends on nesting, include the enclosing value.

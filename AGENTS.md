# Agent Instructions

| Source | Authority and Ownership |
| --- | --- |
| `AGENTS.md` | Defines project instructions, scope, and documentation authority. Applicable project instructions override global defaults. |
| [`.agents/PROJECT.md`](.agents/PROJECT.md) | Consult the relevant sections for project constraints, durable facts, maintenance decisions, and rationale. This file doesn’t override agent instructions. |

## General

- **Disclosure:** The repository is public and open source.
- **Accepted limitations:** Document an accepted exception to a guarantee in [Accepted Limitations](.agents/PROJECT.md#accepted-limitations). Describe the input conditions and their full observable effect. One entry can cover a class, with links to details documented elsewhere. For a discrepancy already covered by an excluded class, add an entry only when its example helps decide similar cases.

## Review Snapshot Serialization

### Guarantees

The serializer returns a snapshot for a React element that renders synchronously, including inside `Suspense`. It propagates an ordinary component error outside `Suspense` and rejects an async render or an emitted `Suspense` fallback.

For HTML that React serializes from JSX props and children, Vitest’s `snapshotFormat.indent` selects the output. At `0`, the serializer returns the HTML from React’s `renderToString` with React’s comment markers removed. Otherwise, it formats that HTML and applies the enclosing value’s indentation. The formatted snapshot preserves elements and their nesting, attribute names and values, and text, subject to the exclusions below and the [accepted limitations](.agents/PROJECT.md#accepted-limitations).

These are the review guarantees for the snapshots described in the [README](README.md). Project documentation and source comments explain mechanisms and limitations without extending those guarantees. Tests establish behavior for the cases they exercise.

### Excluded Classes

- **Layout:** Formatted snapshots can add, remove, or replace ASCII whitespace anywhere, change the quotes around attribute values or the syntax of void elements, and leave content unformatted. This includes the resulting effects on how a browser renders or executes the snapshot. Joining two words of text or changing a content character other than ASCII whitespace falls outside the layout allowance.
- **Embedded content, inline CSS, and raw markup:** The formatter handles `<script>` and `<style>` contents and markup supplied through `dangerouslySetInnerHTML` on a best-effort basis. It can rewrite or reject those inputs. In a `style` attribute from a JSX prop, preserve every declaration in order, with its property and an equivalent value. Judge equivalence as for a standard CSS property. Different spellings of the same number and case changes in case-insensitive CSS syntax are equivalent. Case-sensitive identifiers and strings retain their case. The same rule applies to custom property values even when CSSOM reads or style queries distinguish the spellings.
- **Inspected values:** Exclude errors and side effects caused by getters, iterators, or proxy traps that run when the serializer checks a value for synchronous rendering or examines a thrown error for suspension. This includes changes to the rendered output caused by that access.
- **Indent width:** The supported range for formatted snapshots is 1 through 255 spaces per level.

### Review Findings

- **Defects:** Report a broken guarantee unless an excluded class or an [accepted limitation](.agents/PROJECT.md#accepted-limitations) covers both the input conditions and the full observable effect. Examples illustrate that scope. An unlisted element, attribute, or React wrapper can meet the same conditions. For a related defect, identify the condition or consequence that differs, or the separate guarantee it breaks. For a JSX `style` prop, report a failure caused by the serializer’s handling of React’s quoting or escaping when the formatter’s CSS parser accepts the decoded declaration on its own.
- **Evidence:** Give the smallest React element that reproduces the problem, the relevant Vitest snapshot settings, and the expected and actual output or error. For a rendering or formatting discrepancy, compare React’s `renderToString` output with the serializer’s Vitest snapshot at `snapshotFormat: { indent: 0, min: true }`, then compare that snapshot with the formatted one. If indentation depends on nesting, include the enclosing value.

# Agent Instructions

| Source | Authority and Ownership |
| --- | --- |
| `AGENTS.md` | Defines project instructions, scope, and documentation authority. Applicable project instructions override global defaults. |
| [`.agents/PROJECT.md`](.agents/PROJECT.md) | Consult the relevant sections for project constraints, durable facts, maintenance decisions, and rationale. This file doesn’t override agent instructions. |

## General

- **Disclosure:** The repository is public and open source.
- **Accepted limitations:** When the project chooses to leave a known shortfall in observable behavior, record it as an [accepted limitation](.agents/PROJECT.md#accepted-limitations). Name the affected inputs or conditions and link to any details documented elsewhere.

## Review Snapshot Serialization

- **Contract:** The [README](README.md) defines the serializer’s guarantee of formatted HTML snapshots for React components that render synchronously. Tests establish behavior for the cases they exercise. Other source comments explain mechanisms and limitations without adding guarantees.
- **Defects:** Report a serializer defect when it breaks a guarantee. This includes rejecting a supported synchronous component or producing incorrect HTML for it, even inside a `Suspense` boundary. Also report incorrect snapshot formatting or indentation, an ordinary component error outside `Suspense` that the serializer masks, or an async render or `Suspense` fallback that the serializer accepts as a successful snapshot. Apply the [accepted limitations](.agents/PROJECT.md#accepted-limitations) to these criteria.
- **Evidence:** Give the smallest React element that reproduces the problem, the relevant Vitest snapshot settings, and the expected and actual output or error. For a rendering or formatting discrepancy, compare React’s `renderToString` output with the serializer’s output in Vitest’s `min` mode, which skips HTML formatting. Compare that result with the formatted snapshot. If indentation depends on nesting, include the enclosing value.

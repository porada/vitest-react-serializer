# Project Documentation

See [`AGENTS.md`](../AGENTS.md) for project instructions.

## Accepted Limitations

### React Markers in Rendered HTML

The [serializer](../src/react-compatibility/index.ts) matches React’s comment markers as literal text anywhere in the rendered HTML, including in raw HTML, scripts, and styles. It removes recognized markers such as `<!-- -->` and `<!--$-->`. Any other sequence starting with `<!--$`, such as `<!--$?-->`, triggers a `Suspense` fallback error even when the component rendered synchronously.

## Formatter Loading

The [HTML formatter](../src/format-html/index.ts) imports the `node` and `vite` entries of `@wasm-fmt/web_fmt` directly. This avoids the package root’s `import source` syntax in Vite. The `vite` entry loads WebAssembly through a `?init` import that still works after Vite pre-bundles the dependency.

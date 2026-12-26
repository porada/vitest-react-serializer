import type { ReactElement, ReactNode } from 'react';
import { isValidElement } from 'react';
import { renderToString } from 'react-dom/server';
import decodeReactEscapes from '../decode-react-escapes/index.ts';

const REACT_TYPE_ACTIVITY = Symbol.for('react.activity');

const REACT_TYPE_CONTEXT = Symbol.for('react.context');

const REACT_TYPE_FORWARD_REF = Symbol.for('react.forward_ref');

const REACT_TYPE_LAZY = Symbol.for('react.lazy');

const REACT_TYPE_MEMO = Symbol.for('react.memo');

const REACT_SUSPENSION_MESSAGE =
	'A component suspended while responding to synchronous input. This will cause the UI to be replaced with a loading indicator. To fix, updates that suspend should be wrapped with startTransition.';

const UNSUPPORTED_MESSAGE_PREFIX =
	'[vitest-react-serializer] Failed to render component';

const UNSUPPORTED_MESSAGE_ASYNC_COMPONENT = `${UNSUPPORTED_MESSAGE_PREFIX}. Async components can’t be serialized because snapshots are generated synchronously`;

const UNSUPPORTED_MESSAGE_CHILDREN = `${UNSUPPORTED_MESSAGE_PREFIX}. Promise children can’t be serialized because synchronous access to their values isn’t guaranteed`;

const UNSUPPORTED_MESSAGE_LAZY_COMPONENT = `${UNSUPPORTED_MESSAGE_PREFIX}. Lazy components can’t be serialized because they aren’t guaranteed to render synchronously`;

const UNSUPPORTED_MESSAGE_SUSPENSE_FALLBACK = `${UNSUPPORTED_MESSAGE_PREFIX}. \`Suspense\` fallbacks can’t be serialized because they conceal suspended or failed renders`;

const MARKER_REACT_COMMENT = /<!--(?: |\/?[$&])-->/gu;

const MARKER_SUSPENSE_FALLBACK = /<!--\$(?!-->)/u;

const MARKER_SUSPENSE_FALLBACK_ERROR =
	/<!--\$!--><template[^>]* data-msg="(Switched to client rendering because the server rendering errored:[^"]*)"/gu;

type ElementProps = {
	readonly children?: unknown;
	readonly mode?: unknown;
};

type WrappedComponentType = {
	readonly $$typeof?: unknown;
	readonly render?: unknown;
	readonly type?: unknown;
};

/**
 * Rejects async and lazy components even inside `memo` or `forwardRef`.
 */
function assertSynchronousComponent(value: unknown): void {
	if (
		typeof value === 'function' &&
		Object.prototype.toString.call(value) === '[object AsyncFunction]'
	) {
		throw new TypeError(UNSUPPORTED_MESSAGE_ASYNC_COMPONENT);
	}

	if (typeof value !== 'object' || value === null) {
		return;
	}

	const component = value as WrappedComponentType;

	if (component.$$typeof === REACT_TYPE_LAZY) {
		throw new TypeError(UNSUPPORTED_MESSAGE_LAZY_COMPONENT);
	}

	if (component.$$typeof === REACT_TYPE_MEMO) {
		assertSynchronousComponent(component.type);
	} else if (component.$$typeof === REACT_TYPE_FORWARD_REF) {
		assertSynchronousComponent(component.render);
	}
}

/**
 * Checks whether to inspect `props.children` before rendering. Skips the
 * children of custom components and hidden `Activity` elements.
 */
function shouldInspectChildren(element: ReactElement<ElementProps>): boolean {
	const { props } = element;
	const type: unknown = element.type;

	if (type === REACT_TYPE_ACTIVITY) {
		return props.mode !== 'hidden';
	}

	if (typeof type === 'string' || typeof type === 'symbol') {
		return true;
	}

	return (
		typeof type === 'object' &&
		type !== null &&
		(type as WrappedComponentType).$$typeof === REACT_TYPE_CONTEXT
	);
}

/**
 * Checks React content for compatibility with synchronous serialization.
 */
export function assertSynchronousReactTree(value: unknown): void {
	if (isReactThenable(value)) {
		throw new TypeError(UNSUPPORTED_MESSAGE_CHILDREN);
	}

	// Let React consume iterators so the check doesn’t exhaust them.
	if (Array.isArray(value)) {
		for (const child of value) {
			assertSynchronousReactTree(child);
		}

		return;
	}

	if (!isValidElement<ElementProps>(value)) {
		return;
	}

	assertSynchronousComponent(value.type);

	if (shouldInspectChildren(value)) {
		assertSynchronousReactTree(value.props.children);
	}
}

/**
 * Rejects `Suspense` fallbacks in the output of `renderToString`. Otherwise,
 * returns the HTML without React’s comment markers.
 */
export function renderStaticMarkup(value: ReactNode): string {
	const html = renderToString(value);

	if (MARKER_SUSPENSE_FALLBACK.test(html)) {
		throw new TypeError(createSuspenseFallbackMessage(html));
	}

	return html.replaceAll(MARKER_REACT_COMMENT, '');
}

/**
 * Includes server rendering errors from `Suspense` fallbacks in development.
 */
function createSuspenseFallbackMessage(html: string): string {
	const errors = Array.from(
		html.matchAll(MARKER_SUSPENSE_FALLBACK_ERROR),
		([, error = '']) => decodeReactEscapes(error).decoded
	);

	if (errors.length === 0) {
		return UNSUPPORTED_MESSAGE_SUSPENSE_FALLBACK;
	}

	return `${UNSUPPORTED_MESSAGE_SUSPENSE_FALLBACK}:\n\n${errors.join('\n\n')}`;
}

/**
 * Explains the synchronous rendering requirement when a component suspends.
 */
export function createSuspensionErrorMessage(error: Error): string {
	return `${UNSUPPORTED_MESSAGE_PREFIX}. Snapshot serializers run synchronously, but a component suspended:\n\n${error.message}`;
}

/**
 * Recognizes React’s synchronous suspension diagnostic. React throws a plain
 * `Error`, so the check requires the full message to distinguish it from
 * partial matches in component errors.
 */
export function isReactSuspensionError(
	value: unknown
): value is Error & { message: typeof REACT_SUSPENSION_MESSAGE } {
	return value instanceof Error && value.message === REACT_SUSPENSION_MESSAGE;
}

/**
 * Recognizes values React treats as promises.
 */
export function isReactThenable(value: unknown): boolean {
	return (
		typeof value === 'object' &&
		value !== null &&
		'then' in value &&
		typeof value.then === 'function'
	);
}

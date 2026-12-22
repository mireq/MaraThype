// Big libraries load on first use, so the app's first paint does not wait for them.

import type uPlot from 'uplot';

/** One shared load per library; a failed load (offline, a newer deploy removed the chunk) is retried on the next call. */
export function lazy<T>(load: () => Promise<T>): () => Promise<T> {
	let pending: Promise<T> | undefined;
	return () => pending ??= load().catch((error: unknown) => {
		pending = undefined;
		throw error;
	});
}

/** Chart library for the statistics page (U12), with its stylesheet. */
export const loadUplot = lazy(async (): Promise<typeof uPlot> => {
	const [library] = await Promise.all([import('uplot'), import('uplot/dist/uPlot.min.css')]);
	return library.default;
});

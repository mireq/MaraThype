<script lang="ts" module>
	import type uPlot from 'uplot';

	export type ChartOptions = (library: typeof uPlot, color: (variable: string) => string, font: string) => Omit<uPlot.Options, 'width' | 'height'>;
</script>

<script lang="ts">
	import { loadUplot } from './lazy.ts';

	const HEIGHT = 260;
	// The canvas is a picture for sighted users; the table under each chart is its text alternative (U12.6).
	let { data, options, label }: { data: uPlot.AlignedData; options: ChartOptions; label: string } = $props();
	let host: HTMLDivElement;
	let failed = $state(false);

	/** Canvas cannot paint `var()` or `light-dark()`, so resolve the token through the host's computed color. */
	function color(variable: string): string {
		const previous = host.style.color;
		host.style.color = `var(${variable})`;
		const resolved = getComputedStyle(host).color;
		host.style.color = previous;
		return resolved;
	}

	$effect(() => {
		const shown = data;
		const build = options;
		let chart: uPlot | undefined;
		let observer: ResizeObserver | undefined;
		let disposed = false;
		failed = false;
		loadUplot().then(library => {
			if (disposed) return;
			const { fontSize, fontFamily } = getComputedStyle(host);
			chart = new library({ ...build(library, color, `${fontSize} ${fontFamily}`), width: host.clientWidth, height: HEIGHT }, shown, host);
			observer = new ResizeObserver(() => chart?.setSize({ width: host.clientWidth, height: HEIGHT }));
			observer.observe(host);
		}, (error: unknown) => {
			console.error(error);
			failed = true;
		});
		return () => {
			disposed = true;
			observer?.disconnect();
			chart?.destroy();
		};
	});
</script>

<div class="chart" bind:this={host} role="img" aria-label={label}>
	{#if failed}<p class="chart__failed">The chart could not load. Check the connection and reload the page.</p>{/if}
</div>

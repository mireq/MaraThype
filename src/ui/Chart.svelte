<script lang="ts" module>
	import type uPlot from 'uplot';

	export type ChartOptions = (library: typeof uPlot, color: (variable: string) => string, font: string) => Omit<uPlot.Options, 'width' | 'height'>;

	export function axis(color: (variable: string) => string, font: string, extra: uPlot.Axis = {}): uPlot.Axis {
		return { font, labelFont: font, stroke: color('--color-ink'), grid: { stroke: color('--color-rule'), width: 1 }, ticks: { stroke: color('--color-rule'), width: 1, size: 6 }, ...extra };
	}

	export function speedFill(primary: string) {
		return ({ ctx, bbox }: uPlot) => {
			const gradient = ctx.createLinearGradient(0, bbox.top, 0, bbox.top + bbox.height);
			gradient.addColorStop(0, `rgb(from ${primary} r g b / 28%)`);
			gradient.addColorStop(1, `rgb(from ${primary} r g b / 0%)`);
			return gradient;
		};
	}

	/** Value scale that starts at 0, so small changes do not look like big swings. */
	export function fromZero(library: typeof uPlot): uPlot.Scale {
		// An empty or all-zero series has no useful max; 1 keeps the axis small instead of uPlot's 0 to 100.
		return { range: (_chart, _min, max) => library.rangeNum(0, max > 0 ? max : 1, 0.1, true) };
	}

	/** Chart and table value; `·` marks a gap. */
	export const round = (value: number | null | undefined): string => value === null || value === undefined ? '·' : String(Math.round(value));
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
			// No legend: its series toggles and hover values clutter the chart; axis labels name the series.
			chart = new library({ legend: { show: false }, ...build(library, color, `${fontSize} ${fontFamily}`), width: host.clientWidth, height: HEIGHT }, shown, host);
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

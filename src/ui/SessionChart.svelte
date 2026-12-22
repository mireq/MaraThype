<script lang="ts">
	import type uPlot from 'uplot';
	import { SERIES_BUCKET_MS } from '../store/stats.ts';
	import type { SessionHeader } from '../store/storage.ts';
	import { sessionChart } from '../store/views.ts';
	import Chart, { axis, fromZero, round, speedFill, type ChartOptions } from './Chart.svelte';

	let { session, popup = false }: { session: SessionHeader; popup?: boolean } = $props();

	function elapsed(seconds: number) {
		return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
	}

	const options: ChartOptions = (library, color, font) => {
		const slipColor = color('--color-accent');
		return {
			scales: { x: { time: false, range: [0, seconds.at(-1) || SERIES_BUCKET_MS / 1000] }, y: fromZero(library), slips: fromZero(library) },
			axes: [
				axis(color, font, {
					label: 'Time (min:sec)', grid: { show: false }, space: 56, size: 36,
					incrs: [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 14400, 28800, 86400],
					values: (_chart, splits) => splits.map(elapsed),
				}),
				axis(color, font, { label: 'WPM', size: 44 }),
				axis(color, font, { scale: 'slips', side: 1, label: 'Slips', size: 36, grid: { show: false }, incrs: [1, 2, 5, 10, 20, 50, 100] }),
			],
			hooks: {
				drawAxes: [chart => {
					const { ctx, bbox, data } = chart;
					ctx.save();
					ctx.strokeStyle = slipColor;
					ctx.globalAlpha = 0.35;
					ctx.lineWidth = library.pxRatio;
					ctx.setLineDash([3 * library.pxRatio, 3 * library.pxRatio]);
					ctx.beginPath();
					data[2]!.forEach((count, index) => {
						if (!count) return;
						const position = chart.valToPos(data[0][index]!, 'x', true);
						ctx.moveTo(position, bbox.top + bbox.height);
						ctx.lineTo(position, chart.valToPos(count, 'slips', true));
					});
					ctx.stroke();
					ctx.restore();
				}],
			},
			series: [
				{ label: 'Time', value: (_chart, value) => value === null ? '' : elapsed(value) },
				{ label: 'Speed', stroke: color('--color-primary-strong'), fill: speedFill(color('--color-primary')), width: 3, paths: library.paths.spline!(), points: { show: points.length === 1 }, value: (_chart, value) => round(value) },
				{ label: 'Slips', scale: 'slips', stroke: slipColor, paths: () => null, points: { show: true, size: 11, width: 1.5, stroke: color('--color-surface'), fill: slipColor } },
			],
		};
	};

	const points = $derived(sessionChart(session.startedAt, session.series));
	const seconds = $derived(points.map(point => (point.t0 - session.startedAt) / 1000));
</script>

{#if popup}
	<div class="heading">
		<h3>Speed and slips</h3>
		<div class="legend" aria-hidden="true"><span>Speed (WPM)</span><span>Slip</span></div>
	</div>
{/if}
<Chart label="Speed over the last 30 seconds and slips during the session" {options} data={[seconds, points.map(point => point.wpm), points.map(point => point.errors || null)] as uPlot.AlignedData} />
<details class="stats__table">
	<summary>Show as a table</summary>
	<table>
		<thead><tr><th scope="col">Time (min:sec)</th><th scope="col">Speed</th><th scope="col">Slips</th></tr></thead>
		<tbody>
			{#each points as point, index (index)}
				<tr><th scope="row">{elapsed(seconds[index]!)}</th><td>{round(point.wpm)} wpm</td><td>{point.errors}</td></tr>
			{/each}
		</tbody>
	</table>
</details>

<style>
	.heading, .legend, .legend span { display: flex; align-items: center; gap: var(--space-3); }
	.heading { justify-content: space-between; flex-wrap: wrap; margin-bottom: var(--space-3); }
	h3 { margin: 0; font-size: var(--text-xl); font-weight: 500; }
	@media (max-width: 36rem) { h3 { font-size: var(--text-lg); } }
	.legend { column-gap: var(--space-10); flex-wrap: wrap; font-size: var(--text-sm); }
	.legend span::before { content: ''; width: var(--space-8); height: 4px; border-radius: var(--radius); background: var(--color-primary-strong); }
	.legend span:last-child::before { width: .625rem; height: .625rem; border-radius: 50%; background: var(--color-accent); }
</style>

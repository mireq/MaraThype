<script lang="ts">
	import type uPlot from 'uplot';
	import type { SessionHeader } from '../store/storage.ts';
	import { sessionChart } from '../store/views.ts';
	import Chart, { axis, fromZero, round, type ChartOptions } from './Chart.svelte';

	let { session, popup = false }: { session: SessionHeader; popup?: boolean } = $props();

	const options: ChartOptions = (library, color, font) => {
		const slipColor = color(popup ? '--session-accent' : '--error-color');
		return {
			scales: { x: { time: false, range: (_chart, _min, max) => [0, max] }, y: fromZero(library), slips: fromZero(library) },
			axes: [axis(color, font, { label: popup ? 'Minutes' : 'minutes' }), axis(color, font, { label: popup ? 'WPM' : 'wpm' }), axis(color, font, { scale: 'slips', side: 1, label: popup ? 'Slips' : 'slips', grid: { show: false }, incrs: [1, 2, 5, 10, 20, 50, 100] })],
			series: [
				{ label: 'Minute', value: (_chart, value) => value === null ? '' : value.toFixed(1) },
				{ label: 'Speed', stroke: color('--color-primary'), width: 2, paths: library.paths.spline!(), points: { show: false }, value: (_chart, value) => round(value) },
				{ label: 'Slips', scale: 'slips', stroke: slipColor, paths: () => null, points: { show: true, size: popup ? 10 : 6, fill: slipColor } },
			],
		};
	};

	const points = $derived(sessionChart(session.startedAt, session.series));
	const minutes = $derived(points.map(point => (point.t0 - session.startedAt) / 60_000));
</script>

<Chart label="Speed over the last 30 seconds and slips during the session" {options} data={[minutes, points.map(point => point.wpm), points.map(point => point.errors || null)] as uPlot.AlignedData} />
{#if popup}
	<div class="legend" aria-hidden="true"><span>Typing speed (WPM)</span><span>Slip</span></div>
{/if}
<details class="stats__table">
	<summary>Show as a table</summary>
	<table>
		<thead><tr><th scope="col">Minute</th><th scope="col">Speed</th><th scope="col">Slips</th></tr></thead>
		<tbody>
			{#each points as point, index (index)}
				<tr><th scope="row">{minutes[index]!.toFixed(1)}</th><td>{round(point.wpm)} wpm</td><td>{point.errors}</td></tr>
			{/each}
		</tbody>
	</table>
</details>

<style>
	.legend, .legend span { display: flex; justify-content: center; align-items: center; gap: var(--space-3); }
	.legend { column-gap: var(--space-10); flex-wrap: wrap; font-size: var(--text-sm); }
	.legend span::before { content: ''; width: var(--space-8); height: 3px; border-radius: var(--radius); background: var(--color-primary); }
	.legend span:last-child::before { width: .625rem; height: .625rem; background: var(--session-accent); }
</style>

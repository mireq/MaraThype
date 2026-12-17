const sampleLimit = 1000;
const refreshDelay = 500;

export class Timings {
	private samples: number[] = [];
	private count = 0;

	add(duration: number): void {
		this.samples[this.count++ % sampleLimit] = duration;
	}

	summary() {
		const sorted = this.samples.toSorted((left, right) => left - right);
		const percentile = (fraction: number) => sorted[Math.floor(fraction * (sorted.length - 1))];
		return { count: this.count, p50: percentile(0.5), p95: percentile(0.95), max: sorted.at(-1) };
	}
}

export function trackPerformance(input: HTMLTextAreaElement) {
	const panel = document.createElement('pre');
	panel.style.cssText = 'position:fixed;bottom:0;right:0;z-index:1000;margin:0;padding:8px;background:#111e;color:white;font:12px/1.5 monospace;pointer-events:none';
	input.closest('.typing')!.append(panel);
	const rows = { engine: new Timings(), render: new Timings(), keydown: new Timings(), longFrame: new Timings() };
	const unsupported = new Set<string>();
	let pending = false;

	function refresh() {
		pending = false;
		const lines = [`ms (last ${sampleLimit})    total     p50     p95     max`];
		for (const [name, timings] of Object.entries(rows)) {
			const { count, p50, p95, max } = timings.summary();
			const label = name === 'keydown' ? 'keydown ≥16 ms' : name;
			const values = [p50, p95, max].map(value => (value?.toFixed(2) ?? '–').padStart(8)).join('');
			lines.push(label.padEnd(16) + (unsupported.has(name) ? 'unsupported' : String(count).padStart(7) + values));
		}
		panel.textContent = lines.join('\n');
	}

	function record(row: Timings, duration: number) {
		row.add(duration);
		if (!pending) {
			pending = true;
			setTimeout(refresh, refreshDelay);
		}
	}

	for (const type of ['event', 'long-animation-frame']) {
		const name = type === 'event' ? 'keydown' : 'longFrame';
		if (!globalThis.PerformanceObserver?.supportedEntryTypes?.includes(type)) {
			unsupported.add(name);
			continue;
		}
		const options = type === 'event' ? { type, durationThreshold: 16 } : { type };
		new PerformanceObserver(list => {
			for (const entry of list.getEntries()) {
				if (type === 'event' && (entry.name !== 'keydown' || (entry as PerformanceEventTiming).target !== input)) continue;
				record(rows[name], entry.duration);
			}
		}).observe(options);
	}
	refresh();

	let start: PerformanceMark;
	return {
		start(name: 'engine' | 'render') {
			start = performance.mark(`reader:${name}:start`);
		},
		end(name: 'engine' | 'render') {
			const end = performance.mark(`reader:${name}:end`);
			performance.clearMarks(start.name);
			performance.clearMarks(end.name);
			record(rows[name], end.startTime - start.startTime);
		},
	};
}

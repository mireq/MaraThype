import { HALF_LIFE, LATENCY_BUCKETS, medianLogLatency, MIN_RECENT_ATTEMPTS, type ConfusionRecord, type UnitRecord } from './stats.ts';

const ERROR_PRIOR_WEIGHT = 30;
const LATENCY_PRIOR_WEIGHT = 15;
const LATENCY_WEIGHT = 2;
const ENTER_WEAK = 0.6;
const LEAVE_WEAK = 0.3;
const TOP_COUNT = 5;

interface WeakUnit {
	gram: string;
	attempts: number;
	errors: number;
	latencySamples: number;
	medianMs: number | undefined; // lifetime median latency
	shrunkErrorRate: number;
	shrunkLogLatency: number | undefined;
	weakness: number;
}

export interface TrainingNeeds {
	chars: WeakUnit[];
	bigrams: WeakUnit[];
	trigrams: WeakUnit[];
	confusions: ConfusionRecord[];
}

export function scoreWeakKeys(units: readonly UnitRecord[], confusions: readonly ConfusionRecord[], charCounter: number, previous: ReadonlySet<string>) {
	const weakGrams: string[] = [];
	const decay = (record: UnitRecord | ConfusionRecord) => 2 ** ((record.charCounterAtUpdate - charCounter) / HALF_LIFE);

	function topUnits(order: number): WeakUnit[] {
		const records = units.filter(unit => unit.order === order);
		const histogram = new Array<number>(LATENCY_BUCKETS).fill(0);
		let attempts = 0;
		let errors = 0;
		for (const unit of records) {
			const weight = decay(unit);
			attempts += unit.decayedAttempts * weight;
			errors += unit.decayedErrors * weight;
			unit.latencyHistogram.forEach((count, bucket) => { histogram[bucket]! += count; });
		}
		const globalErrorRate = attempts ? errors / attempts : 0;
		const globalLogLatency = medianLogLatency(histogram);
		const weak: WeakUnit[] = [];
		for (const unit of records) {
			const { gram, attemptCounters } = unit;
			if (attemptCounters.length < MIN_RECENT_ATTEMPTS || attemptCounters[0]! <= charCounter - HALF_LIFE) continue;
			const weight = decay(unit);
			const shrunkErrorRate = (unit.decayedErrors * weight + ERROR_PRIOR_WEIGHT * globalErrorRate)
				/ (unit.decayedAttempts * weight + ERROR_PRIOR_WEIGHT);
			const shrunkLogLatency = globalLogLatency === undefined ? undefined
				: (unit.decayedLogLatencySum * weight + LATENCY_PRIOR_WEIGHT * globalLogLatency)
					/ (unit.decayedLatencySamples * weight + LATENCY_PRIOR_WEIGHT);
			const errorScore = globalErrorRate ? Math.log2(shrunkErrorRate / globalErrorRate) : 0;
			const latencyScore = shrunkLogLatency === undefined ? 0 : (shrunkLogLatency - globalLogLatency!) / Math.LN2;
			const weakness = errorScore + LATENCY_WEIGHT * latencyScore;
			if (previous.has(gram) ? weakness < LEAVE_WEAK : weakness <= ENTER_WEAK) continue;
			weakGrams.push(gram);
			const medianLog = medianLogLatency(unit.latencyHistogram);
			weak.push({
				gram, attempts: unit.attempts, errors: unit.errors,
				latencySamples: unit.latencyHistogram.reduce((sum, count) => sum + count, 0),
				medianMs: medianLog === undefined ? undefined : Math.exp(medianLog),
				shrunkErrorRate, shrunkLogLatency, weakness,
			});
		}
		return weak.sort((a, b) => b.weakness - a.weakness || a.gram.localeCompare(b.gram)).slice(0, TOP_COUNT);
	}

	const training: TrainingNeeds = {
		chars: topUnits(1),
		bigrams: topUnits(2),
		trigrams: topUnits(3),
		confusions: confusions.map(pair => ({ ...pair, decayedCount: pair.decayedCount * decay(pair), charCounterAtUpdate: charCounter }))
			.sort((a, b) => b.decayedCount - a.decayedCount || b.count - a.count).slice(0, TOP_COUNT),
	};
	return { training, weakGrams };
}

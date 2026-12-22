// Soft key sound (U5.6): one short tick built once, so a key only starts a buffer source on the audio thread.

const CLICK_SECONDS = 0.035;
const CLICK_PITCH = 700;
// Envelope time constant; the tick is near silent after about 5 of them.
const CLICK_DECAY_SECONDS = 0.006;
const CLICK_VOLUME = 0.12;
const SECONDS_PER_MINUTE = 60;
const BEAT_PITCH = 1200;
const BEAT_SECONDS = 0.075;
const BEAT_DECAY_SECONDS = 0.014;
const BEAT_VOLUME = 0.2;

/** Samples of a muted wooden tick: a low tone with a little noise, exponential decay. */
export function clickSamples(sampleRate: number): Float32Array<ArrayBuffer> {
	const samples = new Float32Array(Math.round(CLICK_SECONDS * sampleRate));
	for (let index = 0; index < samples.length; index++) {
		const time = index / sampleRate;
		const tone = 0.7 * Math.sin(2 * Math.PI * CLICK_PITCH * time) + 0.3 * (Math.random() * 2 - 1);
		samples[index] = CLICK_VOLUME * tone * Math.exp(-time / CLICK_DECAY_SECONDS);
	}
	return samples;
}

/** Signed share of a beat from the nearest beat, -0.5 to 0.5, at `seconds` after a beat at `tempo` BPM. */
export function beatPhase(seconds: number, tempo: number): number {
	const beats = seconds * tempo / SECONDS_PER_MINUTE;
	return beats - Math.round(beats);
}

export class KeySound {
	private enabledValue = false;
	private context: AudioContext | undefined;
	private click: AudioBuffer | undefined;
	private beat: AudioBufferSourceNode | undefined;
	private tempo = 0;
	private beatStartedAt = 0; // audio context time of the first beat

	get enabled(): boolean {
		return this.enabledValue;
	}

	/** Off suspends the context, so no audio thread runs while the sound is unused. */
	set enabled(value: boolean) {
		this.enabledValue = value;
		if (!value && !this.beat) void this.context?.suspend();
	}

	/** Call only for a correct key. Creates the context on the first one: typing gave the page user activation, so autoplay rules allow it. */
	play(): void {
		if (!this.enabledValue || typeof AudioContext === 'undefined') return;
		const context = this.audioContext();
		const source = context.createBufferSource();
		source.buffer = this.click!;
		source.connect(context.destination);
		source.start();
	}

	setMetronome(tempo: number): void {
		if (tempo === this.tempo || typeof AudioContext === 'undefined') return;
		this.tempo = tempo;
		this.beat?.stop();
		this.beat = undefined;
		if (!tempo) {
			if (!this.enabled) void this.context?.suspend();
			return;
		}
		// Loop on the audio thread so typing and layout cannot delay the beat.
		const context = this.audioContext();
		const frames = Math.round(context.sampleRate * SECONDS_PER_MINUTE / tempo);
		const buffer = context.createBuffer(1, frames, context.sampleRate);
		const samples = buffer.getChannelData(0);
		for (let index = 0; index < BEAT_SECONDS * context.sampleRate; index++) {
			const time = index / context.sampleRate;
			samples[index] = BEAT_VOLUME * Math.sin(2 * Math.PI * BEAT_PITCH * time) * Math.exp(-time / BEAT_DECAY_SECONDS);
		}
		this.beat = context.createBufferSource();
		this.beat.buffer = buffer;
		this.beat.loop = true;
		this.beat.connect(context.destination);
		this.beatStartedAt = context.currentTime;
		this.beat.start(this.beatStartedAt);
	}

	/** Phase of epoch ms `t` to the nearest beat as heard, or undefined while no beat plays. */
	beatPhase(t: number): number | undefined {
		if (!this.beat || !this.context || this.context.state !== 'running') return undefined;
		// The output timestamp maps audio time to page time after output latency, so the phase is to the beat the user hears.
		const { contextTime, performanceTime } = this.context.getOutputTimestamp();
		if (contextTime === undefined || performanceTime === undefined) return undefined;
		const heardAt = contextTime + (t - performance.timeOrigin - performanceTime) / 1000;
		return beatPhase(heardAt - this.beatStartedAt, this.tempo);
	}

	private audioContext(): AudioContext {
		if (this.context === undefined) {
			this.context = new AudioContext();
			const samples = clickSamples(this.context.sampleRate);
			this.click = this.context.createBuffer(1, samples.length, this.context.sampleRate);
			this.click.copyToChannel(samples, 0);
		}
		if (this.context.state === 'suspended') void this.context.resume();
		return this.context;
	}
}

// Soft key sound (U5.6): one short tick built once, so a key only starts a buffer source on the audio thread.

const CLICK_SECONDS = 0.035;
const CLICK_PITCH = 700;
// Envelope time constant; the tick is near silent after about 5 of them.
const CLICK_DECAY_SECONDS = 0.006;
const CLICK_VOLUME = 0.12;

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

export class KeySound {
	private enabledValue = false;
	private context: AudioContext | undefined;
	private click: AudioBuffer | undefined;

	get enabled(): boolean {
		return this.enabledValue;
	}

	/** Off suspends the context, so no audio thread runs while the sound is unused. */
	set enabled(value: boolean) {
		this.enabledValue = value;
		if (!value) void this.context?.suspend();
	}

	/** Call only for a correct key. Creates the context on the first one: typing gave the page user activation, so autoplay rules allow it. */
	play(): void {
		if (!this.enabledValue || typeof AudioContext === 'undefined') return;
		if (this.context === undefined) {
			this.context = new AudioContext();
			const samples = clickSamples(this.context.sampleRate);
			this.click = this.context.createBuffer(1, samples.length, this.context.sampleRate);
			this.click.copyToChannel(samples, 0);
		}
		if (this.context.state === 'suspended') void this.context.resume();
		const source = this.context.createBufferSource();
		source.buffer = this.click!;
		source.connect(this.context.destination);
		source.start();
	}
}

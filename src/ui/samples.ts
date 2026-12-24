// Book fragments for choices the open text may not show yet (U6.6); sample classes draw each mark regardless of the live setting.
// The book text stays English like the books; markup strings are skipped by Wuchale, so UI words go in as arguments.
export const typed = (text: string) => `<span class="sample__typed">${text}</span>`;
export const sampleCaret = '<span class="sample__caret"></span>';
export const sampleError = (text: string) => `<span class="sample__error">${text}</span>`;
export const sampleMark = (mark: string) => `<span class="sample__mark">${mark}</span>`;
export const sampleText = '<span class="sample__line">It is a truth universally</span>';
export const sampleBar = (content: string) => `<span class="sample__bar">${content}</span>${sampleText}`;
export const sampleStat = (value: string, label: string, modifier = '') => `<span class="sample__stat${modifier}"><strong>${value}</strong> ${label}</span>`;
export const sampleMeter = '<span class="meter"><span class="meter__fill" style="--value: .4"></span></span>40%';
export const praised = (word: string, speed: number) => `<span class="sample__praised">${word}<span class="sample__praise">${speed}<span class="praise__stars">★</span></span></span>`;

/** Sample per setting value; `words` are the translated UI words the samples show. */
export function settingPreviews(words: { chapter: string; page: string; wpm: string; accuracy: string; errors: string }): Partial<Record<string, [value: string | boolean, sample: string][]>> {
	return {
		showReturns: [
			[true, `${typed('in want of a wife.')}${sampleMark('↵')}<br>${sampleCaret}However little known`],
			[false, `${typed('in want of a wife.')}<br>${sampleCaret}However little known`],
		],
		showSpaces: [
			[true, `${typed(`It${sampleMark('·')}is${sampleMark('·')}a${sampleMark('·')}`)}${sampleCaret}truth${sampleMark('·')}universally`],
			[false, `${typed('It is a ')}${sampleCaret}truth universally`],
		],
		showNextWord: [
			[true, `${typed('It is a ')}${sampleCaret}<span class="sample__next">truth</span> universally`],
			[false, `${typed('It is a ')}${sampleCaret}truth universally`],
		],
		wordPraise: [
			['shown', `${praised('It', 84)}${typed(' is a ')}${praised('truth', 92)} ${sampleCaret}universally`],
			['last', `${typed('It is a ')}${praised('truth', 92)} ${sampleCaret}universally`],
			['hidden', `${typed('It is a truth ')}${sampleCaret}universally`],
		],
		errorDisplay: [
			['shown', `${typed(`It i${sampleError('z')} a truth univ`)}${sampleError('a')}${typed('rs')}${sampleCaret}ally`],
			['recent', `${typed('It iz a truth univ')}${sampleError('a')}${typed('rs')}${sampleCaret}ally`],
			['hidden', `${typed('It iz a truth univars')}${sampleCaret}ally`],
		],
		showPosition: [
			[true, `<span class="sample__head"><span>${words.chapter}</span><span>${words.page}</span></span>${sampleText}`],
			[false, sampleText],
		],
		showChapterProgress: [[true, sampleBar(sampleMeter)], [false, sampleText]],
		showLiveStats: [
			[true, sampleBar(`${sampleStat('64', words.wpm, ' sample__stat--wpm')}${sampleStat('97%', words.accuracy)}`)],
			[false, sampleText],
		],
		showLiveErrors: [[true, sampleBar(sampleStat('3', words.errors))], [false, sampleText]],
	};
}

// Each caret choice shows the caret it picks on a word; movement and blink samples take the chosen shape.
export function caretSample(key: 'caretShape' | 'caretMovement' | 'caretBlink', value: string): string {
	if (key === 'caretMovement') return `<span class="caret-sample caret-sample--moving" data-movement="${value}">truth<span class="caret-sample__caret"></span></span>`;
	const attribute = key === 'caretShape' ? 'data-shape' : 'data-blink';
	return `<span class="caret-sample" ${attribute}="${value}">tru<span class="caret-sample__at">t<span class="caret-sample__caret"></span></span>h</span>`;
}

export const setupSamples = {
	hidden: `${typed('It is a ')}${sampleCaret}truth`,
	shown: `${typed(`It i${sampleError('s')} a `)}${sampleCaret}truth`,
	page: `${typed(`The e${sampleError('a')}rly morning ${praised('light', 84)} fell across the o${sampleError('p')}en ${praised('book', 92)} `)}${sampleCaret}and a soft breeze stirred the pages.`,
};

// Common typographic chars first; the full table has hundreds of entries.
export const standInExamples = ['“', '”', '„', '«', '»', '‘', '’', '—', '–', '…', 'æ', 'œ', 'ß', '½', '£', '€', '°', '×'];

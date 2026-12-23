import { loadBook as fetchBook, loadRemaps, uploadPrefix } from '../book/books.ts';
import type { PdfView } from './pdf-view.ts';
import { remapOffset } from '../book/remap.ts';
import { type Alternatives, Engine, ENGINE_VERSION, OP } from '../engine/engine.ts';
import type { ReaderBook } from '../book/html.ts';
import { databaseEvents, flagsFromRecord, fromRecord, loadLastChapter, loadProgress, loadStoredPdf, localDay, mirrorJson, PROGRESS_CONTEXT_CHARS, PROGRESS_MIRROR_KEY, pruneRawChunks, quotaExceeded, rebuildAggregates, remapProgress, requestPersistence, resetChapter, restartChapterAt, saveFlush, saveLastChapter, saveProgressOnly, SessionClock, skippedState, stateFromMirror, toRecord, WriteBuffer, type ProgressRecord } from '../store/storage.ts';
import { MARKER, PAUSE_REASON_BY_MARKER, type PauseMarker } from '../store/rawlog.ts';
import { recordFlush, Recorder } from '../store/recorder.ts';
import { CharStats, speed } from '../store/stats.ts';
import typingMap from '../engine/typing-map.json';
import { InputAdapter } from '../reader/input.ts';
import { announce, createReader } from '../reader/reader.ts';
import { lastMinuteWpm, minuteMs, sessionSummary } from './session.ts';
import { KeySound } from '../reader/sound.ts';
import { loadSettings, parseSettings, saveSettings, serializeSettings, SETTINGS, SETTINGS_STORAGE_KEY, SettingsStore, type Settings, type SettingsStorage } from '../settings/settings.ts';
import { routeHash, type Route } from './router.ts';
// Inlined, not an image, so the logo follows the theme colors.
import logo from '../../presentation/assets/logo.svg?raw';

// Book fragments for choices the open text may not show yet (U6.6); sample classes draw each mark regardless of the live setting.
const typed = (text: string) => `<span class="sample__typed">${text}</span>`;
const sampleCaret = '<span class="sample__caret"></span>';
const sampleError = (text: string) => `<span class="sample__error">${text}</span>`;
const sampleMark = (mark: string) => `<span class="sample__mark">${mark}</span>`;
const sampleText = '<span class="sample__line">It is a truth universally</span>';
const sampleBar = (content: string) => `<span class="sample__bar">${content}</span>${sampleText}`;
const praised = (word: string, speed: number) => `<span class="sample__praised">${word}<span class="sample__praise">${speed}<span class="praise__stars">★</span></span></span>`;
const settingPreviews: Partial<Record<string, [choice: string, sample: string][]>> = {
	showReturns: [
		['Show', `${typed('in want of a wife.')}${sampleMark('↵')}<br>${sampleCaret}However little known`],
		['Hide', `${typed('in want of a wife.')}<br>${sampleCaret}However little known`],
	],
	showSpaces: [
		['Show', `${typed(`It${sampleMark('·')}is${sampleMark('·')}a${sampleMark('·')}`)}${sampleCaret}truth${sampleMark('·')}universally`],
		['Hide', `${typed('It is a ')}${sampleCaret}truth universally`],
	],
	showNextWord: [
		['Show', `${typed('It is a ')}${sampleCaret}<span class="sample__next">truth</span> universally`],
		['Hide', `${typed('It is a ')}${sampleCaret}truth universally`],
	],
	wordPraise: [
		['Show', `${praised('It', 84)}${typed(' is a ')}${praised('truth', 92)} ${sampleCaret}universally`],
		['Last word', `${typed('It is a ')}${praised('truth', 92)} ${sampleCaret}universally`],
		['Hide', `${typed('It is a truth ')}${sampleCaret}universally`],
	],
	errorDisplay: [
		['Show', `${typed(`It i${sampleError('z')} a truth univ`)}${sampleError('a')}${typed('rs')}${sampleCaret}ally`],
		['Recent', `${typed('It iz a truth univ')}${sampleError('a')}${typed('rs')}${sampleCaret}ally`],
		['Hide', `${typed('It iz a truth univars')}${sampleCaret}ally`],
	],
	showPosition: [
		['Show', `<span class="sample__head"><span>Chapter 1</span><span>Page 3 of 12</span></span>${sampleText}`],
		['Hide', sampleText],
	],
	showChapterProgress: [
		['Show', sampleBar('<span class="meter"><span class="meter__fill" style="--value: .4"></span></span>40%')],
		['Hide', sampleText],
	],
	showLiveStats: [
		['Show', sampleBar('<span class="sample__stat sample__stat--wpm"><strong>64</strong> wpm</span><span class="sample__stat"><strong>97%</strong> accuracy</span>')],
		['Hide', sampleText],
	],
	showLiveErrors: [
		['Show', sampleBar('<span class="sample__stat"><strong>3</strong> errors</span>')],
		['Hide', sampleText],
	],
};

function previewToggle(key: string, label: string): string {
	const choices = settingPreviews[key];
	if (!choices) return '';
	return `<button class="button button--ghost button--small preview-toggle" type="button" popovertarget="preview-${key}" aria-label="Preview ${label}" title="Preview"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg></button>
		<div class="setting-preview" id="preview-${key}" popover role="group" aria-label="${label} preview">${choices.map(([choice, sample]) =>
			`<span class="setting-preview__choice">${choice}</span><span class="sample">${sample}</span>`).join('')}</div>`;
}

// Common typographic chars first; the full table has hundreds of entries.
const standInExamples = ['“', '”', '„', '«', '»', '‘', '’', '—', '–', '…', 'æ', 'œ', 'ß', '½', '£', '€', '°', '×'];
function standInHelp(): string {
	const standIns: Record<string, string[]> = typingMap;
	return `<button class="button button--ghost button--small preview-toggle" type="button" popovertarget="help-allowStandIns" aria-label="About ASCII stand-ins" title="Help"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17h.01"/></svg></button>
		<div class="setting-preview setting-preview--help" id="help-allowStandIns" popover role="note" aria-label="ASCII stand-ins">
		<p>On: a plain keyboard key counts for a typographic character. Off: type each character exactly.</p>
		<dl class="stand-ins">${standInExamples.map(char => `<div><dt>${char}</dt><dd>${standIns[char]!.map(key => `<kbd>${key}</kbd>`).join(' or ')}</dd></div>`).join('')}</dl>
		<p>${Object.keys(standIns).length} characters in total.</p></div>`;
}

const setupKeys = ['errorDisplay', 'wordPraise', 'showLiveStats', 'showLiveErrors', 'showChapterProgress'] as const;
type VisibilityKey = typeof setupKeys[number] | 'showReturns' | 'showSpaces' | 'showNextWord' | 'showGhost' | 'showMetronome' | 'keySound' | 'allowStandIns';

function visibilityControl(key: VisibilityKey, setup = false): string {
	const audio = key === 'keySound' || key === 'showMetronome' || key === 'allowStandIns';
	const { label } = SETTINGS[key];
	const labelId = `${setup ? 'setup-' : ''}${key}-label`;
	return `<div class="field"><span class="field__label" id="${labelId}">${label}</span>
		<div class="field__control"><span class="segmented" role="group" aria-labelledby="${labelId}">
			<button class="segmented__option" type="button" data-visibility="${key}" value="shown">${audio ? 'On' : 'Show'}</button>
			${key === 'errorDisplay' ? '<button class="segmented__option" type="button" data-visibility="errorDisplay" value="recent" title="Current and previous word">Recent</button>' : ''}
			${key === 'wordPraise' ? '<button class="segmented__option" type="button" data-visibility="wordPraise" value="last" title="Last word only">Last word</button>' : ''}
			<button class="segmented__option" type="button" data-visibility="${key}" value="hidden">${audio ? 'Off' : 'Hide'}</button>
		</span>${setup ? '' : key === 'allowStandIns' ? standInHelp() : previewToggle(key, label)}</div></div>`;
}

function choiceLabel(value: string): string {
	const labels: Record<string, string> = {
		beam: 'I-beam', jump: 'Jumping', blink: 'Blinking', 'last-minute': 'Last minute', system: 'Auto', scheme: 'Color scheme', custom: 'Custom colors',
		serif: 'Literata (default)', sans: 'Sans serif', mono: 'Monospace',
		'dejavu-sans': 'DejaVu Sans', 'eb-garamond': 'EB Garamond', 'ibm-plex-mono': 'IBM Plex Mono',
		opendyslexic: 'OpenDyslexic', 'pt-sans': 'PT Sans', 'pt-serif': 'PT Serif',
	};
	return labels[value] ?? value.split('-').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
}

// Each segment shows the caret it picks on a word; movement and blink samples take the chosen shape.
function caretControl(key: 'caretShape' | 'caretMovement' | 'caretBlink'): string {
	const sample = (value: string) => key === 'caretShape'
		? `<span class="caret-sample" data-shape="${value}">tru<span class="caret-sample__at">t<span class="caret-sample__caret"></span></span>h</span>`
		: key === 'caretMovement'
			? `<span class="caret-sample caret-sample--moving" data-movement="${value}">truth<span class="caret-sample__caret"></span></span>`
			: `<span class="caret-sample" data-blink="${value}">tru<span class="caret-sample__at">t<span class="caret-sample__caret"></span></span>h</span>`;
	return `<div class="field field--stacked"><span class="field__label" id="${key}-label">${SETTINGS[key].label}</span>
		<span class="segmented caret-choices" role="group" aria-labelledby="${key}-label">${SETTINGS[key].choices.map(value =>
			`<button class="segmented__option" type="button" data-caret="${key}" value="${value}">${choiceLabel(value)}<span aria-hidden="true">${sample(value)}</span></button>`).join('')}</span></div>`;
}

function choiceControl(key: 'wpmWindow'): string {
	return `<label class="field"><span class="field__label">${SETTINGS[key].label}</span>
		<span class="navigation-select"><select data-choice="${key}">${SETTINGS[key].choices.map(value =>
			`<option value="${value}">${choiceLabel(value)}</option>`).join('')}</select></span></label>`;
}

function paceControl(key: 'ghostPace' | 'metronomeTempo'): string {
	const { label, min, max, step, unit } = SETTINGS[key];
	return `<label class="field"><span class="field__label">${label}</span>
		<span class="field__control"><input type="number" data-pace="${key}" min="${min}" max="${max}" step="${step}">${unit}</span></label>`;
}

// Both variants share the markup; CSS gives each its color scheme and cuts the dark one diagonally.
function schemeOption(scheme: typeof SETTINGS.colorScheme.choices[number]): string {
	const variant = `<span class="scheme-preview__variant"><span class="scheme-preview__name">${choiceLabel(scheme)}</span>
		<span class="scheme-preview__text"><span class="scheme-preview__typed">It is a truth univ</span><span class="scheme-preview__error">a</span><span class="scheme-preview__caret"></span>rsally acknowledged</span>
		<span class="scheme-preview__foot">64 WPM<span class="meter"><span class="meter__fill" style="--value: .4"></span></span>40%</span></span>`;
	return `<button class="scheme-option" type="button" data-scheme="${scheme}"><span class="visually-hidden">${choiceLabel(scheme)}</span><span class="scheme-preview" aria-hidden="true" data-color-scheme="${scheme}">${variant}${variant}</span></button>`;
}

// Reader colors first, then the progress and live stats around the text.
const colorKeys = ['backgroundColor', 'pageTextColor', 'textColor', 'typedTextColor', 'nextWordColor', 'caretColor', 'errorColor', 'errorBackground', 'praiseColor', 'praiseBadgeColor', 'praiseStarColor', 'mutedTextColor', 'primaryColor', 'dividerColor'] as const;
function colorControl(key: typeof colorKeys[number]): string {
	return `<div class="field"><label class="field__label" for="${key}">${SETTINGS[key].label}</label>
		<div class="field__control"><button class="button button--ghost button--small" type="button" aria-label="Reset ${SETTINGS[key].label}" title="Reset to theme color" data-reset="${key}" hidden><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg></button>
		<input type="color" id="${key}"></div></div>`;
}

const app = document.querySelector<HTMLElement>('#app');
if (!app) throw new Error('Missing #app element');
const settingsTabs = [
	['appearance', 'Appearance', 'M12 3a9 9 0 1 0 0 18c3 0-1-5 2-5h3a4 4 0 0 0 4-4 9 9 0 0 0-9-9ZM7 11h.5M10 7.5h.5M15 8h.5M17 12h.5'],
	['typing', 'Typing and caret', 'M2 5h20v14H2zM6 9h.3M10 9h.3M14 9h.3M18 9h.3M6 12h.3M10 12h.3M14 12h.3M18 12h.3M8 15h8'],
	['progress', 'Progress and pacing', 'M12 6a8 8 0 1 0 .01 0M10 2h4M12 2v4M12 14l3-4M18 8l2-2'],
	['sound', 'Sound', 'M3 9h4l5-4v14l-5-4H3zM16 9q3 3 0 6M19 6q6 6 0 12'],
	['file', 'Settings file', 'M5 3h9l5 5v13H5zM14 3v6h5M9 13h6M9 17h6'],
] as const;

function rangeControl(key: 'lineWidth' | 'wordSpacing' | 'letterSpacing'): string {
	const { label, min, max, step } = SETTINGS[key];
	return `<div class="field"><label class="field__label" for="${key}">${label}</label>
		<div class="field__control"><input type="range" id="${key}" data-range="${key}" min="${min}" max="${max}" step="${step}"><output for="${key}"></output></div></div>`;
}

app.innerHTML = `<div class="typing"><header class="wrap typing__bar"><a class="brand typing__brand" href="#/" aria-label="Zen-type home"><span class="brand__logo" aria-hidden="true">${logo}</span></a>
<span id="status" role="status">Loading book…</span>
<span class="meter" aria-hidden="true"><span class="meter__fill" id="chapter-meter"></span></span><span id="chapter-progress"></span>
<div id="live-aids" hidden>
	<span class="tag"><strong id="live-wpm"></strong> wpm</span>
	<span class="tag"><strong id="live-accuracy"></strong> accuracy</span>
	<span class="tag"><strong id="live-errors"></strong> <span id="error-label"></span></span>
</div>
<nav class="typing__menu" aria-label="Menu">
<a class="app-bar__link" href="#/" title="Home" aria-label="Home"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 10l9-8 9 8v11h-7v-7h-4v7H3z"/></svg></a>
<a class="app-bar__link" href="#/library" title="Books" aria-label="Books"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 4v16M7 4v16M11 6v14M15 5l5 15"/></svg></a>
<a class="app-bar__link" id="chapters-link" href="#/library" title="Chapters" aria-label="Chapters"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h1m4 0h11M4 12h1m4 0h11M4 18h1m4 0h11"/></svg></a>
<button class="app-bar__link" id="session-stats" type="button" title="Session statistics" aria-label="Session statistics" aria-haspopup="dialog"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 17l5-6 4 3 5-7 4 4"/></svg></button>
<button class="app-bar__link" id="settings-toggle" title="Settings" aria-label="Settings" type="button" aria-expanded="false" aria-controls="settings"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg></button>
<button class="app-bar__link" id="more-toggle" popovertarget="more-menu" title="More" aria-label="More" type="button"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.5" fill="currentColor"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/><circle cx="19" cy="12" r="1.5" fill="currentColor"/></svg></button>
<div id="more-menu" popover><button type="button" id="start-over">Start chapter over</button></div>
<button class="app-bar__link" id="fullscreen-toggle" type="button" aria-pressed="false" aria-label="Fullscreen" title="Fullscreen" hidden><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg></button></nav></header>
<aside class="settings-panel" id="settings" aria-labelledby="settings-title" hidden>
	<div class="settings-tabs" role="tablist" aria-label="Settings" aria-orientation="vertical">
		${settingsTabs.map(([name, label, path], index) => `<button type="button" role="tab" id="tab-${name}" aria-label="${label}" title="${label}" aria-controls="panel-${name}" aria-selected="${index === 0}" tabindex="${index === 0 ? 0 : -1}"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg></button>`).join('')}
	</div>
	<header class="settings-panel__head">
		<h2 class="page-head__title" id="settings-title">Settings</h2>
		<button class="button button--ghost button--small" id="settings-close" type="button" aria-label="Close settings"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l14 14M19 5 5 19"/></svg></button>
	</header>
	<div class="settings-body">
	<search class="settings-search"><input type="search" id="settings-search" placeholder="Search settings" aria-label="Search settings" autocomplete="off"></search>
	<p class="hint settings-no-match" id="settings-no-match" role="status" hidden>No setting matches.</p>
	<div class="settings-layout" role="tabpanel" id="panel-appearance" aria-labelledby="tab-appearance">
		<h3>Appearance</h3>
		<div class="field">
			<span class="field__label" id="theme-label">${SETTINGS.theme.label}</span>
			<div class="field__control"><span class="segmented" role="group" aria-labelledby="theme-label">
				${SETTINGS.theme.choices.map(mode =>
					`<button class="segmented__option" type="button" data-mode="${mode}">${choiceLabel(mode)}</button>`).join('')}
			</span></div>
		</div>
		<div class="field">
			<span class="field__label" id="color-mode-label">${SETTINGS.colorMode.label}</span>
			<div class="field__control"><span class="segmented" role="group" aria-labelledby="color-mode-label">
				${SETTINGS.colorMode.choices.map(mode =>
					`<button class="segmented__option" type="button" data-colors="${mode}">${choiceLabel(mode)}</button>`).join('')}
			</span></div>
		</div>
		<div class="scheme-list" id="scheme-list" role="group" aria-label="${SETTINGS.colorScheme.label}">${SETTINGS.colorScheme.choices.map(schemeOption).join('')}</div>
		${colorKeys.map(colorControl).join('')}
		<h3>Text</h3>
		<div class="field">
			<label class="field__label" id="font-label" for="font-face">${SETTINGS.fontFace.label}</label>
			<span class="navigation-select"><button type="button" id="font-face" popovertarget="fonts" aria-labelledby="font-label font-face"></button></span>
			<div id="fonts" popover role="group" aria-labelledby="font-label">
				${SETTINGS.fontFace.choices.map(value => `<button type="button" data-reader-font="${value}">${choiceLabel(value)}<span aria-hidden="true">The quick fox 123</span></button>`).join('')}
			</div>
		</div>
		<div class="field">
			<span class="field__label" id="font-size-label">Text size</span>
			<div class="text-size" role="group" aria-labelledby="font-size-label">
				<button type="button" data-step="-0.125" aria-label="Smaller text">−</button>
				<output id="text-size" aria-labelledby="font-size-label"></output>
				<button type="button" data-step="0.125" aria-label="Larger text">+</button>
			</div>
		</div>
		${rangeControl('lineWidth')}
		${rangeControl('wordSpacing')}
		${rangeControl('letterSpacing')}
	</div>
	<div class="settings-layout" role="tabpanel" id="panel-typing" aria-labelledby="tab-typing" hidden>
		<h3>Typing</h3>
		${visibilityControl('showReturns')}
		${visibilityControl('showSpaces')}
		${visibilityControl('showNextWord')}
		${visibilityControl('wordPraise')}
		${visibilityControl('errorDisplay')}
		${visibilityControl('allowStandIns')}
		<h3>Caret</h3>
		${caretControl('caretShape')}
		${caretControl('caretMovement')}
		${caretControl('caretBlink')}
	</div>
	<div class="settings-layout" role="tabpanel" id="panel-progress" aria-labelledby="tab-progress" hidden>
		<h3>Progress</h3>
		<div class="field">
			<span class="field__label" id="position-label">${SETTINGS.showPosition.label}</span>
			<div class="field__control"><span class="segmented" role="group" aria-labelledby="position-label">
				<button class="segmented__option" type="button" id="show-position">Show</button>
				<button class="segmented__option" type="button" id="hide-position">Hide</button>
			</span>${previewToggle('showPosition', SETTINGS.showPosition.label)}</div>
		</div>
		${visibilityControl('showChapterProgress')}
		${visibilityControl('showLiveStats')}
		${choiceControl('wpmWindow')}
		${visibilityControl('showLiveErrors')}
		<h3>Pacing</h3>
		${visibilityControl('showGhost')}
		${paceControl('ghostPace')}
	</div>
	<div class="settings-layout" role="tabpanel" id="panel-sound" aria-labelledby="tab-sound" hidden>
		<h3>Sound</h3>
		${visibilityControl('keySound')}
		${visibilityControl('showMetronome')}
		${paceControl('metronomeTempo')}
	</div>
	<div class="settings-layout" role="tabpanel" id="panel-file" aria-labelledby="tab-file" hidden>
		<h3>Settings file</h3>
		<div class="field">
			<span class="field__label">JSON file</span>
			<div class="field__control">
				<button class="button button--quiet button--small" id="settings-export" type="button">Export</button>
				<label class="button button--quiet button--small file-button">Import<input class="visually-hidden" id="settings-import" type="file" accept=".json,application/json"></label>
			</div>
		</div>
		<p class="hint" id="settings-file-status" role="status"></p>
		</details>
	</div>
	</div>
</aside>
<main class="typing__page"><h1 class="visually-hidden" id="typing-heading">Typing</h1><p id="readonly" hidden>This book is open for typing in another tab. <button id="takeover" type="button">Continue here</button></p><p id="outdated" hidden>Zen-type was updated in another tab. <button id="reload" type="button">Reload</button></p>
<section id="pdf-view" class="pdf-view" aria-hidden="true" hidden></section>
<div id="pdf-handle" class="pdf-view__handle" role="separator" aria-orientation="horizontal" aria-label="PDF page size" aria-valuemin="0" aria-valuemax="80" tabindex="0" title="Drag to resize or collapse the PDF page" hidden></div>
<article class="book-page"><header class="book-page__head">
<div id="book-position" hidden><span id="chapter-name"></span><span id="page-number"></span></div>
</header>
<div class="book-page__body"><div id="reader" aria-label="Book text"><div id="text"></div><div id="overlay" aria-hidden="true"><span id="caret"></span></div><textarea id="input" aria-label="Type the book text" aria-describedby="typing-keys" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="next"></textarea></div></div>
<p id="capslock" class="hint" role="status" hidden>Caps Lock is on.</p>
<p id="announcer" class="visually-hidden" role="status"></p>
<p id="typing-keys" class="visually-hidden">F2 reads the current sentence. Escape opens the menu.</p>
<footer class="book-page__foot">
<button id="previous-page" aria-label="Previous page" disabled>‹</button>
<button id="chapter-number" aria-haspopup="dialog" title="Table of contents and page navigation" disabled></button>
<button id="return-to-caret" hidden>Back to typing</button>
<button id="start-here" aria-haspopup="dialog" hidden>Start typing here</button>
<button id="next-page" aria-label="Next page" disabled>›</button>
<p class="hint">Click the text to type. Press Enter at the end of each paragraph.</p>
</footer></article></main>
<dialog id="navigation" aria-labelledby="navigation-title">
<header><div class="running-head"><span id="navigation-book"></span></div>
<h2 id="navigation-title">Table of contents</h2><button id="close-navigation" aria-label="Close navigation">✕</button></header>
<div class="chapter-picker"><div class="navigation-select"><select id="contents" aria-label="Chapter"></select></div><button id="open-chapter">Open</button></div>
<div class="chapter-actions"><button id="previous-chapter" aria-label="Previous chapter">‹ Previous</button><button id="next-chapter" aria-label="Next chapter">Next ›</button></div>
<form><div class="navigation-select"><select id="unit" aria-label="Go to"><option value="page">Page</option><option value="percent">Percent</option></select></div>
<input id="destination" aria-label="Destination" aria-describedby="page-total" type="number" min="1" required>
<span id="page-total" role="status"></span><button value="accept">Go</button></form>
</dialog>
<dialog id="chapter-end" aria-labelledby="chapter-end-title" aria-describedby="chapter-result">
<h2 id="chapter-end-title"></h2>
<p id="chapter-result" role="status"></p>
<small>Press any key or click to continue.</small>
<button value="accept" autofocus></button>
</dialog>
<dialog id="settings-import-confirm" aria-labelledby="settings-import-title" aria-describedby="settings-import-text">
<h2 id="settings-import-title">Replace settings?</h2>
<p id="settings-import-text"></p>
<form method="dialog"><button value="cancel" autofocus>Cancel</button><button value="accept">Replace settings</button></form>
</dialog>
<dialog id="start-over-confirm" aria-labelledby="start-over-title" aria-describedby="start-over-text">
<h2 id="start-over-title">Start chapter over?</h2>
<p id="start-over-text">Your position goes back to the chapter start, and chapter statistics count only new typing. Typing statistics keep every session.</p>
<form method="dialog"><button value="cancel" autofocus>Cancel</button><button value="accept">Start over</button></form>
</dialog>
<dialog id="start-here-confirm" aria-labelledby="start-here-title" aria-describedby="start-here-text">
<h2 id="start-here-title">Start typing here?</h2>
<p id="start-here-text"></p>
<form method="dialog"><button value="cancel" autofocus>Cancel</button><button value="accept">Start typing here</button></form>
</dialog>
<dialog id="progress-remap" aria-labelledby="progress-remap-title" aria-describedby="progress-remap-text">
<h2 id="progress-remap-title">Book text changed</h2>
<p id="progress-remap-text"></p>
<form method="dialog"><button value="cancel">Start chapter over</button><button value="accept" autofocus></button></form>
</dialog></div>`;

const menuBar = document.querySelector<HTMLElement>('.typing__bar')!;
const menuEntry = menuBar.querySelector<HTMLElement>('.typing__menu a')!;
const chaptersLink = document.querySelector<HTMLAnchorElement>('#chapters-link')!;
/** Window event that opens the session popup in the shell; `detail` is a session id, or undefined for the newest session. */
export const SESSION_STATS_EVENT = 'zen-type:session-stats';
// The stats page reads on mount, before the route change blurs the input and saves, so save on click first.
// The popup reads at once, so the flush transaction opens first.
document.querySelector('#session-stats')!.addEventListener('click', () => {
	save();
	dispatchEvent(new CustomEvent(SESSION_STATS_EVENT, { detail: sessions.current?.sessionId }));
});
const settingsPanel = document.querySelector<HTMLElement>('#settings')!;
const tabButtons = [...settingsPanel.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
const settingsBody = settingsPanel.querySelector<HTMLElement>('.settings-body')!;
const settingsSearch = settingsPanel.querySelector<HTMLInputElement>('#settings-search')!;
const settingsNoMatch = settingsPanel.querySelector<HTMLElement>('#settings-no-match')!;
// A search shows matches from every tab; a class, not `hidden`, so it never fights the settings that hide their own rows.
function filterSettings(): void {
	const query = settingsSearch.value.trim().toLocaleLowerCase();
	let anyMatch = false;
	for (const tab of tabButtons) {
		const panel = document.getElementById(tab.getAttribute('aria-controls')!)!;
		const sections: { heading: Element; items: Element[] }[] = [];
		for (const item of panel.children) {
			if (item.tagName === 'H3') sections.push({ heading: item, items: [] });
			else sections.at(-1)?.items.push(item);
		}
		let panelMatch = false;
		for (const { heading, items } of sections) {
			// A matching heading keeps its whole section, so "sound" lists every sound setting.
			const headingMatch = heading.textContent!.toLocaleLowerCase().includes(query);
			let sectionMatch = false;
			for (const item of items) {
				const name = item.querySelector('.field__label')?.textContent ?? item.getAttribute('aria-label') ?? '';
				const match = !query || headingMatch || name.toLocaleLowerCase().includes(query);
				item.classList.toggle('search-miss', !match);
				if (match && !(item as HTMLElement).hidden) sectionMatch = true;
			}
			heading.classList.toggle('search-miss', query !== '' && !sectionMatch);
			panelMatch ||= sectionMatch;
		}
		panel.hidden = query ? !panelMatch : tab.getAttribute('aria-selected') !== 'true';
		anyMatch ||= panelMatch;
	}
	settingsNoMatch.hidden = !query || anyMatch;
	settingsPanel.toggleAttribute('data-searching', query !== '');
}
settingsSearch.oninput = filterSettings;
for (const [index, tab] of tabButtons.entries()) {
	tab.onclick = () => {
		for (const item of tabButtons) {
			item.tabIndex = item === tab ? 0 : -1;
			item.setAttribute('aria-selected', String(item === tab));
			document.getElementById(item.getAttribute('aria-controls')!)!.hidden = item !== tab;
		}
		settingsSearch.value = '';
		filterSettings();
		settingsBody.scrollTop = 0;
	};
	tab.onkeydown = event => {
		let next = index;
		switch (event.key) {
			case 'ArrowDown': next = (index + 1) % tabButtons.length; break;
			case 'ArrowUp': next = (index + tabButtons.length - 1) % tabButtons.length; break;
			case 'Home': next = 0; break;
			case 'End': next = tabButtons.length - 1; break;
			default: return;
		}
		event.preventDefault();
		tabButtons[next]!.focus();
		tabButtons[next]!.click();
	};
}
const settingsToggle = document.querySelector<HTMLButtonElement>('#settings-toggle')!;
const status = document.querySelector<HTMLElement>('#status')!;
const bookTitle = document.createElement('span');
bookTitle.id = 'book-title';
const typingHeading = document.querySelector<HTMLElement>('#typing-heading')!;
const showPosition = document.querySelector<HTMLButtonElement>('#show-position')!;
const hidePosition = document.querySelector<HTMLButtonElement>('#hide-position')!;
const bookPosition = document.querySelector<HTMLElement>('#book-position')!;
const chapterName = document.querySelector<HTMLElement>('#chapter-name')!;
const pageNumber = document.querySelector<HTMLElement>('#page-number')!;
const sessionLine = document.querySelector<HTMLElement>('.session-line')!;
const chapterNumber = document.querySelector<HTMLButtonElement>('#chapter-number')!;
const previousPage = document.querySelector<HTMLButtonElement>('#previous-page')!;
const nextPage = document.querySelector<HTMLButtonElement>('#next-page')!;
const returnToCaret = document.querySelector<HTMLButtonElement>('#return-to-caret')!;
const pdfPane = document.querySelector<HTMLElement>('#pdf-view')!;
const pdfHandle = document.querySelector<HTMLElement>('#pdf-handle')!;
const typingHint = document.querySelector<HTMLElement>('.book-page__foot .hint')!;
const startHere = document.querySelector<HTMLButtonElement>('#start-here')!;
const navigation = document.querySelector<HTMLDialogElement>('#navigation')!;
const chapterEnd = document.querySelector<HTMLDialogElement>('#chapter-end')!;
const chapterResult = document.querySelector<HTMLElement>('#chapter-result')!;
const contents = document.querySelector<HTMLSelectElement>('#contents')!;
const previousChapter = document.querySelector<HTMLButtonElement>('#previous-chapter')!;
const nextChapter = document.querySelector<HTMLButtonElement>('#next-chapter')!;
const unit = document.querySelector<HTMLSelectElement>('#unit')!;
const destination = document.querySelector<HTMLInputElement>('#destination')!;
const pageTotal = document.querySelector<HTMLElement>('#page-total')!;
const go = navigation.querySelector<HTMLButtonElement>('button[value="accept"]')!;
const readonlyNotice = document.querySelector<HTMLElement>('#readonly')!;
const takeover = document.querySelector<HTMLButtonElement>('#takeover')!;
const outdatedNotice = document.querySelector<HTMLElement>('#outdated')!;
// Hoisted functions do not see the null check on `app`; this copy keeps its narrowed type.
const typingPage = app;
let typingShown = false;
// Chapter shown in reader mode (U11); the engine stays on the typing chapter, so reading never moves progress.
let readChapter: number | undefined;
let outdated = false;
let book: ReaderBook;
let bookId = '';
let chapterIndex = 0;
let engine: Engine;
let loadVersion = 0;
let openVersion = 0;
// Epoch milliseconds keep key times ordered across reloads.
let lastTime = 0;
// Strictly increasing, so an op's `t` names exactly one keystroke (recorder); coarse browser timers repeat values.
const now = (): number => (lastTime = Math.max(performance.timeOrigin + performance.now(), lastTime + 0.001));
const inputAdapter = new InputAdapter(now);
const keySound = new KeySound();
let previewBeat = false;
// Reading `localStorage` throws when the browser blocks site storage; settings then live for this page load only.
let settingsStorage: SettingsStorage = { getItem: () => null, setItem: () => {} };
let setupPending = true;
try {
	setupPending = localStorage.getItem(SETTINGS_STORAGE_KEY) === null;
	settingsStorage = localStorage;
}
catch (error) {
	console.error(error);
}
const initialSettings = loadSettings(settingsStorage);
const settings = new SettingsStore(document.documentElement, initialSettings);
const fonts = settingsPanel.querySelector<HTMLElement>('#fonts')!;
const fontFace = settingsPanel.querySelector<HTMLButtonElement>('#font-face')!;
const fontButtons = [...fonts.querySelectorAll('button')];
for (const button of fontButtons) {
	button.onclick = () => {
		settings.set('fontFace', button.dataset.readerFont as typeof settings.values.fontFace);
		fonts.hidePopover();
		fontFace.focus();
	};
}
settings.subscribe(values => {
	fontFace.textContent = choiceLabel(values.fontFace);
	for (const button of fontButtons) button.setAttribute('aria-pressed', String(button.dataset.readerFont === values.fontFace));
});
fonts.ontoggle = () => {
	if (fonts.matches(':popover-open')) fonts.querySelector<HTMLButtonElement>('[aria-pressed="true"]')!.focus();
};
fonts.onkeydown = event => {
	const index = fontButtons.indexOf(event.target as HTMLButtonElement);
	if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
		event.preventDefault();
		fontButtons[index + (event.key === 'ArrowDown' ? 1 : -1)]?.focus();
	}
};
for (const button of settingsPanel.querySelectorAll<HTMLButtonElement>('[data-mode]')) {
	const mode = button.dataset.mode as typeof settings.values.theme;
	button.onclick = () => settings.set('theme', mode);
	settings.subscribe(values => button.setAttribute('aria-pressed', String(values.theme === mode)));
}
const schemeList = settingsPanel.querySelector<HTMLElement>('#scheme-list')!;
for (const button of settingsPanel.querySelectorAll<HTMLButtonElement>('[data-colors]')) {
	const mode = button.dataset.colors as typeof settings.values.colorMode;
	button.onclick = () => settings.set('colorMode', mode);
	settings.subscribe(values => button.setAttribute('aria-pressed', String(values.colorMode === mode)));
}
settings.subscribe(values => schemeList.hidden = values.colorMode !== 'scheme');
for (const button of schemeList.querySelectorAll<HTMLButtonElement>('[data-scheme]')) {
	const scheme = button.dataset.scheme as typeof settings.values.colorScheme;
	button.onclick = () => settings.set('colorScheme', scheme);
	settings.subscribe(values => button.setAttribute('aria-pressed', String(values.colorScheme === scheme)));
}
// A single-variant scheme sets its own `color-scheme`; the others keep the preview default `light dark`.
function markSingleVariantSchemes(): void {
	for (const preview of schemeList.querySelectorAll<HTMLElement>('.scheme-preview')) {
		preview.toggleAttribute('data-single-variant', getComputedStyle(preview).colorScheme !== 'light dark');
	}
}
function bindVisibility(button: HTMLButtonElement, preview?: (values: Settings) => void): () => void {
	const key = button.dataset.visibility as VisibilityKey;
	const value = key === 'errorDisplay' || key === 'wordPraise' ? button.value as Settings[typeof key] : button.value === 'shown';
	button.onclick = () => {
		if (key === 'showMetronome') previewBeat = value === true;
		settings.set(key, value);
		if (key === 'showMetronome') updateLiveAids();
	};
	if (preview) {
		const show = () => preview({ ...settings.values, [key]: value });
		const restore = () => preview(settings.values);
		button.onpointerenter = event => { if (event.pointerType === 'mouse') show(); };
		button.onpointerleave = restore;
		button.onfocus = show;
		button.onblur = restore;
	}
	return settings.subscribe(values => button.setAttribute('aria-pressed', String(values[key] === value)));
}
for (const button of settingsPanel.querySelectorAll<HTMLButtonElement>('[data-visibility]')) bindVisibility(button);

function showSetup(): void {
	const dialog = document.createElement('dialog');
	dialog.id = 'typing-setup';
	dialog.setAttribute('aria-labelledby', 'setup-title');
	dialog.innerHTML = `
		<header><h2 id="setup-title">What would you like to see while typing?</h2>
			<button class="button button--ghost" type="button" aria-label="Close setup" autofocus><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l14 14M19 5 5 19"/></svg></button>
		</header>
		<div class="setup-layout">
			<div class="setup-controls">
				<div class="setup-presets">
					<button type="button" value="hidden">Distraction free<span class="sample" aria-hidden="true">${typed('It is a ')}${sampleCaret}truth</span></button>
					<button type="button" value="shown">With errors<span class="sample" aria-hidden="true">${typed(`It i${sampleError('s')} a `)}${sampleCaret}truth</span></button>
				</div>
				${setupKeys.map(key => visibilityControl(key, true)).join('')}
			</div>
			<div class="setup-page sample" aria-hidden="true">
				<div class="sample__head">Chapter 1</div>
				<p>${typed(`The e${sampleError('a')}rly morning ${praised('light', 84)} fell across the o${sampleError('p')}en ${praised('book', 92)} `)}${sampleCaret}and a soft breeze stirred the pages.</p>
				<div class="sample__bar setup-progress"><span class="meter"><span class="meter__fill" style="--value: .4"></span></span>40%</div>
				<div class="sample__bar"><span class="sample__stat sample__stat--wpm"><strong>64</strong> wpm</span><span class="sample__stat"><strong>97%</strong> accuracy</span><span class="sample__stat"><strong>2</strong> errors</span></div>
			</div>
		</div>`;
	const page = dialog.querySelector<HTMLElement>('.setup-page')!;
	const preview = (values: Settings) => {
		for (const key of setupKeys) page.dataset[key] = String(values[key]);
	};
	const unsubscribe = [...dialog.querySelectorAll<HTMLButtonElement>('[data-visibility]')].map(button => bindVisibility(button, preview));
	unsubscribe.push(settings.subscribe(preview));
	for (const button of dialog.querySelectorAll<HTMLButtonElement>('.setup-presets button')) {
		const withErrors = button.value === 'shown';
		const preset = {
			errorDisplay: withErrors ? 'shown' : 'hidden',
			wordPraise: 'hidden',
			showLiveStats: withErrors,
			showLiveErrors: false,
			showChapterProgress: withErrors,
		} as const;
		button.onclick = () => settings.replaceAll({ ...settings.values, ...preset });
		unsubscribe.push(settings.subscribe(values => {
			const selected = setupKeys.every(key => values[key] === preset[key]);
			button.setAttribute('aria-pressed', String(selected));
		}));
	}
	dialog.querySelector('header button')!.addEventListener('click', () => dialog.close());
	dialog.onclose = () => {
		for (const stop of unsubscribe) stop();
		dialog.remove();
	};
	typingPage.append(dialog);
	dialog.showModal();
}
// A mouse opens previews on hover; touch has no hover, so it keeps the click toggle.
for (const toggle of settingsPanel.querySelectorAll<HTMLButtonElement>('.preview-toggle')) {
	const preview = toggle.popoverTargetElement as HTMLElement;
	// While hover-opened, `data-hover` lets the pointer pass through the preview to the rows it covers.
	const setHover = (hover: boolean) => preview.toggleAttribute('data-hover', hover);
	toggle.onpointerenter = event => {
		if (event.pointerType !== 'mouse' || preview.matches(':popover-open')) return;
		// `source` makes the button the anchor, as a click on `popovertarget` does.
		preview.showPopover({ source: toggle });
		setHover(true);
	};
	toggle.onpointerleave = event => {
		if (event.pointerType === 'mouse' && preview.hasAttribute('data-hover')) preview.hidePopover();
	};
	// A click on a hovered preview pins it open instead of toggling it shut.
	toggle.onclick = event => {
		if (!preview.hasAttribute('data-hover')) return;
		event.preventDefault();
		setHover(false);
	};
	preview.addEventListener('toggle', () => {
		if (!preview.matches(':popover-open')) setHover(false);
	});
}
for (const button of settingsPanel.querySelectorAll<HTMLButtonElement>('[data-caret]')) {
	const key = button.dataset.caret as Parameters<typeof caretControl>[0];
	button.onclick = () => settings.set(key, button.value as typeof settings.values[typeof key]);
	settings.subscribe(values => button.setAttribute('aria-pressed', String(values[key] === button.value)));
}
for (const select of settingsPanel.querySelectorAll<HTMLSelectElement>('[data-choice]')) {
	const key = select.dataset.choice as Parameters<typeof choiceControl>[0];
	select.onchange = () => settings.set(key, SETTINGS[key].choices[select.selectedIndex]!);
	settings.subscribe(values => {
		select.value = values[key];
		if (key === 'wpmWindow') select.closest('label')!.hidden = !values.showLiveStats;
	});
}
for (const field of settingsPanel.querySelectorAll<HTMLInputElement>('[data-pace]')) {
	const key = field.dataset.pace as Parameters<typeof paceControl>[0];
	field.onchange = () => {
		if (key === 'metronomeTempo') previewBeat = settings.values.showMetronome;
		settings.set(key, Math.round(field.valueAsNumber));
		field.valueAsNumber = settings.values[key];
	};
	settings.subscribe(values => {
		field.valueAsNumber = values[key];
		if (key === 'ghostPace') field.closest('label')!.hidden = !values.showGhost;
	});
}
const palette = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true })!;
// Resolve swatches in the reader's palette even when settings use the opposite mode.
palette.canvas.hidden = true;
document.body.append(palette.canvas);
const prefersDark = matchMedia('(prefers-color-scheme: dark)');
// Pickers edit the colors of the variant in use; read from CSS, because single-variant color schemes set their own `color-scheme`.
const colorKey = (key: typeof colorKeys[number]) => {
	const { colorScheme } = getComputedStyle(document.documentElement);
	return colorScheme === 'dark' || (colorScheme !== 'light' && prefersDark.matches) ? `${key}Dark` as const : key;
};
const syncColors: (() => void)[] = [];
for (const key of colorKeys) {
	const picker = settingsPanel.querySelector<HTMLInputElement>(`#${key}`)!;
	const reset = settingsPanel.querySelector<HTMLButtonElement>(`[data-reset="${key}"]`)!;
	picker.oninput = () => settings.set(colorKey(key), picker.value);
	reset.onclick = () => settings.set(colorKey(key), '');
	settings.subscribe(values => picker.closest<HTMLElement>('.field')!.hidden = values.colorMode !== 'custom');
	const themeColor = SETTINGS[key].cssVariable.replace(/^--(.*)-light$/, '--theme-$1');
	const syncColor = () => {
		const value = settings.values[colorKey(key)];
		reset.hidden = !value;
		// Native color inputs need hex even when the theme uses light-dark() or oklch(); a drawn pixel is always sRGB.
		palette.canvas.style.color = `var(${themeColor})`;
		palette.fillStyle = getComputedStyle(palette.canvas).color;
		palette.fillRect(0, 0, 1, 1);
		const [red, green, blue] = palette.getImageData(0, 0, 1, 1).data;
		picker.value = value || `#${[red, green, blue].map(channel => channel!.toString(16).padStart(2, '0')).join('')}`;
	};
	syncColors.push(syncColor);
}
function refreshColors(): void {
	if (!settingsPanel.hidden) for (const syncColor of syncColors) syncColor();
}
settings.subscribe(refreshColors);
prefersDark.addEventListener('change', refreshColors);
showPosition.onclick = () => settings.set('showPosition', true);
hidePosition.onclick = () => settings.set('showPosition', false);
settings.subscribe((values) => {
	showPosition.setAttribute('aria-pressed', String(values.showPosition));
	hidePosition.setAttribute('aria-pressed', String(!values.showPosition));
	bookPosition.hidden = !values.showPosition;
	inputAdapter.allowRepeat = values.allowRepeat;
	inputAdapter.allowWordDelete = values.allowWordDelete;
	keySound.enabled = values.keySound;
});
// Stand-ins switch live; keys already typed keep their verdicts. Recompile only on a real change.
const NO_ALTERNATIVES: Alternatives = {};
let alternatives: Alternatives = typingMap;
settings.subscribe((values) => {
	const chosen = values.allowStandIns ? typingMap : NO_ALTERNATIVES;
	if (chosen === alternatives) return;
	alternatives = chosen;
	engine?.setAlternatives(alternatives);
});
settings.subscribe(values => {
	if (setupPending && values === initialSettings) return;
	setupPending = false;
	saveSettings(settingsStorage, values);
});
// Settings file (U10.7): same JSON as storage, so an import runs the storage migrations.
const settingsFileStatus = settingsPanel.querySelector<HTMLElement>('#settings-file-status')!;
const importConfirm = document.querySelector<HTMLDialogElement>('#settings-import-confirm')!;
const progressRemap = document.querySelector<HTMLDialogElement>('#progress-remap')!;
settingsPanel.querySelector<HTMLButtonElement>('#settings-export')!.onclick = () => {
	const link = document.createElement('a');
	link.href = URL.createObjectURL(new Blob([serializeSettings(settings.values)], { type: 'application/json' }));
	link.download = 'zen-type-settings.json';
	link.click();
	URL.revokeObjectURL(link.href);
	settingsFileStatus.textContent = 'Exported settings.';
};
settingsPanel.querySelector<HTMLInputElement>('#settings-import')!.onchange = async event => {
	const input = event.currentTarget as HTMLInputElement;
	const file = input.files?.[0];
	// Cleared, so choosing the same file again fires `change`.
	input.value = '';
	if (!file) return;
	const values = parseSettings(await file.text());
	if (!values) {
		settingsFileStatus.textContent = `${file.name} is not a settings file.`;
		return;
	}
	importConfirm.querySelector('#settings-import-text')!.textContent = `Settings from ${file.name} replace all current settings. Export first to keep them.`;
	// Escape closes without a button value, which counts as cancel.
	importConfirm.returnValue = '';
	importConfirm.showModal();
	await new Promise(resolve => importConfirm.addEventListener('close', resolve, { once: true }));
	if (importConfirm.returnValue !== 'accept') {
		settingsFileStatus.textContent = 'Import cancelled.';
		return;
	}
	settings.replaceAll(values);
	settingsFileStatus.textContent = `Imported settings from ${file.name}.`;
};
// A-/A+, line width (U5.8) and word spacing buttons: `set` clamps to the registry range; a button at its limit is disabled.
const textSize = settingsPanel.querySelector<HTMLOutputElement>('#text-size')!;
for (const button of settingsPanel.querySelectorAll<HTMLButtonElement>('[data-step]')) {
	const step = Number(button.dataset.step);
	button.onclick = () => settings.set('fontSize', settings.values.fontSize + step);
	settings.subscribe(({ fontSize }) => {
		button.disabled = step < 0 ? fontSize <= SETTINGS.fontSize.min : fontSize >= SETTINGS.fontSize.max;
	});
}
settings.subscribe(({ fontSize }) => textSize.value = `${fontSize} ${SETTINGS.fontSize.unit}`);
for (const slider of settingsPanel.querySelectorAll<HTMLInputElement>('[data-range]')) {
	const key = slider.dataset.range as Parameters<typeof rangeControl>[0];
	const { min, max, unit } = SETTINGS[key];
	const output = slider.parentElement!.querySelector('output')!;
	slider.oninput = () => settings.set(key, slider.valueAsNumber);
	settings.subscribe(values => {
		slider.valueAsNumber = values[key];
		slider.style.setProperty('--fill', `${100 * (values[key] - min) / (max - min)}%`);
		output.value = `${key === 'lineWidth' ? '' : '+'}${values[key]} ${unit}`;
		slider.setAttribute('aria-valuetext', output.value);
	});
}
// Fires only in other tabs; their re-save writes the same JSON, which fires no further event.
addEventListener('storage', (event) => {
	// `key` is null after `localStorage.clear()`.
	if (event.key === SETTINGS_STORAGE_KEY || event.key === null) settings.replaceAll(loadSettings(settingsStorage));
});

const sessions = new SessionClock();
function checkPersistence(): void {
	if (!input.readOnly && document.visibilityState === 'visible') void requestPersistence().catch(console.error);
}
let recorder: Recorder | undefined;
const charStats = new CharStats();
let latestProgress: ProgressRecord;
let saveWarning = '';
// Input always starts a session first, so a non-empty batch has a session and a recorder.
const buffer = new WriteBuffer(
	(batch) => {
		const session = sessions.current!;
		const flushed = recordFlush(batch, recorder!, charStats, session);
		const state = engine.state();
		const offset = engine.cursor();
		const position = { offset, context: book.text.slice(offset, offset + PROGRESS_CONTEXT_CHARS), updatedAt: now(), sessionId: session.sessionId };
		loadedProgressTime = position.updatedAt;
		const record = toRecord(bookId, chapterIndex, book.textHash, state, charStats.flags(state.start, state.end), position);
		latestProgress = record;
		// Synchronous, so it survives a page close that cuts the IndexedDB write short.
		try {
			// A pause alone must not supersede saved typing if unload cuts its transaction short.
			if (batch.ops.length || batch.keys.some(event => !PAUSE_REASON_BY_MARKER.has(event.key))) {
				databaseEvents.dispatchEvent(new CustomEvent('typing-progress', { detail: record }));
				localStorage.setItem(PROGRESS_MIRROR_KEY, mirrorJson(record));
			}
		}
		catch (error) {
			console.error(error);
		}
		// The clock adds active time to `session` meanwhile, so take only the flush counts.
		const { errorsByType, matchedChars, latencyHistogram, series } = flushed.session;
		Object.assign(session, { errorsByType, matchedChars, latencyHistogram, series });
		const header = structuredClone(flushed.session);
		const day = localDay(position.updatedAt);
		const paused = offset === state.end || batch.keys.some(event => PAUSE_REASON_BY_MARKER.has(event.key));
		return () => saveFlush(record, header, flushed.chunk, flushed.stats, day)
			.then(chapter => {
				if (record === latestProgress && saveWarning && status.textContent === saveWarning) {
					status.replaceChildren(bookTitle);
					saveWarning = '';
				}
				if (chapterEnd.open && chapter.bookId === bookId && chapter.chapter === chapterIndex && offset === state.end) {
					const errorRate = chapter.attempts ? (100 * chapter.errors / chapter.attempts).toFixed(1) + '%' : '–';
					chapterResult.textContent = `${Math.round(speed([chapter]).wpm)} WPM · ${errorRate} error rate`;
				}
				if (paused) checkPersistence();
				tabs.postMessage({ type: 'progress', bookId: record.bookId, chapter: record.chapter } satisfies TabMessage);
			});
	},
	async (error) => {
		saveWarning = `Could not save progress: ${String(error)}`;
		if (quotaExceeded(error)) {
			try {
				await saveProgressOnly(latestProgress);
				saveWarning = 'Storage full. Progress saved. Free space to save statistics.';
			}
			catch (failure) {
				saveWarning = `Could not save progress: ${String(failure)}`;
			}
		}
		status.textContent = saveWarning;
		if (chapterEnd.open) chapterResult.textContent = status.textContent;
	},
);
const save = (): void => buffer.flush();
const SYNC_IDLE_MS = 500;
const SYNC_INTERVAL_MS = 5000;
let syncIdle: number | undefined;
let syncInterval: number | undefined;

export function setTypingSync(enabled: boolean): void {
	clearInterval(syncInterval);
	clearTimeout(syncIdle);
	syncInterval = enabled ? window.setInterval(save, SYNC_INTERVAL_MS) : undefined;
}
const reader = createReader({ inputAdapter, menuEntry, isShown: () => typingShown, isReading: () => readChapter !== undefined, touchSession, onBatch: recordInput, onCorrectKey: () => keySound.play(), onPaginationChange: updatePagination, onPageChange: updatePageButtons,
	loadOps: async index => {
		const source = book.chapters[index]!;
		return fromRecord(await loadProgress(bookId, index), book.textHash, source.start, source.end)?.ops;
	} });
const { input } = reader;
// Font settings move the text; the caret and error marks follow it.
settings.subscribe(reader.refreshLayout);

let totalPages: number | undefined;
function updatePosition(): void {
	if (bookPosition.hidden) return;
	const title = (reader.previewChapter ?? book.chapters[chapterIndex]!).title;
	const page = totalPages ? `Page ${reader.currentPage()} of ${totalPages}` : 'Counting pages…';
	if (chapterName.textContent !== title) {
		chapterName.textContent = title;
		chapterName.title = title;
	}
	if (pageNumber.textContent !== page) pageNumber.textContent = page;
}

function updatePageButtons(): void {
	updatePosition();
	const source = reader.previewChapter ?? book.chapters[chapterIndex];
	const first = source === book.chapters[0];
	const last = source === book.chapters.at(-1);
	const page = first || last ? reader.pagination() : null;
	const atStart = first && (!page || page.index === 0);
	const atEnd = last && (!page || page.index === page.starts.length - 1);
	if (previousPage.disabled !== atStart) previousPage.disabled = atStart;
	if (nextPage.disabled !== atEnd) nextPage.disabled = atEnd;
}

function updateNavigation(): void {
	const index = reader.previewChapter ? book.chapters.indexOf(reader.previewChapter) : chapterIndex;
	chapterNumber.textContent = `Chapter ${index + 1} of ${book.chapters.length}`;
	returnToCaret.hidden = !reader.previewChapter;
	startHere.hidden = readChapter === undefined || !reader.previewChapter;
	// A reload reopens the chapter being read, not the one reader mode started on.
	if (readChapter !== undefined && reader.previewChapter && readChapter !== index) {
		readChapter = index;
		history.replaceState(null, '', routeHash({ screen: 'typing', bookId, chapter: index, read: true }));
	}
}

function startReading(index: number): void {
	readChapter = index;
	typingHint.hidden = true;
	updateLiveAids();
	input.blur();
	reader.browse(book.chapters[index] ?? book.chapters[chapterIndex]!);
	updateNavigation();
}

previousPage.onclick = () => { reader.turnPage(-1); updateNavigation(); };
nextPage.onclick = () => { reader.turnPage(1); updateNavigation(); };
returnToCaret.onclick = () => input.focus({ preventScroll: true });
// Touch reader (U14.4): touch has no hover or page keys, so swipes turn pages and a tap starts typing.
const SWIPE_MIN_PX = 48;
const writingArea = document.querySelector<HTMLElement>('.book-page__body')!;
let swipeStart: PointerEvent | undefined;
let swiped = false;
writingArea.addEventListener('pointerdown', event => {
	swiped = false;
	swipeStart = event.pointerType === 'touch' && event.isPrimary && reader.previewChapter ? event : undefined;
});
writingArea.addEventListener('pointercancel', () => { swipeStart = undefined; });
writingArea.addEventListener('pointerup', event => {
	if (!swipeStart || event.pointerId !== swipeStart.pointerId) return;
	const across = event.clientX - swipeStart.clientX;
	const down = event.clientY - swipeStart.clientY;
	swipeStart = undefined;
	if (Math.abs(across) < SWIPE_MIN_PX || Math.abs(across) < 2 * Math.abs(down)) return;
	swiped = true;
	// A disabled button ignores `click()`, so the first and last page stay put.
	(across < 0 ? nextPage : previousPage).click();
});
// The mouse keeps the U11 rule that clicks do not start typing, so text stays selectable.
writingArea.addEventListener('click', event => {
	if (event.pointerType === 'touch' && readChapter !== undefined && !swiped) input.focus({ preventScroll: true });
});
chapterNumber.onclick = () => {
	document.querySelector<HTMLElement>('#navigation-book')!.textContent = book.title;
	contents.replaceChildren(...book.chapters.map((chapter, index) => new Option(`${index + 1}. ${chapter.title}`)));
	contents.selectedIndex = reader.previewChapter ? book.chapters.indexOf(reader.previewChapter) : chapterIndex;
	updateChapterButtons();
	navigation.showModal();
	destination.value = '';
	void updatePagination();
};
document.querySelector<HTMLButtonElement>('#close-navigation')!.onclick = () => navigation.close();
function browseChapter(index: number): void {
	navigation.close();
	reader.browse(book.chapters[index]!);
	updateNavigation();
}
previousChapter.onclick = () => browseChapter(contents.selectedIndex - 1);
nextChapter.onclick = () => browseChapter(contents.selectedIndex + 1);
document.querySelector<HTMLButtonElement>('#open-chapter')!.onclick = () => browseChapter(contents.selectedIndex);
function updateChapterButtons(): void {
	previousChapter.disabled = contents.selectedIndex === 0;
	nextChapter.disabled = contents.selectedIndex === book.chapters.length - 1;
}
contents.onchange = updateChapterButtons;
let countVersion = 0;
async function updatePagination(): Promise<void> {
	if (!engine || !typingShown) return;
	const version = ++countVersion;
	const percent = unit.value === 'percent';
	if (navigation.open) {
		destination.min = percent ? '0' : '1';
		destination.max = percent ? '100' : '';
		destination.step = percent ? 'any' : '1';
		destination.placeholder = '';
		pageTotal.textContent = percent ? '%' : 'of …';
		go.disabled = !percent;
	}
	const active = () => typingShown && version === countVersion && (!bookPosition.hidden || (navigation.open && !percent));
	if (!active()) return;
	totalPages = undefined;
	updatePosition();
	const count = await reader.bookPagination(active);
	if (!count || !active()) return;
	totalPages = count;
	updatePosition();
	if (!navigation.open || percent) return;
	destination.max = String(count);
	destination.placeholder = String(reader.currentPage());
	pageTotal.textContent = `of ${count}`;
	go.disabled = false;
}
unit.onchange = () => {
	destination.value = '';
	void updatePagination();
};
navigation.querySelector('form')!.onsubmit = event => {
	event.preventDefault();
	if (go.disabled) return;
	if (unit.value === 'percent') reader.goToPercent(destination.valueAsNumber);
	else reader.goToPage(destination.valueAsNumber);
	navigation.close();
	updateNavigation();
};

/** Messages on the `zen-type` channel (S2.8); a flush saves progress and stats together, so `progress` covers both. */
type TabMessage = { type: 'progress'; bookId: string; chapter: number } | { type: 'stats-updated' };
const tabs = new BroadcastChannel('zen-type');
tabs.addEventListener('message', (event: MessageEvent<TabMessage>) => {
	const message = event.data;
	if (!engine || (message.type === 'progress' && message.bookId !== bookId)) return;
	// A read-only tab follows the writer; a writer never reopens, which would drop its unsaved keys.
	if (message.type === 'progress' && input.readOnly && message.chapter === chapterIndex) void openChapter(book, bookId, chapterIndex);
});

// Pause markers (S1.4): one pause per typing stretch, so blur and hidden together give one; focus regained after it is written as a resume before the next input.
let typedSincePause = false;
let sessionStartKeys: number | undefined;
let pauseWritten = false;
let resumedAt: number | undefined;
const liveAids = document.querySelector<HTMLElement>('#live-aids')!;
const liveWpm = document.querySelector<HTMLElement>('#live-wpm')!;
const liveAccuracy = document.querySelector<HTMLElement>('#live-accuracy')!;
const liveErrors = document.querySelector<HTMLElement>('#live-errors')!;
const errorLabel = document.querySelector<HTMLElement>('#error-label')!;
const recentMatches: number[] = [];
let recentWpm = 0;
const charactersPerWord = 5;
let attempts = 0;
let errors = 0;
let ghostStart = 0;
let chapterStartMs = 0;
let lastInput = 0;
let pacingTimer: number | undefined;

function recordInput(batch: ReturnType<Engine['drain']>): void {
	buffer.add(batch);
	pdfView?.follow(engine.cursor());
	if (syncInterval !== undefined) {
		clearTimeout(syncIdle);
		syncIdle = window.setTimeout(save, SYNC_IDLE_MS);
	}
	// Committed stats lag behind the open alignment. Live feedback uses each key's immediate verdict.
	for (const { verdict } of batch.keys) {
		if (verdict === OP.NONE) continue;
		attempts++;
		if (verdict === OP.MATCH || verdict === OP.ALT) recentMatches.push(sessions.current!.activeMs);
		else errors++;
	}
	recentWpm = lastMinuteWpm(recentMatches, sessions.current!.activeMs);
	updateLiveAids();
	if (engine.cursor() === engine.chapterEnd && batch.keys.some(key => key.verdict !== OP.NONE)) {
		chapterEnd.querySelector('h2')!.textContent = `Chapter ${chapterIndex + 1} complete`;
		chapterResult.textContent = 'Saving…';
		chapterEnd.querySelector('button')!.textContent = book.chapters[chapterIndex + 1] ? 'Next chapter' : 'Back to chapters';
		chapterEnd.showModal();
		save();
	}
}

function continueReading(): void {
	if (book.chapters[chapterIndex + 1]) void openChapter(book, bookId, chapterIndex + 1);
	else location.hash = routeHash({ screen: 'book', bookId });
}
chapterEnd.onclick = continueReading;
chapterEnd.onkeydown = event => {
	event.preventDefault();
	if (!event.repeat) continueReading();
};

function updateLiveAids(): void {
	const { showLiveStats, showLiveErrors, showGhost, showMetronome, metronomeTempo } = settings.values;
	const session = sessions.current;
	const started = session && sessionStartKeys !== undefined;
	liveWpm.parentElement!.hidden = liveAccuracy.parentElement!.hidden = !showLiveStats;
	liveErrors.parentElement!.hidden = !showLiveErrors;
	if (!started) {
		liveWpm.textContent = '0';
		liveAccuracy.textContent = '100%';
		liveErrors.textContent = '0';
		errorLabel.textContent = 'errors';
	} else if (showLiveStats) {
		const matchedChars = attempts - errors;
		const wpm = settings.values.wpmWindow === 'last-minute' ? recentWpm : speed([{ matchedChars, activeMs: session.activeMs }]).wpm;
		const accuracy = attempts ? Math.round(100 * matchedChars / attempts) + '%' : '–';
		liveWpm.textContent = String(Math.round(wpm));
		liveAccuracy.textContent = accuracy;
	}
	if (started && showLiveErrors) {
		liveErrors.textContent = String(errors);
		errorLabel.textContent = errors === 1 ? 'error' : 'errors';
	}
	clearTimeout(pacingTimer);
	// Reader mode drops the stats so the header keeps no empty slot for them.
	liveAids.hidden = readChapter !== undefined || (!showLiveStats && !showLiveErrors);
	liveAids.style.visibility = started ? '' : 'hidden';
	const idleAfter = showGhost || showMetronome ? sessions.idleThreshold : 0;
	function tick(): void {
		const elapsed = performance.now() - lastInput;
		const remaining = idleAfter - elapsed;
		const running = started && typedSincePause && remaining > 0;
		keySound.setMetronome((running || previewBeat) && showMetronome ? metronomeTempo : 0);
		let delay = remaining;
		if (running && showGhost) {
			const active = session!.activeMs - chapterStartMs + elapsed;
			const interval = minuteMs / (settings.values.ghostPace * charactersPerWord);
			reader.positionGhost(ghostStart + Math.floor(active / interval));
			delay = Math.min(delay, interval - active % interval);
		} else reader.positionGhost();
		if (running) pacingTimer = window.setTimeout(tick, Math.ceil(delay));
	}
	tick();
}
settings.subscribe(updateLiveAids);

/** Call before each input; starts a session and its recorder when the input opens one. */
function touchSession(): void {
	previewBeat = false;
	const inputTime = now();
	const header = sessions.input(inputTime, bookId, book.textHash, engine.cursor(), ENGINE_VERSION);
	lastInput = performance.now();
	const phase = keySound.beatPhase(inputTime);
	if (phase !== undefined) sessions.beat(phase);
	if (header) {
		attempts = errors = 0;
		recentMatches.length = 0;
	}
	if (header || sessionStartKeys === undefined) {
		ghostStart = engine.cursor();
		chapterStartMs = sessions.current!.activeMs;
		const { keys, open } = engine.state();
		sessionStartKeys = keys.code.length + open.code.length;
	}
	if (!typedSincePause) sessionLine.textContent = '';
	if (header) recorder = new Recorder(header);
	// A new session starts at its first key; a resume before it would shift its replayed key times.
	else if (resumedAt !== undefined) buffer.add({ ops: [], keys: [{ t: resumedAt, key: MARKER.RESUME, pos: engine.cursor(), verdict: OP.NONE }] });
	typedSincePause = true;
	pauseWritten = false;
	resumedAt = undefined;
}

/** Only the tab holding the writer lock types and saves; other tabs are read-only. */
function setWriter(value: boolean): void {
	// A tab that lost the lock saves its pending progress once before going read-only.
	if (!value) save();
	// An outdated tab runs the old schema and stays read-only until reloaded.
	input.readOnly = !value || outdated;
	readonlyNotice.hidden = value || outdated;
	if (value) {
		checkPersistence();
		void pruneRawChunks().catch(console.error);
	}
}

/** Requests the writer lock and holds it until the page closes or another tab steals it; resolves whether this tab got it. */
function claimWriter(steal: boolean): Promise<boolean> {
	return new Promise((resolve) => {
		navigator.locks.request('zen-type-writer', steal ? { steal } : { ifAvailable: true }, (lock) => {
			resolve(lock !== null);
			return lock && new Promise(() => {});
		}).catch(() => {
			// The held request rejects with AbortError when another tab steals the lock.
			setWriter(false);
		});
	});
}

/** Opens book `id` at `chapter`; a chapter the book lacks opens the first one. */
async function loadBook(id: string, chapter: number | undefined): Promise<void> {
	const version = ++loadVersion;
	status.textContent = 'Loading book…';
	try {
		const loaded = await fetchBook(id);
		chapter ??= await loadLastChapter(id) ?? 0;
		if (version !== loadVersion) return;
		chaptersLink.href = routeHash({ screen: 'book', bookId: id });
		await openChapter(loaded, id, loaded.chapters[chapter] ? chapter : 0);
	}
	catch (error) {
		if (version === loadVersion) status.textContent = `Could not load book: ${String(error)}`;
	}
}

let pdfView: PdfView | undefined;
let pdfViewText = '';

/** Opens the PDF page pane for PDF uploads whose page map fits the current text (U18), and moves it to the caret. */
async function showPdfView(): Promise<void> {
	const key = `${bookId}\n${book.textHash}`;
	if (key !== pdfViewText) {
		pdfViewText = key;
		pdfView?.close();
		pdfView = undefined;
		if (!bookId.startsWith(uploadPrefix)) return;
		try {
			const pdf = await loadStoredPdf(bookId);
			// A map of another text would point at the wrong glyphs.
			if (!pdf || pdf.textHash !== book.textHash || key !== pdfViewText) return;
			const view = await (await import('./pdf-view.ts')).openPdfView(pdfPane, pdfHandle, pdf, book.text);
			if (key !== pdfViewText) return view.close();
			pdfView = view;
		}
		catch (error) {
			// The text stays typeable without the page view.
			console.error(error);
			return;
		}
	}
	pdfView?.follow(engine.cursor());
}

async function openChapter(next: ReaderBook, nextId: string, index: number, syncing = false): Promise<void> {
	const version = syncing ? openVersion : ++openVersion;
	const chapter = next.chapters[index]!;
	let record: ProgressRecord | undefined;
	try {
		record = await loadProgress(nextId, index);
	}
	catch (error) {
		// Opening fresh here would overwrite the saved progress on the next save.
		if (version === openVersion) {
			status.textContent = `Could not load progress: ${String(error)}`;
			if (chapterEnd.open) chapterResult.textContent = status.textContent;
		}
		return;
	}
	if (version !== openVersion) return;
	if (syncing && (!typingShown || !canSync() || book !== next || chapterIndex !== index || !record || (record.updatedAt ?? 0) <= loadedProgressTime)) return;
	const sameText = record?.textHash === next.textHash;
	const chained = record && !sameText && Number.isInteger(record.offset) ? remapOffset(await loadRemaps(nextId), record.textHash, next.textHash, record.offset!) : undefined;
	if (version !== openVersion) return;
	let remap = record && !sameText ? remapProgress(record, next.text, chapter.start, chapter.end, chained) : null;
	if (remap && !remap.exact) {
		// Asked before any state changes, so no flush runs for a half-switched chapter meanwhile.
		const share = Math.round(100 * (remap.offset - chapter.start) / Math.max(chapter.end - chapter.start, 1));
		progressRemap.querySelector('#progress-remap-text')!.textContent = `The saved position in “${chapter.title}” was not found in the updated text. Resume at the paragraph near ${share}% of the chapter, or start it over?`;
		progressRemap.querySelector('button[value="accept"]')!.textContent = `Resume near ${share}%`;
		// Escape closes without a button value and keeps the estimate, so progress never resets unasked.
		progressRemap.returnValue = '';
		progressRemap.showModal();
		await new Promise(resolve => progressRemap.addEventListener('close', resolve, { once: true }));
		if (version !== openVersion) return;
		if (progressRemap.returnValue === 'cancel') remap = null;
	}
	loadedProgressTime = record?.updatedAt ?? 0;
	chapterEnd.close();
	save();
	// A marker after a book change would land in the old book's session at an offset of the new book.
	typedSincePause = false;
	sessionStartKeys = undefined;
	updateLiveAids();
	sessionLine.textContent = '';
	pauseWritten = false;
	book = next;
	bookId = nextId;
	chapterIndex = index;
	localStorage.setItem('zen-type:book', bookId);
	// replaceState fires no hashchange, so the shell does not route again.
	if (typingShown) {
		const hash = routeHash({ screen: 'typing', bookId, chapter: chapterIndex });
		history.replaceState(null, '', readChapter === undefined ? hash : routeHash({ screen: 'typing', bookId, chapter: readChapter, read: true }));
		// The landing page reads this to send a returning typist back here.
		localStorage.setItem('zen-type:resume', hash);
	}
	// Only the writer tab stores; losing this only reopens another chapter, so a failed write is just logged.
	if (!input.readOnly && !syncing) saveLastChapter(bookId, chapterIndex).catch(console.error);
	let mirror = null;
	try {
		mirror = localStorage.getItem(PROGRESS_MIRROR_KEY);
	}
	catch (error) {
		console.error(error);
	}
	const state = remap ? skippedState(chapter.start, chapter.end, remap.offset) : stateFromMirror(mirror, record, bookId, chapterIndex, book.textHash, chapter.start, chapter.end) ?? fromRecord(record, book.textHash, chapter.start, chapter.end);
	try {
		engine = new Engine(book.text, { chapter: [chapter.start, chapter.end], alternatives, ...(state && { state }) });
	}
	catch {
		// Saved state the engine rejects starts the chapter fresh; the next save replaces it.
		engine = new Engine(book.text, { chapter: [chapter.start, chapter.end], alternatives });
	}
	// A fresh engine emits no retype, so flags saved with a rejected state do no harm.
	// Flags of another text sit at the wrong positions.
	charStats.restoreFlags(chapter.start, flagsFromRecord(sameText ? record : undefined, chapter.start, chapter.end));
	bookTitle.textContent = `${book.title} · ${book.author}`;
	bookTitle.title = bookTitle.textContent;
	typingHeading.textContent = book.title;
	status.replaceChildren(bookTitle);
	// The chapter text starts with its own heading, so the title shows only in the foot.
	reader.openChapter(chapter, engine, book.chapters);
	void showPdfView();
	chapterNumber.disabled = false;
	updateNavigation();
	if (readChapter !== undefined) startReading(readChapter);
	else input.focus({ preventScroll: true });
}

input.addEventListener('focus', () => {
	if (setupPending && !input.readOnly) {
		setupPending = false;
		if (settingsStorage.getItem(SETTINGS_STORAGE_KEY) !== null) settings.replaceAll(loadSettings(settingsStorage));
		else {
			saveSettings(settingsStorage, settings.values);
			if (settingsPanel.hidden) showSetup();
		}
	}
	if (readChapter !== undefined) {
		readChapter = undefined;
		typingHint.hidden = false;
		updateLiveAids();
		history.replaceState(null, '', routeHash({ screen: 'typing', bookId, chapter: chapterIndex }));
	}
	if (!returnToCaret.hidden) updateNavigation();
	sessionLine.textContent = '';
	if (pauseWritten) {
		resumedAt = now();
		announce('Typing resumed.');
	}
});
input.addEventListener('blur', () => {
	pause(MARKER.PAUSE_BLUR);
});
// Escape in the menu goes back to typing, so the key toggles between text and menu.
menuBar.addEventListener('keydown', (event) => { if (event.key === 'Escape') input.focus(); });
// The panel is not modal: the book stays visible and takes each change live (U6.6).
function showSettings(shown: boolean): void {
	settingsPanel.hidden = !shown;
	if (shown) markSingleVariantSchemes();
	refreshColors();
	settingsToggle.setAttribute('aria-expanded', String(shown));
}
settingsToggle.addEventListener('click', () => showSettings(settingsToggle.getAttribute('aria-expanded') !== 'true'));
const fullscreenToggle = document.querySelector<HTMLButtonElement>('#fullscreen-toggle')!;
// iPhone Safari has no Fullscreen API for pages, so the button stays hidden there.
// The installed app already has its own window without browser bars.
fullscreenToggle.hidden = !document.fullscreenEnabled || matchMedia('(display-mode: standalone)').matches;
fullscreenToggle.addEventListener('click', async () => {
	try {
		if (document.fullscreenElement) await document.exitFullscreen();
		else await document.documentElement.requestFullscreen();
	} catch {
		// Refused by the browser or a permissions policy: the page stays as it was.
	}
	input.focus();
});
// Esc or F11 also leave fullscreen, so the button follows the document, not its own clicks.
document.addEventListener('fullscreenchange', () => {
	fullscreenToggle.setAttribute('aria-pressed', String(document.fullscreenElement !== null));
});
document.querySelector<HTMLButtonElement>('#settings-close')!.addEventListener('click', () => {
	showSettings(false);
	input.focus();
});
settingsPanel.addEventListener('keydown', (event) => {
	if (event.key !== 'Escape') return;
	if (event.target === settingsSearch && settingsSearch.value) {
		settingsSearch.value = '';
		filterSettings();
		return;
	}
	// The open font list or preview closes first; the panel stays.
	if (settingsPanel.querySelector(':popover-open')) return;
	if (CSS.supports('selector(:open)') && settingsPanel.querySelector('select:open')) return;
	showSettings(false);
	input.focus();
});

/** Focus loss pauses the session; the next input resumes it. */
function pause(reason: PauseMarker): void {
	previewBeat = false;
	sessions.pause();
	const startKeys = typedSincePause ? sessionStartKeys : undefined;
	// The marker sits after the keys before the pause, so stats and replay exclude the next latency.
	if (typedSincePause) {
		buffer.add({ ops: [], keys: [{ t: now(), key: reason, pos: engine.cursor(), verdict: OP.NONE }] });
		pauseWritten = true;
	}
	typedSincePause = false;
	resumedAt = undefined;
	updateLiveAids();
	save();
	if (startKeys !== undefined) sessionLine.textContent = sessionSummary(engine.state(), startKeys, chapterIndex);
}
document.addEventListener('visibilitychange', () => {
	if (document.visibilityState === 'hidden') pause(MARKER.PAUSE_HIDDEN);
	else checkPersistence();
});
window.addEventListener('pagehide', save);
// Give IndexedDB time to finish before a development reload tears down the page.
import.meta.hot?.on('vite:beforeFullReload', save);
// Switching to another window saves first, so a takeover there finds current progress.
window.addEventListener('blur', () => pause(MARKER.PAUSE_BLUR));
takeover.addEventListener('click', async () => {
	if (!await claimWriter(true)) return;
	setWriter(true);
	// shortcut: the old writer's last unsaved second may land after this reload and be lost; confirm the handoff over BroadcastChannel in S2.8.
	if (engine) await openChapter(book, bookId, chapterIndex);
});
databaseEvents.addEventListener('versionchange', () => {
	outdated = true;
	// Saves pending progress before storage closes the connection.
	setWriter(false);
	outdatedNotice.hidden = false;
});
databaseEvents.addEventListener('blocked', () => {
	status.textContent = 'Close other Zen-type tabs to finish the update.';
});
document.querySelector<HTMLButtonElement>('#reload')!.addEventListener('click', () => location.reload());
if (CSS.highlights) {
	// Web Locks exist only in secure contexts; without them every tab writes, as before.
	setWriter(!('locks' in navigator) || await claimWriter(false));
}
else {
	typingPage.innerHTML = `<main class="wrap"><div class="empty-state" role="alert">
	<h1 class="empty-state__title">Update your browser to type</h1>
	<p class="empty-state__text">This browser can’t highlight typed text. Update it or open Zen-type in a recent version of Chrome, Firefox, Safari or Edge.</p>
	<a class="button" href="#/">Back to home</a></div></main>`;
}
let refreshAfterSync = false;
let loadedProgressTime = 0;

export function canSync(): boolean {
	return !input.readOnly && (!typingShown || !typedSincePause);
}

export function syncedHistory(): void {
	refreshAfterSync = true;
	settings.replaceAll(loadSettings(settingsStorage));
	if (typingShown && engine && canSync()) void openChapter(book, bookId, chapterIndex, true);
}

// Resets the chapter's progress and chapter statistics; typing statistics keep every session.
const moreMenu = document.querySelector<HTMLElement>('#more-menu')!;
const startOverButton = document.querySelector<HTMLButtonElement>('#start-over')!;
const startOverConfirm = document.querySelector<HTMLDialogElement>('#start-over-confirm')!;
// The writer tab's chapter state in memory would overwrite a reset made in a reader tab on its next flush.
moreMenu.ontoggle = () => { startOverButton.disabled = input.readOnly || !engine; };
startOverButton.onclick = async () => {
	moreMenu.hidePopover();
	startOverConfirm.returnValue = '';
	startOverConfirm.showModal();
	await new Promise(resolve => startOverConfirm.addEventListener('close', resolve, { once: true }));
	if (startOverConfirm.returnValue !== 'accept' || input.readOnly) return;
	const chapter = book.chapters[chapterIndex]!;
	// IndexedDB runs this flush before the reset, so the reset wins.
	save();
	try {
		await resetChapter(bookId, chapterIndex, book.textHash, chapter.start, chapter.end);
	}
	catch (error) {
		status.textContent = `Could not start the chapter over: ${String(error)}`;
		return;
	}
	// A session that started before the reset would not count in the chapter view.
	sessions.current = undefined;
	await openChapter(book, bookId, chapterIndex);
	tabs.postMessage({ type: 'progress', bookId, chapter: chapterIndex } satisfies TabMessage);
	input.focus({ preventScroll: true });
};

const startHereConfirm = document.querySelector<HTMLDialogElement>('#start-here-confirm')!;
// Moves typing to a paragraph start on the read page (U11.2); statistics keep the earlier typing.
startHere.onclick = async () => {
	const offset = reader.pageParagraphStart();
	const source = reader.previewChapter;
	if (offset === undefined || !source || input.readOnly) return;
	const index = book.chapters.indexOf(source);
	const paragraph = book.text.slice(offset, offset + 61).split('\n')[0]!;
	const shortened = paragraph.length > 60 ? `${paragraph.slice(0, 60).trimEnd()}…` : paragraph;
	// The quote ends the sentence, so it needs closing punctuation.
	const opening = /[.!?…:;’”]$/.test(shortened) ? shortened : `${shortened}.`;
	startHereConfirm.querySelector('#start-here-text')!.textContent = `Typing continues at “${opening}” Untyped text before it shows as skipped, not as errors. Text typed after its start shows as not typed; your statistics keep it.`;
	startHereConfirm.returnValue = '';
	startHereConfirm.showModal();
	await new Promise(resolve => startHereConfirm.addEventListener('close', resolve, { once: true }));
	if (startHereConfirm.returnValue !== 'accept' || input.readOnly) return;
	// Open keys would be dropped with the old position, and their statistics with them.
	if (index === chapterIndex) {
		engine.commitTyped();
		buffer.add(engine.drain());
	}
	// IndexedDB runs this flush before the restart, so the restart wins.
	save();
	try {
		let state = index === chapterIndex ? engine.state() : null;
		let flags = charStats.flags(source.start, source.end);
		if (index !== chapterIndex) {
			const record = await loadProgress(bookId, index);
			state = fromRecord(record, book.textHash, source.start, source.end);
			flags = flagsFromRecord(state ? record : undefined, source.start, source.end);
		}
		await restartChapterAt(bookId, index, book.textHash, state, flags, source.start, source.end, offset, book.text.slice(offset, offset + PROGRESS_CONTEXT_CHARS), now());
	}
	catch (error) {
		status.textContent = `Could not start typing here: ${String(error)}`;
		return;
	}
	readChapter = undefined;
	typingHint.hidden = false;
	await openChapter(book, bookId, index);
	tabs.postMessage({ type: 'progress', bookId, chapter: index } satisfies TabMessage);
};

export function showRoute(route: Route): void {
	if (!typingShown || route.screen === 'typing') sessionLine.textContent = '';
	typingShown = route.screen === 'typing' && !!CSS.highlights;
	// Blur pauses the session before the typing page hides.
	if (!typingShown) {
		previewBeat = false;
		keySound.setMetronome(0);
		navigation.close();
		document.querySelector<HTMLDialogElement>('#typing-setup')?.close();
		chapterEnd.close();
		input.blur();
	}
	typingPage.hidden = route.screen !== 'typing';
	if (route.screen !== 'typing' || !typingShown) return;
	showSettings(!!route.settings);
	readChapter = 'read' in route ? route.chapter : undefined;
	typingHint.hidden = readChapter !== undefined;
	updateLiveAids();
	const chapter = readChapter === undefined ? route.chapter ?? chapterIndex : chapterIndex;
	if (!refreshAfterSync && engine && bookId === route.bookId && book.chapters[chapter]) {
		// A book still loading would open after this route and override it.
		++loadVersion;
		if (chapter !== chapterIndex) void openChapter(book, bookId, chapter);
		else {
			if (route.settings && readChapter === undefined) history.replaceState(null, '', routeHash({ screen: 'typing', bookId, chapter }));
			reader.render();
			void updatePagination();
			if (readChapter !== undefined) startReading(readChapter);
			else input.focus({ preventScroll: true });
		}
	}
	else {
		refreshAfterSync = false;
		// Reader mode keeps the engine on the last typed chapter.
		void loadBook(route.bookId, readChapter === undefined ? route.chapter : undefined);
	}
}

// Rebuild from raw (S3.10), run from the browser console after an aggregator fix: `await zenTypeRebuildStats()`.
// shortcut: console only; add a button once the statistics screen (U12) exists.
Object.assign(globalThis, {
	zenTypeRebuildStats: async () => {
		if (input.readOnly) throw new Error('Only the writer tab may rebuild statistics');
		save();
		const result = await rebuildAggregates(fetchBook);
		if (!result.skipped.length) tabs.postMessage({ type: 'stats-updated' } satisfies TabMessage);
		return result;
	},
});

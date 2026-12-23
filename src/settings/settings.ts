// Typed settings registry: one entry per user option; the settings screen is generated from it (U6.6).
// No DOM import: the only DOM contact is the `SettingsTarget` passed in, so a preview element works the same as `:root`.

export type SettingGroup = 'text' | 'caret' | 'colors' | 'input' | 'motion';

interface BaseDefinition {
	group: SettingGroup;
	label: string;
	// Written as a CSS custom property on the target; components read only the variable.
	cssVariable?: string;
	// Written as a `dataset` key on the target (`caretMovement` is `data-caret-movement`), for settings that switch CSS rules.
	dataAttribute?: string;
}
export interface NumberDefinition extends BaseDefinition { type: 'number'; default: number; min: number; max: number; step: number; unit?: string }
export interface BooleanDefinition extends BaseDefinition { type: 'boolean'; default: boolean }
export interface ChoiceDefinition extends BaseDefinition { type: 'choice'; default: string; choices: readonly string[] }
// `#rrggbb` only, the format `<input type="color">` reads and writes; `''` means the theme color.
export interface ColorDefinition extends BaseDefinition { type: 'color'; default: string }
export type SettingDefinition = NumberDefinition | BooleanDefinition | ChoiceDefinition | ColorDefinition;

// Settings without `cssVariable` or `dataAttribute` change behavior; their owners read them through `subscribe`.
export const SETTINGS = {
	writingMode: { type: 'choice', group: 'text', label: 'Writing mode', default: 'continuous', choices: ['continuous', 'pages', 'fragment'], dataAttribute: 'writingMode' },
	fragmentLines: { type: 'choice', group: 'text', label: 'Fragment lines', default: '3', choices: ['3', '5'], dataAttribute: 'fragmentLines' },
	fontSize: { type: 'number', group: 'text', label: 'Font size', default: 2, min: 0.8, max: 3, step: 0.05, unit: 'rem', cssVariable: '--reader-font-size' },
	// `ch` of the reader font, so the width holds the same number of letters at every font size.
	lineWidth: { type: 'number', group: 'text', label: 'Line width', default: 66, min: 40, max: 100, step: 1, unit: 'ch', cssVariable: '--line-width' },
	// Extra space added to each space between words; 0 keeps the font's own spacing.
	wordSpacing: { type: 'number', group: 'text', label: 'Word spacing', default: 0, min: 0, max: 1, step: 0.125, unit: 'em', cssVariable: '--word-spacing' },
	// Extra space between letters; wider spacing helps some dyslexic readers.
	letterSpacing: { type: 'number', group: 'text', label: 'Letter spacing', default: 0, min: 0, max: 0.3, step: 0.025, unit: 'em', cssVariable: '--letter-spacing' },
	fontFace: { type: 'choice', group: 'text', label: 'Font', default: 'serif', choices: ['serif', 'sans', 'mono', 'andika', 'atkinson-hyperlegible', 'bitter', 'charis', 'courier-prime', 'dejavu-sans', 'eb-garamond', 'fira-mono', 'fira-sans', 'gentium-book', 'georgia', 'ibm-plex-mono', 'iosevka', 'lexend', 'lexend-deca', 'libre-baskerville', 'lora', 'merriweather', 'montserrat', 'noto-sans', 'noto-serif', 'open-sans', 'opendyslexic', 'pt-sans', 'pt-serif', 'roboto', 'roboto-mono', 'source-sans', 'source-serif', 'ubuntu', 'ubuntu-mono', 'verdana'], dataAttribute: 'readerFont' },
	// `system` follows `prefers-color-scheme`; the theme palettes live in style.css.
	theme: { type: 'choice', group: 'text', label: 'Theme', default: 'system', choices: ['system', 'dark', 'light'], dataAttribute: 'theme' },
	// Palette presets in style.css; a single-variant scheme sets its own `color-scheme` and ignores `theme`.
	colorScheme: { type: 'choice', group: 'text', label: 'Color scheme', default: 'default', choices: ['default', 'high-contrast', 'sepia', 'green', 'blue', 'purple', 'red', 'yellow', 'gray', 'olive', 'orange', 'turbo-vision', 'matrix', 'dracula', 'catppuccin', 'solarized', 'pink', 'crimson', 'neon', 'pastel'], dataAttribute: 'colorScheme' },
	// `scheme` shows the color scheme alone; `custom` puts the color settings below over it.
	colorMode: { type: 'choice', group: 'text', label: 'Palette', default: 'scheme', choices: ['scheme', 'custom'], dataAttribute: 'colorMode' },
	// Colors override the theme in the light color scheme, `…Dark` keys in the dark one; the default `''` keeps the theme color.
	backgroundColor: { type: 'color', group: 'text', label: 'Background color', default: '', cssVariable: '--color-paper-light' },
	textColor: { type: 'color', group: 'text', label: 'Text color', default: '', cssVariable: '--color-pending-light' },
	typedTextColor: { type: 'color', group: 'text', label: 'Typed text color', default: '', cssVariable: '--typed-text-color-light' },
	errorDisplay: { type: 'choice', group: 'text', label: 'Errors', default: 'hidden', choices: ['shown', 'hidden', 'recent'], dataAttribute: 'errorDisplay' },
	// Off by default: the progress foot stays in view while typing (U5.10).
	showReturns: { type: 'boolean', group: 'text', label: 'Return symbols', default: true, dataAttribute: 'showReturns' },
	showSpaces: { type: 'boolean', group: 'text', label: 'Space marks', default: false, dataAttribute: 'showSpaces' },
	// The word after the one being typed, so the eye can read ahead (U13.7).
	showNextWord: { type: 'boolean', group: 'text', label: 'Next word', default: false, dataAttribute: 'showNextWord' },
	// Praise above words clearly faster than the user's recent words (U15).
	wordPraise: { type: 'choice', group: 'text', label: 'Word speed praise', default: 'hidden', choices: ['shown', 'last', 'hidden'], dataAttribute: 'wordPraise' },
	focusMode: { type: 'boolean', group: 'text', label: 'Focus mode', default: false, dataAttribute: 'focusMode' },
	showPosition: { type: 'boolean', group: 'text', label: 'Page and chapter', default: false },
	showChapterProgress: { type: 'boolean', group: 'text', label: 'Chapter progress', default: false, dataAttribute: 'showChapterProgress' },
	showLiveStats: { type: 'boolean', group: 'text', label: 'WPM and accuracy', default: false },
	wpmWindow: { type: 'choice', group: 'text', label: 'WPM', default: 'average', choices: ['average', 'last-minute'] },
	showLiveErrors: { type: 'boolean', group: 'text', label: 'Error count', default: false },
	showGhost: { type: 'boolean', group: 'caret', label: 'Ghost cursor', default: false },
	ghostPace: { type: 'number', group: 'caret', label: 'Ghost pace', default: 60, min: 1, max: 300, step: 1, unit: 'WPM' },
	showMetronome: { type: 'boolean', group: 'input', label: 'Metronome', default: false },
	metronomeTempo: { type: 'number', group: 'input', label: 'Tempo', default: 120, min: 20, max: 600, step: 1, unit: 'BPM' },
	caretColor: { type: 'color', group: 'caret', label: 'Caret color', default: '', cssVariable: '--caret-color-light' },
	caretShape: { type: 'choice', group: 'caret', label: 'Caret shape', default: 'beam', choices: ['beam', 'block', 'underline'], dataAttribute: 'caretShape' },
	caretMovement: { type: 'choice', group: 'caret', label: 'Caret movement', default: 'smooth', choices: ['smooth', 'jump'], dataAttribute: 'caretMovement' },
	caretBlink: { type: 'choice', group: 'caret', label: 'Caret blink', default: 'steady', choices: ['steady', 'blink'], dataAttribute: 'caretBlink' },
	// Custom theme: the chosen preset plus these overrides, one per palette variable in style.css.
	// `--backdrop-color` has alpha, which `<input type="color">` cannot edit, so it stays theme-only.
	// Keys removed with the Ink & Proofmark palette (headingColor, hintColor, ruleColor, dialogBackground) drop on load.
	pageTextColor: { type: 'color', group: 'colors', label: 'Page text color', default: '', cssVariable: '--color-ink-light' },
	mutedTextColor: { type: 'color', group: 'colors', label: 'Label color', default: '', cssVariable: '--color-ink-muted-light' },
	controlBackground: { type: 'color', group: 'colors', label: 'Panel background', default: '', cssVariable: '--color-surface-light' },
	primaryColor: { type: 'color', group: 'colors', label: 'Button and link color', default: '', cssVariable: '--color-primary-light' },
	primaryStrongColor: { type: 'color', group: 'colors', label: 'Button hover color', default: '', cssVariable: '--color-primary-strong-light' },
	onPrimaryColor: { type: 'color', group: 'colors', label: 'Button text color', default: '', cssVariable: '--color-on-primary-light' },
	accentColor: { type: 'color', group: 'colors', label: 'Accent color', default: '', cssVariable: '--color-accent-light' },
	washColor: { type: 'color', group: 'colors', label: 'Hover fill color', default: '', cssVariable: '--color-wash-light' },
	dividerColor: { type: 'color', group: 'colors', label: 'Hairline color', default: '', cssVariable: '--color-rule-light' },
	borderColor: { type: 'color', group: 'colors', label: 'Control border color', default: '', cssVariable: '--color-rule-strong-light' },
	nextWordColor: { type: 'color', group: 'colors', label: 'Next word color', default: '', cssVariable: '--next-word-color-light' },
	errorColor: { type: 'color', group: 'colors', label: 'Error text color', default: '', cssVariable: '--error-color-light' },
	errorBackground: { type: 'color', group: 'colors', label: 'Error background', default: '', cssVariable: '--error-background-light' },
	skippedColor: { type: 'color', group: 'colors', label: 'Skipped text color', default: '', cssVariable: '--skipped-color-light' },
	extraColor: { type: 'color', group: 'colors', label: 'Extra char color', default: '', cssVariable: '--extra-color-light' },
	extraBackground: { type: 'color', group: 'colors', label: 'Extra char background', default: '', cssVariable: '--extra-background-light' },
	praiseColor: { type: 'color', group: 'colors', label: 'Word praise color', default: '', cssVariable: '--praise-color-light' },
	praiseBadgeColor: { type: 'color', group: 'colors', label: '2–3 star badge color', default: '', cssVariable: '--praise-badge-color-light' },
	praiseStarColor: { type: 'color', group: 'colors', label: '2–3 star symbol color', default: '', cssVariable: '--praise-star-color-light' },
	// The same colors for the dark color scheme; each key above is its light color.
	backgroundColorDark: { type: 'color', group: 'text', label: 'Background color', default: '', cssVariable: '--color-paper-dark' },
	textColorDark: { type: 'color', group: 'text', label: 'Text color', default: '', cssVariable: '--color-pending-dark' },
	typedTextColorDark: { type: 'color', group: 'text', label: 'Typed text color', default: '', cssVariable: '--typed-text-color-dark' },
	caretColorDark: { type: 'color', group: 'caret', label: 'Caret color', default: '', cssVariable: '--caret-color-dark' },
	pageTextColorDark: { type: 'color', group: 'colors', label: 'Page text color', default: '', cssVariable: '--color-ink-dark' },
	mutedTextColorDark: { type: 'color', group: 'colors', label: 'Label color', default: '', cssVariable: '--color-ink-muted-dark' },
	controlBackgroundDark: { type: 'color', group: 'colors', label: 'Panel background', default: '', cssVariable: '--color-surface-dark' },
	primaryColorDark: { type: 'color', group: 'colors', label: 'Button and link color', default: '', cssVariable: '--color-primary-dark' },
	primaryStrongColorDark: { type: 'color', group: 'colors', label: 'Button hover color', default: '', cssVariable: '--color-primary-strong-dark' },
	onPrimaryColorDark: { type: 'color', group: 'colors', label: 'Button text color', default: '', cssVariable: '--color-on-primary-dark' },
	accentColorDark: { type: 'color', group: 'colors', label: 'Accent color', default: '', cssVariable: '--color-accent-dark' },
	washColorDark: { type: 'color', group: 'colors', label: 'Hover fill color', default: '', cssVariable: '--color-wash-dark' },
	dividerColorDark: { type: 'color', group: 'colors', label: 'Hairline color', default: '', cssVariable: '--color-rule-dark' },
	borderColorDark: { type: 'color', group: 'colors', label: 'Control border color', default: '', cssVariable: '--color-rule-strong-dark' },
	nextWordColorDark: { type: 'color', group: 'colors', label: 'Next word color', default: '', cssVariable: '--next-word-color-dark' },
	errorColorDark: { type: 'color', group: 'colors', label: 'Error text color', default: '', cssVariable: '--error-color-dark' },
	errorBackgroundDark: { type: 'color', group: 'colors', label: 'Error background', default: '', cssVariable: '--error-background-dark' },
	skippedColorDark: { type: 'color', group: 'colors', label: 'Skipped text color', default: '', cssVariable: '--skipped-color-dark' },
	extraColorDark: { type: 'color', group: 'colors', label: 'Extra char color', default: '', cssVariable: '--extra-color-dark' },
	extraBackgroundDark: { type: 'color', group: 'colors', label: 'Extra char background', default: '', cssVariable: '--extra-background-dark' },
	praiseColorDark: { type: 'color', group: 'colors', label: 'Word praise color', default: '', cssVariable: '--praise-color-dark' },
	praiseBadgeColorDark: { type: 'color', group: 'colors', label: '2–3 star badge color', default: '', cssVariable: '--praise-badge-color-dark' },
	praiseStarColorDark: { type: 'color', group: 'colors', label: '2–3 star symbol color', default: '', cssVariable: '--praise-star-color-dark' },
	allowRepeat: { type: 'boolean', group: 'input', label: 'Repeat held keys', default: false },
	allowWordDelete: { type: 'boolean', group: 'input', label: 'Ctrl+Backspace deletes a word', default: true },
	// Off: typographic chars (`„`, `—`, `æ`) need the exact char, no ASCII stand-in.
	allowStandIns: { type: 'boolean', group: 'input', label: 'ASCII stand-ins', default: true },
	// Off by default (U5.6); sounds only on correct keys, never on errors.
	keySound: { type: 'boolean', group: 'input', label: 'Key sound', default: false },
	// `system` follows `prefers-reduced-motion`.
	motion: { type: 'choice', group: 'motion', label: 'Motion', default: 'system', choices: ['system', 'reduce', 'allow'], dataAttribute: 'motion' },
} as const satisfies Record<string, SettingDefinition>;

type Registry = typeof SETTINGS;
export type SettingKey = keyof Registry;
type ValueOf<Definition> =
	Definition extends { type: 'number' } ? number :
	Definition extends { type: 'boolean' } ? boolean :
	Definition extends { choices: readonly (infer Choice)[] } ? Choice :
	string;
export type Settings = { readonly [Key in SettingKey]: ValueOf<Registry[Key]> };

export const SETTING_KEYS = Object.keys(SETTINGS) as SettingKey[];

/** Valid value for `key`, or undefined. Numbers clamp to the range; anything else of the wrong shape is rejected. */
export function coerceSetting<Key extends SettingKey>(key: Key, raw: unknown): Settings[Key] | undefined {
	const definition: SettingDefinition = SETTINGS[key];
	let value: unknown;
	switch (definition.type) {
		case 'number':
			value = typeof raw === 'number' && Number.isFinite(raw) ? Math.min(definition.max, Math.max(definition.min, raw)) : undefined;
			break;
		case 'boolean':
			value = typeof raw === 'boolean' ? raw : undefined;
			break;
		case 'choice':
			value = typeof raw === 'string' && definition.choices.includes(raw) ? raw : undefined;
			break;
		case 'color':
			value = typeof raw === 'string' && /^(#[0-9a-f]{6})?$/i.test(raw) ? raw.toLowerCase() : undefined;
			break;
	}
	return value as Settings[Key] | undefined;
}

export function defaultSettings(): Settings {
	return Object.fromEntries(SETTING_KEYS.map((key) => [key, SETTINGS[key].default])) as Settings;
}

/** Settings from untrusted JSON: defaults fill missing or invalid values, unknown keys are dropped. */
export function normalizeSettings(raw: unknown): Settings {
	const source = typeof raw === 'object' && raw !== null ? raw as Record<string, unknown> : {};
	return Object.fromEntries(SETTING_KEYS.map((key) => [key, coerceSetting(key, source[key]) ?? SETTINGS[key].default])) as Settings;
}

export const SETTINGS_STORAGE_KEY = 'zen-type:settings';
export const SETTINGS_UPDATED_KEY = 'zen-type:settings-updated';
// Bump with a migration in `loadSettings` when a key is renamed or a value changes meaning; additions need no bump.
// Version 2: color keys hold the light color, `…Dark` keys the dark one; a version 1 color applied in both.
// Version 3: sepia moved from `theme` to `colorScheme`.
// Version 4: color settings apply only with `colorMode: 'custom'`; saved colors switch it on.
// Version 5: new readers start distraction free. Word speed praise can stay visible for just the last word.
export const SETTINGS_FORMAT_VERSION = 5;

/** The part of `Storage` persistence uses, so tests pass a fake. */
export type SettingsStorage = Pick<Storage, 'getItem' | 'setItem'>;

/** Versioned JSON with only values that differ from the defaults, so a later default change reaches users who never touched it. Also the export format (U10.7). */
export function serializeSettings(values: Settings): string {
	const changed = Object.fromEntries(SETTING_KEYS.filter((key) => values[key] !== SETTINGS[key].default).map((key) => [key, values[key]]));
	return JSON.stringify({ version: SETTINGS_FORMAT_VERSION, values: changed });
}

/** Settings from `serializeSettings` JSON over the defaults; undefined when the text is not that format. */
export function parseSettings(text: string): Settings | undefined {
	let parsed: unknown;
	try {
		parsed = JSON.parse(text);
	}
	catch {
		return undefined;
	}
	if (typeof parsed !== 'object' || parsed === null || !('values' in parsed)) return undefined;
	const values = parsed.values;
	if (typeof values !== 'object' || values === null) return normalizeSettings(values);
	const version = 'version' in parsed && typeof parsed.version === 'number' ? parsed.version : 1;
	let migrated = values as Record<string, unknown>;
	if (version < 2) {
		const darkColors = Object.fromEntries(Object.keys(migrated).filter((key) => `${key}Dark` in SETTINGS).map((key) => [`${key}Dark`, migrated[key]]));
		migrated = { ...darkColors, ...migrated };
	}
	if (version < 3 && migrated['theme'] === 'sepia') migrated = { ...migrated, theme: 'light', colorScheme: 'sepia' };
	if (version < 4 && SETTING_KEYS.some((key) => SETTINGS[key].type === 'color' && migrated[key])) migrated = { ...migrated, colorMode: 'custom' };
	if (version < 5) migrated = { errorDisplay: 'shown', showChapterProgress: true, showLiveStats: true, wordPraise: migrated.showWordPraise === true ? 'shown' : 'hidden', ...migrated };
	return normalizeSettings(migrated);
}

/** Saved settings over the defaults; missing, broken or unreadable storage gives the defaults. */
export function loadSettings(storage: SettingsStorage): Settings {
	let saved: string | null = null;
	try {
		saved = storage.getItem(SETTINGS_STORAGE_KEY);
	}
	catch (error) {
		console.error(error);
	}
	return (saved === null ? undefined : parseSettings(saved)) ?? defaultSettings();
}

export function saveSettings(storage: SettingsStorage, values: Settings): void {
	try {
		const text = serializeSettings(values);
		const previous = storage.getItem(SETTINGS_STORAGE_KEY);
		if (previous !== text) storage.setItem(SETTINGS_STORAGE_KEY, text);
		// A format upgrade must not outrank a newer edit on another device.
		if (previous === text || (previous !== null && serializeSettings(parseSettings(previous) ?? defaultSettings()) === text)) {
			// Settings saved before sync should beat untouched defaults on a new device.
			if (storage.getItem(SETTINGS_UPDATED_KEY) === null && text !== serializeSettings(defaultSettings())) storage.setItem(SETTINGS_UPDATED_KEY, '1');
			return;
		}
		if (previous !== null || text !== serializeSettings(defaultSettings())) storage.setItem(SETTINGS_UPDATED_KEY, String(Date.now()));
	}
	catch (error) {
		// Quota or disabled storage: the settings still apply for this page load.
		console.error(error);
	}
}

/** The part of `HTMLElement` the apply path writes to. */
export interface SettingsTarget {
	style: { setProperty(name: string, value: string): void };
	dataset: Record<string, string | undefined>;
}

/**
 * Writes one setting as CSS variable or data attribute; no re-render. CSS variables inherit, so a preview
 * element gets only the edited key and shows it on top of the live settings, without touching `:root`.
 */
export function applySetting<Key extends SettingKey>(target: SettingsTarget, key: Key, value: Settings[Key]): void {
	const definition: SettingDefinition = SETTINGS[key];
	if (definition.cssVariable !== undefined) {
		// An empty value removes the inline property, so the stylesheet (theme) value shows again.
		target.style.setProperty(definition.cssVariable, definition.type === 'number' ? `${value}${definition.unit ?? ''}` : String(value));
	}
	if (definition.dataAttribute !== undefined) {
		target.dataset[definition.dataAttribute] = String(value);
	}
}

type SettingsListener = (values: Settings) => void;

/** Current settings, applied live to `target` on every change. */
export class SettingsStore {
	private current: Settings;
	private readonly listeners = new Set<SettingsListener>();
	private readonly target: SettingsTarget | undefined;

	constructor(target?: SettingsTarget, initial: Settings = defaultSettings()) {
		this.target = target;
		this.current = initial;
		if (target !== undefined) {
			for (const key of SETTING_KEYS) applySetting(target, key, initial[key]);
		}
	}

	/** Immutable snapshot; each change makes a new object, so reactive frameworks see it as changed. */
	get values(): Settings {
		return this.current;
	}

	/** Applies a valid value at once (live while a slider moves); returns false and changes nothing for an invalid one. */
	set<Key extends SettingKey>(key: Key, value: Settings[Key]): boolean {
		const coerced = coerceSetting(key, value);
		if (coerced === undefined) return false;
		if (coerced === this.current[key]) return true;
		this.current = { ...this.current, [key]: coerced };
		if (this.target !== undefined) applySetting(this.target, key, coerced);
		for (const listener of this.listeners) listener(this.current);
		return true;
	}

	/** Takes a whole set (another tab, cancel, import); applies only changed keys and notifies once, or not at all. */
	replaceAll(values: Settings): void {
		const changed = SETTING_KEYS.filter((key) => values[key] !== this.current[key]);
		if (changed.length === 0) return;
		this.current = values;
		if (this.target !== undefined) {
			for (const key of changed) applySetting(this.target, key, values[key]);
		}
		for (const listener of this.listeners) listener(this.current);
	}

	reset(key: SettingKey): void {
		this.set(key, SETTINGS[key].default);
	}

	/** Svelte store contract: `$settings` in components, `fromStore(settings)` in runes code. Calls the listener at once. */
	subscribe(listener: SettingsListener): () => void {
		this.listeners.add(listener);
		listener(this.current);
		return () => this.listeners.delete(listener);
	}
}

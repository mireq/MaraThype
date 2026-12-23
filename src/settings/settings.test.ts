import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { applySetting, coerceSetting, defaultSettings, loadSettings, normalizeSettings, parseSettings, saveSettings, serializeSettings, SETTING_KEYS, SETTINGS, SETTINGS_FORMAT_VERSION, SETTINGS_STORAGE_KEY, SETTINGS_UPDATED_KEY, SettingsStore, type SettingDefinition, type Settings, type SettingsStorage, type SettingsTarget } from './settings.ts';

const fakeTarget = (): SettingsTarget & { properties: Map<string, string> } => {
	const properties = new Map<string, string>();
	return { properties, style: { setProperty: (name, value) => properties.set(name, value) }, dataset: {} };
};

test('every default is a valid value of its own definition', () => {
	const defaults = defaultSettings();
	for (const key of SETTING_KEYS) assert.equal(coerceSetting(key, defaults[key]), defaults[key], key);
});

test('every theme color has a light and a dark color setting, so a custom theme can change it', () => {
	const css = readFileSync(new URL('../style.css', import.meta.url), 'utf8');
	const themeColors = [...css.matchAll(/^\t--theme-([\w-]+): /gm)].map(match => match[1]);
	const palette = [...new Set(themeColors)].flatMap(name => [`--${name}-light`, `--${name}-dark`]);
	const colorVariables = SETTING_KEYS.map((key): SettingDefinition => SETTINGS[key]).filter((definition) => definition.type === 'color').map((definition) => definition.cssVariable);
	assert.deepEqual(palette.toSorted(), colorVariables.toSorted());
	for (const name of themeColors) assert.ok(css.includes(`light-dark(var(--${name}-light, var(--theme-${name})), var(--${name}-dark, var(--theme-${name})))`), name);
});

test('only new readers start distraction free', () => {
	const defaults = defaultSettings();
	assert.equal(defaults.errorDisplay, 'hidden');
	assert.equal(defaults.wordPraise, 'hidden');
	assert.ok(!defaults.showLiveStats && !defaults.showLiveErrors && !defaults.showChapterProgress);
	const previous = parseSettings(JSON.stringify({ version: 4, values: {} }));
	assert.deepEqual(previous, { ...defaults, errorDisplay: 'shown', showLiveStats: true, showChapterProgress: true });
	const custom = parseSettings(JSON.stringify({ version: 4, values: { errorDisplay: 'recent', showLiveStats: false } }));
	assert.deepEqual(custom, { ...defaults, errorDisplay: 'recent', showChapterProgress: true });
});

test('old praise choices survive the new last-word mode', () => {
	for (const showWordPraise of [true, false]) {
		const saved = JSON.stringify({ version: 4, values: { showWordPraise } });
		assert.equal(parseSettings(saved)?.wordPraise, showWordPraise ? 'shown' : 'hidden');
	}
	const saved = serializeSettings({ ...defaultSettings(), wordPraise: 'last' });
	assert.equal(parseSettings(saved)?.wordPraise, 'last');
});

test('a version 1 color applies in both color schemes', () => {
	const values = parseSettings(JSON.stringify({ version: 1, values: { backgroundColor: '#101010' } }))!;
	assert.equal(values.backgroundColor, '#101010');
	assert.equal(values.backgroundColorDark, '#101010');
	const current = parseSettings(JSON.stringify({ version: 2, values: { backgroundColor: '#101010' } }))!;
	assert.equal(current.backgroundColorDark, '');
});

test('a version 2 sepia theme becomes the light sepia color scheme', () => {
	const values = parseSettings(JSON.stringify({ version: 2, values: { theme: 'sepia' } }))!;
	assert.equal(values.theme, 'light');
	assert.equal(values.colorScheme, 'sepia');
});

test('saved colors before version 4 keep showing as custom colors', () => {
	assert.equal(parseSettings(JSON.stringify({ version: 3, values: { caretColorDark: '#ff0000' } }))!.colorMode, 'custom');
	assert.equal(parseSettings(JSON.stringify({ version: 3, values: { colorScheme: 'blue' } }))!.colorMode, 'scheme');
	assert.equal(parseSettings(JSON.stringify({ version: 4, values: { caretColorDark: '#ff0000' } }))!.colorMode, 'scheme');
});

test('coerce clamps numbers and rejects wrong shapes', () => {
	assert.equal(coerceSetting('fontSize', 99), 3);
	assert.equal(coerceSetting('fontSize', Number.NaN), undefined);
	assert.equal(coerceSetting('fontSize', '2'), undefined);
	assert.equal(coerceSetting('allowRepeat', 'true'), undefined);
	assert.equal(coerceSetting('caretMovement', 'teleport'), undefined);
	assert.equal(coerceSetting('caretColor', '#ABCDEF'), '#abcdef');
	assert.equal(coerceSetting('caretColor', 'red'), undefined);
	// Empty color means the theme color.
	assert.equal(coerceSetting('caretColor', ''), '');
	assert.equal(coerceSetting('theme', 'neon'), undefined);
});

test('normalize fills defaults, keeps valid values and drops unknown keys', () => {
	assert.deepEqual(normalizeSettings(null), defaultSettings());
	const normalized = normalizeSettings({ fontSize: 1.25, caretMovement: 'bad', removedOption: 1 });
	assert.deepEqual(normalized, { ...defaultSettings(), fontSize: 1.25 });
	assert.equal('removedOption' in normalized, false);
});

const fakeStorage = (): SettingsStorage & { items: Map<string, string> } => {
	const items = new Map<string, string>();
	return { items, getItem: (key) => items.get(key) ?? null, setItem: (key, value) => void items.set(key, value) };
};

test('writing mode defaults to continuous and preserves saved alternatives', () => {
	const storage = fakeStorage();
	assert.equal(loadSettings(storage).writingMode, 'continuous');
	for (const writingMode of ['pages', 'fragment'] as const) {
		saveSettings(storage, { ...defaultSettings(), writingMode });
		assert.equal(loadSettings(storage).writingMode, writingMode);
	}
});

test('upgrading saved settings preserves their sync timestamp until a user edit', () => {
	const storage = fakeStorage();
	storage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify({ version: 4, values: {} }));
	storage.setItem(SETTINGS_UPDATED_KEY, '123');
	const settings = loadSettings(storage);
	saveSettings(storage, settings);
	assert.equal(storage.getItem(SETTINGS_UPDATED_KEY), '123');
	saveSettings(storage, { ...settings, showLiveStats: false });
	assert.ok(Number(storage.getItem(SETTINGS_UPDATED_KEY)) > 123);
});

test('save keeps only changed values and load merges them over defaults', () => {
	const storage = fakeStorage();
	saveSettings(storage, { ...defaultSettings(), fontSize: 1.25 });
	assert.deepEqual(JSON.parse(storage.items.get(SETTINGS_STORAGE_KEY)!), { version: SETTINGS_FORMAT_VERSION, values: { fontSize: 1.25 } });
	assert.deepEqual(loadSettings(storage), { ...defaultSettings(), fontSize: 1.25 });
});

test('load falls back to defaults on missing, broken or failing storage', () => {
	const storage = fakeStorage();
	assert.deepEqual(loadSettings(storage), defaultSettings());
	storage.items.set(SETTINGS_STORAGE_KEY, '{broken');
	assert.deepEqual(loadSettings(storage), defaultSettings());
	storage.items.set(SETTINGS_STORAGE_KEY, '"text"');
	assert.deepEqual(loadSettings(storage), defaultSettings());
	const failing: SettingsStorage = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('quota'); } };
	assert.deepEqual(loadSettings(failing), defaultSettings());
	assert.doesNotThrow(() => saveSettings(failing, defaultSettings()));
});

test('import accepts only the export format', () => {
	const exported = serializeSettings({ ...defaultSettings(), caretShape: 'block' });
	assert.deepEqual(parseSettings(exported), { ...defaultSettings(), caretShape: 'block' });
	assert.equal(parseSettings('{broken'), undefined);
	assert.equal(parseSettings('{"fontSize": 2}'), undefined);
	assert.equal(parseSettings('null'), undefined);
});

test('apply writes CSS variables with unit and data attributes', () => {
	const target = fakeTarget();
	applySetting(target, 'fontSize', 1.5);
	applySetting(target, 'caretMovement', 'jump');
	applySetting(target, 'allowRepeat', true);
	assert.deepEqual([...target.properties], [['--reader-font-size', '1.5rem']]);
	assert.deepEqual(target.dataset, { caretMovement: 'jump' });
});

test('store applies on start and on change, and notifies subscribers', () => {
	const target = fakeTarget();
	const store = new SettingsStore(target);
	// Theme colors by default: the empty value removes the inline override.
	assert.equal(target.properties.get('--caret-color-light'), '');
	assert.equal(target.properties.get('--caret-color-dark'), '');
	assert.equal(target.dataset['theme'], 'system');
	const seen: Settings[] = [];
	const unsubscribe = store.subscribe((values) => seen.push(values));
	assert.equal(store.set('fontSize', 1.25), true);
	assert.equal(target.properties.get('--reader-font-size'), '1.25rem');
	// An unchanged or invalid value does not notify.
	store.set('fontSize', 1.25);
	assert.equal(store.set('caretMovement', 'teleport' as Settings['caretMovement']), false);
	unsubscribe();
	store.reset('fontSize');
	assert.equal(target.properties.get('--reader-font-size'), '2rem');
	assert.deepEqual(seen.map((values) => values.fontSize), [2, 1.25]);
	// Snapshots are new objects, never mutated.
	assert.notEqual(seen[0], seen[1]);
	assert.equal(seen[0]!.fontSize, 2);
});

test('replaceAll applies only changed keys and notifies once, or not at all', () => {
	const target = fakeTarget();
	const store = new SettingsStore(target);
	target.properties.clear();
	let notified = 0;
	store.subscribe(() => notified++);
	store.replaceAll(defaultSettings());
	assert.equal(notified, 1);
	store.replaceAll({ ...defaultSettings(), fontSize: 1.25, caretMovement: 'jump' });
	assert.equal(notified, 2);
	assert.deepEqual([...target.properties], [['--reader-font-size', '1.25rem']]);
	assert.equal(target.dataset['caretMovement'], 'jump');
	assert.equal(store.values.fontSize, 1.25);
});

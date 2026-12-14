import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applySetting, coerceSetting, defaultSettings, normalizeSettings, SETTING_KEYS, SettingsStore, type Settings, type SettingsTarget } from './settings.ts';

const fakeTarget = (): SettingsTarget & { properties: Map<string, string> } => {
	const properties = new Map<string, string>();
	return { properties, style: { setProperty: (name, value) => properties.set(name, value) }, dataset: {} };
};

test('every default is a valid value of its own definition', () => {
	const defaults = defaultSettings();
	for (const key of SETTING_KEYS) assert.equal(coerceSetting(key, defaults[key]), defaults[key], key);
});

test('coerce clamps numbers and rejects wrong shapes', () => {
	assert.equal(coerceSetting('fontSize', 99), 3);
	assert.equal(coerceSetting('fontSize', Number.NaN), undefined);
	assert.equal(coerceSetting('fontSize', '2'), undefined);
	assert.equal(coerceSetting('allowRepeat', 'true'), undefined);
	assert.equal(coerceSetting('caretMovement', 'teleport'), undefined);
	assert.equal(coerceSetting('caretColor', '#ABCDEF'), '#abcdef');
	assert.equal(coerceSetting('caretColor', 'red'), undefined);
});

test('normalize fills defaults, keeps valid values and drops unknown keys', () => {
	assert.deepEqual(normalizeSettings(null), defaultSettings());
	const normalized = normalizeSettings({ fontSize: 2, caretMovement: 'bad', removedOption: 1 });
	assert.deepEqual(normalized, { ...defaultSettings(), fontSize: 2 });
	assert.equal('removedOption' in normalized, false);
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
	assert.equal(target.properties.get('--caret-color'), '#dfb46f');
	const seen: Settings[] = [];
	const unsubscribe = store.subscribe((values) => seen.push(values));
	assert.equal(store.set('fontSize', 2), true);
	assert.equal(target.properties.get('--reader-font-size'), '2rem');
	// An unchanged or invalid value does not notify.
	store.set('fontSize', 2);
	assert.equal(store.set('caretMovement', 'teleport' as Settings['caretMovement']), false);
	unsubscribe();
	store.reset('fontSize');
	assert.equal(target.properties.get('--reader-font-size'), '1.35rem');
	assert.deepEqual(seen.map((values) => values.fontSize), [1.35, 2]);
	// Snapshots are new objects, never mutated.
	assert.notEqual(seen[0], seen[1]);
	assert.equal(seen[0]!.fontSize, 1.35);
});

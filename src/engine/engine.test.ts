import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BACKSPACE, Engine, ERASED, OP, OP_MASK, type OpEvent, WORD_DELETE } from './engine.ts';
import typingMap from './typing-map.json' with { type: 'json' };

// Op chars by op: none, match, sub, extra, missing, transposition, skip, alternative.
const OPCH = ' .s+-t>a';

// Type `typed` ('\b' = backspace) into chapter [start, end) of text; ops string covers chapter start to cursor.
function run(text: string, typed: string, chapter: [number, number] = [0, text.length]) {
	const e = new Engine(text, { chapter, alternatives: typingMap });
	for (const ch of typed) {
		if (ch === '\b') {
			e.backspace(0);
		}
		else {
			e.key(ch, 0);
		}
	}
	const v = e.view(chapter[0], e.cursor());
	let ops = '';
	let x = 0;
	for (let p = v.from; p < v.from + v.ops.length; p++) {
		while (v.extras[x]?.pos === p) {
			ops += '+'.repeat(v.extras[x++]!.text.length);
		}
		ops += OPCH[v.ops[p - v.from]! & OP_MASK];
	}
	return { e, cursor: e.cursor(), ops, view: v };
}

const dickens = 'It was the best of times, it was the worst of times, it was the age of wisdom, it was the age of foolishness';

test('types long dashes with a hyphen', () => {
	const result = run('—–⸺⸻', '----');
	assert.equal(result.cursor, 4);
	assert.equal(result.ops, '....');
});

test('types character policy alternatives, including ones sharing a prefix', () => {
	const typings: [string, string][] = [
		['a—b', 'a--b'], ['a—b', 'a-b'], ['5€ 5€', '5E 5EUR'], ['½°×ß', '1/2oxss'],
		['´᾽᾿c\u0313w\u0338', "'''c'w/"], ['·†✠‡¶█•©ſº', '.++++P#*(c)so'],
		['¹³⅛⅜⅝⅞⅓', '131/83/85/87/81/3'],
	];
	for (const [text, typed] of typings) {
		const result = run(text, typed);
		assert.equal(result.cursor, text.length, `${text} typed as ${typed}`);
		assert.doesNotMatch(result.ops, /[s+\-t]/, `${text} typed as ${typed}`);
	}
});

test('without alternatives a stand-in is an error, and swapping the map back accepts it', () => {
	const e = new Engine('„a„', { chapter: [0, 3], alternatives: typingMap });
	e.setAlternatives({});
	assert.notEqual(e.key('"', 0).op, OP.MATCH);
	assert.equal(e.key('a', 0).op, OP.MATCH);
	e.setAlternatives(typingMap);
	assert.equal(e.key('"', 0).op, OP.MATCH);
});

// [text, typed, cursor, ops or null]
const cases: [string, string, number, string | null][] = [
	['hello world', 'helo', 4, '...s'],
	['hello world', 'helo ', 6, '..-...'],
	['hello world', 'helloworld', 11, '.....-.....'],
	['hello world', 'hellowworld', 11, '.....s.....'],
	['hello world', 'hello  world', 11, '.....+......'],
	['hello world', 'helllo world', 11, '..+.........'],
	['hello world', 'hello wrold', 11, '.......tt..'],
	['the cat sat', 'teh cat sat', 11, '.tt........'],
	['the quick brown fox', 'the xxxxx brown fox', 19, '....sssss..........'],
	['the quick brown fox', 'the asdfghjkl brown fox', 19, null],
	['the quick brown fox', 'the brown fox', 19, '...------..........'],
	['the quick brown fox', 'the quixk\b\bck brown fox', 19, '...................'],
	['keyboard layout', 'keybard layout', 15, '....-..........'],
	// Enter matches only "\n"; a space there is a substitution, the cursor moves on.
	['one two\nthree', 'one two three', 13, '.......s.....'],
	['one two three', 'one two\nthree', 13, '.......s.....'],
	// Case-sensitive, no accent folding.
	['The cafe', 'the café', 8, 's......s'],
	// 1:1 and 1:N alternatives.
	['Cæsar said „hi“ … £5', 'Caesar said "hi" ... GBP5', 20, '.a..............a.a.'],
	['£5 and £6', 'L5 and £6', 9, '.........'],
	[dickens, dickens.replace('the worst of times, it was ', ''), 108, null],
	[`${dickens}, it was the epoch of belief`, 'It was the best of times, it was the epoch of belief', 136, null],
];

for (const [text, typed, cursor, ops] of cases) {
	test(`${JSON.stringify(text)} typed ${JSON.stringify(typed)}`, () => {
		const r = run(text, typed);
		assert.equal(r.cursor, cursor);
		if (ops !== null) {
			assert.equal(r.ops, ops);
		}
	});
}

// Cursor after each key, including jumps over missing text.
const traces: [string, string, string][] = [
	['hello world', 'helloworld', '1,2,3,4,5,6,8,9,10,11'], // jumps 6 to 8 at "w"
	['hello world', 'helo ', '1,2,3,4,6'],
	['the quick brown fox', 'the brown fox', '1,2,3,4,5,6,7,8,9,10,11,18,19'], // jump at "w"
	['the quick brown fox', 'the asdfghjkl brown fox', '1,2,3,4,5,6,7,8,9,10,11,9,10,10,11,12,13,14,15,16,17,18,19'], // snaps back at "brown"
];

for (const [text, typed, trace] of traces) {
	test(`cursor trace of ${JSON.stringify(typed)}`, () => {
		const e = new Engine(text, { chapter: [0, text.length] });
		assert.equal(Array.from(typed, (ch, k) => e.key(ch, k).cursor).join(','), trace);
	});
}

test('resync marks the jumped text as skipped', () => {
	const r = run(`${dickens}, it was the epoch of belief`, 'It was the best of times, it was the epoch of belief');
	// Keys typed before lost detection fires stay committed as substitutions.
	assert.match(r.ops, /^\.+s{0,8}>{60,}\.+$/);
});

test('erased wrong key leaves one error mark on its position', () => {
	const r = run('the quick brown fox', 'the quixk\b\bck brown fox');
	assert.equal(r.view.ops[7]! & ERASED, ERASED);
	assert.equal(r.view.ops[8]! & ERASED, 0);
});

test('backspace wipes to the chapter start, then retyped ops are flagged', () => {
	const text = 'Intro\nIt was the best of times, it was the worst of times.\nNext';
	const chapter: [number, number] = [6, 59];
	const body = text.slice(...chapter);
	const e = new Engine(text, { chapter, alternatives: typingMap });
	for (const ch of body) {
		e.key(ch, 0);
	}
	assert.equal(e.cursor(), 59);
	const first = e.drain().ops;
	assert.ok(first.length > 30 && first.every((x) => x.type === 'op' && !x.retype));
	let presses = 0;
	while (e.backspace(0)) {
		presses++;
	}
	assert.equal(presses, body.length);
	assert.equal(e.cursor(), 6);
	assert.ok(e.view(6, 59).ops.every((x) => x === OP.NONE));
	assert.deepEqual(e.drain().ops, [{ type: 'rewind', pos: 6 }]);
	for (const ch of body) {
		e.key(ch, 0);
	}
	const again = e.drain().ops.filter((x): x is Extract<OpEvent, { type: 'op' }> => x.type === 'op');
	assert.ok(again.length > 30 && again.every((x) => x.retype && x.op === OP.MATCH));
});

test('word delete erases trailing spaces, then the word, as one key event', () => {
	const physical = { code: 'Backspace', shift: false, alt: false, repeat: false, composed: false };
	const { e } = run(dickens, 'It was the bxst');
	e.drain();
	assert.ok(e.deleteWord(5, physical));
	assert.equal(e.cursor(), 'It was the '.length);
	// The typo inside the erased word stays counted as an erased error.
	assert.ok((e.view(0, dickens.length).ops['It was the b'.length]! & ERASED) !== 0);
	assert.deepEqual(e.drain().keys, [{ t: 5, key: WORD_DELETE, pos: e.cursor(), verdict: OP.NONE, physical }]);
	assert.ok(e.deleteWord(6));
	assert.equal(e.cursor(), 'It was '.length);
});

test('word delete reaches back into committed keys and stops at the chapter start', () => {
	const { e } = run(dickens, dickens.slice(0, 60));
	// Long enough that the start is committed; typed text ends with "it was ".
	assert.ok(e.deleteWord(0));
	assert.equal(e.cursor(), dickens.slice(0, 60).lastIndexOf('was'));
	let presses = 0;
	while (e.deleteWord(0)) presses++;
	assert.equal(e.cursor(), 0);
	assert.equal(e.deleteWord(0), false);
	assert.ok(presses > 5);
});

test('drain reports key log and committed op fields; partial rewind flags only re-emitted positions', () => {
	const text = 'the quick brown fox jumps over the lazy dog';
	const e = new Engine(text, { chapter: [0, text.length] });
	let t = 0;
	const type = (keys: string): void => {
		for (const ch of keys) {
			t += 100;
			if (ch === '\b') {
				e.backspace(t);
			}
			else {
				e.key(ch, t);
			}
		}
	};
	type('the quixk\b\bck brown fox jumps over');
	const { ops, keys } = e.drain();
	assert.deepEqual(keys.slice(7, 11), [
		{ t: 800, key: 'x', pos: 8, verdict: OP.SUB },
		{ t: 900, key: 'k', pos: 9, verdict: OP.MATCH },
		{ t: 1000, key: BACKSPACE, pos: 8, verdict: OP.NONE },
		{ t: 1100, key: BACKSPACE, pos: 7, verdict: OP.NONE },
	]);
	assert.deepEqual(ops.map((x) => x.type === 'op' && x.pos), Array.from(ops, (_, i) => i));
	assert.deepEqual(ops[7], { type: 'op', op: OP.MATCH, pos: 7, expected: 'c', typed: 'c', t: 1200, erased: true, retype: false });
	const emittedEnd = ops.length;
	// Wipe back past the emitted point, then retype further than before.
	let presses = 0;
	while (e.cursor() > emittedEnd - 4) {
		e.backspace((t += 100));
		presses++;
	}
	const rewindPos = e.cursor();
	type(text.slice(rewindPos));
	const again = e.drain();
	assert.equal(again.keys.length, presses + text.length - rewindPos);
	assert.deepEqual(again.ops[0], { type: 'rewind', pos: rewindPos });
	const retyped = again.ops.slice(1).filter((x): x is Extract<OpEvent, { type: 'op' }> => x.type === 'op');
	assert.equal(retyped[0]!.pos, rewindPos);
	assert.ok(retyped.every((x) => x.retype === x.pos < emittedEnd));
	assert.ok(retyped.some((x) => !x.retype));
});

test('backspace into committed transposition and alternative restores the open keys', () => {
	const text = 'Cæsar teh great came, saw and conquered all of Gaul.';
	const e = new Engine(text, { chapter: [0, text.length], alternatives: typingMap });
	const typed = 'Caesar the great came, saw and conquered all of Gaul.';
	for (const ch of typed) {
		e.key(ch, 0);
	}
	assert.equal(e.cursor(), text.length);
	for (let k = 0; k < typed.length; k++) {
		assert.ok(e.backspace(0));
	}
	assert.equal(e.backspace(0), false);
	assert.equal(e.cursor(), 0);
});

test('resume from chapter state keeps cursor and display', () => {
	const text = 'It was the best of times, it was the worst of times.';
	const a = new Engine(text, { chapter: [0, text.length] });
	for (const ch of 'It was teh best of tmes, it') {
		a.key(ch, 0);
	}
	const b = new Engine(text, { chapter: [0, text.length], state: a.state() });
	assert.equal(b.cursor(), a.cursor());
	assert.deepEqual(b.view(0, text.length), a.view(0, text.length));
	assert.throws(() => new Engine(text, { chapter: [1, text.length], state: a.state() }), RangeError);
});

test('commitTyped emits the open keys and keeps the cursor', () => {
	const { e, cursor } = run(dickens, 'It wxs');
	e.drain();
	e.commitTyped();
	const emitted = e.drain().ops.flatMap(event => event.type === 'op' ? [OPCH[event.op]] : []).join('');
	assert.equal(emitted, '....s.', 'every typed position is emitted');
	assert.equal(e.state().anchor, cursor);
	assert.deepEqual(e.state().open.code, []);
	assert.equal(e.cursor(), cursor);
	e.commitTyped();
	assert.deepEqual(e.drain().ops, [], 'nothing open, nothing emitted');
});

test('view lists the wrong key at substitutions, both committed and open', () => {
	const open = run('hello world', 'hxl');
	assert.deepEqual(open.view.substitutions, [{ pos: 1, text: 'x' }]);
	const committed = run(dickens, 'Iz was the best of times, it was the worst of timas');
	assert.match(committed.ops, /^\.s\.+s\.$/);
	assert.ok(committed.e.view(0, 0).anchor > 1, 'first substitution is committed');
	assert.deepEqual(committed.view.substitutions, [{ pos: 1, text: 'z' }, { pos: 49, text: 'a' }]);
	assert.deepEqual(committed.e.view(2, dickens.length).substitutions, [{ pos: 49, text: 'a' }]);
});

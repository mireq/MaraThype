// Keyboard map rows (U12.4): physical keys by `KeyboardEvent.code`, with US labels where the browser cannot name the user's layout.

/** Rows of the main block as [code, US label]; the row index picks its stagger in CSS. */
export const KEYBOARD_ROWS: readonly (readonly [string, string])[][] = [
	[['Backquote', '`'], ['Digit1', '1'], ['Digit2', '2'], ['Digit3', '3'], ['Digit4', '4'], ['Digit5', '5'], ['Digit6', '6'], ['Digit7', '7'], ['Digit8', '8'], ['Digit9', '9'], ['Digit0', '0'], ['Minus', '-'], ['Equal', '=']],
	[['KeyQ', 'q'], ['KeyW', 'w'], ['KeyE', 'e'], ['KeyR', 'r'], ['KeyT', 't'], ['KeyY', 'y'], ['KeyU', 'u'], ['KeyI', 'i'], ['KeyO', 'o'], ['KeyP', 'p'], ['BracketLeft', '['], ['BracketRight', ']'], ['Backslash', '\\']],
	[['KeyA', 'a'], ['KeyS', 's'], ['KeyD', 'd'], ['KeyF', 'f'], ['KeyG', 'g'], ['KeyH', 'h'], ['KeyJ', 'j'], ['KeyK', 'k'], ['KeyL', 'l'], ['Semicolon', ';'], ['Quote', '\''], ['Enter', 'Enter']],
	[['IntlBackslash', '\\'], ['KeyZ', 'z'], ['KeyX', 'x'], ['KeyC', 'c'], ['KeyV', 'v'], ['KeyB', 'b'], ['KeyN', 'n'], ['KeyM', 'm'], ['Comma', ','], ['Period', '.'], ['Slash', '/']],
	[['Space', 'Space']],
];

const HEAT_LEVELS = 4;

/** Heat class level 1 (fine) to 4 (worst) of a quantile shade; 0 without enough samples. */
export function heatLevel(shade: number | undefined): number {
	return shade === undefined ? 0 : Math.min(HEAT_LEVELS, 1 + Math.floor(shade * HEAT_LEVELS));
}

interface KeyboardLayoutMap {
	get(code: string): string | undefined;
}

/** Labels of the user's own layout; Chromium only, so other browsers keep the US labels. */
export async function layoutLabels(): Promise<Map<string, string>> {
	const keyboard = (navigator as Navigator & { keyboard?: { getLayoutMap(): Promise<KeyboardLayoutMap> } }).keyboard;
	const labels = new Map<string, string>();
	try {
		const layout = await keyboard?.getLayoutMap();
		if (layout) for (const row of KEYBOARD_ROWS) for (const [code] of row) {
			const label = layout.get(code);
			if (label) labels.set(code, label);
		}
	}
	catch {
		// Blocked in frames and some privacy modes: US labels.
	}
	return labels;
}

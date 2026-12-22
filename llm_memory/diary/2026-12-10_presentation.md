# 2026-12-10 Presentation page rewrite

## Done
- Rewrote `presentation/index.html` as if the product were finished, from the roadmap (all workstreams) and the brief in `presentation.md`.
- Sections: hero with an animated typing demonstration (Pride and Prejudice opening, scripted slips, labelled "Demonstration"), how it works, forgiving alignment (slip types, typing-map stand-ins, accent modes, backspace), writing modes + themes + settings + live aids, statistics (session-end sentence, illustrative keyboard map and combinations), privacy/offline/backup, closing CTA.
- Appended new styles to `presentation/styles.css` (existing tokens reused; no new fonts). Pending demo text darkened to #7a6d60 (4.9:1 on surface).
- CTA links point to `../` (app root, assumption).
- Checked in Chrome at 1440x900 and 390x844: no horizontal overflow, demo visible in the first desktop viewport, reduced motion shows a static state.

## Warnings
- `presentation/assets/*` (reader.png, settings.png, library.svg, typing.svg) are no longer referenced. Not deleted.
- Page claims features still unbuilt (by request: "pretend it's done").

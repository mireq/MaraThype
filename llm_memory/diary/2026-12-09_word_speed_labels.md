# Word speed labels (TypingClub research)

## TypingClub UI, observed 2026-12-09 (placement test, headless Chrome)
- Every finished word gets a label above its first letter: number + tiny superscript "wpm", grey serif.
- Fast words add bold "WOW!" and 2–3 gold stars; slow words only the number.
- Labels fade in and stay for the whole lesson. The first word has no label.
- Word time = end of previous word to end of this word; a pause before the word lowers it.
- A word with a typo still gets a label. The wrong char shows as a red box, later pink with the expected char.
- A thin grey line marks the current word (future label slot). A side panel shows overall Accuracy and Speed.

## Decision (user)
- Rejected the full TypingClub version as overwhelming.
- Planned as roadmap U15 in [reader-ui](../roadmap/reader-ui.md), not in PoC: labels only on words faster than the user's own speed, none on error or edited words, stars 1–3, never overlapping, no next-word marker.
- Engine already stores per-key timestamps (`Engine.times`), usable for word timing.
- No code changed.

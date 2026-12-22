# Gutenberg book review

Downloaded Gutenberg EPUBs for Pride and Prejudice (1342), Alice's Adventures in Wonderland (11), and Nineteen Eighty-Four (Gutenberg Australia) to `fixtures/gutenberg-review/source/`. Ran the cleaner and exported chapter reviews to `fixtures/gutenberg-review/`. The directory is ignored by Git.

Exports contain 62 chapters for Pride and Prejudice, 12 for Alice, and 23 for Nineteen Eighty-Four. The latter merges the appendix into the final chapter and includes the source attribution at the end. Pride reports four unmapped letters and Alice one; 1984 reports none. Full source comparison, corrections, and refined outputs remain. The export validates structural invariants, not fidelity.

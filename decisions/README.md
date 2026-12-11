# Decisions

Architecture decision records (ADRs) for this project.
Each record captures one decision, its context and its consequences.

## Conventions

- One decision per file.
- File name: present-tense imperative verb phrase, lowercase with dashes, `.md`.
  Example: `choose-epub-parser.md`.
- Template: Nygard (Title, Status, Context, Decision, Consequences).
  Copy [template.md](template.md).
- Status: `proposed`, `accepted`, `rejected`, `deprecated` or
  `superseded by [name](name.md)`. Add the date next to the status.
- Accepted records are immutable. To change a decision, write a new record
  and mark the old one superseded. Link both ways.
- Write an ADR when a decision is hard to reverse, changes structure,
  external interfaces or quality attributes, or involved real trade-offs.
  Skip it for small, local or temporary choices.

Claude Code helper: `.claude/skills/architecture-decision-record-skill/`
(from <https://github.com/architecture-decision-record/architecture-decision-record>).

## Index

- [Record architecture decisions](record-architecture-decisions.md) — accepted 2026-12-11

# Record architecture decisions

## Status

Accepted, 2026-12-11

## Context

The project makes decisions about structure, data processing and tooling.
The reasons behind them live only in commit messages and memory.
Future contributors, and AI agents working on the code, need to know why a choice was made before they change it.

## Decision

We record architecture decisions as ADRs in `decisions/`, using the Nygard template.
Conventions are in [README.md](README.md).

## Consequences

- The reason for a significant decision is findable next to the code.
- Changing a decision means writing a new record and superseding the old one.
- Writing a record adds a small cost to each significant decision.

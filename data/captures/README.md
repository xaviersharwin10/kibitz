# Captures

Written by `scripts/capture.ts` (systemd user service `kibitz-capture`).

Per round (`wcc2026-<round-slug>-<roundId>`):
- `.raw.jsonl`: every raw chunk from the Lichess stream, `{"t","ms","chunk"}`. This is the source of truth.
- `.plies.jsonl`: one line per mainline ply when first seen, `{"t","ms","ply","san","clk"}`.
- `.pgn`: the latest full PGN snapshot.

**Games 1–9 (downloaded 2026-12-05) and Games 11–12 (2026-12-09; missed live while
the capture machine was asleep) were downloaded after they finished.** Their `t`/`ms`
values are download times, not live times. Use the `%clk` values for think
times. From Game 10 on, `t`/`ms` are live receive times. Compare them with
`%clk` to estimate the broadcast delay.

# meridian-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/yangjjkkj/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/yangjjkkj/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Meridian Radar — a token launch radar that prices pre-token protocols off the market that already exists. It reads one frozen DefiLlama snapshot (2026-11-14, 758 protocols, 40 on the watchlist), prices each pre-token protocol off the tokenized peers in its own category — median market-cap-over-TVL, with a market-wide fallback where a category has too few peers — then adjusts for seven-day growth, age with no token on record, and chain breadth, and shows the sensitivity range, the peer set, a seven-step farm plan with costs and times, the risks and what would change the thesis, for every row.

The board ranks 200 protocols: all 40 watchlist slugs plus the 160 largest pre-token protocols below the $50M floor. The live-token protocols are set aside with their market caps shown, never ranked against the pre-token board. Everything runs offline in plain HTML, CSS and JavaScript. No accounts, no tracking, no network requests.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../token-radar-01-kit/input/snapshot.json
node serve.ts
```

Then open http://localhost:8901/dashboard/

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>

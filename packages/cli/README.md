# stravue

The [Stravue](https://stravue.com) CLI. Start a capture, watch it honestly,
download the clean desktop and mobile frames, and export the
presentation-ready deck.

```bash
export STRAVUE_API_KEY=sk_stravue_live_...   # created on your stravue.com account page

# one site + an ask: Stravue maps the site and picks the pages
npx stravue capture stripe.com --ask "pricing and plans"

# exact page URLs (1-30)
npx stravue capture https://a.com/pricing https://b.com/pricing -o ./frames

# a capture you started earlier
npx stravue status <id>
npx stravue deck <id> -o deck.pptx
```

`capture` creates the capture, polls every 5 seconds with honest progress
lines, then downloads every frame (desktop and mobile JPEGs, named by step
and page title) into the output directory and prints the share link.

Options: `--ask` (max 200 chars), `--project`, `--device desktop|mobile`,
`--region uk|us|eu|asia|aus`, `-o/--out`, `--no-download`, `--api-key`,
`--base-url`. Env: `STRAVUE_API_KEY`, `STRAVUE_BASE_URL`.

Failures are the server's own words: a page behind a bot wall reports
`challenge`, a page that never rendered reports `blank`, and a page that
produced nothing is absent, never faked.

No dependencies. Node 18.17+. MIT.

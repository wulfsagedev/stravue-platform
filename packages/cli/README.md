# stravue

**Paused for now.** This command line tool asks Stravue to capture
competitors' pages, and that part of Stravue is switched off. Every command
that needs it returns an error that says so. There is nothing to buy for it,
and no new API keys are being made.

**What Stravue does today:** Stravue watches competitors' web pages and emails
you the before and after when one changes. You set that up at
[stravue.com](https://stravue.com), not here.

## For people reading the code

This is what each command did while the API was on.

| Command | What it did |
| --- | --- |
| `stravue capture stripe.com --ask "pricing and plans"` | Found the pages that answer the ask, captured them and saved the pictures. |
| `stravue capture https://a.com/pricing https://b.com/pricing` | Captured those exact pages, 1 to 30 of them. |
| `stravue status <id>` | Showed one capture's status and pages. |
| `stravue deck <id> -o deck.pptx` | Saved the PowerPoint deck. |

`stravue help` lists the options. Config comes from `STRAVUE_API_KEY` and
`STRAVUE_BASE_URL`.

No dependencies. Node 18.17+. MIT.

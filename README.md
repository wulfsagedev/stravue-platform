# Stravue for AI agents

**Paused for now.** This MCP server and command line tool ask Stravue to
capture competitors' pages, and that part of Stravue is switched off. Every
call returns an error that says so. There is nothing to buy for it, and no new
API keys are being made.

**What Stravue does today:** Stravue watches competitors' web pages and emails
you the before and after when one changes. You set that up at
[stravue.com](https://stravue.com), not here.

| Package | What it is |
|---|---|
| [`@stravue/mcp`](packages/mcp) | The MCP server, paused. Listed on the official MCP registry as `com.stravue/mcp`. |
| [`stravue`](packages/cli) | The same service from a terminal, paused. |

## For people reading the code

The MCP server still starts, over stdio, and still lists its tools. From
version 0.2.2 each description begins with "PAUSED". This is what each tool
does when the API is on.

| Tool | What it does |
|---|---|
| `capture` | Capture one competitor: `urls` for exact pages, or `site` + `ask` to let Stravue pick. Add `comparison` to group competitors. Returns an id immediately; a capture takes minutes. |
| `get_capture` | One capture's status, share link and frames, each with why it was picked, and an honest `failure` word when a site walled the page. |
| `get_comparison` | Every competitor's status in a comparison, and the slide and deck once `ready`. |
| `export_comparison_slide` | Saves the Comparison Slide (JPEG): every finished competitor on one slide. |
| `export_comparison_deck` | Saves one .pptx for the whole comparison, the slide as slide two. |
| `share_comparison` | One public link to the whole comparison, for a person who does not use Stravue. |
| `export_deck` | Saves one capture's .pptx. |
| `export_markdown` | One capture's comments and page text as Markdown, for an agent to read. |
| `map_site` | Lists a site's pages before you choose what to capture. |

## What it will not do

Sign in to sites, pass paywalls or human-verification checks (it reports
them honestly instead), click through flows, submit forms, or reach private
addresses. A page that produced nothing is absent, never faked.

## License

MIT for the code in this repository. The MIT licence does not cover the
Stravue name or logo. Both packages are thin clients. The Stravue service at
[stravue.com](https://stravue.com) makes every capture, pick, comment and
comparison, behind your API key.

Support: support@stravue.com

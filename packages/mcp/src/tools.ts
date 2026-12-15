import { writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StravueApiError, StravueClient, type Capture } from "./api.js";
import { PAUSED } from "./paused.js";

/**
 * The Stravue tools, written for an AI agent caller. Two rules hold in every
 * handler:
 *
 * 1. The share_url is always included when one exists — it is the browsable,
 *    human-presentable result and the whole point of the capture.
 * 2. Failures are the server's own words. A 402 is a quota message, a 422 is
 *    "nothing matched the ask" — never a fabricated or softened result.
 */

type ToolResult = {
  content: { type: "text"; text: string }[];
  isError?: boolean;
};

function text(t: string): ToolResult {
  return { content: [{ type: "text", text: t }] };
}

/** Map an API error to a tool error the agent can act on. */
function apiError(err: unknown): ToolResult {
  if (err instanceof StravueApiError) {
    let hint = "";
    if (err.status === 401) {
      hint =
        " Check STRAVUE_API_KEY: create a key on the stravue.com account page.";
    } else if (err.status === 429) {
      hint =
        " The limit is 120 requests per key per 5 minutes. Poll less often.";
    }
    return {
      isError: true,
      content: [
        { type: "text", text: `Stravue API ${err.status}: ${err.message}${hint}` },
      ],
    };
  }
  const msg = err instanceof Error ? err.message : String(err);
  return {
    isError: true,
    content: [{ type: "text", text: `Request failed: ${msg}` }],
  };
}

/** One plain status line for a capture, so the agent never has to guess. */
function statusLine(c: Capture): string {
  if (c.status === "running") {
    return "Status: running. The capture is still in progress. Frames appear as pages finish. Poll get_capture again in about 15 seconds.";
  }
  if (c.status === "complete" && c.annotating) {
    return "Status: complete, but notes are still being drafted (annotating: true). The frames are final; poll again if you need the drafted notes in the exports.";
  }
  if (c.status === "complete") return "Status: complete.";
  return `Status: ${c.status}.`;
}

function shareLine(url: string | null | undefined): string {
  return url
    ? `Share link (browsable result, safe to give to a human): ${url}`
    : "";
}

function jsonBlock(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

/**
 * What each tool does to the world, for a client that asks before acting. With no
 * annotations the MCP spec makes a client assume the worst of every tool, so a read
 * and a public link looked the same. "Read only" here means nothing changes at
 * Stravue: the export tools write their temporary file on the agent's own machine.
 */
const READ_ONLY = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;
/** Also reads a third party's site. */
const READ_ONLY_WEB = { ...READ_ONLY, openWorldHint: true } as const;
/** Spends the account's allowance and visits third-party sites. Each call is new. */
const SPENDS_ALLOWANCE = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: true,
} as const;
/** Makes a whole comparison public to anyone with the link. */
const PUBLISHES = {
  readOnlyHint: false,
  destructiveHint: true,
  idempotentHint: true,
  openWorldHint: true,
} as const;

export function registerTools(server: McpServer, client: StravueClient): void {
  server.registerTool(
    "map_site",
    {
      title: "Map a site's pages",
      annotations: READ_ONLY_WEB,
      description:
        PAUSED +
        "List a website's page URLs from its sitemap, navigation, or a browser render. " +
        "Use this to see what exists on a site before deciding what to capture. " +
        "Honest failure fields pass through: `blocked: true` means a bot wall refused " +
        "the browser at the door; `redirectsTo` means the site lives at a different host; " +
        "`hadSitemap: false` with few urls means the site genuinely offers no map.",
      inputSchema: {
        url: z
          .string()
          .describe("The site to map, e.g. 'stripe.com' or a full URL."),
      },
    },
    async ({ url }) => {
      try {
        return text(jsonBlock(await client.mapSite(url)));
      } catch (err) {
        return apiError(err);
      }
    }
  );

  server.registerTool(
    "capture",
    {
      title: "Capture a competitor",
      annotations: SPENDS_ALLOWANCE,
      description:
        PAUSED +
        "Capture one competitor's real pages for research: Stravue finds the pages that " +
        "answer the ask, shoots them full-page on desktop and phone, and drafts comments " +
        "that quote the page. TO COMPARE SEVERAL COMPETITORS, call this once per " +
        "competitor with the SAME `comparison` name, then use get_comparison, " +
        "export_comparison_slide and export_comparison_deck: the result is every " +
        "competitor side by side on one slide and one deck, which is the thing to hand " +
        "a person. Two modes: `urls` captures exactly those pages; `site` plus `ask` " +
        "maps the site and picks the pages. A capture takes MINUTES, so this returns an id " +
        "immediately; poll get_capture. If the site has nothing matching the ask the API " +
        "answers 422 rather than capturing a guess.",
      inputSchema: {
        urls: z
          .array(z.string())
          .min(1)
          .max(30)
          .optional()
          .describe("Exact page URLs to capture (1-30)."),
        site: z
          .string()
          .optional()
          .describe("A site to map and judge, e.g. 'stripe.com'. Requires `ask`."),
        ask: z
          .string()
          .max(200)
          .optional()
          .describe(
            "What you are after, in plain words (max 200 characters), " +
              "e.g. 'pricing and plans'. Used with `site` to pick the pages."
          ),
        project: z
          .string()
          .optional()
          .describe("Optional Stravue project id to file the capture under."),
        device: z
          .enum(["desktop", "mobile"])
          .optional()
          .describe("Primary device for the capture. Default desktop."),
        region: z
          .enum(["uk", "us", "eu", "asia", "aus"])
          .optional()
          .describe("Capture from this region."),
        comparison: z
          .string()
          .max(80)
          .optional()
          .describe(
            "A name that groups competitors into ONE comparison, e.g. " +
              "'scheduling-pricing'. Send the same name on every competitor's " +
              "capture; the response carries the comparison_id to read it back."
          ),
      },
    },
    async (input) => {
      if (!input.urls?.length && !(input.site && input.ask)) {
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: "Pass either urls[], or site and ask together.",
            },
          ],
        };
      }
      try {
        const created = await client.createCapture(input);
        return text(
          [
            jsonBlock(created),
            created.comparison_id
              ? `This capture belongs to comparison ${created.comparison_id}. Start the ` +
                "other competitors with the same comparison name, then poll " +
                "get_comparison until ready is true."
              : "The capture is running and takes minutes. Poll get_capture with this id " +
                "(every 15-30 seconds) until status is 'complete'.",
            // the free-pages heads-up, so the person hears it before the wall
            created.note ?? "",
            shareLine(created.share_url),
          ]
            .filter(Boolean)
            .join("\n\n")
        );
      } catch (err) {
        return apiError(err);
      }
    }
  );

  server.registerTool(
    "get_capture",
    {
      title: "Get a capture's status and frames",
      annotations: READ_ONLY,
      description:
        PAUSED +
        "Fetch a capture by id: status, ask, share_url, and the frames captured so " +
        "far. Each frame has desktop_url/mobile_url (authenticated JPEG endpoints), " +
        "`picked_why` (why the page was picked, when site+ask mode chose it) and an " +
        "optional `failure` word: 'challenge' (the site demanded a human check), " +
        "'blank' (the page never rendered), 'sparse' (the site withheld its content), " +
        "or 'http_<status>'. A page that produced nothing is absent, never faked.",
      inputSchema: {
        id: z.string().describe("The capture id returned by the capture tool."),
      },
    },
    async ({ id }) => {
      try {
        const capture = await client.getCapture(id);
        return text(
          [statusLine(capture), jsonBlock(capture), shareLine(capture.share_url)]
            .filter(Boolean)
            .join("\n\n")
        );
      } catch (err) {
        return apiError(err);
      }
    }
  );

  server.registerTool(
    "export_deck",
    {
      title: "Export the deck (.pptx)",
      annotations: READ_ONLY,
      description:
        PAUSED +
        "Download a completed capture's presentation-ready PowerPoint deck to a " +
        "temporary file and return the file path. Use after get_capture reports " +
        "status 'complete'.",
      inputSchema: {
        id: z.string().describe("The capture id."),
      },
    },
    async ({ id }) => {
      try {
        const bytes = await client.getDeck(id);
        const file = join(
          tmpdir(),
          `stravue-deck-${id.replace(/[^\w.-]/g, "_")}-${Date.now()}.pptx`
        );
        await writeFile(file, Buffer.from(bytes));
        let share = "";
        try {
          share = shareLine((await client.getCapture(id)).share_url);
        } catch {
          /* the deck downloaded; a failed share lookup must not fail the tool */
        }
        return text(
          [`Deck saved to ${file} (${bytes.byteLength} bytes).`, share]
            .filter(Boolean)
            .join("\n\n")
        );
      } catch (err) {
        return apiError(err);
      }
    }
  );

  server.registerTool(
    "get_comparison",
    {
      title: "Get a comparison",
      annotations: READ_ONLY,
      description:
        PAUSED +
        "Fetch a comparison by its comparison_id: every competitor's status, and once " +
        "`ready` is true (at least two competitors finished), the slide and deck. Poll " +
        "this instead of polling each capture.",
      inputSchema: {
        id: z.string().describe("The comparison_id returned by the capture tool."),
      },
    },
    async ({ id }) => {
      try {
        const cmp = await client.getComparison(id);
        const line = cmp.ready
          ? "Ready: call export_comparison_slide for the one-picture comparison, " +
            "export_comparison_deck for the whole .pptx, or share_comparison for one " +
            "public link to hand a person."
          : (cmp.next ?? "Not ready yet. Poll again in about 30 seconds.");
        return text([line, jsonBlock(cmp)].join("\n\n"));
      } catch (err) {
        return apiError(err);
      }
    }
  );

  server.registerTool(
    "export_comparison_slide",
    {
      title: "Export the Comparison Slide",
      annotations: READ_ONLY,
      description:
        PAUSED +
        "Save the Comparison Slide to a temporary JPEG and return its path: every " +
        "finished competitor, the same section, the same scale, on ONE slide, with the " +
        "ask as its title. This is the single most useful artefact to show a person. " +
        "Needs at least two finished competitors (get_comparison reports ready).",
      inputSchema: {
        id: z.string().describe("The comparison_id."),
      },
    },
    async ({ id }) => {
      try {
        const bytes = await client.getComparisonSlide(id);
        const file = join(
          tmpdir(),
          `stravue-comparison-${id.replace(/[^\w.-]/g, "_")}-${Date.now()}.jpg`
        );
        await writeFile(file, Buffer.from(bytes));
        return text(`Comparison Slide saved to ${file} (${bytes.byteLength} bytes).`);
      } catch (err) {
        return apiError(err);
      }
    }
  );

  server.registerTool(
    "export_comparison_deck",
    {
      title: "Export the comparison deck (.pptx)",
      annotations: READ_ONLY,
      description:
        PAUSED +
        "Save one PowerPoint deck for the whole comparison and return its path: a " +
        "cover, the Comparison Slide as slide two, then each competitor's annotated " +
        "slides. The same deck the Stravue app exports.",
      inputSchema: {
        id: z.string().describe("The comparison_id."),
      },
    },
    async ({ id }) => {
      try {
        const bytes = await client.getComparisonDeck(id);
        const file = join(
          tmpdir(),
          `stravue-comparison-deck-${id.replace(/[^\w.-]/g, "_")}-${Date.now()}.pptx`
        );
        await writeFile(file, Buffer.from(bytes));
        return text(`Comparison deck saved to ${file} (${bytes.byteLength} bytes).`);
      } catch (err) {
        return apiError(err);
      }
    }
  );

  server.registerTool(
    "share_comparison",
    {
      title: "Share a comparison",
      annotations: PUBLISHES,
      description:
        PAUSED +
        "Create one public link to the whole comparison (every competitor as one " +
        "browsable deck) and return it. The right thing to give a person who does not " +
        "use Stravue. Every competitor must have finished.",
      inputSchema: {
        id: z.string().describe("The comparison_id."),
      },
    },
    async ({ id }) => {
      try {
        const shared = await client.shareComparison(id);
        return text(
          `Share link (the whole comparison, ${shared.competitors} competitors, safe to give to a person): ${shared.share_url}`
        );
      } catch (err) {
        return apiError(err);
      }
    }
  );

  server.registerTool(
    "export_markdown",
    {
      title: "Export the Markdown notes",
      annotations: READ_ONLY,
      description:
        PAUSED +
        "Fetch a capture's machine-oriented Markdown export (ask, captions, comments " +
        "and page text) and return it inline. The right export for reading a capture's " +
        "content as an agent.",
      inputSchema: {
        id: z.string().describe("The capture id."),
      },
    },
    async ({ id }) => {
      try {
        const md = await client.getMarkdown(id);
        let share = "";
        try {
          share = shareLine((await client.getCapture(id)).share_url);
        } catch {
          /* markdown fetched; a failed share lookup must not fail the tool */
        }
        return text([share, md].filter(Boolean).join("\n\n"));
      } catch (err) {
        return apiError(err);
      }
    }
  );
}

/**
 * Thin HTTP client over the public Stravue API v1 (docs/API.md in the main
 * repo). Deliberately NOT importing any app internals — this package must
 * work against prod stravue.com exactly as it works against localhost.
 *
 * Honest failures are the contract: every non-2xx becomes a StravueApiError
 * carrying the server's own error text. Nothing is retried, nothing is
 * fabricated.
 */

export type CaptureRequest = {
  urls?: string[];
  site?: string;
  ask?: string;
  project?: string;
  device?: "desktop" | "mobile";
  region?: "uk" | "us" | "eu" | "asia" | "aus";
  webhook_url?: string;
  /** Group this capture with others under one comparison. Send the same name
   *  on each competitor; read the whole set back with getComparison. */
  comparison?: string;
};

export type CaptureCreated = {
  id: string;
  status: string;
  share_url: string;
  /** present when the capture was started with a `comparison` name */
  comparison_id?: string;
  comparison_url?: string;
  comparison_api?: string;
  /** present when the capture ran on the account's free pages */
  free_pages_used?: number;
  free_pages_left?: number;
  note?: string;
};

export type Comparison = {
  id: string;
  ask: string | null;
  status: "running" | "complete" | "partial";
  /** at least two competitors finished with frames: the slide and deck exist */
  ready: boolean;
  competitors: {
    capture_id: string;
    competitor: string;
    site: string;
    status: string;
    frames: number;
    share_url: string | null;
  }[];
  comparison_url: string;
  slide_url?: string;
  deck_url?: string;
  next?: string;
};

export type Frame = {
  step: number;
  url: string;
  title: string | null;
  desktop_url: string;
  mobile_url: string | null;
  picked_why: string | null;
  failure?: string;
};

export type Capture = {
  id: string;
  status: "running" | "complete" | "error" | "interrupted";
  ask: string | null;
  created_at: string;
  share_url: string | null;
  annotating: boolean;
  frames: Frame[];
};

export type SiteMap = {
  host: string;
  hadSitemap: boolean;
  source: string;
  urls: string[];
  blocked?: boolean;
  redirectsTo?: string;
};

export class StravueApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "StravueApiError";
    this.status = status;
  }
}

/** Pull the server's own error text out of a failed response body. */
async function errorText(res: Response): Promise<string> {
  let body = "";
  try {
    body = await res.text();
  } catch {
    /* an unreadable body still gets a status-line error */
  }
  if (body) {
    try {
      const parsed = JSON.parse(body) as { error?: unknown };
      if (typeof parsed.error === "string" && parsed.error) return parsed.error;
    } catch {
      /* not JSON — use the raw text */
    }
    return body.slice(0, 500);
  }
  return `The Stravue API responded ${res.status} with no body.`;
}

export class StravueClient {
  private apiKey: string;
  private baseUrl: string;

  constructor(opts: { apiKey: string; baseUrl?: string }) {
    this.apiKey = opts.apiKey;
    this.baseUrl = (opts.baseUrl || "https://stravue.com").replace(/\/+$/, "");
  }

  private headers(json = false): Record<string, string> {
    const h: Record<string, string> = {
      authorization: `Bearer ${this.apiKey}`,
    };
    if (json) h["content-type"] = "application/json";
    return h;
  }

  /** GET/POST an /api/v1 path; throw StravueApiError on any non-2xx. */
  private async request(path: string, init?: RequestInit): Promise<Response> {
    const res = await fetch(`${this.baseUrl}${path}`, init);
    if (!res.ok) throw new StravueApiError(res.status, await errorText(res));
    return res;
  }

  async mapSite(url: string): Promise<SiteMap> {
    const res = await this.request("/api/v1/sitemap", {
      method: "POST",
      headers: this.headers(true),
      body: JSON.stringify({ url }),
    });
    return (await res.json()) as SiteMap;
  }

  async createCapture(input: CaptureRequest): Promise<CaptureCreated> {
    const res = await this.request("/api/v1/captures", {
      method: "POST",
      headers: this.headers(true),
      body: JSON.stringify(input),
    });
    return (await res.json()) as CaptureCreated;
  }

  async getCapture(id: string): Promise<Capture> {
    const res = await this.request(
      `/api/v1/captures/${encodeURIComponent(id)}`,
      { headers: this.headers() }
    );
    return (await res.json()) as Capture;
  }

  /** The presentation-ready .pptx as raw bytes. */
  async getDeck(id: string): Promise<ArrayBuffer> {
    const res = await this.request(
      `/api/v1/captures/${encodeURIComponent(id)}/deck`,
      { headers: this.headers() }
    );
    return res.arrayBuffer();
  }

  /** A comparison's status and every door to it. */
  async getComparison(id: string): Promise<Comparison> {
    const res = await this.request(
      `/api/v1/comparisons/${encodeURIComponent(id)}`,
      { headers: this.headers() }
    );
    return (await res.json()) as Comparison;
  }

  /** The Comparison Slide: every finished competitor on one JPEG. */
  async getComparisonSlide(id: string): Promise<ArrayBuffer> {
    const res = await this.request(
      `/api/v1/comparisons/${encodeURIComponent(id)}/slide`,
      { headers: this.headers() }
    );
    return res.arrayBuffer();
  }

  /** One .pptx for the whole comparison, the slide as slide two. */
  async getComparisonDeck(id: string): Promise<ArrayBuffer> {
    const res = await this.request(
      `/api/v1/comparisons/${encodeURIComponent(id)}/deck`,
      { headers: this.headers() }
    );
    return res.arrayBuffer();
  }

  /** One public link to the whole comparison, for a person. */
  async shareComparison(id: string): Promise<{ share_url: string; competitors: number }> {
    const res = await this.request(
      `/api/v1/comparisons/${encodeURIComponent(id)}/share`,
      { method: "POST", headers: this.headers() }
    );
    return (await res.json()) as { share_url: string; competitors: number };
  }

  /** The machine-oriented Markdown export. */
  async getMarkdown(id: string): Promise<string> {
    const res = await this.request(
      `/api/v1/captures/${encodeURIComponent(id)}/markdown`,
      { headers: this.headers() }
    );
    return res.text();
  }
}

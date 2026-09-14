/**
 * Thin HTTP client over the public Stravue API v1. No app internals — the
 * same code works against prod stravue.com and a localhost dev server.
 * Every non-2xx becomes a StravueApiError carrying the server's own error
 * text; nothing is retried, nothing is fabricated.
 */

export type CaptureRequest = {
  urls?: string[];
  site?: string;
  ask?: string;
  project?: string;
  device?: "desktop" | "mobile";
  region?: "uk" | "us" | "eu" | "asia" | "aus";
};

export type CaptureCreated = {
  id: string;
  status: string;
  share_url: string;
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

export class StravueApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "StravueApiError";
    this.status = status;
  }
}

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

  private async request(url: string, init?: RequestInit): Promise<Response> {
    const res = await fetch(url, init);
    if (!res.ok) throw new StravueApiError(res.status, await errorText(res));
    return res;
  }

  private v1(path: string): string {
    return `${this.baseUrl}/api/v1${path}`;
  }

  async createCapture(input: CaptureRequest): Promise<CaptureCreated> {
    const res = await this.request(this.v1("/captures"), {
      method: "POST",
      headers: this.headers(true),
      body: JSON.stringify(input),
    });
    return (await res.json()) as CaptureCreated;
  }

  async getCapture(id: string): Promise<Capture> {
    const res = await this.request(
      this.v1(`/captures/${encodeURIComponent(id)}`),
      { headers: this.headers() }
    );
    return (await res.json()) as Capture;
  }

  /** The presentation-ready .pptx as raw bytes. */
  async getDeck(id: string): Promise<ArrayBuffer> {
    const res = await this.request(
      this.v1(`/captures/${encodeURIComponent(id)}/deck`),
      { headers: this.headers() }
    );
    return res.arrayBuffer();
  }

  /** Download one frame JPEG by its absolute URL from the capture payload. */
  async getFrame(absoluteUrl: string): Promise<ArrayBuffer> {
    const res = await this.request(absoluteUrl, { headers: this.headers() });
    return res.arrayBuffer();
  }
}

import type { Frame } from "./api.js";

/** Lowercase, dashes for anything non-alphanumeric, trimmed, bounded. */
export function slugify(input: string, max = 40): string {
  const slug = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, max)
    .replace(/-+$/g, "");
  return slug || "page";
}

/** `step-01-pricing-desktop.jpg` — step, then the page's title (or its URL
 *  path when there is no title), then the device. */
export function frameFileName(
  frame: Pick<Frame, "step" | "title" | "url">,
  device: "desktop" | "mobile"
): string {
  let name = frame.title ?? "";
  if (!name) {
    try {
      const u = new URL(frame.url);
      name = u.pathname === "/" ? u.hostname : u.pathname;
    } catch {
      name = frame.url;
    }
  }
  const step = String(frame.step).padStart(2, "0");
  return `step-${step}-${slugify(name)}-${device}.jpg`;
}

/** A one-line, honest description of a frame for terminal output. */
export function frameLine(frame: Frame): string {
  const title = frame.title || frame.url;
  const why = frame.picked_why ? ` — ${frame.picked_why}` : "";
  const failure = frame.failure ? ` [${describeFailure(frame.failure)}]` : "";
  return `  ${String(frame.step).padStart(2, " ")}. ${title}${why}${failure}`;
}

export function describeFailure(failure: string): string {
  switch (failure) {
    case "challenge":
      return "challenge: the site demanded a human check";
    case "blank":
      return "blank: the page never rendered";
    case "sparse":
      return "sparse: the site answered but withheld its content";
    default:
      return failure.startsWith("http_")
        ? `the server answered ${failure.slice(5)}`
        : failure;
  }
}

/**
 * Plain argv parsing — no dependency. Flags that take a value are declared
 * up front; everything else is a boolean switch. Supports `--flag value`,
 * `--flag=value` and short aliases (`-o` for `--out`).
 */

export type ParsedArgs = {
  positionals: string[];
  flags: Record<string, string | boolean>;
};

/** Flags that consume the next token as their value. */
export const VALUE_FLAGS = new Set([
  "ask",
  "project",
  "device",
  "region",
  "out",
  "api-key",
  "base-url",
]);

export const ALIASES: Record<string, string> = { o: "out" };

export function parseArgs(argv: string[]): ParsedArgs {
  const positionals: string[] = [];
  const flags: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (!token.startsWith("-") || token === "-") {
      positionals.push(token);
      continue;
    }
    let name = token.replace(/^--?/, "");
    let inlineValue: string | undefined;
    const eq = name.indexOf("=");
    if (eq !== -1) {
      inlineValue = name.slice(eq + 1);
      name = name.slice(0, eq);
    }
    name = ALIASES[name] ?? name;
    if (VALUE_FLAGS.has(name)) {
      if (inlineValue !== undefined) {
        flags[name] = inlineValue;
      } else {
        const next = argv[i + 1];
        if (next === undefined) {
          throw new Error(`--${name} needs a value.`);
        }
        flags[name] = next;
        i++;
      }
    } else {
      flags[name] = inlineValue ?? true;
    }
  }
  return { positionals, flags };
}

/**
 * Decide the capture request body from the command line. One positional plus
 * --ask means "map the site and pick the pages" — unless the positional
 * already points at a specific page (a path), in which case it is captured
 * exactly. Several positionals are always exact pages.
 */
export function captureBody(
  positionals: string[],
  ask: string | undefined
): { site: string; ask: string } | { urls: string[]; ask?: string } {
  if (positionals.length === 1 && ask) {
    let path = "";
    try {
      path = new URL(
        positionals[0].includes("://")
          ? positionals[0]
          : `https://${positionals[0]}`
      ).pathname;
    } catch {
      /* unparseable — let the API answer honestly */
    }
    if (path === "" || path === "/") {
      return { site: positionals[0], ask };
    }
  }
  return ask ? { urls: positionals, ask } : { urls: positionals };
}

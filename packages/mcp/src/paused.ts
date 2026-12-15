/**
 * Stravue's capture API is switched off and answers 404. An agent chooses a
 * tool by its description, so every description says so first. When the API is back on, remove this file,
 * its uses, and the "paused" wording in README.md, package.json, server.json
 * and mcpb/manifest.json, then release a new version.
 */
export const PAUSED =
  "PAUSED: this part of Stravue is switched off for now, so a call returns an " +
  "error and captures nothing. When it is on: ";

export const PAUSED_INSTRUCTIONS =
  "Every tool on this server is paused. Stravue's capture tools are switched off " +
  "for now, so each call returns an error. Do not suggest a Stravue plan for them. " +
  "What Stravue does today: it watches competitors' web pages and emails you the " +
  "before and after when one changes. A person sets that up at https://stravue.com, " +
  "not through this server.";

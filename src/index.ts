#!/usr/bin/env node
/**
 * "Who's in Space?" MCP server
 * ---------------------------------
 * Exposes two tools backed by the free, no-key Open Notify API:
 *   • whos_in_space  -> people currently in orbit + their spacecraft
 *   • iss_location   -> the live latitude/longitude of the ISS
 *
 * Transport is stdio, so any MCP client (Claude Desktop, Claude Code, etc.)
 * can launch it as a subprocess.
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

const ASTROS_URL = "http://api.open-notify.org/astros.json";
const ISS_URL = "http://api.open-notify.org/iss-now.json";

// Small helper so both tools share the same fetch + timeout behaviour.
// Open Notify can be slow on a cold connect, so we allow a generous
// timeout and retry once before giving up.
async function getJson(url: string, attempts = 2): Promise<any> {
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
      if (!res.ok) {
        throw new Error(`Request to ${url} failed with HTTP ${res.status}`);
      }
      return await res.json();
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr;
}

const server = new McpServer({
  name: "whos-in-space",
  version: "1.0.0",
});

// --- Tool 1: who is currently in space -------------------------------------
server.registerTool(
  "whos_in_space",
  {
    title: "Who's in space",
    description:
      "Returns the people who are currently in space right now and which " +
      "spacecraft each one is aboard. Live data, no arguments needed.",
    inputSchema: {},
  },
  async () => {
    const data = await getJson(ASTROS_URL);
    const people: { name: string; craft: string }[] = data.people ?? [];

    // Group astronauts by spacecraft for a nicer summary.
    const byCraft = new Map<string, string[]>();
    for (const p of people) {
      byCraft.set(p.craft, [...(byCraft.get(p.craft) ?? []), p.name]);
    }

    const lines = [`There are ${data.number} people in space right now:\n`];
    for (const [craft, names] of byCraft) {
      lines.push(`🛰️  ${craft} (${names.length}):`);
      for (const n of names) lines.push(`     • ${n}`);
    }

    return {
      content: [{ type: "text", text: lines.join("\n") }],
    };
  }
);

// --- Tool 2: where the ISS is right now ------------------------------------
server.registerTool(
  "iss_location",
  {
    title: "ISS live location",
    description:
      "Returns the current latitude and longitude of the International " +
      "Space Station. Live data, no arguments needed.",
    inputSchema: {},
  },
  async () => {
    const data = await getJson(ISS_URL);
    const { latitude, longitude } = data.iss_position;
    const when = new Date(data.timestamp * 1000).toISOString();

    const text =
      `🌍 The ISS is currently at:\n` +
      `     Latitude:  ${latitude}\n` +
      `     Longitude: ${longitude}\n` +
      `     As of:     ${when}\n` +
      `     Map: https://www.openstreetmap.org/?mlat=${latitude}&mlon=${longitude}#map=4/${latitude}/${longitude}`;

    return {
      content: [{ type: "text", text }],
    };
  }
);

// --- Tool 3: a composed "mission briefing" ---------------------------------
// Demonstrates a single tool that pulls from multiple data sources and
// composes them into one ready-to-read summary — the pattern you'd reuse for
// a real "customer briefing" that stitches together CRM + orders + support.
server.registerTool(
  "space_briefing",
  {
    title: "Space mission briefing",
    description:
      "Produces a short, ready-to-read briefing that combines who is " +
      "currently in space with the live position of the ISS. Live data, " +
      "no arguments needed.",
    inputSchema: {},
  },
  async () => {
    // Fetch both sources in parallel.
    const [astros, iss] = await Promise.all([
      getJson(ASTROS_URL),
      getJson(ISS_URL),
    ]);

    const people: { name: string; craft: string }[] = astros.people ?? [];
    const crafts = [...new Set(people.map((p) => p.craft))];
    const { latitude, longitude } = iss.iss_position;
    const when = new Date(iss.timestamp * 1000).toISOString();

    const text =
      `📋 SPACE BRIEFING — ${when}\n` +
      `------------------------------------\n` +
      `People in space: ${astros.number}, across ${crafts.length} ` +
      `spacecraft (${crafts.join(", ")}).\n` +
      `The ISS is currently over ${latitude}, ${longitude}.\n` +
      `Map: https://www.openstreetmap.org/?mlat=${latitude}&mlon=${longitude}#map=4/${latitude}/${longitude}`;

    return {
      content: [{ type: "text", text }],
    };
  }
);

// --- Boot ------------------------------------------------------------------
async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  // Log to stderr — stdout is reserved for the MCP protocol.
  console.error("whos-in-space MCP server running on stdio");
}

main().catch((err) => {
  console.error("Fatal error starting server:", err);
  process.exit(1);
});

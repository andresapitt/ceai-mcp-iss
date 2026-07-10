/**
 * demo.mjs — a tiny MCP client that launches the server and calls each tool,
 * so you can SEE the demo working without any external app.
 *
 * Run with:  npm run demo
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const transport = new StdioClientTransport({
  command: "node",
  args: ["dist/index.js"],
});

const client = new Client({ name: "demo-runner", version: "1.0.0" });
await client.connect(transport);

console.log("\n✅ Connected to the MCP server.\n");

const { tools } = await client.listTools();
console.log(`Discovered ${tools.length} tools: ${tools.map((t) => t.name).join(", ")}\n`);

for (const tool of tools) {
  console.log(`──────────────────────────────────────────────`);
  console.log(`▶ Calling: ${tool.name}`);
  console.log(`──────────────────────────────────────────────`);
  const result = await client.callTool({ name: tool.name, arguments: {} });
  for (const part of result.content) {
    if (part.type === "text") console.log(part.text);
  }
  console.log("");
}

await client.close();
console.log("✅ Demo complete.\n");

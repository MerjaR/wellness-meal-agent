import "dotenv/config";
import { createMcpClient } from "./mcpClient.js";
import { collectSpec } from "./spec.js";
import { runOrchestrator } from "./orchestrator.js";
import { formatFinalResult } from "./formatResult.js";
import { langfuse, tracingEnabled } from "./tracing.js";

async function main() {
  if (!process.env.ANTHROPIC_API_KEY) {
    console.error(
      "Missing ANTHROPIC_API_KEY. Copy .env.example to .env and add your key from https://console.anthropic.com/",
    );
    process.exit(1);
  }

  if (!tracingEnabled) {
    console.log("(Langfuse keys not set — running without tracing. See .env.example to enable it.)");
  }

  const serverUrl =
    process.env.MCP_SERVER_URL ?? "https://wellness-backend-g3ws.onrender.com/mcp";
  console.log(`Connecting to MCP server at ${serverUrl}...`);
  const mcpClient = await createMcpClient(serverUrl);

  const spec = await collectSpec();

  try {
    const result = await runOrchestrator(mcpClient, spec);
    console.log(formatFinalResult(spec, result));
  } finally {
    if (tracingEnabled) {
      await langfuse.shutdownAsync();
    }
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("\nFailed:", err instanceof Error ? err.message : err);
    process.exit(1);
  });
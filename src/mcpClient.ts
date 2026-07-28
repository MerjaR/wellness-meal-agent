import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type Anthropic from "@anthropic-ai/sdk";

/**
 * Connects to the live wellness-mcp-server over streamable HTTP — the same
 * transport MCP Inspector uses. No source dependency on the MCP server or
 * wellness-platform repos; this is a plain remote client.
 */
export async function createMcpClient(serverUrl: string): Promise<Client> {
  const transport = new StreamableHTTPClientTransport(new URL(serverUrl));
  const client = new Client(
    { name: "wellness-meal-agent", version: "0.1.0" },
    { capabilities: {} },
  );
  await client.connect(transport);
  return client;
}

/**
 * Fetches the server's tool list and converts it to Anthropic's tool-call
 * shape. Deliberately dynamic rather than hardcoded — if search_recipes or
 * get_recipe_nutrition's schema changes on the server, this picks it up
 * without an edit here.
 */
export async function getAnthropicTools(
  client: Client,
): Promise<Anthropic.Tool[]> {
  const { tools } = await client.listTools();
  return tools.map((tool) => ({
    name: tool.name,
    description: tool.description ?? "",
    input_schema: tool.inputSchema as Anthropic.Tool["input_schema"],
  }));
}

export async function callMcpTool(
  client: Client,
  name: string,
  args: Record<string, unknown>,
) {
  return client.callTool({ name, arguments: args });
}

/**
 * MCP tool results aren't plain JSON — they're wrapped as
 * { content: [{ type: "text", text: "..." }], structuredContent?: {...} }.
 * This unwraps that envelope into a plain value: prefer structuredContent
 * if the server provides it, otherwise parse the first text block as JSON,
 * falling back to the raw string if it isn't JSON.
 */
export function extractToolResult(result: unknown): unknown {
  const r = result as {
    structuredContent?: Record<string, unknown>;
    content?: { type: string; text?: string }[];
  };

  if (r?.structuredContent) return r.structuredContent;

  const textBlock = r?.content?.find((b) => b.type === "text");
  if (!textBlock?.text) return result;

  try {
    return JSON.parse(textBlock.text);
  } catch {
    return textBlock.text;
  }
}
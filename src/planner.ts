import Anthropic from "@anthropic-ai/sdk";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { getAnthropicTools, callMcpTool, extractToolResult } from "./mcpClient.js";
import type { MealSpec } from "./spec.js";
import { langfuse, tracingEnabled } from "./tracing.js";

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
const MODEL = "claude-sonnet-4-6";

export interface PlannerResult {
  recipeName: string;
  servings: number;
  nutrition: unknown;
  reasoning: string;
}

// A dedicated "final answer" tool. Forcing the model to call this instead of
// writing free-form JSON at the end removes the whole class of "model added
// a sentence of preamble before the JSON" parse failures.
const submitSelectionTool: Anthropic.Tool = {
  name: "submit_selection",
  description:
    "Call this exactly once, as your final step, to submit the chosen recipe. Only call it after you've searched for candidates and verified nutrition on your top pick.",
  input_schema: {
    type: "object",
    properties: {
      recipe_name: { type: "string", description: "Exact recipe title as returned by search_recipes" },
      servings: { type: "number", description: "Servings sized to hit the calorie target" },
      reasoning: { type: "string", description: "Brief reason for this selection" },
    },
    required: ["recipe_name", "servings", "reasoning"],
  },
};

function buildSystemPrompt(feedback?: string): string {
  return `You are a meal-planning assistant. Given the user's target spec, use the available tools to find a recipe and verify its nutrition, then select the single best option.

Rules:
- Always call search_recipes first to find candidates.
- Always call get_recipe_nutrition on your top candidate(s) before deciding — never estimate nutrition yourself.
- Choose servings so the total is as close as possible to the calorie target.
- If a dietary restriction is given, only select a recipe that respects it.
- Once you've decided, call submit_selection exactly once with your final choice. Do not explain your answer in plain text — submit_selection is how you answer.
- Be efficient: check nutrition on at most 2-3 candidates before deciding. You have a limited number of tool calls available.
${
  feedback
    ? `\nYour previous attempt was rejected by the reviewer with this feedback:\n"${feedback}"\nAddress it directly this time — do not repeat the same selection.`
    : ""
}`;
}

function specToPrompt(spec: MealSpec): string {
  return `Meal type: ${spec.mealType}
Calorie target: ${spec.calorieTarget} kcal
Protein target: ${spec.proteinTargetG} g
Carbs target: ${spec.carbsTargetG} g
Fats target: ${spec.fatsTargetG} g
Dietary restriction: ${spec.dietaryTag ?? "none"}`;
}

export async function runPlanner(
  mcpClient: Client,
  spec: MealSpec,
  feedback?: string,
): Promise<PlannerResult> {
  const mcpTools = await getAnthropicTools(mcpClient);
  const tools: Anthropic.Tool[] = [...mcpTools, submitSelectionTool];

  const trace = langfuse.trace({ name: "planner-agent", input: { spec, feedback } });
  if (tracingEnabled) {
    console.log(`[langfuse] planner trace: ${trace.getTraceUrl()}`);
  }

  const messages: Anthropic.MessageParam[] = [
    { role: "user", content: specToPrompt(spec) },
  ];
  // Keyed by recipe title (lowercased) rather than a single "last seen"
  // value — the Planner often checks nutrition on more than one candidate
  // before deciding, and using only the most recent result risks attaching
  // the wrong recipe's numbers to whatever it ultimately submits.
  const nutritionByRecipe = new Map<string, unknown>();

  const MAX_TURNS = 10;
  for (let turn = 0; turn < MAX_TURNS; turn++) {
    const generation = trace.generation({
      name: `planner-turn-${turn}`,
      model: MODEL,
      input: messages,
    });

    const response = await anthropic.messages.create({
      model: MODEL,
      max_tokens: 1024,
      system: buildSystemPrompt(feedback),
      tools,
      // Force a tool call every turn — the model can never fall back to
      // freeform text, which is what caused the JSON parse failure before.
      tool_choice: { type: "any" },
      messages,
    });

    generation.end({ output: response.content });

    messages.push({ role: "assistant", content: response.content });

    const toolResultBlocks: Anthropic.ToolResultBlockParam[] = [];
    let finalAnswer: PlannerResult | null = null;

    for (const block of response.content) {
      if (block.type !== "tool_use") continue;

      if (block.name === "submit_selection") {
        const input = block.input as {
          recipe_name: string;
          servings: number;
          reasoning: string;
        };
        const matchedNutrition = nutritionByRecipe.get(input.recipe_name.toLowerCase().trim());
        finalAnswer = {
          recipeName: input.recipe_name,
          servings: input.servings,
          nutrition: matchedNutrition ?? null,
          reasoning: input.reasoning,
        };
        // Satisfy the API's requirement that every tool_use gets a result,
        // even though we're about to return.
        toolResultBlocks.push({
          type: "tool_result",
          tool_use_id: block.id,
          content: "Selection recorded.",
        });
        continue;
      }

      const toolSpan = trace.span({
        name: `mcp-tool:${block.name}`,
        input: block.input,
      });
      const result = await callMcpTool(
        mcpClient,
        block.name,
        block.input as Record<string, unknown>,
      );
      toolSpan.end({ output: result });

      if (block.name === "get_recipe_nutrition") {
        const extracted = extractToolResult(result);
        const title = (extracted as { title?: string })?.title;
        if (title) {
          nutritionByRecipe.set(title.toLowerCase().trim(), extracted);
        }
      }

      toolResultBlocks.push({
        type: "tool_result",
        tool_use_id: block.id,
        content: JSON.stringify(result),
      });
    }

    if (finalAnswer) {
      trace.update({ output: finalAnswer });
      return finalAnswer;
    }

    messages.push({ role: "user", content: toolResultBlocks });
  }

  throw new Error(`Planner did not converge after ${MAX_TURNS} turns`);
}
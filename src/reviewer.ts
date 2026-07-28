import Anthropic from "@anthropic-ai/sdk";
import type { MealSpec } from "./spec.js";
import type { PlannerResult } from "./planner.js";
import { langfuse, tracingEnabled } from "./tracing.js";

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
const MODEL = "claude-sonnet-4-6";

export interface ReviewResult {
  approved: boolean;
  feedback: string;
}

interface Diffs {
  calOff: number;
  proteinOff: number;
  carbsOff: number;
  fatsOff: number;
}

// Same tolerance rule as needsRefinement() in the wellness-platform's meal
// plan handler: >20% off on calories or >25% off on any macro fails.
// The tool returns per-serving nutrition for one recipe serving, but the
// Planner often scales that with a servings multiplier (e.g. 1.16 servings)
// to hit the calorie target — so the check must scale by servings too, or
// it ends up validating a different quantity of food than what's proposed.
function computeDiffs(spec: MealSpec, nutrition: any, servings: number): Diffs {
  const per = nutrition?.per_serving ?? nutrition ?? {};
  const pct = (actual: number, target: number) =>
    target > 0 ? Math.abs((actual ?? 0) - target) / target : 0;

  return {
    calOff: pct(Number(per.calories_kcal) * servings, spec.calorieTarget),
    proteinOff: pct(Number(per.protein_g) * servings, spec.proteinTargetG),
    carbsOff: pct(Number(per.carbs_g) * servings, spec.carbsTargetG),
    fatsOff: pct(Number(per.fats_g) * servings, spec.fatsTargetG),
  };
}

function withinTolerance(d: Diffs): boolean {
  return d.calOff <= 0.2 && d.proteinOff <= 0.25 && d.carbsOff <= 0.25 && d.fatsOff <= 0.25;
}

// Forces the model's judgment through a structured tool call instead of
// asking it to write JSON as text — same fix as the Planner, same failure
// mode it prevents.
const submitReviewTool: Anthropic.Tool = {
  name: "submit_review",
  description: "Call this exactly once with your judgment on the proposed meal.",
  input_schema: {
    type: "object",
    properties: {
      dietary_ok: {
        type: "boolean",
        description: "True if the recipe respects the stated dietary restriction, or if there is none",
      },
      feedback: {
        type: "string",
        description:
          "One short, specific sentence. If rejecting, reference the actual numbers so the planner can act on it.",
      },
    },
    required: ["dietary_ok", "feedback"],
  },
};

function buildDeterministicFeedback(diffs: Diffs, approved: boolean): string {
  return approved
    ? "Approved — within tolerance."
    : `Rejected — calories ${(diffs.calOff * 100).toFixed(0)}% off target, ` +
        `protein ${(diffs.proteinOff * 100).toFixed(0)}% off, ` +
        `carbs ${(diffs.carbsOff * 100).toFixed(0)}% off, ` +
        `fats ${(diffs.fatsOff * 100).toFixed(0)}% off.`;
}

export async function runReviewer(
  spec: MealSpec,
  planned: PlannerResult,
): Promise<ReviewResult> {
  const trace = langfuse.trace({ name: "reviewer-agent", input: { spec, planned } });
  if (tracingEnabled) {
    console.log(`[langfuse] reviewer trace: ${trace.getTraceUrl()}`);
  }

  if (!planned.nutrition) {
    const feedback = `No verified nutrition data was found for "${planned.recipeName}". Call get_recipe_nutrition on that exact recipe title before submitting it.`;
    trace.update({ output: { approved: false, reason: "missing_nutrition" } });
    return { approved: false, feedback };
  }

  const diffs = computeDiffs(spec, planned.nutrition, planned.servings);
  const macrosOk = withinTolerance(diffs);

  // No dietary restriction was requested — there's nothing for the model to
  // assess, so skip the LLM call entirely rather than risk it commenting on
  // a restriction nobody asked for (e.g. reacting to "Halal" appearing in a
  // recipe's own title even though the user left the field blank).
  if (!spec.dietaryTag) {
    const approved = macrosOk;
    const feedback = buildDeterministicFeedback(diffs, approved);
    trace.update({ output: { approved, diffs, dietaryOk: true, skippedModel: true } });
    return { approved, feedback };
  }

  // Claude only handles what the numeric check can't: dietary-restriction
  // compliance (needs to read tags/ingredients) and phrasing the feedback.
  // The pass/fail on calories and macros is computed above, not asked of
  // the model, so the verdict stays grounded in the actual numbers.
  const generation = trace.generation({
    name: "reviewer-judgment",
    model: MODEL,
    input: { diffs, macrosOk, planned },
  });

  const response = await anthropic.messages.create({
    model: MODEL,
    max_tokens: 400,
    system: `You are reviewing a proposed meal against a user's spec. The calorie/macro tolerance check has already been computed — do not recompute or override it. The user has requested this dietary restriction: "${spec.dietaryTag}". Check only whether the recipe respects that specific restriction, using the nutrition/ingredient data provided — do not assess or comment on any other dietary property of the recipe (e.g. don't remark on halal, kosher, vegan status etc. unless that is the exact restriction stated). Then call submit_review with your judgment. Call submit_review exactly once — do not explain yourself in plain text first.`,
    tools: [submitReviewTool],
    tool_choice: { type: "any" },
    messages: [
      {
        role: "user",
        content: `Spec: ${JSON.stringify(spec)}
Macro/calorie check passed: ${macrosOk}
Diffs (fraction off target, so 0.3 = 30% off): ${JSON.stringify(diffs)}
Planner's selection: "${planned.recipeName}", ${planned.servings} servings
Planner's reasoning: ${planned.reasoning}
Nutrition data returned by the tool: ${JSON.stringify(planned.nutrition)}`,
      },
    ],
  });

  generation.end({ output: response.content });

  const toolUse = response.content.find(
    (b): b is Anthropic.ToolUseBlock => b.type === "tool_use" && b.name === "submit_review",
  );

  let dietaryOk = false;
  let modelFeedback = "";
  if (toolUse) {
    const input = toolUse.input as { dietary_ok: boolean; feedback: string };
    dietaryOk = input.dietary_ok !== false;
    modelFeedback = input.feedback ?? "";
  }

  const approved = macrosOk && dietaryOk;
  const feedback = modelFeedback || buildDeterministicFeedback(diffs, approved);

  trace.update({ output: { approved, diffs, dietaryOk } });

  return { approved, feedback };
}
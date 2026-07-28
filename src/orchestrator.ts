import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import type { MealSpec } from "./spec.js";
import { runPlanner, type PlannerResult } from "./planner.js";
import { runReviewer, type ReviewResult } from "./reviewer.js";

export interface OrchestratorResult {
  planned: PlannerResult;
  review: ReviewResult;
  rounds: number;
}

const MAX_ROUNDS = 2;

export async function runOrchestrator(
  mcpClient: Client,
  spec: MealSpec,
): Promise<OrchestratorResult> {
  let feedback: string | undefined;

  for (let round = 1; round <= MAX_ROUNDS; round++) {
    console.log(`\n--- Round ${round}: Planner ---`);
    const planned = await runPlanner(mcpClient, spec, feedback);
    console.log(`Selected: ${planned.recipeName} (${planned.servings} servings)`);
    console.log(`Reasoning: ${planned.reasoning}`);

    console.log(`\n--- Round ${round}: Reviewer ---`);
    const review = await runReviewer(spec, planned);
    console.log(`Verdict: ${review.approved ? "APPROVED" : "REJECTED"}`);
    console.log(`Feedback: ${review.feedback}`);

    if (review.approved) {
      return { planned, review, rounds: round };
    }
    feedback = review.feedback;
  }

  throw new Error(
    `Reviewer did not approve after ${MAX_ROUNDS} rounds — see the log above for the last attempt and feedback.`,
  );
}

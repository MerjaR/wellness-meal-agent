import type { MealSpec } from "./spec.js";
import type { OrchestratorResult } from "./orchestrator.js";

interface PerServing {
  calories_kcal?: number;
  protein_g?: number;
  carbs_g?: number;
  fats_g?: number;
}

function pctLabel(actual: number, target: number): string {
  if (target <= 0) return "n/a";
  const diff = ((actual - target) / target) * 100;
  const sign = diff >= 0 ? "+" : "";
  return `${sign}${diff.toFixed(1)}%`;
}

function row(label: string, actual: number, unit: string, target: number): string {
  return (
    `  ${label.padEnd(9)} ${actual.toFixed(1).padStart(6)} ${unit.padEnd(4)} ` +
    `target ${String(target).padEnd(5)} (${pctLabel(actual, target)})`
  );
}

export function formatFinalResult(spec: MealSpec, result: OrchestratorResult): string {
  const { planned, review, rounds } = result;
  const nutrition = planned.nutrition as { per_serving?: PerServing } | null;
  const per = nutrition?.per_serving ?? {};
  const servings = planned.servings;

  const actualCal = (per.calories_kcal ?? 0) * servings;
  const actualProtein = (per.protein_g ?? 0) * servings;
  const actualCarbs = (per.carbs_g ?? 0) * servings;
  const actualFats = (per.fats_g ?? 0) * servings;

  return [
    "",
    "=== Final Meal Plan ===",
    `Meal type:       ${spec.mealType}`,
    `Recipe:          ${planned.recipeName}`,
    `Servings:        ${servings}`,
    `Approved after:  ${rounds} round${rounds > 1 ? "s" : ""}`,
    `Dietary note:    ${spec.dietaryTag ?? "none specified"}`,
    "",
    "Nutrition (at this serving size):",
    row("Calories", actualCal, "kcal", spec.calorieTarget),
    row("Protein", actualProtein, "g", spec.proteinTargetG),
    row("Carbs", actualCarbs, "g", spec.carbsTargetG),
    row("Fats", actualFats, "g", spec.fatsTargetG),
    "",
    `Reviewer: ${review.feedback}`,
    "",
    `Planner's reasoning: ${planned.reasoning}`,
    "",
  ].join("\n");
}
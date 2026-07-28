import prompts from "prompts";

export interface MealSpec {
  mealType: string;
  calorieTarget: number;
  proteinTargetG: number;
  carbsTargetG: number;
  fatsTargetG: number;
  dietaryTag?: string;
}

/**
 * Collects the target spec from the user at runtime — deliberately not a
 * hardcoded or loaded health profile. The Reviewer checks the Planner's
 * output against whatever's entered here.
 */
export async function collectSpec(): Promise<MealSpec> {
  const answers = await prompts(
    [
      {
        type: "select",
        name: "mealType",
        message: "Meal type?",
        choices: [
          { title: "Breakfast", value: "breakfast" },
          { title: "Lunch", value: "lunch" },
          { title: "Dinner", value: "dinner" },
          { title: "Snack", value: "snack" },
        ],
      },
      {
        type: "number",
        name: "calorieTarget",
        message: "Calorie target (kcal)?",
        initial: 600,
      },
      {
        type: "number",
        name: "proteinTargetG",
        message: "Protein target (g)?",
        initial: 40,
      },
      {
        type: "number",
        name: "carbsTargetG",
        message: "Carbs target (g)?",
        initial: 60,
      },
      {
        type: "number",
        name: "fatsTargetG",
        message: "Fats target (g)?",
        initial: 20,
      },
      {
        type: "text",
        name: "dietaryTag",
        message:
          "Dietary restriction (e.g. vegetarian, vegan, gluten-free) — leave blank if none",
      },
    ],
    {
      onCancel: () => {
        console.log("\nCancelled.");
        process.exit(0);
      },
    },
  );

  return {
    mealType: answers.mealType,
    calorieTarget: answers.calorieTarget,
    proteinTargetG: answers.proteinTargetG,
    carbsTargetG: answers.carbsTargetG,
    fatsTargetG: answers.fatsTargetG,
    dietaryTag: answers.dietaryTag?.trim() ? answers.dietaryTag.trim() : undefined,
  };
}

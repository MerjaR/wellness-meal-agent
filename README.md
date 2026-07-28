# wellness-meal-agent

A small multi-agent demo: a **Planner** agent and a **Reviewer** agent
collaborate to propose a single meal that fits a nutrition spec you provide
at runtime. The Planner searches for and verifies recipes by calling tools
on a live [MCP](https://modelcontextprotocol.io) server
([`wellness-mcp-server`](https://wellness-backend-g3ws.onrender.com/mcp));
the Reviewer checks the result and sends it back with specific feedback if
it's off target. Every agent step and MCP tool call is traced with
[Langfuse](https://langfuse.com).

This is a standalone client — it has no source dependency on the MCP
server's code, only a runtime connection to its deployed endpoint, the same
way [MCP Inspector](https://modelcontextprotocol.io/legacy/tools/inspector)
connects to it.

## How it works

```
you → spec (calories, macros, dietary restriction)
        │
        ▼
   Planner agent ── calls search_recipes, get_recipe_nutrition (MCP) ──▶ candidate + reasoning
        │
        ▼
   Reviewer agent ── checks macros/calories (deterministic) + dietary fit (LLM) ──▶ approve / reject + feedback
        │
   (if rejected, feedback goes back to the Planner — up to 2 rounds total)
        ▼
   final result
```

## Setup

Requires Node 20+.

```bash
npm install
cp .env.example .env
```

Open `.env` and fill in your own key:

```
ANTHROPIC_API_KEY=sk-ant-...
```

Get one at [console.anthropic.com](https://console.anthropic.com/). This is
the only required value — everything else in `.env.example` is optional:

- `LANGFUSE_SECRET_KEY` / `LANGFUSE_PUBLIC_KEY` — leave blank to skip
  tracing entirely, or get free keys at
  [cloud.langfuse.com](https://cloud.langfuse.com) (no card required) to see
  full traces of each agent turn and tool call.
- `MCP_SERVER_URL` — defaults to the live deployed server; only override if
  you're running your own instance.

`.env` is gitignored — your key never gets committed.

## Run

```bash
npm start
```

You'll be prompted for a meal type, calorie/macro targets, and an optional
dietary restriction. The script then runs the Planner → Reviewer loop and
prints the final approved meal, or the last attempt's feedback if it wasn't
approved within 2 rounds.

## Example run

Input:

```
Meal type?                Lunch
Calorie target (kcal)?    600
Protein target (g)?       40
Carbs target (g)?         60
Fats target (g)?          20
Dietary restriction?      (left blank)
```

Output — the Planner's first pick is rejected on genuine macro grounds
(carbs and fats both outside tolerance), it retries with that feedback, and
the second pick is approved:

```
--- Round 1: Planner ---
Selected: Shrimp and Black Bean Protein Bowl (0.73 servings)
Reasoning: ...

--- Round 1: Reviewer ---
Verdict: REJECTED
Feedback: Rejected — calories 1% off target, protein 3% off, carbs 44% off, fats 35% off.

--- Round 2: Planner ---
Selected: Halal Spiced Chicken and Couscous (1 servings)
Reasoning: ...

--- Round 2: Reviewer ---
Verdict: APPROVED
Feedback: Approved — within tolerance.

=== Final Meal Plan ===
Meal type:       lunch
Recipe:          Halal Spiced Chicken and Couscous
Servings:        1
Approved after:  2 rounds
Dietary note:    none specified

Nutrition (at this serving size):
  Calories   577.8 kcal target 600   (-3.7%)
  Protein     48.7 g    target 40    (+21.8%)
  Carbs       58.5 g    target 60    (-2.4%)
  Fats        15.8 g    target 20    (-21.3%)

Reviewer: Approved — within tolerance.
```

With `LANGFUSE_SECRET_KEY` / `LANGFUSE_PUBLIC_KEY` set, this same run
produces a full trace in the Langfuse dashboard — one trace per agent, with
nested generations for each Claude turn and spans for each MCP tool call
(`search_recipes`, `get_recipe_nutrition`).

## Project structure

```
src/
  mcpClient.ts     — connects to the live MCP server, bridges its tool list to Claude's tool-call format
  spec.ts          — collects the user's nutrition spec at runtime
  planner.ts       — Planner agent: searches + verifies recipes via MCP tools
  reviewer.ts      — Reviewer agent: checks macros/calories deterministically, dietary fit via Claude
  orchestrator.ts  — runs the Planner/Reviewer loop
  formatResult.ts  — formats the final result as a readable summary
  tracing.ts       — Langfuse setup (no-op if keys aren't set)
  index.ts         — entrypoint
```

## Related

- [`wellness-mcp-server`](#) — the MCP server this agent talks to
- [`wellness-platform`](#) — the main app the MCP server's data comes from
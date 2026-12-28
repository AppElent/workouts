---
name: log-food
description: Log food in the Foundry Nutrition Diary or find, create and edit saved meal combos.
metadata:
  version: "1.1.0"
---

# Log food

## Saved meals

- For a saved meal like “my macaroni”, try `list_combos` with its name as
  `query` first. Omit the query to browse and pass `nextCursor` as `cursor`
  for more. Use contents, portions and whole-meal totals to disambiguate.
- Call `log_combo` once with its `comboId`, `revision`, local `date` and `meal`.
  Use `multiplier: 0.5` for half, or omit it for one. Never log the parts
  again. Ask before replacing unavailable ingredients.
- To save a meal, call `create_combo` with a name and nonempty `items`.
  Each item needs a `foodId`, `servingIndex` and `quantity` from `search_foods`.
- For `update_combo`, send the listed `comboId` and `revision`. Send just
  the new name to rename. To change ingredients send the complete new
  `items` list, keeping existing items by `partId` with optional new
  `quantity`, adding foods as above and omitting removed parts. Confirm
  removals. If the revision changed, list again and check the new contents.
  Saving or editing never logs food or changes previous diary entries.
- Use a fresh `idempotencyKey` per write and reuse it only for retries.
  Confirm inferred portions or edits in chat if the client cannot ask.

## Individual foods

1. `search_foods` for each food. Use its `foodId`, and pick a `servingIndex` from its
   `servings`; the base-unit serving (g or ml) takes the amount as `quantity`.
2. When the user gave exact foods and servings, `log_food` each one.
3. Otherwise, show `review_food_log` with the IDs and servings you chose. The user
   checks the servings, removes items, and logs them from the view. It logs
   nothing by itself; do not also call `log_food` for the same items.
4. For a food that is not in the library, `log_custom_food` with nutrients you
   estimate for the whole portion. The entry is marked as estimated.

Dates are the user's local calendar day (`YYYY-MM-DD`). To correct an entry
afterwards, `update_diary_entry`; to see a day, `get_nutrition_day`.

When you inferred a food, serving, quantity, or nutrient value, leave `confirmed`
out: clients that support it then ask the user before saving. Set `confirmed: true`
only when the user stated or already approved every value.

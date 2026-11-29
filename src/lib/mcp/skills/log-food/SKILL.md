---
name: log-food
description: Use when the user wants food they ate or will eat logged in the Foundry Nutrition Diary.
metadata:
  version: "1.0.0"
---

# Log food

1. `search_foods` for each food. Use its `id`, and pick a `servingIndex` from its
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

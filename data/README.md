# Indian food catalogue

`indian-foods.json` is the canonical, bundled offline catalogue. It contains **581 distinct foods** in **18 categories**, with **1,386 searchable canonical and local names**. It covers North, South, East, West and Northeast Indian recipes, breads, grains, dals, street food, meat, fish, desserts, drinks, dairy, fruit, nuts and accompaniments. Aliases include common romanizations and selected Hindi, Tamil, Telugu, Kannada, Malayalam and Bengali names.

Each JSON object exactly matches `public.indian_foods`:

```ts
{
  id: string; name: string; local_names: string[]; category: string;
  serving_label: string; serving_grams: number;
  calories: number; protein_g: number; carbs_g: number;
  fat_g: number; fiber_g: number;
}
```

Nutrition is per **one labelled, prepared, edible serving**, not uniformly per 100 g. For example, Roti is one 35 g roti, Dal Tadka is one 150 g katori, Dosa is one 90 g dosa, and Chicken Biryani is one 350 g plate. The serving mass is the reference used when the app scales portions. A household katori or plate has no single universal size; the attached mass makes this assumption explicit. Drink labels state millilitres; the mass approximates 1 g/ml for portion scaling.

These are **independently curated recipe estimates**, not laboratory measurements, restaurant nutrition declarations, or an extraction of a licensed composition dataset. Protein, total carbohydrate, fat and fibre are manually assigned plausible serving-level estimates based on typical ingredients, preparation and water content. Calories are rounded from `4 × protein + 4 × carbohydrate + 9 × fat`; this is an internal consistency check, not evidence of analytical precision. Total carbohydrate includes fibre, so the simple energy approximation can overstate energy in fibre-rich foods. Added oil, ghee, sugar, coconut, cream, frying, recipe yield, and portion size can change actual nutrition substantially.

The catalogue deliberately distinguishes meaningful recipes (for example plain dosa versus masala dosa) and preparations (for example fresh paneer versus low fat paneer). It does not inflate the count using differently sized servings of the same recipe. IDs derive from canonical names and stay stable for logging and history ranking. Local names are search aliases; some aliases are shared across related dishes and therefore should not be treated as globally unique identifiers.

Primary background references, verified reachable on December 13, 2026:

- ICMR–National Institute of Nutrition, *Indian Food Composition Tables 2017*: <https://www.nin.res.in/ebooks/IFCT2017.pdf>. Reference for the distinction between ingredient composition and prepared recipe estimates. No table values or licensed dataset were copied.
- ICMR–National Institute of Nutrition, *Dietary Guidelines for Indians 2024*: <https://www.nin.res.in/dietaryguidelines/>; current PDF: <https://www.nin.res.in/dietaryguidelines/pdfjs/locale/DGI_2024.pdf>. Background on Indian food groups and household diets. The document is not the source of per-dish nutrition values.

For production nutrition claims, replace or independently review estimates using verified recipe weights, cooked yield and licensed analytical ingredient data. Prefer a packaged product label for barcode items. Users can adjust servings or use Quick Add for their recipe.

## Generate and validate the SQL seed

```sh
node scripts/build-indian-foods.mjs
node scripts/build-indian-foods.mjs --check
```

The generator rejects missing fields, duplicate names/IDs, invalid aliases, negative/nonfinite values, impossible macronutrient mass, fibre greater than total carbohydrate, implausible energy density, and calories inconsistent with the macro approximation. It checks at least 525 entries and produces deterministic SQL. `--check` also fails if JSON and SQL differ.

Apply `supabase/schema.sql` first, then `supabase/indian_foods_seed.sql`, using an administrator database connection. The seed is transactional and re-runnable: known IDs are updated with `ON CONFLICT`, while additional administrator-owned rows are preserved. It creates name/category/alias indexes and a read-only RLS policy for `anon` and `authenticated`; the app receives no food catalogue write grant. The service role/database owner manages catalogue revisions.

The existing profile, food-log and weight-log ownership policies remain defined in `supabase/schema.sql`. Catalogue SQL does not modify those tables.

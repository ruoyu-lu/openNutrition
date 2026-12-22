# Food names in other languages

USDA FoodData Central publishes its foods in English only, and the Swiss Food Composition Database
mainly in German. The files here give those foods names in other languages, so the catalogue reads in
the person's language and can be searched in it. The originals stay in the database (the food sheet
shows the source and its name) and are still searchable.

| File | What |
| --- | --- |
| `zh-Hans.tsv` | `source`, `sourceId`, `name` (the source's own name; empty for Swiss foods), Simplified Chinese name |
| `portions.zh-Hans.tsv` | a portion label as USDA writes it after its number (`cup, chopped`), its Chinese |

- Imports (`npm run import:usda`, `import:swiss`, `db:seed`) add the names as they write the foods.
- `npm run import:names` adds them to foods that are already in a database (idempotent, touches only
  names, portion labels and search text).
- A USDA food is found by its id first and then by its exact English name, because a new FNDDS release
  gives the same food a new id. Swiss foods are found by id only.
- Lines starting with `#` are comments.

## How the Chinese names are written

Translated for this project (not an official translation), checked by hand for common foods.

- The food first, then what kind, how it is prepared and its state, separated by `，` as USDA separates
  them with commas: `Chicken, breast, boneless, skinless, raw` is `鸡胸肉，去骨去皮，生`.
- The names people in mainland China use: 三文鱼, 西兰花, 牛油果, 猕猴桃, 土豆, 红薯, 番茄, 酸奶, 奶酪.
  USDA's grouping words (`Fish,`, `Nuts,`, `Beverages,`) are dropped when the Chinese name already says it.
- Everything that tells two records apart stays: fat percentages (`2% 乳脂`), cuts and grades, brands
  and dish names (kept in the original, with the Chinese for what it is, when there is no common
  Chinese name: `Flor de Mayo 豆`), `with salt` / `without salt` (`加盐` / `不加盐`).
- FNDDS's `NFS` (not further specified) is left out; `NS as to …` is `（未注明…）`.
- States: `raw` 生, `cooked` 熟, `boiled` 水煮, `steamed` 清蒸, `baked` 烘烤, `roasted` 烤, `grilled` 炙烤,
  `fried` 油炸, `pan-fried` 煎, `stir-fried` 炒, `braised` 炖, `canned` 罐装, `frozen` 冷冻, `dried` 干.

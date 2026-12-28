# Menus and menu import

A menu is data. Thela Coffee is the default demo menu. The product works with any menu that follows the Thela format.

## Import any menu

The CLI and `/api/menus/import` share the same pipeline. The website keeps its focus on the coffee counter and no longer shows an import dialog.

| Input | How it is read |
| --- | --- |
| Pasted text | Sent to the AI menu drafter |
| `.txt`, `.md`, `.csv` | Sent as text to the AI menu drafter |
| `.pdf` | Text is extracted with `unpdf`, then sent to the AI menu drafter. A PDF with no selectable text asks for page images instead. |
| `.png`, `.jpg`, `.webp` | Sent as image parts to a vision-capable LLM |
| Thela `.json` | Validated with `parseMenu`. No AI call. |

AI import needs an OpenAI-compatible chat completions endpoint:

```bash
LLM_API_KEY=...
LLM_BASE_URL=https://openrouter.ai/api/v1
LLM_MODEL=...
```

Use a model that is good at JSON and, for photos, accepts images. Free models work for a demo but vary in accuracy and rate limits. A paid model is a better fit for real menus.

### Through the API

`POST /api/menus/import` accepts multipart form data: `text` or `file`, plus optional `name`, `currency`, `outlet`, `sourceUrl`, and `notes`. It validates the menu, saves it, and returns the menu, the updated menu list, attempts, persistence, and token usage. Notes can say things such as "prices include tax" or "sizes are Half and Full".

Imported menus save to `data/menus` when the server can write to disk. On read-only hosts, the menu stays in memory for the life of the server process. Set `MENU_DIR` to choose another writable directory. Re-importing the same id adds a suffix, so existing menus are not overwritten. A new session can request an imported menu with `POST /api/session` and `{ "menuId": "<id>" }`.

### With the CLI

```bash
# Any PDF, photo, text, or Markdown menu
npm run import-menu -- --file menu.pdf --name "Cafe Tara" --id cafe-tara \
  --outlet Indiranagar --url https://example.com/menu --currency INR

# Pasted text
npm run import-menu -- --text "Masala Chai Rs 120, Sweet Lassi Rs 90"

# A Thela JSON menu needs no AI key
npm run import-menu -- --file my-menu.json

# Write to another directory, or replace an existing file
npm run import-menu -- --file menu.png --out data/menus --force
```

Run `npm run import-menu -- --help` for every option. Then start the demo with `MENU_ID=<id> npm run dev`, or pick the menu in the header selector.

### What the AI reads

The drafter returns a menu draft. Core then builds the final menu:

- **Items:** name, category, optional short description, base price, availability.
- **Variants:** required single-choice options such as Half / Full or Small / Large. Prices are absolute in the draft. `buildMenuFromDraft` stores the default variant price as the item price and turns the other prices into deltas.
- **Add-ons:** optional extras with absolute prices and a group maximum. A group default maximum is 1. A maximum above the number of options is clamped.
- **Ids:** lowercase ASCII slugs. Duplicate names get a numeric suffix.
- **Aliases:** derived from names by dropping bracketed text such as `(bestseller)` or `[300 Ml]`, pack sizes, and `Spl` to `Special`. These help spoken orders match.
- **Prices:** integer minor units. For INR, ₹259 becomes `25900`.

If the draft fails validation, the reason goes back to the model once. Examples are a missing price, a negative value, or a duplicate variant name. If the second draft also fails, the import returns a clear error and does not save anything.

### Limits of AI import

- Do not guess prices. The drafter prompt tells the model to leave out an item with an unreadable price. Always review an imported menu in the drawer before service.
- Scanned PDFs without selectable text need page images.
- Web URLs are not fetched by the demo. Paste the text or upload a file instead.
- The current draft shape covers single-select variants and optional add-on groups. Required multi-select groups are not drafted yet.
- Free models can miss a simple item or a variant. Use a stronger model for production menus, and check the item count after import.

## Thela menu format

```json
{
  "id": "cafe-tara",
  "name": "Cafe Tara",
  "currency": "INR",
  "source": {
    "provider": "AI menu import",
    "url": "https://example.com/menu",
    "outlet": "Indiranagar",
    "fetchedAt": "2026-12-16",
    "note": "Prices change."
  },
  "items": [
    {
      "id": "paneer-tikka",
      "name": "Paneer Tikka",
      "category": "Starters",
      "description": "Charred cottage cheese with peppers.",
      "aliases": ["paneer"],
      "priceMinor": 25000,
      "available": true,
      "optionGroupIds": ["paneer-tikka--size"]
    }
  ],
  "optionGroups": [
    {
      "id": "paneer-tikka--size",
      "name": "Size",
      "min": 1,
      "max": 1,
      "defaultOptionId": "paneer-tikka--size--half",
      "options": [
        { "id": "paneer-tikka--size--half", "name": "Half", "priceDeltaMinor": 0, "available": true },
        { "id": "paneer-tikka--size--full", "name": "Full", "priceDeltaMinor": 20000, "available": true }
      ]
    }
  ]
}
```

Field notes:

- `Menu`: `id`, `name`, `currency` (three-letter code), `items`, `optionGroups`, optional `source`.
- `MenuSource`: `provider`, optional `url`, optional `outlet`, `fetchedAt`, optional `note`.
- `MenuItem`: `id`, `name`, `category`, optional `description`, optional `aliases`, `priceMinor`, optional `available`, `optionGroupIds`.
- `OptionGroup`: `id`, `name`, `min`, `max`, optional `defaultOptionId`, `options`. `defaultOptionId` is allowed only when `max` is 1.
- `MenuOption`: `id`, `name`, optional `aliases`, `priceDeltaMinor`, optional `available`.

Prices are integers in minor units. `priceDeltaMinor` can be negative, for example Small is −3000 paise (−₹30). One option group can be shared by many items. Per-item customisations use one group per item and keep the item id in the group id. Option ids are unique across the whole menu. `parseMenu` checks all of these rules.

## Default demo menu: Thela Coffee

`examples/menus/thela-coffee.json` is the fictional coffee counter used by the website and `/kiosk`. It has 5 drinks, 11 option groups, and 27 options.

| Drink | Base | Option groups |
| --- | --- | --- |
| Espresso | ₹160 | Style (Doppio or Ristretto), Extras (Extra Shot +₹50) |
| Flat White | ₹260 | Size (8 or 12 oz +₹60), Milk (Whole, Oat +₹50, Skim), Sugar (No, Light, Regular), Extras (Extra Shot +₹50, Vanilla +₹40, Cinnamon +₹20) |
| Cappuccino | ₹240 | The same hot size, milk, sugar, and extras groups |
| Caffè Mocha | ₹290 | Hot size, milk, Chocolate (Dark or White +₹20), sugar |
| Cold Brew | ₹270 | Size (300 or 450 ml +₹80), Ice (Regular, Less, No), Milk (No, Whole +₹30, Oat +₹50), sugar, Extras (Cold Foam +₹60, Extra Shot +₹50, Vanilla +₹40) |

Option ids are unique across the menu. Shared groups reuse one set of option ids. Single-select groups default to one option, so a plain `Flat White` means 8 oz, whole milk, and no sugar. Item and option aliases cover natural phrasing such as `large cappuccino`, `oat`, `less ice`, `no ice`, `no sugar`, `white chocolate`, and `short shot`.

The local parser treats an option phrase that starts with `no` as a choice when the current item or draft line has that option. `cold brew with no ice` selects No Ice. `flat white with regular sugar, make it no sugar` changes the line back to No Sugar. An explicit remove verb stays a removal, so `without oat milk` and `remove the flat white` keep their old meaning. Evals for this menu live in `packages/evals/utterances/thela-coffee.json`.

## Test seed menu: Sadak Chaap

`examples/menus/sadak-chaap.json` is test seed data from the Swiggy page for the Sadak Chaap outlet in Powai, Mumbai. It stays in the repository for parser and eval coverage. It is not the website default.

- Source: `https://www.swiggy.com/city/mumbai/sadak-chaap-powai-rest444878` (restaurant id 444878)
- Fetched: 2026-12-15
- Contents: 220 items in 15 categories, 377 option groups, and 1083 options

How the Swiggy data maps:

- 34 items have a required single-select variant group, `Quantity` or `Portion`. The item price is the default variant price. Other choices are price deltas. Afghani Chaap (bestseller) is ₹259 for Half (6pcs), and Full (12pcs) adds ₹200.
- 122 items have add-on groups. Each group keeps its Swiggy name, choices, prices, and maximum count. All add-on groups are optional.
- Free add-on choices have a price delta of 0.
- 5 Meal For One items are sold out on Swiggy. They stay in the file with `"available": false`.
- Swiggy lists one biryani under "Recommended" and again under "Biryani, Rice & Pulav". The seed file keeps it once, under the real category.
- Group ids and option ids include the item id, so every option id is unique across the menu.
- Item aliases drop bracketed text such as "(bestseller)" and extend "Spl" to "Special". Option aliases drop quantities such as "(6pcs)" or "[300 Ml]". Then "full", "half", and "sweet lassi" match in speech.

Swiggy prices and availability change. This file is a snapshot for testing, not a live price feed.

## Sample menu: Mocha House

`examples/menus/mocha-house.json` is a small fictional cafe menu with 10 items. It covers sizes, milk choices, extra shots, and a simple item with no options. Evals use it alongside Thela Coffee and the Sadak Chaap seed menu.

# Retirement planner

A personal retirement planner. It asks about your household, then projects your savings year by year to the end of the plan and says whether the money lasts.

This repository is public. Keep real plans, backups and credentials out of it.

## Run it

```sh
npm install
npm run dev      # open the address it prints
npm test
npm run build    # dist/index.html, one self-contained file
```

Run locally, a plan is saved in your browser. Opened as a claude.ai page, it is saved in that person's private storage.

## How it is put together

| Folder | What it does |
| --- | --- |
| `src/engine` | The projection. Plain functions with no screens or storage: `project(plan)` returns one row per year. |
| `src/data` | What a household has answered (`profile.ts`) and where that is kept (`store.ts`). Every read and write names a household. |
| `src/ui` | Setup questions, plan editor, chart and table. |
| `tests` | Cases worked by hand, plus checks that every dollar is accounted for each year. |

Places to extend:

- **Scenarios:** change a copy of `PlanInputs` and call `project` again. `items` takes any extra income or cost, such as a car.
- **Roth conversions:** a conversion is a withdrawal from a traditional account, so it belongs in `settle` in `project.ts`, where tax is worked out.
- **Account syncing:** a plan can hold any number of accounts. A sync needs a server and would update `balance` and `costBasis`.
- **More customers:** implement `ProfileStore` against a server database.

## Figures

2027 federal figures and their sources are in `src/engine/taxYear2027.ts`; Social Security and required-distribution rules are in `src/engine/retirementRules.ts`. Replace the 2027 file when new figures are published. The app lists its simplifications under "How this is worked out".

Results are estimates, not financial or tax advice.

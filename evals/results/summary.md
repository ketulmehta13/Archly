# DraftDB AI eval summary

## Tuning set

`evals/cases.json`, used while improving the prompt. A case passes when every expectation is met.

| Metric | Mock |
| --- | --- |
| Model | `mock-rules-v1` |
| Date | 2026-12-10 |
| Cases | 35 |
| Op validity, first attempt | 60% |
| Op validity, after retries | 60% |
| Accuracy (all expectations met) | 42.9% |
| Expectation accuracy | 66.4% |
| Avg attempts | 1 |
| Avg latency | 0.0 s |
| Tokens in / out | 0 / 0 |
| Estimated cost | $0 |

### By category

| Category | Mock |
| --- | --- |
| add-columns | 42.9% (3/7) |
| new-tables | 33.3% (2/6) |
| one-to-many | 50% (2/4) |
| many-to-many | 33.3% (1/3) |
| renames | 66.7% (2/3) |
| drops | 75% (3/4) |
| indexes | 0% (0/2) |
| enums | 0% (0/2) |
| scoped | 0% (0/2) |
| schema-wide | 100% (2/2) |

## Held-out set

`evals/heldout.json`, never used while tuning; it checks that prompt changes generalise.

| Metric | Mock |
| --- | --- |
| Model | `mock-rules-v1` |
| Date | 2026-12-10 |
| Cases | 10 |
| Op validity, first attempt | 0% |
| Op validity, after retries | 0% |
| Accuracy (all expectations met) | 0% |
| Expectation accuracy | 33.3% |
| Avg attempts | 1 |
| Avg latency | 0.0 s |
| Tokens in / out | 0 / 0 |
| Estimated cost | $0 |

### By category

| Category | Mock |
| --- | --- |
| add-columns | 0% (0/1) |
| new-tables | 0% (0/1) |
| one-to-many | 0% (0/1) |
| many-to-many | 0% (0/1) |
| renames | 0% (0/1) |
| drops | 0% (0/1) |
| indexes | 0% (0/1) |
| enums | 0% (0/1) |
| scoped | 0% (0/1) |
| schema-wide | 0% (0/1) |

Cost is an estimate from reported token counts and the list prices in `evals/pricing.json`; free-tier usage is not billed.

# DraftDB AI eval summary

## Tuning set

`evals/cases.json`, used while improving the prompt. A case passes when every expectation is met.

| Metric | Mock | Gemini |
| --- | --- | --- |
| Model | `mock-rules-v1` | `gemini-3.5-flash-lite` |
| Date | 2026-12-10 | 2026-12-10 |
| Cases | 35 | 35 |
| Op validity, first attempt | 60% | 100% |
| Op validity, after retries | 60% | 100% |
| Accuracy (all expectations met) | 42.9% | 100% |
| Expectation accuracy | 66.4% | 100% |
| Avg attempts | 1 | 1 |
| Avg latency | 0.0 s | 1.0 s |
| Tokens in / out | 0 / 0 | 77,519 / 7,561 |
| Estimated cost | $0 | $0.04 |

### By category

| Category | Mock | Gemini |
| --- | --- | --- |
| add-columns | 42.9% (3/7) | 100% (7/7) |
| new-tables | 33.3% (2/6) | 100% (6/6) |
| one-to-many | 50% (2/4) | 100% (4/4) |
| many-to-many | 33.3% (1/3) | 100% (3/3) |
| renames | 66.7% (2/3) | 100% (3/3) |
| drops | 75% (3/4) | 100% (4/4) |
| indexes | 0% (0/2) | 100% (2/2) |
| enums | 0% (0/2) | 100% (2/2) |
| scoped | 0% (0/2) | 100% (2/2) |
| schema-wide | 100% (2/2) | 100% (2/2) |

## Held-out set

`evals/heldout.json`, never used while tuning; it checks that prompt changes generalise.

| Metric | Mock | Gemini |
| --- | --- | --- |
| Model | `mock-rules-v1` | `gemini-3.5-flash-lite` |
| Date | 2026-12-10 | 2026-12-10 |
| Cases | 10 | 10 |
| Op validity, first attempt | 0% | 100% |
| Op validity, after retries | 0% | 100% |
| Accuracy (all expectations met) | 0% | 100% |
| Expectation accuracy | 33.3% | 100% |
| Avg attempts | 1 | 1 |
| Avg latency | 0.0 s | 1.2 s |
| Tokens in / out | 0 / 0 | 26,160 / 2,181 |
| Estimated cost | $0 | $0.01 |

### By category

| Category | Mock | Gemini |
| --- | --- | --- |
| add-columns | 0% (0/1) | 100% (1/1) |
| new-tables | 0% (0/1) | 100% (1/1) |
| one-to-many | 0% (0/1) | 100% (1/1) |
| many-to-many | 0% (0/1) | 100% (1/1) |
| renames | 0% (0/1) | 100% (1/1) |
| drops | 0% (0/1) | 100% (1/1) |
| indexes | 0% (0/1) | 100% (1/1) |
| enums | 0% (0/1) | 100% (1/1) |
| scoped | 0% (0/1) | 100% (1/1) |
| schema-wide | 0% (0/1) | 100% (1/1) |

Cost is an estimate from reported token counts and the list prices in `evals/pricing.json`; free-tier usage is not billed.

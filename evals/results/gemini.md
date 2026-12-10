# DraftDB eval: gemini (gemini-3.5-flash-lite)

| Metric | Value |
| --- | --- |
| Date | 2026-12-10 |
| Set | tune |
| Cases | 35 |
| Op validity (after retries) | 100% |
| Op validity (first attempt) | 94.3% |
| Accuracy (all expectations met) | 97.1% |
| Expectation accuracy | 97.3% |
| Avg attempts | 1.06 |
| Avg latency | 1057 ms |
| Tokens (in / out / cached) | 79497 / 6996 / 0 |
| Estimated cost | $0.04 |

| Category | Gemini |
| --- | --- |
| add-columns | 100% (7/7) |
| new-tables | 100% (6/6) |
| one-to-many | 100% (4/4) |
| many-to-many | 100% (3/3) |
| renames | 100% (3/3) |
| drops | 100% (4/4) |
| indexes | 100% (2/2) |
| enums | 100% (2/2) |
| scoped | 100% (2/2) |
| schema-wide | 50% (1/2) |

| Case | Category | Valid | Pass | Failed checks |
| --- | --- | --- | --- | --- |
| starter-add-columns | add-columns | yes | yes |  |
| starter-reviews-table | new-tables | yes | yes |  |
| starter-has-many | one-to-many | yes | yes |  |
| starter-rename-table | renames | yes | yes |  |
| starter-drop-table | drops | yes | yes |  |
| starter-timestamps | schema-wide | yes | no | column users.updated_at:timestamp, column products.updated_at:timestamp, column orders.updated_at:timestamp |
| starter-soft-delete | schema-wide | yes | yes |  |
| starter-many-to-many | many-to-many | yes | yes |  |
| starter-index | indexes | yes | yes |  |
| starter-coupons | new-tables | yes | yes |  |
| starter-enum-column | enums | yes | yes |  |
| starter-focus-users | scoped | yes | yes |  |
| starter-focus-orders | scoped | yes | yes |  |
| empty-blog | new-tables | yes | yes |  |
| empty-todo | new-tables | yes | yes |  |
| empty-events | new-tables | yes | yes |  |
| blog-likes | many-to-many | yes | yes |  |
| blog-rename-column | renames | yes | yes |  |
| blog-drop-column | drops | yes | yes |  |
| blog-enum-value | enums | yes | yes |  |
| blog-view-count | add-columns | yes | yes |  |
| saas-feature-flags | one-to-many | yes | yes |  |
| saas-api-key-creator | one-to-many | yes | yes |  |
| saas-trial | add-columns | yes | yes |  |
| saas-drop-invitations | drops | yes | yes |  |
| ecommerce-wishlist | many-to-many | yes | yes |  |
| ecommerce-weight | add-columns | yes | yes |  |
| ecommerce-unique-index | indexes | yes | yes |  |
| ecommerce-drop-reviews | drops | yes | yes |  |
| crm-linkedin | add-columns | yes | yes |  |
| crm-lost-reason | add-columns | yes | yes |  |
| crm-pipelines | one-to-many | yes | yes |  |
| booking-reviews | new-tables | yes | yes |  |
| booking-rename-staff | renames | yes | yes |  |
| booking-cancelled-at | add-columns | yes | yes |  |

## Rejected attempts

Validation feedback sent back to the model before it retried.

- **empty-events**
  1. - ops[0].columns[0].type [INVALID_SHAPE] Invalid input - ops[0].columns[0] [INVALID_SHAPE] Unrecognized key: "kind" - ops[0].columns[1].type [INVALID_SHAPE] Invalid input - ops[0].columns[1] [INVALID_SHAPE] Unrecognized key: "kind" - ops[0].columns[2].type [INVALID_SHAPE] Invalid input - ops[0].columns[2] [INVALID_SHAPE] Unrecognized key: "kind" - ops[0].columns[3].type [INVALID_SHAPE] Invalid input - ops[0].columns[3] [INVALID_SHAPE] Unrecognized key: "kind" - ops[0].columns[4].type [INVALID_SHAPE] Invalid input - ops[0].columns[4] [INVALID_SHAPE] Unrecognized key: "kind" - ops[0].columns[5].
- **ecommerce-wishlist**
  1. - ops[0].from [INVALID_SHAPE] Invalid input: expected object, received undefined - ops[0].to [INVALID_SHAPE] Invalid input: expected object, received undefined

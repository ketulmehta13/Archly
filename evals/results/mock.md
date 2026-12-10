# DraftDB eval: mock (mock-rules-v1)

| Metric | Value |
| --- | --- |
| Date | 2026-12-10 |
| Set | tune |
| Cases | 35 |
| Op validity (after retries) | 60% |
| Op validity (first attempt) | 60% |
| Accuracy (all expectations met) | 42.9% |
| Expectation accuracy | 66.4% |
| Avg attempts | 1 |
| Avg latency | 7 ms |
| Tokens (in / out / cached) | 0 / 0 / 0 |
| Estimated cost | $0 |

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

| Case | Category | Valid | Pass | Failed checks |
| --- | --- | --- | --- | --- |
| starter-add-columns | add-columns | yes | yes |  |
| starter-reviews-table | new-tables | yes | no | relation reviews.*->products, relation reviews.*->users |
| starter-has-many | one-to-many | yes | yes |  |
| starter-rename-table | renames | yes | yes |  |
| starter-drop-table | drops | yes | yes |  |
| starter-timestamps | schema-wide | yes | yes |  |
| starter-soft-delete | schema-wide | yes | yes |  |
| starter-many-to-many | many-to-many | yes | yes |  |
| starter-index | indexes | no | no | No changes proposed |
| starter-coupons | new-tables | yes | no | column coupons.code, index !coupons(code) |
| starter-enum-column | enums | no | no | No changes proposed |
| starter-focus-users | scoped | no | no | No changes proposed |
| starter-focus-orders | scoped | no | no | No changes proposed |
| empty-blog | new-tables | yes | yes |  |
| empty-todo | new-tables | yes | no | table users, table lists, relation lists.*->users, relation todos.*->lists |
| empty-events | new-tables | yes | yes |  |
| blog-likes | many-to-many | no | no | No changes proposed |
| blog-rename-column | renames | no | no | No changes proposed |
| blog-drop-column | drops | yes | yes |  |
| blog-enum-value | enums | no | no | No changes proposed |
| blog-view-count | add-columns | no | no | No changes proposed |
| saas-feature-flags | one-to-many | no | no | No changes proposed |
| saas-api-key-creator | one-to-many | no | no | No changes proposed |
| saas-trial | add-columns | yes | no | column subscriptions.trial_ends_at:timestamp |
| saas-drop-invitations | drops | no | no | No changes proposed |
| ecommerce-wishlist | many-to-many | no | no | No changes proposed |
| ecommerce-weight | add-columns | yes | yes |  |
| ecommerce-unique-index | indexes | no | no | No changes proposed |
| ecommerce-drop-reviews | drops | yes | yes |  |
| crm-linkedin | add-columns | yes | yes |  |
| crm-lost-reason | add-columns | yes | no | column deals.lost_reason |
| crm-pipelines | one-to-many | yes | yes |  |
| booking-reviews | new-tables | no | no | No changes proposed |
| booking-rename-staff | renames | yes | yes |  |
| booking-cancelled-at | add-columns | yes | no | column bookings.cancelled_at:timestamp |

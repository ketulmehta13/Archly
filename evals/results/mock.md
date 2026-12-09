# DraftDB eval: mock (mock-rules-v1)

| Metric | Value |
| --- | --- |
| Cases | 35 |
| Op validity (after retries) | 60% |
| Op validity (first attempt) | 60% |
| Accuracy (all expectations met) | 42.9% |
| Expectation accuracy | 67.3% |
| Avg attempts | 1 |
| Avg latency | 7 ms |
| Tokens (in / out) | 0 / 0 |

| Case | Valid | Pass | Failed checks |
| --- | --- | --- | --- |
| starter-add-columns | yes | yes |  |
| starter-reviews-table | yes | no | relation reviews.*->products, relation reviews.*->users |
| starter-has-many | yes | yes |  |
| starter-rename-table | yes | yes |  |
| starter-drop-table | yes | yes |  |
| starter-timestamps | yes | yes |  |
| starter-soft-delete | yes | yes |  |
| starter-many-to-many | yes | yes |  |
| starter-index | no | no | No changes proposed |
| starter-coupons | yes | no | column coupons.code, index !coupons(code) |
| starter-enum-column | no | no | No changes proposed |
| starter-focus-users | no | no | No changes proposed |
| starter-focus-orders | no | no | No changes proposed |
| empty-blog | yes | yes |  |
| empty-todo | yes | no | table users, table lists, relation lists.*->users, relation todos.*->lists |
| empty-events | yes | yes |  |
| blog-likes | no | no | No changes proposed |
| blog-rename-column | no | no | No changes proposed |
| blog-drop-column | yes | yes |  |
| blog-enum-value | no | no | No changes proposed |
| blog-view-count | no | no | No changes proposed |
| saas-feature-flags | no | no | No changes proposed |
| saas-api-key-creator | no | no | No changes proposed |
| saas-trial | yes | no | column subscriptions.trial_ends_at:timestamp |
| saas-drop-invitations | no | no | No changes proposed |
| ecommerce-wishlist | no | no | No changes proposed |
| ecommerce-weight | yes | yes |  |
| ecommerce-unique-index | no | no | No changes proposed |
| ecommerce-drop-reviews | yes | yes |  |
| crm-linkedin | yes | yes |  |
| crm-lost-reason | yes | no | column deals.lost_reason |
| crm-pipelines | yes | yes |  |
| booking-reviews | no | no | No changes proposed |
| booking-rename-staff | yes | yes |  |
| booking-cancelled-at | yes | no | column bookings.cancelled_at:timestamp |

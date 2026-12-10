# DraftDB eval: gemini (gemini-3.5-flash-lite)

| Metric | Value |
| --- | --- |
| Date | 2026-12-10 |
| Set | heldout |
| Cases | 10 |
| Op validity (after retries) | 100% |
| Op validity (first attempt) | 100% |
| Accuracy (all expectations met) | 100% |
| Expectation accuracy | 100% |
| Avg attempts | 1 |
| Avg latency | 1158 ms |
| Tokens (in / out / cached) | 26160 / 2181 / 0 |
| Estimated cost | $0.01 |

| Category | Gemini |
| --- | --- |
| add-columns | 100% (1/1) |
| new-tables | 100% (1/1) |
| one-to-many | 100% (1/1) |
| many-to-many | 100% (1/1) |
| renames | 100% (1/1) |
| drops | 100% (1/1) |
| indexes | 100% (1/1) |
| enums | 100% (1/1) |
| scoped | 100% (1/1) |
| schema-wide | 100% (1/1) |

| Case | Category | Valid | Pass | Failed checks |
| --- | --- | --- | --- | --- |
| heldout-ecommerce-gift-message | add-columns | yes | yes |  |
| heldout-blog-series | new-tables | yes | yes |  |
| heldout-booking-location-manager | one-to-many | yes | yes |  |
| heldout-crm-deal-contacts | many-to-many | yes | yes |  |
| heldout-saas-rename-seat-limit | renames | yes | yes |  |
| heldout-ecommerce-drop-description | drops | yes | yes |  |
| heldout-booking-unique-slot | indexes | yes | yes |  |
| heldout-crm-remove-stage | enums | yes | yes |  |
| heldout-booking-focus-dob | scoped | yes | yes |  |
| heldout-booking-updated-at | schema-wide | yes | yes |  |

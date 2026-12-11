# Module agents eval: mock (mock-rules-v1)

2026-12-11 · 67 cases · accuracy 76.1%

| Module | Cases | Passed | Accuracy | Valid drafts | Expectations met |
| --- | ---: | ---: | ---: | ---: | ---: |
| requirements | 17 | 14 | 82.4% | 100% | 88.4% |
| backend | 16 | 10 | 62.5% | 75% | 74.3% |
| frontend | 16 | 11 | 68.8% | 100% | 79.3% |
| design | 18 | 16 | 88.9% | 100% | 93.3% |

| Case | Result | Attempts | Missed |
| --- | --- | ---: | --- |
| req-idea-shop | pass | 1 |  |
| req-idea-blog-named | pass | 1 |  |
| req-idea-salon | pass | 1 |  |
| req-idea-kanban | pass | 1 |  |
| req-idea-courses | pass | 1 |  |
| req-add-feature | pass | 1 |  |
| req-add-later-features | pass | 1 |  |
| req-add-role | pass | 1 |  |
| req-remove-feature | pass | 1 |  |
| req-remove-role | pass | 1 |  |
| req-mark-later | pass | 1 |  |
| req-rename-app | pass | 1 |  |
| req-stories-missing | pass | 1 |  |
| req-performance-note | miss | 1 | op addNote, note performance |
| req-accessibility-note | miss | 1 | op addNote, note accessibility |
| req-question | miss | 1 | no ops proposed |
| req-out-of-scope | pass | 1 |  |
| be-generate-all | pass | 1 |  |
| be-crud-products | pass | 1 |  |
| be-auth-jwt | pass | 1 |  |
| be-auth-oauth-github | pass | 1 |  |
| be-stack-express | pass | 1 |  |
| be-stack-django | pass | 1 |  |
| be-perm-admin-delete | pass | 1 |  |
| be-perm-customer-orders | fail | 1 | No changes proposed |
| be-job-nightly-carts | pass | 1 |  |
| be-job-weekly-report | pass | 1 |  |
| be-env-stripe | pass | 1 |  |
| be-refund-endpoint | fail | 1 | No changes proposed |
| be-remove-endpoint | fail | 1 | No changes proposed |
| be-search-endpoint | fail | 1 | No changes proposed |
| be-question | miss | 1 | no ops proposed |
| be-out-of-scope | miss | 1 | no ops proposed |
| fe-generate-pages | pass | 1 |  |
| fe-framework-vite | pass | 1 |  |
| fe-framework-back-to-next | miss | 1 | framework next-app |
| fe-add-checkout | pass | 1 |  |
| fe-admin-dashboard | pass | 1 |  |
| fe-cart-page | pass | 1 |  |
| fe-about-contact | miss | 1 | page Contact |
| fe-auth-pages | miss | 1 | page Sign in/Login/Log in, page Sign up/Register/Create account |
| fe-order-confirmation | pass | 1 |  |
| fe-profile-customer | pass | 1 |  |
| fe-not-found | pass | 1 |  |
| fe-remove-page | pass | 1 |  |
| fe-menu | pass | 1 |  |
| fe-link | pass | 1 |  |
| fe-question | miss | 1 | no ops proposed |
| fe-out-of-scope | miss | 1 | no ops proposed |
| ds-health | pass | 1 |  |
| ds-fintech | pass | 1 |  |
| ds-playful | pass | 1 |  |
| ds-dark-dev | pass | 1 |  |
| ds-primary-green | pass | 1 |  |
| ds-brand-purple | pass | 1 |  |
| ds-primary-hex | pass | 1 |  |
| ds-accent-orange | pass | 1 |  |
| ds-serif-headings | pass | 1 |  |
| ds-inter-everywhere | pass | 1 |  |
| ds-poppins-headings | pass | 1 |  |
| ds-rounded | pass | 1 |  |
| ds-sharp | pass | 1 |  |
| ds-compact | pass | 1 |  |
| ds-spacious | pass | 1 |  |
| ds-fix-contrast | pass | 1 |  |
| ds-question | miss | 1 | no ops proposed |
| ds-out-of-scope | miss | 1 | no ops proposed |

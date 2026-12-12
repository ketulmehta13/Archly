# Cleanup report

Branch `cleanup` (from `main` at `54b9657`). Found with `npx knip` (5.x, no config: its Next.js, Vitest, ESLint and Playwright plugins supply the entry points) plus manual searches for things knip can't see: files loaded by path, CSS classes and tokens, env vars, scripts, feature flags, assets and noise.

**remove** = clearly unused, removed. **unexport** = used inside its own file only: the `export` keyword is dropped, the code stays. **check** = kept, needs your decision.

## 1. Unused files

| File | Action | Why |
| --- | --- | --- |
| `src/core/index.ts` | **remove** | Barrel file ("public surface of the core") that nothing imports; every caller imports the modules directly |
| `src/mcp/cli.ts` | **check** (kept) | knip false positive: it is the MCP server entry, loaded by path in `packages/mcp/build.mjs` (`npm run mcp:build`) |

Every component, store, hook and lib helper has at least one importer; every page and API route is a Next.js entry.

## 2. Unused exports and types

Counted per name (knip lists 64 lines of exports and 32 of types; several names per line).

| File | Name | Kind | Action | Why |
| --- | --- | --- | --- | --- |
| `src/components/account/settings.tsx` | `SETTINGS_TABS` | value | **unexport** | used only inside its own file |
| `src/components/admin/console.tsx` | `ADMIN_SECTIONS` | value | **check** (kept exported) | only used to derive an exported type (`typeof ADMIN_SECTIONS[number]`); unexporting fails the no-unused-vars lint rule |
| `src/components/comments/comment-ui.tsx` | `targetLabel` | value | **unexport** | used only inside its own file |
| `src/components/comments/comment-ui.tsx` | `CommentItem` | value | **unexport** | used only inside its own file |
| `src/components/editor/chat/ai-command-bar.tsx` | `usePendingDraft` | value | **unexport** | used only inside its own file |
| `src/components/editor/chat/ask-panel.tsx` | `useAsk` | value | **unexport** | used only inside its own file |
| `src/components/editor/code/has-code.ts` | `MODULES_WITH_CODE` | value | **unexport** | used only inside its own file |
| `src/components/editor/code/module-code-panel.tsx` | `MODULE_CODE` | value | **unexport** | used only inside its own file |
| `src/components/editor/comments/comments-panel.tsx` | `useComments` | value | **unexport** | used only inside its own file |
| `src/components/editor/modules/doc-parts.tsx` | `SkeletonList` | value | **unexport** | used only inside its own file |
| `src/components/editor/modules/doc-parts.tsx` | `RemoveRow` | value | **remove** | not used anywhere |
| `src/components/editor/modules/requirements-view.tsx` | `databaseRequest` | value | **unexport** | used only inside its own file |
| `src/components/editor/review/draft-bar.tsx` | `ToneCounts` | value | **unexport** | used only inside its own file |
| `src/core/codegen/sql.ts` | `pgComments` | value | **unexport** | used only inside its own file |
| `src/core/import/index.ts` | `parseSql` | value | **unexport** | used only inside its own file |
| `src/core/import/index.ts` | `parsePrisma` | value | **unexport** | used only inside its own file |
| `src/core/modules/backend/crud.ts` | `resourcePath` | value | **unexport** | used only inside its own file |
| `src/core/modules/backend/crud.ts` | `crudActionOf` | value | **remove** | not used anywhere |
| `src/core/modules/backend/openapi.ts` | `openApiPath` | value | **unexport** | used only inside its own file |
| `src/core/modules/backend/prompt.ts` | `backendToText` | value | **unexport** | used only inside its own file |
| `src/core/modules/backend/schema.ts` | `fieldSchema` | value | **unexport** | used only inside its own file |
| `src/core/modules/backend/schema.ts` | `endpointSchema` | value | **unexport** | used only inside its own file |
| `src/core/modules/backend/schema.ts` | `permissionSchema` | value | **unexport** | used only inside its own file |
| `src/core/modules/backend/schema.ts` | `jobSchema` | value | **unexport** | used only inside its own file |
| `src/core/modules/backend/schema.ts` | `envVarSchema` | value | **unexport** | used only inside its own file |
| `src/core/modules/database/ops.ts` | `tagTableOp` | value | **unexport** | used only inside its own file |
| `src/core/modules/database/ops.ts` | `reindex` | value | **unexport** | used only inside its own file |
| `src/core/modules/database/ops.ts` | `pruneTags` | value | **unexport** | used only inside its own file |
| `src/core/modules/design/color.ts` | `hexToRgb` | value | **unexport** | used only inside its own file |
| `src/core/modules/design/color.ts` | `rgbToHex` | value | **unexport** | used only inside its own file |
| `src/core/modules/design/color.ts` | `luminance` | value | **unexport** | used only inside its own file |
| `src/core/modules/design/contrast.ts` | `fixContrastTokens` | value | **unexport** | used only inside its own file |
| `src/core/modules/design/prompt.ts` | `designToText` | value | **unexport** | used only inside its own file |
| `src/core/modules/design/schema.ts` | `colorTokensSchema` | value | **unexport** | used only inside its own file |
| `src/core/modules/design/schema.ts` | `typographySchema` | value | **unexport** | used only inside its own file |
| `src/core/modules/frontend/generate.ts` | `pagesFromEndpoints` | value | **unexport** | used only inside its own file |
| `src/core/modules/frontend/generate.ts` | `pagesFromFeatures` | value | **unexport** | used only inside its own file |
| `src/core/modules/frontend/ops.ts` | `findPage` | value | **unexport** | used only inside its own file |
| `src/core/modules/frontend/prompt.ts` | `frontendToText` | value | **unexport** | used only inside its own file |
| `src/core/modules/frontend/schema.ts` | `componentSchema` | value | **unexport** | used only inside its own file |
| `src/core/modules/frontend/schema.ts` | `dataNeedSchema` | value | **unexport** | used only inside its own file |
| `src/core/modules/frontend/schema.ts` | `pageSchema` | value | **unexport** | used only inside its own file |
| `src/core/modules/frontend/schema.ts` | `layoutSchema` | value | **unexport** | used only inside its own file |
| `src/core/modules/frontend/schema.ts` | `navLinkSchema` | value | **unexport** | used only inside its own file |
| `src/core/modules/requirements/ops.ts` | `dropRoleRefs` | value | **unexport** | used only inside its own file |
| `src/core/modules/requirements/ops.ts` | `dropFeatureRefs` | value | **unexport** | used only inside its own file |
| `src/core/modules/requirements/schema.ts` | `featureSchema` | value | **unexport** | used only inside its own file |
| `src/core/modules/requirements/schema.ts` | `roleSchema` | value | **unexport** | used only inside its own file |
| `src/core/modules/requirements/schema.ts` | `storySchema` | value | **unexport** | used only inside its own file |
| `src/core/modules/requirements/schema.ts` | `noteSchema` | value | **unexport** | used only inside its own file |
| `src/core/modules/requirements/validate.ts` | `MVP_FEATURE_LIMIT` | value | **unexport** | used only inside its own file |
| `src/core/ops/builders.ts` | `tableById` | value | **unexport** | used only inside its own file |
| `src/core/ops/builders.ts` | `columnById` | value | **unexport** | used only inside its own file |
| `src/core/ops/describe.ts` | `describeTypeInput` | value | **unexport** | used only inside its own file |
| `src/core/ops/issues.ts` | `ERROR_CODES` | value | **check** (kept exported) | only used to derive an exported type (`typeof ERROR_CODES[number]`); unexporting fails the no-unused-vars lint rule |
| `src/core/ops/issues.ts` | `WARNING_CODES` | value | **check** (kept exported) | only used to derive an exported type (`typeof WARNING_CODES[number]`); unexporting fails the no-unused-vars lint rule |
| `src/core/ops/spec.ts` | `APPLY_ORDER` | value | **unexport** | used only inside its own file |
| `src/core/ops/spec.ts` | `specOpSchema` | value | **unexport** | used only inside its own file |
| `src/core/ops/types.ts` | `columnTypeInputSchema` | value | **unexport** | used only inside its own file |
| `src/core/ops/types.ts` | `columnSpecSchema` | value | **unexport** | used only inside its own file |
| `src/core/ops/types.ts` | `addTableOp` | value | **unexport** | used only inside its own file |
| `src/core/ops/types.ts` | `dropTableOp` | value | **unexport** | used only inside its own file |
| `src/core/ops/types.ts` | `renameTableOp` | value | **unexport** | used only inside its own file |
| `src/core/ops/types.ts` | `addColumnOp` | value | **unexport** | used only inside its own file |
| `src/core/ops/types.ts` | `dropColumnOp` | value | **unexport** | used only inside its own file |
| `src/core/ops/types.ts` | `renameColumnOp` | value | **unexport** | used only inside its own file |
| `src/core/ops/types.ts` | `changeColumnOp` | value | **unexport** | used only inside its own file |
| `src/core/ops/types.ts` | `cardinalitySchema` | value | **unexport** | used only inside its own file |
| `src/core/ops/types.ts` | `addRelationOp` | value | **unexport** | used only inside its own file |
| `src/core/ops/types.ts` | `dropRelationOp` | value | **unexport** | used only inside its own file |
| `src/core/ops/types.ts` | `addIndexOp` | value | **unexport** | used only inside its own file |
| `src/core/ops/types.ts` | `dropIndexOp` | value | **unexport** | used only inside its own file |
| `src/core/ops/types.ts` | `addEnumOp` | value | **unexport** | used only inside its own file |
| `src/core/ops/types.ts` | `changeEnumOp` | value | **unexport** | used only inside its own file |
| `src/core/ops/types.ts` | `dropEnumOp` | value | **unexport** | used only inside its own file |
| `src/core/query/check.ts` | `stripSql` | value | **unexport** | used only inside its own file |
| `src/core/safety/index.ts` | `DEFAULT_LARGE_TABLE_ROWS` | value | **unexport** | used only inside its own file |
| `src/core/schema/describe.ts` | `describeDefault` | value | **unexport** | used only inside its own file |
| `src/core/schema/naming.ts` | `levenshtein` | value | **unexport** | used only inside its own file |
| `src/core/schema/zod.ts` | `columnTypeSchema` | value | **unexport** | used only inside its own file |
| `src/core/schema/zod.ts` | `columnSchema` | value | **unexport** | used only inside its own file |
| `src/core/schema/zod.ts` | `indexSchema` | value | **unexport** | used only inside its own file |
| `src/core/schema/zod.ts` | `tableSchema` | value | **unexport** | used only inside its own file |
| `src/core/schema/zod.ts` | `enumSchema` | value | **unexport** | used only inside its own file |
| `src/core/schema/zod.ts` | `relationSchema` | value | **unexport** | used only inside its own file |
| `src/core/spec/consistency.ts` | `PENALTY` | value | **unexport** | used only inside its own file |
| `src/core/spec/consistency.ts` | `GRADE_LABEL` | value | **unexport** | used only inside its own file |
| `src/core/spec/issues.ts` | `SEVERITY_ORDER` | value | **unexport** | used only inside its own file |
| `src/core/spec/types.ts` | `SECTION_MODULE` | value | **remove** | not used anywhere |
| `src/lib/graph.ts` | `NODE_PADDING` | value | **unexport** | used only inside its own file |
| `src/lib/project-sync.ts` | `currentProjectId` | value | **remove** | not used anywhere |
| `src/mcp/project.ts` | `SCHEMA_FILE` | value | **unexport** | used only inside its own file |
| `src/mcp/project.ts` | `STATE_DIR` | value | **unexport** | used only inside its own file |
| `src/mcp/project.ts` | `LEGACY_SCHEMA_FILE` | value | **unexport** | used only inside its own file |
| `src/mcp/project.ts` | `LEGACY_STATE_DIR` | value | **unexport** | used only inside its own file |
| `src/mcp/project.ts` | `MAX_FILE_BYTES` | value | **unexport** | used only inside its own file |
| `src/server/admin/settings.ts` | `FLAGS` | value | **unexport** | used only inside its own file |
| `src/server/ai/anthropic.ts` | `DEFAULT_ANTHROPIC_MODEL` | value | **unexport** | used only inside its own file |
| `src/server/ai/ask.ts` | `askResponseSchema` | value | **unexport** | used only inside its own file |
| `src/server/ai/ask.ts` | `buildAskSystemPrompt` | value | **unexport** | used only inside its own file |
| `src/server/ai/gemini.ts` | `DEFAULT_GEMINI_MODEL` | value | **unexport** | used only inside its own file |
| `src/server/ai/mock-modules.ts` | `MOCK_MODULE_HELP` | value | **unexport** | used only inside its own file |
| `src/server/ai/mock.ts` | `inferColumn` | value | **unexport** | used only inside its own file |
| `src/server/ai/module-draft.ts` | `moduleSystemPrompt` | value | **unexport** | used only inside its own file |
| `src/server/ai/module-draft.ts` | `moduleJsonSchema` | value | **unexport** | used only inside its own file |
| `src/server/ai/prompt.ts` | `buildRequestTurn` | value | **unexport** | used only inside its own file |
| `src/server/api.ts` | `assertSameOrigin` | value | **unexport** | used only inside its own file |
| `src/server/auth/session.ts` | `SESSION_COOKIE` | value | **unexport** | used only inside its own file |
| `src/server/auth/session.ts` | `LEGACY_SESSION_COOKIES` | value | **unexport** | used only inside its own file |
| `src/server/auth/session.ts` | `SESSION_TTL_SECONDS` | value | **unexport** | used only inside its own file |
| `src/server/auth/session.ts` | `clearedSessionCookie` | value | **unexport** | used only inside its own file |
| `src/server/billing/service.ts` | `toPlanDef` | value | **unexport** | used only inside its own file |
| `src/server/billing/service.ts` | `PlanLimitError` | value | **unexport** | used only inside its own file |
| `src/server/billing/service.ts` | `assertFeature` | value | **unexport** | used only inside its own file |
| `src/server/introspect/postgres.ts` | `rowEstimates` | value | **unexport** | used only inside its own file |
| `src/server/introspect/postgres.ts` | `MAX_TABLES` | value | **unexport** | used only inside its own file |
| `src/server/projects/service.ts` | `MAX_PROJECTS_PER_WORKSPACE` | value | **unexport** | used only inside its own file |
| `src/server/projects/service.ts` | `assertValidSchema` | value | **unexport** | used only inside its own file |
| `src/server/projects/sharing.ts` | `MAX_SHARES_PER_PROJECT` | value | **unexport** | used only inside its own file |
| `src/server/projects/sharing.ts` | `MAX_COMMENTS_PER_PROJECT` | value | **unexport** | used only inside its own file |
| `src/server/projects/sharing.ts` | `toCommentDTO` | value | **unexport** | used only inside its own file |
| `src/server/projects/sharing.ts` | `resolveShare` | value | **unexport** | used only inside its own file |
| `src/server/projects/sharing.ts` | `toSharedProject` | value | **unexport** | used only inside its own file |
| `src/server/support/tickets.ts` | `MAX_MESSAGES` | value | **unexport** | used only inside its own file |
| `src/server/workspaces/current.ts` | `WORKSPACE_COOKIE` | value | **unexport** | used only inside its own file |
| `src/server/workspaces/members.ts` | `INVITE_TTL_MS` | value | **unexport** | used only inside its own file |
| `src/server/workspaces/service.ts` | `WORKSPACE_ROLES` | value | **remove** | not used anywhere |
| `src/server/workspaces/service.ts` | `toWorkspaceDTO` | value | **unexport** | used only inside its own file |
| `src/server/workspaces/service.ts` | `MAX_WORKSPACES_PER_USER` | value | **unexport** | used only inside its own file |
| `src/stores/chat.ts` | `toHistory` | value | **unexport** | used only inside its own file |
| `evals/score.ts` | `Category` | type | **unexport** | used only inside its own file |
| `evals/score.ts` | `CategoryStats` | type | **unexport** | used only inside its own file |
| `evals/score.ts` | `ModelPrice` | type | **unexport** | used only inside its own file |
| `scripts/lib/account-store.ts` | `StoredUser` | type | **unexport** | used only inside its own file |
| `src/components/editor/code/module-code-panel.tsx` | `CodeView` | type | **unexport** | used only inside its own file |
| `src/core/codegen/index.ts` | `Migration` | type | **remove** | not used anywhere |
| `src/core/export/spec-doc.ts` | `Block` | type | **unexport** | used only inside its own file |
| `src/core/export/spec-doc.ts` | `DocSection` | type | **unexport** | used only inside its own file |
| `src/core/import/index.ts` | `ParsedImport` | type | **remove** | not used anywhere |
| `src/core/modules/backend/schema.ts` | `Permission` | type | **remove** | not used anywhere |
| `src/core/modules/backend/schema.ts` | `EnvVar` | type | **remove** | not used anywhere |
| `src/core/modules/design/color.ts` | `Rgb` | type | **unexport** | used only inside its own file |
| `src/core/modules/design/schema.ts` | `ComponentStyle` | type | **remove** | not used anywhere |
| `src/core/modules/design/schema.ts` | `Typography` | type | **remove** | not used anywhere |
| `src/core/modules/frontend/schema.ts` | `Layout` | type | **remove** | not used anywhere |
| `src/core/modules/frontend/schema.ts` | `NavLink` | type | **remove** | not used anywhere |
| `src/core/modules/requirements/schema.ts` | `Note` | type | **remove** | not used anywhere |
| `src/core/ops/apply.ts` | `OpStatus` | type | **unexport** | used only inside its own file |
| `src/core/ops/changes.ts` | `ChangeMap` | type | **unexport** | used only inside its own file |
| `src/core/ops/issues.ts` | `OpIssue` | type | **unexport** | used only inside its own file |
| `src/core/ops/types.ts` | `AiDraftResponse` | type | **remove** | not used anywhere |
| `src/core/schema/ids.ts` | `IdPrefix` | type | **unexport** | used only inside its own file |
| `src/core/schema/types.ts` | `ScalarColumnType` | type | **unexport** | used only inside its own file |
| `src/core/seed/index.ts` | `SeedValue` | type | **unexport** | used only inside its own file |
| `src/core/seed/index.ts` | `SeedTable` | type | **unexport** | used only inside its own file |
| `src/core/site.ts` | `BannerTone` | type | **unexport** | used only inside its own file |
| `src/core/site.ts` | `SiteBanner` | type | **unexport** | used only inside its own file |
| `src/core/spec/consistency.ts` | `ModuleHealth` | type | **unexport** | used only inside its own file |
| `src/core/spec/issues.ts` | `IssueTarget` | type | **unexport** | used only inside its own file |
| `src/lib/chat-history.ts` | `DraftStatus` | type | **unexport** | used only inside its own file |
| `src/lib/graph.ts` | `TableNodeData` | type | **unexport** | used only inside its own file |
| `src/lib/graph.ts` | `EnumNodeData` | type | **unexport** | used only inside its own file |
| `src/lib/graph.ts` | `RelationEdgeData` | type | **unexport** | used only inside its own file |
| `src/server/ai/ask.ts` | `AskAnswer` | type | **unexport** | used only inside its own file |
| `src/server/ai/index.ts` | `DraftResult` | type | **remove** | not used anywhere |
| `src/server/ai/index.ts` | `ChatTurn` | type | **remove** | not used anywhere |
| `src/server/billing/payments.ts` | `CheckoutRequest` | type | **check** | Razorpay billing interface, kept for later |
| `src/server/billing/payments.ts` | `PaymentVerification` | type | **check** | Razorpay billing interface, kept for later |
| `src/server/db/types.ts` | `TokenRecord` | type | **unexport** | used only inside its own file |
| `src/server/db/types.ts` | `CounterRecord` | type | **unexport** | used only inside its own file |
| `src/server/db/types.ts` | `UsageRecord` | type | **unexport** | used only inside its own file |
| `src/server/db/types.ts` | `TicketMessage` | type | **unexport** | used only inside its own file |
| `src/server/github.ts` | `PrFile` | type | **unexport** | used only inside its own file |
| `src/server/introspect/postgres.ts` | `PgClientLike` | type | **unexport** | used only inside its own file |
| `src/server/rate-limit.ts` | `RateLimitResult` | type | **unexport** | used only inside its own file |
| `src/stores/chat.ts` | `DraftStatus` | type | **remove** | not used anywhere |
| `src/stores/workspace.ts` | `HistoryEntry` | type | **unexport** | used only inside its own file |

## 3. Dependencies

| Package | Action | Why |
| --- | --- | --- |
| `eslint-plugin-react-hooks` (dev) | **remove** | Not loaded by `eslint.config.*`; no rule from it is used |
| everything else | keep | Each one is imported somewhere (`pg` by live import, `esbuild` by the MCP build, `monaco-editor` as the peer of `@monaco-editor/react`, `@playwright/test` by e2e and `scripts/capture.ts`) |

No missing dependencies: knip found nothing used but unlisted.

## 4. Leftovers from the rebuild

| Item | Action | Why |
| --- | --- | --- |
| `RemoveRow` in `src/components/editor/modules/doc-parts.tsx` | **remove** | Row "remove" button component with no caller (module rows now delete from their hover actions and drawers) |
| `--accent-foreground` / `--color-accent-foreground` in `src/app/globals.css` | **remove** | Theme token no class uses (the `accent-foreground` in `design/codegen.ts` is text written into users' generated themes, unrelated) |
| Old always-open chat panel, old top bar, ChatDock, Ask AI bar | none left | Removed during the premium pass; `chat-panel.tsx` is the drawer body of the current command bar and is used |
| Custom CSS (`surface`, `surface-float`, `animate-*`, React Flow `dd-*` classes) | keep | All used |

## 5. Dead features and flags

None found. Every feature switch (`signups`, `ai`, `demoAi`, `github`, `invites`) is controlled in Admin → Content and enforced on the server. No constant `ENABLE_*` flags or `if (false)` branches. Every variable in `.env.example` is read by the app or the scripts; the ones read but not documented are platform or legacy names (`NODE_ENV`, `VERCEL_*`, `DRAFTDB_STORE`, `DRAFTDB_ROOT`, `ARCHLY_ROOT`, `CAPTURE_URL`), which is intended.

## 6. Unused assets

None: there is no `public/` folder (the icon is `src/app/icon.svg`, a Next.js special file; fonts come from `next/font`).

## 7. Noise

None found: no `console.log` (logging uses `console.info` / `console.error` deliberately), no commented-out code blocks, and the only `TODO` is text inside generated migration SQL (`-- TODO: PostgreSQL cannot drop enum values…`), which is a message to the user. Every file in `scripts/` is used by `package.json` or CI (`ensure-native-bindings.mjs` runs in `.github/workflows/ci.yml`).

## Check list (kept, for your decision)

| Item | Why it was kept |
| --- | --- |
| `src/mcp/cli.ts` | Loaded by path by the MCP build; not actually unused |
| `CheckoutRequest`, `PaymentVerification` types in `src/server/billing/payments.ts` | Part of the Razorpay interface you asked to keep |
| `ADMIN_SECTIONS` (`src/components/admin/console.tsx`), `ERROR_CODES` and `WARNING_CODES` (`src/core/ops/issues.ts`) | Only used to derive exported types; dropping `export` fails the no-unused-vars lint rule, so they stay exported |

## Result

| Category | Removed |
| --- | --- |
| 1. Files | 1 file (`src/core/index.ts`, 13 lines) |
| 2. Exports and types | 17 unused names deleted (3 helpers / constants, 9 type aliases, 5 type re-exports); 4 unused re-exports removed (`parseSql`, `parsePrisma`, `FLAGS`, `toHistory`); 150 names made file-local; 3 kept exported (see check list) |
| 3. Dependencies | 1 dev dependency (`eslint-plugin-react-hooks`) and its 27 transitive packages from `package-lock.json`; no platform bindings touched |
| 4. Leftovers | 1 component (`RemoveRow`), 1 theme token (3 CSS lines) |
| 5–7. Flags, assets, noise | nothing to remove |

Client JavaScript (`.next/static`, 37 files): 3,454,278 bytes before, 3,454,260 bytes after. The bundler already tree-shook unused exports, so this cleanup is about the source, not the bundle. After every category: lint, typecheck, 582 unit tests and `npm run build` pass; `npm run mcp:build` also passes. A second knip run reports only the check-list items.

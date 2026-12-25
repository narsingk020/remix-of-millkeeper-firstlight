<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `get_connector_setup_url` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Project rules

- Imported screens (`src/routes/_authenticated/*`, `src/components/*`) reach data through the loosely typed `supabase` from `@/lib/db`; new code uses the typed client from `@/integrations/supabase/client`. Why: the imported code was written against an untyped client and typing 40k lines in one go would risk behaviour changes.
- `tsconfig.json` leaves `noUncheckedIndexedAccess`, `noPropertyAccessFromIndexSignature` and `exactOptionalPropertyTypes` off. Why: they match the settings the imported code was written under; the rest of strict mode stays on.
- Sign-in is username + password on Lovable Cloud's own accounts (`src/routes/auth.tsx`): a username `name` is the account email `name@mill.local`, self sign-up is off, and accounts are created only on the server (`src/lib/users-admin.server.ts`) by an Owner from the Users page or by the one-time first-Owner form, which the server refuses once any account exists; `src/lib/users-admin.functions.ts` re-checks Owner on the server. Only `profiles` and `user_roles` reference `auth.users`. Why: the mill wants a simple login without email, and the service client must stay on the server.
- Web Push is sent with the Web Crypto implementation in `src/lib/web-push.server.ts`, not the `web-push` package. Why: the server runtime is not Node. The server's push identity is derived from the `VAPID_KEY_SEED` secret; the browser fetches the public key from the server.
- Storage buckets are private; files are opened through short-lived signed links (`src/components/proof-link.tsx`, `godown-photo-input.tsx`). Why: payment proofs and godown photos must not be public.
- `.lovable/migrate-external-project/` holds the import checklist (`ledger.json`) and the SQL the database was built from; `applied/` holds the same SQL as it was run here (grouped; `30_final_and_accounts.sql` adds the account links); the original 224 migration files are not replayed. Why: they do not apply in filename order.
- A batch's earlier drying and cooking stages (runs, times, analysis) are read through the `batch_history` database function and shown with `src/components/batch-history.tsx`; screens do not rebuild that lineage themselves. Why: the paddy can be dried and cooked any number of times, and one walk of the lineage keeps every screen in agreement.
- Boilers are `storage_places` of type `boiler` that reuse the cooker tables, database functions and `CookerWorkflow` (`equipment="boiler"`); wording and the recorded process come from `src/lib/cooker-equipment.ts`. Why: a boiler runs the same steps as a cooker and only differs in what it does (boil vs steam), so one implementation keeps both in step.
- One-tap badge lists live in the `badge_presets` table and are read through `useBadgePresets()` (`src/lib/use-badge-presets.ts`); their defaults, limit and validation are in `src/lib/badge-presets.ts`, and screens never hard-code badge values. A new tab path must be added in three places: `src/lib/tab-access.ts`, the `user_tab_permissions_tab_path_check` constraint and `replace_user_tab_permissions`. Why: the lists are edited in Settings, and a tab missing from the database list cannot be saved.
- Paddy processes live in the `mill_processes` table and are read through `src/lib/processes.ts` (`processKey`, `processLabel`/`sentenceCaseProcess`, `processOptions`, `processRoute`/`routeNotice`) and `useProcesses()`; screens never hard-code process names. A process's optional planned route only produces notices (`useRouteNotices`, `RouteNotice`) and must never disable or reject an action. The route's optional step times (`route_times`, in the same order as `route`) and the per-process optional first drying (`first_dry_optional`) are read through `processPlan`/`routeReview` and follow the same notice-only rule. Turning a batch's route warnings off (`useRouteNotices().mute`, `muteRouteWarnings` in `src/lib/route-departure.functions.ts`) is recorded in `route_departure_events`; which batches are muted is answered by the `route_muted_batches` database function, which follows a batch through its later stages with `batch_lineage_ids` (the per-batch sources are read in `batch_history_stage_node`, `batch_lineage_node` and `batch_process_node`, so change the three together; the walks over them visit each batch once and have no depth limit). Records store the process `process_key`, which never changes; renaming changes only `name` and keeps the old name in `aliases`. Whether a process may be renamed or deleted is decided by the `mill_process_usage` database function and enforced by the `mill_processes_guard_in_use` trigger; a new table column that stores a process must be added to that function. Why: the mill edits the list in Settings, and old records must still resolve after a rename.
- Every movement of grain into a container goes through `useMismatchGuard().run(check, action)` (`src/components/grain-mismatch-guard.tsx`); the comparison and the wording of process done live in `src/lib/grain-mismatch.ts`, and the record plus Owner alert in `src/lib/grain-mismatch.functions.ts`. Neither the screen nor the database may refuse a movement because of a mismatch. Why: the mill wants one warning everywhere that the operator can go past, with the owner told afterwards.
- Which containers grain may move into from each kind of container is stored in `transfer_destination_rules` and read through `useTransferRules()` with `allowedDestinations`/`allowedSources` (`src/lib/transfer-rules.ts`); every destination or source picker in Silos and Plant filters through them, and screens never hard-code the lists. A kind with no saved row keeps the built-in defaults in `TRANSFER_SOURCES`. Why: the mill chooses the allowed destinations, down to single units, in Settings.
- Grain may move between any two kinds of container. Which record makes the move is decided by `movePath` in `src/lib/storage-moves.ts`: silo to silo is the `move_stock_between_storage` database function (one `drying_events` row per lot, `paddy_silo_id` = source, `unload_silo_id` = destination), silo to machine is an issue (`start_drying_batch`, `issue_to_cooker`), machine to anything is that machine's unload, where an arrival in another machine becomes a startable load through `receive_into_machine`. What a silo holds is read through `storageEntries`, never rebuilt per screen. Why: one path per pairing keeps stock, batch and process done right however the grain travels.
- `godown` = `godown_silos` (`isGodownKind`). Sales: `record_rice_sale`, any place, lots via `placeEntries`; a sale is a `sold` `drying_events` row.
- Issue to Production: non-paddy silos get a `drying_events` arrival, machines a holding entry.
- Sales/Issue to Production places: `usePlacePick()`.
- Godown details for a movement are passed as `godownArrivals.plans(...)` rows to the database function that starts it (`start_dryer_unloads`, `start_cooker_unload`, `start_issue_to_production`, `complete_paddy_intake`, `move_stock_with_godown_plans`, `complete_mill_batch_with_godown_plans`), never saved first from the browser; a place's Loading/Unloading/Holding status is set only by database functions. Why: a refused movement must leave nothing behind, and a browser write overwrote loads still on their way.
- The browser never writes `storage_places.quantity`; stock leaving with no destination uses `take_stock_out_of_storage`, and every source check subtracts `storage_place_reserved` (issues waiting for Transfer Complete). Why: a direct edit skips the lock, the record and the staff check.
- Godown details entered when an unload starts carry that unload's id (`godown_arrival_plans.workflow_id`); the completing database function names it in the transaction setting `app.godown_arrival_workflow`, which `apply_godown_arrival_plan` matches. Why: two arrivals of one weight must not swap lots.
- Database functions touching several `storage_places` lock them first with one `ORDER BY id FOR UPDATE`. Why: no deadlocks.
- List reads use `loadedRows`; movement buttons take a synchronous lock (`createInFlight` or a ref). Why: a failed read is not an empty list; state cannot stop a second tap.
- Intake: `issue_truck_to_unload` saves batch and truck in one step; a godown arrival needs godown details. Why: nothing half-saved.

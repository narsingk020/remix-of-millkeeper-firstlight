# Roadmap

## Set up in this project (24 Dec 2026)

Copied from the GitHub repository testsnacklery123/remix-of-mill-control with a new, empty database. Sign-in is a username and password, as in 3-mill-control-room: the first visit creates the Owner account, and the Owner creates everyone else on Users & Roles.

- [ ] Create the real Owner account on the sign-in page (first visit).
- [ ] Walk through the grain workflows with real data — the database starts empty.
- [ ] Check that a second, non-owner person sees only their tabs.
- [ ] Alarm check every minute (1,440 runs a day) is not switched on here — waits on the owner's go-ahead.
- [ ] Staff must press ENABLE ALARM NOTIFICATIONS again in this app — it has its own notification key.

## Carried over from the repository

The notes below were written in the project this was copied from; tests they mention were run there, not here.

Open items from the original GitHub import. Each waits on something only the owner can supply.

- [ ] Import existing records — waits on CSV/JSON exports of the application tables from the old database.
- [ ] Existing staff accounts are not copied — the Owner creates each person again with a username and password.
- [ ] Import existing godown photos and payment proofs — waits on the files from the old storage.
- [ ] Confirm alarm notifications arrive on a real phone or desktop browser after publishing (cannot be exercised in the test browser).
- [ ] Decide when to switch over from the old site (mill-operationss.vercel.app).

## Plant and Silos

Tested in the preview on 19 Dec 2026 with one load taken through dry → cook → dry again; drying and cooking times and analysis stayed with the batch at every step.

- [ ] Verify Loading/Unloading on a live transfer — this remix has no open transfer or PB4 record to check.
- [ ] Polishing, Mill and Production Output screens have not been taken through the same hands-on test.
- [ ] Godown lots: unloading a dryer or cooker into the Godown (with a lot number) was not exercised in the test.

## Mixing rule (several into one, or one into several)

In place on Issue to Dryer, Issue to Cooker and Issue to Boiler; dryer, cooker and boiler unloads already split one machine over several places.

- [ ] Save a real split (one silo into two dryers, and into two cookers or boilers) once a silo holds stock — only picking was checked, on the dryer screen; no silo held grain to issue.
- [ ] Silos transfer window still moves one place into one place — waits on the owner saying whether it should also combine and split there.

## Boilers

Cookers only steam; boilers boil. Boilers reuse the cooker steps (Issue to Boiler, BOILER, Unload to Silo) and appear in Silos and Storage.

- [ ] Add the boilers in Storage (type "Boiler") — the owner chose to create them.
- [ ] Take one load through Issue to Boiler → BOILER → Unload to Silo once a boiler exists; not exercised yet.
- [ ] Unloading a dryer or a cooker straight into a boiler (without a silo in between) is not offered yet.

## Phone layout

Tab bars scroll sideways on a phone and cards keep their size on VIEW BATCH (checked at phone width on every screen, 20 Dec 2026).

- [ ] Other phone layout problems the owner has noticed — waits on screenshots or the screen names.

## Quick badges and Settings

Badges for Moisture %, Deduction %, Bag Size and the +quantity steps are edited in the Settings tab (up to 4 each, or none). Settings can be given to any user.

- [ ] Telugu wording for the Settings screen and the new badge labels.

## Rate and amount on Pending Unloads

Pending Unloads has an optional Rate / qtl box (carried from New Paddy Intake) with the amount beside it; the saved rate fills Pending Amounts.

## Selling rice and unloading from Silos (22 Dec 2026)

Built: cookers and boilers unload from the Silos tab (completed in Plant); Sales loads from any place chosen in Settings with "Loaded from" on every record; Settings has two lists like Allowed destinations: the places Sales may load from and the places Issue to Production may load into. Every list (and Allowed destinations) offers Godowns, all silos, dryers, cookers and boilers, never Batti or Polisher. The "Sell unpolished rice" switch was removed: whatever is in an allowed place can be sold. Godowns have their own tab in Silos and work like godown silos.

- [ ] Try each of these while signed in with real stock — none could be exercised here (no account or stock in this copy).
- [ ] To move rice into a godown or godown silo, first allow that destination in Settings — Allowed destinations.
- [ ] Paddy put in a Godown at intake is still counted as an intake batch, so it does not show as a lot to sell or move from the Godown until it has been moved there from another place.
- [ ] A load started in Sales is still kept only on the device that started it.
- [ ] Issue to Production into a dryer, cooker or boiler: check once that the load shows in Plant as ready to start after Complete.
- [ ] A sale loaded straight from a dryer, cooker or boiler lowers what the machine holds, but a batch running in it keeps its original quantity in Plant — check once with a real load.

## Mill Batches (MB1, MB2…)

One issue from a Mill paddy silo is one Mill Batch; its rice is stored from Mill → Going to mill into the places allowed "From Mill" in Settings; stock keeps the MB name and opens a report of the paddy batches inside it.

- [ ] Polishing still picks up rice only from the Production Output screen — rice stored as an MB is not offered for polishing yet. Waits on the owner saying whether polishing should take MBs.
- [ ] Production Output no longer receives new batches from the Silos "To the mill" transfer (it now makes an MB). Bran, broken rice and husk quantities are not recorded for an MB — waits on the owner saying whether they should be.

## Deductions and additions on transfers (23 Dec 2026)

Every active batch (Issue to Production, Plant issue and unload for dryers, cookers and boilers, Mill → Going to mill) and the Silos transfer window take deductions and additions per destination, as % or ton, each entry marked Deduction or Addition, with reasons edited in Settings → Deduction and addition reasons. The destination receives what was sent minus deductions plus additions, and the entries show in batch history and the Mill Batch report. Checked with a trial run in the database (undone afterwards) and, in the app, the Settings card and the boxes on a sample Mill Batch.

- [ ] Try the boxes on a real active batch in Issue to Production, Plant and Silos — this copy holds no stock, so those screens had nothing to show.
- [ ] A paddy silo that already holds another lot: a deduction on a new load comes off the oldest lot in that silo.
- [ ] A move from Silos into or out of a dryer, cooker or boiler takes its deductions and additions on the active batch in Plant, not in the Silos window.
- [ ] Sales loads do not take deductions and additions — waits on the owner saying whether they should.
- [x] Units (kg in intake weight boxes, qtl for payable and payments, ton from Issue to Production onward): every screen opened signed in with no errors; Pending Unload deduction boxes tried on a sample truck. The Addition / Deduction selector on a live transfer is still unchecked (no stock).
- [x] Issue to Unload: a running number that never repeats, shown on the New Paddy Intake box and on Pending Unloads (issuing a real truck with it not tried)

## End-to-end test continued after Skydive (24 Dec 2026)

- [ ] Carry on the Intake → Plant test from the Boiler step (boil, unload, Silos features, warnings, time checks), posting each step in chat as it is done.

## Plant and Silos audit fixes (25 Dec 2026)

- [x] 1. Issue to Dryer: block a quantity above the dryer's room.
- [x] 2. Cooker/Boiler unload: one mismatch warning, no browser confirm.
- [x] 3. Silos transfer: check source quantity and destination room before sending.
- [x] 4. Warning wording follows the Owner-alert switches in Settings.
- [x] 5. Silos transfer: dried or cooked grain keeps its process done.
- [x] 6. Before analysis on a waiting Cooker/Boiler load shows on the running card.
- [x] 7. Optional first drying covers only the first drying.
- [x] 8. Batch history, carried times and muted route warnings follow the lineage to its start, with no cut-off after 8 stages (checked on a 12-stage chain).
- [x] Click through the Plant unload route/time warnings and Cooker "Fresh" value.

Checked by clicking in the preview on 25 Dec 2026: silo over-issue blocked, Silos over-transfer blocked, Dryer unload warnings into Cooker and Boiler, Cooker card "Fresh", Before analysis on the running Cooker card, wording with the route alert off.

- [ ] Not clicked through: dryer over-room block (1), Cooker unload without the browser confirm (2), dried grain's process done in the Silos transfer (5), several dryings before a Cooker-first route (7) — covered by tests or code only.
- Test stock from the check (truck QA-01-T-0001, 20 t in Dryer 1, 10 t cooking in Cooker 1, 10 t in Paddy Silo A) stays: the owner keeps it for testing.
- [ ] New warning sentences have no Telugu wording yet.

## Second Plant audit fixes (25 Dec 2026)

- [x] Cancel on an issue still waiting for Transfer Complete (Dryer, Cooker, Boiler): frees the silos and the machine, removes the waiting batch. Tried on temporary places; the Dryer button clicked in the app.
- [x] A cooked batch records steam or boil when cooking is completed.
- [x] Cancelling a Dryer unload clears the deductions and additions typed for it (not tried live).
- [x] Completing cooking and Cooker Transfer Complete are limited to mill staff.
- Godown lot on Cooker/Boiler unloads needed no fix: the lot typed by the operator is applied when the grain lands.
- Left as is: the Cooker loading record does not name the machine in the older movement list; the newer movement record does.
- [ ] Cancel button on a waiting Cooker/Boiler issue not clicked in the app (its database step was tried).
- This copy (remix) starts with no places, processes, Settings lists or stock.

## Silos audit fixes (25 Dec 2026)

- [x] Storage transfer counts loads on their way into the destination, and grain waiting for Transfer Complete is not free to move, sell or issue to the mill.
- [x] Several lots with a deduction or addition add up exactly to what the destination receives.
- [x] Final Rice Silo "Out of stock" is one database step (`take_stock_out_of_storage`); the unused browser-side rice silo transfer is removed.
- [x] Silos transfer shows the room error before Confirm, also with deductions and additions.
- [x] A second tap during a movement check is ignored.
- [x] Issue to a machine always counts loads on their way in; godown stock read from lots when needed.
- [x] Cooker unload: positive quantity per destination, exact full unload accepted; statuses fall back to what is still moving.
- [x] Silos lists that fail to load say so.
- [x] Places locked in one order when an issue or unload starts.
- [x] "Unloading to mill" adds to and subtracts from what is already leaving.
- Left as designed: one movement does not lock a place against others (several loads may head into one silo and are counted); a place shows the status of its newest movement.
- [ ] Not tried live: Cooker/Boiler unload and mill issue changes (no cooked or mill stock in this copy), the Silos screen clicks.

## Intake audit fixes (25 Dec 2026)

- [x] A Direct to Plant truck no longer shows Drying in Batches: Unloading Pending, Unloading, then Sent to Plant.
- [x] Stored Directly Start Unloading is one database step (`start_stored_unload`) that checks the room and adds the truck to what is arriving.
- [x] Completing or cancelling an unload gives back only that truck's share of what is arriving; a Stored Directly truck that no longer fits is refused at completion.
- [x] Each godown of a split truck gets its weighed share; the lot note covers every godown.
- [x] Staff-only: checking places are free, next input batch name, next Issue to Unload number.
- [x] Intake lists that fail to load say so.
- Left as is: the issued quantity stays the weighed quantity (deductions and additions are kept as their own records); a godown silo takes a lot number but no product/variety plan.
- [ ] Not clicked in the app: Stored Directly Start Unloading and the godown notes (database steps tried in a run that was undone).

## Intake audit fixes, second pass (25 Dec 2026)

- [x] New Paddy Intake Save Draft works (the shared mill draft was refused by the database).
- [x] Issue to Unload saves the batch and its truck in one database step (`issue_truck_to_unload`); a truck not yet unloaded is no longer marked drying; the batch number skips numbers already used.
- [x] A truck into a godown needs its lot number (screen and database); its godown details stay with that truck.
- [x] Completing an unload: refused for a cancelled truck, other arriving loads keep their room and status, places locked in one order, no fixed "raw rice" default.
- [x] Stored Directly cannot start into a machine; a Direct to Plant truck's lot number is saved with Start Unloading.
- [x] Government trucks: paddy received and rice due follow the weighed quantity.
- [x] Two Stored Directly trucks can share a lot number (or have none) in one place.
- [x] Screen: double-tap locks, failed lists say so (Intake, Party Details), room check counts other arriving loads, labels translated, removed photos deleted, failed photo links say so.
- [ ] Not clicked in the app (no account in this copy); database steps tried in a run that was undone.
- [x] A Cooker/Boiler unload's arrival record names its machine; no fixed "raw rice" default is left in the database steps or Production Output.
- Look affected, not changed: Issue to Production does not itself refuse a godown arrival with no details (its screen always sends them).

## Silos audit fixes, in sync with Plant (25 Dec 2026)

- [x] Room left counts loads already on their way in; grain waiting for Transfer Complete is not offered as free.
- [x] Moves into a godown from Silos or the Mill keep their own lot, product and variety, and need a lot number.
- [x] Silos moves are refused by the database when Settings does not allow them.
- [x] Arriving grain no longer renames a place that already holds grain.
- [x] Cooker/Boiler unloads from Silos take a batch that is ready and holds enough; a Dryer issue names the lot really used.
- [x] Movement history names the place on both sides, also for a Cooker/Boiler and for moves with deductions.
- [x] Double-tap lock on Transfer, failed lists say so, godown product and variety, search covers godowns, cookers and boilers, labels translated.
- Tried on a throwaway copy of the database and in the Silos screen with made-up data; no account in this copy, so no real sign-in.
- [ ] Not tried on screen: Cooker/Boiler unload and Dryer issue started from Silos, storing rice from Mill.
- Staff and permission checks left alone, as asked.

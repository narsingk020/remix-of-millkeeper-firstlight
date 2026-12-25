-- Each stored truck keeps its own record in the place it was unloaded into, so a second truck
-- with the same lot number (or with none) in the same place must be allowed.
DROP INDEX IF EXISTS public.godown_lots_unique_lot_per_place;
CREATE INDEX IF NOT EXISTS idx_godown_lots_lot_place ON public.godown_lots (lot_number, storage_place_id);
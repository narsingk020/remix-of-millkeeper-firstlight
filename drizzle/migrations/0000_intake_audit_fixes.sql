-- Intake audit fixes.

-- The draft shared by the whole mill is saved under one fixed key.
ALTER TABLE public.intake_drafts DROP CONSTRAINT IF EXISTS intake_drafts_draft_key_check;
ALTER TABLE public.intake_drafts ADD CONSTRAINT intake_drafts_draft_key_check
  CHECK (draft_key = 'new:mill' OR draft_key ~ '^(new|unload):[0-9a-f-]{36}$');

-- The process used when a record does not say which one: the first in the mill's list.
CREATE OR REPLACE FUNCTION public.default_process_key()
 RETURNS text
 LANGUAGE sql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT mp.process_key FROM public.mill_processes mp
  WHERE mp.is_active ORDER BY mp.sort_order, mp.name, mp.id LIMIT 1
$function$;
REVOKE ALL ON FUNCTION public.default_process_key() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.default_process_key() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.next_batch_number()
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.is_staff(auth.uid()) THEN
    RAISE EXCEPTION 'Only mill staff can take a batch number';
  END IF;
  RETURN 'PB-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.batch_seq')::text, 4, '0');
END;
$function$;

REVOKE ALL ON FUNCTION public.guard_cancelled_intake() FROM PUBLIC, anon, authenticated;

-- Issue to Unload: the batch and its truck are saved together, or not at all.
CREATE OR REPLACE FUNCTION public.issue_truck_to_unload(
  p_owner_type public.owner_type,
  p_owner_name text,
  p_storage_choice public.storage_choice,
  p_gross_weight numeric,
  p_owner_party_id uuid DEFAULT NULL,
  p_govt_agency_id uuid DEFAULT NULL,
  p_variety text DEFAULT NULL,
  p_moisture_pct numeric DEFAULT NULL,
  p_deduction_pct numeric DEFAULT 0,
  p_intake_date date DEFAULT NULL,
  p_truck_number text DEFAULT NULL,
  p_truck_owner_party_id uuid DEFAULT NULL,
  p_truck_sheet_number text DEFAULT NULL,
  p_purchase_rate numeric DEFAULT NULL,
  p_remarks text DEFAULT NULL,
  p_issue_number bigint DEFAULT NULL
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_batch_id uuid;
  v_batch_number text;
  v_intake_id uuid;
  v_issue bigint;
  v_sheet text := NULLIF(trim(COALESCE(p_truck_sheet_number, '')), '');
BEGIN
  IF NOT public.is_staff(auth.uid()) THEN
    RAISE EXCEPTION 'Only mill staff can issue a truck to unload';
  END IF;
  IF COALESCE(p_gross_weight, 0) <= 0 THEN
    RAISE EXCEPTION 'Gross weight must be positive';
  END IF;
  IF p_owner_type = 'government' THEN
    IF p_govt_agency_id IS NULL THEN RAISE EXCEPTION 'Select government centre'; END IF;
    IF v_sheet IS NULL THEN RAISE EXCEPTION 'Enter truck sheet number'; END IF;
  ELSIF NULLIF(trim(COALESCE(p_owner_name, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Enter owner name';
  END IF;

  v_batch_number := public.next_batch_number();
  -- A truck that has not been unloaded yet is not drying or in production.
  INSERT INTO public.paddy_batches (
    batch_number, owner_type, owner_party_id, owner_name, govt_agency_id, variety,
    net_quantity_qtl, remaining_qtl, moisture_pct, deduction_pct, storage_choice, status
  ) VALUES (
    v_batch_number, p_owner_type,
    CASE WHEN p_owner_type = 'private' THEN p_owner_party_id ELSE NULL END,
    p_owner_name,
    CASE WHEN p_owner_type = 'government' THEN p_govt_agency_id ELSE NULL END,
    NULLIF(trim(COALESCE(p_variety, '')), ''),
    0, 0, p_moisture_pct, COALESCE(p_deduction_pct, 0), p_storage_choice, 'available'
  )
  RETURNING id INTO v_batch_id;

  -- The number shown on the box is kept; when another truck took it, the next one is given.
  IF p_issue_number IS NOT NULL AND p_issue_number > 0 THEN
    BEGIN
      INSERT INTO public.paddy_intakes (
        batch_id, intake_date, truck_number, truck_owner_party_id, truck_sheet_number,
        gross_weight_qtl, tare_weight_qtl, deduction_qtl, net_quantity_qtl,
        purchase_rate_qtl, moisture_pct, remarks, issue_number
      ) VALUES (
        v_batch_id, COALESCE(p_intake_date, CURRENT_DATE), NULLIF(trim(COALESCE(p_truck_number, '')), ''),
        p_truck_owner_party_id, CASE WHEN p_owner_type = 'government' THEN v_sheet ELSE NULL END,
        p_gross_weight, 0, 0, 0, p_purchase_rate, p_moisture_pct, NULLIF(p_remarks, ''), p_issue_number
      )
      RETURNING id, issue_number INTO v_intake_id, v_issue;
    EXCEPTION WHEN unique_violation THEN
      v_intake_id := NULL;
    END;
  END IF;
  IF v_intake_id IS NULL THEN
    INSERT INTO public.paddy_intakes (
      batch_id, intake_date, truck_number, truck_owner_party_id, truck_sheet_number,
      gross_weight_qtl, tare_weight_qtl, deduction_qtl, net_quantity_qtl,
      purchase_rate_qtl, moisture_pct, remarks
    ) VALUES (
      v_batch_id, COALESCE(p_intake_date, CURRENT_DATE), NULLIF(trim(COALESCE(p_truck_number, '')), ''),
      p_truck_owner_party_id, CASE WHEN p_owner_type = 'government' THEN v_sheet ELSE NULL END,
      p_gross_weight, 0, 0, 0, p_purchase_rate, p_moisture_pct, NULLIF(p_remarks, '')
    )
    RETURNING id, issue_number INTO v_intake_id, v_issue;
  END IF;

  RETURN jsonb_build_object('id', v_batch_id, 'batch_number', v_batch_number,
    'intake_id', v_intake_id, 'issue_number', v_issue);
END;
$function$;
REVOKE ALL ON FUNCTION public.issue_truck_to_unload(public.owner_type, text, public.storage_choice, numeric, uuid, uuid, text, numeric, numeric, date, text, uuid, text, numeric, text, bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.issue_truck_to_unload(public.owner_type, text, public.storage_choice, numeric, uuid, uuid, text, numeric, numeric, date, text, uuid, text, numeric, text, bigint) TO authenticated, service_role;

-- A government truck is issued with no weight yet; what is owed follows the weighed quantity.
CREATE OR REPLACE FUNCTION public.sync_govt_obligation_for_batch()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.owner_type = 'government' THEN
    UPDATE public.govt_obligations
    SET agency_id = NEW.govt_agency_id,
        paddy_received_qtl = COALESCE(NEW.net_quantity_qtl, 0),
        rice_due_qtl = ROUND(COALESCE(NEW.net_quantity_qtl, 0) * 0.67, 3)
    WHERE batch_id = NEW.id;
    IF NOT FOUND THEN
      INSERT INTO public.govt_obligations (agency_id, batch_id, paddy_received_qtl, rice_due_qtl)
      VALUES (NEW.govt_agency_id, NEW.id, COALESCE(NEW.net_quantity_qtl, 0),
        ROUND(COALESCE(NEW.net_quantity_qtl, 0) * 0.67, 3));
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.sync_govt_obligation_for_batch() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_batch_oblig_sync ON public.paddy_batches;
CREATE TRIGGER trg_batch_oblig_sync
  AFTER UPDATE OF net_quantity_qtl, owner_type, govt_agency_id ON public.paddy_batches
  FOR EACH ROW
  WHEN (OLD.net_quantity_qtl IS DISTINCT FROM NEW.net_quantity_qtl
     OR OLD.owner_type IS DISTINCT FROM NEW.owner_type
     OR OLD.govt_agency_id IS DISTINCT FROM NEW.govt_agency_id)
  EXECUTE FUNCTION public.sync_govt_obligation_for_batch();

DROP FUNCTION IF EXISTS public.start_direct_to_plant_unload(uuid, uuid[], uuid, text);
CREATE OR REPLACE FUNCTION public.start_direct_to_plant_unload(p_intake_id uuid, p_place_ids uuid[], p_batti_id uuid DEFAULT NULL::uuid, p_process text DEFAULT NULL::text, p_lot_number text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_intake public.paddy_intakes%ROWTYPE;
  v_batch public.paddy_batches%ROWTYPE;
  v_place public.storage_places%ROWTYPE;
  v_process text := NULLIF(lower(trim(COALESCE(p_process, ''))), '');
  v_phase text;
  v_left numeric;
  v_free numeric;
  v_take numeric;
  v_dests jsonb := '[]'::jsonb;
  v_names text[] := ARRAY[]::text[];
  v_first uuid;
  v_id uuid;
BEGIN
  IF NOT public.is_staff(auth.uid()) THEN
    RAISE EXCEPTION 'Only mill staff can start an unload';
  END IF;
  SELECT * INTO v_intake FROM public.paddy_intakes WHERE id = p_intake_id FOR UPDATE;
  IF v_intake.id IS NULL THEN RAISE EXCEPTION 'Paddy intake not found'; END IF;
  IF v_intake.cancelled_at IS NOT NULL THEN RAISE EXCEPTION 'This unload was cancelled'; END IF;
  IF v_intake.unload_completed_at IS NOT NULL THEN RAISE EXCEPTION 'This unload is already completed'; END IF;
  IF v_intake.unload_started_at IS NOT NULL THEN RAISE EXCEPTION 'Unloading has already started for this truck'; END IF;
  SELECT * INTO v_batch FROM public.paddy_batches WHERE id = v_intake.batch_id FOR UPDATE;
  IF v_batch.id IS NULL THEN RAISE EXCEPTION 'Paddy batch not found'; END IF;
  IF v_batch.storage_choice = 'stored' THEN RAISE EXCEPTION 'This truck is stored directly, not sent to the plant'; END IF;
  IF v_process IS NULL THEN RAISE EXCEPTION 'Select the actual process before starting unload'; END IF;
  IF COALESCE(array_length(p_place_ids, 1), 0) = 0 THEN RAISE EXCEPTION 'Select where to unload'; END IF;

  -- Every picked place is locked in one fixed order before any of them is read.
  PERFORM 1 FROM public.storage_places WHERE id = ANY(p_place_ids) ORDER BY id FOR UPDATE;

  v_left := COALESCE(v_intake.gross_weight_qtl, 0);
  FOREACH v_id IN ARRAY p_place_ids LOOP
    EXIT WHEN v_left <= 0.0001;
    CONTINUE WHEN v_dests @> jsonb_build_array(jsonb_build_object('place_id', v_id));
    SELECT * INTO v_place FROM public.storage_places WHERE id = v_id FOR UPDATE;
    IF v_place.id IS NULL THEN RAISE EXCEPTION 'Selected storage location was not found'; END IF;
    IF v_place.type NOT IN ('paddy_silo', 'mill_paddy_silo', 'godown', 'godown_silos', 'dryer', 'cooker', 'boiler', 'rice_silo', 'final_rice_silo') THEN
      RAISE EXCEPTION '% cannot hold grain', v_place.name;
    END IF;
    -- The same reading of "busy" as the cards: the activity, else the drying status.
    v_phase := lower(trim(COALESCE(NULLIF(trim(COALESCE(v_place.activity_status, '')), ''), v_place.drying_status, '')));
    IF v_phase NOT IN ('', 'holding', 'empty', 'available') THEN
      RAISE EXCEPTION '% is busy (%). Wait until it is free.', v_place.name, replace(v_phase, '_', ' ');
    END IF;
    IF v_place.type = 'dryer' AND v_place.dryer_operating_status = 'running' THEN
      RAISE EXCEPTION '% is busy (drying). Wait until it is free.', v_place.name;
    END IF;
    IF v_place.type IN ('cooker', 'boiler') AND EXISTS (
      SELECT 1 FROM public.cooker_operations AS op WHERE op.cooker_id = v_place.id AND op.status = 'cooking'
    ) THEN
      RAISE EXCEPTION '% is busy (running). Wait until it is free.', v_place.name;
    END IF;
    IF EXISTS (SELECT 1 FROM public.storage_location_locks AS held WHERE held.storage_place_id = v_place.id) THEN
      RAISE EXCEPTION '% is part of another movement that is not finished yet', v_place.name;
    END IF;
    -- Grain already on its way in takes its room too.
    v_free := CASE WHEN v_place.capacity IS NULL THEN v_left
      ELSE GREATEST(0, v_place.capacity - COALESCE(v_place.quantity, 0) - COALESCE(v_place.loading_qty_qtl, 0)) END;
    v_take := round(LEAST(v_left, v_free), 3);
    CONTINUE WHEN v_take <= 0;
    UPDATE public.storage_places
    SET activity_status = 'loading', loading_started_at = now(), loading_started_by = auth.uid(),
        loading_issue_id = NULL, loading_qty_qtl = COALESCE(loading_qty_qtl, 0) + v_take, loading_batti_id = p_batti_id,
        loading_process = v_process, loading_variety = NULLIF(trim(COALESCE(v_batch.variety, '')), '')
    WHERE id = v_id;
    v_dests := v_dests || jsonb_build_array(jsonb_build_object('place_id', v_id, 'quantity', v_take));
    v_names := v_names || v_place.name;
    v_first := COALESCE(v_first, v_id);
    v_left := v_left - v_take;
  END LOOP;
  IF v_left > 0.0001 THEN
    RAISE EXCEPTION 'The selected places cannot hold this truck: % ton has nowhere to go. Select more places.', round(v_left, 3);
  END IF;

  UPDATE public.paddy_intakes
  SET unload_started_at = now(), batti_id = p_batti_id, paddy_silo_id = v_first, unload_destinations = v_dests,
      lot_number = CASE WHEN p_lot_number IS NULL THEN lot_number ELSE NULLIF(trim(p_lot_number), '') END
  WHERE id = p_intake_id;
  UPDATE public.paddy_batches
  SET process = v_process, location = array_to_string(v_names, ', ')
  WHERE id = v_batch.id;
  RETURN v_dests;
END;
$function$;

REVOKE ALL ON FUNCTION public.start_direct_to_plant_unload(uuid, uuid[], uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.start_direct_to_plant_unload(uuid, uuid[], uuid, text, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.start_stored_unload(p_intake_id uuid, p_place_id uuid, p_lot_number text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_intake public.paddy_intakes%ROWTYPE;
  v_batch public.paddy_batches%ROWTYPE;
  v_place public.storage_places%ROWTYPE;
  v_qty numeric;
  v_held numeric;
  v_coming numeric;
BEGIN
  IF NOT public.is_staff(auth.uid()) THEN
    RAISE EXCEPTION 'Only mill staff can start an unload';
  END IF;
  SELECT * INTO v_intake FROM public.paddy_intakes WHERE id = p_intake_id FOR UPDATE;
  IF v_intake.id IS NULL THEN RAISE EXCEPTION 'Paddy intake not found'; END IF;
  IF v_intake.cancelled_at IS NOT NULL THEN RAISE EXCEPTION 'This unload was cancelled'; END IF;
  IF v_intake.unload_completed_at IS NOT NULL THEN RAISE EXCEPTION 'This unload is already completed'; END IF;
  IF v_intake.unload_started_at IS NOT NULL THEN RAISE EXCEPTION 'Unloading has already started for this truck'; END IF;
  SELECT * INTO v_batch FROM public.paddy_batches WHERE id = v_intake.batch_id FOR UPDATE;
  IF v_batch.id IS NULL THEN RAISE EXCEPTION 'Paddy batch not found'; END IF;
  IF v_batch.storage_choice IS DISTINCT FROM 'stored' THEN
    RAISE EXCEPTION 'This truck goes to the plant; select its places instead';
  END IF;
  IF p_place_id IS NULL THEN RAISE EXCEPTION 'Select where to unload'; END IF;
  SELECT * INTO v_place FROM public.storage_places WHERE id = p_place_id FOR UPDATE;
  IF v_place.id IS NULL THEN RAISE EXCEPTION 'Selected storage location was not found'; END IF;
  IF v_place.type NOT IN ('paddy_silo', 'mill_paddy_silo', 'godown', 'godown_silos', 'rice_silo', 'final_rice_silo') THEN
    RAISE EXCEPTION '% cannot store a truck directly', v_place.name;
  END IF;

  v_qty := GREATEST(0, COALESCE(v_intake.gross_weight_qtl, 0));
  v_held := COALESCE(v_place.quantity, (
    SELECT SUM(lot.quantity_qtl) FROM public.godown_lot_inventory AS lot WHERE lot.godown_id = v_place.id
  ), 0);
  v_coming := COALESCE(v_place.loading_qty_qtl, 0);
  IF v_place.capacity IS NOT NULL AND v_held + v_coming + v_qty > v_place.capacity + 0.0001 THEN
    RAISE EXCEPTION '% has room for only % ton', v_place.name,
      round(GREATEST(0, v_place.capacity - v_held - v_coming), 3);
  END IF;

  UPDATE public.storage_places
  SET activity_status = 'loading', loading_started_at = now(), loading_started_by = auth.uid(),
      loading_qty_qtl = v_coming + v_qty,
      loading_variety = COALESCE(NULLIF(trim(COALESCE(v_batch.variety, '')), ''), loading_variety)
  WHERE id = p_place_id;
  UPDATE public.paddy_intakes
  SET unload_started_at = now(), paddy_silo_id = p_place_id,
      lot_number = CASE WHEN p_lot_number IS NULL THEN lot_number ELSE NULLIF(trim(p_lot_number), '') END
  WHERE id = p_intake_id;
  UPDATE public.paddy_batches SET location = v_place.name WHERE id = v_batch.id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.complete_paddy_intake(p_intake_id uuid, p_tare numeric, p_deduction numeric, p_bag_size text DEFAULT NULL::text, p_number_of_bags integer DEFAULT NULL::integer, p_lot_number text DEFAULT NULL::text, p_remarks text DEFAULT NULL::text, p_process text DEFAULT NULL::text, p_batti_id uuid DEFAULT NULL::uuid, p_paddy_silo_id uuid DEFAULT NULL::uuid, p_start_location_id uuid DEFAULT NULL::uuid, p_storage_image_url text DEFAULT NULL::text, p_purchase_rate numeric DEFAULT NULL::numeric, p_set_purchase_rate boolean DEFAULT false, p_godown_plans jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_intake public.paddy_intakes%ROWTYPE;
  v_batch public.paddy_batches%ROWTYPE;
  v_is_stored_direct boolean;
  v_selected_silo_id uuid;
  v_physical_qty numeric;
  v_payable_qty numeric;
  v_current_qty numeric;
  v_capacity numeric;
  v_new_issue_id uuid;
  v_batch_issue_name text;
  v_current_email text;
  -- The places chosen at Start Unloading; when present they replace the single silo below.
  v_dests jsonb;
  v_many boolean;
  v_dest record;
  v_count integer;
  v_left numeric;
  v_take numeric;
  v_received numeric;
  v_landed jsonb := '[]'::jsonb;
  v_extra numeric := 0;
  v_place_name text;
  v_store_id uuid;
  v_store_type text;
  v_lot text;
  v_plan jsonb;
  v_place public.storage_places%ROWTYPE;
  v_reserved_id uuid;
  v_own numeric := 0;
  v_other numeric := 0;
  v_started timestamptz := clock_timestamp();
  v_process text;
  v_place_type text;
BEGIN
  IF NOT public.is_staff(auth.uid()) THEN
    RAISE EXCEPTION 'Only mill staff can complete an unload';
  END IF;

  SELECT * INTO v_intake
  FROM public.paddy_intakes
  WHERE id = p_intake_id
  FOR UPDATE;

  IF v_intake.id IS NULL THEN
    RAISE EXCEPTION 'Paddy intake not found';
  END IF;
  IF v_intake.unload_completed_at IS NOT NULL THEN
    RAISE EXCEPTION 'This unload is already completed';
  END IF;
  IF v_intake.cancelled_at IS NOT NULL THEN
    RAISE EXCEPTION 'This unload was cancelled and cannot be completed';
  END IF;

  SELECT * INTO v_batch
  FROM public.paddy_batches
  WHERE id = v_intake.batch_id
  FOR UPDATE;

  IF v_batch.id IS NULL THEN
    RAISE EXCEPTION 'Paddy batch not found';
  END IF;

  v_physical_qty := GREATEST(0, COALESCE(v_intake.gross_weight_qtl, 0) - COALESCE(p_tare, 0));
  -- The process given, else the batch's own, else the first process in the mill's list.
  v_process := COALESCE(
    NULLIF(trim(COALESCE(p_process, '')), ''),
    NULLIF(trim(COALESCE(v_batch.process::text, '')), ''),
    public.default_process_key()
  );
  -- Details left over from an earlier try at this same unload are not reused.
  DELETE FROM public.godown_arrival_plans WHERE workflow_id = p_intake_id;

  -- What goes into each godown (lot, product, variety) is saved in this same step, so a
  -- completion that fails leaves no plan behind.
  IF p_godown_plans IS NOT NULL AND jsonb_typeof(p_godown_plans) = 'array' THEN
    FOR v_plan IN SELECT value FROM jsonb_array_elements(p_godown_plans) LOOP
      PERFORM public.plan_godown_arrival(
        (v_plan->>'godown_id')::uuid,
        v_plan->>'lot_number',
        COALESCE(NULLIF(v_plan->>'product', ''), 'paddy')::public.product_type,
        v_plan->>'variety',
        COALESCE(NULLIF(v_plan->>'quantity', '')::numeric, v_physical_qty),
        v_batch.id,
        COALESCE(NULLIF(v_plan->>'source', ''), 'Truck intake')
      );
    END LOOP;
    -- The details belong to this truck only: another arrival into the same godown never takes them.
    UPDATE public.godown_arrival_plans
    SET workflow_type = 'intake_unload', workflow_id = p_intake_id
    WHERE workflow_id IS NULL
      AND created_by IS NOT DISTINCT FROM auth.uid()
      AND created_at >= v_started
      AND paddy_batch_id = v_batch.id;
  END IF;
  PERFORM set_config('app.godown_arrival_workflow', p_intake_id::text, true);
  v_payable_qty := GREATEST(0, v_physical_qty - COALESCE(p_deduction, 0));
  v_is_stored_direct := v_batch.storage_choice = 'stored';
  v_dests := v_intake.unload_destinations;
  v_many := NOT v_is_stored_direct AND v_dests IS NOT NULL
    AND jsonb_typeof(v_dests) = 'array' AND jsonb_array_length(v_dests) > 0;
  v_selected_silo_id := CASE
    WHEN v_is_stored_direct THEN p_paddy_silo_id
    WHEN v_many THEN v_intake.paddy_silo_id
    ELSE COALESCE(p_paddy_silo_id, p_start_location_id)
  END;

  UPDATE public.paddy_batches
  SET net_quantity_qtl = v_physical_qty,
      remaining_qtl = v_physical_qty,
      status = CASE
        WHEN v_batch.storage_choice IN ('drying', 'direct_production') THEN 'in_production'::batch_status
        ELSE 'available'::batch_status
      END,
      storage_image_url = p_storage_image_url,
      bag_size = p_bag_size
  WHERE id = v_batch.id;

  UPDATE public.paddy_intakes
  SET tare_weight_qtl = COALESCE(p_tare, 0),
      deduction_qtl = COALESCE(p_deduction, 0),
      net_quantity_qtl = v_physical_qty,
      bag_size = p_bag_size,
      number_of_bags = p_number_of_bags,
      lot_number = NULLIF(trim(COALESCE(p_lot_number, '')), ''),
      remarks = p_remarks,
      -- The rate is saved with the completion, never ahead of it.
      purchase_rate_qtl = CASE WHEN p_set_purchase_rate THEN p_purchase_rate ELSE purchase_rate_qtl END,
      unload_completed_at = now(),
      batti_id = p_batti_id,
      paddy_silo_id = CASE WHEN v_is_stored_direct THEN COALESCE(p_paddy_silo_id, p_start_location_id, paddy_silo_id) ELSE v_selected_silo_id END
  WHERE id = p_intake_id;

  IF NOT v_is_stored_direct AND NOT v_many AND v_selected_silo_id IS NOT NULL THEN
    SELECT COALESCE(sp.quantity, 0), sp.capacity, COALESCE(sp.loading_qty_qtl, 0), sp.name
    INTO v_current_qty, v_capacity, v_other, v_place_name
    FROM public.storage_places sp
    WHERE sp.id = v_selected_silo_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Selected paddy silo was not found';
    END IF;

    -- This truck reserved nothing here, so everything on its way in belongs to other loads.
    IF v_capacity IS NOT NULL AND v_current_qty + v_other + v_physical_qty > v_capacity + 0.0005 THEN
      RAISE EXCEPTION '% has room for only % ton', v_place_name,
        round(GREATEST(0, v_capacity - v_current_qty - v_other), 3);
    END IF;

    UPDATE public.storage_places sp
    SET quantity = v_current_qty + v_physical_qty,
        loaded_at = now(),
        activity_status = CASE WHEN v_other > 0.0005 THEN sp.activity_status ELSE 'holding' END
    WHERE sp.id = v_selected_silo_id;
    v_other := 0;
  END IF;

  -- A Stored Directly truck: the place it was unloaded into stops loading and now holds the
  -- weighed quantity, kept by lot. Issuing the batch from Batches takes it out again
  -- (sync_stored_stock_on_issue).
  IF v_is_stored_direct THEN
    v_store_id := COALESCE(p_paddy_silo_id, p_start_location_id, v_intake.paddy_silo_id);
    -- The place reserved at Start Unloading; older trucks only kept its name on the batch.
    v_reserved_id := CASE WHEN v_intake.unload_started_at IS NULL THEN NULL ELSE COALESCE(
      v_intake.paddy_silo_id,
      (SELECT sp.id FROM public.storage_places sp WHERE sp.name = v_batch.location ORDER BY sp.id LIMIT 1)
    ) END;
    PERFORM 1 FROM public.storage_places sp
    WHERE sp.id IN (v_store_id, v_reserved_id) ORDER BY sp.id FOR UPDATE;
    -- Unloaded somewhere else than reserved: the reserved place gets its room back.
    IF v_reserved_id IS NOT NULL AND v_reserved_id IS DISTINCT FROM v_store_id THEN
      PERFORM public.release_place_loading(v_reserved_id, v_intake.gross_weight_qtl);
    END IF;
    IF v_store_id IS NOT NULL THEN
      SELECT * INTO v_place FROM public.storage_places sp WHERE sp.id = v_store_id FOR UPDATE;
      v_store_type := v_place.type;
    END IF;
    IF v_store_type IS NOT NULL THEN
      v_own := CASE WHEN v_reserved_id = v_store_id THEN COALESCE(v_intake.gross_weight_qtl, 0) ELSE 0 END;
      -- Other loads still on their way in keep their room.
      v_other := GREATEST(0, COALESCE(v_place.loading_qty_qtl, 0) - v_own);
      v_current_qty := COALESCE(v_place.quantity, (
        SELECT SUM(lot.quantity_qtl) FROM public.godown_lot_inventory AS lot WHERE lot.godown_id = v_place.id
      ), 0);
      IF v_place.capacity IS NOT NULL AND v_current_qty + v_other + v_physical_qty > v_place.capacity + 0.0005 THEN
        RAISE EXCEPTION '% has room for only % ton', v_place.name,
          round(GREATEST(0, v_place.capacity - v_current_qty - v_other), 3);
      END IF;
      UPDATE public.storage_places sp
      SET quantity = v_current_qty + v_physical_qty,
          loaded_at = now(),
          loading_completed_by = auth.uid()
      WHERE sp.id = v_store_id;
      PERFORM public.release_place_loading(v_store_id, v_own);
      UPDATE public.storage_places sp SET activity_status = 'holding'
      WHERE sp.id = v_store_id AND COALESCE(sp.activity_status, '') = '' AND COALESCE(sp.quantity, 0) > 0;
      IF v_physical_qty > 0 THEN
        v_lot := COALESCE(NULLIF(trim(COALESCE(p_lot_number, '')), ''), '—');
        INSERT INTO public.godown_lots (lot_number, storage_place_id, batch_id, quantity)
        VALUES (v_lot, v_store_id, v_batch.id, v_physical_qty);
        IF v_store_type IN ('godown', 'godown_silos') THEN
          IF NOT EXISTS (
            SELECT 1 FROM public.godown_arrival_plans gp
            WHERE gp.godown_id = v_store_id AND gp.workflow_id = p_intake_id
          ) THEN
            RAISE EXCEPTION 'Enter the lot number for %', v_place.name;
          END IF;
          INSERT INTO public.godown_lot_inventory (godown_id, lot_number, quantity_qtl)
          VALUES (v_store_id, v_lot, v_physical_qty)
          ON CONFLICT (godown_id, lot_number) DO UPDATE
          SET quantity_qtl = godown_lot_inventory.quantity_qtl + EXCLUDED.quantity_qtl, updated_at = now();
        END IF;
      END IF;
    END IF;
  END IF;

  IF v_batch.storage_choice IN ('drying', 'direct_production') THEN
    IF v_process IS NULL THEN
      RAISE EXCEPTION 'Select the actual process before completing the unload';
    END IF;
    SELECT email INTO v_current_email FROM public.profiles WHERE id = auth.uid();

    SELECT public.get_next_input_batch_name() INTO v_batch_issue_name;
    IF v_batch_issue_name IS NULL OR trim(v_batch_issue_name) = '' THEN
      v_batch_issue_name := 'INPUT BATCH 1';
    END IF;

    UPDATE public.paddy_batches
    SET remaining_qtl = GREATEST(0, v_physical_qty - v_physical_qty),
        status = 'in_production'::batch_status
    WHERE id = v_batch.id;

    INSERT INTO public.paddy_issued_for_production (
      batch_id,
      issued_qty,
      issued_date,
      issue_name,
      issued_by_email,
      issued_at,
      process,
      auto_issued
    )
    VALUES (
      v_batch.id,
      v_physical_qty,
      now(),
      v_batch_issue_name,
      v_current_email,
      now(),
      v_process,
      true
    )
    RETURNING id INTO v_new_issue_id;

    IF p_paddy_silo_id IS NOT NULL AND NOT v_is_stored_direct AND NOT v_many THEN
      INSERT INTO public.drying_events (
        dryer_id,
        paddy_silo_id,
        unload_silo_id,
        qty,
        status,
        created_at,
        paddy_issued_for_production_id
      )
      VALUES (
        NULL,
        NULL,
        p_paddy_silo_id,
        v_physical_qty,
        'issued_to_production',
        now(),
        v_new_issue_id
      );
    END IF;

    PERFORM public.record_input_batch_event(
      v_new_issue_id,
      'issued_to_production',
      'Issued to production: ' || COALESCE(v_batch.batch_number::text, 'batch') || ' — ' || v_physical_qty,
      jsonb_build_object(
        'issue_name', v_batch_issue_name,
        'issued_qty', v_physical_qty,
        'batch_id', v_batch.id,
        'batch_number', v_batch.batch_number
      )
    );
  END IF;

  -- The weighed quantity fills the chosen places in the order they were picked; the last one
  -- takes whatever is left. Each place then receives it less its deductions, plus its additions.
  IF v_many THEN
    v_left := v_physical_qty;
    v_count := jsonb_array_length(v_dests);
    -- Every place of the truck is locked in one fixed order before any of them is filled.
    PERFORM 1 FROM public.storage_places sp
    WHERE sp.id IN (
      SELECT NULLIF(item.value->>'place_id', '')::uuid FROM jsonb_array_elements(v_dests) AS item(value)
    )
    ORDER BY sp.id FOR UPDATE;
    FOR v_dest IN
      SELECT (item.value->>'place_id')::uuid AS place_id,
             COALESCE((item.value->>'quantity')::numeric, 0) AS reserved,
             item.ordinality AS position
      FROM jsonb_array_elements(v_dests) WITH ORDINALITY AS item(value, ordinality)
      ORDER BY item.ordinality
    LOOP
      v_take := CASE WHEN v_dest.position = v_count THEN v_left ELSE LEAST(v_left, v_dest.reserved) END;
      v_take := GREATEST(0, round(v_take, 3));
      v_left := v_left - v_take;
      v_received := v_take;
      IF v_take > 0 THEN
        v_received := public.take_transfer_adjustments('direct_to_plant', p_intake_id, v_dest.place_id, v_take,
          jsonb_build_object('paddy_issued_for_production_id', v_new_issue_id));
      END IF;
      -- An addition must still fit: the place was only reserved for what the truck carried.
      SELECT sp.name, sp.capacity, COALESCE(sp.quantity, 0),
             GREATEST(0, COALESCE(sp.loading_qty_qtl, 0) - v_dest.reserved), sp.type
      INTO v_place_name, v_capacity, v_current_qty, v_other, v_place_type
      FROM public.storage_places sp WHERE sp.id = v_dest.place_id FOR UPDATE;
      IF v_capacity IS NOT NULL AND v_current_qty + v_other + v_received > v_capacity + 0.0005 THEN
        RAISE EXCEPTION '% cannot take % ton: only % ton of space is left there. Reduce the addition.',
          COALESCE(v_place_name, 'The selected place'), round(v_received, 3),
          round(GREATEST(0, v_capacity - v_current_qty - v_other), 3);
      END IF;
      IF v_place_type IN ('godown', 'godown_silos') AND v_received > 0 AND NOT EXISTS (
        SELECT 1 FROM public.godown_arrival_plans gp
        WHERE gp.godown_id = v_dest.place_id AND gp.workflow_id = p_intake_id
      ) THEN
        RAISE EXCEPTION 'Enter the lot number for %', COALESCE(v_place_name, 'the godown');
      END IF;
      v_extra := v_extra + (v_received - v_take);
      PERFORM public.land_intake_in_place(
        v_dest.place_id, v_new_issue_id, v_batch.id, v_received,
        v_process, v_batch.variety, p_lot_number,
        v_dest.reserved
      );
      v_landed := v_landed || jsonb_build_array(jsonb_build_object(
        'place_id', v_dest.place_id, 'quantity', v_received, 'reserved', v_dest.reserved,
        'sent', v_take, 'received', v_received));
    END LOOP;
    -- From here on the truck's places show what each one really received, not the gross reserved.
    UPDATE public.paddy_intakes SET unload_destinations = v_landed WHERE id = p_intake_id;
    IF v_extra <> 0 AND v_batch.storage_choice <> 'direct_production' THEN
      UPDATE public.inventory SET quantity_qtl = quantity_qtl + v_extra, updated_at = now() WHERE product = 'paddy';
    END IF;
  END IF;

  DELETE FROM public.godown_arrival_plans WHERE workflow_id = p_intake_id;
  PERFORM set_config('app.godown_arrival_workflow', '', true);

  RETURN jsonb_build_object(
    'intake_id', v_intake.id,
    'batch_id', v_batch.id,
    'selected_silo_id', v_selected_silo_id,
    'physical_quantity', v_physical_qty,
    'payable_quantity', v_payable_qty,
    'issued_id', v_new_issue_id,
    'destinations', v_landed
  );
END;
$function$;

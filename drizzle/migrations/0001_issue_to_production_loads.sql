-- Issue to Production: every load is tied to the records it created, so it can be completed
-- or cancelled on its own and never mixes with another load heading into the same place.
ALTER TABLE public.production_runs
  ADD COLUMN IF NOT EXISTS loading_place_id uuid REFERENCES public.storage_places(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS loading_workflow_id uuid,
  ADD COLUMN IF NOT EXISTS arrived_qtl numeric(12,3),
  ADD COLUMN IF NOT EXISTS arrived_at timestamptz;
COMMENT ON COLUMN public.production_runs.loading_place_id IS 'The place this part of the issue was loaded into, whatever its kind.';
COMMENT ON COLUMN public.production_runs.loading_workflow_id IS 'One Issue to Production; its godown details carry the same id.';
COMMENT ON COLUMN public.production_runs.arrived_qtl IS 'What arrived after the deductions and additions; paddy_used_qtl stays what left the input batch.';
COMMENT ON COLUMN public.production_runs.arrived_at IS 'When the load was completed; empty while a load with a loading_place_id is still on its way.';
CREATE INDEX IF NOT EXISTS idx_production_runs_loading_place_id ON public.production_runs (loading_place_id);
CREATE INDEX IF NOT EXISTS idx_production_runs_loading_workflow_id ON public.production_runs (loading_workflow_id);

DROP FUNCTION IF EXISTS public.record_silo_loading_start(uuid, uuid, numeric, uuid, text, text);

CREATE OR REPLACE FUNCTION public.transfer_destination_allowed(p_source_type text, p_destination_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_type text;
  v_types text[];
  v_excluded uuid[];
BEGIN
  SELECT place.type INTO v_type FROM public.storage_places AS place WHERE place.id = p_destination_id;
  IF v_type IS NULL THEN
    RETURN false;
  END IF;
  SELECT rule.destination_types, rule.excluded_ids INTO v_types, v_excluded
  FROM public.transfer_destination_rules AS rule WHERE rule.source_type = p_source_type;
  IF NOT FOUND THEN
    v_types := CASE p_source_type
      WHEN 'godown' THEN '{}'::text[]
      WHEN 'godown_silos' THEN '{}'::text[]
      WHEN 'final_rice_silo' THEN '{}'::text[]
      WHEN 'paddy_silo' THEN ARRAY['dryer', 'cooker', 'boiler']
      WHEN 'mill_paddy_silo' THEN ARRAY['cooker', 'boiler']
      WHEN 'dryer' THEN ARRAY['paddy_silo', 'mill_paddy_silo', 'godown_silos', 'cooker', 'boiler']
      WHEN 'cooker' THEN ARRAY['paddy_silo', 'mill_paddy_silo', 'godown_silos', 'cooker', 'rice_silo', 'final_rice_silo']
      WHEN 'boiler' THEN ARRAY['paddy_silo', 'mill_paddy_silo', 'godown_silos', 'cooker', 'rice_silo', 'final_rice_silo']
      WHEN 'rice_silo' THEN ARRAY['rice_silo', 'final_rice_silo']
      WHEN 'mill' THEN ARRAY['rice_silo']
      WHEN 'issue_to_production' THEN ARRAY['paddy_silo']
    END;
    -- A kind of container Settings has no list for is never narrowed.
    IF v_types IS NULL THEN
      RETURN true;
    END IF;
  END IF;
  RETURN v_type = ANY (v_types) AND NOT (p_destination_id = ANY (COALESCE(v_excluded, '{}'::uuid[])));
END;
$function$;

CREATE OR REPLACE FUNCTION public.assert_place_can_receive_load(p_place_id uuid, p_quantity numeric)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_place public.storage_places;
  v_phase text;
  v_room numeric;
BEGIN
  SELECT * INTO v_place FROM public.storage_places WHERE id = p_place_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This place does not exist';
  END IF;
  IF COALESCE(p_quantity, 0) <= 0 THEN
    RAISE EXCEPTION 'Enter a quantity for %', v_place.name;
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
  -- Loads already on their way in take up room too, the same as the screen counts it.
  v_room := v_place.capacity - COALESCE(v_place.quantity, 0) - COALESCE(v_place.loading_qty_qtl, 0);
  IF v_place.capacity IS NOT NULL AND COALESCE(p_quantity, 0) > v_room + 0.0001 THEN
    RAISE EXCEPTION '% has room for only % ton', v_place.name, round(GREATEST(v_room, 0), 3);
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.start_issue_to_production(p_shares jsonb, p_run_date date, p_batti_id uuid, p_process text, p_variety text, p_godown_plans jsonb DEFAULT NULL::jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_place record;
  v_share record;
  v_issue public.paddy_issued_for_production;
  v_type text;
  v_plan jsonb;
  v_name text;
  v_process text;
  v_workflow uuid := gen_random_uuid();
  v_started timestamptz := clock_timestamp();
BEGIN
  IF NOT public.is_staff(auth.uid()) THEN
    RAISE EXCEPTION 'Only mill staff can issue to production';
  END IF;
  IF jsonb_typeof(p_shares) IS DISTINCT FROM 'array' OR jsonb_array_length(p_shares) = 0 THEN
    RAISE EXCEPTION 'Choose where the paddy goes';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_shares) AS share
    WHERE COALESCE(NULLIF(share->>'quantity', '')::numeric, 0) <= 0
       OR NULLIF(share->>'place_id', '') IS NULL OR NULLIF(share->>'issue_id', '') IS NULL
  ) THEN
    RAISE EXCEPTION 'Every part of the issue needs a place, an input batch and a quantity';
  END IF;

  -- Every place first, in a fixed order, so nothing is saved when one cannot take its share.
  FOR v_place IN
    SELECT (share->>'place_id')::uuid AS place_id, SUM((share->>'quantity')::numeric) AS quantity
    FROM jsonb_array_elements(p_shares) AS share
    GROUP BY 1 ORDER BY 1
  LOOP
    PERFORM public.assert_place_can_receive_load(v_place.place_id, v_place.quantity);
    SELECT sp.name, sp.type INTO v_name, v_type FROM public.storage_places AS sp WHERE sp.id = v_place.place_id;
    IF NOT public.transfer_destination_allowed('issue_to_production', v_place.place_id) THEN
      RAISE EXCEPTION 'Settings does not allow Issue to Production into %', v_name;
    END IF;
    IF EXISTS (
      SELECT 1 FROM public.production_runs AS run
      WHERE run.loading_place_id = v_place.place_id AND run.arrived_at IS NULL
    ) THEN
      RAISE EXCEPTION '% is still loading another issue', v_name;
    END IF;
    -- A godown keeps its grain by lot, so an issue into one needs its lot details.
    IF v_type IN ('godown', 'godown_silos') AND NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements(
        CASE WHEN jsonb_typeof(p_godown_plans) = 'array' THEN p_godown_plans ELSE '[]'::jsonb END) AS plan
      WHERE NULLIF(plan->>'godown_id', '')::uuid = v_place.place_id
        AND NULLIF(trim(COALESCE(plan->>'lot_number', '')), '') IS NOT NULL
    ) THEN
      RAISE EXCEPTION 'Enter the lot number for %', v_name;
    END IF;
  END LOOP;
  -- The input batches too, in one fixed order.
  PERFORM 1 FROM public.paddy_issued_for_production
  WHERE id IN (SELECT (share->>'issue_id')::uuid FROM jsonb_array_elements(p_shares) AS share)
  ORDER BY id
  FOR UPDATE;

  FOR v_share IN
    SELECT (share->>'issue_id')::uuid AS issue_id, (share->>'place_id')::uuid AS place_id,
           (share->>'quantity')::numeric AS quantity
    FROM jsonb_array_elements(p_shares) WITH ORDINALITY AS item(share, position)
    ORDER BY position
  LOOP
    SELECT * INTO v_issue FROM public.paddy_issued_for_production WHERE id = v_share.issue_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Input batch not found';
    END IF;
    IF v_share.quantity > COALESCE(v_issue.issued_qty, 0) - COALESCE(v_issue.used_qty, 0) + 0.0001 THEN
      RAISE EXCEPTION 'Only % ton is left in %',
        round(GREATEST(COALESCE(v_issue.issued_qty, 0) - COALESCE(v_issue.used_qty, 0), 0), 3),
        COALESCE(v_issue.issue_name, 'this input batch');
    END IF;
    SELECT sp.type INTO v_type FROM public.storage_places AS sp WHERE sp.id = v_share.place_id;
    v_process := COALESCE(NULLIF(trim(COALESCE(v_issue.process, '')), ''), NULLIF(trim(COALESCE(p_process, '')), ''), public.default_process_key());
    IF v_process IS NULL THEN
      RAISE EXCEPTION 'Add a process in Settings before issuing to production';
    END IF;
    INSERT INTO public.production_runs(
      run_date, batch_id, paddy_issued_for_production_id, paddy_silo_id, batti_id, process,
      paddy_used_qtl, rice_qtl, bran_qtl, broken_rice_qtl, husk_qtl, notes, created_by,
      loading_place_id, loading_workflow_id
    ) VALUES (
      COALESCE(p_run_date, CURRENT_DATE), v_issue.batch_id, v_issue.id,
      -- Only a paddy silo reads its lots from this record; other kinds get an arrival in the
      -- movement record when the load is completed.
      CASE WHEN v_type = 'paddy_silo' THEN v_share.place_id ELSE NULL END,
      p_batti_id,
      v_process,
      v_share.quantity, 0, 0, 0, 0, NULL, auth.uid(),
      v_share.place_id, v_workflow
    );
  END LOOP;

  -- Each place is marked with the input batch that sends it the most.
  FOR v_place IN
    SELECT DISTINCT ON (totals.place_id) totals.place_id, totals.issue_id,
           SUM(totals.quantity) OVER (PARTITION BY totals.place_id) AS quantity
    FROM (
      SELECT (share->>'place_id')::uuid AS place_id, (share->>'issue_id')::uuid AS issue_id,
             SUM((share->>'quantity')::numeric) AS quantity
      FROM jsonb_array_elements(p_shares) AS share
      GROUP BY 1, 2
    ) AS totals
    ORDER BY totals.place_id, totals.quantity DESC, totals.issue_id
  LOOP
    UPDATE public.storage_places AS sp
    SET activity_status = 'loading',
        loading_started_at = now(),
        loading_issue_id = v_place.issue_id,
        loading_qty_qtl = COALESCE(sp.loading_qty_qtl, 0) + v_place.quantity,
        loading_batti_id = p_batti_id,
        -- Grain already in the place keeps its name; this load names it only when it is empty.
        loading_process = CASE WHEN COALESCE(sp.quantity, 0) > 0.0001 AND NULLIF(sp.loading_process, '') IS NOT NULL
          THEN sp.loading_process ELSE NULLIF(trim(COALESCE(p_process, '')), '') END,
        loading_variety = CASE WHEN COALESCE(sp.quantity, 0) > 0.0001 AND NULLIF(sp.loading_variety, '') IS NOT NULL
          THEN sp.loading_variety ELSE NULLIF(trim(COALESCE(p_variety, '')), '') END,
        loading_started_by = auth.uid()
    WHERE sp.id = v_place.place_id;
  END LOOP;

  -- What goes into each godown (lot, product, variety) is saved in this same step, so an
  -- issue that is refused leaves no plan behind.
  IF p_godown_plans IS NOT NULL AND jsonb_typeof(p_godown_plans) = 'array' THEN
    FOR v_plan IN
      SELECT entry AS value FROM jsonb_array_elements(p_godown_plans) AS entry
      WHERE EXISTS (SELECT 1 FROM jsonb_array_elements(p_shares) AS share
                    WHERE share->>'place_id' = entry->>'godown_id')
    LOOP
      PERFORM public.plan_godown_arrival(
        (v_plan->>'godown_id')::uuid,
        v_plan->>'lot_number',
        COALESCE(NULLIF(v_plan->>'product', ''), 'paddy')::public.product_type,
        v_plan->>'variety',
        COALESCE(NULLIF(v_plan->>'quantity', '')::numeric, 0),
        NULLIF(v_plan->>'paddy_batch_id', '')::uuid,
        COALESCE(NULLIF(v_plan->>'source', ''), 'Issue to Production')
      );
    END LOOP;
    -- They are tied to this issue, so no other arrival can take them.
    UPDATE public.godown_arrival_plans AS plan
    SET workflow_type = 'issue_to_production', workflow_id = v_workflow
    WHERE plan.workflow_id IS NULL
      AND plan.created_by IS NOT DISTINCT FROM auth.uid()
      AND plan.created_at >= v_started
      AND plan.godown_id IN (SELECT (share->>'place_id')::uuid FROM jsonb_array_elements(p_shares) AS share);
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.complete_silo_loading(silo_id uuid, expected_issue_id uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_issue_id uuid;
  v_workflow uuid;
  v_qty_qtl numeric;
  v_run record;
  v_type text;
  v_process text;
  v_variety text;
  v_lot text;
  v_machine boolean;
  v_batch_id uuid;
  v_plant_batch_id uuid;
  v_loaded numeric;
  v_other numeric;
  v_name text;
  v_capacity numeric;
  v_quantity numeric;
  v_sent_sum numeric := 0;
  v_arrived_sum numeric := 0;
  v_arrived numeric;
BEGIN
  IF NOT public.is_staff(auth.uid()) THEN
    RAISE EXCEPTION 'Only mill staff can complete a load';
  END IF;
  SELECT sp.loading_issue_id, sp.type, sp.loading_process, sp.loading_variety, sp.name, sp.capacity,
         COALESCE(sp.quantity, (
           SELECT SUM(lot.quantity_qtl) FROM public.godown_lot_inventory AS lot WHERE lot.godown_id = sp.id
         ), 0),
         COALESCE(sp.loading_qty_qtl, 0)
  INTO v_issue_id, v_type, v_process, v_variety, v_name, v_capacity, v_quantity, v_other
  FROM public.storage_places sp
  WHERE sp.id = silo_id
  FOR UPDATE;

  -- What this issue sent here is read from its own records, never from the place's total,
  -- which also counts other loads on their way in.
  SELECT SUM(run.paddy_used_qtl), (array_agg(run.loading_workflow_id))[1]
  INTO v_loaded, v_workflow
  FROM public.production_runs AS run
  WHERE run.loading_place_id = silo_id AND run.arrived_at IS NULL;
  IF v_loaded IS NULL OR v_issue_id IS NULL
     OR (expected_issue_id IS NOT NULL AND v_issue_id IS DISTINCT FROM expected_issue_id) THEN
    RAISE EXCEPTION 'This load was already completed or cancelled';
  END IF;
  v_other := GREATEST(0, v_other - v_loaded);
  IF v_other <= 0.0005 THEN v_other := 0; END IF;
  v_machine := v_type IN ('dryer', 'cooker', 'boiler');
  -- The load's own process and variety; the place may already be named after other grain.
  SELECT COALESCE((array_agg(run.process ORDER BY run.paddy_used_qtl DESC, run.id))[1], v_process),
         COALESCE(string_agg(DISTINCT NULLIF(trim(batch.variety), ''), ', '), v_variety)
  INTO v_process, v_variety
  FROM public.production_runs AS run
  JOIN public.paddy_batches AS batch ON batch.id = run.batch_id
  WHERE run.loading_place_id = silo_id AND run.arrived_at IS NULL;

  -- What arrives after the deductions and additions entered on the loading card.
  v_qty_qtl := public.take_transfer_adjustments('issue_to_production', v_issue_id, silo_id, v_loaded,
    jsonb_build_object('paddy_issued_for_production_id', v_issue_id));
  -- Nothing lands while the place is part of another unfinished movement.
  IF EXISTS (SELECT 1 FROM public.storage_location_locks AS held WHERE held.storage_place_id = silo_id) THEN
    RAISE EXCEPTION '% is part of another movement that is not finished yet', v_name;
  END IF;
  -- Room is checked on what arrives, beside the other loads on their way in.
  IF v_capacity IS NOT NULL AND v_quantity + v_other + v_qty_qtl > v_capacity + 0.0001 THEN
    RAISE EXCEPTION '% has room for only % ton, but % ton would arrive. Reduce the additions.',
      v_name, round(GREATEST(v_capacity - v_quantity - v_other, 0), 3), round(v_qty_qtl, 3);
  END IF;
  IF v_type IN ('godown', 'godown_silos') AND NOT EXISTS (
    SELECT 1 FROM public.godown_arrival_plans AS plan
    WHERE plan.godown_id = silo_id AND plan.workflow_id = v_workflow
  ) THEN
    RAISE EXCEPTION 'The lot details for % are missing. Cancel this load and issue it again.', v_name;
  END IF;

  UPDATE public.storage_places sp
  SET quantity = v_quantity + v_qty_qtl,
      loaded_at = now(),
      loading_completed_by = auth.uid(),
      loading_issue_id = NULL,
      loading_batti_id = NULL
  WHERE sp.id = silo_id;
  PERFORM public.release_place_loading(silo_id, v_loaded);

  -- What arrived is kept beside what left the input batch, shared out over its records.
  FOR v_run IN
    SELECT run.id, run.paddy_used_qtl FROM public.production_runs AS run
    WHERE run.loading_place_id = silo_id AND run.arrived_at IS NULL
    ORDER BY run.created_at, run.id
    FOR UPDATE
  LOOP
    v_sent_sum := v_sent_sum + v_run.paddy_used_qtl;
    v_arrived := CASE WHEN v_sent_sum >= v_loaded - 0.0000001 THEN GREATEST(0, v_qty_qtl - v_arrived_sum)
      ELSE LEAST(round(v_run.paddy_used_qtl * v_qty_qtl / v_loaded, 3), GREATEST(0, v_qty_qtl - v_arrived_sum)) END;
    v_arrived_sum := v_arrived_sum + v_arrived;
    UPDATE public.production_runs SET arrived_qtl = v_arrived, arrived_at = now() WHERE id = v_run.id;
  END LOOP;

  -- A paddy silo reads its lots from the issue's production records. Any other kind of
  -- container gets an arrival in the movement record instead, like every other load into it.
  IF v_machine THEN
    -- A dryer, cooker or boiler holds the paddy like any other load into it: the machine
    -- shows it, and it waits there as a load the machine can start in Plant.
    UPDATE public.storage_places AS sp
    SET activity_status = CASE
          -- Another load on its way in, or grain still leaving, keeps its status.
          WHEN lower(COALESCE(sp.activity_status, '')) IN ('loading', 'unloading') THEN sp.activity_status
          WHEN sp.type = 'dryer' AND sp.dryer_operating_status = 'running' THEN 'drying'
          WHEN sp.type <> 'dryer' AND EXISTS (
            SELECT 1 FROM public.cooker_operations AS op
            WHERE op.cooker_id = sp.id AND op.status = 'cooking'
          ) THEN 'cooking'
          ELSE 'holding'
        END,
        drying_status = CASE
          WHEN sp.type = 'dryer' AND sp.dryer_operating_status IS DISTINCT FROM 'running'
            AND COALESCE(sp.unloading_qty, 0) <= 0.0001 THEN 'holding'
          ELSE sp.drying_status
        END
    WHERE sp.id = silo_id;
    IF COALESCE(v_qty_qtl, 0) > 0 THEN
      SELECT issue.batch_id INTO v_batch_id
      FROM public.paddy_issued_for_production AS issue WHERE issue.id = v_issue_id;
      v_plant_batch_id := gen_random_uuid();
      INSERT INTO public.plant_batches(
        id, drying_session_id, plant_batch_number, originating_issue_id,
        source_batch_type, source_batch_id, issued_quantity, lifecycle_version
      ) VALUES (
        v_plant_batch_id, 'clean-issue-' || gen_random_uuid()::text, nextval('public.plant_batch_seq'),
        v_issue_id, 'paddy_batch', v_batch_id, v_qty_qtl, 'clean_v1'
      );
      IF v_type = 'dryer' THEN
        INSERT INTO public.dryer_holding_entries(dryer_id, plant_batch_id, quantity, status, entered_at, transferred_at)
        VALUES (silo_id, v_plant_batch_id, v_qty_qtl, 'open', now(), now());
      ELSE
        INSERT INTO public.cooker_holding_entries(cooker_id, plant_batch_id, quantity, status, entered_at, transferred_at)
        VALUES (silo_id, v_plant_batch_id, v_qty_qtl, 'open', now(), now());
      END IF;
      INSERT INTO public.plant_batch_source_allocations(
        plant_batch_id, source_silo_id, source_batch_type, source_batch_id, source_issue_id, quantity
      ) VALUES (
        v_plant_batch_id, NULL, 'paddy_batch', v_batch_id, v_issue_id, v_qty_qtl
      );
      -- The arrival in the movement record, so every screen can name what the machine holds.
      INSERT INTO public.drying_events(
        unload_silo_id, qty, status, created_at, unloaded_at, process, variety,
        paddy_issued_for_production_id, plant_batch_id
      ) VALUES (
        silo_id, v_qty_qtl, 'unloaded', now(), now(),
        NULLIF(trim(COALESCE(v_process, '')), ''), NULLIF(trim(COALESCE(v_variety, '')), ''),
        v_issue_id, v_plant_batch_id
      );
    END IF;
  ELSIF v_type IS DISTINCT FROM 'paddy_silo' AND COALESCE(v_qty_qtl, 0) > 0 THEN
    INSERT INTO public.drying_events(
      unload_silo_id, qty, status, created_at, unloaded_at, process, variety,
      paddy_issued_for_production_id
    ) VALUES (
      silo_id, v_qty_qtl, 'unloaded', now(), now(),
      NULLIF(trim(COALESCE(v_process, '')), ''), NULLIF(trim(COALESCE(v_variety, '')), ''),
      v_issue_id
    );
    IF v_type IN ('godown', 'godown_silos') THEN
      SELECT NULLIF(trim(intake.lot_number), '') INTO v_lot
      FROM public.paddy_issued_for_production AS issue
      JOIN public.paddy_intakes AS intake ON intake.batch_id = issue.batch_id
      WHERE issue.id = v_issue_id AND NULLIF(trim(intake.lot_number), '') IS NOT NULL
      LIMIT 1;
      -- The lot, product and variety entered for this very issue.
      PERFORM set_config('app.godown_arrival_workflow', v_workflow::text, true);
      INSERT INTO public.godown_lot_inventory (godown_id, lot_number, quantity_qtl)
      VALUES (silo_id, COALESCE(v_lot, '—'), v_qty_qtl)
      ON CONFLICT (godown_id, lot_number) DO UPDATE
      SET quantity_qtl = godown_lot_inventory.quantity_qtl + EXCLUDED.quantity_qtl,
          updated_at = now();
      PERFORM set_config('app.godown_arrival_workflow', '', true);
      DELETE FROM public.godown_arrival_plans WHERE workflow_id = v_workflow AND godown_id = silo_id;
    END IF;
  END IF;

  IF v_type = 'paddy_silo' THEN
    -- A paddy silo counts the issue's production records, so the difference is its own movement.
    IF v_qty_qtl < v_loaded THEN
      INSERT INTO public.drying_events(paddy_silo_id, qty, status, created_at, unloaded_at, process, variety, paddy_issued_for_production_id)
      VALUES (silo_id, v_loaded - v_qty_qtl, 'unloaded', now(), now(),
        NULLIF(trim(COALESCE(v_process, '')), ''), NULLIF(trim(COALESCE(v_variety, '')), ''), v_issue_id);
    ELSIF v_qty_qtl > v_loaded THEN
      INSERT INTO public.drying_events(unload_silo_id, qty, status, created_at, unloaded_at, process, variety, paddy_issued_for_production_id)
      VALUES (silo_id, v_qty_qtl - v_loaded, 'unloaded', now(), now(),
        NULLIF(trim(COALESCE(v_process, '')), ''), NULLIF(trim(COALESCE(v_variety, '')), ''), v_issue_id);
    END IF;
  END IF;
END;
$function$;

-- A load that was started by mistake, or got stuck, is called off: nothing has landed yet, so the
-- input batch gets its paddy back and the place is free again.
CREATE OR REPLACE FUNCTION public.cancel_silo_loading(p_place_id uuid, p_expected_issue_id uuid DEFAULT NULL::uuid)
 RETURNS numeric
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_place public.storage_places;
  v_runs uuid[];
  v_sent numeric;
  v_workflow uuid;
  v_part record;
BEGIN
  IF NOT public.is_staff(auth.uid()) THEN
    RAISE EXCEPTION 'Only mill staff can cancel a load';
  END IF;
  SELECT * INTO v_place FROM public.storage_places WHERE id = p_place_id FOR UPDATE;
  SELECT array_agg(run.id), SUM(run.paddy_used_qtl), (array_agg(run.loading_workflow_id))[1]
  INTO v_runs, v_sent, v_workflow
  FROM public.production_runs AS run
  WHERE run.loading_place_id = p_place_id AND run.arrived_at IS NULL;
  IF v_runs IS NULL OR v_place.loading_issue_id IS NULL
     OR (p_expected_issue_id IS NOT NULL AND v_place.loading_issue_id IS DISTINCT FROM p_expected_issue_id) THEN
    RAISE EXCEPTION 'This load was already completed or cancelled';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.production_runs AS run
    WHERE run.id = ANY (v_runs)
      AND (run.rice_qtl + run.bran_qtl + run.broken_rice_qtl + run.husk_qtl > 0
        OR EXISTS (SELECT 1 FROM public.rice_batches AS rice WHERE rice.source_production_run_id = run.id)
        OR EXISTS (SELECT 1 FROM public.rice_sales AS sale WHERE sale.production_run_id = run.id)
        OR EXISTS (SELECT 1 FROM public.polishing_runs AS polish WHERE polish.production_run_id = run.id))
  ) THEN
    RAISE EXCEPTION 'Output is already recorded for this load, so it cannot be cancelled';
  END IF;
  PERFORM 1 FROM public.paddy_issued_for_production
  WHERE id IN (SELECT run.paddy_issued_for_production_id FROM public.production_runs AS run WHERE run.id = ANY (v_runs))
  ORDER BY id
  FOR UPDATE;

  FOR v_part IN
    SELECT run.paddy_issued_for_production_id AS issue_id, run.batch_id, SUM(run.paddy_used_qtl) AS quantity
    FROM public.production_runs AS run
    WHERE run.id = ANY (v_runs)
    GROUP BY 1, 2 ORDER BY 1, 2
  LOOP
    PERFORM public.record_input_batch_event(v_part.issue_id, 'production_run_removed',
      'Load cancelled: ' || v_part.quantity || ' ton paddy did not go into ' || v_place.name);
    PERFORM public.write_batch_audit(v_part.batch_id, 'load_cancelled', 'production_run',
      'Load into ' || v_place.name || ' cancelled: ' || v_part.quantity || ' ton paddy is back on the input batch',
      jsonb_build_object('place_id', p_place_id, 'quantity', v_part.quantity));
    -- The stock total was lowered when the load started.
    UPDATE public.inventory SET quantity_qtl = quantity_qtl + v_part.quantity, updated_at = now()
    WHERE product = 'paddy' AND EXISTS (
      SELECT 1 FROM public.paddy_batches AS batch
      WHERE batch.id = v_part.batch_id AND batch.storage_choice <> 'direct_production');
  END LOOP;

  DELETE FROM public.storage_activity_events
  WHERE workflow_type = 'issue_to_production' AND workflow_id = ANY (v_runs);
  -- Deductions, additions and godown details entered for this load were never used.
  DELETE FROM public.transfer_adjustments
  WHERE workflow_type = 'issue_to_production' AND workflow_id = v_place.loading_issue_id
    AND destination_place_id = p_place_id AND status = 'draft';
  DELETE FROM public.godown_arrival_plans WHERE workflow_id = v_workflow AND godown_id = p_place_id;

  WITH gone AS (
    SELECT DISTINCT run.paddy_issued_for_production_id AS issue_id
    FROM public.production_runs AS run WHERE run.id = ANY (v_runs)
  )
  UPDATE public.paddy_issued_for_production AS issue
  SET used_qty = COALESCE((
    SELECT SUM(run.paddy_used_qtl) FROM public.production_runs AS run
    WHERE run.paddy_issued_for_production_id = issue.id AND NOT (run.id = ANY (v_runs))), 0)
  WHERE issue.id IN (SELECT issue_id FROM gone);
  DELETE FROM public.production_runs WHERE id = ANY (v_runs);

  UPDATE public.storage_places SET loading_issue_id = NULL, loading_batti_id = NULL WHERE id = p_place_id;
  PERFORM public.release_place_loading(p_place_id, v_sent);
  RETURN v_sent;
END;
$function$;
REVOKE ALL ON FUNCTION public.cancel_silo_loading(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_silo_loading(uuid, uuid) TO authenticated, service_role;

-- The input batch's history names the place whatever its kind.
CREATE OR REPLACE FUNCTION public.tr_log_production_run_added()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_place text;
BEGIN
  IF COALESCE(NEW.rice_qtl, 0) + COALESCE(NEW.bran_qtl, 0) + COALESCE(NEW.broken_rice_qtl, 0) + COALESCE(NEW.husk_qtl, 0) > 0 THEN
    PERFORM public.record_input_batch_event(
      NEW.paddy_issued_for_production_id,
      'production_run_added',
      'Production run recorded: ' || NEW.paddy_used_qtl || ' ton paddy milled, ' || COALESCE(NEW.rice_qtl, 0) || ' ton rice produced'
    );
  ELSE
    SELECT name INTO v_place FROM public.storage_places WHERE id = COALESCE(NEW.loading_place_id, NEW.paddy_silo_id);
    PERFORM public.record_input_batch_event(
      NEW.paddy_issued_for_production_id,
      'production_run_added',
      'Issued to production: ' || NEW.paddy_used_qtl || ' ton paddy'
        || CASE WHEN v_place IS NOT NULL THEN ' into ' || v_place ELSE '' END
    );
  END IF;
  RETURN NEW;
END;
$function$;

-- Movement records can name the place on the other side when neither the dryer nor the silo
-- column says it: a cooker or boiler an unload came from, and both sides of a move that had
-- deductions or additions.
ALTER TABLE public.drying_events
  ADD COLUMN IF NOT EXISTS source_place_id uuid REFERENCES public.storage_places(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS destination_place_id uuid REFERENCES public.storage_places(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_drying_events_source_place ON public.drying_events (source_place_id) WHERE source_place_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_drying_events_destination_place ON public.drying_events (destination_place_id) WHERE destination_place_id IS NOT NULL;

-- Whether Settings lets grain go from one kind of container into a place. A kind with no
-- saved row keeps the built-in list, the same one as TRANSFER_SOURCES in src/lib/transfer-rules.ts.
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
    END;
    -- A kind of container Settings has no list for is never narrowed.
    IF v_types IS NULL THEN
      RETURN true;
    END IF;
  END IF;
  RETURN v_type = ANY (v_types) AND NOT (p_destination_id = ANY (COALESCE(v_excluded, '{}'::uuid[])));
END;
$function$;
REVOKE ALL ON FUNCTION public.transfer_destination_allowed(text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.transfer_destination_allowed(text, uuid) TO service_role;

-- An arrival names the grain of a place only when the place is empty; grain already inside keeps its name.
CREATE OR REPLACE FUNCTION public.sync_dryer_unload_silo_metadata()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.status = 'unloaded' AND NEW.unload_silo_id IS NOT NULL THEN
    UPDATE public.storage_places
    SET loading_process = CASE WHEN COALESCE(quantity, 0) <= 0.0001 THEN NULLIF(NEW.process, '')
          ELSE COALESCE(NULLIF(loading_process, ''), NULLIF(NEW.process, '')) END,
        loading_variety = CASE WHEN COALESCE(quantity, 0) <= 0.0001 THEN NULLIF(NEW.variety, '')
          ELSE COALESCE(NULLIF(loading_variety, ''), NULLIF(NEW.variety, '')) END
    WHERE id = NEW.unload_silo_id;
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.move_stock_between_storage(p_source_id uuid, p_destination_id uuid, p_lots jsonb, p_remarks text DEFAULT NULL::text, p_adjustments jsonb DEFAULT NULL::jsonb)
 RETURNS numeric
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_kinds text[] := ARRAY['paddy_silo', 'mill_paddy_silo', 'godown', 'godown_silos', 'rice_silo', 'final_rice_silo'];
  v_source public.storage_places;
  v_destination public.storage_places;
  v_source_qty numeric;
  v_lot jsonb;
  v_qty numeric;
  v_total numeric := 0;
  v_event_at timestamptz := now();
  v_event_id uuid;
  v_delta numeric := 0;
  v_net numeric;
  v_arrived numeric;
  v_first jsonb;
  v_reserved numeric;
  v_sent_sum numeric := 0;
  v_arrived_sum numeric := 0;
  v_room numeric;
  -- The move being saved right now, when it brought godown details with it.
  v_workflow uuid := NULLIF(current_setting('app.godown_arrival_workflow', true), '')::uuid;
BEGIN
  IF NOT public.is_staff(auth.uid()) THEN
    RAISE EXCEPTION 'Only mill staff can move stock';
  END IF;
  IF p_source_id IS NULL OR p_destination_id IS NULL OR p_source_id = p_destination_id THEN
    RAISE EXCEPTION 'Choose two different containers';
  END IF;
  IF jsonb_typeof(p_lots) IS DISTINCT FROM 'array' OR jsonb_array_length(p_lots) = 0 THEN
    RAISE EXCEPTION 'Nothing to move';
  END IF;

  PERFORM 1 FROM public.storage_places
  WHERE id IN (p_source_id, p_destination_id)
  ORDER BY id
  FOR UPDATE;
  SELECT * INTO v_source FROM public.storage_places WHERE id = p_source_id;
  SELECT * INTO v_destination FROM public.storage_places WHERE id = p_destination_id;
  IF v_source.id IS NULL OR NOT (v_source.type = ANY (v_kinds)) THEN
    RAISE EXCEPTION 'This container cannot be moved out of directly';
  END IF;
  IF v_destination.id IS NULL OR NOT (v_destination.type = ANY (v_kinds)) THEN
    RAISE EXCEPTION 'This container cannot be moved into directly';
  END IF;
  IF NOT public.transfer_destination_allowed(v_source.type, p_destination_id) THEN
    RAISE EXCEPTION 'Settings does not allow moving from % to %', v_source.name, v_destination.name;
  END IF;
  -- A godown keeps its grain by lot, so a move into one needs its own lot details.
  IF v_destination.type IN ('godown', 'godown_silos') AND NOT EXISTS (
    SELECT 1 FROM public.godown_arrival_plans AS plan
    WHERE plan.godown_id = p_destination_id AND plan.workflow_id = v_workflow
  ) THEN
    RAISE EXCEPTION 'Enter the lot number for %', v_destination.name;
  END IF;
  PERFORM public.assert_storage_locations_available(ARRAY[p_source_id, p_destination_id]);

  SELECT COALESCE(SUM(COALESCE(NULLIF(lot->>'quantity', '')::numeric, 0)), 0)
  INTO v_total
  FROM jsonb_array_elements(p_lots) AS lot;
  IF v_total <= 0 THEN
    RAISE EXCEPTION 'Quantity must be greater than zero';
  END IF;

  v_source_qty := COALESCE(v_source.quantity, (
    SELECT SUM(lot.quantity_qtl) FROM public.godown_lot_inventory AS lot WHERE lot.godown_id = p_source_id
  ), 0);
  IF v_total > v_source_qty + 0.0001 THEN
    RAISE EXCEPTION 'Only % is in % to move', v_source_qty, v_source.name;
  END IF;
  -- Grain already issued to a machine and waiting for Transfer Complete is not free to move.
  v_reserved := public.storage_place_reserved(p_source_id);
  IF v_total > v_source_qty - v_reserved + 0.0001 THEN
    RAISE EXCEPTION 'Only % ton is free to move from %; the rest is waiting for Transfer Complete',
      round(GREATEST(0, v_source_qty - v_reserved), 3), v_source.name;
  END IF;
  -- Deductions and additions entered for this move: the source gives up what was sent, the
  -- destination receives what is left after them.
  IF jsonb_typeof(p_adjustments) = 'array' THEN
    SELECT COALESCE(SUM(CASE WHEN entry->>'direction' = 'add' THEN 1 ELSE -1 END
      * GREATEST(COALESCE(NULLIF(entry->>'quantity', '')::numeric, 0), 0)), 0)
    INTO v_delta FROM jsonb_array_elements(p_adjustments) AS entry;
  END IF;
  v_net := round(v_total + v_delta, 3);
  IF v_net <= 0 THEN
    RAISE EXCEPTION 'The deductions cannot take away everything that was moved';
  END IF;
  -- Room left counts loads already on their way in, the same as the screen shows.
  v_room := v_destination.capacity - COALESCE(v_destination.quantity, 0) - COALESCE(v_destination.loading_qty_qtl, 0);
  IF v_destination.capacity IS NOT NULL AND v_net > v_room + 0.0001 THEN
    RAISE EXCEPTION '% has room for only % ton', v_destination.name, round(GREATEST(0, v_room), 3);
  END IF;

  FOR v_lot IN SELECT value FROM jsonb_array_elements(p_lots)
  LOOP
    v_qty := COALESCE(NULLIF(v_lot->>'quantity', '')::numeric, 0);
    CONTINUE WHEN v_qty <= 0;

    v_first := COALESCE(v_first, v_lot);
    v_arrived := v_qty;
    v_sent_sum := v_sent_sum + v_qty;
    IF v_delta = 0 THEN
      -- Movement record the Silos and Plant screens read: left the source, arrived in the destination.
      INSERT INTO public.drying_events(
        paddy_silo_id, unload_silo_id, qty, status, created_at, unloaded_at,
        process, variety, process_done, issued_group_key,
        plant_batch_id, dried_plant_batch_id, cooked_plant_batch_id, paddy_issued_for_production_id,
        rice_stage
      ) VALUES (
        p_source_id, p_destination_id, v_qty, 'unloaded', v_event_at, v_event_at,
        NULLIF(trim(COALESCE(v_lot->>'process', '')), ''),
        NULLIF(trim(COALESCE(v_lot->>'variety', '')), ''),
        NULLIF(trim(COALESCE(v_lot->>'process_done', '')), ''),
        NULLIF(trim(COALESCE(v_lot->>'batch_name', '')), ''),
        NULLIF(v_lot->>'plant_batch_id', '')::uuid,
        NULLIF(v_lot->>'dried_plant_batch_id', '')::uuid,
        NULLIF(v_lot->>'cooked_plant_batch_id', '')::uuid,
        (SELECT issue.id FROM public.paddy_issued_for_production AS issue
          WHERE issue.id = NULLIF(v_lot->>'paddy_issued_for_production_id', '')::uuid),
        CASE WHEN v_lot->>'rice_stage' IN ('finished', 'unpolished') THEN v_lot->>'rice_stage' END
      )
      RETURNING id INTO v_event_id;

    ELSE
      -- With a deduction or addition the two sides differ: one record for what left, one for what arrived.
      -- Each lot takes its share; the last one takes what is left, so the lots add up
      -- to exactly what the destination receives.
      IF v_sent_sum >= v_total - 0.0000001 THEN
        v_arrived := GREATEST(0, v_net - v_arrived_sum);
      ELSE
        v_arrived := LEAST(round(v_qty * v_net / v_total, 3), GREATEST(0, v_net - v_arrived_sum));
      END IF;
      v_arrived_sum := v_arrived_sum + v_arrived;
      INSERT INTO public.drying_events(
        paddy_silo_id, unload_silo_id, qty, status, created_at, unloaded_at,
        process, variety, process_done, issued_group_key,
        plant_batch_id, dried_plant_batch_id, cooked_plant_batch_id, paddy_issued_for_production_id,
        rice_stage, destination_place_id
      ) VALUES (
        p_source_id, NULL, v_qty, 'unloaded', v_event_at, v_event_at,
        NULLIF(trim(COALESCE(v_lot->>'process', '')), ''),
        NULLIF(trim(COALESCE(v_lot->>'variety', '')), ''),
        NULLIF(trim(COALESCE(v_lot->>'process_done', '')), ''),
        NULLIF(trim(COALESCE(v_lot->>'batch_name', '')), ''),
        NULLIF(v_lot->>'plant_batch_id', '')::uuid,
        NULLIF(v_lot->>'dried_plant_batch_id', '')::uuid,
        NULLIF(v_lot->>'cooked_plant_batch_id', '')::uuid,
        (SELECT issue.id FROM public.paddy_issued_for_production AS issue
          WHERE issue.id = NULLIF(v_lot->>'paddy_issued_for_production_id', '')::uuid),
        CASE WHEN v_lot->>'rice_stage' IN ('finished', 'unpolished') THEN v_lot->>'rice_stage' END,
        p_destination_id
      );
      INSERT INTO public.drying_events(
        paddy_silo_id, unload_silo_id, qty, status, created_at, unloaded_at,
        process, variety, process_done, issued_group_key,
        plant_batch_id, dried_plant_batch_id, cooked_plant_batch_id, paddy_issued_for_production_id,
        rice_stage, source_place_id
      ) VALUES (
        NULL, p_destination_id, v_arrived, 'unloaded', v_event_at, v_event_at,
        NULLIF(trim(COALESCE(v_lot->>'process', '')), ''),
        NULLIF(trim(COALESCE(v_lot->>'variety', '')), ''),
        NULLIF(trim(COALESCE(v_lot->>'process_done', '')), ''),
        NULLIF(trim(COALESCE(v_lot->>'batch_name', '')), ''),
        NULLIF(v_lot->>'plant_batch_id', '')::uuid,
        NULLIF(v_lot->>'dried_plant_batch_id', '')::uuid,
        NULLIF(v_lot->>'cooked_plant_batch_id', '')::uuid,
        (SELECT issue.id FROM public.paddy_issued_for_production AS issue
          WHERE issue.id = NULLIF(v_lot->>'paddy_issued_for_production_id', '')::uuid),
        CASE WHEN v_lot->>'rice_stage' IN ('finished', 'unpolished') THEN v_lot->>'rice_stage' END,
        p_source_id
      )
      RETURNING id INTO v_event_id;
    END IF;

    IF v_destination.type IN ('godown', 'godown_silos') THEN
      INSERT INTO public.godown_lot_inventory (godown_id, lot_number, quantity_qtl)
      VALUES (p_destination_id, COALESCE(NULLIF(trim(COALESCE(v_lot->>'lot_number', '')), ''), '—'), v_arrived)
      ON CONFLICT (godown_id, lot_number) DO UPDATE
      SET quantity_qtl = godown_lot_inventory.quantity_qtl + EXCLUDED.quantity_qtl,
          updated_at = v_event_at;
    END IF;
  END LOOP;

  IF v_source.type IN ('godown', 'godown_silos') THEN
    PERFORM public.take_from_godown_lots(p_source_id, v_total);
  END IF;

  UPDATE public.storage_places
  SET quantity = GREATEST(0, v_source_qty - v_total),
      loading_process = CASE WHEN v_source_qty - v_total <= 0.0001 THEN NULL ELSE loading_process END,
      loading_variety = CASE WHEN v_source_qty - v_total <= 0.0001 THEN NULL ELSE loading_variety END,
      remarks = COALESCE(NULLIF(trim(COALESCE(p_remarks, '')), ''), remarks)
  WHERE id = p_source_id;

  UPDATE public.storage_places
  SET quantity = COALESCE(quantity, 0) + v_net,
      loaded_at = v_event_at
  WHERE id = p_destination_id;

  IF v_delta <> 0 OR (jsonb_typeof(p_adjustments) = 'array' AND jsonb_array_length(p_adjustments) > 0) THEN
    INSERT INTO public.transfer_adjustments(
      workflow_type, workflow_id, destination_place_id, source_place_id, direction, reason, quantity,
      base_quantity, received_quantity, status, applied_at, created_by,
      plant_batch_id, dried_plant_batch_id, cooked_plant_batch_id, paddy_issued_for_production_id
    )
    SELECT 'storage_transfer', v_event_id, p_destination_id, p_source_id,
      CASE WHEN entry->>'direction' = 'add' THEN 'add' ELSE 'deduct' END,
      COALESCE(NULLIF(trim(COALESCE(entry->>'reason', '')), ''), 'Other'),
      round(NULLIF(entry->>'quantity', '')::numeric, 3), v_total, v_net, 'applied', v_event_at, auth.uid(),
      NULLIF(v_first->>'plant_batch_id', '')::uuid, NULLIF(v_first->>'dried_plant_batch_id', '')::uuid,
      NULLIF(v_first->>'cooked_plant_batch_id', '')::uuid, NULLIF(v_first->>'paddy_issued_for_production_id', '')::uuid
    FROM jsonb_array_elements(p_adjustments) AS entry
    WHERE COALESCE(NULLIF(entry->>'quantity', '')::numeric, 0) > 0;
  END IF;

  INSERT INTO public.storage_activity_events(
    physical_place_id, event_type, workflow_type, workflow_id, quantity, unit,
    source_place_id, destination_place_id, event_at, metadata, created_by
  ) VALUES
  (p_source_id, 'unloaded', 'storage_transfer', v_event_id, v_total, 'ton',
    p_source_id, p_destination_id, v_event_at,
    jsonb_strip_nulls(jsonb_build_object('remarks', NULLIF(trim(COALESCE(p_remarks, '')), ''))), auth.uid()),
  (p_destination_id, 'loaded', 'storage_transfer', v_event_id, v_net, 'ton',
    p_source_id, p_destination_id, v_event_at,
    jsonb_strip_nulls(jsonb_build_object('remarks', NULLIF(trim(COALESCE(p_remarks, '')), ''))), auth.uid());

  RETURN v_total;
END;
$function$;

CREATE OR REPLACE FUNCTION public.move_stock_with_godown_plans(p_source_id uuid, p_destination_id uuid, p_lots jsonb, p_remarks text DEFAULT NULL::text, p_adjustments jsonb DEFAULT NULL::jsonb, p_godown_plans jsonb DEFAULT NULL::jsonb)
 RETURNS numeric
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_plan jsonb;
  v_started timestamptz := clock_timestamp();
  v_workflow uuid := gen_random_uuid();
  v_moved numeric;
BEGIN
  IF NOT public.is_staff(auth.uid()) THEN
    RAISE EXCEPTION 'Only mill staff can do this';
  END IF;
  -- The plan is saved first because the grain lands in this same step and reads it.
  IF p_godown_plans IS NOT NULL AND jsonb_typeof(p_godown_plans) = 'array' THEN
    FOR v_plan IN SELECT value FROM jsonb_array_elements(p_godown_plans) LOOP
      PERFORM public.plan_godown_arrival(
        (v_plan->>'godown_id')::uuid,
        v_plan->>'lot_number',
        COALESCE(NULLIF(v_plan->>'product', ''), 'paddy')::public.product_type,
        v_plan->>'variety',
        COALESCE(NULLIF(v_plan->>'quantity', '')::numeric, 0),
        NULLIF(v_plan->>'paddy_batch_id', '')::uuid,
        COALESCE(NULLIF(v_plan->>'source', ''), 'Storage move')
      );
    END LOOP;
    -- The godown details are tied to this move, so no other arrival can take them.
    UPDATE public.godown_arrival_plans AS plan
    SET workflow_type = 'storage_transfer', workflow_id = v_workflow
    WHERE plan.workflow_id IS NULL
      AND plan.created_by IS NOT DISTINCT FROM auth.uid()
      AND plan.created_at >= v_started
      AND plan.godown_id = p_destination_id;
  END IF;
  PERFORM set_config('app.godown_arrival_workflow', v_workflow::text, true);
  v_moved := public.move_stock_between_storage(p_source_id, p_destination_id, p_lots, p_remarks, p_adjustments);
  PERFORM set_config('app.godown_arrival_workflow', '', true);
  DELETE FROM public.godown_arrival_plans WHERE workflow_id = v_workflow;
  RETURN v_moved;
END;
$function$;

CREATE OR REPLACE FUNCTION public.complete_mill_batch(p_mill_transfer_id uuid, p_destinations jsonb)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_kinds text[] := ARRAY['godown', 'paddy_silo', 'mill_paddy_silo', 'godown_silos', 'dryer', 'cooker', 'boiler', 'rice_silo', 'final_rice_silo'];
  v_transfer public.mill_transfers;
  v_main public.mill_batch_sources;
  v_place public.storage_places;
  v_destination jsonb;
  v_qty numeric;
  v_total numeric := 0;
  v_event_at timestamptz := now();
  v_event_id uuid;
  v_places integer;
  v_types text[];
  v_excluded uuid[];
  v_net numeric;
BEGIN
  IF NOT public.is_staff(auth.uid()) THEN
    RAISE EXCEPTION 'Only mill staff can complete a Mill Batch';
  END IF;
  SELECT * INTO v_transfer FROM public.mill_transfers WHERE id = p_mill_transfer_id FOR UPDATE;
  IF NOT FOUND OR v_transfer.status <> 'issued' THEN
    RAISE EXCEPTION 'This Mill Batch is not going to the mill';
  END IF;
  IF jsonb_typeof(p_destinations) IS DISTINCT FROM 'array' OR jsonb_array_length(p_destinations) = 0 THEN
    RAISE EXCEPTION 'Choose where the rice is stored';
  END IF;
  SELECT count(DISTINCT destination->>'place_id'), COALESCE(SUM(COALESCE(NULLIF(destination->>'quantity', '')::numeric, 0)), 0)
  INTO v_places, v_total FROM jsonb_array_elements(p_destinations) AS destination;
  IF v_places <> jsonb_array_length(p_destinations) THEN
    RAISE EXCEPTION 'Each place can be chosen once';
  END IF;
  IF v_total <= 0 THEN
    RAISE EXCEPTION 'Quantity must be greater than zero';
  END IF;
  IF v_total > v_transfer.quantity + 0.0001 THEN
    RAISE EXCEPTION 'Only % went into the mill for %', v_transfer.quantity, v_transfer.batch_number;
  END IF;

  SELECT * INTO v_main FROM public.mill_batch_sources
  WHERE mill_transfer_id = p_mill_transfer_id ORDER BY quantity DESC, created_at LIMIT 1;

  -- The places Settings allows from the Mill; rice silos until the mill chooses.
  SELECT rule.destination_types, rule.excluded_ids INTO v_types, v_excluded
  FROM public.transfer_destination_rules AS rule WHERE rule.source_type = 'mill';
  IF NOT FOUND THEN
    v_types := ARRAY['rice_silo'];
    v_excluded := '{}'::uuid[];
  END IF;

  PERFORM 1 FROM public.storage_places
  WHERE id IN (SELECT NULLIF(destination->>'place_id', '')::uuid FROM jsonb_array_elements(p_destinations) AS destination)
  ORDER BY id FOR UPDATE;

  FOR v_destination IN SELECT value FROM jsonb_array_elements(p_destinations)
  LOOP
    v_qty := COALESCE(NULLIF(v_destination->>'quantity', '')::numeric, 0);
    IF v_qty <= 0 THEN
      RAISE EXCEPTION 'Enter a quantity for every place chosen';
    END IF;
    SELECT * INTO v_place FROM public.storage_places WHERE id = NULLIF(v_destination->>'place_id', '')::uuid;
    IF v_place.id IS NULL OR NOT (v_place.type = ANY (v_kinds)) THEN
      RAISE EXCEPTION 'This place cannot store rice from the mill';
    END IF;
    IF NOT (v_place.type = ANY (v_types)) OR v_place.id = ANY (COALESCE(v_excluded, '{}'::uuid[])) THEN
      RAISE EXCEPTION '% is not allowed from the Mill in Settings', v_place.name;
    END IF;
    PERFORM public.assert_storage_locations_available(ARRAY[v_place.id]);
    -- A godown keeps its grain by lot, so rice stored in one needs its own lot details.
    IF v_place.type IN ('godown', 'godown_silos') AND NOT EXISTS (
      SELECT 1 FROM public.godown_arrival_plans AS plan
      WHERE plan.godown_id = v_place.id AND plan.workflow_id = p_mill_transfer_id
    ) THEN
      RAISE EXCEPTION 'Enter the lot number for %', v_place.name;
    END IF;

    -- What arrives after the deductions and additions entered for this place.
    v_net := public.take_transfer_adjustments('mill', p_mill_transfer_id, v_place.id, v_qty,
      jsonb_build_object('source_place_id', v_transfer.source_silo_id, 'mill_transfer_id', p_mill_transfer_id));
    -- Room is checked on what arrives, so an addition cannot overfill the place.
    -- Loads already on their way in count as well.
    IF v_place.capacity IS NOT NULL
       AND COALESCE(v_place.quantity, 0) + COALESCE(v_place.loading_qty_qtl, 0) + v_net > v_place.capacity + 0.0001 THEN
      RAISE EXCEPTION '% has room for only % ton', v_place.name,
        round(GREATEST(0, v_place.capacity - COALESCE(v_place.quantity, 0) - COALESCE(v_place.loading_qty_qtl, 0)), 3);
    END IF;

    -- Arrived from the mill; the MB name is the stored batch name and stays with the stock.
    INSERT INTO public.drying_events(
      paddy_silo_id, unload_silo_id, qty, status, created_at, unloaded_at,
      process, variety, process_done, issued_group_key,
      plant_batch_id, dried_plant_batch_id, cooked_plant_batch_id, paddy_issued_for_production_id,
      rice_stage
    ) VALUES (
      NULL, v_place.id, v_net, 'unloaded', v_event_at, v_event_at,
      v_transfer.process, NULLIF(v_transfer.variety, '—'), v_main.process_done, v_transfer.batch_number,
      v_main.plant_batch_id, v_main.dried_plant_batch_id, v_main.cooked_plant_batch_id,
      v_transfer.paddy_issued_for_production_id, 'unpolished'
    ) RETURNING id INTO v_event_id;

    IF v_place.type IN ('godown', 'godown_silos') THEN
      INSERT INTO public.godown_lot_inventory (godown_id, lot_number, quantity_qtl)
      VALUES (v_place.id, v_transfer.batch_number, v_net)
      ON CONFLICT (godown_id, lot_number) DO UPDATE
      SET quantity_qtl = godown_lot_inventory.quantity_qtl + EXCLUDED.quantity_qtl,
          updated_at = v_event_at;
    END IF;

    -- Into a dryer, cooker or boiler it arrives as a load that machine can start.
    IF v_place.type IN ('dryer', 'cooker', 'boiler') THEN
      PERFORM public.receive_into_machine(
        v_place.id, v_net, v_transfer.source_silo_id,
        CASE WHEN v_main.cooked_plant_batch_id IS NOT NULL THEN 'cooked_plant_batch'
             WHEN v_main.dried_plant_batch_id IS NOT NULL THEN 'dried_plant_batch'
             ELSE 'paddy_batch' END,
        COALESCE(v_main.cooked_plant_batch_id, v_main.dried_plant_batch_id, v_transfer.paddy_batch_id),
        v_event_at
      );
    END IF;

    UPDATE public.storage_places
    SET quantity = COALESCE(quantity, 0) + v_net, loaded_at = v_event_at
    WHERE id = v_place.id;

    INSERT INTO public.mill_batch_destinations(mill_transfer_id, storage_place_id, quantity, arrival_event_id, created_at)
    VALUES (p_mill_transfer_id, v_place.id, v_net, v_event_id, v_event_at);

    INSERT INTO public.storage_activity_events(
      physical_place_id, event_type, workflow_type, workflow_id, quantity, unit,
      source_place_id, destination_place_id, event_at, metadata, created_by
    ) VALUES (
      v_place.id, 'loaded', 'issue_to_mill', p_mill_transfer_id, v_net, 'ton',
      v_transfer.source_silo_id, v_place.id, v_event_at,
      jsonb_build_object('source_name', 'Mill', 'batch_name', v_transfer.batch_number,
        'variety', v_transfer.variety, 'process', v_transfer.process), auth.uid()
    );
  END LOOP;

  UPDATE public.mill_transfers SET status = 'completed', completed_at = v_event_at WHERE id = p_mill_transfer_id;
  UPDATE public.storage_places
  SET activity_status = CASE
        WHEN COALESCE(unloading_qty, 0) - v_transfer.quantity > 0.0001 THEN 'unloading'
        WHEN COALESCE(loading_qty_qtl, 0) > 0.0001 THEN 'loading'
        ELSE 'holding' END,
      unloading_qty = GREATEST(0, COALESCE(unloading_qty, 0) - v_transfer.quantity)
  WHERE id = v_transfer.source_silo_id;
  INSERT INTO public.storage_activity_events(
    physical_place_id, event_type, workflow_type, workflow_id, quantity, unit,
    source_place_id, destination_place_id, event_at, metadata, created_by
  ) VALUES (
    v_transfer.source_silo_id, 'unloaded', 'issue_to_mill', p_mill_transfer_id, v_transfer.quantity, 'ton',
    v_transfer.source_silo_id, NULL, v_event_at,
    jsonb_build_object('destination_name', 'Mill', 'batch_name', v_transfer.batch_number,
      'variety', v_transfer.variety, 'process', v_transfer.process), auth.uid()
  );
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.complete_mill_batch_with_godown_plans(p_mill_transfer_id uuid, p_destinations jsonb, p_godown_plans jsonb DEFAULT NULL::jsonb)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_plan jsonb;
  v_started timestamptz := clock_timestamp();
BEGIN
  IF NOT public.is_staff(auth.uid()) THEN
    RAISE EXCEPTION 'Only mill staff can do this';
  END IF;
  -- The plan is saved first because the grain lands in this same step and reads it.
  IF p_godown_plans IS NOT NULL AND jsonb_typeof(p_godown_plans) = 'array' THEN
    FOR v_plan IN SELECT value FROM jsonb_array_elements(p_godown_plans) LOOP
      PERFORM public.plan_godown_arrival(
        (v_plan->>'godown_id')::uuid,
        v_plan->>'lot_number',
        COALESCE(NULLIF(v_plan->>'product', ''), 'rice')::public.product_type,
        v_plan->>'variety',
        COALESCE(NULLIF(v_plan->>'quantity', '')::numeric, 0),
        NULLIF(v_plan->>'paddy_batch_id', '')::uuid,
        COALESCE(NULLIF(v_plan->>'source', ''), 'Mill')
      );
    END LOOP;
    -- The godown details are tied to this Mill Batch, so no other arrival can take them.
    UPDATE public.godown_arrival_plans AS plan
    SET workflow_type = 'mill', workflow_id = p_mill_transfer_id
    WHERE plan.workflow_id IS NULL
      AND plan.created_by IS NOT DISTINCT FROM auth.uid()
      AND plan.created_at >= v_started
      AND plan.godown_id IN (
        SELECT NULLIF(destination->>'place_id', '')::uuid
        FROM jsonb_array_elements(p_destinations) AS destination);
  END IF;
  PERFORM set_config('app.godown_arrival_workflow', p_mill_transfer_id::text, true);
  PERFORM public.complete_mill_batch(p_mill_transfer_id, p_destinations);
  PERFORM set_config('app.godown_arrival_workflow', '', true);
  DELETE FROM public.godown_arrival_plans WHERE workflow_id = p_mill_transfer_id;
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.apply_godown_arrival_plan()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_plan public.godown_arrival_plans%ROWTYPE;
  v_batch public.godown_batches%ROWTYPE;
  v_number text;
  -- The unload being completed right now, when there is one.
  v_workflow uuid := NULLIF(current_setting('app.godown_arrival_workflow', true), '')::uuid;
BEGIN
  IF COALESCE(NEW.quantity_qtl, 0) <= 0.0001 THEN
    RETURN NEW;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.storage_places WHERE id = NEW.godown_id AND type IN ('godown', 'godown_silos')) THEN
    RETURN NEW;
  END IF;
  -- The details entered for this very movement come first.
  IF v_workflow IS NOT NULL THEN
    SELECT * INTO v_plan
    FROM public.godown_arrival_plans
    WHERE godown_id = NEW.godown_id AND workflow_id = v_workflow
    ORDER BY (lot_number IS NOT DISTINCT FROM NEW.lot_number) DESC,
             abs(quantity - NEW.quantity_qtl), created_at
    LIMIT 1
    FOR UPDATE;
  END IF;
  -- Details nobody has tied to a movement, unless this movement already took its own.
  IF v_plan.id IS NULL AND NOT (v_workflow IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.godown_batches WHERE godown_id = NEW.godown_id AND created_at = now()
  )) THEN
    SELECT * INTO v_plan
    FROM public.godown_arrival_plans
    WHERE godown_id = NEW.godown_id AND workflow_id IS NULL
    ORDER BY (lot_number IS NOT DISTINCT FROM NEW.lot_number) DESC,
             abs(quantity - NEW.quantity_qtl), created_at
    LIMIT 1
    FOR UPDATE;
  END IF;
  IF v_plan.id IS NULL THEN
    -- The rest of a movement whose first part already took the plan in this same step.
    SELECT * INTO v_batch
    FROM public.godown_batches
    WHERE godown_id = NEW.godown_id AND created_at = now()
    ORDER BY batch_number DESC
    LIMIT 1;
    IF FOUND THEN
      NEW.lot_number := v_batch.lot_number;
      NEW.product := v_batch.product;
      NEW.variety := v_batch.variety;
      UPDATE public.godown_batches SET quantity = quantity + NEW.quantity_qtl WHERE id = v_batch.id;
    END IF;
    RETURN NEW;
  END IF;
  DELETE FROM public.godown_arrival_plans WHERE id = v_plan.id;

  NEW.lot_number := v_plan.lot_number;
  NEW.product := v_plan.product;
  NEW.variety := v_plan.variety;

  IF v_plan.product = 'paddy' AND v_plan.paddy_batch_id IS NOT NULL THEN
    SELECT batch_number INTO v_number FROM public.paddy_batches WHERE id = v_plan.paddy_batch_id;
  END IF;
  IF v_number IS NULL THEN
    v_plan.paddy_batch_id := NULL;
    v_number := public.next_godown_batch_number(v_plan.product);
  END IF;
  INSERT INTO public.godown_batches (
    batch_number, product, godown_id, lot_number, variety, quantity, source, paddy_batch_id, created_by
  ) VALUES (
    v_number, v_plan.product, NEW.godown_id, v_plan.lot_number, v_plan.variety, NEW.quantity_qtl,
    v_plan.source, v_plan.paddy_batch_id, COALESCE(auth.uid(), v_plan.created_by)
  );
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.complete_unload_cooker(p_cooker_operation_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_operation public.cooker_operations;
  v_unload public.cooker_unload_batches;
  v_dest record;
  v_event_at timestamptz := now();
  v_total numeric;
  v_remaining numeric;
  v_process_done text;
  v_variety text;
  v_net numeric;
  v_place public.storage_places;
BEGIN
  IF NOT public.is_staff(auth.uid()) THEN
    RAISE EXCEPTION 'Only mill staff can complete a cooker unload';
  END IF;
  SELECT * INTO v_operation
  FROM public.cooker_operations
  WHERE id = p_cooker_operation_id
  FOR UPDATE;
  IF NOT FOUND OR v_operation.status <> 'unloading' THEN
    RAISE EXCEPTION 'Cooker operation is not unloading';
  END IF;

  SELECT * INTO v_unload
  FROM public.cooker_unload_batches
  WHERE cooker_operation_id = p_cooker_operation_id
    AND status = 'transfer_pending'
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Cooker unload batch not found';
  END IF;

  SELECT COALESCE(SUM(quantity), 0) INTO v_total
  FROM public.cooker_unload_destinations
  WHERE cooker_unload_batch_id = v_unload.id;
  IF v_total <= 0 OR abs(v_total - COALESCE(v_unload.unload_quantity, 0)) > 0.0001 THEN
    RAISE EXCEPTION 'Destination total (%) does not match unload quantity (%)', v_total, v_unload.unload_quantity;
  END IF;

  -- Every place this unload touches is locked in one fixed order.
  PERFORM 1 FROM public.storage_places
  WHERE id = v_operation.cooker_id
     OR id IN (SELECT target_silo_id FROM public.cooker_unload_destinations WHERE cooker_unload_batch_id = v_unload.id)
  ORDER BY id
  FOR UPDATE;
  -- Godown arrivals below take the details entered for this unload, not another one's.
  PERFORM set_config('app.godown_arrival_workflow', v_unload.id::text, true);

  v_process_done := public.format_process_done(v_unload.cooked_plant_batch_id, v_operation.process_done);
  v_variety := NULLIF(NULLIF(NULLIF(trim(COALESCE(v_operation.source_variety, '')), ''), 'Mixed'), 'Unknown');

  FOR v_dest IN
    SELECT *
    FROM public.cooker_unload_destinations
    WHERE cooker_unload_batch_id = v_unload.id
    ORDER BY created_at, id
    FOR UPDATE
  LOOP
    -- What arrives after the deductions and additions entered on the active batch.
    v_net := public.take_transfer_adjustments('cooker_unload', v_unload.id, v_dest.target_silo_id, v_dest.quantity,
      jsonb_build_object('source_place_id', v_operation.cooker_id, 'cooker_operation_id', p_cooker_operation_id,
        'cooked_plant_batch_id', v_unload.cooked_plant_batch_id));
    -- Room is checked on what arrives, after the deductions and additions.
    SELECT * INTO v_place FROM public.storage_places WHERE id = v_dest.target_silo_id FOR UPDATE;
    IF v_place.capacity IS NOT NULL AND COALESCE(v_place.quantity, 0) + v_net > v_place.capacity + 0.0001 THEN
      RAISE EXCEPTION '% does not have enough room left for % ton', v_place.name, v_net;
    END IF;
    UPDATE public.storage_places
    SET quantity = COALESCE(quantity, 0) + v_net,
        -- Another load still on its way in keeps the place "Loading".
        activity_status = CASE
          WHEN COALESCE(loading_qty_qtl, 0) - v_dest.quantity > 0.0001 THEN activity_status
          WHEN COALESCE(unloading_qty, 0) > 0.0001 THEN 'unloading'
          WHEN type = 'dryer' AND dryer_operating_status = 'running' THEN activity_status
          ELSE 'holding'
        END,
        loading_qty_qtl = GREATEST(0, COALESCE(loading_qty_qtl, 0) - v_dest.quantity),
        loaded_at = v_event_at,
        -- Grain already in the place keeps its name; this load names it only when it is empty.
        loading_process = CASE WHEN COALESCE(quantity, 0) <= 0.0001 THEN COALESCE(v_operation.process, loading_process)
          ELSE COALESCE(NULLIF(loading_process, ''), v_operation.process) END,
        loading_variety = CASE WHEN COALESCE(quantity, 0) <= 0.0001 THEN COALESCE(v_variety, loading_variety)
          ELSE COALESCE(NULLIF(loading_variety, ''), v_variety) END
    WHERE id = v_dest.target_silo_id;

    -- A godown keeps its grain by lot: the lot, product and variety come from the arrival plan.
    IF EXISTS (SELECT 1 FROM public.storage_places AS place WHERE place.id = v_dest.target_silo_id AND place.type IN ('godown', 'godown_silos')) THEN
      INSERT INTO public.godown_lot_inventory (godown_id, lot_number, quantity_qtl)
      VALUES (v_dest.target_silo_id, '—', v_net)
      ON CONFLICT (godown_id, lot_number) DO UPDATE
      SET quantity_qtl = godown_lot_inventory.quantity_qtl + EXCLUDED.quantity_qtl, updated_at = now();
    END IF;

    INSERT INTO public.storage_activity_events(
      physical_place_id, event_type, workflow_type, workflow_id,
      quantity, unit, source_place_id, destination_place_id, event_at,
      metadata, created_by, processing_load_id, output_batch_id
    ) VALUES (
      v_dest.target_silo_id, 'loaded', 'cooker_unload', p_cooker_operation_id,
      v_net, 'ton', v_operation.cooker_id, v_dest.target_silo_id,
      v_event_at,
      jsonb_build_object(
        'process', v_operation.process,
        'variety', v_variety,
        'process_done', v_process_done,
        'cooked_plant_batch_id', v_unload.cooked_plant_batch_id
      ),
      auth.uid(), p_cooker_operation_id, v_unload.cooked_plant_batch_id
    );

    -- Into a dryer, another cooker or a boiler: it arrives as a load that machine can start.
    PERFORM public.receive_into_machine(
      v_dest.target_silo_id, v_net, v_operation.cooker_id, 'cooked_plant_batch',
      v_unload.cooked_plant_batch_id, v_event_at
    );
  END LOOP;
  PERFORM set_config('app.godown_arrival_workflow', '', true);
  DELETE FROM public.godown_arrival_plans WHERE workflow_id = v_unload.id;

  UPDATE public.cooked_plant_batches
  SET unloaded_quantity = COALESCE(unloaded_quantity, 0) + v_total,
      remaining_quantity = GREATEST(0, remaining_quantity - v_total),
      status = CASE WHEN remaining_quantity - v_total <= 0 THEN 'unloaded' ELSE 'active' END,
      updated_at = v_event_at
  WHERE id = v_unload.cooked_plant_batch_id
  RETURNING remaining_quantity INTO v_remaining;

  UPDATE public.cooker_plant_batches
  SET remaining_quantity = GREATEST(0, remaining_quantity - v_total),
      status = CASE WHEN COALESCE(v_remaining, 0) <= 0 THEN 'unloaded' ELSE 'completed' END,
      updated_at = v_event_at
  WHERE cooker_operation_id = p_cooker_operation_id;

  UPDATE public.storage_places
  SET quantity = GREATEST(0, COALESCE(quantity, 0) - v_total),
      activity_status = CASE
        WHEN COALESCE(unloading_qty, 0) - v_total > 0.0001 THEN 'unloading'
        WHEN COALESCE(loading_qty_qtl, 0) > 0.0001 THEN 'loading'
        ELSE 'holding' END,
      unloading_qty = GREATEST(0, COALESCE(unloading_qty, 0) - v_total),
      loading_process = CASE WHEN COALESCE(quantity, 0) - v_total <= 0 THEN NULL ELSE loading_process END,
      loading_variety = CASE WHEN COALESCE(quantity, 0) - v_total <= 0 THEN NULL ELSE loading_variety END
  WHERE id = v_operation.cooker_id;

  -- The cooker's own card moves on from "Unloading" once the transfer is done.
  INSERT INTO public.storage_activity_events(
    physical_place_id, event_type, workflow_type, workflow_id,
    quantity, unit, source_place_id, event_at,
    metadata, created_by, processing_load_id, output_batch_id
  ) VALUES (
    v_operation.cooker_id, 'unloaded', 'cooker_unload', p_cooker_operation_id,
    v_total, 'ton', v_operation.cooker_id, v_event_at,
    jsonb_build_object(
      'process', v_operation.process,
      'variety', v_variety,
      'process_done', v_process_done,
      'cooked_plant_batch_id', v_unload.cooked_plant_batch_id
    ),
    auth.uid(), p_cooker_operation_id, v_unload.cooked_plant_batch_id
  );

  -- Completing the unload releases the silos, then the arrivals are written to the movement record.
  UPDATE public.cooker_unload_batches
  SET status = 'completed', completed_at = v_event_at
  WHERE id = v_unload.id;

  INSERT INTO public.drying_events(
    unload_silo_id, qty, status, created_at, unloaded_at,
    process, variety, process_done, plant_batch_id, cooked_plant_batch_id, source_place_id
  )
  SELECT destination.target_silo_id, destination.quantity + COALESCE((
      SELECT SUM(CASE WHEN adjustment.direction = 'add' THEN adjustment.quantity ELSE -adjustment.quantity END)
      FROM public.transfer_adjustments AS adjustment
      WHERE adjustment.workflow_type = 'cooker_unload' AND adjustment.workflow_id = v_unload.id
        AND adjustment.destination_place_id = destination.target_silo_id AND adjustment.status = 'applied'), 0),
    'unloaded', v_event_at, v_event_at,
    v_operation.process, v_variety, v_process_done, v_operation.plant_batch_id, v_unload.cooked_plant_batch_id,
    v_operation.cooker_id
  FROM public.cooker_unload_destinations AS destination
  WHERE destination.cooker_unload_batch_id = v_unload.id AND destination.quantity > 0;

  UPDATE public.cooker_operations
  SET status = CASE WHEN COALESCE(v_remaining, 0) <= 0 THEN 'unloaded' ELSE 'completed' END,
      unload_completed_at = v_event_at,
      updated_at = v_event_at
  WHERE id = p_cooker_operation_id;

  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.complete_unload_batch(p_active_batch_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_active_batch record;
  v_batch public.dried_plant_batches;
  v_dryer_id uuid;
  v_unload_quantity numeric(12,3);
  v_total_allocated numeric(12,3) := 0;
  v_new_unloaded numeric(12,3);
  v_new_remaining numeric(12,3);
  v_allocation record;
  v_target_silo record;
  v_source_issue_id uuid;
  v_plant_batch_id uuid;
  v_batch_process text;
  v_batch_variety text;
  v_event_at timestamptz := now();
  v_net numeric(12,3);
  v_place public.storage_places;
BEGIN
  IF NOT public.is_staff(auth.uid()) THEN
    RAISE EXCEPTION 'Only mill staff can do this';
  END IF;
  SELECT * INTO v_active_batch
  FROM public.active_unload_batches
  WHERE id = p_active_batch_id AND status = 'transfer_pending'
  FOR UPDATE;
  IF v_active_batch.id IS NULL THEN
    RAISE EXCEPTION 'Active unload batch not found or already completed';
  END IF;

  SELECT batch.* INTO v_batch
  FROM public.dried_plant_batches AS batch
  WHERE batch.id = v_active_batch.dried_plant_batch_id
  FOR UPDATE;

  -- Every place this unload touches is locked in one fixed order.
  PERFORM 1 FROM public.storage_places
  WHERE id = v_active_batch.dryer_id
     OR id IN (SELECT target_silo_id FROM public.active_unload_destinations WHERE active_unload_batch_id = p_active_batch_id)
  ORDER BY id
  FOR UPDATE;

  v_dryer_id := v_active_batch.dryer_id;
  v_unload_quantity := v_active_batch.unload_quantity;

  SELECT COALESCE(SUM(quantity), 0) INTO v_total_allocated
  FROM public.active_unload_destinations
  WHERE active_unload_batch_id = p_active_batch_id;
  IF ABS(v_total_allocated - v_unload_quantity) > 0.0001 THEN
    RAISE EXCEPTION 'Allocation total (%) does not match unload quantity (%)', v_total_allocated, v_unload_quantity;
  END IF;

  v_new_unloaded := COALESCE(v_batch.unloaded_quantity, 0) + v_total_allocated;
  IF v_new_unloaded > COALESCE(v_batch.total_quantity, 0) + 0.0001 THEN
    RAISE EXCEPTION 'Cannot unload more than the batch holds';
  END IF;
  v_new_remaining := GREATEST(0, COALESCE(v_batch.total_quantity, 0) - v_new_unloaded);

  SELECT source.plant_batch_id INTO v_plant_batch_id
  FROM public.dried_plant_batch_sources AS source
  WHERE source.dried_plant_batch_id = v_batch.id AND source.plant_batch_id IS NOT NULL
  ORDER BY source.created_at, source.id
  LIMIT 1;

  SELECT issue.id INTO v_source_issue_id
  FROM public.dried_plant_batch_sources AS source
  JOIN public.plant_batch_source_allocations AS allocation ON allocation.plant_batch_id = source.plant_batch_id
  JOIN public.paddy_issued_for_production AS issue ON issue.id = allocation.source_issue_id
  WHERE source.dried_plant_batch_id = v_batch.id
  ORDER BY allocation.created_at
  LIMIT 1;

  v_batch_process := NULLIF(trim(COALESCE(v_batch.process, '')), '');
  v_batch_variety := NULLIF(trim(COALESCE(v_batch.variety, '')), '');
  IF v_batch_process IS NULL OR v_batch_variety IS NULL OR v_source_issue_id IS NULL THEN
    SELECT COALESCE(v_source_issue_id, de.paddy_issued_for_production_id),
           COALESCE(v_batch_process, NULLIF(trim(de.process), '')),
           COALESCE(v_batch_variety, NULLIF(trim(de.variety), ''))
    INTO v_source_issue_id, v_batch_process, v_batch_variety
    FROM public.dried_plant_batch_sources dpbs
    JOIN public.drying_events de ON de.plant_batch_id = dpbs.plant_batch_id
    WHERE dpbs.dried_plant_batch_id = v_batch.id
    ORDER BY (de.paddy_issued_for_production_id IS NULL), de.created_at
    LIMIT 1;
  END IF;

  -- Godown arrivals below take the details entered for this unload, not another one's.
  PERFORM set_config('app.godown_arrival_workflow', p_active_batch_id::text, true);

  FOR v_allocation IN
    SELECT aud.id, aud.target_silo_id, aud.quantity, aud.lot_number
    FROM public.active_unload_destinations aud
    WHERE aud.active_unload_batch_id = p_active_batch_id
    ORDER BY aud.created_at, aud.id
  LOOP
    -- What arrives after the deductions and additions entered on the active batch.
    v_net := public.take_transfer_adjustments('dryer_unload', p_active_batch_id, v_allocation.target_silo_id, v_allocation.quantity,
      jsonb_build_object('source_place_id', v_dryer_id, 'dried_plant_batch_id', v_batch.id));
    -- Last check of the room left, after the deductions and additions.
    SELECT * INTO v_place FROM public.storage_places WHERE id = v_allocation.target_silo_id FOR UPDATE;
    IF v_place.capacity IS NOT NULL
       AND COALESCE(v_place.quantity, 0) + v_net > v_place.capacity + 0.0001 THEN
      RAISE EXCEPTION '% has room for only % ton. Lower the quantity or cancel this unload.', v_place.name,
        round(GREATEST(v_place.capacity - COALESCE(v_place.quantity, 0), 0), 3);
    END IF;
    UPDATE public.storage_places
    SET quantity = COALESCE(quantity, 0) + v_net,
        -- Another load still on its way in, grain still leaving, or a running dryer keeps its status.
        activity_status = CASE
          WHEN COALESCE(loading_qty_qtl, 0) - v_allocation.quantity > 0.0001 THEN 'loading'
          WHEN COALESCE(unloading_qty, 0) > 0.0001 THEN 'unloading'
          WHEN type = 'dryer' AND dryer_operating_status = 'running' THEN activity_status
          ELSE 'holding'
        END,
        loaded_at = v_event_at,
        loading_qty_qtl = GREATEST(0, COALESCE(loading_qty_qtl, 0) - v_allocation.quantity),
        -- Grain already in the place keeps its name; this load names it only when it is empty.
        loading_process = CASE WHEN COALESCE(quantity, 0) <= 0.0001 THEN COALESCE(v_batch_process, loading_process)
          ELSE COALESCE(NULLIF(loading_process, ''), v_batch_process) END,
        loading_variety = CASE WHEN COALESCE(quantity, 0) <= 0.0001 THEN COALESCE(v_batch_variety, loading_variety)
          ELSE COALESCE(NULLIF(loading_variety, ''), v_batch_variety) END,
        drying_status = CASE
          WHEN COALESCE(unloading_qty, 0) > 0.0001
            OR (type = 'dryer' AND dryer_operating_status = 'running') THEN drying_status
          ELSE 'holding'
        END
    WHERE id = v_allocation.target_silo_id
    RETURNING * INTO v_target_silo;

    IF v_target_silo.type IN ('godown', 'godown_silos') THEN
      INSERT INTO public.godown_lot_inventory (godown_id, lot_number, quantity_qtl)
      VALUES (v_allocation.target_silo_id, COALESCE(v_allocation.lot_number, '—'), v_net)
      ON CONFLICT (godown_id, lot_number) DO UPDATE
      SET quantity_qtl = godown_lot_inventory.quantity_qtl + EXCLUDED.quantity_qtl,
          updated_at = v_event_at;
    END IF;

    -- Movement record the Silos and Plant screens read: dried paddy arrived in this silo.
    INSERT INTO public.drying_events (
      dryer_id, paddy_silo_id, unload_silo_id, qty, status, created_at, unloaded_at,
      paddy_issued_for_production_id, process, variety, plant_batch_id, dried_plant_batch_id
    ) VALUES (
      v_dryer_id, NULL, v_allocation.target_silo_id, v_net, 'unloaded',
      v_event_at, v_event_at, v_source_issue_id, v_batch_process, v_batch_variety,
      v_plant_batch_id, v_batch.id
    );

    -- Into another dryer, a cooker or a boiler: it arrives as a load that machine can start.
    PERFORM public.receive_into_machine(
      v_allocation.target_silo_id, v_net, v_dryer_id, 'dried_plant_batch', v_batch.id, v_event_at
    );
  END LOOP;
  PERFORM set_config('app.godown_arrival_workflow', '', true);
  DELETE FROM public.godown_arrival_plans WHERE workflow_id = p_active_batch_id;

  UPDATE public.dried_plant_batches
  SET unloaded_quantity = v_new_unloaded,
      remaining_quantity = v_new_remaining,
      status = CASE WHEN v_new_remaining <= 0 THEN 'completed' ELSE 'active' END,
      transfer_pending_at = NULL,
      transfer_completed_at = v_event_at,
      completed_at = CASE WHEN v_new_remaining <= 0 THEN v_event_at ELSE completed_at END,
      updated_at = v_event_at
  WHERE id = v_batch.id;

  PERFORM public.reconcile_dryer_storage_quantity(v_dryer_id);

  UPDATE public.storage_places AS place
  SET -- Another unload still leaving this dryer, or a load on its way in, keeps its status.
      activity_status = CASE
        WHEN COALESCE(place.unloading_qty, 0) - v_total_allocated > 0.0001 THEN 'unloading'
        WHEN COALESCE(place.loading_qty_qtl, 0) > 0.0001 THEN 'loading'
        ELSE 'holding'
      END,
      drying_status = CASE
        WHEN COALESCE(place.unloading_qty, 0) - v_total_allocated > 0.0001 THEN 'unloading'
        ELSE 'holding'
      END,
      unloading_qty = GREATEST(0, COALESCE(place.unloading_qty, 0) - v_total_allocated),
      loading_process = CASE WHEN COALESCE(place.quantity, 0) <= 0 THEN NULL ELSE place.loading_process END,
      loading_variety = CASE WHEN COALESCE(place.quantity, 0) <= 0 THEN NULL ELSE place.loading_variety END
  WHERE place.id = v_dryer_id;

  UPDATE public.active_unload_batches
  SET status = 'completed', completed_at = v_event_at, updated_at = v_event_at
  WHERE id = p_active_batch_id;

  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.issue_mill_batch(p_source_silo_id uuid, p_lots jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_silo public.storage_places;
  v_lot jsonb;
  v_qty numeric;
  v_total numeric := 0;
  v_number integer;
  v_name text;
  v_transfer_id uuid := gen_random_uuid();
  v_event_at timestamptz := now();
  v_event_id uuid;
  v_first_event_id uuid;
  v_issue_id uuid;
  v_paddy_batch_id uuid;
  v_main_issue_id uuid;
  v_main_paddy_batch_id uuid;
  v_plant_batch_id uuid;
  v_cooked_batch_id uuid;
  v_process text;
  v_variety text;
  v_sources jsonb := '[]'::jsonb;
BEGIN
  IF NOT public.is_staff(auth.uid()) THEN
    RAISE EXCEPTION 'Only mill staff can issue to the mill';
  END IF;
  IF jsonb_typeof(p_lots) IS DISTINCT FROM 'array' OR jsonb_array_length(p_lots) = 0 THEN
    RAISE EXCEPTION 'Nothing to issue to the mill';
  END IF;
  SELECT * INTO v_silo FROM public.storage_places WHERE id = p_source_silo_id FOR UPDATE;
  IF v_silo.id IS NULL OR v_silo.type <> 'mill_paddy_silo' THEN
    RAISE EXCEPTION 'Issue to the mill from a Mill paddy silo';
  END IF;
  PERFORM public.assert_storage_locations_available(ARRAY[p_source_silo_id]);

  SELECT COALESCE(SUM(COALESCE(NULLIF(lot->>'quantity', '')::numeric, 0)), 0)
  INTO v_total FROM jsonb_array_elements(p_lots) AS lot;
  IF v_total <= 0 THEN
    RAISE EXCEPTION 'Quantity must be greater than zero';
  END IF;
  IF v_total > COALESCE(v_silo.quantity, 0) + 0.0001 THEN
    RAISE EXCEPTION 'Only % is in % to issue', COALESCE(v_silo.quantity, 0), v_silo.name;
  END IF;
  IF v_total > COALESCE(v_silo.quantity, 0) - public.storage_place_reserved(p_source_silo_id) + 0.0001 THEN
    RAISE EXCEPTION 'Only % ton is free to issue from %; the rest is waiting for Transfer Complete',
      round(GREATEST(0, COALESCE(v_silo.quantity, 0) - public.storage_place_reserved(p_source_silo_id)), 3), v_silo.name;
  END IF;

  v_number := nextval('public.mill_batch_seq');
  v_name := 'MB' || v_number;

  FOR v_lot IN
    SELECT lot FROM jsonb_array_elements(p_lots) AS lot
    ORDER BY COALESCE(NULLIF(lot->>'quantity', '')::numeric, 0) DESC
  LOOP
    v_qty := COALESCE(NULLIF(v_lot->>'quantity', '')::numeric, 0);
    CONTINUE WHEN v_qty <= 0;
    v_plant_batch_id := (SELECT batch.id FROM public.plant_batches AS batch
      WHERE batch.id = NULLIF(v_lot->>'plant_batch_id', '')::uuid);
    v_cooked_batch_id := (SELECT batch.id FROM public.cooked_plant_batches AS batch
      WHERE batch.id = NULLIF(v_lot->>'cooked_plant_batch_id', '')::uuid);
    -- The paddy batch a lot came from: its own issue, else what its plant or cooking batch records.
    v_issue_id := (SELECT issue.id FROM public.paddy_issued_for_production AS issue
      WHERE issue.id = NULLIF(v_lot->>'paddy_issued_for_production_id', '')::uuid);
    IF v_issue_id IS NULL AND v_plant_batch_id IS NOT NULL THEN
      SELECT allocation.source_issue_id INTO v_issue_id
      FROM public.plant_batch_source_allocations AS allocation
      WHERE allocation.plant_batch_id = v_plant_batch_id AND allocation.source_issue_id IS NOT NULL
      ORDER BY allocation.quantity DESC LIMIT 1;
      v_issue_id := COALESCE(v_issue_id, (SELECT issue.id FROM public.plant_batches AS batch
        JOIN public.paddy_issued_for_production AS issue ON issue.id = batch.originating_issue_id
        WHERE batch.id = v_plant_batch_id));
    END IF;
    v_paddy_batch_id := COALESCE(
      (SELECT issue.batch_id FROM public.paddy_issued_for_production AS issue WHERE issue.id = v_issue_id),
      (SELECT paddy.id FROM public.plant_batches AS batch
        JOIN public.paddy_batches AS paddy ON paddy.id = batch.paddy_batch_id WHERE batch.id = v_plant_batch_id),
      (SELECT paddy.id FROM public.cooked_plant_batches AS batch
        JOIN public.paddy_batches AS paddy ON paddy.id = batch.paddy_batch_id WHERE batch.id = v_cooked_batch_id),
      (SELECT paddy.id FROM public.cooked_plant_batch_sources AS source
        JOIN public.paddy_batches AS paddy ON paddy.id = source.paddy_batch_id
        WHERE source.cooked_plant_batch_id = v_cooked_batch_id ORDER BY source.quantity DESC LIMIT 1)
    );
    IF v_main_paddy_batch_id IS NULL AND v_paddy_batch_id IS NOT NULL THEN
      v_main_paddy_batch_id := v_paddy_batch_id;
      v_main_issue_id := COALESCE(v_issue_id, (SELECT issue.id FROM public.paddy_issued_for_production AS issue
        WHERE issue.batch_id = v_paddy_batch_id ORDER BY issue.created_at DESC LIMIT 1));
    END IF;

    -- Left the silo for the mill.
    INSERT INTO public.drying_events(
      paddy_silo_id, unload_silo_id, qty, status, created_at, unloaded_at,
      process, variety, process_done, issued_group_key,
      plant_batch_id, dried_plant_batch_id, cooked_plant_batch_id, paddy_issued_for_production_id
    ) VALUES (
      p_source_silo_id, NULL, v_qty, 'unloaded', v_event_at, v_event_at,
      NULLIF(trim(COALESCE(v_lot->>'process', '')), ''),
      NULLIF(trim(COALESCE(v_lot->>'variety', '')), ''),
      NULLIF(trim(COALESCE(v_lot->>'process_done', '')), ''),
      v_name,
      v_plant_batch_id,
      (SELECT batch.id FROM public.dried_plant_batches AS batch WHERE batch.id = NULLIF(v_lot->>'dried_plant_batch_id', '')::uuid),
      v_cooked_batch_id,
      v_issue_id
    ) RETURNING id INTO v_event_id;
    v_first_event_id := COALESCE(v_first_event_id, v_event_id);
    v_sources := v_sources || jsonb_build_object(
      'event_id', v_event_id,
      'paddy_batch_id', v_paddy_batch_id,
      'batch_name', trim(COALESCE(v_lot->>'batch_name', '')),
      'lot_number', trim(COALESCE(v_lot->>'lot_number', ''))
    );
  END LOOP;

  IF v_main_issue_id IS NULL OR v_main_paddy_batch_id IS NULL THEN
    RAISE EXCEPTION 'Cannot issue to the mill because the paddy batch this grain came from is not recorded';
  END IF;

  -- A batch of several processes or varieties names them all, the largest first.
  SELECT string_agg(part.value, ', ' ORDER BY part.quantity DESC, part.value) INTO v_process
  FROM (
    SELECT public.mill_process_token(lot->>'process') AS value,
           SUM(COALESCE(NULLIF(lot->>'quantity', '')::numeric, 0)) AS quantity
    FROM jsonb_array_elements(p_lots) AS lot
    WHERE public.mill_process_token(lot->>'process') <> ''
    GROUP BY 1
  ) AS part;
  SELECT string_agg(part.value, ', ' ORDER BY part.quantity DESC, part.value) INTO v_variety
  FROM (
    SELECT trim(lot->>'variety') AS value,
           SUM(COALESCE(NULLIF(lot->>'quantity', '')::numeric, 0)) AS quantity
    FROM jsonb_array_elements(p_lots) AS lot
    WHERE trim(COALESCE(lot->>'variety', '')) <> ''
    GROUP BY 1
  ) AS part;

  INSERT INTO public.mill_transfers(
    id, mb_number, source_silo_id, source_event_id, paddy_batch_id, paddy_issued_for_production_id,
    batch_number, quantity, variety, process, issued_at
  ) VALUES (
    v_transfer_id, v_number, p_source_silo_id, v_first_event_id, v_main_paddy_batch_id, v_main_issue_id,
    v_name, v_total,
    COALESCE(v_variety, '—'),
    COALESCE(v_process, public.default_process_key()),
    v_event_at
  );

  INSERT INTO public.mill_batch_sources(
    mill_transfer_id, quantity, batch_name, variety, process, process_done, lot_number,
    paddy_batch_id, paddy_issued_for_production_id, plant_batch_id, dried_plant_batch_id,
    cooked_plant_batch_id, source_event_id, created_at
  )
  SELECT v_transfer_id, event.qty, NULLIF(source->>'batch_name', ''), event.variety, event.process,
         event.process_done, NULLIF(source->>'lot_number', ''),
         NULLIF(source->>'paddy_batch_id', '')::uuid,
         event.paddy_issued_for_production_id, event.plant_batch_id, event.dried_plant_batch_id,
         event.cooked_plant_batch_id, event.id, v_event_at
  FROM jsonb_array_elements(v_sources) AS source
  JOIN public.drying_events AS event ON event.id = (source->>'event_id')::uuid;

  UPDATE public.storage_places
  SET quantity = GREATEST(0, COALESCE(quantity, 0) - v_total),
      activity_status = 'unloading',
      unloading_qty = COALESCE(unloading_qty, 0) + v_total
  WHERE id = p_source_silo_id;

  INSERT INTO public.storage_activity_events(
    physical_place_id, event_type, workflow_type, workflow_id, quantity, unit,
    source_place_id, destination_place_id, event_at, metadata, created_by
  ) VALUES (
    p_source_silo_id, 'unloading_started', 'issue_to_mill', v_transfer_id, v_total, 'ton',
    p_source_silo_id, NULL, v_event_at,
    jsonb_build_object('destination_name', 'To Mill', 'batch_name', v_name), auth.uid()
  );
  RETURN v_transfer_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.issue_to_mill(p_source_silo_id uuid, p_source_event_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_event public.drying_events;
  v_issue public.paddy_issued_for_production;
  v_batch public.paddy_batches;
  v_transfer_id uuid;
  v_new_issue_id uuid;
  v_silo_qty numeric;
  v_issue_name text;
  v_event_at timestamptz := now();
BEGIN
  IF NOT public.is_staff(auth.uid()) THEN
    RAISE EXCEPTION 'Only mill staff can issue to the mill';
  END IF;
  SELECT * INTO v_event FROM public.drying_events WHERE id = p_source_event_id AND status = 'unloaded' FOR UPDATE;
  IF NOT FOUND OR v_event.unload_silo_id <> p_source_silo_id THEN RAISE EXCEPTION 'Selected Mill source batch is not eligible'; END IF;
  SELECT quantity INTO v_silo_qty FROM public.storage_places WHERE id = p_source_silo_id AND type = 'mill_paddy_silo' FOR UPDATE;
  IF NOT FOUND OR COALESCE(v_silo_qty, 0) < v_event.qty THEN RAISE EXCEPTION 'Mill Paddy Silo does not have enough quantity'; END IF;
  SELECT * INTO v_issue FROM public.paddy_issued_for_production WHERE id = v_event.paddy_issued_for_production_id;
  SELECT * INTO v_batch FROM public.paddy_batches WHERE id = v_issue.batch_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Selected source batch is missing paddy batch data'; END IF;
  v_issue_name := 'MILL BATCH ' || to_char(v_event_at, 'YYYYMMDDHH24MISSMS') || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6);
  INSERT INTO public.paddy_issued_for_production(batch_id, issued_qty, issued_date, issue_name, issued_at, process)
  VALUES(v_batch.id, v_event.qty, v_event_at, v_issue_name, v_event_at, COALESCE(v_event.process, v_issue.process, public.default_process_key())) RETURNING id INTO v_new_issue_id;
  INSERT INTO public.mill_transfers(source_silo_id, source_event_id, paddy_batch_id, paddy_issued_for_production_id, batch_number, quantity, variety, process, issued_at)
  VALUES(p_source_silo_id, p_source_event_id, v_batch.id, v_new_issue_id, v_issue_name, v_event.qty, COALESCE(v_event.variety, v_batch.variety), COALESCE(v_event.process, v_issue.process, public.default_process_key()), v_event_at)
  RETURNING id INTO v_transfer_id;
  UPDATE public.drying_events SET status = 'issued_to_production' WHERE id = p_source_event_id;
  UPDATE public.storage_places SET quantity = quantity - v_event.qty, activity_status = 'unloading', unloading_qty = COALESCE(unloading_qty, 0) + v_event.qty WHERE id = p_source_silo_id;
  INSERT INTO public.storage_activity_events(physical_place_id,event_type,workflow_type,workflow_id,quantity,unit,source_place_id,destination_place_id,event_at,metadata,created_by)
  VALUES(p_source_silo_id, 'unloading_started', 'issue_to_mill', v_transfer_id, v_event.qty, 'ton', p_source_silo_id, NULL, v_event_at,
    jsonb_build_object('destination_name','To Mill','variety',COALESCE(v_event.variety, v_batch.variety),'process',COALESCE(v_event.process, v_issue.process, public.default_process_key())), auth.uid());
  RETURN v_transfer_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.start_cooking_load(p_cooker_id uuid, p_process_done text DEFAULT 'steam'::text, p_target_duration_seconds integer DEFAULT NULL::integer)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_operation public.cooker_operations;
  v_operation_id uuid;
  v_event_at timestamptz := now();
  v_holding_ids uuid[];
  v_holding_quantity numeric := 0;
  v_first_plant_batch uuid;
  v_first_silo uuid;
  v_process text;
  v_variety text;
  v_batch_number integer;
  v_run_number integer;
BEGIN
  IF NOT public.is_staff(auth.uid()) THEN
    RAISE EXCEPTION 'Only mill staff can do this';
  END IF;
  -- Cookers only steam; boilers only boil.
  SELECT CASE WHEN type = 'boiler' THEN 'boiled' ELSE 'steam' END
  INTO p_process_done
  FROM public.storage_places
  WHERE id = p_cooker_id;
  IF p_process_done NOT IN ('steam', 'boiled') THEN
    RAISE EXCEPTION 'Cooker Process Done must be steam or boiled';
  END IF;

  SELECT operation.id INTO v_operation_id
  FROM public.cooker_operations AS operation
  WHERE operation.cooker_id = p_cooker_id
    AND operation.status = 'cooking'
  ORDER BY operation.cooking_started_at DESC
  LIMIT 1
  FOR UPDATE;
  IF v_operation_id IS NOT NULL THEN
    RETURN v_operation_id;
  END IF;

  PERFORM 1 FROM public.storage_places WHERE id = p_cooker_id AND type IN ('cooker', 'boiler') FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Cooker not found';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.cooker_unload_batches AS unload
    WHERE unload.cooker_id = p_cooker_id AND unload.status = 'transfer_pending'
  ) THEN
    RAISE EXCEPTION 'Complete the pending unload from this Cooker before starting it';
  END IF;

  PERFORM 1
  FROM public.cooker_holding_entries AS holding
  WHERE holding.cooker_id = p_cooker_id AND holding.status = 'open'
  FOR UPDATE;

  SELECT array_agg(holding.id ORDER BY holding.transferred_at, holding.entered_at, holding.id),
         COALESCE(SUM(holding.quantity), 0)
  INTO v_holding_ids, v_holding_quantity
  FROM public.cooker_holding_entries AS holding
  WHERE holding.cooker_id = p_cooker_id
    AND holding.status = 'open'
    AND holding.transferred_at IS NOT NULL;

  -- A load that was cooked before, switched off, and is still in the cooker.
  SELECT operation.* INTO v_operation
  FROM public.cooker_operations AS operation
  WHERE operation.cooker_id = p_cooker_id
    AND operation.status IN ('issued', 'completed')
    AND operation.transfer_completed_at IS NOT NULL
    AND COALESCE((
      SELECT cooked.remaining_quantity FROM public.cooked_plant_batches AS cooked
      WHERE cooked.cooker_operation_id = operation.id
      ORDER BY cooked.created_at DESC LIMIT 1
    ), operation.quantity) > 0
  ORDER BY operation.issued_at DESC
  LIMIT 1
  FOR UPDATE;
  v_operation_id := v_operation.id;

  IF v_operation_id IS NULL AND COALESCE(v_holding_quantity, 0) <= 0 THEN
    IF EXISTS (
      SELECT 1 FROM public.cooker_holding_entries AS holding
      WHERE holding.cooker_id = p_cooker_id AND holding.status = 'open'
    ) THEN
      RAISE EXCEPTION 'Complete the transfer to this Cooker before starting it';
    END IF;
    RAISE EXCEPTION 'This Cooker is empty. Issue paddy to it and complete the transfer first';
  END IF;

  IF COALESCE(v_holding_quantity, 0) > 0 THEN
    UPDATE public.cooker_holding_entries
    SET status = 'closed', closed_at = v_event_at
    WHERE id = ANY(v_holding_ids);

    SELECT holding.plant_batch_id INTO v_first_plant_batch
    FROM public.cooker_holding_entries AS holding
    WHERE holding.id = ANY(v_holding_ids)
    ORDER BY holding.transferred_at, holding.entered_at, holding.id
    LIMIT 1;

    SELECT allocation.source_silo_id INTO v_first_silo
    FROM public.plant_batch_source_allocations AS allocation
    WHERE allocation.plant_batch_id = v_first_plant_batch
    ORDER BY allocation.created_at, allocation.id
    LIMIT 1;

    SELECT public.join_distinct_labels(array_agg(pb.process)),
           public.join_distinct_labels(array_agg(pb.variety))
    INTO v_process, v_variety
    FROM public.cooker_holding_entries AS holding
    JOIN public.plant_batches AS pb ON pb.id = holding.plant_batch_id
    WHERE holding.id = ANY(v_holding_ids);
  END IF;

  IF v_operation_id IS NULL THEN
    v_operation_id := gen_random_uuid();
    v_batch_number := nextval('public.cooker_plant_batch_seq');
    INSERT INTO public.cooker_operations(
      id, cooker_id, source_paddy_silo_id, plant_batch_id, quantity, process, process_done,
      source_process, source_variety, status, issued_at, transfer_completed_at, cooking_started_at,
      batch_number, target_duration_seconds, lifecycle_version
    ) VALUES (
      v_operation_id, p_cooker_id, v_first_silo, v_first_plant_batch, v_holding_quantity,
      COALESCE(v_process, public.default_process_key()), p_process_done,
      COALESCE(v_process, public.default_process_key()), COALESCE(v_variety, 'Mixed'), 'cooking', v_event_at, v_event_at, v_event_at,
      v_batch_number, NULLIF(p_target_duration_seconds, 0), 'clean_v1'
    );
    INSERT INTO public.cooker_plant_batches(
      cooker_operation_id, batch_number, total_quantity, remaining_quantity,
      process, process_done, variety, status
    ) VALUES (
      v_operation_id, v_batch_number, v_holding_quantity, v_holding_quantity,
      COALESCE(v_process, public.default_process_key()), p_process_done, COALESCE(v_variety, 'Mixed'), 'cooking'
    );
  ELSE
    UPDATE public.cooker_operations
    SET quantity = quantity + COALESCE(v_holding_quantity, 0),
        status = 'cooking',
        process_done = p_process_done,
        cooking_started_at = COALESCE(cooking_started_at, v_event_at),
        cooking_completed_at = NULL,
        target_duration_seconds = NULLIF(p_target_duration_seconds, 0),
        updated_at = v_event_at
    WHERE id = v_operation_id;
    UPDATE public.cooker_plant_batches
    SET total_quantity = total_quantity + COALESCE(v_holding_quantity, 0),
        remaining_quantity = remaining_quantity + COALESCE(v_holding_quantity, 0),
        process_done = p_process_done,
        status = 'cooking',
        updated_at = v_event_at
    WHERE cooker_operation_id = v_operation_id;
    UPDATE public.cooked_plant_batches
    SET total_quantity = total_quantity + COALESCE(v_holding_quantity, 0),
        remaining_quantity = remaining_quantity + COALESCE(v_holding_quantity, 0),
        process_done = p_process_done,
        updated_at = v_event_at
    WHERE cooker_operation_id = v_operation_id AND status = 'active';
  END IF;

  IF COALESCE(v_holding_quantity, 0) > 0 THEN
    INSERT INTO public.cooker_operation_sources(
      cooker_operation_id, source_paddy_silo_id, plant_batch_id, quantity
    )
    SELECT v_operation_id,
      (SELECT allocation.source_silo_id FROM public.plant_batch_source_allocations AS allocation
       WHERE allocation.plant_batch_id = holding.plant_batch_id
       ORDER BY allocation.created_at, allocation.id LIMIT 1),
      holding.plant_batch_id, holding.quantity
    FROM public.cooker_holding_entries AS holding
    WHERE holding.id = ANY(v_holding_ids);

    INSERT INTO public.cooked_plant_batch_sources(
      cooked_plant_batch_id, source_paddy_silo_id, plant_batch_id, quantity
    )
    SELECT cooked.id,
      (SELECT allocation.source_silo_id FROM public.plant_batch_source_allocations AS allocation
       WHERE allocation.plant_batch_id = holding.plant_batch_id
       ORDER BY allocation.created_at, allocation.id LIMIT 1),
      holding.plant_batch_id, holding.quantity
    FROM public.cooker_holding_entries AS holding
    JOIN public.cooked_plant_batches AS cooked
      ON cooked.cooker_operation_id = v_operation_id AND cooked.status = 'active'
    WHERE holding.id = ANY(v_holding_ids)
    ON CONFLICT DO NOTHING;

    UPDATE public.analysis_records AS analysis
    SET processing_load_id = v_operation_id
    WHERE analysis.plant_batch_id IN (
        SELECT holding.plant_batch_id FROM public.cooker_holding_entries AS holding
        WHERE holding.id = ANY(v_holding_ids)
      )
      AND analysis.processing_load_id IS NULL
      AND analysis.analysis_scope <> 'combined';
  END IF;

  SELECT COALESCE(MAX(run.run_number), 0) + 1 INTO v_run_number
  FROM public.cooker_runs AS run
  WHERE run.cooker_operation_id = v_operation_id;

  INSERT INTO public.cooker_runs(
    cooker_operation_id, run_number, started_at, process_done, target_duration_seconds
  ) VALUES (
    v_operation_id, v_run_number, v_event_at, p_process_done, NULLIF(p_target_duration_seconds, 0)
  );

  UPDATE public.storage_places
  SET activity_status = 'cooking',
      loading_process = COALESCE(v_process, loading_process),
      loading_variety = COALESCE(v_variety, loading_variety)
  WHERE id = p_cooker_id;

  INSERT INTO public.storage_activity_events(
    physical_place_id, event_type, workflow_type, workflow_id, quantity, unit,
    destination_place_id, event_at, metadata, created_by, processing_load_id
  )
  SELECT p_cooker_id, 'cooking_started', 'cooking', v_operation_id, operation.quantity, 'ton',
    p_cooker_id, v_event_at,
    jsonb_build_object('process', operation.process, 'variety', operation.source_variety,
      'process_done', p_process_done, 'run_number', v_run_number),
    auth.uid(), v_operation_id
  FROM public.cooker_operations AS operation WHERE operation.id = v_operation_id;

  RETURN v_operation_id;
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
  END LOOP;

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
    INSERT INTO public.production_runs(
      run_date, batch_id, paddy_issued_for_production_id, paddy_silo_id, batti_id, process,
      paddy_used_qtl, rice_qtl, bran_qtl, broken_rice_qtl, husk_qtl, notes, created_by
    ) VALUES (
      COALESCE(p_run_date, CURRENT_DATE), v_issue.batch_id, v_issue.id,
      -- Only a paddy silo reads its lots from this record; other kinds get an arrival in the
      -- movement record when the load is completed.
      CASE WHEN v_type = 'paddy_silo' THEN v_share.place_id ELSE NULL END,
      p_batti_id,
      COALESCE(NULLIF(trim(COALESCE(v_issue.process, '')), ''), NULLIF(trim(COALESCE(p_process, '')), ''), public.default_process_key()),
      v_share.quantity, 0, 0, 0, 0, NULL, auth.uid()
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
        loading_qty_qtl = v_place.quantity,
        loading_batti_id = p_batti_id,
        loading_process = NULLIF(trim(COALESCE(p_process, '')), ''),
        loading_variety = NULLIF(trim(COALESCE(p_variety, '')), ''),
        loading_started_by = auth.uid()
    WHERE sp.id = v_place.place_id;
  END LOOP;

  -- What goes into each godown (lot, product, variety) is saved in this same step, so an
  -- issue that is refused leaves no plan behind.
  IF p_godown_plans IS NOT NULL AND jsonb_typeof(p_godown_plans) = 'array' THEN
    FOR v_plan IN SELECT value FROM jsonb_array_elements(p_godown_plans) LOOP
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
  END IF;
END;
$function$;

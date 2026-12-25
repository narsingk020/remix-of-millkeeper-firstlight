-- A number already used by an existing batch is skipped, so issuing a truck never fails on a duplicate.
CREATE OR REPLACE FUNCTION public.next_batch_number()
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_number text;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.is_staff(auth.uid()) THEN
    RAISE EXCEPTION 'Only mill staff can take a batch number';
  END IF;
  LOOP
    v_number := 'PB-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.batch_seq')::text, 4, '0');
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.paddy_batches pb WHERE pb.batch_number = v_number);
  END LOOP;
  RETURN v_number;
END;
$function$;
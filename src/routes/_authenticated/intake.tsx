import { createFileRoute } from "@tanstack/react-router";
import { defaultProcessKey, processOptions } from "@/lib/processes";
import { useProcesses } from "@/lib/use-processes";
import {
  findPartyByName,
  insertOrReuseParty,
  resolveTruckOwner,
  truckOwnerUpdates,
} from "@/lib/party-match";
import { useState, useEffect, useMemo, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/db";
import { PageHeader } from "@/components/page-header";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import {
  deductionKgFromPct,
  fillDeductionFromPct,
  parseRate,
  pendingUnloadPrefill,
  unloadAmount,
} from "@/lib/intake-deduction";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { toast } from "sonner";
import { useLanguage } from "@/lib/language";
import { getIntlLocale } from "@/lib/language-settings";
import {
  kgToQtl,
  qtl,
  ton,
  tonToKg,
  tonToQtl,
  fmtDate,
  fmtDateTime,
  fmtAmount,
  sentenceCaseProcess,
} from "@/lib/format";
import { GodownPhotoInput } from "@/components/godown-photo-input";
import { StorageActivityCard } from "@/components/storage-activity-card";
import { getDerivedQty } from "@/lib/inventory";
import { LabelChips, PercentChips, TextChips } from "@/components/percent-chips";
import {
  filterLotSuggestions,
  lotSuggestionLabel,
  lotSuggestions,
  type LotRow,
} from "@/lib/lot-suggestions";
import { sameBadgeText } from "@/lib/badge-presets";
import { useBadgePresets } from "@/lib/use-badge-presets";
import { addDraftOwners, addDraftTrucks, buildTruckDirectory } from "@/lib/truck-suggestions";
import {
  hasIntakeDraftContent,
  assignIssueNumbers,
  issueNumberForInsert,
  issueToUnloadLabel,
  NEW_INTAKE_DRAFT_KEY,
  mergeIntakeBoxesForSave,
  newIntakeBoxesFromDrafts,
  stampDraftBoxes,
  syncIntakeBoxes,
  pickUnloadForm,
  unloadDraftKey,
  type UnloadDraft,
} from "@/lib/intake-drafts";
import { supabase as typedSupabase } from "@/integrations/supabase/client";
import { useSession } from "@/lib/auth";
import { Badge } from "@/components/ui/badge";
import { SiloDisplayGraphic } from "@/components/silo-display-graphic";
import { ActiveTransferAdjustments } from "@/components/transfer-adjustments";
import { lotsFromInventory, useMismatchGuard } from "@/components/grain-mismatch-guard";
import { useGodownLots } from "@/components/godown-arrival";
import { lotDiffersNote } from "@/lib/owner-alerts";
import { useOwnerAlerts } from "@/lib/use-owner-alerts";
import { busyReason, roomLeft } from "@/lib/storage-activity";
import {
  arrivalProblem,
  findLot,
  isGodown,
  lotVarietyMismatch,
  resolveLot,
} from "@/lib/godown-arrivals";
import { flushTransferAdjustments } from "@/lib/transfer-adjustment-saves";
import { isPlacePicked } from "@/lib/place-picks";
import { usePlacePick } from "@/lib/use-place-picks";
import { PLACE_KIND_LABELS, isGodownKind, isRiceKind, placeEntries } from "@/lib/storage-moves";
import { useRiceLotRecords } from "@/lib/use-rice-lots";
import { planUnload, roomLeftForUnload, settleUnload } from "@/lib/direct-to-plant";
import { createInFlight } from "@/lib/in-flight";
import { canonicalVariety, distinctVarieties, suggestVarieties } from "@/lib/variety-suggestions";

/** What goes into one godown, saved by the database together with the unload completion. */
type GodownPlan = {
  godown_id: string;
  lot_number: string;
  product: string;
  variety: string;
  quantity: number;
  source: string;
};

/**
 * The rows of a list the screen reads. A list that could not be read says so instead of
 * looking like an empty one.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- this screen reads loosely typed rows
function loadedRows(result: { data: any[] | null; error: unknown }): any[] {
  if (result.error) {
    console.error("Intake could not load a list:", result.error);
    toast.error("Some records could not be loaded. The lists shown may be incomplete.", {
      id: "intake-load-failed",
    });
    throw result.error;
  }
  return result.data ?? [];
}

export const Route = createFileRoute("/_authenticated/intake")({
  head: () => ({ meta: [{ title: "Paddy Intake — Rice Mill Ops" }] }),
  component: Intake,
});

function kgInputToStoredTon(value: number | string | null | undefined): number {
  const v = Number(value ?? 0);
  return Number.isFinite(v) ? v / 1000 : 0;
}

function KgTonPair({ value, label }: { value: number | string | null | undefined; label: string }) {
  const { t } = useLanguage();
  const kgValue = Number(value ?? 0);
  const tonValue = kgInputToStoredTon(kgValue);
  const displayLabel = label.toUpperCase();

  return (
    <div className="rounded-md border border-border bg-muted/60 px-3 py-2 min-h-[62px]">
      <div className="text-[10px] font-medium uppercase tracking-[0.25em] text-muted-foreground">
        {displayLabel}
      </div>
      <div className="mt-2 font-mono text-base tabular-nums text-foreground">
        {tonValue.toLocaleString(getIntlLocale(), { maximumFractionDigits: 3 })} {t("ton")}
      </div>
    </div>
  );
}

function Intake() {
  const { t } = useLanguage();
  const { processes } = useProcesses();
  const qc = useQueryClient();
  const { user } = useSession();
  const sanitizePhoneInput = (value: string, existingValue?: string) => {
    const digits = (value ?? "").replace(/\D/g, "");
    const existingDigits = (existingValue ?? "").replace(/\D/g, "");

    if (!digits) return "";
    if (existingDigits && digits === existingDigits) return existingValue ?? digits;
    if (digits.length > 10) {
      toast.error(t("Phone number cannot exceed 10 digits"));
      return digits.slice(0, 10);
    }
    return digits;
  };

  const [activeTab, setActiveTab] = useState<"new" | "pending" | "recent">("new");
  const DRAFT_KEY = "intake-form-draft";
  const COMPLETE_DRAFT_KEY = "intake-complete-draft";
  const PENDING_COMPLETE_KEY = "intake-pending-complete-draft";
  const ISSUE_BOXES_KEY = "intake-issue-boxes-draft";
  const UNLOAD_DRAFTS_KEY = "intake-unload-drafts";
  const defaultForm = {
    intake_date: new Date().toISOString().slice(0, 10),
    truck_number: "",
    truck_owner_party_id: "",
    truck_owner_name: "",
    truck_owner_number: "",
    owner_type: "private" as "private" | "government",
    owner_party_id: "",
    owner_name: "",
    owner_contact_no: "",
    truck_sheet_number: "",
    govt_centre_id: "",
    variety: "",
    gross: "",
    moisture: "",
    deduction_pct: "",
    purchase_rate_qtl: "",
    storage_choice: "stored" as "stored" | "drying" | "direct_production",
    remarks: "",
    storage_image_url: null as string | null,
  };
  const loadDraft = <T,>(key: string, defaultValue: T): T => {
    if (typeof window === "undefined") return defaultValue;
    try {
      const raw = sessionStorage.getItem(key) ?? localStorage.getItem(key);
      if (!raw) return defaultValue;
      const parsed = JSON.parse(raw);
      if (Array.isArray(defaultValue)) {
        return (Array.isArray(parsed) ? parsed : defaultValue) as T;
      }
      if (defaultValue && typeof defaultValue === "object") {
        return { ...defaultValue, ...parsed } as T;
      }
      return parsed as T;
    } catch (e) {
      return defaultValue;
    }
  };
  const saveDraft = (key: string, value: any) => {
    if (typeof window === "undefined") return;
    try {
      const serialized = JSON.stringify(value);
      sessionStorage.setItem(key, serialized);
      localStorage.setItem(key, serialized);
    } catch {
      // A refresh or draft save that fails is not worth stopping for.
    }
  };
  const [form, setForm] = useState(() => loadDraft(DRAFT_KEY, defaultForm));
  const createIssueBox = () => ({
    ...defaultForm,
    id: `intake-box-${Date.now()}-${Math.random().toString(16).slice(2)}`,
  });
  const getInitialIssueBoxes = () => {
    const draft = loadDraft(ISSUE_BOXES_KEY, [createIssueBox()]);
    return Array.isArray(draft) && draft.length ? draft : [createIssueBox()];
  };
  const [issueBoxes, setIssueBoxes] = useState<any[]>(getInitialIssueBoxes);

  const updateIssueBox = (id: string, next: Partial<any>) => {
    setIssueBoxes((boxes) => boxes.map((box) => (box.id === id ? { ...box, ...next } : box)));
  };
  const applyTruckNumberToBox = (id: string, nextTruckNumber: string) => {
    const match = (truckOwners ?? []).find(
      (entry: any) =>
        normalizeIdValue(entry.truck_number || "") === normalizeIdValue(nextTruckNumber),
    );
    setIssueBoxes((boxes) =>
      boxes.map((box) => {
        if (box.id !== id) return box;
        return {
          ...box,
          truck_number: nextTruckNumber,
          truck_owner_party_id: match?.id || box.truck_owner_party_id,
          truck_owner_name: match?.owner_name || box.truck_owner_name,
          truck_owner_number: match?.owner_number || box.truck_owner_number,
        };
      }),
    );
  };
  const applyOwnerNameToBox = (id: string, nextOwnerName: string) => {
    const ownerMatch = ownerChoices.find(
      (p: any) =>
        p.party_category !== "government" &&
        (p.name || "").trim().toLowerCase() === nextOwnerName.trim().toLowerCase(),
    );
    setIssueBoxes((boxes) =>
      boxes.map((box) => {
        if (box.id !== id) return box;
        return {
          ...box,
          owner_name: nextOwnerName,
          owner_party_id: ownerMatch?.id || box.owner_party_id,
          owner_contact_no: ownerMatch?.phone || box.owner_contact_no,
        };
      }),
    );
  };
  /** The truck owner is also the paddy owner: copy name and phone across in one tap. */
  const copyTruckOwnerToOwner = (id: string) => {
    setIssueBoxes((boxes) =>
      boxes.map((box) => {
        if (box.id !== id) return box;
        const name = (box.truck_owner_name || "").trim();
        if (!name) return box;
        const match = (parties ?? []).find(
          (p: any) =>
            p.party_category !== "government" &&
            (p.name || "").trim().toLowerCase() === name.toLowerCase(),
        );
        return {
          ...box,
          owner_name: match?.name || name,
          owner_party_id: match?.id || "",
          owner_contact_no: box.truck_owner_number || match?.phone || "",
        };
      }),
    );
  };
  const addIssueBox = () => setIssueBoxes((boxes) => [...boxes, createIssueBox()]);

  const [pendingComplete, setPendingComplete] = useState<any>(() =>
    loadDraft(PENDING_COMPLETE_KEY, null),
  );
  const completeDefaultForm = {
    bag_size: "" as string,
    number_of_bags: "",
    lot_number: "",
    tare: "0",
    deduction: "0",
    deduction_pct: "0",
    process: "",
    remarks: "",
    batti_id: "",
    paddy_silo_id: "",
    start_location_id: "",
    // Direct to Plant: the places picked to unload into, in fill order.
    start_location_ids: [] as string[],
    storage_image_url: null as string | null,
    purchase_rate_qtl: "",
  };
  const [completeForm, setCompleteForm] = useState(() =>
    loadDraft(COMPLETE_DRAFT_KEY, completeDefaultForm),
  );
  const [bagSizeInputOpen, setBagSizeInputOpen] = useState(false);
  const badgePresets = useBadgePresets();
  const ownerAlerts = useOwnerAlerts();

  const { data: previousBagSizes = [] } = useQuery({
    queryKey: ["bag-sizes"],
    queryFn: async () => {
      const res = await supabase
        .from("paddy_batches")
        .select("bag_size")
        .not("bag_size", "is", null)
        .order("created_at", { ascending: false });
      // Get unique bag sizes from all records
      const uniqueSizes = new Set<string>();
      loadedRows(res).forEach((batch: any) => {
        if (batch.bag_size && batch.bag_size.trim()) {
          uniqueSizes.add(batch.bag_size.trim());
        }
      });
      return Array.from(uniqueSizes).sort();
    },
  });

  useEffect(() => saveDraft(DRAFT_KEY, form), [form]);
  useEffect(() => saveDraft(COMPLETE_DRAFT_KEY, completeForm), [completeForm]);
  useEffect(() => saveDraft(PENDING_COMPLETE_KEY, pendingComplete), [pendingComplete]);
  useEffect(() => saveDraft(ISSUE_BOXES_KEY, issueBoxes), [issueBoxes]);

  // What was typed for each pending unload, so Hide / Cancel never throws it away.
  const [unloadDrafts, setUnloadDrafts] = useState<Record<string, UnloadDraft<any>>>(() =>
    loadDraft(UNLOAD_DRAFTS_KEY, {}),
  );
  useEffect(() => saveDraft(UNLOAD_DRAFTS_KEY, unloadDrafts), [unloadDrafts]);
  const openUnloadId: string | undefined = pendingComplete?.id;
  useEffect(() => {
    if (!openUnloadId) return;
    setUnloadDrafts((drafts) => {
      const prev = drafts[openUnloadId];
      if (prev && JSON.stringify(prev.form) === JSON.stringify(completeForm)) return drafts;
      return { ...drafts, [openUnloadId]: { form: completeForm, at: prev ? Date.now() : 0 } };
    });
  }, [completeForm, openUnloadId]);

  // Drafts saved with the Save Draft button live in the database, so another device can continue.
  const { data: savedDrafts, isSuccess: savedDraftsLoaded } = useQuery({
    queryKey: ["intake-drafts"],
    queryFn: async () => {
      const { data, error } = await typedSupabase
        .from("intake_drafts")
        .select("draft_key, data, updated_at");
      if (error) throw error;
      return data ?? [];
    },
    // Another login or device may save a draft at any time.
    refetchInterval: 10_000,
    refetchOnWindowFocus: true,
  });
  const findSavedDraft = (key: string) => (savedDrafts ?? []).find((row) => row.draft_key === key);
  const saveDraftToMill = useMutation({
    mutationFn: async (input: { key: string; data: unknown | null; notify?: boolean }) => {
      if (input.data === null) {
        const { error } = await typedSupabase
          .from("intake_drafts")
          .delete()
          .eq("draft_key", input.key);
        if (error) throw error;
        return;
      }
      const { error } = await typedSupabase.from("intake_drafts").upsert({
        draft_key: input.key,
        data: input.data as never,
        updated_at: new Date().toISOString(),
        updated_by: user?.id ?? null,
      });
      if (error) throw error;
    },
    onSuccess: (_data, input) => {
      qc.invalidateQueries({ queryKey: ["intake-drafts"] });
      if (input.notify) toast.success(t("Draft saved"));
    },
    onError: (e: any) => toast.error(e.message),
  });
  // New Paddy Intake boxes saved to the mill, as this device last saw them (box id -> signature).
  const knownSavedBoxes = useRef<Map<string, string>>(new Map());
  const saveNewDraftToMill = useMutation({
    mutationFn: async (input: { boxes: any[]; notify?: boolean }) => {
      const { data: rows, error: readError } = await typedSupabase
        .from("intake_drafts")
        .select("draft_key, data")
        .like("draft_key", "new:%");
      if (readError) throw readError;
      const savedBoxes = newIntakeBoxesFromDrafts(rows);
      const { data: me } = user?.id
        ? await typedSupabase
            .from("profiles")
            .select("full_name, username, email")
            .eq("id", user.id)
            .maybeSingle()
        : { data: null };
      const who = me?.full_name || me?.username || me?.email || user?.email || "";
      const boxes = stampDraftBoxes(
        mergeIntakeBoxesForSave(input.boxes, savedBoxes, knownSavedBoxes.current),
        savedBoxes,
        who,
        new Date().toISOString(),
      );
      if (boxes.length > 0) {
        const { error } = await typedSupabase.from("intake_drafts").upsert({
          draft_key: NEW_INTAKE_DRAFT_KEY,
          data: { boxes } as never,
          updated_at: new Date().toISOString(),
          updated_by: user?.id ?? null,
        });
        if (error) throw error;
      }
      // Older one-per-user drafts are now part of the shared one (or nothing is left to keep).
      let stale = typedSupabase.from("intake_drafts").delete().like("draft_key", "new:%");
      if (boxes.length > 0) stale = stale.neq("draft_key", NEW_INTAKE_DRAFT_KEY);
      const { error: deleteError } = await stale;
      if (deleteError) throw deleteError;
      return boxes;
    },
    onSuccess: (saved, input) => {
      // Show who saved it and when straight away, without changing anything typed since.
      const stamps = new Map((saved as any[]).map((box) => [box.id, box]));
      setIssueBoxes((boxes) =>
        boxes.map((box) => {
          const stamp = stamps.get(box.id);
          return stamp && !box.draft_saved_at
            ? { ...box, draft_saved_at: stamp.draft_saved_at, draft_saved_by: stamp.draft_saved_by }
            : box;
        }),
      );
      qc.invalidateQueries({ queryKey: ["intake-drafts"] });
      if (input.notify) toast.success(t("Draft saved"));
    },
    onError: (e: any) => toast.error(e.message),
  });
  // Taken the moment a button is tapped, so a fast second tap never repeats the action.
  const actionLock = useRef(createInFlight()).current;
  /** Runs a button's action once; a failure is already shown by the action itself. */
  const once = (key: string, action: () => Promise<unknown>) =>
    void actionLock.run(key, action).catch(() => undefined);
  const saveNewIntakeDraft = () => {
    if (!hasIntakeDraftContent(issueBoxes)) {
      toast.error(t("Nothing to save yet"));
      return;
    }
    once("new-draft", () => saveNewDraftToMill.mutateAsync({ boxes: issueBoxes, notify: true }));
  };
  const saveUnloadDraft = (intakeId: string) =>
    once("unload-draft", () =>
      saveDraftToMill.mutateAsync({
        key: unloadDraftKey(intakeId),
        data: { form: completeForm },
        notify: true,
      }),
    );
  // Keep this device's boxes in step with what any login has saved to the mill.
  const firstDraftSync = useRef(true);
  useEffect(() => {
    if (!savedDraftsLoaded) return;
    const first = firstDraftSync.current;
    firstDraftSync.current = false;
    const result = syncIntakeBoxes<any>(
      issueBoxes,
      newIntakeBoxesFromDrafts(savedDrafts),
      knownSavedBoxes.current,
      first,
    );
    knownSavedBoxes.current = result.known;
    const next = result.boxes.length > 0 ? result.boxes : [createIssueBox()];
    if (JSON.stringify(next) !== JSON.stringify(issueBoxes)) setIssueBoxes(next);
    if (result.added > 0) toast.info(t("Saved draft restored"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedDrafts, savedDraftsLoaded]);

  // Each box shows the number its truck will get; the number is used up only when the truck is issued.
  const { data: nextIssueNumber } = useQuery({
    queryKey: ["issue-to-unload-next"],
    queryFn: async () => {
      const { data, error } = await typedSupabase.rpc("peek_issue_to_unload_number");
      if (error) throw error;
      return Number(data);
    },
  });
  useEffect(() => {
    if (!savedDraftsLoaded || !nextIssueNumber) return;
    setIssueBoxes((boxes) => assignIssueNumbers(boxes, nextIssueNumber));
  }, [issueBoxes, savedDraftsLoaded, nextIssueNumber]);

  const { data: agencies } = useQuery({
    queryKey: ["govt-agencies"],
    queryFn: async () => loadedRows(await supabase.from("govt_agencies").select("*").order("name")),
  });
  const { data: parties } = useQuery({
    queryKey: ["parties"],
    queryFn: async () => loadedRows(await supabase.from("parties").select("*").order("name")),
  });
  // The full details are the only list shown: a trimmed list would make a busy place look free.
  const {
    data: storagePlaces,
    error: storagePlacesError,
    refetch: refetchStoragePlaces,
    isFetching: storagePlacesFetching,
  } = useQuery({
    queryKey: ["storage-places"],
    queryFn: async () => {
      const res = await supabase
        .from("storage_places")
        .select(
          "id, type, name, quantity, capacity, activity_status, loading_started_at, loaded_at, loading_started_by, loading_completed_by, loading_issue_id, loading_qty_qtl, loading_batti_id, loading_process, loading_variety, drying_status, drying_qty, unloading_qty, drying_started_at, drying_completed_at",
        )
        .order("name");
      if (res.error) throw res.error;
      return res.data ?? [];
    },
  });
  const storagePlacesAlert = storagePlacesError ? (
    <div
      role="alert"
      data-testid="intake-places-error"
      className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
    >
      <span>
        {t("Could not load the places. Do not trust the list below until it loads again.")}{" "}
        {(storagePlacesError as any)?.message}
      </span>
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={storagePlacesFetching}
        onClick={() => void refetchStoragePlaces()}
      >
        {t("Try again")}
      </Button>
    </div>
  ) : null;
  const { data: siloIssued = [] } = useQuery({
    queryKey: ["intake-silos-issued"],
    queryFn: async () =>
      loadedRows(
        await supabase
          .from("paddy_issued_for_production")
          .select(
            "id, issue_name, process, issued_at, paddy_batches(id, batch_number, owner_name, owner_type, variety, paddy_intakes(lot_number)), production_runs!paddy_issued_for_production_id(paddy_used_qtl, created_at, paddy_silo_id)",
          )
          .order("issued_at", { ascending: false }),
      ),
  });
  const { data: siloDryingEvents = [] } = useQuery({
    queryKey: ["intake-silos-drying-events"],
    queryFn: async () =>
      loadedRows(
        await supabase
          .from("drying_events")
          .select(
            "id, qty, status, dryer_id, paddy_silo_id, unload_silo_id, dried_plant_batch_id, dried_plant_batches(batch_number), created_at, unloaded_at, process, variety, issued_group_key, process_done, rice_stage, plant_batch_id, cooked_plant_batch_id, paddy_issued_for_production_id, paddy_issued_for_production!drying_events_paddy_issued_for_production_id_fkey(issue_name, process, paddy_batches(batch_number, owner_name, owner_type, variety, paddy_intakes(lot_number)))",
          )
          .order("created_at", { ascending: false }),
      ),
  });
  // A Direct to Plant truck unloads into the same places Issue to Production may load into.
  const unloadPick = usePlacePick("issue_to_production");
  const mismatchGuard = useMismatchGuard();
  const [unloadViewMode, setUnloadViewMode] = useState<"graphics" | "boxes">("graphics");
  const unloadPlaces = useMemo(
    () => (storagePlaces ?? []).filter((place: any) => isPlacePicked(unloadPick, place)),
    [storagePlaces, unloadPick],
  );
  const riceRecords = useRiceLotRecords(unloadPick.types.some(isRiceKind));
  // A lot number only means something where grain is kept by lot: a godown. A Direct to Plant
  // truck going into a silo or machine has none.
  const usesLotNumber = (intake: any) => {
    if (intake?.paddy_batches?.storage_choice === "stored") return true;
    const saved = Array.isArray(intake?.unload_destinations) ? intake.unload_destinations : [];
    return saved.some((entry: any) =>
      isGodownKind(
        (storagePlaces ?? []).find((s: any) => String(s.id) === String(entry.place_id))?.type,
      ),
    );
  };
  const unloadRecords = { ...riceRecords, issued: siloIssued, dryingEvents: siloDryingEvents };
  // A truck unloaded into a godown joins a paddy lot there. Its variety is checked against
  // the lot only (a warning), and the godown batch carries the truck's paddy batch number.
  const godownLots = useGodownLots();
  const intakeGodowns = (intake: any): any[] => {
    const ids: unknown[] =
      intake?.paddy_batches?.storage_choice === "stored"
        ? [completeForm.paddy_silo_id || completeForm.start_location_id]
        : (Array.isArray(intake?.unload_destinations) ? intake.unload_destinations : []).map(
            (entry: any) => entry.place_id,
          );
    return (storagePlaces ?? []).filter(
      (place: any) => isGodown(place.type) && ids.some((id) => String(id) === String(place.id)),
    );
  };
  const intakeLotNumber = (intake: any): string => {
    const lot = (completeForm.lot_number || "").trim();
    const godown = lot ? intakeGodowns(intake)[0] : null;
    return godown ? resolveLot(godownLots, String(godown.id), lot) : lot;
  };
  const renderGodownLotNote = (intake: any) => {
    const godowns = intakeGodowns(intake);
    if (godowns.length === 0) return null;
    const lot = (completeForm.lot_number || "").trim();
    const variety = String(intake?.paddy_batches?.variety ?? "").trim();
    const arrival = { product: "paddy" as const, lot, variety };
    return (
      <div className="grid gap-0.5 text-xs">
        <div className="text-muted-foreground">
          {t("Product")}: {t("Paddy")} · {t("Variety")}: {variety || "—"} · {t("Batch")}{" "}
          {intake?.paddy_batches?.batch_number || "—"}
        </div>
        {godowns.map((godown: any) => {
          const id = String(godown.id);
          const problem = lot ? arrivalProblem(godownLots, id, arrival) : null;
          const differs = lotVarietyMismatch(godownLots, id, arrival);
          const name = godowns.length > 1 ? `${godown.name}: ` : "";
          if (problem) {
            return (
              <div key={id} className="font-medium text-destructive">
                {name}
                {t(problem)}
              </div>
            );
          }
          if (differs) {
            return (
              <div key={id} className="font-medium text-warning-foreground">
                {name}
                {t(lotDiffersNote(ownerAlerts), { inside: differs })}
              </div>
            );
          }
          if (lot && !findLot(godownLots, id, lot)) {
            return (
              <div key={id} className="text-muted-foreground">
                {name}
                {t("New lot in this godown.")}
              </div>
            );
          }
          return null;
        })}
      </div>
    );
  };
  const unloadOrder: string[] =
    completeForm.start_location_ids ??
    (completeForm.start_location_id ? [completeForm.start_location_id] : []);
  const selectedSiloId = completeForm.paddy_silo_id || completeForm.start_location_id;
  const { data: selectedSilo } = useQuery({
    queryKey: ["storage-place", selectedSiloId],
    enabled: Boolean(selectedSiloId),
    queryFn: async () => {
      if (!selectedSiloId) return null;
      const res = await supabase
        .from("storage_places")
        .select("id, quantity, capacity, name, loading_qty_qtl")
        .eq("id", selectedSiloId)
        .maybeSingle();
      if (res.error) loadedRows({ data: null, error: res.error });
      return res.data ?? null;
    },
  });
  const selectedBattiName =
    (storagePlaces ?? []).find((s: any) => s.id === completeForm.batti_id)?.name || "";
  const availableGodowns = (storagePlaces ?? []).filter((s: any) => isGodown(s.type));
  const { data: recent } = useQuery({
    queryKey: ["recent-intakes"],
    queryFn: async () =>
      loadedRows(
        await supabase
          .from("paddy_intakes")
          .select("*, paddy_batches(batch_number, owner_name, variety, storage_choice)")
          .order("created_at", { ascending: false })
          .limit(10),
      ),
  });
  const { data: savedTruckOwners = [] } = useQuery({
    queryKey: ["truck-owners"],
    queryFn: async () => {
      const [partyRes, intakeRes] = await Promise.all([
        supabase
          .from("parties")
          .select("id, name, phone, truck_number, party_category")
          .order("created_at", { ascending: false })
          .limit(1000),
        supabase
          .from("paddy_intakes")
          .select("truck_number, truck_owner_party_id")
          .not("truck_number", "is", null)
          .order("created_at", { ascending: false })
          .limit(500),
      ]);
      return buildTruckDirectory(loadedRows(partyRes), loadedRows(intakeRes));
    },
  });

  const { data: pendingIntakes = [], isSuccess: pendingIntakesLoaded } = useQuery({
    queryKey: ["pending-unloads"],
    // Another login may start or finish an unload at any time.
    refetchInterval: 5000,
    queryFn: async () => {
      // Consider an intake pending if net_quantity_qtl is 0 or NULL (not yet completed)
      const res = await supabase
        .from("paddy_intakes")
        .select(
          "id, issue_number, intake_date, truck_number, gross_weight_qtl, moisture_pct, remarks, lot_number, purchase_rate_qtl, batch_id, batti_id, paddy_silo_id, unload_destinations, unload_started_at, unload_completed_at, paddy_batches(batch_number, owner_name, owner_type, variety, process, storage_choice, status, govt_agency_id, location, deduction_pct, paddy_issued_for_production(process))",
        )
        .gt("gross_weight_qtl", 0)
        .is("unload_completed_at", null)
        .is("cancelled_at", null)
        .order("created_at", { ascending: false });
      // Throwing keeps the last good list on screen instead of showing an empty one.
      if (res.error) throw res.error;
      return res.data ?? [];
    },
  });
  // The open unload follows the mill's record, so a step taken on another device shows here too.
  useEffect(() => {
    if (!pendingIntakesLoaded || !openUnloadId) return;
    const live = (pendingIntakes as any[]).find((item) => item.id === openUnloadId);
    if (!live) {
      // Finished on another device.
      setPendingComplete(null);
      return;
    }
    setPendingComplete((prev: any) => {
      if (!prev || prev.id !== live.id) return prev;
      const next = {
        ...prev,
        ...live,
        paddy_batches: { ...(prev.paddy_batches || {}), ...(live.paddy_batches || {}) },
        // A list read that began just before this device pressed Start must not undo it.
        unload_started_at: live.unload_started_at || prev.unload_started_at,
      };
      return JSON.stringify(next) === JSON.stringify(prev) ? prev : next;
    });
  }, [pendingIntakes, pendingIntakesLoaded, openUnloadId]);

  const { data: lotRows = [] } = useQuery({
    queryKey: ["suggested-lots", pendingComplete?.id],
    queryFn: async (): Promise<LotRow[]> => {
      const res = await supabase
        .from("paddy_intakes")
        .select(
          "id, lot_number, paddy_silo_id, batti_id, unload_completed_at, paddy_batches!inner(variety, location, remaining_qtl)",
        )
        .not("lot_number", "is", null)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(1000);
      return loadedRows(res).map((r: any) => {
        const batch = Array.isArray(r.paddy_batches) ? r.paddy_batches[0] : r.paddy_batches;
        return {
          intakeId: r.id,
          lotNumber: r.lot_number,
          variety: batch?.variety,
          location: batch?.location,
          paddySiloId: r.paddy_silo_id,
          battiId: r.batti_id,
          remainingQtl: batch?.remaining_qtl,
          unloadCompleted: Boolean(r.unload_completed_at),
        };
      });
    },
    enabled: Boolean(pendingComplete?.paddy_batches?.variety),
  });
  const lotChoices = filterLotSuggestions(
    lotSuggestions(lotRows, pendingComplete?.paddy_batches?.variety, {
      excludeIntakeId: pendingComplete?.id,
    }),
    completeForm.lot_number || "",
  );
  /** Lot chips beside the Lot Number label; `pickGodown` also selects the lot's godown. */
  const renderLotChips = (pickGodown: boolean) => (
    <LabelChips
      options={lotChoices.map((item) => ({
        label: lotSuggestionLabel(item),
        value: `${item.lot}|${item.location}`,
        active: (completeForm.lot_number || "").trim().toLowerCase() === item.lot.toLowerCase(),
      }))}
      onPick={(value) => {
        const item = lotChoices.find((c) => `${c.lot}|${c.location}` === value);
        if (!item) return;
        const godown = pickGodown
          ? (storagePlaces ?? []).find(
              (g: any) =>
                ["godown", "godown_silos"].includes(g.type) &&
                (g.name === item.location || g.id === item.paddySiloId),
            )
          : null;
        setCompleteForm({
          ...completeForm,
          lot_number: item.lot,
          ...(godown ? { start_location_id: godown.id, paddy_silo_id: godown.id } : {}),
        });
      }}
    />
  );

  const [varietyFocusBoxId, setVarietyFocusBoxId] = useState<string | null>(null);
  const { data: knownVarieties = [] } = useQuery({
    queryKey: ["known-varieties"],
    queryFn: async () => {
      const res = await supabase
        .from("paddy_batches")
        .select("variety")
        .not("variety", "is", null)
        .order("created_at", { ascending: false })
        .limit(1000);
      return distinctVarieties((res.data ?? []).map((row: any) => row.variety));
    },
  });

  // Suggestions also cover what is typed in boxes that are still drafts, on this device or another.
  const draftBoxes = [...issueBoxes, ...newIntakeBoxesFromDrafts(savedDrafts)];
  const truckOwners = addDraftTrucks(savedTruckOwners, draftBoxes);
  const ownerChoices: any[] = addDraftOwners(parties ?? [], draftBoxes);
  const normalizeIdValue = (value: string) =>
    value
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "");
  const exactTruckNumber = normalizeIdValue(form.truck_number);
  const truckSuggestions = (truckOwners ?? [])
    .filter((row: any) => {
      if (!exactTruckNumber) return false;
      const truckNumber = normalizeIdValue(row.truck_number || "");
      if (!truckNumber) return false;
      if (truckNumber === exactTruckNumber) return false;
      return truckNumber.includes(exactTruckNumber);
    })
    .slice(0, 6);
  const ownerNameNeedle = form.truck_owner_name.trim().toLowerCase();
  const truckOwnerSuggestions = (truckOwners ?? [])
    .filter((row: any) => {
      if (!ownerNameNeedle) return false;
      const ownerName = (row.owner_name || "").toLowerCase();
      if (ownerName === ownerNameNeedle) return false;
      return ownerName.includes(ownerNameNeedle);
    })
    .slice(0, 6);
  const getTruckNumberSuggestionsForBox = (box: any) => {
    const needle = normalizeIdValue(box.truck_number || "");
    if (!needle) return [];
    return (truckOwners ?? [])
      .filter((row: any) => {
        const truckNumber = normalizeIdValue(row.truck_number || "");
        if (!truckNumber || truckNumber === needle) return false;
        return truckNumber.includes(needle);
      })
      .slice(0, 6);
  };
  const getTruckOwnerSuggestionsForBox = (box: any) => {
    const needle = (box.truck_owner_name || "").trim().toLowerCase();
    if (!needle) return [];
    return (truckOwners ?? [])
      .filter((row: any) => {
        const ownerName = (row.owner_name || "").trim().toLowerCase();
        if (!ownerName || ownerName === needle) return false;
        return ownerName.includes(needle);
      })
      .slice(0, 6);
  };
  const getOwnerSuggestionsForBox = (box: any) => {
    const needle = (box.owner_name || "").trim().toLowerCase();
    if (!needle) return [];
    return ownerChoices
      .filter((row: any) => {
        const name = (row.name || "").trim().toLowerCase();
        if (!name || name === needle || row.party_category === "government") return false;
        return name.includes(needle);
      })
      .slice(0, 6);
  };
  const net = +form.gross || 0;
  const grossKgInDb = pendingComplete ? tonToKg(pendingComplete.gross_weight_qtl) : 0;
  const tareKg = Number(completeForm.tare || 0);
  const deductionKg = Number(completeForm.deduction || 0);
  const pendingPhysicalKg = pendingComplete ? Math.max(0, grossKgInDb - tareKg) : 0;
  const pendingPayableKg = Math.max(0, pendingPhysicalKg - deductionKg);
  // A deduction % with no quantity beside it (the net weight was zero for a
  // moment, or an older draft) gets its quantity worked out again.
  useEffect(() => {
    if (!pendingComplete) return;
    setCompleteForm((form) => fillDeductionFromPct(form, pendingPhysicalKg));
  }, [pendingComplete, pendingPhysicalKg, completeForm.deduction, completeForm.deduction_pct]);
  const pendingPhysical = kgInputToStoredTon(pendingPhysicalKg);
  const pendingPayable = kgInputToStoredTon(pendingPayableKg);
  const unloadStarted = Boolean(pendingComplete?.unload_started_at);
  // Other loads on their way into the same place keep their room; this truck's own share
  // (reserved when a Stored Directly unload started) does not count against it.
  const selectedSiloAvailableCapacity = selectedSilo
    ? roomLeftForUnload({
        capacity: selectedSilo.capacity,
        quantity: selectedSilo.quantity,
        arriving: selectedSilo.loading_qty_qtl,
        own:
          unloadStarted &&
          pendingComplete?.paddy_batches?.storage_choice === "stored" &&
          String(pendingComplete?.paddy_silo_id ?? "") === String(selectedSilo.id)
            ? pendingComplete?.gross_weight_qtl
            : 0,
      })
    : null;
  const cannotCompleteDueToSiloCapacity =
    // Places reserved at Start Unloading already have the room.
    !(pendingComplete?.unload_destinations?.length > 0) &&
    selectedSiloAvailableCapacity != null &&
    pendingPhysical > selectedSiloAvailableCapacity;

  const createIntakeEntry = async (entry: any) => {
    if (entry.owner_type !== "government" && !entry.owner_name.trim())
      throw new Error(t("Enter owner name"));
    if (entry.owner_type === "government") {
      if (!entry.govt_centre_id) throw new Error(t("Select government centre"));
      if (!entry.truck_sheet_number.trim()) throw new Error(t("Enter truck sheet number"));
    }
    if ((+entry.gross || 0) <= 0) throw new Error(t("Gross weight must be positive"));
    const trimmedOwnerName = entry.owner_name.trim();
    const ownerContactNo = sanitizePhoneInput(
      entry.owner_contact_no || "",
      (parties ?? []).find((p: any) => p.id === entry.owner_party_id)?.phone || "",
    );
    if (ownerContactNo !== (entry.owner_contact_no || "")) {
      throw new Error(t("Phone number cannot exceed 10 digits"));
    }
    let ownerParty = parties?.find((p: any) => p.id === entry.owner_party_id);
    if (entry.owner_type !== "government" && !ownerParty && trimmedOwnerName) {
      ownerParty = findPartyByName<any>(parties ?? [], trimmedOwnerName);
    }
    let ownerPartyId = entry.owner_party_id;
    if (ownerParty && ownerParty.id) {
      ownerPartyId = ownerParty.id;
    }
    if (entry.owner_type !== "government" && !ownerParty && trimmedOwnerName) {
      const newParty = await insertOrReuseParty(supabase, {
        name: trimmedOwnerName,
        party_category: "supplier",
        phone: ownerContactNo || null,
      });
      ownerParty = newParty as any;
      ownerPartyId = newParty?.id;
    }
    if (entry.owner_type !== "government" && ownerParty?.id) {
      const existingPhone = (ownerParty as any)?.phone || "";
      if (existingPhone !== ownerContactNo) {
        const { error: updatePartyError } = await supabase
          .from("parties")
          .update({ phone: ownerContactNo || null })
          .eq("id", ownerParty.id);
        if (updatePartyError) throw updatePartyError;
      }
    }
    const ownerName =
      entry.owner_type === "government"
        ? (agencies ?? [])
            .find((a: any) => a.id === entry.govt_centre_id)
            ?.name.replace(/^Paddy - /, "") || entry.owner_name
        : ownerParty?.name || entry.owner_name;
    if (entry.owner_type !== "government" && !ownerName) throw new Error(t("Owner name required"));

    const trimmedTruckNumber = entry.truck_number.trim();
    const trimmedTruckOwnerName = entry.truck_owner_name.trim();
    const truckOwnerPhone = sanitizePhoneInput(
      entry.truck_owner_number || "",
      (parties ?? []).find((p: any) => p.id === entry.truck_owner_party_id)?.phone || "",
    );
    if (truckOwnerPhone !== (entry.truck_owner_number || "")) {
      throw new Error(t("Phone number cannot exceed 10 digits"));
    }

    // The owner party saved just above may not be in the cached list yet.
    const knownParties: any[] = [...(parties ?? [])];
    if (ownerParty?.id && !knownParties.some((p: any) => p.id === ownerParty.id)) {
      knownParties.push(ownerParty);
    }
    let truckOwnerParty: any = resolveTruckOwner<any>(knownParties, {
      selectedId: entry.truck_owner_party_id,
      name: trimmedTruckOwnerName,
      truckNumber: trimmedTruckNumber,
    });

    if (!truckOwnerParty && (trimmedTruckNumber || trimmedTruckOwnerName || truckOwnerPhone)) {
      if (!trimmedTruckOwnerName)
        throw new Error(t("Truck owner name is required when truck details are provided"));
      truckOwnerParty = await insertOrReuseParty(supabase, {
        name: trimmedTruckOwnerName,
        party_category: "truck_owner",
        phone: truckOwnerPhone || null,
        truck_number: trimmedTruckNumber || null,
      });
    } else if (truckOwnerParty) {
      const updatePayload = truckOwnerUpdates(truckOwnerParty, {
        name: trimmedTruckOwnerName,
        phone: truckOwnerPhone,
        truckNumber: trimmedTruckNumber,
      });
      if (Object.keys(updatePayload).length > 0) {
        const { error: updateTruckOwnerError } = await supabase
          .from("parties")
          .update(updatePayload)
          .eq("id", truckOwnerParty.id);
        if (updateTruckOwnerError) throw updateTruckOwnerError;
      }
    }

    // The batch and its truck are saved together by the database, or not at all.
    const { data: issued, error: issueError } = await supabase.rpc("issue_truck_to_unload", {
      p_owner_type: entry.owner_type,
      p_owner_name: ownerName,
      p_storage_choice: entry.storage_choice,
      p_gross_weight: kgInputToStoredTon(Number(entry.gross || 0)),
      p_owner_party_id: entry.owner_type === "private" ? ownerPartyId || null : null,
      p_govt_agency_id: entry.owner_type === "government" ? entry.govt_centre_id || null : null,
      p_variety: entry.variety || null,
      p_moisture_pct: entry.moisture ? +entry.moisture : null,
      p_deduction_pct: entry.deduction_pct ? +entry.deduction_pct : 0,
      p_intake_date: entry.intake_date || null,
      p_truck_number: entry.truck_number || null,
      p_truck_owner_party_id: truckOwnerParty?.id || null,
      p_truck_sheet_number:
        entry.owner_type === "government" ? entry.truck_sheet_number.trim() : null,
      p_purchase_rate: entry.purchase_rate_qtl ? +entry.purchase_rate_qtl : null,
      p_remarks: entry.remarks || null,
      // The number shown on the box is kept; without one the database gives the next number.
      p_issue_number: issueNumberForInsert(entry.issue_no),
    });
    if (issueError) throw issueError;
    if (!issued?.batch_number)
      throw new Error(t("Failed to generate batch number from the database"));
    return issued as { id: string; batch_number: string };
  };

  const create = useMutation({
    mutationFn: async (entry: any = form) => createIntakeEntry(entry),
    onSuccess: (b, entry) => {
      toast.success(t("Batch {batch_number} issued to unload", { batch_number: b.batch_number }));
      // This truck's number is used up now, so the next box must not show it while the list reloads.
      const issuedNumber = issueNumberForInsert(entry?.issue_no);
      if (issuedNumber) {
        qc.setQueryData<number>(["issue-to-unload-next"], (current) =>
          Math.max(current ?? 0, issuedNumber + 1),
        );
      }
      qc.invalidateQueries();
      if (entry?.id && knownSavedBoxes.current.has(entry.id)) {
        saveNewDraftToMill.mutate({ boxes: issueBoxes.filter((box) => box.id !== entry.id) });
      }
      if (entry?.id && entry.id === (form as any).id) {
        setForm({ ...defaultForm, intake_date: new Date().toISOString().slice(0, 10) });
      } else if (entry?.id) {
        setIssueBoxes((boxes) => {
          const next = boxes.filter((box) => box.id !== entry.id);
          return next.length > 0 ? next : [createIssueBox()];
        });
      }
    },
    onError: (e: any) => toast.error(e.message),
  });

  const completeUnload = useMutation({
    mutationFn: async (godownPlans?: GodownPlan[]) => {
      if (!pendingComplete) throw new Error(t("Select a pending unload to complete"));
      await flushTransferAdjustments();
      const tare = kgInputToStoredTon(completeForm.tare || 0);
      const deduction = kgInputToStoredTon(completeForm.deduction || 0);
      const savedDestinations: any[] = Array.isArray(pendingComplete.unload_destinations)
        ? pendingComplete.unload_destinations
        : [];
      // Every place the truck was split across, not only the first one.
      const selectedLocationIds = [
        completeForm.paddy_silo_id,
        completeForm.batti_id,
        ...savedDestinations.map((entry: any) => entry?.place_id),
      ]
        .filter(Boolean)
        .map(String);
      const availability = await supabase.rpc("assert_storage_locations_available", {
        p_storage_place_ids: Array.from(new Set(selectedLocationIds)),
      });
      if (availability.error) throw availability.error;
      const { data: completionResult, error: completionError } = await supabase.rpc(
        "complete_paddy_intake",
        {
          p_intake_id: pendingComplete.id,
          p_tare: tare,
          p_deduction: deduction,
          p_bag_size: completeForm.bag_size || null,
          p_number_of_bags: completeForm.number_of_bags
            ? Number(completeForm.number_of_bags)
            : null,
          p_lot_number: usesLotNumber(pendingComplete)
            ? intakeLotNumber(pendingComplete) || null
            : null,
          p_remarks: completeForm.remarks || null,
          p_process: completeForm.process || defaultProcessKey(processes),
          p_batti_id: completeForm.batti_id || null,
          p_paddy_silo_id: completeForm.paddy_silo_id || null,
          p_start_location_id: completeForm.start_location_id || null,
          p_storage_image_url: completeForm.storage_image_url || null,
          // The rate is optional; a blank box leaves it for Pending Amounts. It is saved
          // with the completion, so a completion that fails changes nothing.
          p_purchase_rate: parseRate(completeForm.purchase_rate_qtl),
          p_set_purchase_rate: true,
          p_godown_plans: godownPlans?.length ? godownPlans : null,
        },
      );
      if (completionError) throw completionError;
      return completionResult;
    },
    onSuccess: () => {
      toast.success(t("Unload completed and intake updated"));
      qc.invalidateQueries();
      const finishedId: string | undefined = pendingComplete?.id;
      if (finishedId) {
        setUnloadDrafts(({ [finishedId]: _done, ...rest }) => rest);
        if (findSavedDraft(unloadDraftKey(finishedId))) {
          saveDraftToMill.mutate({ key: unloadDraftKey(finishedId), data: null });
        }
      }
      setPendingComplete(null);
      setCompleteForm({
        bag_size: "",
        number_of_bags: "",
        lot_number: "",
        tare: "0",
        deduction: "0",
        deduction_pct: "0",
        process: "",
        remarks: "",
        batti_id: "",
        paddy_silo_id: "",
        start_location_id: "",
        start_location_ids: [],
        storage_image_url: null,
        purchase_rate_qtl: "",
      });
    },
    onError: (e: any) => toast.error(e.message),
  });

  const startUnload = useMutation({
    mutationFn: async (payload: {
      intakeId: string;
      lotNumber?: string;
      locationId?: string;
      battiId?: string;
      paddySiloId?: string;
      /** Direct to Plant: the places to unload into, in fill order. */
      placeIds?: string[];
      process: string;
    }) => {
      const process = payload.process.trim().toLowerCase();
      const { data: intakeRecord, error: intakeRecordError } = await supabase
        .from("paddy_intakes")
        .select("gross_weight_qtl, batch_id, paddy_batches(storage_choice)")
        .eq("id", payload.intakeId)
        .maybeSingle();
      if (intakeRecordError) throw intakeRecordError;
      if (!intakeRecord?.batch_id) throw new Error(t("Intake batch was not found"));
      const requiresProcess = intakeRecord.paddy_batches?.storage_choice !== "stored";
      if (requiresProcess && !process) {
        throw new Error(t("Select the actual process before starting unload"));
      }

      // Direct to Plant: the database reserves the truck's weight across the places in fill order.
      if (payload.placeIds?.length) {
        const started = await supabase.rpc("start_direct_to_plant_unload", {
          p_intake_id: payload.intakeId,
          p_place_ids: payload.placeIds,
          p_batti_id: payload.battiId || null,
          p_process: process,
          // Saved in the same step, so unloading never starts without it.
          p_lot_number: payload.lotNumber?.trim() || null,
        });
        if (started.error) throw started.error;
        const fresh = await supabase
          .from("paddy_intakes")
          .select(
            "*, paddy_batches(batch_number, owner_name, owner_type, variety, process, storage_choice, status, govt_agency_id, location, id)",
          )
          .eq("id", payload.intakeId)
          .maybeSingle();
        if (fresh.error) throw fresh.error;
        return fresh.data;
      }

      // Stored Directly: the database checks the room and reserves the truck's weight in one step.
      if (!payload.locationId) throw new Error(t("Select location"));
      const started = await supabase.rpc("start_stored_unload", {
        p_intake_id: payload.intakeId,
        p_place_id: payload.locationId,
        p_lot_number: payload.lotNumber ?? null,
      });
      if (started.error) throw started.error;
      const fresh = await supabase
        .from("paddy_intakes")
        .select(
          "*, paddy_batches(batch_number, owner_name, owner_type, variety, process, storage_choice, status, govt_agency_id, location, id)",
        )
        .eq("id", payload.intakeId)
        .maybeSingle();
      if (fresh.error) throw fresh.error;
      return fresh.data;
    },
    onSuccess: (data, variables) => {
      toast.success(t("Unloading started"));
      const startedAt = new Date().toISOString();
      const updatedData = data || {
        id: variables.intakeId,
        unload_started_at: startedAt,
        batti_id: variables.battiId || null,
        paddy_silo_id: variables.paddySiloId || null,
      };
      setPendingComplete((prev: any) => ({ ...(prev || {}), ...updatedData }));
      qc.setQueryData(["pending-unloads"], (old: any) => {
        if (!Array.isArray(old)) return old;
        return old.map((item: any) =>
          item.id === variables.intakeId ? { ...item, ...updatedData } : item,
        );
      });
      setCompleteForm((cf) => ({
        ...cf,
        process: variables.process,
        batti_id: updatedData.batti_id || cf.batti_id,
        paddy_silo_id: updatedData.paddy_silo_id || cf.paddy_silo_id,
      }));
      qc.invalidateQueries({ queryKey: ["pending-unloads"] });
      qc.invalidateQueries();
    },
    onError: (e: any) => toast.error(e.message),
  });

  const toggleUnloadPlace = (id: string) =>
    setCompleteForm((cf) => {
      const current = cf.start_location_ids ?? [];
      const next = current.includes(id) ? current.filter((item) => item !== id) : [...current, id];
      return { ...cf, start_location_ids: next, start_location_id: next[0] ?? "" };
    });

  // One allowed place, drawn in its own shape with what it holds right now.
  const renderUnloadPlaceCard = (s: any) => {
    const id = String(s.id);
    const entries = placeEntries(s, unloadRecords);
    const derivedQty = getDerivedQty(
      {
        id,
        type: s.type || "paddy_silo",
        quantity: Number(s.quantity || 0),
        activity_status: s.activity_status ?? null,
        loading_qty_qtl: s.loading_qty_qtl ?? null,
      },
      siloDryingEvents ?? [],
      [...(riceRecords.productionRuns ?? [])],
      [...(riceRecords.riceSales ?? [])],
      [...(riceRecords.polishingRuns ?? [])],
      [...(riceRecords.finalRiceDestinations ?? [])],
      siloIssued ?? [],
    );
    const empty = Number(derivedQty || 0) <= 0;
    const named = (values: string[]) =>
      Array.from(
        new Set(values.map((value) => value.trim()).filter((value) => value && value !== "—")),
      );
    const processes = empty
      ? []
      : named(entries.map((entry: any) => sentenceCaseProcess(entry.processStage) || ""));
    const varieties = empty ? [] : named(entries.map((entry: any) => String(entry.variety || "")));
    // A load waiting in a dryer, cooker or boiler is named by what the machine was loaded with.
    if (!empty && processes.length === 0 && s.loading_process)
      processes.push(sentenceCaseProcess(s.loading_process));
    if (!empty && varieties.length === 0 && s.loading_variety)
      varieties.push(String(s.loading_variety));
    const busy = Boolean(
      busyReason({ activity: s.activity_status, dryingStatus: s.drying_status }),
    );
    const position = unloadOrder.indexOf(id);
    return (
      <StorageActivityCard
        key={id}
        id={id}
        name={s.name}
        type={PLACE_KIND_LABELS[s.type] || "Paddy Silo"}
        quantity={derivedQty}
        capacity={s.capacity}
        processes={processes}
        varieties={varieties}
        inventory={entries.map((entry: any) => ({
          id: String(entry.id),
          quantity: Number(entry.quantity || 0),
          variety: entry.variety || "",
          processStage: entry.processStage || "",
          sourceLabel: entry.sourceLabel || "",
          lotNumber: entry.lotNumber || "",
          loadedAt: entry.loadedAt || null,
        }))}
        emptyMetadataLabel=""
        isSelected={position >= 0}
        selectionOrder={position >= 0 ? position + 1 : null}
        onClick={busy ? undefined : () => toggleUnloadPlace(id)}
        activity={s.activity_status}
        loadedAtProp={s.loaded_at}
        viewMode={unloadViewMode}
        siloGraphicType={s.type || "paddy_silo"}
        loading_qty_qtl={s.loading_qty_qtl}
        drying_qty={s.drying_qty}
        drying_status={s.drying_status}
        unloading_qty={s.unloading_qty}
        loading_started_at={s.loading_started_at}
        loaded_at={s.loaded_at}
        drying_started_at={s.drying_started_at}
        drying_completed_at={s.drying_completed_at}
        unloaded_at={null}
      />
    );
  };

  // Direct to Plant, before unloading starts: pick the places to fill, in order.
  const renderUnloadPlaces = (item: any) => {
    const plan = planUnload(unloadOrder, unloadPlaces, Number(item.gross_weight_qtl || 0));
    return (
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Label>{t("Unload into (fill order)")}</Label>
          <div className="flex flex-wrap items-center gap-2">
            <div className="text-sm font-medium">{t("View:")}</div>
            <Button
              type="button"
              size="sm"
              variant={unloadViewMode === "graphics" ? "secondary" : "outline"}
              onClick={() => setUnloadViewMode("graphics")}
            >
              {t("Graphics")}
            </Button>
            <Button
              type="button"
              size="sm"
              variant={unloadViewMode === "boxes" ? "secondary" : "outline"}
              onClick={() => setUnloadViewMode("boxes")}
            >
              {t("Boxes")}
            </Button>
          </div>
        </div>
        {storagePlacesAlert}
        {unloadPlaces.length > 0 ? (
          <div className="grid gap-3 grid-cols-[repeat(auto-fit,minmax(170px,1fr))]">
            {unloadPlaces.map((place: any) => renderUnloadPlaceCard(place))}
          </div>
        ) : (
          <div className="rounded-2xl border border-border bg-muted/20 p-4 text-sm text-muted-foreground">
            {t(
              "No places are allowed yet. Choose them in Settings under Issue to Production — Load into.",
            )}
          </div>
        )}
        {unloadOrder.length > 0 && (
          <div className="space-y-1 text-xs text-muted-foreground" data-testid="unload-fill-order">
            <div className="font-medium text-foreground">{t("Fill order:")}</div>
            <div className="flex flex-wrap gap-2">
              {unloadOrder.map((id, index) => {
                const place = unloadPlaces.find((entry: any) => String(entry.id) === id);
                const share = plan.shares.find((entry) => entry.id === id);
                return (
                  <Badge key={id} variant="secondary">
                    {index + 1}. {place?.name || "—"} {t("- will be filled with:")}{" "}
                    {ton(share?.quantity ?? 0)}
                  </Badge>
                );
              })}
            </div>
            {plan.left > 0 && (
              <div className="font-medium text-destructive">
                {t("{quantity} of this truck has nowhere to go. Select more places.", {
                  quantity: ton(plan.left),
                })}
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  // Direct to Plant: warn when a place already holds different grain, then start.
  const startDirectToPlant = (item: any) => {
    if (unloadOrder.length === 0) {
      toast.error(t("Select location"));
      return;
    }
    if (!completeForm.process) {
      toast.error(t("Select the actual process"));
      return;
    }
    const plan = planUnload(unloadOrder, unloadPlaces, Number(item.gross_weight_qtl || 0));
    if (plan.left > 0 || plan.shares.length === 0) {
      toast.error(t("The selected places cannot hold this truck. Select more places."));
      return;
    }
    void mismatchGuard.run(
      {
        movement: "Direct to Plant unload",
        incoming: [
          {
            variety: item.paddy_batches?.variety,
            process: completeForm.process,
            batchId: item.batch_id || null,
          },
        ],
        destinations: plan.shares.map((share) => {
          const place = unloadPlaces.find((entry: any) => String(entry.id) === share.id);
          return {
            id: share.id,
            name: share.name,
            // A godown does not follow the matching rule; its lot is checked when the unload is completed.
            inside: isGodown(place?.type)
              ? []
              : lotsFromInventory(place ? placeEntries(place, unloadRecords) : []),
          };
        }),
      },
      () =>
        startUnload.mutateAsync({
          intakeId: item.id,
          lotNumber: completeForm.lot_number,
          placeIds: plan.shares.map((share) => share.id),
          paddySiloId: plan.shares[0]?.id,
          battiId: completeForm.batti_id || undefined,
          process: completeForm.process,
        }),
    );
  };

  // Direct to Plant, while unloading: the places being filled and their deductions and additions.
  const renderUnloadLoading = (item: any) => {
    const saved = Array.isArray(item?.unload_destinations) ? item.unload_destinations : [];
    if (saved.length === 0) return null;
    const reserved = saved.map((entry: any) => {
      const place = (storagePlaces ?? []).find((s: any) => String(s.id) === String(entry.place_id));
      return {
        id: String(entry.place_id),
        name: String(place?.name || "—"),
        quantity: Number(entry.quantity || 0),
        place,
      };
    });
    const sent = settleUnload(reserved, pendingPhysical);
    return (
      <div className="mb-4 space-y-3" data-testid="unload-loading">
        <Label>{t("Unloading into")}</Label>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {reserved.map((entry: any, index: number) => {
            const place = entry.place;
            const capacity = Number(place?.capacity || 0);
            const filled = Number(place?.quantity || 0) + Number(sent[index]?.quantity || 0);
            return (
              <div
                key={entry.id}
                className="flex gap-3 rounded border border-border bg-background p-3"
              >
                {/* The place in its own shape, filled to what it will hold once this truck is in. */}
                <SiloDisplayGraphic
                  id={`unload-loading-${entry.id}`}
                  type={place?.type || "paddy_silo"}
                  fill={capacity > 0 ? Math.min(100, Math.round((filled / capacity) * 100)) : 0}
                  className="h-[96px] w-[68px] shrink-0"
                />
                <div className="min-w-0 flex-1 text-xs text-muted-foreground">
                  <div className="truncate font-mono text-sm text-foreground">
                    {index + 1}. {entry.name}
                  </div>
                  <div className="mt-1">{PLACE_KIND_LABELS[place?.type] || ""}</div>
                  <div className="mt-1">
                    {t("Reserved:")} {ton(entry.quantity)}
                  </div>
                  <div className="mt-1">
                    {t("After weighing:")} {ton(sent[index]?.quantity ?? 0)}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
        <ActiveTransferAdjustments
          workflow="direct_to_plant"
          workflowId={item.id}
          sourceTypes={["batti"]}
          destinations={sent
            .filter((share) => share.quantity > 0)
            .map((share) => ({
              id: share.id,
              name: share.name,
              quantity: share.quantity,
              room: roomLeft(
                reserved.find((entry: any) => String(entry.id) === String(share.id))?.place,
                reserved.find((entry: any) => String(entry.id) === String(share.id))?.quantity,
              ),
            }))}
        />
      </div>
    );
  };

  const [showLotWarningDialog, setShowLotWarningDialog] = useState(false);

  // Cancelling keeps the truck's record and its Issue to Unload number; it only leaves Pending Unloads.
  const [cancelTarget, setCancelTarget] = useState<any>(null);
  const [cancelReason, setCancelReason] = useState("");
  const cancelUnload = useMutation({
    mutationFn: async (payload: { intakeId: string; reason: string }) => {
      const res = await supabase.rpc("cancel_paddy_unload", {
        p_intake_id: payload.intakeId,
        p_reason: payload.reason.trim() || null,
      });
      if (res.error) throw res.error;
      return payload.intakeId;
    },
    onSuccess: (intakeId) => {
      toast.success(t("Unload cancelled"));
      setCancelTarget(null);
      setCancelReason("");
      setPendingComplete((prev: any) => (prev?.id === intakeId ? null : prev));
      qc.setQueryData(["pending-unloads"], (old: any) =>
        Array.isArray(old) ? old.filter((item: any) => item.id !== intakeId) : old,
      );
      qc.invalidateQueries();
    },
    onError: (e: any) => toast.error(e.message),
  });

  /** Completes the open unload once; a second tap while it is being saved does nothing. */
  const runCompleteUnload = (plans?: GodownPlan[]) =>
    actionLock.run("complete", () => completeUnload.mutateAsync(plans));
  const handleCompleteUnload = () => {
    if (cannotCompleteDueToSiloCapacity) {
      toast.error(t("Selected silo does not have enough available capacity for this unload"));
      return;
    }
    const intake = pendingComplete;
    const godowns = intakeGodowns(intake);
    if (usesLotNumber(intake) && !completeForm.lot_number.trim()) {
      // Grain in a godown is kept by lot, so a godown cannot take a truck without one.
      if (godowns.length > 0) {
        toast.error(t("Enter the lot number for the godown"));
        return;
      }
      setShowLotWarningDialog(true);
      return;
    }
    const lot = intakeLotNumber(intake);
    if (godowns.length === 0) {
      void runCompleteUnload(undefined).catch(() => undefined);
      return;
    }
    const variety = String(intake?.paddy_batches?.variety ?? "").trim();
    for (const godown of godowns) {
      const problem = arrivalProblem(godownLots, String(godown.id), {
        product: "paddy",
        lot,
        variety,
      });
      if (problem) {
        toast.error(`${godown.name}: ${t(problem)}`);
        return;
      }
    }
    void mismatchGuard.run(
      {
        movement: "Truck unload into godown",
        incoming: [{ variety }],
        destinations: godowns.map((godown: any) => {
          const inside = lotVarietyMismatch(godownLots, String(godown.id), {
            product: "paddy",
            lot,
            variety,
          });
          return {
            id: String(godown.id),
            name: `${godown.name} · ${t("Lot")} ${lot}`,
            inside: inside ? [{ variety: inside }] : [],
          };
        }),
      },
      async () => {
        const physical = Math.max(
          0,
          Number(intake?.gross_weight_qtl || 0) - kgInputToStoredTon(completeForm.tare || 0),
        );
        const saved: any[] = Array.isArray(intake?.unload_destinations)
          ? intake.unload_destinations
          : [];
        const weighed = settleUnload(
          saved.map((entry: any) => ({
            id: String(entry.place_id),
            quantity: Number(entry.quantity || 0),
          })),
          physical,
        );
        // Saved by the database together with the completion, so a failure leaves none behind.
        const plans: GodownPlan[] = godowns.map((godown: any) => {
          const planned = saved.find((entry: any) => String(entry.place_id) === String(godown.id));
          return {
            godown_id: String(godown.id),
            lot_number: lot,
            product: "paddy",
            variety,
            // Its share of the weighed quantity, not what was reserved from the gross weight.
            quantity: planned
              ? (weighed.find((share) => share.id === String(godown.id))?.quantity ?? physical)
              : physical,
            source: "Truck intake",
          };
        });
        await runCompleteUnload(plans);
        return true;
      },
    );
  };

  // Only reached for a place that does not keep grain by lot; a godown is stopped before the dialog.
  const confirmLotWarning = () => {
    setShowLotWarningDialog(false);
    if (intakeGodowns(pendingComplete).length > 0) {
      toast.error(t("Enter the lot number for the godown"));
      return;
    }
    void runCompleteUnload(undefined).catch(() => undefined);
  };

  return (
    <div className="max-w-6xl mx-auto">
      {mismatchGuard.dialog}
      <PageHeader
        title={t("Paddy Intake")}
        description={t(
          "Record incoming paddy — issue to unload first, then complete intake after unloading.",
        )}
      />
      {storagePlacesAlert}
      <Tabs
        value={activeTab}
        onValueChange={(value) => setActiveTab(value as "new" | "pending" | "recent")}
        className="space-y-4"
      >
        <TabsList className="h-auto sm:h-9 grid grid-cols-2 gap-2 px-2 sm:flex sm:flex-wrap sm:gap-2 sm:justify-start sm:px-0 mb-8 sm:mb-0">
          <TabsTrigger
            value="new"
            className="inline-flex items-center justify-center whitespace-nowrap rounded-md border border-border bg-background/50 px-3 py-1 text-sm font-medium ring-offset-background cursor-pointer transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 disabled:cursor-not-allowed data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow text-center sm:text-left sm:flex-none"
          >
            {t("New Paddy Intake")}
          </TabsTrigger>
          <TabsTrigger
            value="pending"
            className="inline-flex items-center justify-center whitespace-nowrap rounded-md border border-border bg-background/50 px-3 py-1 text-sm font-medium ring-offset-background cursor-pointer transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 disabled:cursor-not-allowed data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow text-center sm:text-left sm:flex-none"
          >
            {t("Pending Unloads")}
          </TabsTrigger>
          <TabsTrigger
            value="recent"
            className="col-span-2 justify-self-center inline-flex items-center justify-center whitespace-nowrap rounded-md border border-border bg-background/50 px-3 py-1 text-sm font-medium ring-offset-background cursor-pointer transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 disabled:cursor-not-allowed data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow text-center sm:text-left sm:flex-none"
          >
            {t("Recent Intake")}
          </TabsTrigger>
        </TabsList>

        <div className="space-y-6">
          <TabsContent value="new" forceMount hidden={activeTab !== "new"} className="space-y-6">
            <Card className="p-6">
              <div className="space-y-4">
                {issueBoxes.map((box, index) => (
                  <div key={box.id} className="rounded-xl border border-border bg-muted/20 p-4">
                    <div className="mb-4 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-base font-semibold">
                          {issueToUnloadLabel(t("Issue to Unload"), box.issue_no)}
                        </div>
                        {box.draft_saved_at && (
                          <div className="text-xs text-muted-foreground">
                            {t("Saved by")} {box.draft_saved_by || "—"}
                            {" · "}
                            {fmtDateTime(box.draft_saved_at)}
                          </div>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={saveNewDraftToMill.isPending}
                          onClick={saveNewIntakeDraft}
                        >
                          {t("Save Draft")}
                        </Button>
                      </div>
                    </div>

                    <div className="space-y-3">
                      <div className="grid sm:grid-cols-4 gap-2">
                        <div className="space-y-1">
                          <Label>{t("Date")}</Label>
                          <Input
                            type="date"
                            value={box.intake_date}
                            onChange={(e) =>
                              updateIssueBox(box.id, { intake_date: e.target.value })
                            }
                          />
                        </div>
                        <div className="space-y-1 relative">
                          <Label>{t("Truck Number")}</Label>
                          <Input
                            value={box.truck_number}
                            onChange={(e) => applyTruckNumberToBox(box.id, e.target.value)}
                            placeholder={t("MH-12-AB-1234")}
                          />
                          {getTruckNumberSuggestionsForBox(box).length > 0 && (
                            <div className="absolute z-20 mt-1 w-full rounded-md border border-border bg-popover p-1 shadow-lg">
                              {getTruckNumberSuggestionsForBox(box).map((row: any) => (
                                <button
                                  key={`${row.id}-truck-${row.truck_number}`}
                                  type="button"
                                  className="flex w-full items-center justify-between rounded px-2 py-1 text-left text-sm hover:bg-muted"
                                  onClick={() => applyTruckNumberToBox(box.id, row.truck_number)}
                                >
                                  <span>{row.truck_number}</span>
                                  <span className="text-xs text-muted-foreground">
                                    {row.owner_name}
                                  </span>
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                        <div className="space-y-1 relative">
                          <Label>{t("Truck Owner")}</Label>
                          <Input
                            value={box.truck_owner_name}
                            onChange={(e) =>
                              updateIssueBox(box.id, {
                                truck_owner_name: e.target.value,
                                truck_owner_party_id: "",
                              })
                            }
                            placeholder={t("Enter truck owner")}
                          />
                          {getTruckOwnerSuggestionsForBox(box).length > 0 && (
                            <div className="absolute z-20 mt-1 w-full rounded-md border border-border bg-popover p-1 shadow-lg">
                              {getTruckOwnerSuggestionsForBox(box).map((row: any) => (
                                <button
                                  key={`${row.id}-owner-${row.owner_name}-${row.truck_number}`}
                                  type="button"
                                  className="flex w-full items-center justify-between rounded px-2 py-1 text-left text-sm hover:bg-muted"
                                  onClick={() =>
                                    updateIssueBox(box.id, {
                                      truck_owner_name: row.owner_name,
                                      truck_owner_number: row.owner_number,
                                      truck_owner_party_id: row.id,
                                    })
                                  }
                                >
                                  <span>{row.owner_name}</span>
                                  <span className="text-xs text-muted-foreground">
                                    {row.truck_number}
                                  </span>
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                        <div className="space-y-1">
                          <Label>{t("Truck Owner Number")}</Label>
                          <Input
                            type="tel"
                            inputMode="tel"
                            value={box.truck_owner_number}
                            onChange={(e) =>
                              updateIssueBox(box.id, {
                                truck_owner_number: sanitizePhoneInput(
                                  e.target.value,
                                  (parties ?? []).find(
                                    (p: any) => p.id === box.truck_owner_party_id,
                                  )?.phone || "",
                                ),
                              })
                            }
                            placeholder={t("Enter truck owner number")}
                            maxLength={10}
                          />
                        </div>
                      </div>

                      <div className="grid items-end sm:grid-cols-3 gap-2">
                        <div className="space-y-1">
                          <Label>{t("Owner Type")}</Label>
                          <Select
                            value={box.owner_type}
                            onValueChange={(v: any) => updateIssueBox(box.id, { owner_type: v })}
                          >
                            <SelectTrigger>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="private">{t("Private")}</SelectItem>
                              <SelectItem value="government">{t("Government")}</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                        {box.owner_type !== "government" && (
                          <>
                            <div className="space-y-1 relative">
                              <div className="flex min-h-7 items-center justify-between gap-2">
                                <Label>{t("Owner Party")}</Label>
                                {(() => {
                                  const truckOwner = (box.truck_owner_name || "").trim();
                                  const same =
                                    !!truckOwner &&
                                    truckOwner.toLowerCase() ===
                                      (box.owner_name || "").trim().toLowerCase();
                                  return (
                                    <button
                                      type="button"
                                      disabled={!truckOwner}
                                      aria-pressed={same}
                                      onClick={() => copyTruckOwnerToOwner(box.id)}
                                      className={`h-7 shrink-0 rounded-full border px-2.5 text-xs font-medium transition-colors disabled:opacity-50 ${
                                        same
                                          ? "border-emerald-500 bg-emerald-100 text-emerald-900"
                                          : "border-border bg-background hover:bg-muted"
                                      }`}
                                    >
                                      {t("Same as Truck Owner")}
                                    </button>
                                  );
                                })()}
                              </div>
                              <Input
                                value={box.owner_name}
                                onChange={(e) => applyOwnerNameToBox(box.id, e.target.value)}
                                placeholder={t("Type owner name")}
                              />
                              {getOwnerSuggestionsForBox(box).length > 0 && (
                                <div className="absolute z-20 mt-1 w-full rounded-md border border-border bg-popover p-1 shadow-lg">
                                  {getOwnerSuggestionsForBox(box).map((row: any) => (
                                    <button
                                      key={`${row.id}-party-${row.name}`}
                                      type="button"
                                      className="flex w-full items-center justify-between rounded px-2 py-1 text-left text-sm hover:bg-muted"
                                      onClick={() => applyOwnerNameToBox(box.id, row.name)}
                                    >
                                      <span>{row.name}</span>
                                      <span className="text-xs text-muted-foreground">
                                        {row.phone || "No phone"}
                                      </span>
                                    </button>
                                  ))}
                                </div>
                              )}
                            </div>
                            <div className="space-y-1">
                              <Label>{t("Owner Contact No")}</Label>
                              <Input
                                type="tel"
                                inputMode="tel"
                                value={box.owner_contact_no}
                                onChange={(e) =>
                                  updateIssueBox(box.id, {
                                    owner_contact_no: sanitizePhoneInput(
                                      e.target.value,
                                      (parties ?? []).find((p: any) => p.id === box.owner_party_id)
                                        ?.phone || "",
                                    ),
                                  })
                                }
                                placeholder={t("Phone")}
                                maxLength={10}
                              />
                            </div>
                          </>
                        )}
                        {box.owner_type === "government" && (
                          <>
                            <div className="space-y-1">
                              <Label>{t("Government Centre")}</Label>
                              <Select
                                value={box.govt_centre_id}
                                onValueChange={(v) => updateIssueBox(box.id, { govt_centre_id: v })}
                              >
                                <SelectTrigger>
                                  <SelectValue placeholder={t("Select government centre")} />
                                </SelectTrigger>
                                <SelectContent>
                                  {(agencies ?? [])
                                    .filter((a: any) => a.name?.startsWith("Paddy - "))
                                    .map((a: any) => (
                                      <SelectItem key={a.id} value={a.id}>
                                        {a.name.replace(/^Paddy - /, "")}
                                      </SelectItem>
                                    ))}
                                </SelectContent>
                              </Select>
                            </div>
                            <div className="space-y-1">
                              <Label>{t("Truck Sheet No")}</Label>
                              <Input
                                value={box.truck_sheet_number}
                                onChange={(e) =>
                                  updateIssueBox(box.id, { truck_sheet_number: e.target.value })
                                }
                                placeholder={t("Enter truck sheet number")}
                              />
                            </div>
                          </>
                        )}
                      </div>

                      <div className="grid items-end gap-2 sm:grid-cols-2">
                        <div className="relative space-y-1">
                          <Label htmlFor={`variety-${box.id}`}>{t("Variety")}</Label>
                          <Input
                            id={`variety-${box.id}`}
                            autoComplete="off"
                            value={box.variety}
                            onChange={(e) => updateIssueBox(box.id, { variety: e.target.value })}
                            onFocus={() => setVarietyFocusBoxId(box.id)}
                            onBlur={() => {
                              setVarietyFocusBoxId((id) => (id === box.id ? null : id));
                              const saved = canonicalVariety(knownVarieties, box.variety);
                              if (saved !== box.variety) updateIssueBox(box.id, { variety: saved });
                            }}
                          />
                          {varietyFocusBoxId === box.id &&
                            suggestVarieties(knownVarieties, box.variety).length > 0 && (
                              <div
                                role="listbox"
                                aria-label={t("Variety")}
                                className="absolute z-20 mt-1 w-full rounded-md border border-border bg-popover p-1 shadow-lg"
                              >
                                {suggestVarieties(knownVarieties, box.variety).map((name) => (
                                  <button
                                    key={name}
                                    type="button"
                                    role="option"
                                    aria-selected={false}
                                    className="flex min-h-10 w-full items-center rounded px-2 py-1 text-left text-sm hover:bg-muted"
                                    onPointerDown={(e) => e.preventDefault()}
                                    onClick={() => {
                                      updateIssueBox(box.id, { variety: name });
                                      setVarietyFocusBoxId(null);
                                    }}
                                  >
                                    {name}
                                  </button>
                                ))}
                              </div>
                            )}
                        </div>
                        <div className="space-y-1">
                          <div className="flex min-h-7 items-center justify-between gap-2">
                            <Label>{t("Moisture %")}</Label>
                            <PercentChips
                              options={badgePresets.moisture_pct}
                              value={box.moisture}
                              onPick={(v) => updateIssueBox(box.id, { moisture: v })}
                            />
                          </div>
                          <Input
                            type="number"
                            step="0.01"
                            value={box.moisture}
                            onChange={(e) => updateIssueBox(box.id, { moisture: e.target.value })}
                          />
                        </div>
                        <div className="space-y-1">
                          <div className="flex min-h-7 items-center justify-between gap-2">
                            <Label>{t("Deduction %")}</Label>
                            <PercentChips
                              options={badgePresets.deduction_pct}
                              value={box.deduction_pct}
                              onPick={(v) => updateIssueBox(box.id, { deduction_pct: v })}
                            />
                          </div>
                          <Input
                            type="number"
                            step="0.01"
                            value={box.deduction_pct}
                            onChange={(e) =>
                              updateIssueBox(box.id, { deduction_pct: e.target.value })
                            }
                          />
                        </div>
                        <div className="space-y-1">
                          <Label>{t("Rate / qtl")}</Label>
                          <Input
                            type="number"
                            step="0.01"
                            value={box.purchase_rate_qtl}
                            onChange={(e) =>
                              updateIssueBox(box.id, { purchase_rate_qtl: e.target.value })
                            }
                          />
                        </div>
                      </div>

                      <div className="grid sm:grid-cols-2 gap-2">
                        <div className="space-y-1">
                          <Label>{t("Storage Decision")}</Label>
                          <Select
                            value={box.storage_choice}
                            onValueChange={(v: any) =>
                              updateIssueBox(box.id, { storage_choice: v })
                            }
                          >
                            <SelectTrigger>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="stored">{t("Stored Directly")}</SelectItem>
                              <SelectItem value="drying">{t("Direct to Plant")}</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="space-y-1">
                          <Label>{t("Gross Weight (kg)")}</Label>
                          <Input
                            type="number"
                            step="0.001"
                            value={box.gross}
                            onChange={(e) => updateIssueBox(box.id, { gross: e.target.value })}
                            required
                          />
                        </div>
                        <KgTonPair value={box.gross} label={t("Equivalent ton")} />
                      </div>

                      <div className="space-y-1 sm:col-span-4">
                        <Label>{t("Remarks")}</Label>
                        <Textarea
                          value={box.remarks}
                          onChange={(e) => updateIssueBox(box.id, { remarks: e.target.value })}
                        />
                      </div>
                    </div>

                    <div className="mt-4 flex flex-wrap justify-end gap-2">
                      <Button
                        type="button"
                        size="lg"
                        variant="outline"
                        disabled={saveNewDraftToMill.isPending}
                        onClick={saveNewIntakeDraft}
                      >
                        {t("Save Draft")}
                      </Button>
                      <Button
                        type="button"
                        size="lg"
                        disabled={create.isPending}
                        onClick={() => once("issue", () => create.mutateAsync(box))}
                      >
                        {create.isPending ? t("Saving...") : t("Issue to Unload")}
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </Card>
            <div className="flex justify-end mt-3">
              <Button type="button" variant="outline" size="sm" onClick={addIssueBox}>
                {t("Add another truck")}
              </Button>
            </div>
          </TabsContent>

          <TabsContent value="pending" className="space-y-4">
            <Card className="p-5">
              {(pendingIntakes ?? []).map((item: any) => {
                const isOpen = pendingComplete?.id === item.id;
                const isStarted = Boolean(item.unload_started_at);
                const isStoredDirect = item.paddy_batches?.storage_choice === "stored";
                const withLot = usesLotNumber(
                  pendingComplete?.id === item.id ? pendingComplete : item,
                );
                const hasStartInfo = Boolean(item.batti_id && item.paddy_silo_id);
                const openItem = () => {
                  if (pendingComplete?.id === item.id) {
                    setPendingComplete(item);
                    return;
                  }

                  setPendingComplete(item);
                  const selectedLocation =
                    (storagePlaces ?? []).find((s: any) => s.name === item.paddy_batches?.location)
                      ?.id || "";

                  const prefill = pendingUnloadPrefill({
                    grossTon: item.gross_weight_qtl,
                    tareTon: item.tare_weight_qtl,
                    deductionTon: item.deduction_qtl,
                    deductionPct: item.paddy_batches?.deduction_pct,
                  });

                  const isStoredDirect = item.paddy_batches?.storage_choice === "stored";
                  const prefillForm = {
                    bag_size: "",
                    number_of_bags: "",
                    lot_number: item.lot_number || "",
                    // Prefill tare/deduction from intake if already recorded so input is visible and editable
                    tare: String(prefill.tareKg),
                    deduction: String(prefill.deductionKg),
                    deduction_pct: String(prefill.deductionPct),
                    process:
                      item.paddy_batches?.process ||
                      item.paddy_batches?.paddy_issued_for_production?.[0]?.process ||
                      "",
                    remarks: item.remarks || "",
                    batti_id: isStoredDirect ? "" : item.batti_id || "",
                    paddy_silo_id: isStoredDirect ? "" : item.paddy_silo_id || "",
                    start_location_id: selectedLocation,
                    start_location_ids: selectedLocation ? [selectedLocation] : [],
                    storage_image_url: item.paddy_batches?.storage_image_url || null,
                    // Rate typed in New Paddy Intake; may be blank.
                    purchase_rate_qtl:
                      item.purchase_rate_qtl != null ? String(item.purchase_rate_qtl) : "",
                  };
                  // Bring back what was typed before Hide / Cancel, or the draft saved for this truck.
                  const saved = findSavedDraft(unloadDraftKey(item.id));
                  const picked = pickUnloadForm<any>(
                    prefillForm,
                    unloadDrafts[item.id],
                    saved
                      ? { form: (saved.data as any)?.form, at: Date.parse(saved.updated_at) || 0 }
                      : null,
                    isStarted && !isStoredDirect
                      ? { batti_id: item.batti_id || "", paddy_silo_id: item.paddy_silo_id || "" }
                      : undefined,
                  );
                  setUnloadDrafts((drafts) => ({ ...drafts, [item.id]: picked }));
                  // A draft can hold a deduction % without its quantity; work it out again.
                  const openNetKg = Math.max(
                    0,
                    tonToKg(item.gross_weight_qtl) - Number(picked.form?.tare || 0),
                  );
                  setCompleteForm(fillDeductionFromPct(picked.form, openNetKg));
                };
                return (
                  <div key={item.id} className="rounded-lg border border-border p-3 mb-3">
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2 text-sm font-medium">
                          {item.issue_number ? (
                            <span data-testid="pending-issue-number" className="font-semibold">
                              {issueToUnloadLabel(t("Issue to Unload"), item.issue_number)}
                            </span>
                          ) : null}
                          <span
                            data-testid="pending-vehicle"
                            className="inline-flex items-center rounded-md bg-primary px-2.5 py-1 text-base font-bold tracking-wide text-primary-foreground"
                          >
                            {item.truck_number || t("No vehicle number")}
                          </span>
                          <span>{fmtDate(item.intake_date)}</span>
                          <span className="inline-flex items-center rounded-full border border-border bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                            {t("Variety:")} {item.paddy_batches?.variety || "—"}
                          </span>
                          {(usesLotNumber(item) || item.lot_number) && (
                            <span className="inline-flex items-center rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-xs font-medium text-rose-700">
                              {t("Lot")} {item.lot_number || "No Lot"}
                            </span>
                          )}
                          <span className="inline-flex items-center rounded-full border border-slate-300 bg-slate-100 px-2 py-0.5 text-xs text-slate-700">
                            {item.paddy_batches?.storage_choice === "drying" ||
                            item.paddy_batches?.storage_choice === "direct_production"
                              ? "Direct to Plant"
                              : "Stored Directly"}
                          </span>
                        </div>
                        <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                          <span>
                            {t("Owner Party:")} {item.paddy_batches?.owner_name || "—"}
                          </span>
                          {isStoredDirect && (
                            <span>
                              {t("Godown:")} {item.paddy_batches?.location || "—"}
                            </span>
                          )}
                        </div>
                        {isStarted && (
                          <div className="mt-2 space-y-1">
                            <span className="inline-block bg-green-100 text-green-800 text-xs px-2 py-1 rounded">
                              {t("Started Unloading")}
                            </span>
                            <div className="text-xs text-muted-foreground">
                              {t("Unload Started:")} {fmtDateTime(item.unload_started_at)}
                            </div>
                            <div className="text-xs text-muted-foreground">
                              {t("Unload Completed:")}{" "}
                              <span className="font-medium text-orange-600">{t("Pending")}</span>
                            </div>
                          </div>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          className="border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive"
                          data-testid="cancel-unload"
                          onClick={() => {
                            setCancelReason("");
                            setCancelTarget(item);
                          }}
                        >
                          {t("Cancel Unload")}
                        </Button>
                        {!isStarted && (
                          <Button
                            size="sm"
                            onClick={() => {
                              if (!isOpen) openItem();
                            }}
                          >
                            {isOpen ? "Restart" : "Start Unload"}
                          </Button>
                        )}
                        {isStarted && (
                          <Button
                            size="sm"
                            onClick={() => {
                              if (isOpen) {
                                setPendingComplete(null);
                                return;
                              }
                              openItem();
                            }}
                          >
                            {isOpen ? "Hide" : "Complete"}
                          </Button>
                        )}
                      </div>
                    </div>
                    <div className="text-xs text-muted-foreground mt-2">
                      {t("Gross")} {qtl(tonToQtl(item.gross_weight_qtl))} {t("· Moisture")}{" "}
                      {item.moisture_pct ?? "—"}%
                    </div>
                    {isOpen && (
                      <div className="rounded-lg border border-border p-4 mt-4 bg-background">
                        <div className="mb-3 flex items-center justify-between gap-2">
                          <div className="min-w-0 text-sm font-semibold">
                            {t("Complete Unload for")} {item.paddy_batches?.batch_number}
                            {item.issue_number
                              ? ` · ${issueToUnloadLabel(t("Issue to Unload"), item.issue_number)}`
                              : ""}
                          </div>
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            className="shrink-0"
                            disabled={saveDraftToMill.isPending}
                            onClick={() => saveUnloadDraft(item.id)}
                          >
                            {t("Save Draft")}
                          </Button>
                        </div>
                        {!unloadStarted ? (
                          <div className="space-y-3">
                            {isStoredDirect ? (
                              <div className="grid sm:grid-cols-2 gap-3">
                                <div className="space-y-2">
                                  <div className="flex min-h-7 items-center justify-between gap-2">
                                    <Label className="shrink-0 whitespace-nowrap">
                                      {t("Lot Number")}
                                    </Label>
                                    {renderLotChips(true)}
                                  </div>
                                  <Input
                                    value={completeForm.lot_number}
                                    onChange={(e) =>
                                      setCompleteForm({
                                        ...completeForm,
                                        lot_number: e.target.value,
                                      })
                                    }
                                    placeholder={t("Enter lot number")}
                                  />
                                  {renderGodownLotNote(item)}
                                </div>
                                <div className="space-y-2">
                                  <Label>{t("Select Godown")}</Label>
                                  <Select
                                    value={completeForm.start_location_id}
                                    onValueChange={(v: any) =>
                                      setCompleteForm({
                                        ...completeForm,
                                        start_location_id: v,
                                        paddy_silo_id: v,
                                      })
                                    }
                                  >
                                    <SelectTrigger>
                                      <SelectValue placeholder={t("Select godown location")} />
                                    </SelectTrigger>
                                    <SelectContent>
                                      {(availableGodowns ?? []).map((g: any) => (
                                        <SelectItem key={g.id} value={g.id}>
                                          {g.name}
                                        </SelectItem>
                                      ))}
                                    </SelectContent>
                                  </Select>
                                </div>
                              </div>
                            ) : (
                              renderUnloadPlaces(item)
                            )}
                            {!isStoredDirect && (
                              <div className="grid sm:grid-cols-1 gap-3 mt-3">
                                <div className="space-y-2">
                                  <Label>{t("Select Batti (optional)")}</Label>
                                  <Select
                                    value={completeForm.batti_id}
                                    onValueChange={(v: any) =>
                                      setCompleteForm({ ...completeForm, batti_id: v })
                                    }
                                  >
                                    <SelectTrigger>
                                      <SelectValue placeholder={t("Select Batti")} />
                                    </SelectTrigger>
                                    <SelectContent>
                                      {(storagePlaces ?? [])
                                        .filter((s: any) => s.type === "batti")
                                        .map((b: any) => (
                                          <SelectItem key={b.id} value={b.id}>
                                            {b.name}
                                          </SelectItem>
                                        ))}
                                    </SelectContent>
                                  </Select>
                                </div>
                              </div>
                            )}
                            {!isStoredDirect && (
                              <div className="space-y-2 mt-3">
                                <Label>{t("Select Process")}</Label>
                                <Select
                                  value={completeForm.process}
                                  onValueChange={(value) =>
                                    setCompleteForm({ ...completeForm, process: value })
                                  }
                                >
                                  <SelectTrigger>
                                    <SelectValue placeholder={t("Select actual process")} />
                                  </SelectTrigger>
                                  <SelectContent>
                                    {processOptions(processes).map((option) => (
                                      <SelectItem key={option.value} value={option.value}>
                                        {option.label}
                                      </SelectItem>
                                    ))}
                                  </SelectContent>
                                </Select>
                              </div>
                            )}
                            <div className="grid sm:grid-cols-1 gap-3 mt-3">
                              <div className="flex items-end gap-2">
                                <Button
                                  size="sm"
                                  onClick={() => {
                                    if (!isStoredDirect) {
                                      startDirectToPlant(item);
                                      return;
                                    }
                                    if (!completeForm.start_location_id) {
                                      toast.error(t("Select location"));
                                      return;
                                    }
                                    if (!isStoredDirect && !completeForm.process) {
                                      toast.error(t("Select the actual process"));
                                      return;
                                    }
                                    const start = {
                                      intakeId: item.id,
                                      lotNumber: completeForm.lot_number,
                                      locationId: completeForm.start_location_id,
                                      paddySiloId: !isStoredDirect
                                        ? completeForm.start_location_id
                                        : undefined,
                                      battiId: !isStoredDirect
                                        ? completeForm.batti_id || undefined
                                        : undefined,
                                      process: completeForm.process,
                                    };
                                    once("start", () => startUnload.mutateAsync(start));
                                  }}
                                  disabled={startUnload.isPending}
                                >
                                  {startUnload.isPending ? t("Starting...") : t("Start Unloading")}
                                </Button>
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  disabled={saveDraftToMill.isPending}
                                  onClick={() => saveUnloadDraft(item.id)}
                                >
                                  {t("Save Draft")}
                                </Button>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => setPendingComplete(null)}
                                >
                                  {t("Cancel")}
                                </Button>
                              </div>
                            </div>
                          </div>
                        ) : (
                          // Stored Directly: show compact unload form matching provided UI
                          <>
                            {!isStoredDirect && renderUnloadLoading(pendingComplete ?? item)}
                            {/* With a lot number the form keeps its two-column rows; without one
                                (Direct to Plant) the rows are bags, weights, then deduction. */}
                            <div className="grid sm:grid-cols-6 gap-3">
                              {withLot && (
                                <div className="space-y-2 sm:col-span-3">
                                  <div className="flex min-h-7 items-center justify-between gap-2">
                                    <Label className="shrink-0 whitespace-nowrap">
                                      {t("Lot Number")}
                                    </Label>
                                    {renderLotChips(false)}
                                  </div>
                                  <Input
                                    value={completeForm.lot_number}
                                    onChange={(e) =>
                                      setCompleteForm({
                                        ...completeForm,
                                        lot_number: e.target.value,
                                      })
                                    }
                                    placeholder={t("Enter lot number")}
                                  />
                                  {renderGodownLotNote(item)}
                                </div>
                              )}
                              <div className="space-y-2 sm:col-span-3">
                                <div className="flex min-h-7 items-center justify-between gap-2">
                                  <Label className="shrink-0 whitespace-nowrap">
                                    {t("Bag Size")}
                                  </Label>
                                  <TextChips
                                    options={badgePresets.bag_size}
                                    isActive={(size) => sameBadgeText(completeForm.bag_size, size)}
                                    onPick={(size) => {
                                      setCompleteForm({ ...completeForm, bag_size: size });
                                      setBagSizeInputOpen(false);
                                    }}
                                  />
                                </div>
                                <div className="relative">
                                  <Input
                                    value={completeForm.bag_size}
                                    onChange={(e) => {
                                      setCompleteForm({
                                        ...completeForm,
                                        bag_size: e.target.value,
                                      });
                                      setBagSizeInputOpen(true);
                                    }}
                                    onFocus={() => setBagSizeInputOpen(true)}
                                    onBlur={() => setTimeout(() => setBagSizeInputOpen(false), 200)}
                                    placeholder={t(
                                      "Enter or select bag size (e.g., 40kg, 50kg, 70kg)",
                                    )}
                                    className="w-full"
                                  />
                                  {bagSizeInputOpen && previousBagSizes.length > 0 && (
                                    <div className="absolute top-full left-0 right-0 mt-1 bg-white border border-border rounded-md shadow-lg z-50 max-h-40 overflow-y-auto">
                                      {previousBagSizes
                                        .filter((size) =>
                                          size
                                            .toLowerCase()
                                            .includes(completeForm.bag_size.toLowerCase()),
                                        )
                                        .map((size) => (
                                          <button
                                            key={size}
                                            type="button"
                                            onClick={() => {
                                              setCompleteForm({ ...completeForm, bag_size: size });
                                              setBagSizeInputOpen(false);
                                            }}
                                            className="w-full text-left px-3 py-2 hover:bg-muted hover:text-foreground text-sm border-b border-border last:border-b-0"
                                          >
                                            {size}
                                          </button>
                                        ))}
                                    </div>
                                  )}
                                </div>
                              </div>
                              <div className="space-y-2 sm:col-span-3">
                                <div className="flex min-h-7 items-center">
                                  <Label>{t("Number of Bags")}</Label>
                                </div>
                                <Input
                                  type="number"
                                  step="1"
                                  value={completeForm.number_of_bags}
                                  onChange={(e) =>
                                    setCompleteForm({
                                      ...completeForm,
                                      number_of_bags: e.target.value,
                                    })
                                  }
                                />
                              </div>
                              <div className="space-y-2 sm:col-span-3">
                                <Label>{t("Tare Weight (kg)")}</Label>
                                <Input
                                  type="number"
                                  step="0.001"
                                  value={completeForm.tare}
                                  onChange={(e) => {
                                    const newTare = Number(e.target.value || 0);
                                    const grossKg = pendingComplete
                                      ? tonToKg(pendingComplete.gross_weight_qtl)
                                      : 0;
                                    // The typed % decides the quantity; fall back to the
                                    // quantity's own share only when no % is entered.
                                    const typedPct = Number(completeForm.deduction_pct || 0);
                                    const currentPct =
                                      typedPct > 0
                                        ? typedPct
                                        : pendingPhysicalKg > 0
                                          ? (deductionKg / pendingPhysicalKg) * 100
                                          : 0;
                                    const newPendingPhysicalKg = Math.max(0, grossKg - newTare);
                                    const newDeduction = deductionKgFromPct(
                                      currentPct,
                                      newPendingPhysicalKg,
                                    );
                                    setCompleteForm({
                                      ...completeForm,
                                      tare: e.target.value,
                                      deduction: newDeduction.toString(),
                                    });
                                  }}
                                />
                                <KgTonPair value={completeForm.tare} label={t("Equivalent ton")} />
                              </div>
                              <div
                                className={
                                  withLot ? "space-y-2 sm:col-span-6" : "space-y-2 sm:col-span-3"
                                }
                              >
                                <Label>{t("Net Quantity (kg)")}</Label>
                                <div className="h-10 rounded-md border bg-muted px-3 flex items-center font-mono tabular-nums">
                                  {Number(pendingPhysicalKg).toLocaleString(getIntlLocale(), {
                                    maximumFractionDigits: 2,
                                  })}{" "}
                                  {t("kg")}
                                </div>
                                <KgTonPair value={pendingPhysicalKg} label={t("Equivalent ton")} />
                              </div>
                              <div
                                className={
                                  withLot ? "space-y-2 sm:col-span-3" : "space-y-2 sm:col-span-2"
                                }
                              >
                                <Label>{t("Deduction %")}</Label>
                                <Input
                                  type="number"
                                  min={0}
                                  max={100}
                                  step="0.01"
                                  value={completeForm.deduction_pct}
                                  onChange={(e) => {
                                    const pct = e.target.value;
                                    const qty = deductionKgFromPct(pct, pendingPhysicalKg);
                                    setCompleteForm({
                                      ...completeForm,
                                      deduction_pct: pct,
                                      deduction: qty.toString(),
                                    });
                                  }}
                                />
                              </div>
                              <div
                                className={
                                  withLot ? "space-y-2 sm:col-span-3" : "space-y-2 sm:col-span-2"
                                }
                              >
                                <Label>{t("Deduction Qty (kg)")}</Label>
                                <Input
                                  type="number"
                                  step="0.001"
                                  value={completeForm.deduction}
                                  onChange={(e) => {
                                    const deduction = e.target.value;
                                    const pct =
                                      pendingPhysicalKg > 0
                                        ? (
                                            (Number(deduction || 0) / pendingPhysicalKg) *
                                            100
                                          ).toFixed(2)
                                        : "0";
                                    setCompleteForm({
                                      ...completeForm,
                                      deduction,
                                      deduction_pct: pct,
                                    });
                                  }}
                                />
                                {withLot && (
                                  <KgTonPair
                                    value={completeForm.deduction}
                                    label={t("Equivalent ton")}
                                  />
                                )}
                              </div>
                              {!withLot && (
                                <div className="space-y-2 sm:col-span-2">
                                  <Label>{t("Deduction Qty (ton)")}</Label>
                                  <div className="h-10 rounded-md border bg-muted px-3 flex items-center font-mono tabular-nums">
                                    {kgInputToStoredTon(
                                      Number(completeForm.deduction || 0),
                                    ).toLocaleString(getIntlLocale(), {
                                      maximumFractionDigits: 3,
                                    })}{" "}
                                    {t("ton")}
                                  </div>
                                </div>
                              )}
                            </div>

                            <div className="space-y-2 mt-2">
                              <Label>
                                {t("Payable (for payment) — Net Payable After Deduction (qtl)")}
                              </Label>
                              <div className="h-10 rounded-md border bg-muted px-3 flex items-center font-mono tabular-nums">
                                {kgToQtl(pendingPayableKg).toLocaleString(getIntlLocale(), {
                                  maximumFractionDigits: 2,
                                })}{" "}
                                {t("qtl")}
                              </div>
                              <KgTonPair value={pendingPayableKg} label={t("Equivalent ton")} />
                            </div>

                            <div className="grid grid-cols-2 gap-3 mt-3">
                              <div className="space-y-2">
                                <Label>{t("Rate / qtl")}</Label>
                                <Input
                                  type="number"
                                  min={0}
                                  step="0.01"
                                  aria-label={t("Rate / qtl")}
                                  value={completeForm.purchase_rate_qtl ?? ""}
                                  onChange={(e) =>
                                    setCompleteForm({
                                      ...completeForm,
                                      purchase_rate_qtl: e.target.value,
                                    })
                                  }
                                />
                              </div>
                              <div className="space-y-2">
                                <Label>{t("Amount (₹)")}</Label>
                                <div
                                  data-testid="unload-amount"
                                  className="h-10 rounded-md border bg-muted px-3 flex items-center font-mono tabular-nums"
                                >
                                  {(() => {
                                    const amount = unloadAmount(
                                      kgToQtl(pendingPayableKg),
                                      completeForm.purchase_rate_qtl,
                                    );
                                    return amount == null ? "—" : `₹${fmtAmount(amount, 2)}`;
                                  })()}
                                </div>
                              </div>
                            </div>

                            <div className="space-y-1 mt-3">
                              <GodownPhotoInput
                                value={completeForm.storage_image_url}
                                onChange={(p) =>
                                  setCompleteForm({ ...completeForm, storage_image_url: p })
                                }
                                label={t(
                                  "Godown Storage Photo (optional) — upload or take a photo",
                                )}
                                folder="intake"
                              />
                            </div>

                            <div className="space-y-2 mt-3">
                              <Label>{t("Remarks")}</Label>
                              <Textarea
                                value={completeForm.remarks}
                                onChange={(e) =>
                                  setCompleteForm({ ...completeForm, remarks: e.target.value })
                                }
                              />
                            </div>

                            <div className="mt-3 flex gap-2">
                              <Button
                                size="sm"
                                onClick={handleCompleteUnload}
                                disabled={completeUnload.isPending}
                              >
                                {completeUnload.isPending ? t("Saving...") : t("Save Unload")}
                              </Button>
                              <Button
                                size="sm"
                                variant="secondary"
                                disabled={saveDraftToMill.isPending}
                                onClick={() => saveUnloadDraft(item.id)}
                              >
                                {t("Save Draft")}
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => setPendingComplete(null)}
                              >
                                {t("Cancel")}
                              </Button>
                            </div>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
              {pendingIntakes.length === 0 && (
                <div className="text-sm text-muted-foreground">
                  {t("No batches pending unload.")}
                </div>
              )}
            </Card>
          </TabsContent>

          {/* Recent tab content is rendered outside the Tabs component to avoid layout overlap with the tab bar */}
        </div>
      </Tabs>
      <div className={activeTab === "recent" ? "block px-2 sm:px-0" : "hidden"}>
        <h3 className="text-lg font-semibold mb-3">{t("Recent Intake")}</h3>
        <div className="space-y-4">
          {(recent ?? []).map((r: any) => {
            const status = r.cancelled_at
              ? "Cancelled"
              : r.unload_completed_at
                ? "Completed"
                : r.unload_started_at
                  ? "In Progress"
                  : "Pending";
            const statusClasses = r.cancelled_at
              ? "bg-rose-100 text-rose-800 border-rose-200"
              : r.unload_completed_at
                ? "bg-emerald-100 text-emerald-800 border-emerald-200"
                : r.unload_started_at
                  ? "bg-amber-100 text-amber-900 border-amber-200"
                  : "bg-slate-100 text-slate-900 border-slate-200";

            return (
              <div
                key={r.id}
                className="w-full overflow-hidden rounded-2xl border border-border bg-white shadow-sm"
              >
                {r.cancelled_at && (
                  <div
                    data-testid="recent-cancelled"
                    className="border-b border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800"
                  >
                    {r.issue_number
                      ? `${issueToUnloadLabel(t("Issue to Unload"), r.issue_number)} · `
                      : ""}
                    {t("Cancelled")} {fmtDateTime(r.cancelled_at)}
                    {r.cancel_reason ? ` · ${t("Reason:")} ${r.cancel_reason}` : ""}
                  </div>
                )}
                <div className="hidden sm:flex sm:items-center sm:gap-4 sm:p-3">
                  <div className="min-w-0 flex-1">
                    <div className="text-base font-semibold text-foreground truncate">
                      {r.paddy_batches?.batch_number || "—"}
                    </div>

                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <div className="rounded-2xl border border-slate-200 bg-slate-50 px-2 py-1 text-[10px] font-semibold tracking-[0.16em] text-slate-700">
                        {t("Variety:")} {r.paddy_batches?.variety || "—"}
                      </div>
                      <div className="rounded-2xl border border-sky-200 bg-sky-50 px-2 py-1 text-[10px] font-semibold tracking-[0.16em] text-sky-700">
                        {fmtDate(r.intake_date)}
                      </div>
                      {(usesLotNumber(r) || r.lot_number) && (
                        <div className="rounded-2xl border border-rose-200 bg-rose-50/80 px-2 py-1 text-[10px] font-semibold tracking-[0.16em] text-rose-700">
                          {t("Lot")} {r.lot_number || "No Lot"}
                        </div>
                      )}
                    </div>

                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <div className="rounded-2xl border border-violet-200 bg-violet-50 px-2 py-1 text-[10px] font-semibold tracking-[0.16em] text-violet-700">
                        {t("Owner:")} {r.paddy_batches?.owner_name || "—"}
                      </div>
                      <div className="rounded-2xl border border-amber-200 bg-amber-50/80 px-2 py-1 text-[10px] font-semibold tracking-[0.16em] text-amber-900">
                        {t("Vehicle:")} {r.truck_number || "—"}
                      </div>
                    </div>
                  </div>

                  <div className="grid min-w-[32rem] grid-cols-3 gap-3">
                    <div className="flex h-full min-h-[5.6rem] flex-col justify-center gap-1 rounded-xl border border-border/70 bg-muted/20 px-3">
                      <div className="text-[10px] uppercase tracking-[0.24em] text-muted-foreground">
                        {t("Issued to Unload")}
                      </div>
                      <div className="text-sm font-semibold text-foreground truncate">
                        {r.created_at ? fmtDateTime(r.created_at) : "—"}
                      </div>
                    </div>

                    <div className="flex h-full min-h-[5.6rem] flex-col justify-center gap-1 rounded-xl border border-border/70 bg-muted/20 px-3">
                      <div className="text-[10px] uppercase tracking-[0.24em] text-muted-foreground">
                        {t("Unload Started")}
                      </div>
                      <div className="text-sm font-semibold text-foreground truncate">
                        {r.unload_started_at
                          ? fmtDateTime(r.unload_started_at)
                          : r.cancelled_at
                            ? "Not started"
                            : "Pending"}
                      </div>
                    </div>

                    <div className="flex h-full min-h-[5.6rem] flex-col justify-center gap-1 rounded-xl border border-border/70 bg-muted/20 px-3">
                      <div className="text-[10px] uppercase tracking-[0.24em] text-muted-foreground">
                        {t("Unload Completed")}
                      </div>
                      <div className="text-sm font-semibold text-foreground truncate">
                        {r.unload_completed_at
                          ? fmtDateTime(r.unload_completed_at)
                          : r.cancelled_at
                            ? "Cancelled"
                            : "Pending"}
                      </div>
                    </div>
                  </div>

                  <div className="ml-2 flex min-w-[8.5rem] flex-col items-end justify-center gap-2">
                    <div className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-sm font-semibold text-emerald-900">
                      {qtl(tonToQtl(r.net_quantity_qtl))}
                    </div>
                    <span
                      className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-semibold ${statusClasses}`}
                    >
                      {status}
                    </span>
                  </div>
                </div>

                <div className="block sm:hidden p-3">
                  <div className="flex flex-col justify-between gap-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 space-y-2">
                        <div className="text-base font-semibold text-foreground break-words">
                          {r.paddy_batches?.batch_number || "—"}
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <div className="rounded-2xl border border-sky-200 bg-sky-50 px-3 py-1 text-[10px] font-medium tracking-[0.16em] text-sky-700">
                            {fmtDate(r.intake_date)}
                          </div>
                          <div className="rounded-2xl border border-slate-200 bg-slate-50 px-3 py-1 text-[10px] font-medium tracking-[0.16em] text-slate-700">
                            {t("Variety:")} {r.paddy_batches?.variety || "—"}
                          </div>
                          {(usesLotNumber(r) || r.lot_number) && (
                            <div className="rounded-2xl border border-rose-200 bg-rose-50/80 px-3 py-1 text-[10px] font-medium tracking-[0.16em] text-rose-700">
                              {t("Lot")} {r.lot_number || "No Lot"}
                            </div>
                          )}
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <div className="rounded-2xl border border-purple-200 bg-purple-50 px-3 py-1 text-[10px] font-medium tracking-[0.16em] text-purple-700">
                            {t("Owner:")} {r.paddy_batches?.owner_name || "—"}
                          </div>
                          <div className="rounded-2xl border border-amber-200 bg-amber-50/80 px-3 py-1 text-[10px] font-medium tracking-[0.16em] text-amber-900">
                            {r.truck_number || "—"}
                          </div>
                        </div>
                      </div>
                      <div className="flex flex-col items-end gap-2">
                        <div className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-sm font-semibold text-emerald-900">
                          {qtl(tonToQtl(r.net_quantity_qtl))}
                        </div>
                        <span
                          className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-semibold ${statusClasses}`}
                        >
                          {status}
                        </span>
                      </div>
                    </div>
                    <div className="grid gap-2">
                      <div className="rounded-2xl border border-border bg-muted/10 p-3">
                        <div className="text-[10px] uppercase tracking-[0.24em] text-muted-foreground">
                          {t("Issued to Unload")}
                        </div>
                        <div className="mt-1 text-sm font-semibold text-foreground break-words">
                          {r.created_at ? fmtDateTime(r.created_at) : "—"}
                        </div>
                      </div>
                      <div className="rounded-2xl border border-border bg-muted/10 p-3">
                        <div className="text-[10px] uppercase tracking-[0.24em] text-muted-foreground">
                          {t("Unload Started")}
                        </div>
                        <div className="mt-1 text-sm font-semibold text-foreground break-words">
                          {r.unload_started_at
                            ? fmtDateTime(r.unload_started_at)
                            : r.cancelled_at
                              ? "Not started"
                              : "Pending"}
                        </div>
                      </div>
                      <div className="rounded-2xl border border-border bg-muted/10 p-3">
                        <div className="text-[10px] uppercase tracking-[0.24em] text-muted-foreground">
                          {t("Unload Completed")}
                        </div>
                        <div className="mt-1 text-sm font-semibold text-foreground break-words">
                          {r.unload_completed_at
                            ? fmtDateTime(r.unload_completed_at)
                            : r.cancelled_at
                              ? "Cancelled"
                              : "Pending"}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
          {(!recent || recent.length === 0) && (
            <p className="text-sm text-muted-foreground">{t("No intakes yet.")}</p>
          )}
        </div>
      </div>
      <AlertDialog
        open={Boolean(cancelTarget)}
        onOpenChange={(open) => {
          if (!open && !cancelUnload.isPending) setCancelTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Cancel this unload?")}</AlertDialogTitle>
            <AlertDialogDescription>
              {cancelTarget?.issue_number
                ? `${issueToUnloadLabel(t("Issue to Unload"), cancelTarget.issue_number)} · `
                : ""}
              {cancelTarget?.truck_number || t("No vehicle number")}
              {". "}
              {cancelTarget?.unload_started_at
                ? t(
                    "Unloading has started. Cancelling frees the place it was loading into and adds nothing to stock.",
                  )
                : t("Nothing is added to stock.")}{" "}
              {t("The record and its number are kept and shown as Cancelled in Recent Intake.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-2">
            <Label htmlFor="cancel-unload-reason">{t("Reason (optional)")}</Label>
            <Textarea
              id="cancel-unload-reason"
              value={cancelReason}
              maxLength={300}
              onChange={(e) => setCancelReason(e.target.value)}
            />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={cancelUnload.isPending}>
              {t("Keep unload")}
            </AlertDialogCancel>
            <Button
              variant="destructive"
              disabled={cancelUnload.isPending || !cancelTarget}
              onClick={() => {
                const cancel = { intakeId: cancelTarget.id, reason: cancelReason };
                once("cancel", () => cancelUnload.mutateAsync(cancel));
              }}
            >
              {cancelUnload.isPending ? t("Cancelling...") : t("Cancel Unload")}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={showLotWarningDialog} onOpenChange={setShowLotWarningDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Missing Lot Number")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t(
                "This unload record does not have a lot number. You can continue, but it is recommended to enter a lot number for traceability.",
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                confirmLotWarning();
              }}
            >
              {t("Continue anyway")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

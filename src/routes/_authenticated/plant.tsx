import { loadedRows } from "@/lib/loaded-rows";
import { createInFlight } from "@/lib/in-flight";
import { defaultProcessKey } from "@/lib/processes";
import { createFileRoute } from "@tanstack/react-router";
import { processKey } from "@/lib/processes";
import { useProcesses } from "@/lib/use-processes";
import { allowedDestinations } from "@/lib/transfer-rules";
import {
  destinationsHeading,
  isGodownKind,
  PLACE_KIND_LABELS,
  placeEntries,
} from "@/lib/storage-moves";
import { useRiceLotRecords } from "@/lib/use-rice-lots";
import { useTransferRules } from "@/lib/use-transfer-rules";
import { ActiveTransferAdjustments } from "@/components/transfer-adjustments";
import { flushTransferAdjustments } from "@/lib/transfer-adjustment-saves";
import { useEffect, useMemo, useState, useLayoutEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/lib/db";
import { PageHeader } from "@/components/page-header";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Card } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { BatchHistory, BatchProcessDone } from "@/components/batch-history";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { refreshLiveData } from "@/lib/refresh-live";
import { currentLoadRuns } from "@/lib/process-history";
import { ton, fmtDateTime, sentenceCaseProcess } from "@/lib/format";
import { toast } from "sonner";
import { useLanguage } from "@/lib/language";
import { getIntlLocale } from "@/lib/language-settings";
import {
  buildPaddyEntries,
  buildPaddyHistoryEntries,
  buildDryerEntries,
  buildCurrentDryerEntries,
  buildCookerEntries,
} from "@/lib/inventory";
import { SiloCard } from "@/components/silo-card";
import { DryAnalysisDialog } from "@/components/dry-analysis-dialog";
import { UnloadSiloAnalysisDialog } from "@/components/unload-silo-analysis-dialog";
import { CookerWorkflow } from "@/components/cooker-workflow";
import { plantBatchesInDryer } from "@/lib/dryer-assignments";
import { IssueToDryerPanel } from "@/components/issue-to-dryer-panel";
import { lotsFromInventory, useMismatchGuard } from "@/components/grain-mismatch-guard";
import { useUnloadRouteGuard } from "@/components/unload-route-guard";
import {
  useGodownArrivals,
  type GodownArrivalEntry,
  type GodownPlanRow,
} from "@/components/godown-arrival";
import { isGodown } from "@/lib/godown-arrivals";
import {
  getDryerActivityDisplayStatus,
  getStatusTone,
  getTrueAvailableCapacity,
  roomLeft,
  STATUS_TONE_CLASSES,
} from "@/lib/storage-activity";
import { QuickFillChips } from "@/components/quick-fill-chips";
import { matchSourceQuantity } from "@/lib/quick-fill";
import { PLANT_SECTIONS, parsePlantTab, plantSectionOf, type PlantTab } from "@/lib/plant-tabs";

export const Route = createFileRoute("/_authenticated/plant")({
  validateSearch: (search: Record<string, unknown>): { tab?: PlantTab } => {
    const tab = parsePlantTab(search["tab"]);
    return tab === "view" ? {} : { tab };
  },
  head: () => ({ meta: [{ title: "Plant — Rice Mill Ops" }] }),
  component: PlantPage,
});

// Global state store for dryer flip states that survives component remounts
const plantInFlight = createInFlight();
const dryerFlipStateStore = new Map<string, boolean>();
// Same for the Unload cards, which are re-created whenever the Plant screen refreshes.
const unloadDryerFlipStateStore = new Map<string, boolean>();

function normalizeIssueName(value: any) {
  const raw = ((value || "Input Batch") as string).trim().replace(/\s+/g, " ");
  return raw || "Input Batch";
}

function getPlantBatchLabel(sessionId: string | undefined, plantBatchNumbers: Map<string, number>) {
  if (!sessionId) return "PLANT BATCH —";
  const batchNumber = plantBatchNumbers.get(String(sessionId));
  return batchNumber === undefined ? "PLANT BATCH —" : `PLANT BATCH ${batchNumber}`;
}

function formatTonValue(n: number | string | null | undefined, digits = 2): string {
  const value = typeof n === "string" ? Number(n) : (n ?? 0);
  if (!isFinite(value)) return "0 ton";
  return `${value.toLocaleString(getIntlLocale(), { maximumFractionDigits: digits })} ton`;
}

function makeDryingBatchLabel(events: any[] = []) {
  const existing = new Set(events.map((e: any) => (e?.issued_group_key || "").toString()));
  let index = events.length + 1;
  let label = `Drying batch ${index}`;
  while (existing.has(label)) {
    index += 1;
    label = `Drying batch ${index}`;
  }
  return label;
}

function makeDryingBatchLabels(events: any[] = [], count: number) {
  const existing = new Set(events.map((e: any) => (e?.issued_group_key || "").toString()));
  const labels: string[] = [];
  let index = 1;
  while (labels.length < count) {
    const label = `Drying batch ${index}`;
    if (!existing.has(label)) {
      labels.push(label);
      existing.add(label);
    }
    index += 1;
  }
  return labels;
}

function formatDryCycle(cycle: number) {
  const suffix = (value: number) => {
    const mod100 = value % 100;
    if (mod100 >= 11 && mod100 <= 13) return "th";
    switch (value % 10) {
      case 1:
        return "st";
      case 2:
        return "nd";
      case 3:
        return "rd";
      default:
        return "th";
    }
  };
  return `${cycle}${suffix(cycle)} Dry Run – In Progress`;
}

function formatCompactDateTime(value: string | Date | number | null | undefined): string {
  if (value == null || value === "") return "—";
  const date = typeof value === "string" || typeof value === "number" ? new Date(value) : value;
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString(getIntlLocale(), {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
}

function formatDurationHHMMSS(input: number | string | null | undefined): string {
  const raw = typeof input === "string" ? Number(input) : (input ?? 0);
  if (!Number.isFinite(raw) || raw < 0) return "00:00:00";
  const totalSeconds = Math.floor(raw);
  const hours = Math.floor(totalSeconds / 3600)
    .toString()
    .padStart(2, "0");
  const minutes = Math.floor((totalSeconds % 3600) / 60)
    .toString()
    .padStart(2, "0");
  const seconds = Math.floor(totalSeconds % 60)
    .toString()
    .padStart(2, "0");

  return `${hours}:${minutes}:${seconds}`;
}

function getCurrentDryerBatchRuntimeSeconds(runs: any[], batchId: string | null, now: number) {
  if (!batchId) return 0;
  return (runs ?? [])
    .filter((run: any) => String(run.dried_plant_batch_id ?? "") === String(batchId))
    .reduce((total: number, run: any) => {
      if (!run.started_at) return total;
      const end = run.ended_at ? new Date(run.ended_at).getTime() : now;
      return total + Math.max(0, Math.floor((end - new Date(run.started_at).getTime()) / 1000));
    }, 0);
}

// Dry cycle labels are based on actual issue-to-dryer batches for the same source paddy batch.
// Prefer the dryer batch group key first, then fallback to the production issue id.
function getDryingEventSourceId(event: any) {
  return String(
    event?.issued_group_key ?? event?.paddy_issued_for_production_id ?? event?.id ?? "",
  );
}

function getDryCycleLabel(event: any, allEvents: any[]) {
  const sourceId = getDryingEventSourceId(event);
  if (!sourceId) return formatDryCycle(1);

  const completedDryRuns = (allEvents ?? []).reduce((count: number, current: any) => {
    if (current.status !== "unloaded") return count;
    const currentSourceId = getDryingEventSourceId(current);
    return currentSourceId === sourceId ? count + 1 : count;
  }, 0);

  return formatDryCycle(completedDryRuns + 1);
}

function formatSeconds(totalSeconds: number | null | undefined): string {
  if (totalSeconds == null || totalSeconds < 0) return "0s";
  const seconds = Math.floor(totalSeconds);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;

  if (hours > 0) return `${hours}h ${minutes}m ${secs}s`;
  if (minutes > 0) return `${minutes}m ${secs}s`;
  return `${secs}s`;
}

function normalizeProcess(value: any) {
  return processKey(value);
}

function PlantPage() {
  const { t } = useLanguage();
  // Only the destinations Settings allows for a dryer are offered when unloading it.
  const transferRules = useTransferRules();
  // A heads-up when grain is unloaded into a container that holds different grain. Never a block.
  const mismatchGuard = useMismatchGuard();
  useProcesses();
  const plantTab: PlantTab = Route.useSearch().tab ?? "view";
  const plantSection = plantSectionOf(plantTab);
  const navigate = Route.useNavigate();
  const openPlantTab = (value: string) => {
    const tab = parsePlantTab(value);
    void navigate({ to: ".", search: tab === "view" ? {} : { tab }, replace: true });
  };
  const { data: issued, isFetched: issuedLoaded } = useQuery({
    queryKey: ["plant-issued"],
    queryFn: async () => {
      return loadedRows(
        await supabase
          .from("paddy_issued_for_production")
          .select(
            "*, paddy_batches(id, batch_number, owner_name, owner_type, variety, paddy_intakes(lot_number)), production_runs!paddy_issued_for_production_id(paddy_used_qtl, created_at, paddy_silo_id)",
          )
          .not("issue_name", "ilike", "MILL BATCH %")
          .order("issued_at", { ascending: false }),
      );
    },
  });

  const { data: storagePaddySilos = [] } = useQuery({
    queryKey: ["storage-paddy-silos"],
    queryFn: async () =>
      loadedRows(
        await supabase
          .from("storage_places")
          .select(
            "id, name, type, quantity, capacity, activity_status, loading_started_at, loaded_at, loading_started_by, loading_completed_by, loading_issue_id, loading_qty_qtl, loading_batti_id, loading_process, loading_variety, drying_status, drying_qty, unloading_qty, drying_started_at, drying_completed_at",
          )
          .in("type", ["paddy_silo", "mill_paddy_silo"])
          .order("name"),
      ),
  });

  const paddySilos = storagePaddySilos;
  const issuePaddySilos = storagePaddySilos;

  const sortBySiloType = (a: any, b: any) => {
    const typeOrder = { paddy_silo: 0, mill_paddy_silo: 1 } as const;
    const aRank = typeOrder[a.type as keyof typeof typeOrder] ?? 2;
    const bRank = typeOrder[b.type as keyof typeof typeOrder] ?? 2;
    if (aRank !== bRank) return aRank - bRank;
    return String(a.name || "").localeCompare(String(b.name || ""));
  };

  const uniquePaddySilos = useMemo(() => {
    const seen = new Set<string>();
    return (paddySilos ?? [])
      .filter((s: any) => {
        const idKey = String(s.id ?? "").trim();
        if (!idKey || seen.has(idKey)) return false;
        seen.add(idKey);
        return true;
      })
      .sort(sortBySiloType);
  }, [paddySilos]);

  const uniqueIssuePaddySilos = useMemo(() => uniquePaddySilos, [uniquePaddySilos]);

  const paddySiloById = useMemo(() => {
    const map = new Map<string, string>();
    (uniquePaddySilos ?? []).forEach((s: any) => {
      const id = String(s.id ?? "");
      const name = String(s.name ?? "").trim();
      if (!id || !name) return;
      map.set(id, name);
    });
    return map;
  }, [uniquePaddySilos]);

  const qc = useQueryClient();

  type AnalysisStage = "before" | "during" | "after";

  type AnalysisRecord = {
    id: string;
    drying_session_id?: string | null;
    dried_plant_batch_id?: string | null;
    plant_batch_id?: string | null;
    stage: AnalysisStage;
    broken: number | null;
    rice: number | null;
    discolour_grain: number | null;
    remaining: number | null;
    moisture: number | null;
    created_at: string;
  };

  // Issue to Dryer Analysis Dialog state - for Active Batches section
  const [issueAnalysisModalOpen, setIssueAnalysisModalOpen] = useState(false);
  const [selectedBatchForAnalysis, setSelectedBatchForAnalysis] = useState<any>(null);

  // Dry Analysis Dialog state - for Dry tab only
  const [dryAnalysisModalOpen, setDryAnalysisModalOpen] = useState(false);
  const [selectedDriedPlantBatchForAnalysis, setSelectedDriedPlantBatchForAnalysis] =
    useState<any>(null);
  const [selectedDryBatchInfo, setSelectedDryBatchInfo] = useState<any>(null);
  const [selectedDryerId, setSelectedDryerId] = useState<string | null>(null);

  // Unload to Silo Analysis Dialog state - for Unload to Silo tab only
  const [unloadSiloAnalysisModalOpen, setUnloadSiloAnalysisModalOpen] = useState(false);
  const [selectedUnloadSiloDriedBatchForAnalysis, setSelectedUnloadSiloDriedBatchForAnalysis] =
    useState<any>(null);

  const [analysisFormData, setAnalysisFormData] = useState({
    stage: "before" as AnalysisStage,
    broken: "",
    rice: "",
    discolour_grain: "",
    moisture: "",
  });
  const [dryAnalysisFormData, setDryAnalysisFormData] = useState({
    stage: "before" as AnalysisStage,
    broken: "",
    rice: "",
    discolour_grain: "",
    moisture: "",
  });
  const [unloadSiloAnalysisFormData, setUnloadSiloAnalysisFormData] = useState({
    stage: "after" as AnalysisStage,
    broken: "",
    rice: "",
    discolour_grain: "",
    moisture: "",
  });
  const [analysisValidationError, setAnalysisValidationError] = useState("");
  const [dryAnalysisValidationError, setDryAnalysisValidationError] = useState("");
  const [unloadSiloAnalysisValidationError, setUnloadSiloAnalysisValidationError] = useState("");

  const closeDryAnalysisDialog = () => {
    setDryAnalysisModalOpen(false);
    setSelectedDriedPlantBatchForAnalysis(null);
    setDryAnalysisFormData({
      stage: "before",
      broken: "",
      rice: "",
      discolour_grain: "",
      moisture: "",
    });
    setDryAnalysisValidationError("");
  };

  const closeUnloadSiloAnalysisDialog = () => {
    setUnloadSiloAnalysisModalOpen(false);
    setSelectedUnloadSiloDriedBatchForAnalysis(null);
    setUnloadSiloAnalysisFormData({
      stage: "after",
      broken: "",
      rice: "",
      discolour_grain: "",
      moisture: "",
    });
    setUnloadSiloAnalysisValidationError("");
  };

  const handleDryAnalysisSave = ({
    driedBatchId,
    sessionId,
    stage,
    broken,
    rice,
    discolourGrain,
    moisture,
  }: {
    driedBatchId: string;
    sessionId?: string | null;
    stage: AnalysisStage;
    broken: number | null;
    rice: number | null;
    discolourGrain: number | null;
    moisture: number | null;
  }) => {
    recordDryAnalysis.mutate({
      driedBatchId,
      sessionId,
      stage,
      broken,
      rice,
      discolourGrain,
      moisture,
    });
  };

  useEffect(() => {
    console.log("Issue analysis modal state changed:", {
      open: issueAnalysisModalOpen,
      batch: selectedBatchForAnalysis,
    });
  }, [issueAnalysisModalOpen, selectedBatchForAnalysis]);
  const [savedAnalysisBySession, setSavedAnalysisBySession] = useState<
    Record<string, AnalysisRecord[]>
  >({});
  const [savedAnalysisByDriedBatchId, setSavedAnalysisByDriedBatchId] = useState<
    Record<string, AnalysisRecord[]>
  >({});
  const [savedAnalysisByPlantBatchId, setSavedAnalysisByPlantBatchId] = useState<
    Record<string, AnalysisRecord[]>
  >({});

  // Analysis values are independent measurements. No total-100 requirement applies.
  const getAnalysisValidationError = (): string => {
    const broken = analysisFormData.broken === "" ? null : Number(analysisFormData.broken);
    const rice = analysisFormData.rice === "" ? null : Number(analysisFormData.rice);
    const discolourGrain =
      analysisFormData.discolour_grain === "" ? null : Number(analysisFormData.discolour_grain);
    const moisture = analysisFormData.moisture === "" ? null : Number(analysisFormData.moisture);

    const hasAnyValue = [broken, rice, discolourGrain, moisture].some(
      (value) => value !== null && value !== undefined && !Number.isNaN(value),
    );

    if (!hasAnyValue) {
      return "";
    }

    if (
      (broken !== null && (broken < 0 || broken > 100)) ||
      (rice !== null && (rice < 0 || rice > 100)) ||
      (discolourGrain !== null && (discolourGrain < 0 || discolourGrain > 100)) ||
      (moisture !== null && (moisture < 0 || moisture > 100))
    ) {
      return "All entered percentage values must be between 0 and 100%";
    }

    return "";
  };

  const getDryAnalysisValidationError = (): string => {
    const broken = dryAnalysisFormData.broken === "" ? null : Number(dryAnalysisFormData.broken);
    const rice = dryAnalysisFormData.rice === "" ? null : Number(dryAnalysisFormData.rice);
    const discolourGrain =
      dryAnalysisFormData.discolour_grain === ""
        ? null
        : Number(dryAnalysisFormData.discolour_grain);
    const moisture =
      dryAnalysisFormData.moisture === "" ? null : Number(dryAnalysisFormData.moisture);

    const hasAnyValue = [broken, rice, discolourGrain, moisture].some(
      (value) => value !== null && value !== undefined && !Number.isNaN(value),
    );

    if (!hasAnyValue) {
      return "";
    }

    if (
      (broken !== null && (broken < 0 || broken > 100)) ||
      (rice !== null && (rice < 0 || rice > 100)) ||
      (discolourGrain !== null && (discolourGrain < 0 || discolourGrain > 100)) ||
      (moisture !== null && (moisture < 0 || moisture > 100))
    ) {
      return "All entered percentage values must be between 0 and 100%";
    }

    return "";
  };

  useEffect(() => {
    try {
      const raw = localStorage.getItem("drying-analysis-records-v1");
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") {
        setSavedAnalysisBySession(parsed as Record<string, AnalysisRecord[]>);
      }
    } catch {
      // Ignore invalid cached analysis payloads.
    }
  }, []);

  const persistAnalysisForSession = (sessionId: string, record: AnalysisRecord) => {
    setSavedAnalysisBySession((prev) => {
      const next = {
        ...prev,
        [sessionId]: [...(prev[sessionId] ?? []), record],
      };
      try {
        localStorage.setItem("drying-analysis-records-v1", JSON.stringify(next));
      } catch {
        // Ignore storage write issues and keep the in-memory record.
      }
      return next;
    });
  };

  const persistAnalysisForDriedBatch = (driedBatchId: string, record: AnalysisRecord) => {
    setSavedAnalysisByDriedBatchId((prev) => ({
      ...prev,
      [driedBatchId]: [...(prev[driedBatchId] ?? []), record],
    }));
  };

  const getLatestAnalysisForSession = (sessionId?: string) => {
    if (!sessionId) return null;
    const records = savedAnalysisBySession[sessionId] ?? [];
    return records[records.length - 1] ?? null;
  };

  const getAnalysisRecordsForDriedBatch = (driedBatchId?: string | null) => {
    if (!driedBatchId) return [];
    return [...(savedAnalysisByDriedBatchId[driedBatchId] ?? [])].sort(
      (a: any, b: any) =>
        new Date(a.created_at ?? 0).getTime() - new Date(b.created_at ?? 0).getTime(),
    );
  };

  const getAnalysisRecordsForPlantBatch = (plantBatchId?: string | null) => {
    if (!plantBatchId) return [];
    return [...(savedAnalysisByPlantBatchId[plantBatchId] ?? [])].sort(
      (a: any, b: any) =>
        new Date(a.created_at ?? 0).getTime() - new Date(b.created_at ?? 0).getTime(),
    );
  };

  const getAnalysisRecordsForDryingBatch = (
    sessionId?: string | null,
    plantBatchId?: string | null,
  ) => {
    const records = [
      ...(sessionId ? (savedAnalysisBySession[sessionId] ?? []) : []),
      ...(plantBatchId ? (savedAnalysisByPlantBatchId[plantBatchId] ?? []) : []),
    ];
    return Array.from(new Map(records.map((record) => [record.id, record])).values()).sort(
      (a, b) => new Date(a.created_at ?? 0).getTime() - new Date(b.created_at ?? 0).getTime(),
    );
  };

  // Calculate quantity-weighted combined analysis from source batches
  const calculateCombinedAnalysis = (sourceDetails: any[]): any => {
    if (!sourceDetails || sourceDetails.length === 0) {
      return null;
    }

    const totalQty = sourceDetails.reduce(
      (sum, source) => sum + Number(source.sourceQuantity || 0),
      0,
    );
    if (totalQty === 0) return null;

    // Use analysisRecords already in sourceDetails
    const beforeAnalysisList = sourceDetails
      .filter((source) => source.analysisRecords && source.analysisRecords.length > 0)
      .map((source) => ({
        qty: source.sourceQuantity,
        record:
          source.analysisRecords.find((r: any) => r.stage === "before") ||
          source.analysisRecords[0],
      }))
      .filter((item) => item.record);

    if (beforeAnalysisList.length === 0) {
      return null;
    }

    // Calculate weighted averages
    const fields = ["broken", "rice", "discolour_grain", "moisture"];
    const combined: Record<string, number | null> = {};

    fields.forEach((field) => {
      const hasAnyValue = beforeAnalysisList.some(
        (item) => item.record[field] !== null && item.record[field] !== undefined,
      );
      if (!hasAnyValue) {
        combined[field] = null;
      } else {
        let weightedSum = 0;
        let weightCount = 0;

        beforeAnalysisList.forEach((item) => {
          if (item.record[field] !== null && item.record[field] !== undefined) {
            weightedSum += Number(item.record[field]) * Number(item.qty);
            weightCount += Number(item.qty);
          }
        });

        combined[field] =
          weightCount > 0 ? Math.round((weightedSum / weightCount) * 10) / 10 : null;
      }
    });

    return {
      stage: "before",
      broken: combined.broken,
      rice: combined.rice,
      discolour_grain: combined.discolour_grain,
      moisture: combined.moisture,
    };
  };

  const { data: paddyIntakes } = useQuery({
    queryKey: ["paddy-intakes-loaded-times"],
    queryFn: async () =>
      loadedRows(
        await supabase
          .from("paddy_intakes")
          .select("id, paddy_silo_id, unload_completed_at, created_at")
          .not("paddy_silo_id", "is", null)
          .order("unload_completed_at", { ascending: false }),
      ),
  });

  const { data: productionRuns = [] } = useQuery({
    queryKey: ["production-runs-for-dryer-fallback"],
    queryFn: async () =>
      loadedRows(
        await supabase
          .from("production_runs")
          .select(
            "id, paddy_silo_id, paddy_issued_for_production_id, paddy_issued_for_production!production_runs_paddy_issued_for_production_id_fkey(process, batch_id, paddy_batches(variety, batch_number))",
          )
          .not("paddy_silo_id", "is", null)
          .order("created_at", { ascending: false }),
      ),
  });

  const paddySiloLoadedAtById = useMemo(() => {
    const map = new Map<string, string>();
    (paddyIntakes ?? []).forEach((row: any) => {
      const siloId = String(row.paddy_silo_id ?? "");
      if (!siloId) return;
      const loadedAt = row.unload_completed_at || row.created_at;
      if (!loadedAt) return;
      const existing = map.get(siloId);
      if (!existing || new Date(loadedAt).getTime() > new Date(existing).getTime()) {
        map.set(siloId, loadedAt);
      }
    });
    return map;
  }, [paddyIntakes]);

  // Dryers (storage_places.type = 'dryer')
  const { data: dryers } = useQuery({
    queryKey: ["storage-dryers"],
    queryFn: async () =>
      loadedRows(
        await supabase
          .from("storage_places")
          .select(
            "id, name, quantity, capacity, activity_status, loading_started_at, loaded_at, loading_issue_id, loading_qty_qtl, loading_batti_id, loading_process, loading_variety, loading_started_by, loading_completed_by, drying_status, drying_qty, unloading_qty, drying_started_at, drying_completed_at, drying_session_id, dryer_operating_status",
          )
          .eq("type", "dryer")
          .order("name"),
      ),
  });

  const { data: dryerRuns = [] } = useQuery({
    queryKey: ["dryer-runs"],
    queryFn: async () =>
      loadedRows(
        await supabase
          .from("dryer_runs")
          .select(
            "id, dryer_id, plant_batch_id, started_at, ended_at, run_number, batch_number, dried_plant_batch_id, lineage_key, target_duration_seconds, actual_duration_seconds",
          )
          .order("started_at", { ascending: true }),
      ),
  });

  const { data: dryerProcessHistory = [] } = useQuery({
    queryKey: ["storage-process-history-plant-dryers"],
    queryFn: async () =>
      loadedRows(
        await supabase
          .from("process_cycle_history")
          .select(
            "physical_place_id, cycle_number, process_type, process_name, started_at, ended_at, lineage_key",
          )
          .eq("process_type", "dryer")
          .order("cycle_number", { ascending: true })
          .order("started_at", { ascending: true }),
      ),
    refetchInterval: 3000,
  });

  const dryerProcessDoneById = useMemo(() => {
    const histories = new Map<string, Map<string, number>>();
    // Each dryer shows the runs of the load it holds now: not of batches it held before, and
    // nothing for a load that arrived after the last run and has not been dried yet.
    const rowsByDryer = new Map<string, any[]>();
    (dryerProcessHistory ?? []).forEach((row: any) => {
      const dryerId = String(row.physical_place_id ?? "");
      if (!dryerId || !row.started_at) return;
      rowsByDryer.set(dryerId, [...(rowsByDryer.get(dryerId) ?? []), row]);
    });
    Array.from(rowsByDryer.entries())
      .flatMap(([dryerId, rows]) => {
        const dryer = (dryers ?? []).find((dryer: any) => String(dryer.id) === dryerId);
        // An emptied dryer shows no run times at all.
        return Number(dryer?.quantity || 0) > 0 ? currentLoadRuns<any>(rows, dryer?.loaded_at) : [];
      })
      .forEach((row: any) => {
        const dryerId = String(row.physical_place_id ?? "");
        const processName = row.process_name || "Dry";
        const key = `${row.cycle_number}:${row.process_type}:${processName}`;
        const end = row.ended_at ? new Date(row.ended_at).getTime() : Date.now();
        const seconds = Math.max(0, Math.floor((end - new Date(row.started_at).getTime()) / 1000));
        const groups = histories.get(dryerId) ?? new Map<string, number>();
        groups.set(key, (groups.get(key) ?? 0) + seconds);
        histories.set(dryerId, groups);
      });

    return new Map(
      Array.from(histories.entries()).map(([dryerId, groups]) => [
        dryerId,
        Array.from(groups.entries())
          .sort(([a], [b]) => Number(a.split(":")[0]) - Number(b.split(":")[0]))
          .map(
            ([key, seconds]) =>
              `${key.split(":")[2]} ${key.split(":")[0]} — ${formatDurationHHMMSS(seconds)}`,
          )
          .join(" • "),
      ]),
    );
  }, [dryerProcessHistory, dryers]);

  const { data: dryerHoldingEntries = [] } = useQuery({
    queryKey: ["dryer-holding-entries-start"],
    queryFn: async () =>
      loadedRows(
        await supabase
          .from("dryer_holding_entries")
          .select("id, dryer_id, plant_batch_id, quantity, status, transferred_at"),
      ),
    // Holdings are created and completed on the Issue to Dryer screen, so keep this fresh for START DRYER.
    refetchInterval: 5000,
  });

  const { data: driedPlantBatches = [] } = useQuery({
    queryKey: ["dried-plant-batches"],
    queryFn: async () =>
      loadedRows(
        await supabase
          .from("dried_plant_batches")
          .select(
            "id, dryer_id, dryer_run_id, batch_number, total_quantity, unloaded_quantity, remaining_quantity, process, variety, status, started_at, completed_at, transfer_pending_at",
          )
          .order("batch_number"),
      ),
  });

  const { data: driedBatchSources = [] } = useQuery({
    queryKey: ["dried-batch-sources"],
    queryFn: async () =>
      loadedRows(
        await supabase
          .from("dried_plant_batch_sources")
          .select("dried_plant_batch_id, plant_batch_id, source_quantity")
          .not("dried_plant_batch_id", "is", null)
          .order("dried_plant_batch_id"),
      ),
  });

  const { data: cookers } = useQuery({
    queryKey: ["storage-cookers"],
    queryFn: async () =>
      loadedRows(
        await supabase
          .from("storage_places")
          .select(
            "id, name, quantity, capacity, type, activity_status, loading_started_at, loaded_at, loading_qty_qtl, loading_process, loading_variety, drying_status, drying_qty, unloading_qty",
          )
          .eq("type", "cooker")
          .order("name"),
      ),
  });

  // The other kinds a dryer may be unloaded into once Settings allows them.
  const { data: moreUnloadPlaces = [] } = useQuery({
    queryKey: ["storage-more-unload-places"],
    queryFn: async () =>
      loadedRows(
        await supabase
          .from("storage_places")
          .select(
            "id, name, quantity, capacity, type, activity_status, loading_started_at, loaded_at, loading_qty_qtl, loading_process, loading_variety, drying_status, drying_qty, unloading_qty",
          )
          .in("type", ["dryer", "boiler", "rice_silo", "final_rice_silo"])
          .order("name"),
      ),
    refetchInterval: 5000,
  });

  const { data: dryingEvents } = useQuery({
    queryKey: ["drying-events"],
    queryFn: async () =>
      loadedRows(
        await supabase
          .from("drying_events")
          .select(
            "*, paddy_issued_for_production!drying_events_paddy_issued_for_production_id_fkey(issue_name, process, paddy_batches(batch_number, owner_name, owner_type, variety, paddy_intakes(lot_number)))",
          )
          .order("created_at", { ascending: false }),
      ),
  });

  const { data: plantBatches = [] } = useQuery({
    queryKey: ["plant-batches"],
    queryFn: async () =>
      loadedRows(
        await supabase
          .from("plant_batches")
          .select("id, drying_session_id, plant_batch_number, process, variety, issued_quantity")
          .order("plant_batch_number", { ascending: true }),
      ),
  });

  // Query for active unload batches with their destinations
  const { data: activeUnloadBatchesDb = [] } = useQuery({
    queryKey: ["active-unload-batches"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("active_unload_batches")
        .select(
          `
          id,
          dried_plant_batch_id,
          dryer_id,
          status,
          unload_quantity,
          started_at,
          created_at,
          active_unload_destinations(
            id,
            target_silo_id,
            quantity,
            lot_number
          )
        `,
        )
        .eq("status", "transfer_pending")
        .order("created_at", { ascending: false });
      return loadedRows({ data, error });
    },
  });

  // Unloads that were finished with TRANSFER COMPLETE, newest first.
  const { data: transferredUnloadBatchesDb = [] } = useQuery({
    queryKey: ["transferred-unload-batches"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("active_unload_batches")
        .select(
          `
          id,
          dried_plant_batch_id,
          dryer_id,
          status,
          unload_quantity,
          started_at,
          completed_at,
          created_at,
          active_unload_destinations(
            id,
            target_silo_id,
            quantity,
            lot_number
          )
        `,
        )
        .eq("status", "completed")
        .order("completed_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(50);
      return loadedRows({ data, error });
    },
  });

  const { data: godowns } = useQuery({
    queryKey: ["storage-godowns"],
    queryFn: async () =>
      loadedRows(
        await supabase
          .from("storage_places")
          .select(
            "id, name, quantity, capacity, type, activity_status, loading_started_at, loaded_at, loading_qty_qtl, loading_process, loading_variety, drying_status, drying_qty, unloading_qty",
          )
          .in("type", ["godown", "godown_silos"])
          .order("name"),
      ),
  });

  const plantBatchNumberBySessionId = useMemo(
    () =>
      new Map<string, number>(
        (plantBatches as any[]).map((row: any) => [
          String(row.drying_session_id),
          Number(row.plant_batch_number),
        ]),
      ),
    [plantBatches],
  );

  const plantBatchIdBySessionId = useMemo(
    () =>
      new Map<string, string>(
        (plantBatches as any[]).map((row: any) => [String(row.drying_session_id), String(row.id)]),
      ),
    [plantBatches],
  );

  const plantBatchById = useMemo(
    () => new Map<string, any>((plantBatches as any[]).map((row: any) => [String(row.id), row])),
    [plantBatches],
  );

  const dryerById = useMemo(
    () => new Map((dryers ?? []).map((d: any) => [d.id, d.name])),
    [dryers],
  );

  const dryerRunQtyBySessionDryer = useMemo(() => {
    const totals = new Map<string, number>();

    (dryingEvents ?? []).forEach((event: any) => {
      if (String(event.status || "").trim() !== "issued") return;
      const sessionId = event.drying_session_id ? String(event.drying_session_id) : "";
      const dryerId = event.dryer_id ? String(event.dryer_id) : "";
      if (!sessionId || !dryerId) return;
      const key = `${sessionId}::${dryerId}`;
      totals.set(key, (totals.get(key) ?? 0) + Number(event.qty || 0));
    });

    return totals;
  }, [dryingEvents]);

  const dryerRunsByPlantBatchId = useMemo(() => {
    const groups = new Map<string, any[]>();

    (dryerRuns ?? []).forEach((run: any) => {
      const plantBatchId = run.plant_batch_id ? String(run.plant_batch_id) : "";
      if (!plantBatchId) return;

      const plantBatch = plantBatchById.get(plantBatchId) as any;
      const sessionId = plantBatch?.drying_session_id ? String(plantBatch.drying_session_id) : "";
      const dryerId = run.dryer_id ? String(run.dryer_id) : "";
      const quantity =
        sessionId && dryerId ? (dryerRunQtyBySessionDryer.get(`${sessionId}::${dryerId}`) ?? 0) : 0;
      const entry = {
        ...run,
        dryerName: dryerById.get(dryerId) || "Dryer",
        quantity,
        sessionId,
        plantBatchNumber: plantBatch?.plant_batch_number ?? null,
        status: run.ended_at ? "COMPLETED" : "RUNNING",
      };

      const existing = groups.get(plantBatchId) ?? [];
      existing.push(entry);
      groups.set(
        plantBatchId,
        existing.sort(
          (a: any, b: any) =>
            new Date(a.started_at || 0).getTime() - new Date(b.started_at || 0).getTime(),
        ),
      );
    });

    return groups;
  }, [dryerRuns, dryerById, plantBatchById, dryerRunQtyBySessionDryer]);

  // Mappings for dried plant batches
  const driedBatchesByDryerId = useMemo(() => {
    const map = new Map<string, any[]>();
    (driedPlantBatches ?? []).forEach((batch: any) => {
      const dryerId = String(batch.dryer_id ?? "");
      if (!dryerId) return;
      const existing = map.get(dryerId) ?? [];
      existing.push(batch);
      map.set(dryerId, existing);
    });
    return map;
  }, [driedPlantBatches]);

  const driedBatchSourcesByBatchId = useMemo(() => {
    const map = new Map<string, any[]>();
    (driedBatchSources ?? []).forEach((source: any) => {
      const batchId = String(source.dried_plant_batch_id ?? "");
      if (!batchId) return;
      const existing = map.get(batchId) ?? [];
      existing.push(source);
      map.set(batchId, existing);
    });
    return map;
  }, [driedBatchSources]);

  // Helper: Get detailed dried batch info with sources
  const getDriedBatchDetails = (driedBatchId: string) => {
    const batch = driedPlantBatches.find((b: any) => String(b.id) === String(driedBatchId));
    if (!batch) return null;

    const sources = driedBatchSourcesByBatchId.get(driedBatchId) ?? [];
    const sourceDetails = sources.map((source: any) => {
      const plantBatch = plantBatchById.get(String(source.plant_batch_id));
      const sessionId = plantBatch?.drying_session_id;
      const sessionMetadata = sessionId
        ? resolveSessionProcessAndVariety(sessionId)
        : { process: null, variety: null };

      return {
        plantBatchId: source.plant_batch_id,
        plantBatchNumber: plantBatch?.plant_batch_number,
        sourceQuantity: source.source_quantity,
        process: sessionMetadata.process,
        variety: sessionMetadata.variety,
        analysisRecords: getAnalysisRecordsForPlantBatch(source.plant_batch_id),
      };
    });

    const dryerRunHistory = (dryerRuns ?? [])
      .filter((run: any) => String(run.dried_plant_batch_id ?? "") === String(driedBatchId))
      .sort(
        (a: any, b: any) =>
          new Date(a.started_at || 0).getTime() - new Date(b.started_at || 0).getTime(),
      )
      .map((run: any) => ({
        ...run,
        durationSeconds:
          run.started_at && run.ended_at
            ? Math.max(
                0,
                Math.floor(
                  (new Date(run.ended_at).getTime() - new Date(run.started_at).getTime()) / 1000,
                ),
              )
            : run.started_at
              ? Math.max(0, Math.floor((Date.now() - new Date(run.started_at).getTime()) / 1000))
              : 0,
      }));

    // Collect unique processes and varieties
    const uniqueProcesses = Array.from(
      new Set(sourceDetails.map((s: any) => s.process).filter(Boolean)),
    );
    const uniqueVarieties = Array.from(
      new Set(sourceDetails.map((s: any) => s.variety).filter(Boolean)),
    );

    // Calculate combined pre-drying analysis
    const combinedAnalysis = calculateCombinedAnalysis(sourceDetails);

    return {
      ...batch,
      sourceDetails,
      uniqueProcesses,
      uniqueVarieties,
      totalSources: sources.length,
      dryerRunHistory,
      combinedAnalysis,
    };
  };

  // Resolve the correct analysis stage based on the specific dried plant batch lifecycle.
  // Rules:
  // 1. No dryer runs for this batch yet → BEFORE
  // 2. Has an active dryer run (ended_at IS NULL) → DURING
  // 3. Has one or more completed runs, no active run → AFTER
  const resolveAnalysisStage = (driedPlantBatchId: string | null): AnalysisStage => {
    if (!driedPlantBatchId) return "before";

    const batchRuns = (dryerRuns ?? [])
      .filter((run: any) => String(run.dried_plant_batch_id ?? "") === String(driedPlantBatchId))
      .sort(
        (a: any, b: any) =>
          new Date(a.started_at || 0).getTime() - new Date(b.started_at || 0).getTime(),
      );

    if (batchRuns.length === 0) {
      return "before"; // No runs yet for this batch
    }

    const activeRun = batchRuns.find((run: any) => !run.ended_at);
    if (activeRun) {
      return "during"; // Currently running
    }

    // All runs are completed
    return "after";
  };

  const resolveSessionProcessAndVariety = (sessionId?: string | null) => {
    if (!sessionId) return { process: null, variety: null };

    // The plant batch itself records what went into it.
    const sessionPlantBatch = (plantBatches as any[]).find(
      (row: any) => String(row.drying_session_id ?? "").trim() === String(sessionId).trim(),
    );
    if (sessionPlantBatch?.process || sessionPlantBatch?.variety) {
      return {
        process: sessionPlantBatch.process ?? null,
        variety: sessionPlantBatch.variety ?? null,
      };
    }

    const sessionEvents = (dryingEvents ?? []).filter(
      (event: any) => String(event?.drying_session_id ?? "").trim() === String(sessionId).trim(),
    );
    const directIssue = sessionEvents.find(
      (event: any) => event?.paddy_issued_for_production,
    )?.paddy_issued_for_production;
    const directProcess = directIssue?.process ?? null;
    const directVariety = directIssue?.paddy_batches?.variety ?? null;

    if (directProcess || directVariety) {
      return { process: directProcess, variety: directVariety };
    }

    const relevantSiloIds = Array.from(
      new Set(
        sessionEvents.map((event: any) => String(event?.paddy_silo_id ?? "")).filter(Boolean),
      ),
    );
    if (relevantSiloIds.length === 0) {
      return { process: null, variety: null };
    }

    const relatedIssueIds = Array.from(
      new Set(
        (productionRuns ?? [])
          .filter((run: any) => relevantSiloIds.includes(String(run?.paddy_silo_id ?? "")))
          .map((run: any) => String(run?.paddy_issued_for_production_id ?? ""))
          .filter(Boolean),
      ),
    );

    const issueRecord =
      (issued ?? []).find((item: any) => relatedIssueIds.includes(String(item?.id ?? ""))) ??
      (productionRuns ?? []).find((run: any) =>
        relevantSiloIds.includes(String(run?.paddy_silo_id ?? "")),
      )?.paddy_issued_for_production ??
      null;

    const process = issueRecord?.process ?? null;
    const variety = issueRecord?.paddy_batches?.variety ?? null;
    return { process, variety };
  };

  // Stock sitting in a dryer keeps the drying and cooking it has already had: before START DRYER
  // that comes from the plant batch waiting in the dryer, afterwards from its drying batch.
  const withDryerBatchHistory = (dryer: any, entries: any[], driedBatchId: string | null) => {
    const openHoldings = (dryerHoldingEntries as any[]).filter(
      (entry: any) =>
        String(entry.dryer_id) === String(dryer.id) &&
        entry.status === "open" &&
        entry.plant_batch_id,
    );
    const holding = openHoldings[0];
    const historyBatchId = driedBatchId ?? (holding ? String(holding.plant_batch_id) : null);
    if (!historyBatchId) return entries;
    const waiting = !driedBatchId;
    if (entries.length > 0) {
      // Everything dried together shares the drying batch's history, so no lot in a mixed load
      // reads as fresh after the run. Waiting loads share it only when one batch is waiting.
      const shared =
        !waiting ||
        new Set(openHoldings.map((entry: any) => String(entry.plant_batch_id))).size === 1;
      return entries.map((entry: any, index: number) =>
        shared || index === 0
          ? { ...entry, historyBatchId, historyIncludeCurrent: !waiting }
          : entry,
      );
    }
    if (!holding) return entries;
    const plantBatch = plantBatchById.get(String(holding.plant_batch_id));
    return [
      {
        id: `${dryer.id}-holding-${holding.id}`,
        quantity: Number(holding.quantity || 0),
        variety: plantBatch?.variety || dryer.loading_variety || "—",
        processStage:
          sentenceCaseProcess(normalizeProcess(plantBatch?.process || dryer.loading_process)) ||
          "—",
        sourceLabel: `Plant Batch ${plantBatch?.plant_batch_number ?? "—"}`,
        lotNumber: "—",
        loadedAt: holding.transferred_at ?? null,
        historyBatchId,
        historyIncludeCurrent: false,
      },
    ];
  };

  const getCurrentSessionEventsForDryer = (dryerId: string) => {
    if (!dryerId) return [] as any[];

    const currentPlantBatchIds = new Set<string>();
    (dryerHoldingEntries as any[]).forEach((entry: any) => {
      if (
        String(entry.dryer_id) === String(dryerId) &&
        entry.status === "open" &&
        entry.plant_batch_id
      ) {
        currentPlantBatchIds.add(String(entry.plant_batch_id));
      }
    });
    (driedPlantBatches as any[]).forEach((batch: any) => {
      if (String(batch.dryer_id) !== String(dryerId)) return;
      const remaining = Number(
        batch.remaining_quantity ??
          Number(batch.total_quantity || 0) - Number(batch.unloaded_quantity || 0),
      );
      if (remaining <= 0) return;
      (driedBatchSourcesByBatchId.get(String(batch.id)) ?? []).forEach((source: any) => {
        if (source.plant_batch_id) currentPlantBatchIds.add(String(source.plant_batch_id));
      });
    });

    const latestCurrentAssignmentBySession = new Map<string, any>();

    (dryingEvents ?? [])
      .filter(
        (event: any) =>
          String(event?.dryer_id ?? "") === String(dryerId) &&
          String(event?.drying_session_id ?? "").trim(),
      )
      .forEach((event: any) => {
        const sessionId = String(event?.drying_session_id ?? "").trim();
        const qty = Number(event?.qty ?? 0);
        const hasOutboundUnload =
          !!event?.unload_silo_id && String(event.unload_silo_id).trim() !== "";

        if (qty <= 0 || hasOutboundUnload) return;
        // Batches that were dried and unloaded earlier are no longer in this dryer.
        if (event?.plant_batch_id && !currentPlantBatchIds.has(String(event.plant_batch_id)))
          return;

        const current = latestCurrentAssignmentBySession.get(sessionId);
        const eventTime = new Date(event?.created_at || 0).getTime();
        if (!current || eventTime >= new Date(current?.created_at || 0).getTime()) {
          latestCurrentAssignmentBySession.set(sessionId, event);
        }
      });

    return Array.from(latestCurrentAssignmentBySession.values());
  };

  const getAssignedPlantBatchesForDryer = (dryer: any) => {
    const dryerId = dryer?.id ? String(dryer.id) : "";
    if (!dryerId) return [];

    const currentAssignments = getCurrentSessionEventsForDryer(dryerId);

    const sessionEntries = currentAssignments
      .map((event: any) => {
        const sessionId = String(event?.drying_session_id ?? "").trim();
        const quantity = Number(event?.qty ?? 0);
        const plantBatchId = plantBatchIdBySessionId.get(sessionId) ?? null;
        const plantBatchNumber = plantBatchId
          ? (plantBatchById.get(String(plantBatchId))?.plant_batch_number ??
            plantBatchNumberBySessionId.get(sessionId))
          : plantBatchNumberBySessionId.get(sessionId);
        const sessionMetadata = resolveSessionProcessAndVariety(sessionId);

        return {
          sessionId,
          plantBatchId,
          plantBatchNumber,
          quantity,
          process: sessionMetadata.process,
          variety: sessionMetadata.variety,
        };
      })
      .filter(
        (entry) =>
          entry.sessionId &&
          entry.plantBatchNumber !== undefined &&
          entry.plantBatchNumber !== null &&
          Number(entry.quantity ?? 0) > 0,
      );

    // Loads that came straight from intake or another machine have no drying session yet.
    return plantBatchesInDryer({
      dryerId,
      sessionEntries,
      holdings: dryerHoldingEntries as any[],
      plantBatchById,
      loaded: { process: dryer?.loading_process, variety: dryer?.loading_variety },
    });
  };

  const getAssignedPlantBatchForDryer = (dryer: any) => {
    const assignments = getAssignedPlantBatchesForDryer(dryer);
    return assignments.length > 0 ? assignments[0] : null;
  };

  const getDetailedBatchInfoForSession = (sessionId?: string | null) => {
    if (!sessionId) return null;

    const sessionEvents = (dryingEvents ?? []).filter(
      (event: any) => String(event?.drying_session_id ?? "").trim() === String(sessionId).trim(),
    );
    const issueEvents = sessionEvents.filter(
      (event: any) => String(event?.status ?? "").trim() === "issued",
    );
    const unloadedEvents = sessionEvents.filter(
      (event: any) => String(event?.status ?? "").trim() === "unloaded",
    );
    const sessionMetadata = resolveSessionProcessAndVariety(sessionId);
    const process = sessionMetadata.process;
    const variety = sessionMetadata.variety;
    const batchPlantId = plantBatchIdBySessionId.get(String(sessionId));
    const dryerHistory = batchPlantId ? (dryerRunsByPlantBatchId.get(batchPlantId) ?? []) : [];

    return {
      sessionId,
      issuedAt: issueEvents[0]?.created_at ?? sessionEvents[0]?.created_at ?? null,
      completedAt: unloadedEvents[0]?.unloaded_at ?? unloadedEvents[0]?.created_at ?? null,
      process,
      variety,
      sourceSilos: sessionEvents
        .filter((event: any) => event?.silo_selection_order != null && event?.paddy_silo_id)
        .map((event: any) => ({
          siloId: event.paddy_silo_id,
          qty: Number(event.qty || 0),
          order: event.silo_selection_order,
          siloName:
            issuePaddySilos?.find((s: any) => String(s.id) === String(event.paddy_silo_id))?.name ||
            "Unknown",
        }))
        .sort((a: any, b: any) => Number(a.order ?? 0) - Number(b.order ?? 0)),
      destinationDryers: sessionEvents
        .filter((event: any) => event?.dryer_selection_order != null && event?.dryer_id)
        .map((event: any) => ({
          dryerId: event.dryer_id,
          qty: Number(event.qty || 0),
          order: event.dryer_selection_order,
          dryerName:
            dryers?.find((d: any) => String(d.id) === String(event.dryer_id))?.name || "Unknown",
        }))
        .sort((a: any, b: any) => Number(a.order ?? 0) - Number(b.order ?? 0)),
      dryerHistory: dryerHistory.map((run: any) => ({
        ...run,
        status: run.ended_at ? "COMPLETED" : "RUNNING",
      })),
      analysisRecords: [...(savedAnalysisBySession[sessionId] ?? [])].sort(
        (a: any, b: any) =>
          new Date(a.created_at ?? 0).getTime() - new Date(b.created_at ?? 0).getTime(),
      ),
    };
  };

  const ensurePlantBatchForSession = useMutation({
    mutationFn: async (sessionId: string) => {
      const { data, error } = await supabase.rpc("ensure_plant_batch_for_session", {
        p_drying_session_id: sessionId,
      });
      if (error) throw error;
      return data;
    },
    onSuccess: async () => {
      await qc.refetchQueries({ queryKey: ["plant-batches"] });
    },
  });

  // Active unload batches mirror the database, with the full details of the batch being unloaded.
  const toUnloadBatchDisplay = (dbBatch: any) => {
    const details = getDriedBatchDetails(String(dbBatch.dried_plant_batch_id));
    const dryer = dryers?.find((d: any) => String(d.id) === String(dbBatch.dryer_id));

    const unloadDestinations = (dbBatch.active_unload_destinations || []).map((dest: any) => {
      const silo = [
        ...(paddySilos || []),
        ...(dryers || []),
        ...(godowns || []),
        ...(cookers || []),
        // Boilers and rice silos, so a boiler is never shown as an unnamed cooker.
        ...(moreUnloadPlaces as any[]),
      ].find((s: any) => String(s.id) === String(dest.target_silo_id));
      const destType = PLACE_KIND_LABELS[String(silo?.type)] ?? "Destination";
      return {
        destId: dest.target_silo_id,
        destName: silo?.name || "Unknown",
        destType,
        destKind: silo?.type ? String(silo.type) : "",
        qty: Number(dest.quantity || 0),
        lotNumber: dest.lot_number || undefined,
      };
    });

    return {
      id: dbBatch.id,
      driedBatchId: dbBatch.dried_plant_batch_id,
      driedBatchNumber: details?.batch_number ?? "—",
      drierName: dryer?.name || "Unknown",
      sourceDetails: (details?.sourceDetails ?? []).map((source: any) => ({
        plantBatchNumber: source.plantBatchNumber != null ? `PB${source.plantBatchNumber}` : "—",
        sourceQuantity: Number(source.sourceQuantity || 0),
        process: source.process,
        variety: source.variety,
      })),
      uniqueProcesses: details?.uniqueProcesses ?? [],
      uniqueVarieties: details?.uniqueVarieties ?? [],
      dryerRunHistory: details?.dryerRunHistory ?? [],
      totalQuantity: Number(dbBatch.unload_quantity || 0),
      selectedDryers: dryer
        ? [{ dryerId: dryer.id, dryerName: dryer.name, qty: Number(dbBatch.unload_quantity || 0) }]
        : [],
      unloadDestinations,
      status: "transfer_pending" as const,
      createdAt: dbBatch.created_at,
      completedAt: (dbBatch.completed_at ?? null) as string | null,
    };
  };

  useEffect(() => {
    const displayActiveBatches: typeof activeUnloadBatches = (activeUnloadBatchesDb ?? []).map(
      toUnloadBatchDisplay,
    );

    // Only replace the list when it really changed, so loading queries cannot cause a render loop.
    setActiveUnloadBatches((prev) =>
      JSON.stringify(prev) === JSON.stringify(displayActiveBatches) ? prev : displayActiveBatches,
    );
  }, [
    activeUnloadBatchesDb,
    driedPlantBatches,
    driedBatchSources,
    plantBatches,
    dryers,
    paddySilos,
    godowns,
    cookers,
    moreUnloadPlaces,
    dryerRuns,
    dryingEvents,
  ]);

  // Drying runs whose missing batch number could not be created, with the reason.
  const [batchNumberProblems, setBatchNumberProblems] = useState<Record<string, string>>({});
  const [batchNumberRetry, setBatchNumberRetry] = useState(0);
  const batchNumberInFlight = useRef<Set<string>>(new Set());
  // Start/Stop Dryer and Transfer Complete: a second tap is ignored until the first is done.
  const [dryerRunBusy, setDryerRunBusy] = useState<string[]>([]);
  const runDryerSwitch = (dryerId: string, action: () => Promise<void>) =>
    plantInFlight.run(`dryer-run:${dryerId}`, async () => {
      setDryerRunBusy((current) => [...current, dryerId]);
      try {
        await action();
      } finally {
        setDryerRunBusy((current) => current.filter((id) => id !== dryerId));
      }
    });

  useEffect(() => {
    if (!dryingEvents || dryingEvents.length === 0) return;

    const uniqueSessionIds = Array.from(
      new Set(
        dryingEvents
          .map((event: any) => event?.drying_session_id)
          .filter((sessionId: string | undefined) => Boolean(sessionId)),
      ),
    ) as string[];

    const missing = uniqueSessionIds.filter(
      (sessionId) => !plantBatchNumberBySessionId.has(String(sessionId)),
    );
    if (missing.length === 0) return;

    // Safety net: give a batch number to any drying run that has none. A failure is kept
    // and shown on the page, never swallowed.
    missing.forEach((sessionId) => {
      if (batchNumberInFlight.current.has(sessionId)) return;
      batchNumberInFlight.current.add(sessionId);
      const settle = (problem: string | null) => {
        batchNumberInFlight.current.delete(sessionId);
        setBatchNumberProblems((prev) => {
          if (problem === null) {
            if (!(sessionId in prev)) return prev;
            const next = { ...prev };
            delete next[sessionId];
            return next;
          }
          return prev[sessionId] === problem ? prev : { ...prev, [sessionId]: problem };
        });
      };
      supabase.rpc("ensure_plant_batch_for_session", { p_drying_session_id: sessionId }).then(
        ({ error }: any) => {
          if (error) return settle(error.message || "Unknown error");
          settle(null);
          void qc.invalidateQueries({ queryKey: ["plant-batches"] });
        },
        (err: any) => settle(err?.message || "Unknown error"),
      );
    });
  }, [dryingEvents, plantBatchNumberBySessionId, batchNumberRetry]);

  // Load analysis records from database
  const { data: dbAnalysisRecords } = useQuery({
    queryKey: ["analysis-records"],
    queryFn: async () =>
      loadedRows(
        await supabase
          .from("analysis_records")
          .select("*")
          .order("created_at", { ascending: false }),
      ),
  });

  // Sync database analysis records into local state
  useEffect(() => {
    if (!dbAnalysisRecords || dbAnalysisRecords.length === 0) return;

    const groupedBySession: Record<string, AnalysisRecord[]> = {};
    const groupedByDriedBatchId: Record<string, AnalysisRecord[]> = {};
    const groupedByPlantBatchId: Record<string, AnalysisRecord[]> = {};

    (dbAnalysisRecords as any[]).forEach((record) => {
      const normalizedRecord: AnalysisRecord = {
        id: record.id,
        drying_session_id: record.drying_session_id ?? null,
        dried_plant_batch_id: record.dried_plant_batch_id ?? null,
        plant_batch_id: record.plant_batch_id ?? null,
        stage: record.stage,
        broken: record.broken,
        rice: record.rice,
        discolour_grain: record.discolour_grain ?? record.discolourGrain ?? null,
        remaining: record.remaining,
        moisture: record.moisture,
        created_at: record.created_at,
      };

      if (record.drying_session_id) {
        if (!groupedBySession[record.drying_session_id]) {
          groupedBySession[record.drying_session_id] = [];
        }
        groupedBySession[record.drying_session_id].push(normalizedRecord);
      }

      if (record.dried_plant_batch_id) {
        if (!groupedByDriedBatchId[record.dried_plant_batch_id]) {
          groupedByDriedBatchId[record.dried_plant_batch_id] = [];
        }
        groupedByDriedBatchId[record.dried_plant_batch_id].push(normalizedRecord);
      }

      if (record.plant_batch_id) {
        if (!groupedByPlantBatchId[record.plant_batch_id]) {
          groupedByPlantBatchId[record.plant_batch_id] = [];
        }
        groupedByPlantBatchId[record.plant_batch_id].push(normalizedRecord);
      }
    });

    setSavedAnalysisBySession((prev) => ({
      ...prev,
      ...groupedBySession,
    }));
    setSavedAnalysisByDriedBatchId((prev) => ({
      ...prev,
      ...groupedByDriedBatchId,
    }));
    setSavedAnalysisByPlantBatchId((prev) => ({
      ...prev,
      ...groupedByPlantBatchId,
    }));
  }, [dbAnalysisRecords]);

  const dryingLifecycleBatches = useMemo(() => {
    const grouped = new Map<string, any>();

    (dryingEvents ?? [])
      .filter((event: any) => event.status === "unloaded" && event.drying_session_id)
      .forEach((event: any) => {
        const sessionId = event.drying_session_id;
        if (!grouped.has(sessionId)) {
          grouped.set(sessionId, {
            sessionId,
            events: [],
            createdAt: event.created_at,
            dryRunStatus: event.dry_run_status,
            dryRunStartedAt: event.dry_run_started_at,
            dryRunCompletedAt: event.dry_run_completed_at,
          });
        }

        const batch = grouped.get(sessionId);
        batch.events.push(event);
        batch.createdAt = batch.createdAt || event.created_at;
        batch.dryRunStatus = event.dry_run_status ?? batch.dryRunStatus;
        batch.dryRunStartedAt = event.dry_run_started_at ?? batch.dryRunStartedAt;
        batch.dryRunCompletedAt = event.dry_run_completed_at ?? batch.dryRunCompletedAt;
      });

    return Array.from(grouped.values()).sort((a: any, b: any) => {
      const aTime = new Date(a.createdAt || 0).getTime();
      const bTime = new Date(b.createdAt || 0).getTime();
      return bTime - aTime;
    });
  }, [dryingEvents]);

  const holdingDryers = useMemo(
    () =>
      (dryers ?? []).filter(
        (d: any) => d.drying_status === "holding" && Number(d.quantity || 0) > 0,
      ),
    [dryers],
  );

  // Component for Plant Batch flip card in Unload workflow
  // Enhanced to display same information as DryerFlipCard
  function UnloadDryerFlipCardBody({ dryer }: { dryer: any }) {
    const dryerId = String(dryer.id);
    const [flipped, setFlipped] = useState(() => unloadDryerFlipStateStore.get(dryerId) ?? false);
    useEffect(() => {
      unloadDryerFlipStateStore.set(dryerId, flipped);
    }, [flipped, dryerId]);
    const [lastFlipTime, setLastFlipTime] = useState(0);
    const [now, setNow] = useState(Date.now());

    const handleCardSurfaceClick = (
      event: React.MouseEvent<HTMLDivElement>,
      nextState: boolean,
    ) => {
      const target = event.target as HTMLElement | null;
      if (event.defaultPrevented || !target) return;
      if (
        target.closest(
          "button, input, select, textarea, a, [role='button'], [data-no-card-flip='true']",
        ) ||
        target.closest("[data-analysis-dialog-trigger='true']")
      ) {
        return;
      }

      // Prevent rapid flipping (within 450ms of last flip)
      const now = Date.now();
      if (now - lastFlipTime < 450) {
        console.log("BLOCKED_RAPID_FLIP", { now, lastFlipTime, diff: now - lastFlipTime });
        return;
      }

      console.log("FLIP_TRIGGERED", {
        nextState,
        currentFlipped: flipped,
        targetOpposite: nextState !== flipped,
      });
      event.stopPropagation();
      setFlipped(nextState);
      setLastFlipTime(now);
    };

    // Get active/running status
    const dryerRunHistory = useMemo(
      () =>
        // Only the runs of the load the dryer holds now: a load that has not run yet shows none,
        // and neither does a dryer that has been emptied.
        (Number(dryer.quantity || 0) > 0
          ? currentLoadRuns<any>(
              (dryerRuns ?? []).filter((run: any) => String(run.dryer_id) === String(dryer.id)),
              dryer.loaded_at,
            )
          : []
        ).sort(
          (a: any, b: any) =>
            new Date(b.started_at || 0).getTime() - new Date(a.started_at || 0).getTime(),
        ),
      [dryerRuns, dryer.id, dryer.loaded_at, dryer.quantity],
    );
    const activeRun = dryerRunHistory.find((run: any) => !run.ended_at) ?? null;
    const lastRun = dryerRunHistory.find((run: any) => run.ended_at) ?? null;
    const firstRun =
      dryerRunHistory.length > 0 ? dryerRunHistory[dryerRunHistory.length - 1] : null;
    const totalRunTimeSeconds = dryerRunHistory.reduce((total: number, run: any) => {
      if (run.started_at && run.ended_at) {
        const duration = Math.max(
          0,
          Math.floor(
            (new Date(run.ended_at).getTime() - new Date(run.started_at).getTime()) / 1000,
          ),
        );
        return total + duration;
      }
      return total;
    }, 0);
    const isRunning =
      String(dryer.dryer_operating_status ?? (activeRun ? "running" : "off")).toLowerCase() ===
      "running";
    const currentStatusLabel = isRunning ? "RUNNING" : "OFF";
    const startedAt = activeRun?.started_at ?? lastRun?.started_at ?? null;
    const endedAt = activeRun ? null : (lastRun?.ended_at ?? null);

    // Find current dried batch: persist across START/OFF cycles as long as material remains
    const currentDriedBatchId = useMemo(() => {
      // First priority: active run's dried batch (dryer is RUNNING)
      if (activeRun?.dried_plant_batch_id) {
        return activeRun.dried_plant_batch_id;
      }
      // Second priority: most recent run's dried batch IF material remains (dryer is OFF but material present)
      for (const run of dryerRunHistory) {
        if (run.dried_plant_batch_id) {
          const batch = driedPlantBatches?.find(
            (b: any) => String(b.id) === String(run.dried_plant_batch_id),
          );
          if (
            batch &&
            Number(
              batch.remaining_quantity ?? batch.total_quantity - (batch.unloaded_quantity || 0),
            ) > 0
          ) {
            return run.dried_plant_batch_id;
          }
        }
      }
      return null;
    }, [activeRun, dryerRunHistory, driedPlantBatches]);
    const cardRunTimeSeconds = getCurrentDryerBatchRuntimeSeconds(
      dryerRunHistory,
      currentDriedBatchId,
      now,
    );

    // Get dried batch details: persist across START/OFF cycles as long as material remains
    const driedBatchInfo = useMemo(() => {
      if (!currentDriedBatchId) return null;
      return getDriedBatchDetails(currentDriedBatchId);
    }, [
      currentDriedBatchId,
      driedPlantBatches,
      driedBatchSourcesByBatchId,
      plantBatchById,
      dryingEvents,
    ]);

    const batches = useMemo(() => {
      if (!driedBatchInfo) {
        return getAssignedPlantBatchesForDryer(dryer);
      }
      return driedBatchInfo.sourceDetails || [];
    }, [driedBatchInfo, dryer, dryerHoldingEntries, dryingEvents, plantBatches]);

    const openUnloadAnalysisDialog = (batchInfo: any) => {
      if (!batchInfo?.id) return;
      const resolvedStage = resolveAnalysisStage(batchInfo.id);
      setSelectedUnloadSiloDriedBatchForAnalysis({
        driedPlantBatchId: batchInfo.id,
        driedBatchNumber: batchInfo.batch_number,
        sessionId: null,
      });
      setUnloadSiloAnalysisFormData({
        stage: resolvedStage,
        broken: "",
        rice: "",
        discolour_grain: "",
        moisture: "",
      });
      setUnloadSiloAnalysisValidationError("");
      setUnloadSiloAnalysisModalOpen(true);
    };

    useEffect(() => {
      if (!isRunning) return;
      const timerId = window.setInterval(() => {
        setNow(Date.now());
      }, 1000);
      return () => window.clearInterval(timerId);
    }, [isRunning]);

    const runningSeconds = startedAt
      ? Math.max(0, Math.floor((now - new Date(startedAt).getTime()) / 1000))
      : 0;
    const lastRunDurationSeconds =
      startedAt && endedAt
        ? Math.max(
            0,
            Math.floor((new Date(endedAt).getTime() - new Date(startedAt).getTime()) / 1000),
          )
        : 0;

    const isSelected = selectedUnloadDryerIds.includes(String(dryer.id));
    const activeEvents = getCurrentSessionEventsForDryer(String(dryer.id));
    const dryerInventory = useMemo(
      () =>
        withDryerBatchHistory(
          dryer,
          buildCurrentDryerEntries(
            String(dryer.id),
            Number(dryer.quantity || 0),
            dryingEvents ?? [],
          ),
          currentDriedBatchId,
        ),
      [
        dryer.id,
        dryer.quantity,
        dryingEvents,
        dryerHoldingEntries,
        plantBatchById,
        currentDriedBatchId,
      ],
    );
    const directSessionMeta = dryer?.drying_session_id
      ? resolveSessionProcessAndVariety(String(dryer.drying_session_id))
      : { process: dryer?.loading_process ?? null, variety: dryer?.loading_variety ?? null };
    const cardProcesses = Array.from(
      new Set(
        [
          ...(driedBatchInfo?.uniqueProcesses?.length
            ? driedBatchInfo.uniqueProcesses.map((p: string) => normalizeProcess(p))
            : []),
          ...activeEvents
            .map((event: any) =>
              normalizeProcess(event.paddy_issued_for_production?.process || defaultProcessKey()),
            )
            .filter(Boolean),
          ...(directSessionMeta.process ? [normalizeProcess(directSessionMeta.process)] : []),
        ].filter(Boolean),
      ),
    ).map((p: string) => sentenceCaseProcess(p));
    const cardVarieties = Array.from(
      new Set(
        [
          ...(driedBatchInfo?.uniqueVarieties?.length ? driedBatchInfo.uniqueVarieties : []),
          ...activeEvents
            .map((event: any) => event.paddy_issued_for_production?.paddy_batches?.variety)
            .filter(Boolean),
          ...(directSessionMeta.variety ? [directSessionMeta.variety] : []),
        ].filter(Boolean),
      ),
    );

    const derivedActivityStatus = getDryerActivityDisplayStatus({
      isRunning,
      activityStatus: dryer.activity_status,
      hasActiveUnload:
        Boolean(currentDriedBatchId) &&
        activeUnloadBatches.some(
          (batch) => String(batch.driedBatchId) === String(currentDriedBatchId),
        ),
      hasCurrentBatch: Boolean(currentDriedBatchId),
      quantity: dryer.quantity,
    });

    return (
      <div className="relative h-[430px] max-sm:h-[470px] w-full [perspective:1200px]">
        <div
          className={`relative h-full w-full rounded-xl transition-transform duration-400 [transform-style:preserve-3d] ${flipped ? "[transform:rotateY(180deg)]" : ""}`}
        >
          <div
            className={`absolute inset-0 overflow-y-auto rounded-xl p-2 ${STATUS_TONE_CLASSES[getStatusTone({ activity: derivedActivityStatus.status, quantity: dryer.quantity, placeType: "dryer" })]} ${flipped ? "pointer-events-none z-0 opacity-0 invisible" : "pointer-events-auto z-10 opacity-100 visible"}`}
            style={{ backfaceVisibility: "hidden" }}
          >
            <div className="flex h-full flex-col gap-2">
              <SiloCard
                id={String(dryer.id)}
                name={dryer.name}
                type="Dryer"
                quantity={Number(dryer.quantity || 0)}
                capacity={dryer.capacity}
                processes={cardProcesses}
                varieties={cardVarieties}
                inventory={dryerInventory}
                isSelected={false}
                viewMode="graphics"
                siloGraphicType="dryer"
                embedded
                graphicHeight="h-[170px]"
                graphicWidth="w-[110px]"
                activity={derivedActivityStatus.status}
                processDoneLabel={
                  Number(dryer.quantity || 0) > 0
                    ? dryerProcessDoneById.get(String(dryer.id)) || ""
                    : ""
                }
                total_run_time_seconds={cardRunTimeSeconds}
                loadedAtProp={dryer.loaded_at}
                loading_qty_qtl={dryer.loading_qty_qtl}
                drying_qty={dryer.drying_qty}
                drying_status={dryer.drying_status}
                unloading_qty={dryer.unloading_qty}
                loading_started_at={dryer.loading_started_at}
                loaded_at={dryer.loaded_at}
                drying_started_at={dryer.drying_started_at}
                drying_completed_at={dryer.drying_completed_at}
              />

              <div className="flex-1 rounded-md border border-slate-200 bg-slate-50 p-2 text-[11px] space-y-2">
                <div className="flex items-center justify-between gap-2 text-muted-foreground">
                  <span>{t("PHYSICAL DRYER")}</span>
                  <span
                    className={`font-semibold ${isRunning ? "text-emerald-700" : "text-slate-700"}`}
                  >
                    {currentStatusLabel}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2 text-muted-foreground">
                  <span>{t("ACTIVITY")}</span>
                  <span className={`font-semibold ${derivedActivityStatus.color}`}>
                    {derivedActivityStatus.status}
                  </span>
                </div>

                {isRunning ? (
                  <div className="mt-2 space-y-1">
                    <div>
                      <span className="text-muted-foreground">{t("Started:")}</span>{" "}
                      {startedAt ? fmtDateTime(new Date(startedAt)) : "—"}
                    </div>
                    <div>
                      <span className="text-muted-foreground">{t("Running For:")}</span>{" "}
                      {startedAt ? formatDurationHHMMSS(runningSeconds) : "00:00:00"}
                    </div>
                    <div>
                      <span className="text-muted-foreground">{t("Ended:")}</span> —
                    </div>
                  </div>
                ) : (
                  <div className="mt-2 space-y-1">
                    <div>
                      <span className="text-muted-foreground">{t("First Run Started:")}</span>{" "}
                      {firstRun?.started_at ? fmtDateTime(new Date(firstRun.started_at)) : "—"}
                    </div>
                    <div>
                      <span className="text-muted-foreground">{t("Last Run Ended:")}</span>{" "}
                      {lastRun?.ended_at ? fmtDateTime(new Date(lastRun.ended_at)) : "—"}
                    </div>
                    <div>
                      <span className="text-muted-foreground">{t("Total Run Time:")}</span>{" "}
                      {dryerRunHistory.length > 0
                        ? formatDurationHHMMSS(totalRunTimeSeconds)
                        : "00:00:00"}
                    </div>
                  </div>
                )}
              </div>

              <div className="mt-auto flex gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  data-no-card-flip="true"
                  onClick={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    const dryerId = String(dryer.id);
                    setSelectedUnloadDryerIds((current) => {
                      const isCurrentlySelected = current.includes(dryerId);
                      const next = isCurrentlySelected
                        ? current.filter((id) => id !== dryerId)
                        : [...current, dryerId];

                      // When selected: set default quantity; when deselected: clear all allocations for this dryer's batches
                      if (!isCurrentlySelected) {
                        // Set default quantity to full dryer amount
                        const dryer = dryers?.find((d: any) => String(d.id) === String(dryerId));
                        if (dryer) {
                          setUnloadDryerQuantities((prev) => ({
                            ...prev,
                            [dryerId]: String(dryer.quantity || 0),
                          }));
                        }
                      } else {
                        // When deselected: clear dryer quantity
                        setUnloadDryerQuantities((prev) => {
                          const nextQuantities = { ...prev };
                          delete nextQuantities[dryerId];
                          return nextQuantities;
                        });

                        // Find all batches for this dryer and clear their allocations
                        const batchesForDryer = driedPlantBatches.filter(
                          (b: any) => String(b.dryer_id) === String(dryerId),
                        );

                        batchesForDryer.forEach((batch: any) => {
                          const batchId = batch.id;
                          // Clear destinations
                          setUnloadTargets((prev) => {
                            const next = { ...prev };
                            delete next[batchId];
                            return next;
                          });
                          // Clear destination quantities
                          setUnloadTargetQuantities((prev) => {
                            const next = { ...prev };
                            delete next[batchId];
                            return next;
                          });
                          // Clear lot numbers
                          setUnloadLotNumbers((prev) => {
                            const next = { ...prev };
                            delete next[batchId];
                            return next;
                          });
                          // Clear Godown destinations
                          setUnloadGodownDestinations((prev) => {
                            const next = { ...prev };
                            delete next[batchId];
                            return next;
                          });
                          // Clear Godown lot inputs
                          setUnloadGodownLotInput((prev) => {
                            const next = { ...prev };
                            delete next[batchId];
                            return next;
                          });
                          // Clear Godown quantity inputs
                          setUnloadGodownQtyInput((prev) => {
                            const next = { ...prev };
                            delete next[batchId];
                            return next;
                          });
                        });
                      }

                      return next;
                    });
                  }}
                  className={`thumb-bar ${isSelected ? "bg-blue-50 border-blue-200" : ""}`}
                >
                  {isSelected ? "✓ SELECTED" : "SELECT"}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="ml-auto thumb-bar"
                  data-no-card-flip="true"
                  onClick={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    setFlipped(true);
                  }}
                >
                  {t("VIEW BATCH")}
                </Button>
              </div>
            </div>
          </div>

          <div
            className={`absolute inset-0 overflow-y-auto rounded-xl border border-border bg-white p-3 ${flipped ? "pointer-events-auto z-30 opacity-100 visible" : "pointer-events-none z-0 opacity-0 invisible"}`}
            style={{ backfaceVisibility: "hidden", transform: "rotateY(180deg)" }}
          >
            <div className="flex h-full flex-col">
              {driedBatchInfo ? (
                <>
                  <div className="text-center text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                    {t("Dried Plant Batch")}
                  </div>
                  <div className="mt-2 flex-1 space-y-3 overflow-y-auto pr-1">
                    <div className="rounded border border-green-200 bg-green-50 p-2 text-green-900">
                      <div className="text-[11px] font-semibold leading-tight">
                        {t("DRIED PLANT BATCH")} {driedBatchInfo.batch_number}
                      </div>
                      <div className="mt-1 space-y-1 text-[11px]">
                        <div>
                          {t("Total Quantity:")} {ton(driedBatchInfo.total_quantity || 0)}
                        </div>
                        <div>
                          {t("Remaining:")}{" "}
                          {ton(
                            Number(
                              driedBatchInfo.remaining_quantity ??
                                Number(driedBatchInfo.total_quantity || 0) -
                                  Number(driedBatchInfo.unloaded_quantity || 0),
                            ),
                          )}
                        </div>
                        <div>
                          <span className="text-muted-foreground">{t("Process Done")}:</span>{" "}
                          <BatchProcessDone batchId={driedBatchInfo.id} />
                        </div>
                        <BatchHistory batchId={driedBatchInfo.id} showTotals={false} />
                        {driedBatchInfo.uniqueProcesses.length > 0 && (
                          <div>
                            <span className="text-muted-foreground">{t("Processes:")}</span>{" "}
                            {driedBatchInfo.uniqueProcesses
                              .map((p: string) => sentenceCaseProcess(normalizeProcess(p)))
                              .join(", ")}
                          </div>
                        )}
                        {driedBatchInfo.uniqueVarieties.length > 0 && (
                          <div>
                            <span className="text-muted-foreground">{t("Varieties:")}</span>{" "}
                            {driedBatchInfo.uniqueVarieties.join(", ")}
                          </div>
                        )}
                      </div>
                    </div>

                    {driedBatchInfo.sourceDetails && driedBatchInfo.sourceDetails.length > 0 && (
                      <div className="rounded border border-slate-200 bg-slate-50 p-2">
                        <div className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                          {t("Source Plant Batches")}
                        </div>
                        <div className="mt-2 space-y-1">
                          {driedBatchInfo.sourceDetails.map((source: any, idx: number) => (
                            <div
                              key={idx}
                              className="rounded border border-slate-300 bg-white p-1 text-[10px]"
                            >
                              <div className="font-semibold">
                                {t("PB")}
                                {source.plantBatchNumber}
                              </div>
                              <div>
                                {t("Qty:")} {ton(source.sourceQuantity || 0)}
                              </div>
                              {source.process && (
                                <div>
                                  {t("Process:")}{" "}
                                  {sentenceCaseProcess(normalizeProcess(source.process))}
                                </div>
                              )}
                              {source.variety && (
                                <div>
                                  {t("Variety:")} {source.variety}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {driedBatchInfo.dryerRunHistory &&
                      driedBatchInfo.dryerRunHistory.length > 0 && (
                        <div className="rounded border border-slate-200 bg-slate-50 p-2">
                          <div className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                            {t("Source Batch Analysis")}
                          </div>
                          <div className="mt-2 space-y-2">
                            {driedBatchInfo.sourceDetails &&
                            driedBatchInfo.sourceDetails.length > 0 ? (
                              driedBatchInfo.sourceDetails.map((source: any, srcIdx: number) => {
                                const analysisRecords = source.analysisRecords || [];
                                const beforeRecord =
                                  analysisRecords.find((r: any) => r.stage === "before") ||
                                  analysisRecords[0];

                                return (
                                  <div
                                    key={srcIdx}
                                    className="rounded border border-slate-300 bg-white p-2 text-[10px]"
                                  >
                                    <div className="font-semibold">
                                      {t("PB")}
                                      {source.plantBatchNumber} — {ton(source.sourceQuantity || 0)}
                                    </div>
                                    {beforeRecord ? (
                                      <>
                                        <div className="text-slate-600">
                                          {beforeRecord.stage === "before"
                                            ? "Before Drying"
                                            : beforeRecord.stage === "during"
                                              ? "During Drying"
                                              : "After Drying"}
                                        </div>
                                        <div className="mt-1 text-slate-700">
                                          {beforeRecord.broken != null
                                            ? `${beforeRecord.broken}% Broken`
                                            : "—"}{" "}
                                          |{" "}
                                          {beforeRecord.rice != null
                                            ? `${beforeRecord.rice}% Rice`
                                            : "—"}{" "}
                                          |{" "}
                                          {beforeRecord.discolour_grain != null
                                            ? `${beforeRecord.discolour_grain}% Discolour`
                                            : "—"}{" "}
                                          |{" "}
                                          {beforeRecord.moisture != null
                                            ? `${beforeRecord.moisture}% Moisture`
                                            : "—"}
                                        </div>
                                      </>
                                    ) : (
                                      <div className="mt-1 text-slate-500">
                                        {t("No analysis recorded")}
                                      </div>
                                    )}
                                  </div>
                                );
                              })
                            ) : (
                              <div className="text-[10px] text-muted-foreground">
                                {t("No source batches")}
                              </div>
                            )}
                          </div>
                        </div>
                      )}

                    {driedBatchInfo.dryerRunHistory &&
                      driedBatchInfo.dryerRunHistory.length > 0 && (
                        <div className="rounded border border-slate-200 bg-slate-50 p-2">
                          <div className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                            {t("Dryer Run History")}
                          </div>
                          <div className="mt-2 space-y-2">
                            {driedBatchInfo.dryerRunHistory.map((run: any, idx: number) => {
                              const runStartedAt = run.started_at ? new Date(run.started_at) : null;
                              const runEndedAt = run.ended_at ? new Date(run.ended_at) : null;
                              const isCurrentCycle = !run.ended_at;
                              const durationSeconds =
                                runStartedAt && runEndedAt
                                  ? Math.max(
                                      0,
                                      Math.floor(
                                        (runEndedAt.getTime() - runStartedAt.getTime()) / 1000,
                                      ),
                                    )
                                  : runStartedAt && isCurrentCycle
                                    ? Math.max(0, Math.floor((now - runStartedAt.getTime()) / 1000))
                                    : 0;

                              return (
                                <div
                                  key={`${run.id ?? idx}`}
                                  className="rounded border border-slate-300 bg-white p-2 text-[10px]"
                                >
                                  <div className="font-semibold">
                                    {t("Cycle")} {run.run_number ?? idx + 1}
                                  </div>
                                  <div>
                                    {t("Started:")}{" "}
                                    {run.started_at ? fmtDateTime(runStartedAt) : "—"}
                                  </div>
                                  <div>
                                    {t("Ended:")} {run.ended_at ? fmtDateTime(runEndedAt) : "—"}
                                  </div>
                                  {isCurrentCycle ? (
                                    <div>
                                      {t("Running For:")} {formatDurationHHMMSS(durationSeconds)}
                                    </div>
                                  ) : (
                                    <div>
                                      {t("Duration:")} {formatDurationHHMMSS(durationSeconds)}
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}

                    {(() => {
                      const batchAnalysis = getAnalysisRecordsForDriedBatch(driedBatchInfo.id);
                      return (
                        <div className="rounded border border-slate-200 bg-slate-50 p-2">
                          <div className="mb-2 flex items-center justify-between gap-2">
                            <div className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                              {t("Dried Plant Batch Analysis")}
                            </div>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              data-no-card-flip="true"
                              data-analysis-dialog-trigger="true"
                              data-testid="open-unload-silo-analysis"
                              className="relative z-50 pointer-events-auto"
                              onPointerDown={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                openUnloadAnalysisDialog(driedBatchInfo);
                              }}
                              onClick={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                openUnloadAnalysisDialog(driedBatchInfo);
                              }}
                            >
                              {t("+ ADD ANALYSIS")}
                            </Button>
                          </div>

                          {batchAnalysis.length > 0 || driedBatchInfo.combinedAnalysis ? (
                            <div className="overflow-x-auto">
                              <table className="w-full border-collapse text-[10px]">
                                <thead>
                                  <tr className="border-b border-slate-300">
                                    <th className="py-1 pr-2 text-left font-semibold text-slate-700">
                                      {t("Stage")}
                                    </th>
                                    <th className="py-1 pr-2 text-left font-semibold text-slate-700">
                                      {t("Broken")}
                                    </th>
                                    <th className="py-1 pr-2 text-left font-semibold text-slate-700">
                                      {t("Rice")}
                                    </th>
                                    <th className="py-1 pr-2 text-left font-semibold text-slate-700">
                                      {t("Discolour Grain")}
                                    </th>
                                    <th className="py-1 pr-2 text-left font-semibold text-slate-700">
                                      {t("Moisture")}
                                    </th>
                                    <th className="py-1 text-left font-semibold text-slate-700">
                                      {t("Recorded")}
                                    </th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {driedBatchInfo.combinedAnalysis && (
                                    <tr className="border-b border-blue-200 bg-blue-50">
                                      <td className="py-1 pr-2 font-semibold text-blue-900">
                                        {t("Combined Pre-Drying")}
                                      </td>
                                      <td className="py-1 pr-2 text-blue-900">
                                        {driedBatchInfo.combinedAnalysis.broken != null
                                          ? `${driedBatchInfo.combinedAnalysis.broken}%`
                                          : "—"}
                                      </td>
                                      <td className="py-1 pr-2 text-blue-900">
                                        {driedBatchInfo.combinedAnalysis.rice != null
                                          ? `${driedBatchInfo.combinedAnalysis.rice}%`
                                          : "—"}
                                      </td>
                                      <td className="py-1 pr-2 text-blue-900">
                                        {driedBatchInfo.combinedAnalysis.discolour_grain != null
                                          ? `${driedBatchInfo.combinedAnalysis.discolour_grain}%`
                                          : "—"}
                                      </td>
                                      <td className="py-1 pr-2 text-blue-900">
                                        {driedBatchInfo.combinedAnalysis.moisture != null
                                          ? `${driedBatchInfo.combinedAnalysis.moisture}%`
                                          : "—"}
                                      </td>
                                      <td className="py-1 text-blue-900">—</td>
                                    </tr>
                                  )}
                                  {batchAnalysis.map((record: any, idx: number) => (
                                    <tr
                                      key={`${record.id ?? idx}`}
                                      className="border-b border-slate-200"
                                    >
                                      <td className="py-1 pr-2">
                                        {record.stage === "before"
                                          ? "Before Drying"
                                          : record.stage === "during"
                                            ? "During Drying"
                                            : "After Drying"}
                                      </td>
                                      <td className="py-1 pr-2">
                                        {record.broken != null ? `${record.broken}%` : "—"}
                                      </td>
                                      <td className="py-1 pr-2">
                                        {record.rice != null ? `${record.rice}%` : "—"}
                                      </td>
                                      <td className="py-1 pr-2">
                                        {record.discolour_grain != null
                                          ? `${record.discolour_grain}%`
                                          : "—"}
                                      </td>
                                      <td className="py-1 pr-2">
                                        {record.moisture != null ? `${record.moisture}%` : "—"}
                                      </td>
                                      <td className="py-1 text-slate-500">
                                        {record.created_at
                                          ? fmtDateTime(new Date(record.created_at))
                                          : "—"}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          ) : (
                            <div className="text-[10px] text-muted-foreground">
                              {t("No analysis recorded for this batch")}
                            </div>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                </>
              ) : (
                <>
                  <div className="text-center text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                    {t("Plant Batches")}
                  </div>
                  <div className="mt-2 flex-1 space-y-2 overflow-y-auto pr-1">
                    {batches.length > 0 ? (
                      batches.map((entry: any, index: number) => {
                        const detail = entry.sessionId
                          ? getDetailedBatchInfoForSession(entry.sessionId)
                          : null;
                        const batchProcess = detail?.process ?? entry.process;
                        const batchVariety = detail?.variety ?? entry.variety;
                        return (
                          <button
                            key={`${entry.sessionId || dryer.id}-${index}`}
                            type="button"
                            className="w-full rounded border border-amber-200 bg-amber-50 p-2 text-left text-amber-900 transition hover:bg-amber-100"
                            onClick={() => {
                              const detail = entry.sessionId
                                ? getDetailedBatchInfoForSession(entry.sessionId)
                                : null;
                              setSelectedDryBatchInfo({
                                dryerName: dryer.name,
                                dryerId: dryer.id,
                                plantBatchNumber: entry.plantBatchNumber,
                                quantity: entry.quantity,
                                process: detail?.process ?? entry.process,
                                variety: detail?.variety ?? entry.variety,
                                sessionId: entry.sessionId,
                                issuedAt: detail?.issuedAt ?? null,
                                completedAt: detail?.completedAt ?? null,
                                sourceSilos: detail?.sourceSilos ?? [],
                                destinationDryers: detail?.destinationDryers ?? [],
                                analysisRecords: detail?.analysisRecords ?? [],
                                dryerHistory: detail?.dryerHistory ?? [],
                              });
                            }}
                          >
                            <div className="text-[11px] font-semibold leading-tight">
                              {entry.plantBatchNumber !== undefined &&
                              entry.plantBatchNumber !== null
                                ? `PLANT BATCH ${entry.plantBatchNumber}`
                                : "PLANT BATCH"}
                            </div>
                            <div className="mt-1 text-[11px]">
                              {t("Quantity:")} {ton(entry.quantity || 0)}
                            </div>
                            <div className="text-[11px]">
                              {t("Process:")}{" "}
                              {batchProcess
                                ? sentenceCaseProcess(normalizeProcess(batchProcess))
                                : "—"}
                            </div>
                            <div className="text-[11px]">
                              {t("Variety:")} {batchVariety || "—"}
                            </div>
                          </button>
                        );
                      })
                    ) : (
                      <div className="rounded border border-dashed border-border p-2 text-center text-[11px] text-muted-foreground">
                        {t("No plant batches")}
                      </div>
                    )}
                  </div>
                </>
              )}

              <div className="mt-3 space-y-2 rounded-md border border-slate-200 bg-slate-50 p-2 text-[11px] text-slate-700">
                <div className="font-semibold uppercase tracking-wide text-muted-foreground">
                  {t("DRYER STATUS")}
                </div>
                <div>
                  <span className="text-muted-foreground">{t("Status:")}</span> {currentStatusLabel}
                </div>
                <div>
                  <span className="text-muted-foreground">{t("Started:")}</span>{" "}
                  {startedAt ? fmtDateTime(new Date(startedAt)) : "—"}
                </div>
                <div>
                  <span className="text-muted-foreground">{t("Ended:")}</span>{" "}
                  {endedAt ? fmtDateTime(new Date(endedAt)) : "—"}
                </div>
              </div>

              <div className="mt-3 flex justify-center">
                <Button
                  className="thumb-bar"
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setFlipped(false)}
                >
                  {t("BACK TO DRYER")}
                </Button>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }
  // The card reads this page's data, so its body lives here; the card itself is created
  // once, so a refresh of the page updates it in place instead of building it again.
  const unloadDryerFlipCardBody = useRef(UnloadDryerFlipCardBody);
  unloadDryerFlipCardBody.current = UnloadDryerFlipCardBody;
  const UnloadDryerFlipCard = useMemo(
    () =>
      function UnloadDryerFlipCard(props: { dryer: any }) {
        return unloadDryerFlipCardBody.current(props);
      },
    [],
  );

  function DryerFlipCardBody({ dryer }: { dryer: any }) {
    const dryerId = String(dryer.id);

    // Read flipped state from global store, default to false
    const [flipped, setFlipped] = useState(() => {
      const stored = dryerFlipStateStore.get(dryerId);
      console.log(`[DRYER_${dryerId}] init from store:`, stored ?? false);
      return stored ?? false;
    });

    // Whenever flipped changes, persist to global store
    useEffect(() => {
      dryerFlipStateStore.set(dryerId, flipped);
      console.log(`[DRYER_${dryerId}] saved to store:`, flipped);
    }, [flipped, dryerId]);

    const [lastFlipTime, setLastFlipTime] = useState(0);
    const [now, setNow] = useState(Date.now());
    const batches = getAssignedPlantBatchesForDryer(dryer);
    const dryerRunHistory = useMemo(
      () =>
        // Only the runs of the load the dryer holds now: a load that has not run yet shows none,
        // and neither does a dryer that has been emptied.
        (Number(dryer.quantity || 0) > 0
          ? currentLoadRuns<any>(
              (dryerRuns ?? []).filter((run: any) => String(run.dryer_id) === String(dryer.id)),
              dryer.loaded_at,
            )
          : []
        ).sort(
          (a: any, b: any) =>
            new Date(b.started_at || 0).getTime() - new Date(a.started_at || 0).getTime(),
        ),
      [dryerRuns, dryer.id, dryer.loaded_at, dryer.quantity],
    );
    const activeRun = dryerRunHistory.find((run: any) => !run.ended_at) ?? null;
    const lastRun = dryerRunHistory.find((run: any) => run.ended_at) ?? null;
    // Get first run (earliest started_at time) - it's the last element in the sorted array
    const firstRun =
      dryerRunHistory.length > 0 ? dryerRunHistory[dryerRunHistory.length - 1] : null;
    // Calculate total run time by summing all completed run durations
    const totalRunTimeSeconds = dryerRunHistory.reduce((total: number, run: any) => {
      if (run.started_at && run.ended_at) {
        const duration = Math.max(
          0,
          Math.floor(
            (new Date(run.ended_at).getTime() - new Date(run.started_at).getTime()) / 1000,
          ),
        );
        return total + duration;
      }
      return total;
    }, 0);
    const isRunning =
      String(dryer.dryer_operating_status ?? (activeRun ? "running" : "off")).toLowerCase() ===
      "running";
    const currentStatusLabel = isRunning ? "RUNNING" : "OFF";
    const startedAt = activeRun?.started_at ?? lastRun?.started_at ?? null;
    const endedAt = activeRun ? null : (lastRun?.ended_at ?? null);

    const handleCardSurfaceClick = (
      event: React.MouseEvent<HTMLDivElement>,
      nextState: boolean,
    ) => {
      const target = event.target as HTMLElement | null;
      if (event.defaultPrevented || !target) return;
      if (
        target.closest(
          "button, input, select, textarea, a, [role='button'], [data-no-card-flip='true']",
        ) ||
        target.closest("[data-analysis-dialog-trigger='true']")
      ) {
        return;
      }

      // Prevent rapid flipping (within 450ms of last flip)
      const now = Date.now();
      if (now - lastFlipTime < 450) {
        console.log("BLOCKED_RAPID_FLIP", { now, lastFlipTime, diff: now - lastFlipTime });
        return;
      }

      console.log("FLIP_TRIGGERED", {
        nextState,
        currentFlipped: flipped,
        targetOpposite: nextState !== flipped,
      });
      console.log("FLIP_STACK_TRACE", new Error().stack);
      event.stopPropagation();
      setFlipped(nextState);
      setLastFlipTime(now);
    };

    const openDryAnalysisDialog = (batchInfo: any) => {
      if (!batchInfo?.id) return;
      const resolvedStage = resolveAnalysisStage(batchInfo.id);
      setSelectedDriedPlantBatchForAnalysis({
        driedPlantBatchId: batchInfo.id,
        driedBatchNumber: batchInfo.batch_number,
        sessionId: null,
      });
      setDryAnalysisFormData({
        stage: resolvedStage,
        broken: "",
        rice: "",
        discolour_grain: "",
        moisture: "",
      });
      setDryAnalysisValidationError("");
      setDryAnalysisModalOpen(true);
    };

    const closeDryAnalysisDialog = () => {
      setDryAnalysisModalOpen(false);
      setSelectedDriedPlantBatchForAnalysis(null);
      setDryAnalysisFormData({
        stage: "before",
        broken: "",
        rice: "",
        discolour_grain: "",
        moisture: "",
      });
      setDryAnalysisValidationError("");
    };

    // Get dried batch details: persist across START/OFF cycles as long as material remains
    // IMPORTANT: Dryer can be OFF and still hold a Dried Plant Batch
    // Only clear the batch when remaining_quantity = 0 (complete unload)
    const driedBatchInfo = useMemo(() => {
      let driedBatchId: string | null = null;

      // First priority: active run's dried batch (dryer is RUNNING)
      if (activeRun?.dried_plant_batch_id) {
        driedBatchId = activeRun.dried_plant_batch_id;
      } else {
        // Second priority: most recent run's dried batch IF material remains (dryer is OFF but material present)
        for (const run of dryerRunHistory) {
          if (run.dried_plant_batch_id) {
            const batch = driedPlantBatches?.find(
              (b: any) => String(b.id) === String(run.dried_plant_batch_id),
            );
            // Check if batch still has material (remaining_quantity > 0)
            if (
              batch &&
              Number(
                batch.remaining_quantity ?? batch.total_quantity - (batch.unloaded_quantity || 0),
              ) > 0
            ) {
              driedBatchId = run.dried_plant_batch_id;
              break; // Use the most recent batch with material
            }
          }
        }
      }

      // Return batch details if found, else null
      if (!driedBatchId) return null;
      return getDriedBatchDetails(driedBatchId);
    }, [
      activeRun,
      dryerRunHistory,
      driedPlantBatches,
      driedBatchSourcesByBatchId,
      plantBatchById,
      dryingEvents,
    ]);
    const cardRunTimeSeconds = getCurrentDryerBatchRuntimeSeconds(
      dryerRunHistory,
      driedBatchInfo?.id ?? null,
      now,
    );

    useEffect(() => {
      if (!isRunning) return;

      const timerId = window.setInterval(() => {
        setNow(Date.now());
      }, 1000);

      return () => window.clearInterval(timerId);
    }, [isRunning]);

    const runningSeconds = startedAt
      ? Math.max(0, Math.floor((now - new Date(startedAt).getTime()) / 1000))
      : 0;
    const lastRunDurationSeconds =
      startedAt && endedAt
        ? Math.max(
            0,
            Math.floor((new Date(endedAt).getTime() - new Date(startedAt).getTime()) / 1000),
          )
        : 0;
    const activeEvents = getCurrentSessionEventsForDryer(String(dryer.id));
    const dryerInventory = useMemo(
      () =>
        withDryerBatchHistory(
          dryer,
          buildCurrentDryerEntries(
            String(dryer.id),
            Number(dryer.quantity || 0),
            dryingEvents ?? [],
          ),
          driedBatchInfo?.id ?? null,
        ),
      [
        dryer.id,
        dryer.quantity,
        dryingEvents,
        dryerHoldingEntries,
        plantBatchById,
        driedBatchInfo?.id ?? null,
      ],
    );
    const directSessionMeta = dryer?.drying_session_id
      ? resolveSessionProcessAndVariety(String(dryer.drying_session_id))
      : { process: dryer?.loading_process ?? null, variety: dryer?.loading_variety ?? null };
    const cardProcesses = Array.from(
      new Set(
        [
          ...(driedBatchInfo?.uniqueProcesses?.length
            ? driedBatchInfo.uniqueProcesses.map((p: string) => normalizeProcess(p))
            : []),
          ...activeEvents
            .map((event: any) =>
              normalizeProcess(event.paddy_issued_for_production?.process || defaultProcessKey()),
            )
            .filter(Boolean),
          ...(directSessionMeta.process ? [normalizeProcess(directSessionMeta.process)] : []),
        ].filter(Boolean),
      ),
    ).map((p: string) => sentenceCaseProcess(p));
    const cardVarieties = Array.from(
      new Set(
        [
          ...(driedBatchInfo?.uniqueVarieties?.length ? driedBatchInfo.uniqueVarieties : []),
          ...activeEvents
            .map((event: any) => event.paddy_issued_for_production?.paddy_batches?.variety)
            .filter(Boolean),
          ...(directSessionMeta.variety ? [directSessionMeta.variety] : []),
        ].filter(Boolean),
      ),
    );

    // Calculate data-driven activity status (derived from actual state, not UI clicks)
    const driedBatchId = driedBatchInfo?.id;
    const derivedActivityStatus = getDryerActivityDisplayStatus({
      isRunning,
      activityStatus: dryer.activity_status,
      hasActiveUnload:
        Boolean(driedBatchId) &&
        activeUnloadBatches.some((batch) => String(batch.driedBatchId) === String(driedBatchId)),
      hasCurrentBatch: Boolean(driedBatchId),
      quantity: dryer.quantity,
    });

    return (
      <div className="relative h-[430px] max-sm:h-[470px] w-full [perspective:1200px]">
        <div
          className={`relative h-full w-full rounded-xl transition-transform duration-400 [transform-style:preserve-3d] ${flipped ? "[transform:rotateY(180deg)]" : ""}`}
        >
          <div
            className={`absolute inset-0 overflow-y-auto rounded-xl p-2 ${STATUS_TONE_CLASSES[getStatusTone({ activity: derivedActivityStatus.status, quantity: dryer.quantity, placeType: "dryer" })]} ${flipped ? "pointer-events-none z-0 opacity-0 invisible" : "pointer-events-auto z-10 opacity-100 visible"}`}
            style={{ backfaceVisibility: "hidden" }}
          >
            <div className="flex h-full flex-col gap-2">
              <SiloCard
                id={String(dryer.id)}
                name={dryer.name}
                type="Dryer"
                quantity={Number(dryer.quantity || 0)}
                capacity={dryer.capacity}
                processes={cardProcesses}
                varieties={cardVarieties}
                inventory={dryerInventory}
                isSelected={false}
                viewMode="graphics"
                siloGraphicType="dryer"
                embedded
                graphicHeight="h-[170px]"
                graphicWidth="w-[110px]"
                activity={derivedActivityStatus.status}
                processDoneLabel={
                  Number(dryer.quantity || 0) > 0
                    ? dryerProcessDoneById.get(String(dryer.id)) || ""
                    : ""
                }
                total_run_time_seconds={cardRunTimeSeconds}
                loadedAtProp={dryer.loaded_at}
                loading_qty_qtl={dryer.loading_qty_qtl}
                drying_qty={dryer.drying_qty}
                drying_status={dryer.drying_status}
                unloading_qty={dryer.unloading_qty}
                loading_started_at={dryer.loading_started_at}
                loaded_at={dryer.loaded_at}
                drying_started_at={dryer.drying_started_at}
                drying_completed_at={dryer.drying_completed_at}
              />

              <div className="flex-1 rounded-md border border-slate-200 bg-slate-50 p-2 text-[11px] space-y-2">
                <div className="flex items-center justify-between gap-2 text-muted-foreground">
                  <span>{t("PHYSICAL DRYER")}</span>
                  <span
                    className={`font-semibold ${isRunning ? "text-emerald-700" : "text-slate-700"}`}
                  >
                    {currentStatusLabel}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2 text-muted-foreground">
                  <span>{t("ACTIVITY")}</span>
                  <span className={`font-semibold ${derivedActivityStatus.color}`}>
                    {derivedActivityStatus.status}
                  </span>
                </div>

                {isRunning ? (
                  <div className="mt-2 space-y-1">
                    <div>
                      <span className="text-muted-foreground">{t("Started:")}</span>{" "}
                      {startedAt ? fmtDateTime(new Date(startedAt)) : "—"}
                    </div>
                    <div>
                      <span className="text-muted-foreground">{t("Running For:")}</span>{" "}
                      {startedAt ? formatDurationHHMMSS(runningSeconds) : "00:00:00"}
                    </div>
                    <div>
                      <span className="text-muted-foreground">{t("Ended:")}</span> —
                    </div>
                  </div>
                ) : (
                  <div className="mt-2 space-y-1">
                    <div>
                      <span className="text-muted-foreground">{t("First Run Started:")}</span>{" "}
                      {firstRun?.started_at ? fmtDateTime(new Date(firstRun.started_at)) : "—"}
                    </div>
                    <div>
                      <span className="text-muted-foreground">{t("Last Run Ended:")}</span>{" "}
                      {lastRun?.ended_at ? fmtDateTime(new Date(lastRun.ended_at)) : "—"}
                    </div>
                    <div>
                      <span className="text-muted-foreground">{t("Total Run Time:")}</span>{" "}
                      {dryerRunHistory.length > 0
                        ? formatDurationHHMMSS(totalRunTimeSeconds)
                        : "00:00:00"}
                    </div>
                  </div>
                )}
              </div>

              <div className="mt-auto flex gap-2">
                <Button
                  type="button"
                  size="sm"
                  className={`thumb-bar ${isRunning ? "bg-red-600 hover:bg-red-700" : "bg-green-600 hover:bg-green-700"}`}
                  variant={isRunning ? "destructive" : "default"}
                  data-no-card-flip="true"
                  disabled={dryerRunBusy.includes(String(dryer.id))}
                  onClick={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    void runDryerSwitch(String(dryer.id), async () => {
                      try {
                        const { data, error } = await supabase.rpc(
                          isRunning ? "stop_dryer_run" : "start_dryer_run",
                          isRunning
                            ? { p_dryer_id: dryer.id }
                            : { p_dryer_id: dryer.id, p_target_duration_seconds: null },
                        );
                        if (error) throw error;
                        // The run times, the batch back and the unload preview all re-read now.
                        void refreshLiveData(qc);
                        const payload = Array.isArray(data) ? data[0] : data;
                        if (payload?.run_number) {
                          toast.success(
                            t("{action} — Dry Run {run_number}", {
                              action: isRunning ? t("Dryer stopped") : t("Dryer started"),
                              run_number: payload.run_number,
                            }),
                          );
                        } else {
                          toast.success(isRunning ? t("Dryer stopped") : t("Dryer started"));
                        }
                      } catch (err) {
                        const supabaseErr = (err as any)?.error || err;
                        const message =
                          supabaseErr?.message ||
                          supabaseErr?.details ||
                          String(err) ||
                          "Failed to update dryer status";
                        const fullError = `${message}${supabaseErr?.hint ? ` (${supabaseErr.hint})` : ""}`;
                        console.error("START/STOP DRYER ERROR:", {
                          error: err,
                          supabaseError: supabaseErr,
                          fullError,
                        });
                        toast.error(fullError);
                      }
                    });
                  }}
                >
                  {isRunning ? "OFF DRYER" : "START DRYER"}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="ml-auto thumb-bar"
                  data-no-card-flip="true"
                  onClick={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    setFlipped(true);
                  }}
                >
                  {t("VIEW BATCH")}
                </Button>
              </div>
            </div>
          </div>

          <div
            className={`absolute inset-0 overflow-y-auto rounded-xl border border-border bg-white p-3 ${flipped ? "pointer-events-auto z-30 opacity-100 visible" : "pointer-events-none z-0 opacity-0 invisible"}`}
            style={{ backfaceVisibility: "hidden", transform: "rotateY(180deg)" }}
          >
            <div className="flex h-full flex-col">
              {driedBatchInfo ? (
                <>
                  <div className="text-center text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                    {t("Dried Plant Batch")}
                  </div>
                  <div className="mt-2 flex-1 space-y-3 overflow-y-auto pr-1">
                    <div className="rounded border border-green-200 bg-green-50 p-2 text-green-900">
                      <div className="text-[11px] font-semibold leading-tight">
                        {t("DRIED PLANT BATCH")} {driedBatchInfo.batch_number}
                      </div>
                      <div className="mt-1 space-y-1 text-[11px]">
                        <div>
                          {t("Total Quantity:")} {ton(driedBatchInfo.total_quantity || 0)}
                        </div>
                        <div>
                          {t("Remaining:")}{" "}
                          {ton(
                            Number(
                              driedBatchInfo.remaining_quantity ??
                                Number(driedBatchInfo.total_quantity || 0) -
                                  Number(driedBatchInfo.unloaded_quantity || 0),
                            ),
                          )}
                        </div>
                        <div>
                          <span className="text-muted-foreground">{t("Process Done")}:</span>{" "}
                          <BatchProcessDone batchId={driedBatchInfo.id} />
                        </div>
                        <BatchHistory batchId={driedBatchInfo.id} showTotals={false} />
                        {driedBatchInfo.uniqueProcesses.length > 0 && (
                          <div>
                            <span className="text-muted-foreground">{t("Processes:")}</span>{" "}
                            {driedBatchInfo.uniqueProcesses
                              .map((p: string) => sentenceCaseProcess(normalizeProcess(p)))
                              .join(", ")}
                          </div>
                        )}
                        {driedBatchInfo.uniqueVarieties.length > 0 && (
                          <div>
                            <span className="text-muted-foreground">{t("Varieties:")}</span>{" "}
                            {driedBatchInfo.uniqueVarieties.join(", ")}
                          </div>
                        )}
                      </div>
                    </div>

                    {driedBatchInfo.sourceDetails && driedBatchInfo.sourceDetails.length > 0 && (
                      <div className="rounded border border-slate-200 bg-slate-50 p-2">
                        <div className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                          {t("Source Plant Batches")}
                        </div>
                        <div className="mt-2 space-y-1">
                          {driedBatchInfo.sourceDetails.map((source: any, idx: number) => (
                            <div
                              key={idx}
                              className="rounded border border-slate-300 bg-white p-1 text-[10px]"
                            >
                              <div className="font-semibold">
                                {t("PB")}
                                {source.plantBatchNumber}
                              </div>
                              <div>
                                {t("Qty:")} {ton(source.sourceQuantity || 0)}
                              </div>
                              {source.process && (
                                <div>
                                  {t("Process:")}{" "}
                                  {sentenceCaseProcess(normalizeProcess(source.process))}
                                </div>
                              )}
                              {source.variety && (
                                <div>
                                  {t("Variety:")} {source.variety}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {driedBatchInfo.dryerRunHistory &&
                      driedBatchInfo.dryerRunHistory.length > 0 && (
                        <div className="rounded border border-slate-200 bg-slate-50 p-2">
                          <div className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                            {t("Source Batch Analysis")}
                          </div>
                          <div className="mt-2 space-y-2">
                            {driedBatchInfo.sourceDetails &&
                            driedBatchInfo.sourceDetails.length > 0 ? (
                              driedBatchInfo.sourceDetails.map((source: any, srcIdx: number) => {
                                const analysisRecords = source.analysisRecords || [];
                                const beforeRecord =
                                  analysisRecords.find((r: any) => r.stage === "before") ||
                                  analysisRecords[0];

                                return (
                                  <div
                                    key={srcIdx}
                                    className="rounded border border-slate-300 bg-white p-2 text-[10px]"
                                  >
                                    <div className="font-semibold">
                                      {t("PB")}
                                      {source.plantBatchNumber} — {ton(source.sourceQuantity || 0)}
                                    </div>
                                    {beforeRecord ? (
                                      <>
                                        <div className="text-slate-600">
                                          {beforeRecord.stage === "before"
                                            ? "Before Drying"
                                            : beforeRecord.stage === "during"
                                              ? "During Drying"
                                              : "After Drying"}
                                        </div>
                                        <div className="mt-1 text-slate-700">
                                          {beforeRecord.broken != null
                                            ? `${beforeRecord.broken}% Broken`
                                            : "—"}{" "}
                                          |{" "}
                                          {beforeRecord.rice != null
                                            ? `${beforeRecord.rice}% Rice`
                                            : "—"}{" "}
                                          |{" "}
                                          {beforeRecord.discolour_grain != null
                                            ? `${beforeRecord.discolour_grain}% Discolour`
                                            : "—"}{" "}
                                          |{" "}
                                          {beforeRecord.moisture != null
                                            ? `${beforeRecord.moisture}% Moisture`
                                            : "—"}
                                        </div>
                                      </>
                                    ) : (
                                      <div className="mt-1 text-slate-500">
                                        {t("No analysis recorded")}
                                      </div>
                                    )}
                                  </div>
                                );
                              })
                            ) : (
                              <div className="text-[10px] text-muted-foreground">
                                {t("No source batches")}
                              </div>
                            )}
                          </div>
                        </div>
                      )}

                    {driedBatchInfo.dryerRunHistory &&
                      driedBatchInfo.dryerRunHistory.length > 0 && (
                        <div className="rounded border border-slate-200 bg-slate-50 p-2">
                          <div className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                            {t("Dryer Run History")}
                          </div>
                          <div className="mt-2 space-y-2">
                            {driedBatchInfo.dryerRunHistory.map((run: any, idx: number) => {
                              const runStartedAt = run.started_at ? new Date(run.started_at) : null;
                              const runEndedAt = run.ended_at ? new Date(run.ended_at) : null;
                              const isCurrentCycle = !run.ended_at;
                              const durationSeconds =
                                runStartedAt && runEndedAt
                                  ? Math.max(
                                      0,
                                      Math.floor(
                                        (runEndedAt.getTime() - runStartedAt.getTime()) / 1000,
                                      ),
                                    )
                                  : runStartedAt && isCurrentCycle
                                    ? Math.max(0, Math.floor((now - runStartedAt.getTime()) / 1000))
                                    : 0;

                              return (
                                <div
                                  key={`${run.id ?? idx}`}
                                  className="rounded border border-slate-300 bg-white p-2 text-[10px]"
                                >
                                  <div className="font-semibold">
                                    {t("Cycle")} {run.run_number ?? idx + 1}
                                  </div>
                                  <div>
                                    {t("Started:")}{" "}
                                    {run.started_at ? fmtDateTime(runStartedAt) : "—"}
                                  </div>
                                  <div>
                                    {t("Ended:")} {run.ended_at ? fmtDateTime(runEndedAt) : "—"}
                                  </div>
                                  {isCurrentCycle ? (
                                    <div>
                                      {t("Running For:")} {formatDurationHHMMSS(durationSeconds)}
                                    </div>
                                  ) : (
                                    <div>
                                      {t("Duration:")} {formatDurationHHMMSS(durationSeconds)}
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}

                    {(() => {
                      const batchAnalysis = getAnalysisRecordsForDriedBatch(driedBatchInfo.id);
                      return (
                        <div className="rounded border border-slate-200 bg-slate-50 p-2">
                          <div className="mb-2 flex items-center justify-between gap-2">
                            <div className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                              {t("Dried Plant Batch Analysis")}
                            </div>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              data-no-card-flip="true"
                              data-analysis-dialog-trigger="true"
                              data-testid="open-dry-analysis"
                              className="relative z-50 pointer-events-auto"
                              onPointerDown={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                openDryAnalysisDialog(driedBatchInfo);
                              }}
                              onClick={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                openDryAnalysisDialog(driedBatchInfo);
                              }}
                            >
                              {t("+ ADD ANALYSIS")}
                            </Button>
                          </div>

                          {batchAnalysis.length > 0 || driedBatchInfo.combinedAnalysis ? (
                            <div className="overflow-x-auto">
                              <table className="w-full border-collapse text-[10px]">
                                <thead>
                                  <tr className="border-b border-slate-300">
                                    <th className="py-1 pr-2 text-left font-semibold text-slate-700">
                                      {t("Stage")}
                                    </th>
                                    <th className="py-1 pr-2 text-left font-semibold text-slate-700">
                                      {t("Broken")}
                                    </th>
                                    <th className="py-1 pr-2 text-left font-semibold text-slate-700">
                                      {t("Rice")}
                                    </th>
                                    <th className="py-1 pr-2 text-left font-semibold text-slate-700">
                                      {t("Discolour Grain")}
                                    </th>
                                    <th className="py-1 pr-2 text-left font-semibold text-slate-700">
                                      {t("Moisture")}
                                    </th>
                                    <th className="py-1 text-left font-semibold text-slate-700">
                                      {t("Recorded")}
                                    </th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {driedBatchInfo.combinedAnalysis && (
                                    <tr className="border-b border-blue-200 bg-blue-50">
                                      <td className="py-1 pr-2 font-semibold text-blue-900">
                                        {t("Combined Pre-Drying")}
                                      </td>
                                      <td className="py-1 pr-2 text-blue-900">
                                        {driedBatchInfo.combinedAnalysis.broken != null
                                          ? `${driedBatchInfo.combinedAnalysis.broken}%`
                                          : "—"}
                                      </td>
                                      <td className="py-1 pr-2 text-blue-900">
                                        {driedBatchInfo.combinedAnalysis.rice != null
                                          ? `${driedBatchInfo.combinedAnalysis.rice}%`
                                          : "—"}
                                      </td>
                                      <td className="py-1 pr-2 text-blue-900">
                                        {driedBatchInfo.combinedAnalysis.discolour_grain != null
                                          ? `${driedBatchInfo.combinedAnalysis.discolour_grain}%`
                                          : "—"}
                                      </td>
                                      <td className="py-1 pr-2 text-blue-900">
                                        {driedBatchInfo.combinedAnalysis.moisture != null
                                          ? `${driedBatchInfo.combinedAnalysis.moisture}%`
                                          : "—"}
                                      </td>
                                      <td className="py-1 text-blue-900">—</td>
                                    </tr>
                                  )}
                                  {batchAnalysis.map((record: any, idx: number) => (
                                    <tr
                                      key={`${record.id ?? idx}`}
                                      className="border-b border-slate-200"
                                    >
                                      <td className="py-1 pr-2">
                                        {record.stage === "before"
                                          ? "Before Drying"
                                          : record.stage === "during"
                                            ? "During Drying"
                                            : "After Drying"}
                                      </td>
                                      <td className="py-1 pr-2">
                                        {record.broken != null ? `${record.broken}%` : "—"}
                                      </td>
                                      <td className="py-1 pr-2">
                                        {record.rice != null ? `${record.rice}%` : "—"}
                                      </td>
                                      <td className="py-1 pr-2">
                                        {record.discolour_grain != null
                                          ? `${record.discolour_grain}%`
                                          : "—"}
                                      </td>
                                      <td className="py-1 pr-2">
                                        {record.moisture != null ? `${record.moisture}%` : "—"}
                                      </td>
                                      <td className="py-1 text-slate-500">
                                        {record.created_at
                                          ? fmtDateTime(new Date(record.created_at))
                                          : "—"}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          ) : (
                            <div className="text-[10px] text-muted-foreground">
                              {t("No analysis recorded for this batch")}
                            </div>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                </>
              ) : (
                <>
                  <div className="text-center text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                    {t("Plant Batches")}
                  </div>
                  <div className="mt-2 flex-1 space-y-2 overflow-y-auto pr-1">
                    {batches.length > 0 ? (
                      batches.map((entry: any, index: number) => {
                        const detail = entry.sessionId
                          ? getDetailedBatchInfoForSession(entry.sessionId)
                          : null;
                        const batchProcess = detail?.process ?? entry.process;
                        const batchVariety = detail?.variety ?? entry.variety;
                        return (
                          <button
                            key={`${entry.sessionId || dryer.id}-${index}`}
                            type="button"
                            className="w-full rounded border border-amber-200 bg-amber-50 p-2 text-left text-amber-900 transition hover:bg-amber-100"
                            onClick={() => {
                              const detail = entry.sessionId
                                ? getDetailedBatchInfoForSession(entry.sessionId)
                                : null;
                              setSelectedDryBatchInfo({
                                dryerName: dryer.name,
                                dryerId: dryer.id,
                                plantBatchNumber: entry.plantBatchNumber,
                                quantity: entry.quantity,
                                process: detail?.process ?? entry.process,
                                variety: detail?.variety ?? entry.variety,
                                sessionId: entry.sessionId,
                                issuedAt: detail?.issuedAt ?? null,
                                completedAt: detail?.completedAt ?? null,
                                sourceSilos: detail?.sourceSilos ?? [],
                                destinationDryers: detail?.destinationDryers ?? [],
                                analysisRecords: detail?.analysisRecords ?? [],
                                dryerHistory: detail?.dryerHistory ?? [],
                              });
                            }}
                          >
                            <div className="text-[11px] font-semibold leading-tight">
                              {entry.plantBatchNumber !== undefined &&
                              entry.plantBatchNumber !== null
                                ? `PLANT BATCH ${entry.plantBatchNumber}`
                                : "PLANT BATCH"}
                            </div>
                            <div className="mt-1 text-[11px]">
                              {t("Quantity:")} {ton(entry.quantity || 0)}
                            </div>
                            <div className="text-[11px]">
                              {t("Process:")}{" "}
                              {batchProcess
                                ? sentenceCaseProcess(normalizeProcess(batchProcess))
                                : "—"}
                            </div>
                            <div className="text-[11px]">
                              {t("Variety:")} {batchVariety || "—"}
                            </div>
                          </button>
                        );
                      })
                    ) : (
                      <div className="rounded border border-dashed border-border p-2 text-center text-[11px] text-muted-foreground">
                        {t("No plant batches")}
                      </div>
                    )}
                  </div>
                </>
              )}

              <div className="mt-3 space-y-2 rounded-md border border-slate-200 bg-slate-50 p-2 text-[11px] text-slate-700">
                <div className="font-semibold uppercase tracking-wide text-muted-foreground">
                  {t("DRYER RUN STATUS")}
                </div>
                <div>
                  <span className="text-muted-foreground">{t("Status:")}</span> {currentStatusLabel}
                </div>
                <div>
                  <span className="text-muted-foreground">{t("Started:")}</span>{" "}
                  {startedAt ? fmtDateTime(new Date(startedAt)) : "—"}
                </div>
                <div>
                  <span className="text-muted-foreground">{t("Ended:")}</span>{" "}
                  {endedAt ? fmtDateTime(new Date(endedAt)) : "—"}
                </div>
              </div>

              <div className="mt-3 flex justify-center">
                <Button
                  className="thumb-bar"
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setFlipped(false)}
                >
                  {t("BACK TO DRYER")}
                </Button>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }
  // The card reads this page's data, so its body lives here; the card itself is created
  // once, so a refresh of the page updates it in place instead of building it again.
  const dryerFlipCardBody = useRef(DryerFlipCardBody);
  dryerFlipCardBody.current = DryerFlipCardBody;
  const DryerFlipCard = useMemo(
    () =>
      function DryerFlipCard(props: { dryer: any }) {
        return dryerFlipCardBody.current(props);
      },
    [],
  );

  useEffect(() => {
    if (!holdingDryers.length) {
      setSelectedDryerId(null);
      return;
    }

    if (
      !selectedDryerId ||
      !holdingDryers.some((d: any) => String(d.id) === String(selectedDryerId))
    ) {
      setSelectedDryerId(String(holdingDryers[0].id));
    }
  }, [holdingDryers, selectedDryerId]);

  const { data: godownLotInventory } = useQuery({
    queryKey: ["godown-lot-inventory"],
    queryFn: async () => loadedRows(await supabase.from("godown_lot_inventory").select("*")),
  });

  const paddySiloNameById = useMemo(
    () => new Map((paddySilos ?? []).map((s: any) => [s.id, s.name])),
    [paddySilos],
  );
  const godownsById = useMemo(
    () => new Map((godowns ?? []).map((g: any) => [g.id, g.name])),
    [godowns],
  );
  const allUnloadDestinations = useMemo(
    () => [
      ...(paddySilos ?? []),
      ...(cookers ?? []),
      ...(godowns ?? []),
      ...(moreUnloadPlaces as any[]),
    ],
    [paddySilos, cookers, godowns, moreUnloadPlaces],
  );

  const cookerUnloadDestinations = useMemo(() => {
    const items: Array<any> = [];
    (paddySilos || []).forEach((s: any) =>
      items.push({ ...s, type: s.type === "mill_paddy_silo" ? "mill_paddy" : "paddy" }),
    );
    (dryers || []).forEach((d: any) => items.push({ ...d, type: "dryer" }));
    (godowns || []).forEach((g: any) => items.push({ ...g, type: "godown" }));
    (cookers || []).forEach((c: any) => items.push({ ...c, type: "cooker" }));
    return items;
  }, [cookers, dryers, godowns, paddySilos]);

  const cookerLoadsById = useMemo(() => {
    const map = new Map<
      string,
      {
        processes: Set<string>;
        varieties: Set<string>;
        totalQty: number;
        lastLoadedAt: string | null;
      }
    >();
    const cookerIds = new Set((cookers ?? []).map((c: any) => String(c.id)));

    (dryingEvents ?? [])
      .filter((e: any) => e.status === "unloaded" && cookerIds.has(String(e.unload_silo_id)))
      .forEach((e: any) => {
        const cookerId = String(e.unload_silo_id);
        const existing = map.get(cookerId) ?? {
          processes: new Set<string>(),
          varieties: new Set<string>(),
          totalQty: 0,
          lastLoadedAt: null,
        };
        const process = e.paddy_issued_for_production?.process
          ? normalizeProcess(e.paddy_issued_for_production.process)
          : defaultProcessKey();
        const variety = e.paddy_issued_for_production?.paddy_batches?.variety || "—";
        existing.processes.add(process);
        if (variety) existing.varieties.add(variety);
        existing.totalQty += Number(e.qty || 0);
        const eventAt = e.unloaded_at || e.created_at;
        if (
          eventAt &&
          (!existing.lastLoadedAt ||
            new Date(eventAt).getTime() > new Date(existing.lastLoadedAt).getTime())
        ) {
          existing.lastLoadedAt = eventAt;
        }
        map.set(cookerId, existing);
      });

    return map;
  }, [cookers, dryingEvents]);

  const recordDryAnalysis = useMutation({
    mutationFn: async ({
      sessionId,
      driedBatchId,
      stage,
      broken,
      rice,
      discolourGrain,
      moisture,
    }: {
      sessionId?: string | null;
      driedBatchId?: string | null;
      stage: AnalysisStage;
      broken: number | null;
      rice: number | null;
      discolourGrain: number | null;
      moisture: number | null;
    }) => {
      const sanitizedBroken = broken ?? null;
      const sanitizedRice = rice ?? null;
      const sanitizedDiscolourGrain = discolourGrain ?? null;
      const sanitizedMoisture = moisture ?? null;

      const hasAnyValue = [
        sanitizedBroken,
        sanitizedRice,
        sanitizedDiscolourGrain,
        sanitizedMoisture,
      ].some((value) => value !== null && value !== undefined && !Number.isNaN(value));

      if (hasAnyValue) {
        if (
          (sanitizedBroken !== null && (sanitizedBroken < 0 || sanitizedBroken > 100)) ||
          (sanitizedRice !== null && (sanitizedRice < 0 || sanitizedRice > 100)) ||
          (sanitizedDiscolourGrain !== null &&
            (sanitizedDiscolourGrain < 0 || sanitizedDiscolourGrain > 100)) ||
          (sanitizedMoisture !== null && (sanitizedMoisture < 0 || sanitizedMoisture > 100))
        ) {
          throw new Error(t("All entered percentage values must be between 0 and 100%"));
        }
      }

      if (!driedBatchId) {
        throw new Error(t("No dried batch selected for analysis"));
      }

      const insertPayload: Record<string, any> = {
        dried_plant_batch_id: driedBatchId,
        stage,
        broken: sanitizedBroken,
        rice: sanitizedRice,
        discolour_grain: sanitizedDiscolourGrain,
        moisture: sanitizedMoisture,
      };

      if (sessionId) {
        insertPayload.drying_session_id = sessionId;
      }

      const { data, error } = await supabase
        .from("analysis_records")
        .insert(insertPayload)
        .select("id")
        .single();

      if (error) throw error;

      const record: AnalysisRecord = {
        id:
          data?.id ??
          (typeof crypto !== "undefined" && crypto.randomUUID
            ? crypto.randomUUID()
            : `analysis-${Date.now()}`),
        drying_session_id: sessionId ?? null,
        dried_plant_batch_id: driedBatchId,
        stage,
        broken: sanitizedBroken,
        rice: sanitizedRice,
        discolour_grain: sanitizedDiscolourGrain,
        remaining: null,
        moisture: sanitizedMoisture,
        created_at: new Date().toISOString(),
      };

      if (sessionId) persistAnalysisForSession(sessionId, record);
      persistAnalysisForDriedBatch(driedBatchId, record);
      return record;
    },
    onSuccess: (_, { sessionId, driedBatchId }) => {
      toast.success(t("Analysis saved"));
      closeDryAnalysisDialog();
      closeUnloadSiloAnalysisDialog();
      qc.invalidateQueries({ queryKey: ["analysis-records"], refetchType: "all" });
      qc.invalidateQueries({ queryKey: ["dried-plant-batches"], refetchType: "all" });
      qc.invalidateQueries({ queryKey: ["dried-batch-sources"], refetchType: "all" });
      qc.invalidateQueries({ queryKey: ["drying-events"], refetchType: "all" });
      qc.invalidateQueries({ queryKey: ["transfer-phase-batches"], refetchType: "all" });
      qc.invalidateQueries({ queryKey: ["drying-phase-batches"], refetchType: "all" });
      qc.invalidateQueries({ queryKey: ["completed-drying-batches"], refetchType: "all" });

      if (sessionId) {
        const latest = getLatestAnalysisForSession(sessionId);
        if (latest) qc.setQueryData(["drying-analysis", sessionId], latest);
      }
      if (driedBatchId) {
        const latestDriedBatchRecords = getAnalysisRecordsForDriedBatch(driedBatchId);
        if (latestDriedBatchRecords.length > 0) {
          qc.setQueryData(
            ["drying-analysis", driedBatchId],
            latestDriedBatchRecords[latestDriedBatchRecords.length - 1],
          );
        }
      }
    },
    onError: (e: any) => {
      toast.error(e.message || t("Failed to save analysis"));
    },
  });

  const recordAnalysis = useMutation({
    mutationFn: async ({
      sessionId,
      driedBatchId,
    }: {
      sessionId?: string | null;
      driedBatchId?: string | null;
    }) => {
      const broken = analysisFormData.broken === "" ? null : Number(analysisFormData.broken);
      const rice = analysisFormData.rice === "" ? null : Number(analysisFormData.rice);
      const discolourGrain =
        analysisFormData.discolour_grain === "" ? null : Number(analysisFormData.discolour_grain);
      const moisture = analysisFormData.moisture === "" ? null : Number(analysisFormData.moisture);

      const hasAnyValue = [broken, rice, discolourGrain, moisture].some(
        (value) => value !== null && value !== undefined && !Number.isNaN(value),
      );

      if (hasAnyValue) {
        if (
          (broken !== null && (broken < 0 || broken > 100)) ||
          (rice !== null && (rice < 0 || rice > 100)) ||
          (discolourGrain !== null && (discolourGrain < 0 || discolourGrain > 100)) ||
          (moisture !== null && (moisture < 0 || moisture > 100))
        ) {
          throw new Error(t("All entered percentage values must be between 0 and 100%"));
        }
      }

      let insertedId: string | null = null;
      let record: AnalysisRecord;

      if (driedBatchId) {
        const { data, error } = await supabase
          .from("analysis_records")
          .insert({
            drying_session_id: sessionId ?? null,
            dried_plant_batch_id: driedBatchId,
            stage: analysisFormData.stage,
            broken,
            rice,
            discolour_grain: discolourGrain,
            moisture,
          })
          .select("id")
          .single();

        if (error) throw error;
        insertedId = data?.id ?? null;
        record = {
          id:
            insertedId ||
            (typeof crypto !== "undefined" && crypto.randomUUID
              ? crypto.randomUUID()
              : `analysis-${Date.now()}`),
          drying_session_id: sessionId ?? null,
          dried_plant_batch_id: driedBatchId,
          stage: analysisFormData.stage,
          broken,
          rice,
          discolour_grain: discolourGrain,
          remaining: null,
          moisture,
          created_at: new Date().toISOString(),
        };

        if (sessionId) persistAnalysisForSession(sessionId, record);
        persistAnalysisForDriedBatch(driedBatchId, record);
        return record;
      }

      if (!sessionId) {
        throw new Error(t("No batch context available for analysis"));
      }

      const { data, error } = await supabase.rpc("record_batch_analysis", {
        p_drying_session_id: sessionId,
        p_stage: analysisFormData.stage,
        p_broken: broken,
        p_rice: rice,
        p_discolour_grain: discolourGrain,
        p_moisture: moisture,
      });

      if (error) throw error;

      insertedId = data || null;
      record = {
        id:
          insertedId ||
          (typeof crypto !== "undefined" && crypto.randomUUID
            ? crypto.randomUUID()
            : `analysis-${Date.now()}`),
        drying_session_id: sessionId,
        stage: analysisFormData.stage,
        broken,
        rice,
        discolour_grain: discolourGrain,
        remaining: null,
        moisture,
        created_at: new Date().toISOString(),
      };

      persistAnalysisForSession(sessionId, record);
      return record;
    },
    onSuccess: (_, { sessionId, driedBatchId }) => {
      toast.success(t("Analysis saved"));
      setIssueAnalysisModalOpen(false);
      setSelectedBatchForAnalysis(null);
      setAnalysisFormData({
        stage: "before",
        broken: "",
        rice: "",
        discolour_grain: "",
        moisture: "",
      });
      setAnalysisValidationError("");
      qc.invalidateQueries({ queryKey: ["analysis-records"], refetchType: "all" });
      qc.invalidateQueries({ queryKey: ["drying-events"], refetchType: "all" });
      qc.invalidateQueries({ queryKey: ["transfer-phase-batches"], refetchType: "all" });
      qc.invalidateQueries({ queryKey: ["drying-phase-batches"], refetchType: "all" });
      qc.invalidateQueries({ queryKey: ["completed-drying-batches"], refetchType: "all" });

      if (sessionId) {
        const latest = getLatestAnalysisForSession(sessionId);
        if (latest) {
          qc.setQueryData(["drying-analysis", sessionId], latest);
        }
      }
      if (driedBatchId) {
        const latestDriedBatchRecords = getAnalysisRecordsForDriedBatch(driedBatchId);
        if (latestDriedBatchRecords.length > 0) {
          qc.setQueryData(
            ["drying-analysis", driedBatchId],
            latestDriedBatchRecords[latestDriedBatchRecords.length - 1],
          );
        }
      }
    },
    onError: (e: any) => {
      toast.error(e.message || t("Failed to save analysis"));
    },
  });

  const startDryingRun = useMutation({
    mutationFn: async (sessionId: string) => {
      const { error } = await supabase.rpc("start_drying_run", {
        p_session_id: sessionId,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(t("Drying run started"));
      qc.invalidateQueries({ queryKey: ["drying-events"], refetchType: "all" });
      qc.invalidateQueries({ queryKey: ["storage-dryers"], refetchType: "all" });
    },
    onError: (e: any) => {
      toast.error(e.message || t("Failed to start drying run"));
    },
  });

  // Dried paddy unloaded into a godown names its product, lot and variety.
  const godownArrivals = useGodownArrivals();
  const dryerGodownEntry = (batchId: string, dest: any, quantity?: number): GodownArrivalEntry => {
    const dried: any = (driedPlantBatches ?? []).find(
      (row: any) => String(row.id) === String(batchId),
    );
    const details: any = getDriedBatchDetails(batchId);
    return {
      key: `dryer|${batchId}|${dest?.id}`,
      godown: { id: String(dest?.id), name: String(dest?.name || "Godown") },
      product: "paddy",
      variety: dried?.variety || details?.sourceDetails?.[0]?.variety,
      ...(quantity === undefined ? {} : { quantity }),
    };
  };

  // Mutation: Start unload workflow (creates active batch)
  const startUnloadBatch = useMutation({
    // Every selected dryer batch and the godown details go to the database in one step:
    // all of it is saved, or none of it.
    mutationFn: async ({
      batches,
      godownPlans,
    }: {
      batches: any[];
      godownPlans: GodownPlanRow[];
    }) => {
      const { data, error } = await supabase.rpc("start_dryer_unloads", {
        p_batches: batches.map((item: any) => ({
          dried_batch_id: item.driedBatchId,
          unload_quantity: item.unloadQuantity,
          allocations: item.allocations.map((a: any) => ({
            target_silo_id: a.targetSilo,
            quantity: a.qty,
            lot_number: a.lotNumber || null,
          })),
        })),
        p_godown_plans: godownPlans.length ? godownPlans : null,
      });
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      toast.success(t("Unload batch created and ready for transfer"));
      qc.invalidateQueries({ queryKey: ["active-unload-batches"] });
      qc.invalidateQueries({ queryKey: ["dried-plant-batches"] });
      qc.invalidateQueries({ queryKey: ["storage-places"] });
      qc.invalidateQueries({ queryKey: ["storage-dryers"] });
      qc.invalidateQueries({ queryKey: ["storage-paddy-silos"] });
      qc.invalidateQueries({ queryKey: ["storage-godowns"] });
    },
    onError: (error: any) => {
      toast.error(error?.message || t("Failed to start unload batch"));
    },
  });

  // Mutation: Complete unload workflow (finalizes transfer)
  const completeUnloadBatch = useMutation({
    mutationFn: async ({ activeUnloadBatchId }: any) => {
      await flushTransferAdjustments();
      const { data, error } = await supabase.rpc("complete_unload_batch", {
        p_active_batch_id: activeUnloadBatchId,
      });
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      toast.success(t("Transfer completed successfully"));
      qc.invalidateQueries({ queryKey: ["active-unload-batches"] });
      qc.invalidateQueries({ queryKey: ["transferred-unload-batches"] });
      qc.invalidateQueries({ queryKey: ["dried-plant-batches"] });
      qc.invalidateQueries({ queryKey: ["storage-places"] });
      qc.invalidateQueries({ queryKey: ["storage-dryers"] });
      qc.invalidateQueries({ queryKey: ["storage-paddy-silos"] });
      qc.invalidateQueries({ queryKey: ["storage-godowns"] });
      qc.invalidateQueries({ queryKey: ["godown-lot-inventory"] });
      qc.invalidateQueries({ queryKey: ["drying-events"] });
    },
    onError: (error: any) => {
      toast.error(error?.message || t("Failed to complete unload batch"));
    },
  });

  // Mutation: Cancel an unload that was started but not yet transferred
  const cancelUnloadBatch = useMutation({
    mutationFn: async ({ activeUnloadBatchId }: any) => {
      const { error } = await supabase.rpc("cancel_unload_batch", {
        p_active_batch_id: activeUnloadBatchId,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(t("Unload cancelled"));
      qc.invalidateQueries({ queryKey: ["active-unload-batches"] });
      qc.invalidateQueries({ queryKey: ["dried-plant-batches"] });
      qc.invalidateQueries({ queryKey: ["storage-places"] });
      qc.invalidateQueries({ queryKey: ["storage-dryers"] });
      qc.invalidateQueries({ queryKey: ["storage-paddy-silos"] });
      qc.invalidateQueries({ queryKey: ["storage-godowns"] });
    },
    onError: (error: any) => {
      toast.error(error?.message || t("Failed to cancel unload"));
    },
  });

  // local form state for Issue tab
  const [selectedPaddySiloId, setSelectedPaddySiloId] = useState("");
  const [selectedUnloadDryerIds, setSelectedUnloadDryerIds] = useState<string[]>([]);
  const [dryerIssues, setDryerIssues] = useState<{ dryerId: string; qty: string }[]>([
    { dryerId: "", qty: "" },
  ]);
  type SelectedPaddySilo = {
    id: string;
    name: string;
    order: number;
    quantity: number;
    capacity?: number;
    isManual?: boolean;
  };
  type SelectedDryer = {
    id: string;
    name: string;
    order: number;
    quantity: number;
    capacity: number;
    isManual?: boolean;
  };

  const [selectedPaddySilos, setSelectedPaddySilos] = useState<SelectedPaddySilo[]>([]);
  const [selectedDryers, setSelectedDryers] = useState<SelectedDryer[]>([]);

  const toNumber = (value: any) => Number(value ?? 0);

  const getSiloCurrentFill = (siloId: string) => {
    const silo = (issuePaddySilos ?? []).find((item: any) => String(item.id) === String(siloId));
    const baseQty = toNumber(silo?.quantity);
    const activityStatus = String(silo?.activity_status ?? "")
      .trim()
      .toLowerCase();
    const queuedLoadQty = toNumber(silo?.loading_qty_qtl);
    if (activityStatus === "loading") {
      return Math.max(0, baseQty - queuedLoadQty);
    }
    return baseQty;
  };

  const getDryerCurrentFill = (dryerId: string) => {
    const dryer = (dryers ?? []).find((item: any) => String(item.id) === String(dryerId));
    return toNumber(dryer?.quantity);
  };

  const getDryerCapacity = (dryerId: string) => {
    const dryer = (dryers ?? []).find((item: any) => String(item.id) === String(dryerId));
    return toNumber(dryer?.capacity);
  };

  const normalizeAutoDryerDefaults = (nextDryers: SelectedDryer[], totalSource: number) => {
    let remainingSource = Number(totalSource || 0);
    const normalized = nextDryers.map((dryer) => {
      if (dryer.isManual) return dryer;

      const currentFill = getDryerCurrentFill(dryer.id);
      const capacity = getDryerCapacity(dryer.id);
      const availableCapacity = Math.max(0, capacity - currentFill);
      const defaultQty = Math.min(remainingSource, availableCapacity);
      remainingSource = Math.max(0, remainingSource - defaultQty);

      return {
        ...dryer,
        quantity: Number(defaultQty.toFixed(3)),
      };
    });

    let remainingAutoIndex = 0;
    return normalized.map((dryer) => {
      if (dryer.isManual) return dryer;
      if (remainingAutoIndex >= normalized.length) return dryer;
      remainingAutoIndex += 1;
      return dryer;
    });
  };

  const recalculateAutoDryerDefaults = (nextDryers: SelectedDryer[], totalSource: number) => {
    let remainingSource = Number(totalSource || 0);
    return nextDryers.map((dryer) => {
      if (dryer.isManual) return dryer;

      const currentFill = getDryerCurrentFill(dryer.id);
      const capacity = getDryerCapacity(dryer.id);
      const availableCapacity = Math.max(0, capacity - currentFill);
      const defaultQty = Math.min(remainingSource, availableCapacity);
      remainingSource = Math.max(0, remainingSource - defaultQty);

      return {
        ...dryer,
        quantity: Number(defaultQty.toFixed(3)),
      };
    });
  };

  const sourceTotal = useMemo(
    () => selectedPaddySilos.reduce((sum, silo) => sum + Number(silo.quantity || 0), 0),
    [selectedPaddySilos],
  );

  const destinationTotal = useMemo(
    () => selectedDryers.reduce((sum, dryer) => sum + Number(dryer.quantity || 0), 0),
    [selectedDryers],
  );

  const hasSourceDestinationMismatch =
    selectedPaddySilos.length > 0 &&
    selectedDryers.length > 0 &&
    Math.abs(sourceTotal - destinationTotal) > 0.0001;

  useEffect(() => {
    if (!selectedDryers.length) return;
    setSelectedDryers((current) => recalculateAutoDryerDefaults(current, sourceTotal));
  }, [sourceTotal, dryers]);

  const togglePaddySiloSelection = (silo: any) => {
    const siloId = String(silo.id);
    const activityStatus = String(silo.activity_status ?? "")
      .trim()
      .toLowerCase();
    if (activityStatus === "loading" || activityStatus === "unloading") {
      return;
    }

    setSelectedPaddySilos((current) => {
      const exists = current.some((item) => String(item.id) === siloId);
      const next = exists
        ? current.filter((item) => String(item.id) !== siloId)
        : [
            ...current,
            {
              id: siloId,
              name: silo.name,
              order: current.length + 1,
              quantity: Number(silo.quantity || 0),
              isManual: false,
            },
          ];
      setSelectedPaddySiloId(next[0]?.id ?? "");
      return next;
    });
  };

  const toggleDryerSelection = (dryer: any) => {
    setSelectedDryers((current) => {
      const dryerId = String(dryer.id);
      const exists = current.some((item) => String(item.id) === dryerId);
      if (exists) {
        return current
          .filter((item) => String(item.id) !== dryerId)
          .map((item, index) => ({ ...item, order: index + 1 }));
      }

      const next = [
        ...current,
        {
          id: dryerId,
          name: dryer.name,
          order: current.length + 1,
          quantity: 0,
          capacity: Number(dryer.capacity ?? 0),
          isManual: false,
        },
      ];
      return recalculateAutoDryerDefaults(next, sourceTotal);
    });
  };

  const updateSelectedSiloQuantity = (id: string, value: number) => {
    setSelectedPaddySilos((current) =>
      current.map((silo) =>
        String(silo.id) === String(id)
          ? { ...silo, quantity: Number(value || 0), isManual: true }
          : silo,
      ),
    );
  };

  const updateSelectedDryerQuantity = (id: string, value: number) => {
    setSelectedDryers((current) => {
      const normalizedValue = Number(value || 0);
      const currentEntry = current.find((dryer) => String(dryer.id) === String(id));
      const others = current.filter((dryer) => String(dryer.id) !== String(id));
      const manualEntry = currentEntry
        ? { ...currentEntry, quantity: normalizedValue, isManual: true }
        : null;

      if (!manualEntry) return current;
      const remainingSource = Math.max(0, sourceTotal - normalizedValue);
      const autoAllocations = recalculateAutoDryerDefaults(
        others.map((dryer) => ({ ...dryer, isManual: false })),
        remainingSource,
      );

      return [manualEntry, ...autoAllocations].map((dryer, index) => ({
        ...dryer,
        order: index + 1,
      }));
    });
  };

  const buildDestinationQtyDefaults = (
    eventQty: number,
    destinationIds: string[],
    destinationIndex: any[] = [],
  ) => {
    const nextQuantities: Record<string, string> = {};
    let remaining = Number(eventQty || 0);

    destinationIds.forEach((destinationId) => {
      const candidate = destinationIndex.find(
        (destination: any) => String(destination.id) === String(destinationId),
      );
      const capacity = candidate?.capacity != null ? Number(candidate.capacity) : null;
      const currentQty = Number(candidate?.quantity || 0);
      const availableCapacity = capacity != null ? Math.max(0, capacity - currentQty) : remaining;
      const qty = Math.min(remaining, availableCapacity);
      if (qty > 0) {
        nextQuantities[destinationId] = String(Number(qty.toFixed(3)));
        remaining = Math.max(0, remaining - qty);
      }
    });

    return nextQuantities;
  };

  // Initialize all unload-related state for unload flow
  const [unloadDryerQuantities, setUnloadDryerQuantities] = useState<Record<string, string>>({});
  const [unloadTargets, setUnloadTargets] = useState<Record<string, string[]>>({});
  const [unloadTargetQuantities, setUnloadTargetQuantities] = useState<
    Record<string, Record<string, string>>
  >({});
  const [unloadDestinationCategory, setUnloadDestinationCategory] = useState<
    Record<
      string,
      | "paddy"
      | "mill_paddy"
      | "godown_silo"
      | "dryer"
      | "cooker"
      | "boiler"
      | "rice"
      | "final_rice"
      | "godown"
    >
  >({});
  // What a rice or final rice silo holds, read only once such a destination is being looked at.
  const riceLotRecords = useRiceLotRecords(
    Object.values(unloadDestinationCategory).some(
      (category) => category === "rice" || category === "final_rice",
    ),
  );

  // State for Godown (lot-based) destinations: {batchId: [{lotNumber: string, qty: string}]}
  const [unloadGodownDestinations, setUnloadGodownDestinations] = useState<
    Record<string, Array<{ lotNumber: string; qty: string }>>
  >({});
  const [unloadGodownLotInput, setUnloadGodownLotInput] = useState<Record<string, string>>({});
  const [unloadGodownQtyInput, setUnloadGodownQtyInput] = useState<Record<string, string>>({});

  // Calculate totals for unload flow
  const unloadSourceTotal = useMemo(() => {
    // A selected dryer unloads everything it holds unless a smaller quantity is typed.
    return selectedUnloadDryerIds.reduce((sum, dryerId) => {
      const typed = unloadDryerQuantities[dryerId];
      const dryer = (dryers ?? []).find((d: any) => String(d.id) === String(dryerId));
      return sum + Number(typed ?? dryer?.quantity ?? 0);
    }, 0);
  }, [unloadDryerQuantities, selectedUnloadDryerIds, dryers]);

  const unloadDestinationTotal = useMemo(() => {
    let total = 0;
    Object.values(unloadTargetQuantities).forEach((quantitiesByDest) => {
      Object.values(quantitiesByDest).forEach((qty) => {
        total += Number(qty || 0);
      });
    });
    // Add Godown destinations to total
    Object.values(unloadGodownDestinations).forEach((godownDests) => {
      godownDests.forEach((dest) => {
        total += Number(dest.qty || 0);
      });
    });
    return total;
  }, [unloadTargetQuantities, unloadGodownDestinations]);

  const unloadHasMatch = useMemo(() => {
    return Math.abs(unloadSourceTotal - unloadDestinationTotal) < 0.0001;
  }, [unloadSourceTotal, unloadDestinationTotal]);

  // Collect all unload destinations across all batches
  const allUnloadDestinationsSelected = useMemo(() => {
    const destinationMap = new Map<string, any>();
    Object.entries(unloadTargets).forEach(([batchId, targetIds]) => {
      targetIds.forEach((targetId) => {
        if (!destinationMap.has(targetId)) {
          const dest = allUnloadDestinations.find((d: any) => String(d.id) === String(targetId));
          if (dest) {
            destinationMap.set(targetId, { ...dest, batchIds: new Set<string>() });
          }
        }
        const item = destinationMap.get(targetId);
        if (item) {
          item.batchIds.add(batchId);
        }
      });
    });
    return Array.from(destinationMap.values());
  }, [unloadTargets, allUnloadDestinations]);

  const activeSelectedPaddySiloId = selectedPaddySilos[0]?.id ?? selectedPaddySiloId;

  const selectedPaddySilo = useMemo(() => {
    if (!activeSelectedPaddySiloId) return null;
    return (
      (issuePaddySilos ?? []).find(
        (s: any) => String(s.id) === String(activeSelectedPaddySiloId),
      ) ?? null
    );
  }, [activeSelectedPaddySiloId, issuePaddySilos]);

  const visibleDryingEvents = useMemo(() => {
    if (!selectedUnloadDryerIds.length) return [];
    return (dryingEvents ?? [])
      .filter((event: any) => event.status === "unloaded")
      .filter((event: any) => selectedUnloadDryerIds.includes(String(event.dryer_id)));
  }, [dryingEvents, selectedUnloadDryerIds]);

  // GROUPING FIX: Get current Dried Plant Batch for each selected dryer
  // This replaces the individual drying_events display with one card per Dried Plant Batch
  const currentDriedBatchesByDryerId = useMemo(() => {
    const map = new Map<string, any>();

    selectedUnloadDryerIds.forEach((dryerId) => {
      const dryer = dryers?.find((d: any) => String(d.id) === String(dryerId));
      if (!dryer) return;

      // Get all drying runs for this dryer, sorted by start time descending
      const dryerRunHistory = (dryerRuns ?? [])
        .filter((run: any) => String(run.dryer_id) === String(dryerId))
        .sort(
          (a: any, b: any) =>
            new Date(b.started_at || 0).getTime() - new Date(a.started_at || 0).getTime(),
        );

      if (!dryerRunHistory.length) return;

      // Find the active run (no ended_at)
      const activeRun = dryerRunHistory.find((run: any) => !run.ended_at) ?? null;

      // Determine current dried plant batch ID (same logic as DryerFlipCard)
      let driedBatchId: string | null = null;

      if (activeRun?.dried_plant_batch_id) {
        driedBatchId = activeRun.dried_plant_batch_id;
      } else {
        // Use most recent run's batch if it still has material
        for (const run of dryerRunHistory) {
          if (run.dried_plant_batch_id) {
            const batch = driedPlantBatches?.find(
              (b: any) => String(b.id) === String(run.dried_plant_batch_id),
            );
            if (
              batch &&
              Number(
                batch.remaining_quantity ?? batch.total_quantity - (batch.unloaded_quantity || 0),
              ) > 0
            ) {
              driedBatchId = run.dried_plant_batch_id;
              break;
            }
          }
        }
      }

      // If we found a current dried batch, get its details
      if (driedBatchId) {
        const batchDetails = getDriedBatchDetails(driedBatchId);
        if (batchDetails) {
          map.set(driedBatchId, {
            driedBatchId,
            dryerId,
            dryerName: dryer.name,
            ...batchDetails,
          });
        }
      }
    });

    return map;
  }, [selectedUnloadDryerIds, dryers, dryerRuns, driedPlantBatches, getDriedBatchDetails]);

  // Get unique dried batches (one per batch ID, even if multiple dryers)
  const uniqueDriedBatches = useMemo(() => {
    return Array.from(currentDriedBatchesByDryerId.values());
  }, [currentDriedBatchesByDryerId]);

  // A heads-up when a dryer is unloaded straight into a machine that is not the next step of
  // the planned route, or after a step that ran outside its planned time. Never a block.
  const unloadRouteGuard = useUnloadRouteGuard(
    uniqueDriedBatches.flatMap((batch: any) => {
      const kinds = (unloadTargets[batch.driedBatchId] ?? []).map(
        (targetId) =>
          allUnloadDestinations.find((dest: any) => String(dest.id) === String(targetId))?.type,
      );
      const processes: unknown[] = batch.process ? [batch.process] : (batch.uniqueProcesses ?? []);
      return processes.map((process) => ({
        source: { batchId: String(batch.driedBatchId), process },
        kinds,
      }));
    }),
  );

  const dryRunCountsBySource = useMemo(() => {
    const counts = new Map<string, number>();
    (dryingEvents ?? []).forEach((event: any) => {
      if (event.status !== "unloaded") return;
      const sourceId = getDryingEventSourceId(event);
      if (!sourceId) return;
      counts.set(sourceId, (counts.get(sourceId) || 0) + 1);
    });
    return counts;
  }, [dryingEvents]);

  const selectedPaddySiloIds = useMemo(
    () => selectedPaddySilos.map((silo) => String(silo.id)),
    [selectedPaddySilos],
  );

  const selectedSiloInputBatches = useMemo(() => {
    if (!selectedPaddySiloIds.length || !issued) return [];

    const entries: any[] = [];
    selectedPaddySiloIds.forEach((siloId) => {
      const historyEntries = buildPaddyHistoryEntries(siloId, issued, dryingEvents ?? []);
      const currentEntries = historyEntries.filter(
        (entry) => entry.unloadedAt == null && entry.quantity > 0,
      );
      entries.push(
        ...currentEntries.map((current) => ({
          siloId,
          key: `${siloId}||${current.sourceLabel}||${current.processStage}||${current.lotNumber}||${current.variety}`,
          issueBatchName: current.sourceLabel,
          process: sentenceCaseProcess(current.processStage),
          lot: current.lotNumber,
          variety: current.variety,
          remainingQty: current.quantity,
          paddyIssuedForProductionId: current.sourceItem?.id ?? null,
          dryRunCount: dryRunCountsBySource.get(current.sourceLabel) || 0,
          unloadEvents: (current.movementHistory ?? [])
            .filter((event) =>
              String(event.label || "")
                .toLowerCase()
                .includes("drain"),
            )
            .map((event) => ({
              qty: Number(event.qty || 0),
              at: event.createdAt || null,
              label: String(event.label || ""),
            })),
        })),
      );
    });

    return entries.map((entry) => {
      const totalUnloadedQty = entry.unloadEvents.reduce(
        (sum: number, event: any) => sum + Number(event.qty || 0),
        0,
      );
      const lastUnloadEvent = [...entry.unloadEvents]
        .filter((event) => event.at)
        .sort((a, b) => new Date(String(b.at)).getTime() - new Date(String(a.at)).getTime())[0];

      return {
        ...entry,
        totalUnloadedQty,
        lastUnloadAt: lastUnloadEvent?.at ?? null,
      };
    });
  }, [issued, selectedPaddySiloIds, dryingEvents, dryRunCountsBySource]);

  // For Issue to Dryer (Issue to Production) we should show only input batches
  // i.e. paddy_issued_for_production items that have production_runs referencing the selected silo
  function formatLot(item: any) {
    const intakes = Array.isArray(item.paddy_batches?.paddy_intakes)
      ? item.paddy_batches.paddy_intakes
      : item.paddy_batches?.paddy_intakes
        ? [item.paddy_batches.paddy_intakes]
        : [];
    return intakes.find((i: any) => (i?.lot_number || "").trim())?.lot_number || "—";
  }

  const selectedInputBatches = useMemo(() => {
    if (!selectedPaddySiloIds.length || !issued) return [] as any[];

    const batchMap = new Map<string, any>();

    selectedPaddySiloIds.forEach((siloId) => {
      (issued ?? []).forEach((item: any) => {
        const runs = Array.isArray(item.production_runs) ? item.production_runs : [];
        const runsForSilo = runs.filter((r: any) => String(r.paddy_silo_id) === String(siloId));
        const usedFromRuns = runsForSilo.reduce(
          (s: number, r: any) => s + Number(r.paddy_used_qtl || 0),
          0,
        );
        const usedFromDryingEvents = (dryingEvents ?? [])
          .filter(
            (event: any) =>
              String(event.paddy_silo_id) === String(siloId) &&
              String(event.paddy_issued_for_production_id) === String(item.id),
          )
          .reduce((s: number, event: any) => s + Number(event.qty || 0), 0);
        const remaining = Math.max(
          0,
          Number(item.issued_qty || 0) - usedFromRuns - usedFromDryingEvents,
        );
        if (remaining <= 0) return;

        const key = item.id;
        if (!batchMap.has(key)) {
          batchMap.set(key, {
            key,
            issueBatchName: normalizeIssueName(item.issue_name),
            process: sentenceCaseProcess(item.process || defaultProcessKey()),
            lot: formatLot(item),
            variety: item.paddy_batches?.variety || "—",
            remainingQty: 0,
            paddyIssuedForProductionId: item.id,
          });
        }

        const existing = batchMap.get(key);
        existing.remainingQty += remaining;
      });
    });

    return Array.from(batchMap.values());
  }, [issued, selectedPaddySiloIds, dryingEvents]);

  // local state for unload - remaining states
  const [unloadLotNumbers, setUnloadLotNumbers] = useState<Record<string, string>>({});
  const [unloadErrors, setUnloadErrors] = useState<Record<string, string>>({});
  const [unloadFlippedCards, setUnloadFlippedCards] = useState<Record<string, boolean>>({});
  const [activeUnloadBatches, setActiveUnloadBatches] = useState<
    Array<{
      id: string; // unique identifier for this active unload batch
      driedBatchId: string;
      driedBatchNumber: string;
      drierName: string;
      sourceDetails: any[];
      uniqueProcesses: string[];
      uniqueVarieties: string[];
      dryerRunHistory: any[];
      totalQuantity: number;
      selectedDryers: Array<{ dryerId: string; dryerName: string; qty: number }>;
      unloadDestinations: Array<{
        destId: string;
        destName: string;
        destType: string;
        destKind: string;
        qty: number;
        lotNumber?: string;
      }>;
      status: "transfer_pending"; // for future expansion
      createdAt: string;
      completedAt: string | null;
    }>
  >([]);
  const [unloadSubTab, setUnloadSubTab] = useState("select-dryer");
  const [cookerUnloadTargets, setCookerUnloadTargets] = useState<Record<string, string>>({});
  const [cookerUnloadQty, setCookerUnloadQty] = useState<Record<string, string>>({});
  const [cookerUnloadErrors, setCookerUnloadErrors] = useState<Record<string, string>>({});
  const [selectedCookerId, setSelectedCookerId] = useState<string>("");
  const [selectedCookerDestinationCategory, setSelectedCookerDestinationCategory] = useState<
    "paddy" | "mill_paddy" | "godown" | "cooker" | "dryer"
  >("cooker");

  const grouped = useMemo(() => {
    const map = new Map<string, any>();
    (issued ?? []).forEach((item: any) => {
      const issueName = normalizeIssueName(item.issue_name);
      const processLabel = normalizeProcess(item.process);
      const key = `${issueName} — ${processLabel}`.toLocaleLowerCase();
      const existing = map.get(key) ?? {
        issueName,
        process: processLabel,
        issuedQty: 0,
        usedQty: 0,
        remainingQty: 0,
        lots: new Set<string>(),
        silos: new Set<string>(),
        issuedAt: item.issued_at,
        items: [] as any[],
      };

      existing.issuedQty += Number(item.issued_qty || 0);
      // prefer authoritative used_qty on the issued record, otherwise sum runs
      const directSiloLoads = (dryingEvents ?? []).filter(
        (event: any) =>
          event.status === "issued_to_production" &&
          event.unload_silo_id &&
          String(event.paddy_issued_for_production_id ?? "") === String(item.id),
      );
      const usedFromRuns =
        (Array.isArray(item.production_runs)
          ? item.production_runs.reduce((s: number, r: any) => s + Number(r.paddy_used_qtl || 0), 0)
          : 0) + directSiloLoads.reduce((s: number, event: any) => s + Number(event.qty || 0), 0);
      const usedQty = Math.min(
        Number(item.issued_qty || 0),
        Math.max(Number(item.used_qty || 0), usedFromRuns),
      );
      existing.usedQty += usedQty;
      existing.remainingQty += Math.max(0, Number(item.issued_qty || 0) - usedQty);
      directSiloLoads.forEach((event: any) => {
        existing.silos.add(paddySiloById.get(String(event.unload_silo_id)) || "Paddy Silo");
      });
      if (!existing.issuedAt || new Date(item.issued_at || 0) > new Date(existing.issuedAt || 0)) {
        existing.issuedAt = item.issued_at;
      }
      const lotName = formatLot(item);
      if (lotName && lotName !== "—") existing.lots.add(lotName);
      // collect silo names referenced in production_runs for this issued item
      const runs = Array.isArray(item.production_runs) ? item.production_runs : [];
      runs.forEach((r: any) => {
        const siloId = r?.paddy_silo_id;
        if (siloId) {
          const siloName = paddySiloById.get(String(siloId)) || "Paddy Silo";
          (existing.silos ??= new Set()).add(siloName);
        }
      });
      existing.items.push(item);
      map.set(key, existing);
    });
    return Array.from(map.values());
  }, [issued, dryingEvents, paddySiloById]);

  const transferredUnloadBatches: typeof activeUnloadBatches = (
    transferredUnloadBatchesDb as any[]
  ).map(toUnloadBatchDisplay);

  const renderUnloadBatchList = (batches: typeof activeUnloadBatches, transferred: boolean) => {
    if (batches.length === 0) {
      return (
        <Card className="p-6 text-center text-sm text-muted-foreground">
          {transferred ? t("No transferred batches") : t("No active batches")}
        </Card>
      );
    }
    const allPlaces: any[] = [
      ...(paddySilos || []),
      ...(dryers || []),
      ...(godowns || []),
      ...(cookers || []),
    ];
    const uniqueText = (values: any[]) =>
      Array.from(new Set(values.map((value) => String(value || "").trim()).filter(Boolean)));
    return (
      <div className="space-y-4">
        {batches.map((activeBatch) => {
          const tone = transferred ? "border-green-200" : "border-blue-200";
          const fromTotal = Number(activeBatch.totalQuantity || 0);
          const toTotal = activeBatch.unloadDestinations.reduce((sum, d) => sum + d.qty, 0);
          const sourceProcesses = uniqueText(activeBatch.uniqueProcesses).map((p) =>
            sentenceCaseProcess(normalizeProcess(p)),
          );
          const sourceVarieties = uniqueText(activeBatch.uniqueVarieties);
          const destinationPlaces = activeBatch.unloadDestinations.map((dest) =>
            allPlaces.find((place: any) => String(place.id) === String(dest.destId)),
          );
          const destinationProcesses = uniqueText(
            destinationPlaces.map((place: any) => place?.loading_process),
          ).map((p) => sentenceCaseProcess(normalizeProcess(p)));
          const destinationVarieties = uniqueText(
            destinationPlaces.map((place: any) => place?.loading_variety),
          );
          return (
            <Card
              key={activeBatch.id}
              className={`${transferred ? "border-green-200 bg-green-50" : "border-blue-200 bg-blue-50"} p-4`}
            >
              <div className="space-y-3">
                <div className={`flex items-start justify-between border-b ${tone} pb-3`}>
                  <div>
                    <div className="text-lg font-semibold">
                      {t("DRIED PLANT BATCH")} {activeBatch.driedBatchNumber}
                    </div>
                    <div className="mt-1 text-xs text-muted-foreground">
                      {t("Unload to Silo")} ·{" "}
                      {transferred ? t("Transfer Completed") : t("Waiting for Transfer Complete")}
                    </div>
                    <div className="mt-1 text-xs text-muted-foreground">
                      {t("Transfer Started")}: {fmtDateTime(activeBatch.createdAt)}
                    </div>
                    {transferred && activeBatch.completedAt ? (
                      <div className="mt-1 text-xs font-medium text-green-700">
                        {t("Transfer Completed")}: {fmtDateTime(activeBatch.completedAt)}
                      </div>
                    ) : null}
                  </div>
                  <Badge variant="secondary">
                    {ton(fromTotal)} → {ton(toTotal)}{" "}
                    {Math.abs(fromTotal - toTotal) < 0.0001 ? "✓" : "✗"}
                  </Badge>
                </div>
                <div
                  className={`grid gap-3 rounded-md border ${tone} ${transferred ? "bg-green-100/70" : "bg-blue-100/70"} p-3 text-sm sm:grid-cols-2`}
                >
                  <div>
                    <div className="font-semibold text-slate-700">{t("SOURCE")}</div>
                    <div>
                      {t("Process")}: {sourceProcesses.join(" • ") || "—"}
                    </div>
                    <div>
                      {t("Variety")}: {sourceVarieties.join(" • ") || "—"}
                    </div>
                    <div>
                      {t("Process Done")}: <BatchProcessDone batchId={activeBatch.driedBatchId} />
                    </div>
                  </div>
                  <div>
                    <div className="font-semibold text-slate-700">{t("DESTINATION")}</div>
                    <div>
                      {t("Process")}: {destinationProcesses.join(" • ") || "—"}
                    </div>
                    <div>
                      {t("Variety")}: {destinationVarieties.join(" • ") || "—"}
                    </div>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3 text-sm">
                  <div>
                    <div className="mb-2 text-xs text-muted-foreground">{t("From Dryers")}</div>
                    <div className="mb-2">
                      <Badge variant="outline" className="mb-1">
                        {t("Dryer")} 1
                      </Badge>
                      <div className="font-medium">{activeBatch.drierName}</div>
                      <div className="font-medium">
                        {t("DRIED PLANT BATCH")} {activeBatch.driedBatchNumber}
                      </div>
                      {(activeBatch.sourceDetails ?? []).map((source: any, idx: number) => (
                        <div key={idx} className="text-xs text-muted-foreground">
                          {t("PLANT BATCH")} {source.plantBatchNumber} ·{" "}
                          {ton(source.sourceQuantity)}
                        </div>
                      ))}
                      <div className="text-muted-foreground">{ton(fromTotal)}</div>
                    </div>
                  </div>
                  <div>
                    <div className="mb-2 text-xs text-muted-foreground">
                      {t(
                        destinationsHeading(
                          activeBatch.unloadDestinations.map((dest) => dest.destKind),
                        ),
                      )}
                    </div>
                    {activeBatch.unloadDestinations.map((dest, idx) => (
                      <div key={idx} className="mb-2">
                        <Badge variant="outline" className="mb-1">
                          {t(dest.destType)} {idx + 1}
                        </Badge>
                        <div className="font-medium">{dest.destName}</div>
                        {dest.lotNumber ? (
                          <div className="font-medium">
                            {t("Lot:")} {dest.lotNumber}
                          </div>
                        ) : null}
                        <div className="text-muted-foreground">{ton(dest.qty)}</div>
                      </div>
                    ))}
                  </div>
                </div>
                <BatchHistory batchId={activeBatch.driedBatchId} showTotals={false} />
                <div className={`rounded border ${tone} bg-white/80 p-3 text-xs`}>
                  <div className="mb-2 text-sm font-semibold">{t("DRYING HISTORY")}</div>
                  {activeBatch.dryerRunHistory && activeBatch.dryerRunHistory.length > 0 ? (
                    <div className="space-y-2">
                      {activeBatch.dryerRunHistory.map((run: any, idx: number) => (
                        <div key={idx} className="rounded bg-slate-50 p-2">
                          <div className="font-semibold">
                            {t("Cycle")} {idx + 1}
                          </div>
                          {run.started_at && (
                            <div className="text-muted-foreground">
                              {t("Started:")} {fmtDateTime(new Date(run.started_at))}
                            </div>
                          )}
                          {run.ended_at && (
                            <div className="text-muted-foreground">
                              {t("Ended:")} {fmtDateTime(new Date(run.ended_at))}
                            </div>
                          )}
                          <div className="text-muted-foreground">
                            {t("Duration:")} {formatSeconds(run.durationSeconds)}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="text-muted-foreground">
                      {t("No dryer run history recorded yet.")}
                    </div>
                  )}
                </div>
                <ActiveTransferAdjustments
                  workflow="dryer_unload"
                  workflowId={activeBatch.id}
                  done={transferred}
                  sourceTypes={["dryer"]}
                  destinations={activeBatch.unloadDestinations.map((dest) => ({
                    id: String(dest.destId),
                    name: dest.destName,
                    quantity: dest.qty,
                    room: roomLeft(
                      allPlaces.find((place: any) => String(place.id) === String(dest.destId)),
                      transferred ? 0 : dest.qty,
                    ),
                  }))}
                />
                {!transferred && (
                  <div className="flex gap-2">
                    <Button
                      className="h-10"
                      variant="outline"
                      disabled={cancelUnloadBatch.isPending || completeUnloadBatch.isPending}
                      onClick={() =>
                        void plantInFlight.run(`unload:${activeBatch.id}`, () =>
                          cancelUnloadBatch
                            .mutateAsync({ activeUnloadBatchId: activeBatch.id })
                            .catch(() => undefined),
                        )
                      }
                    >
                      {cancelUnloadBatch.isPending ? t("Cancelling…") : t("Cancel")}
                    </Button>
                    <Button
                      className="h-10 flex-1 bg-green-600 hover:bg-green-700 thumb-bar"
                      disabled={completeUnloadBatch.isPending || cancelUnloadBatch.isPending}
                      onClick={() =>
                        void plantInFlight.run(`unload:${activeBatch.id}`, () =>
                          completeUnloadBatch
                            .mutateAsync({ activeUnloadBatchId: activeBatch.id })
                            .catch(() => undefined),
                        )
                      }
                    >
                      {completeUnloadBatch.isPending ? t("Completing…") : t("TRANSFER COMPLETE")}
                    </Button>
                  </div>
                )}
              </div>
            </Card>
          );
        })}
      </div>
    );
  };

  return (
    <div className="max-w-6xl mx-auto">
      <PageHeader
        title={t("Plant")}
        description={t("Input batches issued to production (plant view).")}
      />
      {Object.keys(batchNumberProblems).length > 0 && (
        <div
          role="alert"
          data-testid="plant-batch-number-error"
          className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
        >
          <span>
            {t(
              "Could not create the batch number for {count} drying run(s). They will show without a batch number until this works.",
              {
                count: Object.keys(batchNumberProblems).length,
              },
            )}{" "}
            {Object.values(batchNumberProblems)[0]}
          </span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setBatchNumberRetry((n) => n + 1)}
          >
            {t("Try again")}
          </Button>
        </div>
      )}

      <Tabs value={plantSection?.id ?? "view"} onValueChange={openPlantTab} className="mb-3">
        <TabsList>
          <TabsTrigger value="view">{t("View")}</TabsTrigger>
          {PLANT_SECTIONS.map((section) => (
            <TabsTrigger key={section.id} value={section.id}>
              {t(section.label)}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      <Tabs value={plantTab} onValueChange={openPlantTab}>
        {plantSection && (
          <TabsList>
            {plantSection.steps.map((step) => (
              <TabsTrigger key={step.tab} value={step.tab}>
                {t(step.label)}
              </TabsTrigger>
            ))}
          </TabsList>
        )}

        <TabsContent value="view">
          <div className="space-y-4">
            {grouped.length > 0 ? (
              grouped.map((g: any) => (
                <Card
                  key={`${g.issueName}-${g.process}`}
                  className="rounded-3xl border border-border bg-white p-4 shadow-sm"
                >
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                    <div>
                      <div className="text-sm font-semibold">{g.issueName}</div>
                      <div className="text-[10px] text-muted-foreground">
                        {t("Process:")} {g.process ? sentenceCaseProcess(g.process) : "—"}
                      </div>
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {g.issuedAt
                        ? `Issued to production manager: ${fmtDateTime(new Date(g.issuedAt))}`
                        : "—"}
                    </div>
                  </div>

                  <div className="mt-4 grid gap-3 sm:grid-cols-3">
                    <div className="rounded-2xl border border-border bg-slate-50 p-3">
                      <div className="text-[10px] uppercase tracking-wide text-muted-foreground">
                        {t("Issued")}
                      </div>
                      <div className="mt-1 font-semibold">{ton(g.issuedQty)}</div>
                    </div>
                    <div className="rounded-2xl border border-border bg-slate-50 p-3">
                      <div className="text-[10px] uppercase tracking-wide text-muted-foreground">
                        {t("Used")}
                      </div>
                      <div className="mt-1 font-semibold">{ton(g.usedQty)}</div>
                    </div>
                    <div className="rounded-2xl border border-border bg-slate-50 p-3">
                      <div className="text-[10px] uppercase tracking-wide text-muted-foreground">
                        {t("Remaining")}
                      </div>
                      <div className="mt-1 font-semibold">{ton(g.remainingQty)}</div>
                    </div>
                  </div>

                  <div className="mt-4 grid gap-3 sm:grid-cols-2">
                    <div className="rounded-2xl border border-border bg-slate-50 p-3">
                      <div className="text-[10px] uppercase tracking-wide text-muted-foreground">
                        {t("Paddy Silo")}
                      </div>
                      <div className="mt-1 font-semibold">
                        {g.silos && g.silos.size > 0 ? Array.from(g.silos).join(", ") : "—"}
                      </div>
                    </div>
                    <div className="rounded-2xl border border-border bg-slate-50 p-3">
                      <div className="text-[10px] uppercase tracking-wide text-muted-foreground">
                        {t("Lot")}
                      </div>
                      <div className="mt-1 font-semibold">
                        {g.lots && g.lots.size > 0 ? Array.from(g.lots).join(", ") : "—"}
                      </div>
                    </div>
                  </div>
                </Card>
              ))
            ) : !issuedLoaded ? null : (
              <Card className="rounded-3xl border border-border bg-white p-6 text-center text-sm text-muted-foreground">
                {t("No input batches have been issued to the production manager yet.")}
              </Card>
            )}
          </div>
        </TabsContent>

        <TabsContent value="dry">
          <div className="space-y-4">
            <div>
              <Label className="text-lg font-semibold">{t("Dryers - Holding")}</Label>
              <p className="text-sm text-muted-foreground mt-1">
                {t("Dryers with dried rice ready for unloading (holding status)")}
              </p>
            </div>

            {holdingDryers.length > 0 ? (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {holdingDryers.map((d: any) => (
                  <DryerFlipCard key={String(d.id)} dryer={d} />
                ))}
              </div>
            ) : (
              <Card className="rounded-3xl border border-border bg-white p-6 text-center text-sm text-muted-foreground">
                {t("No dryers are currently holding dried rice ready for unloading.")}
              </Card>
            )}

            {activeUnloadBatches.length > 0 ? (
              <div className="mt-6">{renderUnloadBatchList(activeUnloadBatches, false)}</div>
            ) : null}

            <DryAnalysisDialog
              open={dryAnalysisModalOpen}
              onOpenChange={(nextOpen) => {
                if (!nextOpen) closeDryAnalysisDialog();
                else setDryAnalysisModalOpen(true);
              }}
              driedPlantBatch={selectedDriedPlantBatchForAnalysis}
              isSaving={recordDryAnalysis.isPending}
              resolvedStage={resolveAnalysisStage(
                selectedDriedPlantBatchForAnalysis?.driedPlantBatchId ?? null,
              )}
              onSave={handleDryAnalysisSave}
            />
          </div>
        </TabsContent>

        <TabsContent value="issue">
          <IssueToDryerPanel />
        </TabsContent>

        <TabsContent value="unload">
          <Tabs value={unloadSubTab} onValueChange={setUnloadSubTab} className="space-y-4">
            <TabsList className="w-full justify-start">
              <TabsTrigger value="select-dryer">{t("Select Dryer")}</TabsTrigger>
              <TabsTrigger value="active-batches">
                {t("Active Batches")}
                {activeUnloadBatches.length > 0 ? ` (${activeUnloadBatches.length})` : ""}
              </TabsTrigger>
              <TabsTrigger value="transferred-batches">{t("Transferred Batches")}</TabsTrigger>
            </TabsList>
            <TabsContent value="select-dryer">
              <Card className="p-4">
                <div className="space-y-3">
                  <div>
                    <Label>{t("Dryers")}</Label>
                    <div className="mt-2 grid gap-4 grid-cols-[repeat(auto-fit,minmax(200px,1fr))]">
                      {(dryers || []).map((d: any) => (
                        <UnloadDryerFlipCard key={d.id} dryer={d} />
                      ))}
                    </div>
                  </div>

                  <div>
                    <Label>{t("Drying Batches")}</Label>
                    <div className="rounded-2xl border border-border bg-slate-50 p-4 space-y-4">
                      <div className="rounded-2xl border border-border bg-white p-4 text-sm text-muted-foreground">
                        <div className="text-xs text-muted-foreground">{t("Selected dryers")}</div>
                        <div className="mt-2 font-semibold text-base">
                          {selectedUnloadDryerIds.length > 0
                            ? selectedUnloadDryerIds
                                .map((dryerId) => dryerById.get(dryerId) || "Selected dryer")
                                .join(", ")
                            : "No dryer selected"}
                        </div>
                        {selectedUnloadDryerIds.length > 0 ? (
                          <div className="mt-1 text-sm text-muted-foreground">
                            {t("Current drying batches:")} {uniqueDriedBatches.length}
                          </div>
                        ) : (
                          <div className="mt-1 text-sm text-muted-foreground">
                            {t("Select one or more dryers above to view the current batches.")}
                          </div>
                        )}
                      </div>

                      {selectedUnloadDryerIds.length > 0 && (
                        <div className="space-y-3 rounded-2xl border border-border bg-white p-4">
                          <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                            {t("Selected Dryer Quantities")}
                          </div>
                          {selectedUnloadDryerIds.map((dryerId, index) => {
                            const dryer = dryers?.find(
                              (d: any) => String(d.id) === String(dryerId),
                            );
                            if (!dryer) return null;
                            const availableQty = Math.max(
                              0,
                              Number(dryer.quantity || 0) -
                                Number(unloadDryerQuantities[dryerId] || 0),
                            );
                            return (
                              <div
                                key={dryerId}
                                className="space-y-2 rounded-xl border border-border bg-slate-50 p-3"
                              >
                                <div className="flex items-center justify-between text-sm font-medium">
                                  <span>
                                    {index + 1}. {dryer.name}
                                  </span>
                                  <span className="text-muted-foreground">
                                    {t("Available")} {ton(Number(dryer.quantity || 0))}
                                  </span>
                                </div>
                                <QuickFillChips
                                  value={
                                    unloadDryerQuantities[dryerId] ?? Number(dryer.quantity || 0)
                                  }
                                  max={Number(dryer.quantity || 0)}
                                  fills={[
                                    {
                                      label: t("Use Full Dryer"),
                                      value: Number(dryer.quantity || 0),
                                    },
                                  ]}
                                  onChange={(next) =>
                                    setUnloadDryerQuantities((prev) => ({
                                      ...prev,
                                      [dryerId]: String(next),
                                    }))
                                  }
                                />
                                <Input
                                  type="number"
                                  step="0.001"
                                  min="0"
                                  max={Number(dryer.quantity || 0)}
                                  value={
                                    unloadDryerQuantities[dryerId] ?? Number(dryer.quantity || 0)
                                  }
                                  onChange={(event) => {
                                    setUnloadDryerQuantities((prev) => ({
                                      ...prev,
                                      [dryerId]: event.target.value,
                                    }));
                                  }}
                                  placeholder={t("Quantity")}
                                />
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {selectedUnloadDryerIds.length > 0 && uniqueDriedBatches.length === 0 ? (
                        <div className="rounded-2xl border border-border bg-white p-4 text-sm text-muted-foreground">
                          {t("No active drying batches found for the selected dryers.")}
                        </div>
                      ) : null}

                      {selectedUnloadDryerIds.length > 0 &&
                        uniqueDriedBatches.map((batch: any) => {
                          // Get current dryer from batch
                          const dryer = dryers?.find(
                            (d: any) => String(d.id) === String(batch.dryerId),
                          );

                          // State keys use dried batch ID
                          const batchId = batch.driedBatchId;
                          const targetIds = unloadTargets[batchId] || [];
                          const selectedTargets = targetIds
                            .map((targetId: string) =>
                              allUnloadDestinations.find(
                                (dest) => String(dest.id) === String(targetId),
                              ),
                            )
                            .filter(Boolean) as any[];
                          const selectedTarget = selectedTargets[0] || null;
                          const isGodownTarget = isGodownKind(selectedTarget?.type);
                          const targetQuantities = unloadTargetQuantities[batchId] || {};
                          const godownLots = isGodownTarget
                            ? (godownLotInventory ?? []).filter(
                                (lot: any) => String(lot.godown_id) === String(selectedTarget?.id),
                              )
                            : [];

                          // Current batch quantity for unloading
                          const currentBatchQty = Number(
                            batch.remaining_quantity ??
                              batch.total_quantity - (batch.unloaded_quantity || 0),
                          );

                          return (
                            <div
                              key={batchId}
                              className="rounded-2xl border border-border bg-slate-50 p-4 shadow-sm space-y-3"
                            >
                              {/* Dried Plant Batch Header */}
                              <div className="rounded-2xl border border-border bg-white p-3">
                                <div className="font-semibold text-base">
                                  {t("DRIED PLANT BATCH")}
                                </div>
                                <div className="text-sm text-muted-foreground">
                                  {t("Batch")} {batch.batch_number} • {ton(currentBatchQty)}
                                </div>
                              </div>

                              {/* Dryer and Batch Details */}
                              <div className="rounded-2xl border border-border bg-white p-4 text-sm text-muted-foreground space-y-2">
                                <div className="font-medium">{t("Dryer Details")}</div>
                                <div>
                                  {t("Dryer:")} {batch.dryerName}
                                </div>
                                <div>
                                  {t("Total Quantity:")} {ton(currentBatchQty)}
                                </div>
                                {batch.uniqueProcesses && batch.uniqueProcesses.length > 0 && (
                                  <div>
                                    {t("Process:")}{" "}
                                    {batch.uniqueProcesses
                                      .map((p: string) => sentenceCaseProcess(normalizeProcess(p)))
                                      .join(", ")}
                                  </div>
                                )}
                                {batch.uniqueVarieties && batch.uniqueVarieties.length > 0 && (
                                  <div>
                                    {t("Variety:")} {batch.uniqueVarieties.join(", ")}
                                  </div>
                                )}
                                <div>
                                  {t("Process Done")}: <BatchProcessDone batchId={batchId} />
                                </div>
                                <BatchHistory batchId={batchId} showTotals={false} />
                              </div>

                              {/* Source Plant Batches */}
                              {batch.sourceDetails && batch.sourceDetails.length > 0 && (
                                <div className="rounded-2xl border border-border bg-white p-4 text-sm text-muted-foreground space-y-2">
                                  <div className="font-medium">{t("Source Plant Batches")}</div>
                                  {batch.sourceDetails.map((source: any, idx: number) => (
                                    <div
                                      key={idx}
                                      className="border-t border-slate-200 pt-2 first:border-t-0 first:pt-0"
                                    >
                                      <div className="font-semibold text-slate-700">
                                        {source.plantBatchNumber}
                                      </div>
                                      <div>
                                        {t("Qty:")} {ton(source.sourceQuantity)}
                                      </div>
                                      {source.process && (
                                        <div>
                                          {t("Process:")}{" "}
                                          {sentenceCaseProcess(normalizeProcess(source.process))}
                                        </div>
                                      )}
                                      {source.variety && (
                                        <div>
                                          {t("Variety:")} {source.variety}
                                        </div>
                                      )}
                                    </div>
                                  ))}
                                </div>
                              )}

                              {/* Dryer Run History */}
                              {batch.dryerRunHistory && batch.dryerRunHistory.length > 0 && (
                                <div className="rounded-2xl border border-border bg-white p-4 text-sm text-muted-foreground space-y-2">
                                  <div className="font-medium">{t("Dryer Run History")}</div>
                                  {batch.dryerRunHistory.map((run: any, idx: number) => (
                                    <div
                                      key={idx}
                                      className="border-t border-slate-200 pt-2 first:border-t-0 first:pt-0"
                                    >
                                      <div className="font-semibold text-slate-700">
                                        {t("Cycle")} {idx + 1}
                                      </div>
                                      {run.started_at && (
                                        <div>
                                          {t("Started:")} {fmtDateTime(new Date(run.started_at))}
                                        </div>
                                      )}
                                      {run.ended_at && (
                                        <div>
                                          {t("Ended:")} {fmtDateTime(new Date(run.ended_at))}
                                        </div>
                                      )}
                                      <div>
                                        {t("Duration:")} {formatSeconds(run.durationSeconds)}
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              )}

                              {/* Analysis */}
                              {batch.sourceDetails &&
                                batch.sourceDetails.some(
                                  (s: any) => s.analysisRecords && s.analysisRecords.length > 0,
                                ) && (
                                  <div className="rounded-2xl border border-border bg-white p-4 text-sm text-muted-foreground space-y-2">
                                    <div className="font-medium">{t("Source Batch Analysis")}</div>
                                    <div className="overflow-x-auto">
                                      <table className="w-full border-collapse text-xs">
                                        <thead>
                                          <tr className="border-b border-slate-300">
                                            <th className="py-1 pr-2 text-left font-semibold">
                                              {t("Batch")}
                                            </th>
                                            <th className="py-1 pr-2 text-left font-semibold">
                                              {t("Stage")}
                                            </th>
                                            <th className="py-1 pr-2 text-left font-semibold">
                                              {t("Broken %")}
                                            </th>
                                            <th className="py-1 pr-2 text-left font-semibold">
                                              {t("Rice %")}
                                            </th>
                                          </tr>
                                        </thead>
                                        <tbody>
                                          {batch.sourceDetails.map((source: any, sIdx: number) =>
                                            source.analysisRecords?.map(
                                              (analysis: any, aIdx: number) => (
                                                <tr
                                                  key={`${sIdx}-${aIdx}`}
                                                  className="border-b border-slate-200"
                                                >
                                                  <td className="py-1 pr-2 text-left">
                                                    {source.plantBatchNumber}
                                                  </td>
                                                  <td className="py-1 pr-2 text-left">
                                                    {analysis.stage || "—"}
                                                  </td>
                                                  <td className="py-1 pr-2 text-left">
                                                    {analysis.broken || "—"}
                                                  </td>
                                                  <td className="py-1 pr-2 text-left">
                                                    {analysis.rice || "—"}
                                                  </td>
                                                </tr>
                                              ),
                                            ),
                                          )}
                                        </tbody>
                                      </table>
                                    </div>
                                  </div>
                                )}

                              {/* Dried Plant Batch Analysis */}
                              <div className="rounded-2xl border border-border bg-white p-4 text-sm text-muted-foreground space-y-2">
                                <div className="flex items-center justify-between">
                                  <div className="font-medium">
                                    {t("Dried Plant Batch Analysis")}
                                  </div>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    data-no-card-flip="true"
                                    data-analysis-dialog-trigger="true"
                                    data-testid="open-unload-silo-analysis"
                                    className="relative z-50 pointer-events-auto"
                                    onPointerDown={(e) => {
                                      e.preventDefault();
                                      e.stopPropagation();
                                      setSelectedUnloadSiloDriedBatchForAnalysis({
                                        driedPlantBatchId: batch.driedBatchId,
                                        driedBatchNumber: batch.batch_number,
                                        sessionId: null,
                                      });
                                      setUnloadSiloAnalysisFormData({
                                        stage: "after",
                                        broken: "",
                                        rice: "",
                                        discolour_grain: "",
                                        moisture: "",
                                      });
                                      setUnloadSiloAnalysisValidationError("");
                                      setUnloadSiloAnalysisModalOpen(true);
                                    }}
                                    onClick={(e) => {
                                      e.preventDefault();
                                      e.stopPropagation();
                                      setSelectedUnloadSiloDriedBatchForAnalysis({
                                        driedPlantBatchId: batch.driedBatchId,
                                        driedBatchNumber: batch.batch_number,
                                        sessionId: null,
                                      });
                                      setUnloadSiloAnalysisFormData({
                                        stage: "after",
                                        broken: "",
                                        rice: "",
                                        discolour_grain: "",
                                        moisture: "",
                                      });
                                      setUnloadSiloAnalysisValidationError("");
                                      setUnloadSiloAnalysisModalOpen(true);
                                    }}
                                  >
                                    {t("+ ADD ANALYSIS")}
                                  </Button>
                                </div>

                                {(() => {
                                  const driedBatchAnalysis = getAnalysisRecordsForDriedBatch(
                                    batch.driedBatchId,
                                  );
                                  return driedBatchAnalysis.length > 0 ? (
                                    <div className="overflow-x-auto">
                                      <table className="w-full border-collapse text-xs">
                                        <thead>
                                          <tr className="border-b border-slate-300">
                                            <th className="py-1 pr-2 text-left font-semibold text-slate-700">
                                              {t("Stage")}
                                            </th>
                                            <th className="py-1 pr-2 text-left font-semibold text-slate-700">
                                              {t("Broken %")}
                                            </th>
                                            <th className="py-1 pr-2 text-left font-semibold text-slate-700">
                                              {t("Rice %")}
                                            </th>
                                            <th className="py-1 pr-2 text-left font-semibold text-slate-700">
                                              {t("Discolour Grain %")}
                                            </th>
                                            <th className="py-1 pr-2 text-left font-semibold text-slate-700">
                                              {t("Moisture %")}
                                            </th>
                                            <th className="py-1 pr-2 text-left font-semibold text-slate-700">
                                              {t("Recorded")}
                                            </th>
                                          </tr>
                                        </thead>
                                        <tbody>
                                          {driedBatchAnalysis.map((analysis: any, idx: number) => (
                                            <tr
                                              key={`${analysis.id ?? batch.driedBatchId ?? "analysis"}-${idx}`}
                                              className="border-b border-slate-200"
                                            >
                                              <td className="py-1 pr-2 text-left text-slate-700">
                                                {analysis.stage === "before"
                                                  ? "Before Drying"
                                                  : analysis.stage === "during"
                                                    ? "During Drying"
                                                    : analysis.stage === "after"
                                                      ? "After Drying"
                                                      : analysis.stage || "—"}
                                              </td>
                                              <td className="py-1 pr-2 text-left">
                                                {analysis.broken !== null &&
                                                analysis.broken !== undefined
                                                  ? `${analysis.broken}%`
                                                  : "—"}
                                              </td>
                                              <td className="py-1 pr-2 text-left">
                                                {analysis.rice !== null &&
                                                analysis.rice !== undefined
                                                  ? `${analysis.rice}%`
                                                  : "—"}
                                              </td>
                                              <td className="py-1 pr-2 text-left">
                                                {analysis.discolour_grain !== null &&
                                                analysis.discolour_grain !== undefined
                                                  ? `${analysis.discolour_grain}%`
                                                  : "—"}
                                              </td>
                                              <td className="py-1 pr-2 text-left">
                                                {analysis.moisture !== null &&
                                                analysis.moisture !== undefined
                                                  ? `${analysis.moisture}%`
                                                  : "—"}
                                              </td>
                                              <td className="py-1 pr-2 text-left text-slate-500">
                                                {analysis.created_at
                                                  ? fmtDateTime(new Date(analysis.created_at))
                                                  : "—"}
                                              </td>
                                            </tr>
                                          ))}
                                        </tbody>
                                      </table>
                                    </div>
                                  ) : (
                                    <div className="text-sm text-muted-foreground italic">
                                      {t(
                                        'No analysis records yet. Click "+ ADD ANALYSIS" to record.',
                                      )}
                                    </div>
                                  );
                                })()}
                              </div>

                              {/* Unload Destination Selection */}
                              <div className="space-y-3">
                                <div className="text-sm font-medium">{t("Unload Destination")}</div>
                                <div className="flex flex-wrap gap-2">
                                  {(
                                    [
                                      { key: "paddy", label: "Paddy silos" },
                                      { key: "mill_paddy", label: "Mill paddy silos" },
                                      { key: "godown", label: "Godowns" },
                                      { key: "godown_silo", label: "Godown silos" },
                                      { key: "dryer", label: "Dryers" },
                                      { key: "cooker", label: "Cookers" },
                                      { key: "boiler", label: "Boilers" },
                                      { key: "rice", label: "Rice silos" },
                                      { key: "final_rice", label: "Final rice silos" },
                                    ] as const
                                  ).map((categoryOption) => {
                                    const activeCategory =
                                      unloadDestinationCategory[batchId] || "paddy";
                                    const isActive = activeCategory === categoryOption.key;
                                    return (
                                      <Button
                                        key={categoryOption.key}
                                        size="sm"
                                        variant={isActive ? "secondary" : "outline"}
                                        onClick={() =>
                                          setUnloadDestinationCategory((prev) => ({
                                            ...prev,
                                            [batchId]: categoryOption.key,
                                          }))
                                        }
                                      >
                                        {categoryOption.label}
                                      </Button>
                                    );
                                  })}
                                </div>

                                <div className="grid gap-3 sm:grid-cols-2">
                                  {(() => {
                                    const category = unloadDestinationCategory[batchId] || "paddy";

                                    // Godowns and Godown silos are separate kinds: each button lists only its own,
                                    // narrowed to what Settings allows for a dryer.
                                    const moreOfType = (type: string) =>
                                      (moreUnloadPlaces as any[]).filter(
                                        (place: any) =>
                                          place.type === type &&
                                          String(place.id) !== String(batch.dryerId),
                                      );
                                    const destinations = allowedDestinations(
                                      transferRules,
                                      "dryer",
                                      (category === "paddy"
                                        ? (paddySilos || []).filter(
                                            (s: any) => String(s.type) === "paddy_silo",
                                          )
                                        : category === "mill_paddy"
                                          ? (paddySilos || []).filter(
                                              (s: any) => String(s.type) === "mill_paddy_silo",
                                            )
                                          : category === "godown_silo"
                                            ? (godowns || []).filter(
                                                (g: any) => String(g.type) === "godown_silos",
                                              )
                                            : category === "godown"
                                              ? (godowns || []).filter(
                                                  (g: any) => String(g.type) === "godown",
                                                )
                                              : category === "dryer"
                                                ? moreOfType("dryer")
                                                : category === "boiler"
                                                  ? moreOfType("boiler")
                                                  : category === "rice"
                                                    ? moreOfType("rice_silo")
                                                    : category === "final_rice"
                                                      ? moreOfType("final_rice_silo")
                                                      : cookers || []) as any[],
                                    );

                                    if (destinations.length === 0) {
                                      return (
                                        <div className="rounded-2xl border border-border bg-slate-50 p-4 text-sm text-muted-foreground">
                                          {t("No destinations available for this category.")}
                                        </div>
                                      );
                                    }

                                    return destinations.map((dest: any) => {
                                      const destType =
                                        category === "paddy"
                                          ? "Paddy Silo"
                                          : category === "mill_paddy"
                                            ? "Mill Paddy Silo"
                                            : category === "godown_silo"
                                              ? "Godown silo"
                                              : category === "godown"
                                                ? "Godown"
                                                : category === "dryer"
                                                  ? "Dryer"
                                                  : category === "boiler"
                                                    ? "Boiler"
                                                    : category === "rice"
                                                      ? "Rice Silo"
                                                      : category === "final_rice"
                                                        ? "Final Rice Silo"
                                                        : "Cooker";
                                      const isSelected = targetIds.includes(String(dest.id));
                                      // The card describes what the destination holds now, not the batch about to be unloaded into it.
                                      const destInventory =
                                        Number(dest.quantity || 0) > 0
                                          ? placeEntries(dest, {
                                              ...riceLotRecords,
                                              issued: issued ?? [],
                                              dryingEvents: dryingEvents ?? [],
                                            })
                                          : [];
                                      return (
                                        <SiloCard
                                          key={`${category}-${dest.id}`}
                                          id={String(dest.id)}
                                          name={dest.name}
                                          type={destType}
                                          quantity={dest.quantity || 0}
                                          capacity={dest.capacity}
                                          processes={
                                            Number(dest.quantity || 0) > 0 && dest.loading_process
                                              ? [dest.loading_process]
                                              : []
                                          }
                                          varieties={
                                            Number(dest.quantity || 0) > 0 && dest.loading_variety
                                              ? [dest.loading_variety]
                                              : []
                                          }
                                          inventory={destInventory}
                                          isSelected={isSelected}
                                          onClick={() => {
                                            const nextTargetIds = isSelected
                                              ? (targetIds || []).filter(
                                                  (targetId: string) =>
                                                    targetId !== String(dest.id),
                                                )
                                              : [...(targetIds || []), String(dest.id)];
                                            const nextQuantities = buildDestinationQtyDefaults(
                                              unloadSourceTotal > 0
                                                ? Math.min(currentBatchQty, unloadSourceTotal)
                                                : currentBatchQty,
                                              nextTargetIds,
                                              destinations,
                                            );
                                            setUnloadTargets((s) => ({
                                              ...s,
                                              [batchId]: nextTargetIds,
                                            }));
                                            setUnloadTargetQuantities((s) => ({
                                              ...s,
                                              [batchId]: nextQuantities,
                                            }));
                                            setUnloadErrors((s) => {
                                              const next = { ...s };
                                              delete next[batchId];
                                              return next;
                                            });
                                          }}
                                          viewMode="graphics"
                                          siloGraphicType={dest.type || "paddy_silo"}
                                          // Live state, so a busy place says so and Available leaves out grain on its way in.
                                          activity={dest.activity_status ?? ""}
                                          loadedAtProp={dest.loaded_at}
                                          loading_qty_qtl={dest.loading_qty_qtl}
                                          drying_qty={dest.drying_qty}
                                          drying_status={dest.drying_status}
                                          unloading_qty={dest.unloading_qty}
                                          loading_process={dest.loading_process}
                                          loading_variety={dest.loading_variety}
                                        />
                                      );
                                    });
                                  })()}
                                </div>

                                {(selectedTargets.length > 0 ||
                                  (unloadGodownDestinations[batchId] || []).length > 0) && (
                                  <div className="space-y-2 rounded-2xl border border-border bg-white p-3">
                                    <div className="text-sm font-medium">
                                      {t("Selected Destinations")}
                                    </div>
                                    <div className="space-y-2">
                                      {/* Regular destinations */}
                                      {selectedTargets.map((dest: any) => (
                                        <div
                                          key={`${batchId}-${dest.id}`}
                                          className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_140px] sm:items-center"
                                        >
                                          <div className="space-y-2">
                                            <div className="text-sm text-muted-foreground">
                                              {dest.name}
                                            </div>
                                            {isGodown(dest.type) &&
                                              godownArrivals.fields(
                                                dryerGodownEntry(batchId, dest),
                                              )}
                                            {(() => {
                                              // Grain already on its way into the place is not free room.
                                              const room =
                                                dest.capacity == null
                                                  ? null
                                                  : getTrueAvailableCapacity(dest);
                                              const match = matchSourceQuantity({
                                                sourceTotal: Math.min(
                                                  currentBatchQty,
                                                  Number(
                                                    unloadDryerQuantities[String(batch.dryerId)] ??
                                                      currentBatchQty,
                                                  ),
                                                ),
                                                otherDestinationsTotal:
                                                  selectedTargets.reduce(
                                                    (sum: number, other: any) =>
                                                      String(other.id) === String(dest.id)
                                                        ? sum
                                                        : sum +
                                                          Number(
                                                            targetQuantities[String(other.id)] || 0,
                                                          ),
                                                    0,
                                                  ) +
                                                  (unloadGodownDestinations[batchId] || []).reduce(
                                                    (sum: number, lot: any) =>
                                                      sum + Number(lot.qty || 0),
                                                    0,
                                                  ),
                                                room,
                                              });
                                              return (
                                                <QuickFillChips
                                                  value={targetQuantities[String(dest.id)]}
                                                  max={room}
                                                  fills={[
                                                    {
                                                      label: `⚡ ${t("Match Source")}: ${ton(match)}`,
                                                      value: match,
                                                    },
                                                  ]}
                                                  onChange={(next) => {
                                                    setUnloadTargetQuantities((s) => ({
                                                      ...s,
                                                      [batchId]: {
                                                        ...(s[batchId] || {}),
                                                        [String(dest.id)]: String(next),
                                                      },
                                                    }));
                                                    setUnloadErrors((s) => {
                                                      const cleared = { ...s };
                                                      delete cleared[batchId];
                                                      return cleared;
                                                    });
                                                  }}
                                                />
                                              );
                                            })()}
                                          </div>
                                          <Input
                                            type="number"
                                            step="0.001"
                                            min="0"
                                            value={targetQuantities[String(dest.id)] ?? ""}
                                            placeholder={t("Qty")}
                                            onChange={(event) => {
                                              const nextValue = event.target.value;
                                              setUnloadTargetQuantities((s) => ({
                                                ...s,
                                                [batchId]: {
                                                  ...(s[batchId] || {}),
                                                  [String(dest.id)]: nextValue,
                                                },
                                              }));
                                              setUnloadErrors((s) => {
                                                const next = { ...s };
                                                delete next[batchId];
                                                return next;
                                              });
                                            }}
                                          />
                                        </div>
                                      ))}

                                      {/* Godown destinations */}
                                      {(unloadGodownDestinations[batchId] || []).map(
                                        (godownDest, index) => (
                                          <div
                                            key={`${batchId}-godown-${index}`}
                                            className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_140px] sm:items-center"
                                          >
                                            <div className="text-sm text-muted-foreground">
                                              {t("Godown • Lot:")} {godownDest.lotNumber}
                                            </div>
                                            <div className="flex gap-2 items-center">
                                              <span className="text-sm font-medium">
                                                {godownDest.qty}
                                              </span>
                                              <Button
                                                size="sm"
                                                variant="ghost"
                                                onClick={() => {
                                                  setUnloadGodownDestinations((prev) => ({
                                                    ...prev,
                                                    [batchId]:
                                                      prev[batchId]?.filter(
                                                        (_, i) => i !== index,
                                                      ) || [],
                                                  }));
                                                }}
                                              >
                                                ✕
                                              </Button>
                                            </div>
                                          </div>
                                        ),
                                      )}
                                    </div>
                                  </div>
                                )}

                                {unloadErrors[batchId] ? (
                                  <div className="text-sm text-destructive">
                                    {unloadErrors[batchId]}
                                  </div>
                                ) : null}
                              </div>
                            </div>
                          );
                        })}
                    </div>
                  </div>

                  {selectedUnloadDryerIds.length > 0 &&
                    allUnloadDestinationsSelected.length > 0 && (
                      <div className="mt-4 space-y-4">
                        <div className="rounded-2xl border border-border bg-slate-50 p-4 space-y-4">
                          <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                            {t("Selected Unload Destinations")}
                          </div>
                          {allUnloadDestinationsSelected.map((dest, index) => {
                            const totalQtyForDest = Object.entries(unloadTargetQuantities).reduce(
                              (sum, [batchId, quantities]) => {
                                if (Array.from((dest.batchIds as any) || []).includes(batchId)) {
                                  return sum + Number(quantities[String(dest.id)] || 0);
                                }
                                return sum;
                              },
                              0,
                            );
                            const destType =
                              dest.type === "paddy_silo"
                                ? "Paddy Silo"
                                : dest.type === "mill_paddy_silo"
                                  ? "Mill Paddy Silo"
                                  : (PLACE_KIND_LABELS[String(dest.type)] ?? "Cooker");
                            const availableCapacity =
                              dest.capacity != null
                                ? Math.max(0, Number(dest.capacity) - Number(dest.quantity || 0))
                                : undefined;

                            return (
                              <div
                                key={dest.id}
                                className="space-y-2 rounded-xl border border-border bg-white p-3"
                              >
                                <div className="flex items-center justify-between text-sm font-medium">
                                  <span>
                                    {index + 1}. {dest.name} ({destType})
                                  </span>
                                  <span className="text-muted-foreground">
                                    {availableCapacity !== undefined
                                      ? `${t("Space left")} ${ton(availableCapacity)}`
                                      : "—"}
                                  </span>
                                </div>
                                <div className="text-xs text-muted-foreground">
                                  {t("Allocated:")} {ton(totalQtyForDest)}
                                </div>
                              </div>
                            );
                          })}
                        </div>

                        {(unloadSourceTotal > 0 || unloadDestinationTotal > 0) && (
                          <div className="rounded-2xl border border-border bg-slate-50 p-4">
                            <div className="grid grid-cols-3 gap-4 text-sm">
                              <div>
                                <div className="text-xs text-muted-foreground">
                                  {t("Source total")}
                                </div>
                                <div className="font-semibold">{ton(unloadSourceTotal)}</div>
                              </div>
                              <div>
                                <div className="text-xs text-muted-foreground">
                                  {t("Destination total")}
                                </div>
                                <div className="font-semibold">{ton(unloadDestinationTotal)}</div>
                              </div>
                              <div>
                                <div className="text-xs text-muted-foreground">{t("Match")}</div>
                                <div
                                  className={`font-semibold ${unloadHasMatch ? "text-green-600" : "text-red-600"}`}
                                >
                                  {unloadHasMatch ? "✓" : "✕"}
                                </div>
                              </div>
                            </div>
                          </div>
                        )}

                        {unloadRouteGuard.notice}

                        {unloadHasMatch && unloadSourceTotal > 0 && (
                          <Button
                            className="w-full h-12 text-base font-semibold thumb-bar max-sm:w-full"
                            onClick={() => {
                              // START UNLOAD: Persist active batch to database
                              const batchesToStart: any[] = [];

                              selectedUnloadDryerIds.forEach((dryerId) => {
                                const currentBatch = uniqueDriedBatches.find(
                                  (b: any) => String(b.dryerId) === String(dryerId),
                                );
                                if (!currentBatch) return;
                                const batch = { id: currentBatch.driedBatchId };

                                const batchId = batch.id;
                                const selectedDestinationIds = unloadTargets[batchId] || [];
                                const godownDestinations = unloadGodownDestinations[batchId] || [];

                                if (
                                  selectedDestinationIds.length === 0 &&
                                  godownDestinations.length === 0
                                )
                                  return;

                                // Build allocations for regular destinations
                                const godownTargetId =
                                  selectedDestinationIds.find((targetId: string) =>
                                    isGodownKind(
                                      allUnloadDestinations.find(
                                        (dest: any) => String(dest.id) === String(targetId),
                                      )?.type,
                                    ),
                                  ) ?? null;
                                const regularAllocations = selectedDestinationIds
                                  .filter(
                                    (targetId: string) =>
                                      targetId !== godownTargetId ||
                                      godownDestinations.length === 0,
                                  )
                                  .map((targetId: string) => ({
                                    targetSilo: targetId,
                                    qty: Number(unloadTargetQuantities[batchId]?.[targetId] ?? 0),
                                    lotNumber: null,
                                  }))
                                  .map((allocation: any) => {
                                    const place: any = allUnloadDestinations.find(
                                      (dest: any) =>
                                        String(dest.id) === String(allocation.targetSilo),
                                    );
                                    if (!isGodown(place?.type) || !(allocation.qty > 0))
                                      return allocation;
                                    const godownEntry = dryerGodownEntry(
                                      batchId,
                                      place,
                                      allocation.qty,
                                    );
                                    return {
                                      ...allocation,
                                      lotNumber: godownArrivals.arrival(godownEntry).lot || null,
                                      godownEntry,
                                    };
                                  });

                                // Godown lots go into the selected godown, one entry per lot
                                const godownAllocations = godownTargetId
                                  ? godownDestinations.map((godownDest: any) => ({
                                      targetSilo: godownTargetId,
                                      qty: Number(godownDest.qty || 0),
                                      lotNumber: godownDest.lotNumber,
                                    }))
                                  : [];

                                const allocations = [
                                  ...regularAllocations,
                                  ...godownAllocations,
                                ].filter((item) => item.targetSilo && item.qty > 0);

                                if (!allocations.some((item) => item.qty > 0)) return;

                                // Calculate total unload quantity from all allocations
                                const unloadQty = allocations.reduce(
                                  (sum, alloc) => sum + Number(alloc.qty || 0),
                                  0,
                                );

                                batchesToStart.push({
                                  driedBatchId: batch.id,
                                  unloadQuantity: unloadQty,
                                  allocations: allocations,
                                });
                              });

                              const godownEntries: GodownArrivalEntry[] = batchesToStart.flatMap(
                                (item) =>
                                  item.allocations.flatMap((allocation: any) =>
                                    allocation.godownEntry
                                      ? [allocation.godownEntry as GodownArrivalEntry]
                                      : [],
                                  ),
                              );
                              const godownProblem = godownArrivals.problem(godownEntries);
                              if (godownProblem) {
                                toast.error(godownProblem);
                                return;
                              }

                              if (batchesToStart.length === 0) {
                                toast.error(t("No valid unload operations to start"));
                                return;
                              }

                              // Call RPC to persist active batches to database
                              const unloadTargetIds = Array.from(
                                new Set(
                                  batchesToStart.flatMap((item) =>
                                    item.allocations.map((allocation: any) =>
                                      String(allocation.targetSilo),
                                    ),
                                  ),
                                ),
                              );
                              void unloadRouteGuard.run((routeDone) =>
                                mismatchGuard.run(
                                  godownArrivals.guard(
                                    {
                                      movement: "Dryer unload",
                                      incoming: batchesToStart.map((item) => {
                                        const dried: any = driedPlantBatches.find(
                                          (row: any) =>
                                            String(row.id) === String(item.driedBatchId),
                                        );
                                        const details: any = getDriedBatchDetails(
                                          item.driedBatchId,
                                        );
                                        return {
                                          variety:
                                            dried?.variety || details?.sourceDetails?.[0]?.variety,
                                          process:
                                            dried?.process || details?.sourceDetails?.[0]?.process,
                                          batchId: item.driedBatchId,
                                        };
                                      }),
                                      destinations: unloadTargetIds.map((targetId) => {
                                        const place: any = allUnloadDestinations.find(
                                          (dest: any) => String(dest.id) === targetId,
                                        );
                                        return {
                                          id: targetId,
                                          name: String(place?.name || "Destination"),
                                          inside:
                                            Number(place?.quantity || 0) > 0
                                              ? lotsFromInventory(
                                                  // Read by the kind of place, so a rice silo or godown is compared with what it really holds.
                                                  placeEntries(place, {
                                                    ...riceLotRecords,
                                                    issued: issued ?? [],
                                                    dryingEvents: dryingEvents ?? [],
                                                  }),
                                                )
                                              : [],
                                        };
                                      }),
                                    },
                                    godownEntries,
                                  ),
                                  () =>
                                    startUnloadBatch
                                      .mutateAsync({
                                        batches: batchesToStart,
                                        godownPlans: godownArrivals.plans(
                                          godownEntries,
                                          "Dryer unload",
                                        ),
                                      })
                                      .then(() => {
                                        godownArrivals.refresh();
                                        godownArrivals.clear();
                                        // Clear the selection UI
                                        setSelectedUnloadDryerIds([]);
                                        setUnloadDryerQuantities({});
                                        setUnloadTargets({});
                                        setUnloadTargetQuantities({});
                                        setUnloadLotNumbers({});
                                        setUnloadGodownDestinations({});
                                        setUnloadGodownLotInput({});
                                        setUnloadGodownQtyInput({});
                                        setUnloadErrors({});
                                        setUnloadSubTab("active-batches");
                                        routeDone();

                                        toast.success(
                                          t(
                                            "Unload batch created. Review and click TRANSFER COMPLETE to finalize.",
                                          ),
                                        );
                                        return true;
                                      })
                                      .catch((err) => {
                                        toast.error(
                                          err?.message || t("Failed to start unload batch"),
                                        );
                                        return false;
                                      }),
                                ),
                              );
                            }}
                            disabled={
                              !unloadHasMatch ||
                              unloadSourceTotal === 0 ||
                              selectedUnloadDryerIds.length === 0 ||
                              startUnloadBatch.isPending
                            }
                          >
                            {startUnloadBatch.isPending ? t("Starting Unload…") : t("START UNLOAD")}
                          </Button>
                        )}
                      </div>
                    )}
                </div>
              </Card>
            </TabsContent>
            <TabsContent value="active-batches">
              {renderUnloadBatchList(activeUnloadBatches, false)}
            </TabsContent>
            <TabsContent value="transferred-batches">
              {renderUnloadBatchList(transferredUnloadBatches, true)}
            </TabsContent>
          </Tabs>

          <UnloadSiloAnalysisDialog
            open={unloadSiloAnalysisModalOpen}
            onOpenChange={(nextOpen) => {
              if (!nextOpen) closeUnloadSiloAnalysisDialog();
              else setUnloadSiloAnalysisModalOpen(true);
            }}
            driedPlantBatch={selectedUnloadSiloDriedBatchForAnalysis}
            isSaving={recordDryAnalysis.isPending}
            resolvedStage={resolveAnalysisStage(
              selectedUnloadSiloDriedBatchForAnalysis?.driedPlantBatchId ?? null,
            )}
            onSave={handleDryAnalysisSave}
          />
        </TabsContent>

        <TabsContent value="issue-to-cooker">
          <CookerWorkflow activeTab="issue-to-cooker" />
        </TabsContent>

        <TabsContent value="cooker">
          <CookerWorkflow activeTab="cooker" />
        </TabsContent>

        <TabsContent value="cooker-unload">
          <CookerWorkflow activeTab="unload-to-silo" />
        </TabsContent>

        <TabsContent value="issue-to-boiler">
          <CookerWorkflow equipment="boiler" activeTab="issue-to-cooker" />
        </TabsContent>

        <TabsContent value="boiler">
          <CookerWorkflow equipment="boiler" activeTab="cooker" />
        </TabsContent>

        <TabsContent value="boiler-unload">
          <CookerWorkflow equipment="boiler" activeTab="unload-to-silo" />
        </TabsContent>
      </Tabs>
      {mismatchGuard.dialog}
      {unloadRouteGuard.dialog}
    </div>
  );
}

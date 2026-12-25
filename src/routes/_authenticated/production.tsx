import { createFileRoute } from "@tanstack/react-router";
import { ActiveTransferAdjustments, AdjustmentLines } from "@/components/transfer-adjustments";
import { busyReason, roomLeft } from "@/lib/storage-activity";
import {
  useGodownArrivals,
  type GodownArrivalEntry,
  type GodownPlanRow,
} from "@/components/godown-arrival";
import { isGodown } from "@/lib/godown-arrivals";
import { flushTransferAdjustments } from "@/lib/transfer-adjustment-saves";
import { processKey } from "@/lib/processes";
import { lotsFromInventory, useMismatchGuard } from "@/components/grain-mismatch-guard";
import { issueIncomingLots, splitIssue } from "@/lib/issue-split";
import { useProcesses } from "@/lib/use-processes";
import { Fragment, useState, useMemo, useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/db";
import { PageHeader } from "@/components/page-header";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { StorageActivityCard } from "@/components/storage-activity-card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { toast } from "sonner";
import { useLanguage } from "@/lib/language";
import { ton, fmtDate, sentenceCaseProcess } from "@/lib/format";
import { getDerivedQty } from "@/lib/inventory";
import { PLACE_KIND_LABELS, isRiceKind, placeEntries } from "@/lib/storage-moves";
import { SiloDisplayGraphic } from "@/components/silo-display-graphic";
import { useRiceLotRecords } from "@/lib/use-rice-lots";
import { isPlacePicked, placePickKinds } from "@/lib/place-picks";
import { usePlacePick } from "@/lib/use-place-picks";
import { sortByKey, SortDirection } from "@/lib/table-utils";
import { DirectToPlantUnloads } from "@/components/direct-to-plant-unloads";
import { Plus, Trash2 } from "lucide-react";
import { TableSortHeader } from "@/components/table-sort-header";

export const Route = createFileRoute("/_authenticated/production")({
  head: () => ({ meta: [{ title: "Issue to Production — Rice Mill Ops" }] }),
  component: Production,
});

type ProductionRow = { key: string; qty: string };

type PendingProductionLoad = {
  id: string;
  key: string;
  issueName: string;
  process: string;
  variety: string;
  lot: string;
  qty: number;
  primarySiloId: string;
  primarySiloName: string;
  primaryBattiId: string;
  primaryBattiName: string;
  alternateSiloId?: string;
  alternateSiloName?: string;
  alternateBattiId?: string;
  alternateBattiName?: string;
  createdAt: string;
};

const PENDING_LOADS_KEY = "production-pending-loads";

function normalizeProcess(value: any) {
  return processKey(value);
}

function normalizeIssueName(value: any) {
  const raw = ((value || "INPUT BATCH") as string).trim().replace(/\s+/g, " ");
  return raw || "INPUT BATCH";
}

function makeIssueGroupKey(issueName: string, process: string) {
  return `${normalizeIssueName(issueName).toLowerCase()}||${normalizeProcess(process)}`;
}

function toTonFromQtl(value: number | string | null | undefined) {
  const v = Number(value ?? 0);
  return Number.isFinite(v) ? v : 0;
}

function toQtlFromTon(value: number | string | null | undefined) {
  const v = Number(value ?? 0);
  return Number.isFinite(v) ? v : 0;
}

function Production() {
  const { t } = useLanguage();
  const qc = useQueryClient();
  const [runDate, setRunDate] = useState(new Date().toISOString().slice(0, 10));
  const [productionRows, setProductionRows] = useState<ProductionRow[]>([]);
  const [selectedInputBatchKey, setSelectedInputBatchKey] = useState("");
  const [selectedBatti, setSelectedBatti] = useState("");
  const [selectedPaddySilo, setSelectedPaddySilo] = useState("");
  const [selectedPaddySiloIds, setSelectedPaddySiloIds] = useState<string[]>([]);
  const [showAlternateAllocation, setShowAlternateAllocation] = useState(false);
  const [selectedAlternateBatti, setSelectedAlternateBatti] = useState("");
  const [selectedAlternatePaddySilo, setSelectedAlternatePaddySilo] = useState("");
  const [issuedDialogOpen, setIssuedDialogOpen] = useState(false);
  const [confirmDialogOpen, setConfirmDialogOpen] = useState(false);
  // A heads-up when the silo already holds different grain. Never a block.
  const mismatchGuard = useMismatchGuard();
  const [editingIssuedId, setEditingIssuedId] = useState<string | null>(null);
  const [editIssuedQty, setEditIssuedQty] = useState("");
  const [editIssueName, setEditIssueName] = useState("");
  const [editLotNumber, setEditLotNumber] = useState("");
  useProcesses();

  const [siloViewMode, setSiloViewMode] = useState<"graphics" | "boxes">("graphics");

  const renderPaddySiloCard = (
    s: any,
    isSelected: boolean,
    selectionOrder: number | null,
    onClick: () => void,
    isSelectable: boolean = true,
  ) => {
    const currentEntries = paddySiloInventoryById.get(String(s.id)) ?? [];
    const derivedQty = getDerivedQty(
      {
        id: String(s.id),
        type: s.type || "paddy_silo",
        quantity: Number(s.quantity || 0),
        activity_status: s.activity_status ?? null,
        loading_qty_qtl: s.loading_qty_qtl ?? null,
      },
      dryingEvents ?? [],
      [...(riceRecords.productionRuns ?? [])],
      [...(riceRecords.riceSales ?? [])],
      [...(riceRecords.polishingRuns ?? [])],
      [...(riceRecords.finalRiceDestinations ?? [])],
      issuedPaddy ?? [],
    );
    const emptySilo = Number(derivedQty || 0) <= 0;
    const siloProcesses = emptySilo
      ? []
      : (paddySiloProcessById.get(String(s.id)) ?? "")
          .split(/\s*,\s*/)
          .map((value) => value.trim())
          .filter((value) => value && value !== "—")
          .map(sentenceCaseProcess);
    const siloVarieties = emptySilo
      ? []
      : (paddySiloVarietyById.get(String(s.id)) ?? "")
          .split(/\s*,\s*/)
          .map((value) => value.trim())
          .filter((value) => value && value !== "—");
    // A load waiting in a dryer, cooker or boiler is named by what the machine was loaded with.
    if (!emptySilo && siloProcesses.length === 0 && s.loading_process)
      siloProcesses.push(sentenceCaseProcess(s.loading_process));
    if (!emptySilo && siloVarieties.length === 0 && s.loading_variety)
      siloVarieties.push(String(s.loading_variety));
    return (
      <StorageActivityCard
        key={s.id}
        id={String(s.id)}
        name={s.name}
        type={PLACE_KIND_LABELS[s.type] || "Paddy Silo"}
        quantity={derivedQty}
        capacity={s.capacity}
        processes={siloProcesses}
        varieties={siloVarieties}
        inventory={currentEntries.map((entry: any) => ({
          id: String(entry.id),
          quantity: Number(entry.quantity || 0),
          variety: entry.variety || "",
          processStage: entry.processStage || "",
          sourceLabel: entry.sourceLabel || "",
          lotNumber: entry.lotNumber || "",
          loadedAt: entry.loadedAt || null,
        }))}
        emptyMetadataLabel=""
        isSelected={isSelected}
        selectionOrder={selectionOrder}
        onClick={isSelectable ? onClick : undefined}
        activity={s.activity_status}
        loadedAtProp={s.loaded_at}
        viewMode={siloViewMode as "boxes" | "graphics"}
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

  const [issuedSortKey, setIssuedSortKey] = useState<string | null>(null);
  const [issuedSortDirection, setIssuedSortDirection] = useState<SortDirection>(null);
  const [runSortKey, setRunSortKey] = useState<string | null>(null);
  const [runSortDirection, setRunSortDirection] = useState<SortDirection>(null);

  // Get all issued paddy for production (exclude auto-issued from Direct to Plant/Production)
  const { data: issuedPaddy } = useQuery({
    queryKey: ["paddy-issued"],
    queryFn: async () => {
      const { data } = await supabase
        .from("paddy_issued_for_production")
        .select(
          "*, process, paddy_batches(batch_number, owner_name, owner_type, variety, paddy_intakes(id, lot_number)), production_runs!paddy_issued_for_production_id(paddy_silo_id, paddy_used_qtl, created_at)",
        )
        .not("issue_name", "ilike", "MILL BATCH %")
        .eq("auto_issued", false)
        .order("issued_date", { ascending: false });
      return data ?? [];
    },
  });

  // Deductions and additions recorded when each issue's silos finished loading.
  const { data: issueAdjustments } = useQuery({
    queryKey: ["transfer-adjustments", "issue_to_production", "applied"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("transfer_adjustments")
        .select(
          "id, workflow_id, destination_place_id, direction, reason, quantity, base_quantity, received_quantity",
        )
        .eq("workflow_type", "issue_to_production")
        .eq("status", "applied")
        .order("created_at", { ascending: false })
        .order("id")
        .limit(1000);
      if (error) throw error;
      const rows = (data ?? []) as any[];
      const placeIds = Array.from(
        new Set(rows.map((row) => String(row.destination_place_id)).filter(Boolean)),
      );
      const names = new Map<string, string>();
      if (placeIds.length > 0) {
        const { data: places } = await supabase
          .from("storage_places")
          .select("id, name")
          .in("id", placeIds);
        for (const place of (places ?? []) as any[])
          names.set(String(place.id), String(place.name));
      }
      const byIssue = new Map<string, any[]>();
      for (const row of rows) {
        const key = String(row.workflow_id);
        const list = byIssue.get(key) ?? [];
        list.push({ ...row, destination: names.get(String(row.destination_place_id)) ?? null });
        byIssue.set(key, list);
      }
      return byIssue;
    },
  });
  const adjustmentsOfIssue = (issueId: unknown): any[] =>
    issueAdjustments?.get(String(issueId)) ?? [];
  const issueAdjustmentRow = (issueId: unknown) => {
    const rows = adjustmentsOfIssue(issueId);
    if (rows.length === 0) return null;
    return (
      <TableRow className="hover:bg-transparent" data-testid="issue-adjustments">
        <TableCell colSpan={8} className="pt-0 pb-3">
          <div className="text-xs font-medium text-muted-foreground mb-1">
            {t("Deductions and additions")}
          </div>
          <AdjustmentLines rows={rows} />
        </TableCell>
      </TableRow>
    );
  };

  const { data: battis } = useQuery({
    queryKey: ["storage-battis"],
    queryFn: async () =>
      (await supabase.from("storage_places").select("id, name").eq("type", "batti").order("name"))
        .data ?? [],
  });

  const uniqueBattis = useMemo(() => {
    const seen = new Set<string>();
    return (battis ?? []).filter((b: any) => {
      const nameKey = (b.name || "").trim().toLowerCase();
      if (!nameKey || seen.has(nameKey)) return false;
      seen.add(nameKey);
      return true;
    });
  }, [battis]);

  // The kinds of container this screen may load into are picked in Settings.
  const issuePick = usePlacePick("issue_to_production");
  const issueKinds = issuePick.types;
  // A load already under way stays listed even when its place is later taken off the list.
  const loadingKinds = placePickKinds("issue_to_production");
  // Rice silos read their lots from production and polishing records; loaded only when one is offered.
  const riceRecords = useRiceLotRecords(issueKinds.some(isRiceKind));
  const { data: paddySilos, error: paddySilosError } = useQuery({
    queryKey: ["storage-paddy-silos", issueKinds],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("storage_places")
        .select(
          "id, name, type, quantity, capacity, activity_status, loading_started_at, loaded_at, loading_issue_id, loading_qty_qtl, loading_batti_id, loading_process, loading_variety, loading_started_by, loading_completed_by, drying_status, drying_qty, unloading_qty, drying_started_at, drying_completed_at",
        )
        .in("type", issueKinds)
        .order("name");
      // A failed load is shown on the screen, never passed off as an empty list.
      if (error) throw new Error(error.message);
      return data ?? [];
    },
  });

  const { data: loadingSilos, error: loadingSilosError } = useQuery({
    queryKey: ["paddy-silo-loading", loadingKinds],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("storage_places")
        .select(
          "id, name, type, quantity, capacity, activity_status, loading_started_at, loaded_at, loading_issue_id, loading_qty_qtl, loading_batti_id, loading_process, loading_variety, drying_status, drying_qty, unloading_qty, drying_started_at, drying_completed_at",
        )
        .in("type", loadingKinds)
        .eq("activity_status", "loading")
        .not("loading_issue_id", "is", null)
        .order("loading_started_at", { ascending: false });
      if (error) throw new Error(error.message);
      return data ?? [];
    },
  });

  // Places held by another move; they cannot be picked for an issue.
  const { data: placeLocks } = useQuery({
    queryKey: ["issue-place-locks"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("storage_location_locks")
        .select("storage_place_id, workflow_type");
      if (error) throw new Error(error.message);
      return data ?? [];
    },
    refetchInterval: 5000,
  });
  const lockByPlace = useMemo(
    () =>
      new Map<string, string>(
        (placeLocks ?? []).map((lock: any) => [
          String(lock.storage_place_id),
          String(lock.workflow_type || "another move"),
        ]),
      ),
    [placeLocks],
  );

  // Fetch issue/batch details for any loading silos so UI can show batch number
  const { data: loadingIssues } = useQuery({
    queryKey: [
      "paddy-issued-loading-issues",
      loadingSilos?.map((s: any) => s.loading_issue_id).filter(Boolean),
    ],
    queryFn: async () => {
      const ids = Array.from(
        new Set((loadingSilos ?? []).map((s: any) => s.loading_issue_id).filter(Boolean)),
      );
      if (ids.length === 0) return [];
      const { data } = await supabase
        .from("paddy_issued_for_production")
        .select(
          "id, issue_name, batch_id, issued_qty, issued_at, process, paddy_batches(batch_number, variety)",
        )
        .in("id", ids as any[]);
      return data ?? [];
    },
    enabled: Boolean(loadingSilos && loadingSilos.length > 0),
  });

  const issueById = useMemo(() => {
    const map = new Map<string, any>();
    (loadingIssues ?? []).forEach((it: any) => map.set(String(it.id), it));
    return map;
  }, [loadingIssues]);

  const loadingByIssue = useMemo(() => {
    const map = new Map<string, any>();
    (loadingSilos ?? []).forEach((s: any) => {
      const id = String(s.loading_issue_id || "");
      const existing = map.get(id) ?? {
        issueId: s.loading_issue_id,
        allocations: [],
        totalQtyQtl: 0,
      };
      existing.allocations.push(s);
      existing.totalQtyQtl = Number(existing.totalQtyQtl || 0) + Number(s.loading_qty_qtl || 0);
      map.set(id, existing);
    });
    return Array.from(map.values()).map((g: any) => ({
      ...g,
      issue: g.issueId ? issueById.get(String(g.issueId)) : null,
    }));
  }, [loadingSilos, issueById]);

  const { data: dryingEvents } = useQuery({
    queryKey: ["production-drying-events"],
    queryFn: async () => {
      const { data } = await supabase
        .from("drying_events")
        .select(
          "id, qty, status, dryer_id, paddy_silo_id, unload_silo_id, created_at, unloaded_at, issued_group_key, process, variety, process_done, rice_stage, plant_batch_id, dried_plant_batch_id, cooked_plant_batch_id, paddy_issued_for_production_id, paddy_issued_for_production!drying_events_paddy_issued_for_production_id_fkey(issue_name, process, paddy_batches(batch_number, owner_name, owner_type, variety, paddy_intakes(lot_number)))",
        )
        .order("created_at", { ascending: false });
      return data ?? [];
    },
  });

  const uniquePaddySilos = useMemo(() => {
    const seen = new Set<string>();
    return (paddySilos ?? []).filter((s: any) => {
      const idKey = String(s.id ?? "").trim();
      if (!idKey || seen.has(idKey)) return false;
      if (!isPlacePicked(issuePick, s)) return false;
      seen.add(idKey);
      return true;
    });
  }, [paddySilos, issuePick]);

  const paddySiloInventoryById = useMemo(() => {
    const results = new Map<string, any[]>();
    (uniquePaddySilos ?? []).forEach((silo: any) => {
      if (!silo?.id) return;
      // Whatever kind the place is, it shows what it holds: a silo its lots, a machine its load.
      const entries = placeEntries(silo, {
        ...riceRecords,
        issued: issuedPaddy ?? [],
        dryingEvents: dryingEvents ?? [],
      });
      results.set(String(silo.id), entries);
    });
    return results;
  }, [uniquePaddySilos, issuedPaddy, dryingEvents, riceRecords]);

  const paddySiloVarietyById = useMemo(() => {
    const results = new Map<string, string>();
    paddySiloInventoryById.forEach((entries, siloId) => {
      const values = Array.from(
        new Set(
          entries
            .map((entry: any) => String(entry.variety || "").trim())
            .filter((value: string) => value && value !== "—"),
        ),
      );
      if (values.length) {
        results.set(siloId, values.join(", "));
      }
    });
    return results;
  }, [paddySiloInventoryById]);

  const paddySiloProcessById = useMemo(() => {
    const results = new Map<string, string>();
    paddySiloInventoryById.forEach((entries, siloId) => {
      const values = Array.from(
        new Set(
          entries.map((entry: any) => sentenceCaseProcess(entry.processStage)).filter(Boolean),
        ),
      );
      if (values.length) {
        results.set(siloId, values.join(", "));
      }
    });
    return results;
  }, [paddySiloInventoryById]);

  const { data: runs } = useQuery({
    queryKey: ["recent-runs"],
    queryFn: async () =>
      (
        await supabase
          .from("production_runs")
          .select("*, paddy_batches(batch_number, owner_name, paddy_intakes(lot_number)), batti_id")
          .order("created_at", { ascending: false })
          .limit(10)
      ).data ?? [],
  });

  useEffect(() => {
    setSelectedAlternatePaddySilo("");
  }, [selectedPaddySilo]);

  useEffect(() => {
    if (selectedAlternateBatti === selectedBatti) {
      setSelectedAlternateBatti("");
    }
  }, [selectedAlternateBatti, selectedBatti]);

  const battiById = useMemo(
    () => new Map<string, string>((uniqueBattis ?? []).map((b: any) => [b.id, b.name])),
    [uniqueBattis],
  );
  const paddySiloById = useMemo(
    () => new Map<string, string>((uniquePaddySilos ?? []).map((s: any) => [s.id, s.name])),
    [uniquePaddySilos],
  );

  const selectedPaddySiloRow = useMemo(
    () => (uniquePaddySilos ?? []).find((s: any) => s.id === selectedPaddySilo) ?? null,
    [selectedPaddySilo, uniquePaddySilos],
  );

  const selectedPaddySiloVarieties = useMemo(() => {
    const raw = paddySiloVarietyById.get(String(selectedPaddySilo)) ?? "";
    return raw
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean);
  }, [paddySiloVarietyById, selectedPaddySilo]);

  const selectedPaddySiloProcesses = useMemo(() => {
    const raw = paddySiloProcessById.get(String(selectedPaddySilo)) ?? "";
    return raw
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean);
  }, [paddySiloProcessById, selectedPaddySilo]);

  const selectedAlternateBattiRow = useMemo(
    () => (uniqueBattis ?? []).find((b: any) => b.id === selectedAlternateBatti) ?? null,
    [selectedAlternateBatti, uniqueBattis],
  );

  const selectedAlternatePaddySiloRow = useMemo(
    () => (uniquePaddySilos ?? []).find((s: any) => s.id === selectedAlternatePaddySilo) ?? null,
    [selectedAlternatePaddySilo, uniquePaddySilos],
  );

  const selectedProductionRow = productionRows[0] ?? null;
  const totalIssueQty = useMemo(
    () => productionRows.reduce((sum, row) => sum + (Number(row.qty) || 0), 0),
    [productionRows],
  );

  const getAvailableCapacity = (silo: any) => {
    if (!silo || silo.capacity == null) return null;
    const actualQty = Number(silo.quantity || 0);
    const pendingQty =
      String(silo.activity_status ?? "")
        .trim()
        .toLowerCase() === "loading"
        ? Number(silo.loading_qty_qtl || 0)
        : 0;
    return Math.max(0, Number(silo.capacity || 0) - actualQty - pendingQty);
  };

  const selectedPaddySiloAvailable = getAvailableCapacity(selectedPaddySiloRow);
  const selectedPaddySiloHasCapacity = selectedPaddySiloRow?.capacity != null;
  const selectedPaddySiloRows = useMemo(
    () =>
      selectedPaddySiloIds
        .map((id) => (uniquePaddySilos ?? []).find((s: any) => String(s.id) === String(id)))
        .filter(Boolean),
    [selectedPaddySiloIds, uniquePaddySilos],
  );
  const selectedPaddySiloAllocationPlan = useMemo(() => {
    let remainingTon = Number(totalIssueQty || 0);
    const plan: Array<{ id: string; name: string; requestedTon: number; availableTon: number }> =
      [];

    selectedPaddySiloIds.forEach((id) => {
      const row = (uniquePaddySilos ?? []).find((s: any) => String(s.id) === String(id));
      if (!row) return;
      const pendingQty =
        String(row.activity_status ?? "")
          .trim()
          .toLowerCase() === "loading"
          ? Number(row.loading_qty_qtl || 0)
          : 0;
      const availableTon = Math.max(
        0,
        Number(row.capacity ?? 0) - Number(row.quantity ?? 0) - pendingQty,
      );
      const requestedTon = Math.min(remainingTon, availableTon);
      if (requestedTon > 0) {
        plan.push({
          id: String(row.id),
          name: String(row.name || "Silo"),
          requestedTon,
          availableTon,
        });
      }
      remainingTon = Math.max(0, remainingTon - requestedTon);
      if (remainingTon <= 0) return;
    });

    return plan;
  }, [selectedPaddySiloIds, totalIssueQty, uniquePaddySilos]);
  const totalSelectedPaddySiloAvailable = useMemo(
    () =>
      selectedPaddySiloRows.reduce((sum, row: any) => {
        const pendingQty =
          String(row.activity_status ?? "")
            .trim()
            .toLowerCase() === "loading"
            ? Number(row.loading_qty_qtl || 0)
            : 0;
        return (
          sum + Math.max(0, Number(row.capacity ?? 0) - Number(row.quantity ?? 0) - pendingQty)
        );
      }, 0),
    [selectedPaddySiloRows],
  );
  const selectedAlternatePaddySiloAvailable = getAvailableCapacity(selectedAlternatePaddySiloRow);
  const selectedAlternatePaddySiloHasCapacity = selectedAlternatePaddySiloRow?.capacity != null;
  const needsAlternatePaddySilo =
    selectedPaddySiloHasCapacity &&
    selectedPaddySiloAvailable != null &&
    totalIssueQty > selectedPaddySiloAvailable;

  // Filter issued paddy with remaining quantity
  const getIssuedLot = (ip: any) => {
    const intakeList = Array.isArray(ip?.paddy_batches?.paddy_intakes)
      ? ip.paddy_batches.paddy_intakes
      : ip?.paddy_batches?.paddy_intakes
        ? [ip.paddy_batches.paddy_intakes]
        : [];
    const matchingIntake = intakeList.find((item: any) => (item?.lot_number || "").trim());
    return (matchingIntake?.lot_number || "").trim();
  };

  const selectableIssued = useMemo(() => {
    return (issuedPaddy ?? []).filter((ip: any) => {
      const remaining = Number(ip.issued_qty || 0) - Number(ip.used_qty || 0);
      return remaining > 0;
    });
  }, [issuedPaddy]);

  const displayedIssuedItems = useMemo(() => {
    const groups = new Map<string, any>();
    (selectableIssued ?? []).forEach((ip: any) => {
      const process = normalizeProcess(ip.process);
      const issueName = normalizeIssueName(ip.issue_name);
      const key = makeIssueGroupKey(issueName, process);
      const existing = groups.get(key) ?? {
        key,
        issueName,
        process,
        lot: "",
        variety: "",
        remaining: 0,
        items: [] as any[],
      };
      const lot = getIssuedLot(ip);
      if (lot && lot !== "—") {
        existing.lot = existing.lot
          ? Array.from(new Set([...existing.lot.split(", "), lot])).join(", ")
          : lot;
      }
      const variety = (ip.paddy_batches?.variety || "").toString().trim();
      if (variety) {
        existing.variety = existing.variety
          ? Array.from(new Set([...existing.variety.split(", "), variety])).join(", ")
          : variety;
      }
      existing.remaining += Number(ip.issued_qty || 0) - Number(ip.used_qty || 0);
      existing.items.push(ip);
      groups.set(key, existing);
    });
    return Array.from(groups.values());
  }, [selectableIssued]);

  const issuedRowsWithLot = useMemo(
    () =>
      (issuedPaddy ?? []).map((ip: any) => ({
        ...ip,
        lot: getIssuedLot(ip),
        remaining: Number(ip.issued_qty || 0) - Number(ip.used_qty || 0),
      })),
    [issuedPaddy],
  );
  const sortedIssuedRows = useMemo(
    () => sortByKey(issuedRowsWithLot, { key: issuedSortKey, direction: issuedSortDirection }),
    [issuedRowsWithLot, issuedSortKey, issuedSortDirection],
  );
  const editingIssue = issuedRowsWithLot.find((ip: any) => ip.id === editingIssuedId) ?? null;
  const runsWithLot = useMemo(
    () =>
      (runs ?? []).map((r: any) => ({
        ...r,
        lot: (r as any).paddy_batches?.paddy_intakes?.[0]?.lot_number || "",
      })),
    [runs],
  );
  const sortedRuns = useMemo(
    () => sortByKey(runsWithLot, { key: runSortKey, direction: runSortDirection }),
    [runsWithLot, runSortKey, runSortDirection],
  );

  const toggleSort = (
    key: string,
    currentKey: string | null,
    currentDirection: SortDirection,
    setKey: (value: string | null) => void,
    setDirection: (value: SortDirection) => void,
  ) => {
    if (currentKey === key) {
      if (currentDirection === "asc") {
        setDirection("desc");
      } else if (currentDirection === "desc") {
        setDirection(null);
        setKey(null);
      } else {
        setDirection("asc");
        setKey(key);
      }
    } else {
      setKey(key);
      setDirection("asc");
    }
  };

  const recordProduction = useMutation({
    onError: (e: any) => toast.error(e?.message || t("Could not issue to production")),
    mutationFn: async (godownPlans: GodownPlanRow[] = []) => {
      const selectedIssueContext =
        displayedIssuedItems.find((it: any) => it.key === productionRows[0]?.key) ?? null;
      const selectedIssueProcess = selectedIssueContext?.process ?? null;
      const selectedIssueVariety = selectedIssueContext?.variety ?? null;

      const validRows = productionRows.filter((r) => r.key && r.qty);
      if (validRows.length === 0) throw new Error(t("Select at least one batch with quantity"));

      if (!battis || battis.length === 0)
        throw new Error(t("No Batti locations available. Create a Batti under Storage first."));
      if (!selectedBatti)
        throw new Error(t("Select a shared Batti location for the production run"));
      if (!paddySilos || paddySilos.length === 0)
        throw new Error(
          t("No Paddy Silo locations available. Create a Paddy Silo under Storage first."),
        );
      if (!selectedPaddySiloIds.length)
        throw new Error(t("Select one or more paddy silos for the production run"));
      if (selectedPaddySiloRows.some((row: any) => row.capacity == null)) {
        throw new Error(
          t(
            "Selected paddy silo capacity is not set. Configure silo capacity in Storage before issuing.",
          ),
        );
      }
      if (totalIssueQty > totalSelectedPaddySiloAvailable) {
        throw new Error(
          t(
            "Selected silos cannot hold the requested quantity. Choose additional silos or reduce the issue qty.",
          ),
        );
      }

      // Validate all rows first
      if (validRows.length !== 1) throw new Error(t("Select exactly one input batch to issue."));
      const totalIssueQtyTon = validRows.reduce((sum, row) => sum + (Number(row.qty) || 0), 0);
      const totalIssueQtyQtl = toQtlFromTon(totalIssueQtyTon);
      for (const row of validRows) {
        const qtyTon = Number(row.qty) || 0;
        if (!qtyTon || qtyTon <= 0) throw new Error(t("All quantities must be positive"));
        const group = displayedIssuedItems.find((item: any) => item.key === row.key);
        if (!group) throw new Error(t("Input batch not found"));
        if (qtyTon > toTonFromQtl(group.remaining))
          throw new Error(
            t("Cannot use more than {quantity} ton remaining", { quantity: ton(group.remaining) }),
          );
      }

      // Process each row while respecting the selected silo fill order.
      const plannedPaddySiloAllocations = selectedPaddySiloAllocationPlan.map((allocation) => ({
        ...allocation,
        qtyQtl: toQtlFromTon(allocation.requestedTon),
      }));

      const shares: Array<{ issue_id: string; place_id: string; quantity: number }> = [];
      for (const row of validRows) {
        const qtyTon = Number(row.qty) || 0;
        const qtyQtl = toQtlFromTon(qtyTon);
        const group = displayedIssuedItems.find((item: any) => item.key === row.key);
        if (!group) throw new Error(t("Input batch not found"));
        if (qtyTon > toTonFromQtl(group.remaining))
          throw new Error(
            t("Cannot use more than {quantity} ton remaining", { quantity: ton(group.remaining) }),
          );

        // Work the whole split out first, so nothing is saved when it does not fit.
        const split = splitIssue(group.items as any[], plannedPaddySiloAllocations, qtyQtl);
        if (split.left > 0) {
          throw new Error(
            t(
              "Unable to allocate the requested quantity across the selected paddy silos in fill order",
            ),
          );
        }
        for (const share of split.shares) {
          shares.push({
            issue_id: String(share.issued.id),
            place_id: share.placeId,
            quantity: share.quantity,
          });
        }
      }

      // One step in the database: every place and input batch is checked first, then the
      // usage records and the "loading" marks are saved together, or nothing is.
      const { error } = await supabase.rpc("start_issue_to_production", {
        p_shares: shares,
        p_run_date: runDate,
        p_batti_id: selectedBatti || null,
        p_process: selectedIssueProcess || null,
        p_variety: selectedIssueVariety || null,
        // Saved in the same step, so a refused issue leaves no godown plan behind.
        p_godown_plans: godownPlans.length ? godownPlans : null,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(t("Paddy usage recorded"));
      godownArrivals.clear();
      godownArrivals.refresh();
      qc.invalidateQueries({ queryKey: ["issue-place-locks"] });
      qc.invalidateQueries({ queryKey: ["paddy-issued"] });
      qc.invalidateQueries({ queryKey: ["recent-runs"] });
      qc.invalidateQueries({ queryKey: ["storage-paddy-silos"] });
      qc.invalidateQueries({ queryKey: ["storage-paddy-silo-varieties"] });
      qc.invalidateQueries({ queryKey: ["storage-paddy-silos-issue"] });
      qc.invalidateQueries({ queryKey: ["storage-places"] });
      qc.invalidateQueries({ queryKey: ["storage-places-mill"] });
      qc.invalidateQueries({ queryKey: ["silos-storage-places"] });
      setProductionRows([]);
      setSelectedBatti("");
      qc.invalidateQueries({ refetchType: "all" });
      setSelectedPaddySiloIds([]);
      setSelectedPaddySilo("");
      setSelectedAlternatePaddySilo("");
    },
  });

  const togglePaddySiloSelection = (siloId: string) => {
    const silo = (uniquePaddySilos ?? []).find((item: any) => String(item.id) === String(siloId));
    // A place that is loading, unloading, running or held by another move cannot take another load.
    const busy = busyReason({
      activity: silo?.activity_status,
      dryingStatus: silo?.drying_status,
      lockWorkflow: lockByPlace.get(String(siloId)) ?? null,
    });
    // A place already picked can still be taken off the list.
    if (busy && !selectedPaddySiloIds.includes(String(siloId))) {
      toast.error(
        t("{place} is busy: {reason}", {
          place: String(silo?.name || t("This place")),
          reason: busy,
        }),
      );
      return;
    }

    setSelectedPaddySiloIds((current) => {
      const normalized = String(siloId);
      const exists = current.includes(normalized);
      const next = exists ? current.filter((id) => id !== normalized) : [...current, normalized];
      setSelectedPaddySilo(next[0] ?? "");
      return next;
    });
  };

  const selectedProductionKey = productionRows[0]?.key || null;
  const selectedProductionQty = productionRows[0]?.qty || "";
  const selectedProductionGroup = useMemo(
    () => displayedIssuedItems.find((item: any) => item.key === selectedProductionKey) ?? null,
    [displayedIssuedItems, selectedProductionKey],
  );

  const selectedProductionProcess = selectedProductionGroup?.process
    ? sentenceCaseProcess(selectedProductionGroup.process).trim()
    : "";
  const selectedProductionVariety = selectedProductionGroup?.variety?.trim() ?? "";

  // Paddy issued into a godown names its lot and variety, like every other arrival there.
  const godownArrivals = useGodownArrivals();
  const issueGodownEntries = useMemo<GodownArrivalEntry[]>(
    () =>
      selectedPaddySiloAllocationPlan.flatMap((allocation) => {
        const place = (uniquePaddySilos ?? []).find(
          (item: any) => String(item.id) === allocation.id,
        );
        if (!isGodown(place?.type)) return [];
        return [
          {
            key: allocation.id,
            godown: { id: allocation.id, name: allocation.name },
            product: "paddy" as const,
            lockProduct: true,
            variety: selectedProductionVariety,
            quantity: allocation.requestedTon,
          },
        ];
      }),
    [selectedPaddySiloAllocationPlan, uniquePaddySilos, selectedProductionVariety],
  );

  const selectedAlternatePaddySiloVarieties = useMemo(() => {
    const raw = paddySiloVarietyById.get(String(selectedAlternatePaddySilo)) ?? "";
    return raw
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean);
  }, [paddySiloVarietyById, selectedAlternatePaddySilo]);

  const selectedAlternatePaddySiloProcesses = useMemo(() => {
    const raw = paddySiloProcessById.get(String(selectedAlternatePaddySilo)) ?? "";
    return raw
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean);
  }, [paddySiloProcessById, selectedAlternatePaddySilo]);

  const primarySiloHasHoldingBatch = Number(selectedPaddySiloRow?.quantity || 0) > 0;
  const alternateSiloHasHoldingBatch = Number(selectedAlternatePaddySiloRow?.quantity || 0) > 0;

  const primaryVarietyMismatch = Boolean(
    primarySiloHasHoldingBatch &&
    selectedProductionVariety &&
    selectedPaddySiloVarieties.length > 0 &&
    !selectedPaddySiloVarieties.includes(selectedProductionVariety),
  );
  const primaryProcessMismatch = Boolean(
    primarySiloHasHoldingBatch &&
    selectedProductionProcess &&
    selectedPaddySiloProcesses.length > 0 &&
    !selectedPaddySiloProcesses.includes(selectedProductionProcess),
  );
  const primarySiloMismatch = primaryVarietyMismatch || primaryProcessMismatch;

  const alternateVarietyMismatch = Boolean(
    alternateSiloHasHoldingBatch &&
    selectedAlternatePaddySilo &&
    selectedProductionVariety &&
    selectedAlternatePaddySiloVarieties.length > 0 &&
    !selectedAlternatePaddySiloVarieties.includes(selectedProductionVariety),
  );
  const alternateProcessMismatch = Boolean(
    alternateSiloHasHoldingBatch &&
    selectedAlternatePaddySilo &&
    selectedProductionProcess &&
    selectedAlternatePaddySiloProcesses.length > 0 &&
    !selectedAlternatePaddySiloProcesses.includes(selectedProductionProcess),
  );
  const alternateSiloMismatch = alternateVarietyMismatch || alternateProcessMismatch;

  const hasSiloMismatch = primarySiloMismatch || alternateSiloMismatch;
  const hasValidProductionRows = productionRows.some((row) => Boolean(row.key && row.qty));
  // A row asking for more than its input batch has left cannot be issued.
  const overIssuedKeys = new Set(
    productionRows
      .filter((row) => {
        const group = displayedIssuedItems.find((item: any) => item.key === row.key);
        return group && Number(row.qty) > toTonFromQtl(group.remaining) + 0.0005;
      })
      .map((row) => row.key),
  );
  const isProductionDisabled =
    recordProduction.isPending ||
    !selectedBatti ||
    !selectedPaddySiloIds.length ||
    !hasValidProductionRows ||
    overIssuedKeys.size > 0;

  const updateIssuedBatch = useMutation({
    mutationFn: async ({
      issue,
      newQty,
      newName,
      newLot,
    }: {
      issue: any;
      newQty: number;
      newName: string;
      newLot: string;
    }) => {
      if (!Number.isFinite(newQty) || newQty <= 0)
        throw new Error(t("Issued quantity must be a positive number"));
      if (Number(issue.used_qty || 0) > 0)
        throw new Error(t("Cannot edit an issued batch after production has started"));

      const oldIssuedQty = Number(issue.issued_qty || 0);
      if (newQty !== oldIssuedQty) {
        const batchResult = await supabase
          .from("paddy_batches")
          .select("id, remaining_qtl, status")
          .eq("id", issue.batch_id)
          .maybeSingle();
        if (batchResult.error) throw batchResult.error;
        const batch = batchResult.data;
        if (!batch) throw new Error(t("Source batch not found"));

        const currentRemaining = Number(batch.remaining_qtl || 0);
        const newRemaining = currentRemaining + oldIssuedQty - newQty;
        if (newRemaining < 0)
          throw new Error(t("Issued quantity cannot exceed available batch quantity"));

        const updateBatchPayload: any = { remaining_qtl: newRemaining };
        if (batch.status === "in_production" && newRemaining > 0) {
          updateBatchPayload.status = "available";
        }

        const { error: updateBatchError } = await supabase
          .from("paddy_batches")
          .update(updateBatchPayload)
          .eq("id", batch.id);
        if (updateBatchError) throw updateBatchError;
      }

      const updatePayload: any = {
        issued_qty: newQty,
        issue_name: newName,
        issued_at: new Date().toISOString(),
      };

      const { error: updateIssuedError } = await supabase
        .from("paddy_issued_for_production")
        .update(updatePayload)
        .eq("id", issue.id);
      if (updateIssuedError) throw updateIssuedError;

      const intakeRecords = Array.isArray(issue.paddy_batches?.paddy_intakes)
        ? issue.paddy_batches.paddy_intakes
        : issue.paddy_batches?.paddy_intakes
          ? [issue.paddy_batches.paddy_intakes]
          : [];
      const targetIntake = intakeRecords[0];
      if (targetIntake && targetIntake.id) {
        const { error: updateLotError } = await supabase
          .from("paddy_intakes")
          .update({
            lot_number: (newLot || "").trim() || null,
          })
          .eq("id", targetIntake.id);
        if (updateLotError) throw updateLotError;
      }
    },
    onSuccess: () => {
      toast.success(t("Issued batch updated"));
      qc.invalidateQueries({ queryKey: ["paddy-issued"] });
      setEditingIssuedId(null);
    },
    onError: (e: any) => toast.error(e.message),
  });

  const deleteIssuedBatch = useMutation({
    mutationFn: async (issue: any) => {
      if (Number(issue.used_qty || 0) > 0)
        throw new Error(t("Cannot delete an issued batch after production has started"));

      const batchResult = await supabase
        .from("paddy_batches")
        .select("id, remaining_qtl, status")
        .eq("id", issue.batch_id)
        .maybeSingle();
      if (batchResult.error) throw batchResult.error;
      const batch = batchResult.data;
      if (!batch) throw new Error(t("Source batch not found"));

      const currentRemaining = Number(batch.remaining_qtl || 0);
      const newRemaining = currentRemaining + Number(issue.issued_qty || 0);
      const updateBatchPayload: any = { remaining_qtl: newRemaining };
      if (batch.status === "in_production" && newRemaining > 0) {
        updateBatchPayload.status = "available";
      }

      const { error: updateBatchError } = await supabase
        .from("paddy_batches")
        .update(updateBatchPayload)
        .eq("id", batch.id);
      if (updateBatchError) throw updateBatchError;

      const { error: deleteError } = await supabase
        .from("paddy_issued_for_production")
        .delete()
        .eq("id", issue.id);
      if (deleteError) throw deleteError;
    },
    onSuccess: () => {
      toast.success(t("Issued batch deleted"));
      qc.invalidateQueries({ queryKey: ["paddy-issued"] });
      setEditingIssuedId(null);
    },
    onError: (e: any) => toast.error(e.message),
  });

  return (
    <div className="max-w-7xl mx-auto">
      <PageHeader
        title={t("Issue to Production")}
        description={t("Issue selected paddy batches to the production manager.")}
        actions={<Button onClick={() => setIssuedDialogOpen(true)}>{t("Issued Batches")}</Button>}
      />
      <Dialog open={issuedDialogOpen} onOpenChange={setIssuedDialogOpen}>
        <DialogContent className="max-w-4xl max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t("Issued Batches")}</DialogTitle>
          </DialogHeader>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("Batch Number")}</TableHead>
                <TableHead>{t("Owner")}</TableHead>
                <TableHead>{t("Process")}</TableHead>
                <TableHead>{t("Variety")}</TableHead>
                <TableHead>{t("Lot")}</TableHead>
                <TableHead className="text-right">{t("Issued (ton)")}</TableHead>
                <TableHead className="text-right">{t("Used (ton)")}</TableHead>
                <TableHead className="text-right">{t("Remaining (ton)")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {sortedIssuedRows.map((ip: any) => {
                const remaining = Number(ip.issued_qty || 0) - Number(ip.used_qty || 0);
                const issuedBatchLabel = ip.issue_name || ip.paddy_batches?.batch_number || "—";
                return (
                  <Fragment key={ip.id}>
                    <TableRow
                      className={adjustmentsOfIssue(ip.id).length > 0 ? "border-b-0" : undefined}
                    >
                      <TableCell className="font-mono text-sm">{issuedBatchLabel}</TableCell>
                      <TableCell className="text-sm">{ip.paddy_batches?.owner_name}</TableCell>
                      <TableCell>
                        <Badge
                          variant="secondary"
                          className="bg-primary/10 text-primary-foreground border-primary/20"
                        >
                          {sentenceCaseProcess(normalizeProcess(ip.process))}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant="secondary"
                          className="bg-emerald/10 text-emerald-900 border-emerald-200"
                        >
                          {ip.paddy_batches?.variety || "Unknown"}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-sm font-mono">{getIssuedLot(ip) || "—"}</TableCell>
                      <TableCell className="text-right font-mono text-sm">
                        {ton(ip.issued_qty || 0)}
                      </TableCell>
                      <TableCell className="text-right font-mono text-sm">
                        {ton(ip.used_qty || 0)}
                      </TableCell>
                      <TableCell
                        className={`text-right font-mono text-sm ${remaining > 0 ? "text-green-600" : "text-gray-400"}`}
                      >
                        {ton(remaining)}
                      </TableCell>
                    </TableRow>
                    {issueAdjustmentRow(ip.id)}
                  </Fragment>
                );
              })}
            </TableBody>
          </Table>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIssuedDialogOpen(false)}>
              {t("Close")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <div className="mb-6">
        <DirectToPlantUnloads />
      </div>
      <Card className="p-6 mb-6">
        <h2 className="font-semibold text-lg mb-4">{t("Issue to Production")}</h2>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!isProductionDisabled) {
              const godownProblem = godownArrivals.problem(issueGodownEntries);
              if (godownProblem) {
                toast.error(godownProblem);
                return;
              }
              setConfirmDialogOpen(true);
            }
          }}
          className="space-y-4"
        >
          <div>
            <Label>{t("Run Date")}</Label>
            <Input
              type="date"
              value={runDate}
              onChange={(e) => setRunDate(e.target.value)}
              className="mt-1"
            />
          </div>

          <div className="space-y-3">
            <div className="rounded-md border p-2 space-y-2">
              {displayedIssuedItems.length === 0 ? (
                <div className="text-sm text-muted-foreground">
                  {t("No issued batches available.")}
                </div>
              ) : (
                <div className="space-y-4">
                  {displayedIssuedItems.map((group: any) => {
                    const remaining = group.remaining;
                    const existingRow = productionRows.find((row) => row.key === group.key);
                    const hasSelection = Boolean(selectedProductionKey);
                    const isSelected = group.key === selectedProductionKey;
                    return (
                      <div key={group.key} className="rounded-md border p-4">
                        <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
                          <div>
                            <div className="font-medium text-sm">
                              {group.issueName}
                              {group.lot ? (
                                <span className="text-xs font-normal text-muted-foreground">
                                  {" "}
                                  {t("· Lot")} {group.lot}
                                </span>
                              ) : null}
                            </div>
                            <div className="mt-2 flex flex-wrap gap-2">
                              <Badge
                                variant="secondary"
                                className="bg-sky-100 text-sky-900 border-sky-200 ring-1 ring-sky-100"
                              >
                                {t("Process:")}{" "}
                                {group.process ? sentenceCaseProcess(group.process) : "—"}
                              </Badge>
                              <Badge
                                variant="secondary"
                                className="bg-emerald-100 text-emerald-900 border-emerald-200 ring-1 ring-emerald-100"
                              >
                                {t("Variety:")} {group.variety || "Unknown"}
                              </Badge>
                            </div>
                            <div className="mt-3 text-sm text-muted-foreground">
                              {t("Remaining issued quantity:")} {ton(remaining)}
                            </div>
                          </div>
                          <div className="w-full max-w-xs">
                            <Label>{t("Quantity to issue (ton)")}</Label>
                            <Input
                              type="number"
                              step="0.001"
                              value={existingRow?.qty ?? ""}
                              disabled={Boolean(
                                selectedProductionKey && selectedProductionKey !== group.key,
                              )}
                              onFocus={() => {
                                setSelectedInputBatchKey(group.key);
                                setProductionRows([
                                  { key: group.key, qty: existingRow?.qty ?? "" },
                                ]);
                              }}
                              onChange={(e) => {
                                const qty = e.target.value;
                                setSelectedInputBatchKey(group.key);
                                setProductionRows([{ key: group.key, qty }]);
                              }}
                              max={toTonFromQtl(remaining)}
                              placeholder={
                                selectedProductionKey && selectedProductionKey !== group.key
                                  ? "Select this batch to change qty"
                                  : undefined
                              }
                              className="h-9 text-sm"
                            />
                            {overIssuedKeys.has(group.key) ? (
                              <p className="mt-1 text-xs text-destructive" role="alert">
                                {t("Cannot use more than {quantity} ton remaining", {
                                  quantity: ton(remaining),
                                })}
                              </p>
                            ) : null}
                            {selectedProductionKey !== group.key ? (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => {
                                  setSelectedInputBatchKey(group.key);
                                  setProductionRows([
                                    { key: group.key, qty: existingRow?.qty ?? "" },
                                  ]);
                                }}
                                className="mt-2"
                              >
                                {t("Select this batch")}
                              </Button>
                            ) : (
                              <div className="mt-2 text-xs text-sky-700">
                                {t("Selected input batch")}
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
            <div className="grid gap-4 md:grid-cols-1">
              <div className="space-y-2">
                <Label>{t("Process and storage options")}</Label>
                <div className="text-sm text-muted-foreground">
                  {t("Choose the shared Batti and select paddy silos in fill order.")}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="text-sm font-medium">{t("View:")}</div>
                <Button
                  type="button"
                  size="sm"
                  variant={siloViewMode === "graphics" ? "secondary" : "outline"}
                  onClick={() => setSiloViewMode("graphics")}
                >
                  {t("Graphics")}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={siloViewMode === "boxes" ? "secondary" : "outline"}
                  onClick={() => setSiloViewMode("boxes")}
                >
                  {t("Boxes")}
                </Button>
              </div>
            </div>

            <div className="space-y-2">
              <Label>{t("Selected Paddy Silos (fill order)")}</Label>
              {paddySilosError ? (
                <div
                  role="alert"
                  className="rounded border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
                  data-testid="issue-places-error"
                >
                  {t("Could not load the places.")} {paddySilosError.message}
                </div>
              ) : (uniquePaddySilos ?? []).length > 0 ? (
                <div className="grid gap-1 grid-cols-[repeat(auto-fit,minmax(200px,1fr))]">
                  {uniquePaddySilos?.map((s: any) => {
                    const isSelected = selectedPaddySiloIds.includes(String(s.id));
                    const selectionOrder = isSelected
                      ? selectedPaddySiloIds.indexOf(String(s.id)) + 1
                      : null;
                    // The card itself refuses a busy place and says why.
                    return renderPaddySiloCard(s, isSelected, selectionOrder, () =>
                      togglePaddySiloSelection(String(s.id)),
                    );
                  })}
                </div>
              ) : (
                <div className="text-sm text-muted-foreground">{t("No paddy silos available")}</div>
              )}
              {selectedPaddySiloIds.length > 0 ? (
                <div className="space-y-1 text-xs text-muted-foreground">
                  <div className="font-medium text-slate-700">{t("Fill order:")}</div>
                  <div className="flex flex-wrap gap-2">
                    {selectedPaddySiloIds.map((id, index) => {
                      const row = (uniquePaddySilos ?? []).find(
                        (s: any) => String(s.id) === String(id),
                      );
                      const allocation = selectedPaddySiloAllocationPlan.find(
                        (item) => item.id === String(id),
                      );
                      const fillLabel = allocation ? ` ${ton(allocation.requestedTon)}` : "";
                      return (
                        <Badge
                          key={id}
                          variant="secondary"
                          className="bg-sky-100 text-sky-900 border-sky-200"
                        >
                          {index + 1}. {row?.name || "Silo"} {t("- will be filled with:")}{" "}
                          {allocation ? ton(allocation.requestedTon) : "0 ton"}
                        </Badge>
                      );
                    })}
                  </div>
                  <div>
                    {selectedPaddySiloAllocationPlan.length > 0 ? (
                      <span>
                        {t("Planned allocation:")}{" "}
                        {selectedPaddySiloAllocationPlan
                          .map((item) => `${item.name} ${ton(item.requestedTon)}`)
                          .join(" • ")}
                      </span>
                    ) : (
                      <span>{t("No allocation yet")}</span>
                    )}
                  </div>
                </div>
              ) : null}
              {issueGodownEntries.map((entry) => (
                <div key={entry.key}>{godownArrivals.fields(entry)}</div>
              ))}
              {selectedPaddySiloRow ? (
                <div className="text-xs text-muted-foreground">
                  {selectedPaddySiloHasCapacity ? (
                    <>
                      {t("Available capacity:")} {ton(selectedPaddySiloAvailable ?? 0)}
                    </>
                  ) : (
                    <>
                      <span className="font-semibold">{t("Capacity not set.")}</span>{" "}
                      {t("Configure this silo in Storage before issuing.")}
                    </>
                  )}
                </div>
              ) : null}
            </div>
            <div className="space-y-2">
              <Label>{t("Primary Batti")}</Label>
              {(uniqueBattis ?? []).length > 0 ? (
                <div className="grid gap-1 grid-cols-[repeat(auto-fit,minmax(300px,1fr))]">
                  {uniqueBattis?.map((b: any) => {
                    const isSelected = String(b.id) === String(selectedBatti);

                    return (
                      <Card
                        key={b.id}
                        className={`p-0.5 cursor-pointer transition hover:shadow-lg ${isSelected ? "border border-primary bg-primary/10" : "border border-border bg-white"}`}
                        onClick={() => setSelectedBatti(b.id)}
                      >
                        <div className="flex items-start justify-between gap-1">
                          <div>
                            <div className="text-xs font-semibold leading-tight">{b.name}</div>
                            <div className="text-[10px] text-muted-foreground">{t("Batti")}</div>
                          </div>
                          <div className="text-[10px] text-muted-foreground">
                            {isSelected ? "Selected" : ""}
                          </div>
                        </div>
                      </Card>
                    );
                  })}
                </div>
              ) : (
                <div className="text-sm text-muted-foreground">{t("No battis available")}</div>
              )}
            </div>
          </div>

          <Button type="submit" size="lg" className="w-full" disabled={isProductionDisabled}>
            {recordProduction.isPending ? "Issuing..." : "Issue to Production"}
          </Button>
        </form>
      </Card>

      <Dialog open={confirmDialogOpen} onOpenChange={setConfirmDialogOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>{t("Confirm production issue")}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 text-sm">
            <div>
              <div className="text-xs uppercase tracking-wide text-muted-foreground">
                {t("Run date")}
              </div>
              <div className="mt-1 font-semibold">{runDate}</div>
            </div>
            <div>
              <div className="text-xs uppercase tracking-wide text-muted-foreground">
                {t("Input batch")}
              </div>
              <div className="mt-1 font-semibold">
                {selectedProductionGroup?.issueName || selectedProductionGroup?.lot || "—"}
              </div>
              {selectedProductionGroup?.lot ? (
                <div className="text-muted-foreground">
                  {t("Lot")} {selectedProductionGroup.lot}
                </div>
              ) : null}
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                {selectedProductionGroup?.process ? (
                  <div className="rounded-2xl border border-border bg-slate-50 px-2 py-1 text-[10px] leading-snug">
                    <div className="uppercase tracking-wide text-muted-foreground">
                      {t("Process")}
                    </div>
                    <div className="mt-1 font-medium text-[11px]">
                      {sentenceCaseProcess(selectedProductionGroup.process)}
                    </div>
                  </div>
                ) : null}
                {selectedProductionGroup?.variety ? (
                  <div className="rounded-2xl border border-border bg-slate-50 px-2 py-1 text-[10px] leading-snug">
                    <div className="uppercase tracking-wide text-muted-foreground">
                      {t("Variety")}
                    </div>
                    <div className="mt-1 font-medium text-[11px]">
                      {selectedProductionGroup.variety}
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <div className="rounded-2xl border border-border bg-slate-50 px-2 py-2 text-[10px] leading-snug">
                <div className="uppercase tracking-wide text-muted-foreground">
                  {t("Quantity to issue")}
                </div>
                <div className="mt-1 font-semibold text-[12px]">
                  {ton(toQtlFromTon(Number(selectedProductionQty) || 0))}
                </div>
              </div>
              <div className="rounded-2xl border border-border bg-slate-50 p-2 space-y-2 text-[10px] leading-snug">
                <div>
                  <div className="uppercase tracking-wide text-muted-foreground">
                    {t("Primary allocation")}
                  </div>
                  <div className="mt-1 font-semibold text-[12px]">
                    {paddySiloById.get(selectedPaddySilo) || "—"}
                    {selectedPaddySiloAllocationPlan[0]
                      ? ` - will be filled with: ${ton(selectedPaddySiloAllocationPlan[0].requestedTon)}`
                      : ""}
                  </div>
                  <div className="text-muted-foreground text-[10px]">
                    {t("Batti:")} {battiById.get(selectedBatti) || "—"}
                  </div>
                </div>
                <div className="grid gap-2 sm:grid-cols-1 lg:grid-cols-2">
                  {selectedPaddySiloVarieties.length > 0 ? (
                    <div className="rounded-2xl border border-border bg-white px-2 py-1 text-[10px] leading-snug">
                      <div className="uppercase tracking-wide text-muted-foreground">
                        {t("Variety")}
                      </div>
                      <div className="mt-1 font-medium text-[11px]">
                        {selectedPaddySiloVarieties.join(", ")}
                      </div>
                    </div>
                  ) : null}
                  {selectedPaddySiloProcesses.length > 0 ? (
                    <div className="rounded-2xl border border-border bg-white px-2 py-1 text-[10px] leading-snug">
                      <div className="uppercase tracking-wide text-muted-foreground">
                        {t("Process")}
                      </div>
                      <div className="mt-1 font-medium text-[11px]">
                        {selectedPaddySiloProcesses.join(", ")}
                      </div>
                    </div>
                  ) : null}
                  <div className="rounded-2xl border border-border bg-white px-2 py-1 text-[10px] leading-snug">
                    <div className="uppercase tracking-wide text-muted-foreground">
                      {t("Current silo qty")}
                    </div>
                    <div className="mt-1 font-medium text-[11px]">
                      {ton(toQtlFromTon(Number(selectedPaddySiloRow?.quantity || 0)))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
            {showAlternateAllocation && selectedAlternatePaddySilo ? (
              <div className="rounded-2xl border border-border bg-slate-50 p-3">
                <div className="text-xs uppercase tracking-wide text-muted-foreground">
                  {t("Alternate allocation")}
                </div>
                <div className="mt-1 font-semibold">
                  {paddySiloById.get(selectedAlternatePaddySilo) || "—"}
                </div>
                <div className="text-muted-foreground">
                  {t("Batti:")}{" "}
                  {battiById.get(selectedAlternateBatti) || battiById.get(selectedBatti) || "—"}
                </div>
              </div>
            ) : null}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmDialogOpen(false)}>
              {t("Cancel")}
            </Button>
            <Button
              onClick={() => {
                setConfirmDialogOpen(false);
                const targetSiloIds = Array.from(
                  new Set(
                    [
                      ...selectedPaddySiloIds,
                      showAlternateAllocation ? selectedAlternatePaddySilo : "",
                    ].filter(Boolean),
                  ),
                );
                void mismatchGuard.run(
                  godownArrivals.guard(
                    {
                      movement: "Issue to paddy silo",
                      incoming: issueIncomingLots(selectedProductionGroup),
                      destinations: targetSiloIds.map((id) => ({
                        id,
                        name: String(paddySiloById.get(id) || "Paddy silo"),
                        inside: lotsFromInventory(paddySiloInventoryById.get(String(id)) ?? []),
                      })),
                    },
                    issueGodownEntries,
                  ),
                  () =>
                    recordProduction.mutateAsync(
                      godownArrivals.plans(
                        issueGodownEntries,
                        "Issue to Production",
                        selectedProductionGroup?.items?.[0]?.batch_id ?? null,
                      ),
                    ),
                );
              }}
              disabled={recordProduction.isPending}
            >
              {recordProduction.isPending ? "Issuing..." : "Confirm issue"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {mismatchGuard.dialog}

      {/* Loading activities (Paddy Silos) */}
      <Card className="p-6 mb-6">
        <h2 className="font-semibold text-lg mb-4">{t("Loading")}</h2>
        {loadingSilosError ? (
          <div
            role="alert"
            className="rounded border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
            data-testid="issue-loading-error"
          >
            {t("Could not load the loads in progress.")} {loadingSilosError.message}
          </div>
        ) : loadingByIssue && loadingByIssue.length > 0 ? (
          <div className="space-y-4">
            {loadingByIssue.map((group: any, groupIndex: number) => {
              const issue = group.issue;
              const batchLabel = normalizeIssueName(issue?.issue_name || "INPUT BATCH");
              const processLabel = issue?.process || group.allocations?.[0]?.loading_process || "—";
              const varietyLabel =
                issue?.paddy_batches?.variety || group.allocations?.[0]?.loading_variety || "—";
              const battiNames = Array.from(
                new Set(
                  (group.allocations || []).map(
                    (a: any) => battiById.get(a.loading_batti_id) || "—",
                  ),
                ),
              );
              return (
                <Card
                  key={group.issueId ? String(group.issueId) : `no-issue-${groupIndex}`}
                  className="p-4"
                >
                  <div className="flex items-start justify-between">
                    <div>
                      <div className="font-medium text-sm">{batchLabel}</div>
                      <div className="text-xs text-muted-foreground">
                        {battiNames.join(", ")} · {sentenceCaseProcess(processLabel)} ·{" "}
                        {varietyLabel}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {t("Total:")} {ton(group.totalQtyQtl || 0)} {t("· Issued:")}{" "}
                        {issue?.issued_at ? fmtDate(new Date(issue.issued_at)) : "—"}
                      </div>
                    </div>
                  </div>

                  <div className="mt-3 grid grid-cols-1 md:grid-cols-2 gap-3">
                    {(group.allocations || []).map((s: any) => (
                      <div
                        key={s.id}
                        className="flex gap-3 rounded border border-border p-3 bg-background"
                      >
                        {/* The place in its own shape, filled to what it will hold once this load is in. */}
                        <SiloDisplayGraphic
                          id={`issue-loading-${s.id}`}
                          type={s.type || "paddy_silo"}
                          fill={
                            Number(s.capacity) > 0
                              ? Math.min(
                                  100,
                                  Math.round(
                                    ((Number(s.quantity || 0) + Number(s.loading_qty_qtl || 0)) /
                                      Number(s.capacity)) *
                                      100,
                                  ),
                                )
                              : 0
                          }
                          className="h-[96px] w-[68px] shrink-0"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex justify-between items-start">
                            <div className="font-mono text-sm">{s.name}</div>
                            <div className="text-sm font-mono">{ton(s.loading_qty_qtl || 0)}</div>
                          </div>
                          <div className="text-xs text-muted-foreground mt-1">
                            {t("Status:")} {(s.activity_status || "—").toUpperCase()}{" "}
                            {s.loading_qty_qtl ? `(${ton(s.loading_qty_qtl)})` : ""}
                          </div>
                          <div className="text-xs text-muted-foreground mt-1">
                            {t("Started:")}{" "}
                            {s.loading_started_at ? fmtDate(new Date(s.loading_started_at)) : "—"}
                          </div>
                          <div className="text-xs text-muted-foreground mt-1">
                            {t("Loaded:")} {s.loaded_at ? fmtDate(new Date(s.loaded_at)) : "—"}
                          </div>
                          <div className="mt-3 flex gap-2">
                            {s.activity_status === "loading" ? (
                              <Button
                                size="sm"
                                onClick={async () => {
                                  try {
                                    await flushTransferAdjustments();
                                    const { error: loadingError } = await supabase.rpc(
                                      "complete_silo_loading",
                                      { silo_id: s.id, expected_issue_id: s.loading_issue_id },
                                    );
                                    if (loadingError) throw loadingError;
                                    toast.success(t("Marked as holding"));
                                    // The load now sits in that place: Plant, Silos and Sales read it from their own lists.
                                    qc.invalidateQueries({ refetchType: "all" });
                                    qc.invalidateQueries({
                                      queryKey: ["paddy-silo-loading"],
                                      refetchType: "all",
                                    });
                                    qc.invalidateQueries({ queryKey: ["transfer-adjustments"] });
                                    qc.invalidateQueries({
                                      queryKey: ["storage-paddy-silos"],
                                      refetchType: "all",
                                    });
                                    qc.invalidateQueries({
                                      queryKey: ["storage-paddy-silos-issue"],
                                      refetchType: "all",
                                    });
                                    qc.invalidateQueries({
                                      queryKey: ["storage-places"],
                                      refetchType: "all",
                                    });
                                    qc.invalidateQueries({
                                      queryKey: ["silos-storage-places"],
                                      refetchType: "all",
                                    });
                                    qc.invalidateQueries({
                                      queryKey: ["storage-places-mill"],
                                      refetchType: "all",
                                    });
                                    qc.invalidateQueries({
                                      queryKey: [
                                        "paddy-issued-loading-issues",
                                        loadingSilos
                                          ?.map((ss: any) => ss.loading_issue_id)
                                          .filter(Boolean),
                                      ],
                                    });
                                  } catch (err: any) {
                                    toast.error(err?.message || "Failed to complete loading");
                                  }
                                }}
                              >
                                {t("Complete")}
                              </Button>
                            ) : null}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="mt-3">
                    <ActiveTransferAdjustments
                      workflow="issue_to_production"
                      workflowId={group.issueId}
                      sourceTypes={["batti"]}
                      destinations={(group.allocations || [])
                        .filter((s: any) => s.activity_status === "loading")
                        .map((s: any) => ({
                          id: String(s.id),
                          name: String(s.name),
                          quantity: Number(s.loading_qty_qtl || 0),
                          room: roomLeft(s, s.loading_qty_qtl),
                        }))}
                    />
                  </div>
                </Card>
              );
            })}
          </div>
        ) : (
          <div className="text-sm text-muted-foreground">
            {t("No paddy silos currently loading.")}
          </div>
        )}
      </Card>

      {/* Issued Paddy Table */}
      <Card className="p-6 mb-6">
        <h2 className="font-semibold text-lg mb-4">{t("Issued Paddy Batches")}</h2>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t("Batch Number")}</TableHead>
              <TableHead>{t("Owner")}</TableHead>
              <TableHead>{t("Process")}</TableHead>
              <TableHead>{t("Variety")}</TableHead>
              <TableHead>
                <TableSortHeader
                  label={t("Lot")}
                  sortKey="lot"
                  currentSort={{ key: issuedSortKey, direction: issuedSortDirection }}
                  onSort={(key) =>
                    toggleSort(
                      key,
                      issuedSortKey,
                      issuedSortDirection,
                      setIssuedSortKey,
                      setIssuedSortDirection,
                    )
                  }
                />
              </TableHead>
              <TableHead className="text-right">{t("Issued (ton)")}</TableHead>
              <TableHead className="text-right">{t("Used (ton)")}</TableHead>
              <TableHead className="text-right">{t("Remaining (ton)")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {sortedIssuedRows.map((ip: any) => {
              const remaining = Number(ip.issued_qty || 0) - Number(ip.used_qty || 0);
              const issuedBatchLabel = ip.issue_name || ip.paddy_batches?.batch_number || "—";
              return (
                <Fragment key={ip.id}>
                  <TableRow
                    className={adjustmentsOfIssue(ip.id).length > 0 ? "border-b-0" : undefined}
                  >
                    <TableCell className="font-mono text-sm">{issuedBatchLabel}</TableCell>
                    <TableCell className="text-sm">{ip.paddy_batches?.owner_name}</TableCell>
                    <TableCell>
                      <Badge
                        variant="secondary"
                        className="bg-primary/10 text-primary-foreground border-primary/20"
                      >
                        {sentenceCaseProcess(normalizeProcess(ip.process))}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant="secondary"
                        className="bg-emerald/10 text-emerald-900 border-emerald-200"
                      >
                        {ip.paddy_batches?.variety || "Unknown"}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-sm font-mono">{getIssuedLot(ip) || "—"}</TableCell>
                    <TableCell className="text-right font-mono text-sm">
                      {ton(ip.issued_qty || 0)}
                    </TableCell>
                    <TableCell className="text-right font-mono text-sm">
                      {ton(ip.used_qty || 0)}
                    </TableCell>
                    <TableCell
                      className={`text-right font-mono text-sm ${remaining > 0 ? "text-green-600" : "text-gray-400"}`}
                    >
                      {ton(remaining)}
                    </TableCell>
                  </TableRow>
                  {issueAdjustmentRow(ip.id)}
                </Fragment>
              );
            })}
          </TableBody>
        </Table>
      </Card>

      {/* Recent Runs */}
      <Card className="p-6">
        <h2 className="font-semibold text-lg mb-4">{t("Recent Runs")}</h2>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>
                <TableSortHeader
                  label={t("Batch")}
                  sortKey="paddy_batches.batch_number"
                  currentSort={{ key: runSortKey, direction: runSortDirection }}
                  onSort={(key) =>
                    toggleSort(
                      key,
                      runSortKey,
                      runSortDirection,
                      setRunSortKey,
                      setRunSortDirection,
                    )
                  }
                />
              </TableHead>
              <TableHead>
                <TableSortHeader
                  label={t("Lot")}
                  sortKey="lot"
                  currentSort={{ key: runSortKey, direction: runSortDirection }}
                  onSort={(key) =>
                    toggleSort(
                      key,
                      runSortKey,
                      runSortDirection,
                      setRunSortKey,
                      setRunSortDirection,
                    )
                  }
                />
              </TableHead>
              <TableHead>{t("Batti")}</TableHead>
              <TableHead>{t("Date")}</TableHead>
              <TableHead className="text-right">{t("Paddy Used")}</TableHead>
              <TableHead className="text-right">{t("Rice")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {sortedRuns.map((r: any) => (
              <TableRow key={r.id}>
                <TableCell className="font-mono text-sm">{r.paddy_batches?.batch_number}</TableCell>
                <TableCell className="text-sm font-mono">
                  {(r as any).paddy_batches?.paddy_intakes?.[0]?.lot_number || "—"}
                </TableCell>
                <TableCell className="text-sm">{battiById.get(r.batti_id) ?? "-"}</TableCell>
                <TableCell className="text-sm">{fmtDate(r.run_date)}</TableCell>
                <TableCell className="text-right font-mono text-sm">
                  {ton(r.paddy_used_qtl)}
                </TableCell>
                <TableCell className="text-right font-mono text-sm">{ton(r.rice_qtl)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
    </div>
  );
}

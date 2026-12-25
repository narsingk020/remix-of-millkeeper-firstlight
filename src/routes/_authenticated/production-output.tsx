import { createFileRoute, Link } from "@tanstack/react-router";
import { defaultProcessKey } from "@/lib/processes";
import { useProcesses } from "@/lib/use-processes";
import { Fragment, useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/db";
import { PageHeader } from "@/components/page-header";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { StorageActivityCard } from "@/components/storage-activity-card";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "sonner";
import { useLanguage } from "@/lib/language";
import { ton, fmtDate, fmtDateTime, pct, sentenceCaseProcess } from "@/lib/format";
import { buildRiceEntries } from "@/lib/inventory";
import { Info, Check, Pencil, Trash2, ArrowRight } from "lucide-react";
import { sortByKey, SortDirection, paginate } from "@/lib/table-utils";
import { TableSortHeader } from "@/components/table-sort-header";
import { PaginationControls } from "@/components/pagination-controls";

export const Route = createFileRoute("/_authenticated/production-output")({
  head: () => ({ meta: [{ title: "Mill Output — Rice Mill Ops" }] }),
  component: Page,
});

type RunRow = {
  id: string;
  batch_id: string;
  run_date: string;
  paddy_used_qtl: number;
  rice_qtl: number;
  recovery_pct: number | null;
  rice_silo_id: string | null;
  paddy_batches: {
    batch_number: string;
    owner_name: string;
    variety?: string | null;
    paddy_intakes?: Array<{ lot_number?: string | null }> | null;
  } | null;
  paddy_issued_for_production?: {
    id?: string;
    issue_name?: string | null;
    issued_by_email?: string | null;
    issued_at?: string | null;
    issued_qty?: number | null;
    process?: string | null;
  } | null;
};

type AvailableRiceRow = {
  run_id: string;
  input_batch_label: string;
  owner_name: string;
  rice_silo_id: string | null;
  rice_silo_name: string | null;
  original_qty: number;
  sold_qty: number;
  used_in_polishing_qty: number;
  available_qty: number;
  paddy_batch_details: Array<{ batch_number: string; owner_name: string; lot: string }>;
};

function formatInputBatchDisplay(
  issueName?: string | null,
  lots?: Array<string | null | undefined>,
) {
  const cleanedName = (issueName || "").trim() || "Input Batch";
  const uniqueLots = Array.from(
    new Set((lots || []).filter((lot): lot is string => Boolean((lot || "").trim()))),
  );
  return uniqueLots.length > 0
    ? `${cleanedName} (Lot No. ${uniqueLots.join(", Lot No. ")})`
    : cleanedName;
}

function Page() {
  const { t } = useLanguage();
  useProcesses();
  const qc = useQueryClient();
  const [tab, setTab] = useState("paddy-output");
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortDirection, setSortDirection] = useState<SortDirection>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [selectedInputBatch, setSelectedInputBatch] = useState<{
    key: string;
    issueName: string;
    displayLabel: string;
    issuedByEmail: string | null;
    issuedAt: string | null;
    issuedQty: number | null;
    totalPaddyUsed: number;
    batchDetails: Array<{
      id: string;
      batchNumber: string;
      ownerName: string;
      lot: string;
      paddyUsed: number;
      riceQty: number;
      runDate: string;
    }>;
  } | null>(null);

  const { data: riceSilos } = useQuery({
    queryKey: ["storage-rice-silos"],
    queryFn: async () =>
      (
        await supabase
          .from("storage_places")
          .select(
            "id, name, quantity, capacity, activity_status, loading_qty_qtl, drying_qty, drying_status, unloading_qty, loading_started_at, loaded_at, drying_started_at, drying_completed_at",
          )
          .eq("type", "rice_silo")
          .order("name")
      ).data ?? [],
  });

  const riceSiloById = useMemo(
    () => new Map((riceSilos ?? []).map((s: any) => [s.id, s.name])),
    [riceSilos],
  );

  const { data: runs } = useQuery({
    queryKey: ["runs-all"],
    queryFn: async () =>
      ((
        await supabase
          .from("production_runs")
          .select(
            "*, paddy_batches(batch_number, owner_name, variety, paddy_intakes(lot_number)), paddy_issued_for_production!paddy_issued_for_production_id(id, issue_name, issued_by_email, issued_at, issued_qty, process), rice_silo_id",
          )
          .order("created_at", { ascending: false })
          .limit(50)
      ).data ?? []) as RunRow[],
  });

  // Fetch mill-issued batches (created via Issue to Mill) that still have remaining quantity
  const { data: millIssuedPending } = useQuery({
    queryKey: ["mill-issued-pending"],
    queryFn: async () => {
      const { data } = await supabase
        .from("paddy_issued_for_production")
        .select("*, paddy_batches(batch_number, owner_name, paddy_intakes(lot_number))")
        .ilike("issue_name", "MILL BATCH %")
        .gt("issued_qty", 0)
        .order("issued_at", { ascending: false });
      const rows = data ?? [];
      if (!rows.length) return [];
      // Exclude any mill-issued records that already have rice_batches created against them
      const ids = rows.map((r: any) => r.id).filter(Boolean);
      const { data: rb } = await supabase
        .from("rice_batches")
        .select("mill_issued_id")
        .in("mill_issued_id", ids);
      const haveRiceBatch = new Set(((rb ?? []) as any[]).map((r: any) => r.mill_issued_id));
      return rows.filter((r: any) => !haveRiceBatch.has(r.id));
    },
  });

  const pending = (runs ?? []).filter((r) => {
    const issueName = String((r.paddy_issued_for_production as any)?.issue_name || "").trim();
    return Number(r.rice_qtl) === 0 && issueName.toUpperCase().startsWith("MILL BATCH");
  });
  const completedRuns = (runs ?? []).filter((r) => {
    const issueName = String((r.paddy_issued_for_production as any)?.issue_name || "").trim();
    return Number(r.rice_qtl) > 0 && issueName.toUpperCase().startsWith("MILL BATCH");
  });

  const millIssuedPendingOnly = useMemo(() => {
    return (millIssuedPending ?? []).filter((issued: any) => {
      const issueName = String(issued?.issue_name || "").trim();
      return issueName.toUpperCase().startsWith("MILL BATCH");
    });
  }, [millIssuedPending]);

  const pendingGroups = useMemo(() => {
    const map = new Map<
      string,
      {
        issueName: string;
        processLabel: string;
        lots: Set<string>;
        displayLabel: string;
        totalPaddyUsed: number;
        ownerName: string;
        runIds: string[];
        runs: RunRow[];
      }
    >();

    pending.forEach((run) => {
      const issueName =
        (run.paddy_issued_for_production as any)?.issue_name?.trim() || "Input Batch";
      const process = (run.paddy_issued_for_production as any)?.process || defaultProcessKey();
      const processLabel = sentenceCaseProcess(process);
      const lot = ((run.paddy_batches as any)?.paddy_intakes?.[0]?.lot_number || "").trim();
      const key = `${issueName}||${process}`;
      const existing = map.get(key) ?? {
        issueName,
        processLabel,
        displayLabel: "",
        totalPaddyUsed: 0,
        ownerName: run.paddy_batches?.owner_name || "—",
        runIds: [] as string[],
        runs: [] as RunRow[],
        lots: new Set<string>(),
      };

      if (lot) {
        existing.lots.add(lot);
      }
      existing.displayLabel = formatInputBatchDisplay(issueName, Array.from(existing.lots));
      existing.totalPaddyUsed += Number(run.paddy_used_qtl || 0);
      existing.runIds.push(run.id);
      existing.runs.push(run);
      map.set(key, existing);
    });

    // Include mill-issued records that may not have production_runs yet
    (millIssuedPendingOnly ?? []).forEach((issued: any) => {
      const issueName = (issued.issue_name || "").trim() || "Input Batch";
      const process = (issued.process || defaultProcessKey()).toString();
      const combinedKey = `${issueName}||${process}`;
      if (map.has(combinedKey)) return; // prefer existing run-based groups

      const lot = ((issued.paddy_batches as any)?.paddy_intakes?.[0]?.lot_number || "").trim();
      const owner = (issued.paddy_batches as any)?.owner_name || "—";
      // Use issued_qty directly since no production_run has been created yet
      const remaining = Number(issued.issued_qty || 0);

      const syntheticRunId = `mill-${issued.id}`;
      const syntheticRun: RunRow = {
        id: syntheticRunId,
        batch_id: issued.batch_id,
        run_date: new Date().toISOString(),
        paddy_used_qtl: remaining,
        rice_qtl: 0,
        recovery_pct: null,
        rice_silo_id: null,
        paddy_batches: issued.paddy_batches ?? null,
        paddy_issued_for_production: {
          id: issued.id,
          issue_name: issued.issue_name,
          issued_by_email: issued.issued_by_email,
          issued_at: issued.issued_at,
          issued_qty: issued.issued_qty,
        },
      } as RunRow;

      const processLabel = sentenceCaseProcess(process);
      const existing = {
        issueName,
        processLabel,
        lots: new Set<string>(lot ? [lot] : []),
        displayLabel: formatInputBatchDisplay(issueName, lot ? [lot] : []),
        totalPaddyUsed: remaining,
        ownerName: owner,
        runIds: [syntheticRunId],
        runs: [syntheticRun],
      };
      map.set(combinedKey, existing);
    });
    return Array.from(map.values());
  }, [pending, millIssuedPendingOnly]);

  const completedInputBatches = useMemo(() => {
    const groups = new Map<
      string,
      {
        key: string;
        issueName: string;
        processLabel: string;
        lotDisplay: string;
        displayLabel: string;
        totalPaddyUsed: number;
        totalRice: number;
        recoveryPct: number | null;
        batchDetails: Array<{
          id: string;
          batchNumber: string;
          ownerName: string;
          lot: string;
          paddyUsed: number;
          riceQty: number;
          runDate: string;
        }>;
        lots: Set<string>;
        issuedByEmail: string | null;
        issuedAt: string | null;
        issuedQty: number | null;
      }
    >();

    completedRuns.forEach((run) => {
      const lot = ((run.paddy_batches as any)?.paddy_intakes?.[0]?.lot_number || "").trim();
      const issueName =
        (run.paddy_issued_for_production as any)?.issue_name?.trim() || "Input Batch";
      const key = issueName;
      const existing = groups.get(key) ?? {
        key,
        issueName,
        processLabel: sentenceCaseProcess(
          (run.paddy_issued_for_production as any)?.process || defaultProcessKey(),
        ),
        lotDisplay: "",
        displayLabel: issueName,
        totalPaddyUsed: 0,
        totalRice: 0,
        recoveryPct: null as number | null,
        batchDetails: [] as Array<{
          id: string;
          batchNumber: string;
          ownerName: string;
          lot: string;
          paddyUsed: number;
          riceQty: number;
          runDate: string;
        }>,
        lots: new Set<string>(),
        issuedByEmail: null as string | null,
        issuedAt: null as string | null,
        issuedQty: null as number | null,
      };

      if (lot) {
        existing.lots.add(lot);
      }
      existing.lotDisplay =
        existing.lots.size > 0 ? Array.from(existing.lots).join(", ") : "No Lot";
      existing.displayLabel = formatInputBatchDisplay(issueName, Array.from(existing.lots));
      existing.totalPaddyUsed += Number(run.paddy_used_qtl || 0);
      existing.totalRice += Number(run.rice_qtl || 0);
      existing.recoveryPct =
        existing.totalPaddyUsed > 0 ? (existing.totalRice / existing.totalPaddyUsed) * 100 : null;
      const issued = run.paddy_issued_for_production as any;
      if (!existing.issuedByEmail) existing.issuedByEmail = issued?.issued_by_email || null;
      if (!existing.issuedAt) existing.issuedAt = issued?.issued_at || null;
      if (existing.issuedQty == null) existing.issuedQty = issued?.issued_qty ?? null;
      existing.batchDetails.push({
        id: run.id,
        batchNumber: run.paddy_batches?.batch_number || "—",
        ownerName: run.paddy_batches?.owner_name || "—",
        lot: lot || "No Lot",
        paddyUsed: Number(run.paddy_used_qtl || 0),
        riceQty: Number(run.rice_qtl || 0),
        runDate: run.run_date,
      });
      groups.set(key, existing);
    });

    return Array.from(groups.values());
  }, [completedRuns]);

  const sortedCompleted = sortByKey(completedInputBatches, {
    key: sortKey,
    direction: sortDirection,
  });

  const pageSize = 15;
  const { items: pageItems, total, totalPages } = paginate(sortedCompleted, currentPage, pageSize);

  const handleSort = (newKey: string) => {
    if (sortKey === newKey) {
      if (sortDirection === "asc") {
        setSortDirection("desc");
      } else if (sortDirection === "desc") {
        setSortDirection(null);
        setSortKey(null);
      }
    } else {
      setSortKey(newKey);
      setSortDirection("asc");
    }
    setCurrentPage(1);
  };

  return (
    <div className="max-w-6xl mx-auto">
      <PageHeader
        title={t("Mill Output")}
        description={t("Record the rice produced for each issued mill batch.")}
      />

      <Tabs value={tab} onValueChange={setTab} className="w-full">
        <TabsList className="grid w-full grid-cols-2">
          <TabsTrigger value="paddy-output">{t("Out from Mill")}</TabsTrigger>
          <TabsTrigger value="rice">{t("Rice")}</TabsTrigger>
        </TabsList>

        <TabsContent value="paddy-output" className="space-y-6">
          <h3 className="font-semibold mb-3">
            {t("Awaiting output (")}
            {pendingGroups.length})
          </h3>
          {pendingGroups.length === 0 ? (
            <Card className="p-6 text-sm text-muted-foreground mb-8">
              {t("No production runs awaiting output entry.")}
            </Card>
          ) : (
            <div className="space-y-4 mb-8">
              {pendingGroups.map((group) => (
                <PendingInputBatchEditor
                  key={group.issueName}
                  group={group}
                  riceSilos={riceSilos ?? []}
                  onSaved={() => qc.invalidateQueries()}
                />
              ))}
            </div>
          )}

          <h3 className="font-semibold mb-3">{t("Recent completed runs")}</h3>
          <Card>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>
                    <TableSortHeader
                      label={t("Input Batch")}
                      sortKey="displayLabel"
                      currentSort={{ key: sortKey, direction: sortDirection }}
                      onSort={handleSort}
                    />
                  </TableHead>
                  <TableHead>{t("Process")}</TableHead>
                  <TableHead>{t("Lot No.")}</TableHead>
                  <TableHead className="text-right">
                    <TableSortHeader
                      label={t("Paddy")}
                      sortKey="totalPaddyUsed"
                      currentSort={{ key: sortKey, direction: sortDirection }}
                      onSort={handleSort}
                    />
                  </TableHead>
                  <TableHead className="text-right">
                    <TableSortHeader
                      label={t("Rice")}
                      sortKey="totalRice"
                      currentSort={{ key: sortKey, direction: sortDirection }}
                      onSort={handleSort}
                    />
                  </TableHead>
                  <TableHead className="text-right">
                    <TableSortHeader
                      label={t("Recovery")}
                      sortKey="recoveryPct"
                      currentSort={{ key: sortKey, direction: sortDirection }}
                      onSort={handleSort}
                    />
                  </TableHead>
                  <TableHead></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {pageItems.map((group) => (
                  <TableRow key={group.key} className="hover:bg-muted/40">
                    <TableCell className="text-xs">{group.displayLabel}</TableCell>
                    <TableCell className="text-xs">{group.processLabel}</TableCell>
                    <TableCell className="text-xs font-mono">{group.lotDisplay}</TableCell>
                    <TableCell className="text-right font-mono tabular-nums">
                      {ton(group.totalPaddyUsed)}
                    </TableCell>
                    <TableCell className="text-right font-mono tabular-nums">
                      {ton(group.totalRice)}
                    </TableCell>
                    <TableCell className="text-right font-mono tabular-nums">
                      {group.recoveryPct ? pct(group.recoveryPct) : "—"}
                    </TableCell>
                    <TableCell className="text-xs text-right">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setSelectedInputBatch(group)}
                        className="h-8 px-2"
                      >
                        <Info className="h-4 w-4" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
                {pageItems.length === 0 && (
                  <TableRow>
                    <TableCell
                      colSpan={6}
                      className="text-center text-muted-foreground py-6 text-sm"
                    >
                      {t("No completed runs.")}
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
            {totalPages > 1 && (
              <PaginationControls
                currentPage={currentPage}
                totalPages={totalPages}
                total={total}
                itemsPerPage={pageSize}
                onPageChange={setCurrentPage}
              />
            )}
          </Card>

          <Dialog
            open={!!selectedInputBatch}
            onOpenChange={(open) => !open && setSelectedInputBatch(null)}
          >
            <DialogContent className="max-w-2xl">
              <DialogHeader>
                <DialogTitle>
                  {t("Input batch info —")} {selectedInputBatch?.displayLabel}
                </DialogTitle>
              </DialogHeader>
              <div className="space-y-4">
                <div className="rounded-lg border border-border bg-muted/50 p-4 space-y-2">
                  <div className="text-sm font-medium">{t("Batch created")}</div>
                  <div className="text-xs text-muted-foreground">
                    {t("Issued by:")}{" "}
                    <span className="font-medium text-foreground">
                      {selectedInputBatch?.issuedByEmail || "—"}
                    </span>
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {t("Issued at:")}{" "}
                    <span className="font-mono">
                      {selectedInputBatch?.issuedAt ? fmtDate(selectedInputBatch.issuedAt) : "—"}
                    </span>
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {t("Issued quantity:")}{" "}
                    <span className="font-mono">
                      {selectedInputBatch?.issuedQty != null
                        ? ton(selectedInputBatch.issuedQty)
                        : "—"}
                    </span>
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {t("Total recorded paddy used in production:")}{" "}
                    <span className="font-mono">
                      {selectedInputBatch?.totalPaddyUsed != null
                        ? ton(selectedInputBatch.totalPaddyUsed)
                        : "—"}
                    </span>
                  </div>
                </div>
                <div className="rounded-lg border border-border bg-muted/50 p-4 space-y-3">
                  <div className="text-sm font-medium">
                    {t("Paddy batches in this input batch")}
                  </div>
                  {selectedInputBatch?.batchDetails.map((detail) => (
                    <div key={detail.id} className="rounded-md border p-3 space-y-1 bg-white/80">
                      <div className="font-medium text-sm">{detail.batchNumber}</div>
                      <div className="text-xs text-muted-foreground">
                        {detail.ownerName} {t("· Lot No.")} {detail.lot || "—"}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {t("Used in production on:")}{" "}
                        <span className="font-mono">{fmtDate(detail.runDate)}</span>
                      </div>
                      <div className="text-xs font-mono text-muted-foreground">
                        {t("Paddy used:")} {ton(detail.paddyUsed)} {t("· Rice:")}{" "}
                        {ton(detail.riceQty)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </DialogContent>
          </Dialog>
        </TabsContent>

        <TabsContent value="rice" className="space-y-6">
          <RicePanel />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function RicePanel() {
  const { t } = useLanguage();
  const qc = useQueryClient();
  const [subtab, setSubtab] = useState("view");
  const [selectedRiceBatch, setSelectedRiceBatch] = useState<any>(null);
  const [selectedBatchToCompleteId, setSelectedBatchToCompleteId] = useState<string>("");

  const { data: riceBatchesRaw } = useQuery({
    queryKey: ["rice-batches-all"],
    queryFn: async () =>
      ((
        await supabase
          .from("rice_batches")
          .select("*, mill_issued_id")
          .order("created_at", { ascending: true })
      ).data ?? []) as any[],
  });
  const { data: riceSilos } = useQuery({
    queryKey: ["storage-rice-silos"],
    queryFn: async () =>
      (
        await supabase
          .from("storage_places")
          .select("id, name, quantity, capacity")
          .eq("type", "rice_silo")
          .order("name")
      ).data ?? [],
  });

  // Enrich rice batches with silo info
  const riceBatches = useMemo(() => {
    return (riceBatchesRaw ?? []).map((rb: any) => {
      const silo = (riceSilos ?? []).find((s: any) => s.id === rb.rice_silo_id);
      return {
        ...rb,
        silo_id: rb.rice_silo_id,
        silo_name: silo?.name || "—",
        silo_quantity: silo?.quantity || 0,
      };
    });
  }, [riceBatchesRaw, riceSilos]);

  // Load linked mill-issued records for rice batches so we can show process/variety when not present on RB
  const millIssuedMapQuery = useQuery({
    queryKey: [
      "rice-batches-mill-issued",
      riceBatches?.map((r: any) => r.mill_issued_id).join(","),
    ],
    enabled: Boolean(riceBatches && riceBatches.length > 0),
    queryFn: async () => {
      const ids = Array.from(
        new Set((riceBatches ?? []).map((r: any) => r.mill_issued_id).filter(Boolean)),
      );
      if (ids.length === 0) return {};
      const { data } = await supabase
        .from("paddy_issued_for_production")
        .select("id, process, issued_qty, paddy_batches(id, variety)")
        .in("id", ids);
      const map: Record<string, any> = {};
      (data ?? []).forEach((row: any) => (map[row.id] = row));
      return map;
    },
  });

  const millIssuedMap = millIssuedMapQuery.data ?? {};

  return (
    <div>
      <Tabs value={subtab} onValueChange={setSubtab} className="w-full">
        <TabsList className="grid grid-cols-3 gap-2">
          <TabsTrigger value="view">{t("View")}</TabsTrigger>
          <TabsTrigger value="issue">{t("Issue to Polish")}</TabsTrigger>
          <TabsTrigger value="unload">{t("Unload to Silo")}</TabsTrigger>
        </TabsList>

        <TabsContent value="view">
          <Card>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("Rice Batch")}</TableHead>
                  <TableHead>{t("Process")}</TableHead>
                  <TableHead>{t("Variety")}</TableHead>
                  <TableHead className="text-right">{t("Quantity")}</TableHead>
                  <TableHead className="text-right">{t("Remaining")}</TableHead>
                  <TableHead>{t("Location")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(riceBatches ?? []).map((rb: any) => (
                  <TableRow key={rb.id} className="hover:bg-muted/40">
                    <TableCell className="font-mono">{rb.batch_number}</TableCell>
                    {(() => {
                      const millIssued = millIssuedMap ? millIssuedMap[rb.mill_issued_id] : null;
                      const processVal = rb.process || millIssued?.process;
                      const varietyFromIssued =
                        millIssued?.paddy_batches?.variety ??
                        (Array.isArray(millIssued?.paddy_batches)
                          ? millIssued?.paddy_batches?.[0]?.variety
                          : undefined);
                      const varietyVal = rb.variety || varietyFromIssued || rb.grade;
                      return (
                        <>
                          <TableCell>
                            {processVal ? sentenceCaseProcess(processVal) : "—"}
                          </TableCell>
                          <TableCell>{varietyVal || "—"}</TableCell>
                        </>
                      );
                    })()}
                    <TableCell className="text-right font-mono">{ton(rb.quantity_qtl)}</TableCell>
                    <TableCell className="text-right font-mono">{ton(rb.remaining_qtl)}</TableCell>
                    <TableCell>
                      {rb.rice_silo_id
                        ? (riceSilos ?? []).find((s: any) => s.id === rb.rice_silo_id)?.name
                        : "—"}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
        </TabsContent>

        <TabsContent value="issue">
          <Card className="p-4">
            <h3 className="font-semibold mb-2">{t("Issue Rice Batch to Polisher")}</h3>
            <IssueToPolisherForm
              riceBatches={riceBatches ?? []}
              riceSilos={riceSilos ?? []}
              millIssuedMap={millIssuedMapQuery.data ?? {}}
              onSaved={() => qc.invalidateQueries()}
              onIssued={(batchId) => {
                setSelectedBatchToCompleteId(batchId);
                setSubtab("unload");
              }}
            />
          </Card>
        </TabsContent>

        <TabsContent value="unload">
          <Card className="p-4">
            <h3 className="font-semibold mb-2">
              {t("Unload Polishing Batch to Final Rice Silos")}
            </h3>
            <CompletePolishingBatchForm
              onSaved={() => qc.invalidateQueries()}
              initialBatchId={selectedBatchToCompleteId}
            />
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}

function IssueToPolisherForm({
  riceBatches,
  riceSilos,
  millIssuedMap,
  onSaved,
  onIssued,
}: {
  riceBatches: any[];
  riceSilos: any[];
  millIssuedMap?: Record<string, any>;
  onSaved: () => void;
  onIssued?: (batchId: string) => void;
}) {
  const { t } = useLanguage();
  const qc = useQueryClient();
  const [selectedSiloIds, setSelectedSiloIds] = useState<Set<string>>(new Set());
  const [inputQty, setInputQty] = useState("");
  const [selectedPolishers, setSelectedPolishers] = useState<Set<string>>(new Set());
  const [selectedFinalSiloId, setSelectedFinalSiloId] = useState("");
  const [plannedDestinations, setPlannedDestinations] = useState<
    Array<{ finalRiceSiloId: string; finalRiceSiloName: string; sequence_no: number }>
  >([]);
  const [showConfirm, setShowConfirm] = useState(false);
  const [inlineError, setInlineError] = useState<string | null>(null);

  const { data: finalRiceSilos } = useQuery({
    queryKey: ["storage-final-rice-silos"],
    queryFn: async () =>
      (
        await supabase
          .from("storage_places")
          .select("id, name, quantity, capacity")
          .eq("type", "final_rice_silo")
          .order("name")
      ).data ?? [],
  });

  const qtyNum = Number(inputQty || 0);
  const selectedSilos = (riceSilos ?? []).filter((s: any) => selectedSiloIds.has(s.id));
  const selectedPolisherCount = selectedPolishers.size;

  // Get polishers from storage_places
  const { data: polishers } = useQuery({
    queryKey: ["storage-polishers"],
    queryFn: async () =>
      (
        await supabase
          .from("storage_places")
          .select("id, name, quantity")
          .eq("type", "polisher")
          .order("name")
      ).data ?? [],
  });

  const batchesInSelectedSilo = useMemo(() => {
    const ids = Array.from(selectedSiloIds);
    if (ids.length === 0) return [] as any[];
    return (riceBatches ?? [])
      .filter((rb: any) => ids.includes(String(rb.rice_silo_id)) && Number(rb.remaining_qtl) > 0)
      .sort(
        (a: any, b: any) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime(),
      );
  }, [selectedSiloIds, riceBatches]);

  const totalAvailable = useMemo(
    () => batchesInSelectedSilo.reduce((s: number, b: any) => s + Number(b.remaining_qtl || 0), 0),
    [batchesInSelectedSilo],
  );
  const hasNoStock = Boolean(
    selectedSiloIds && selectedSiloIds.size > 0 && batchesInSelectedSilo.length === 0,
  );

  const allocationRows = useMemo(() => {
    let remaining = qtyNum;
    return batchesInSelectedSilo.map((batch: any) => {
      const avail = Number(batch.remaining_qtl || 0);
      const allocatedQty = remaining > 0 ? Math.min(avail, remaining) : 0;
      remaining -= allocatedQty;
      return {
        ...batch,
        allocatedQty,
        remainingAfterIssue: Math.max(0, avail - allocatedQty),
      };
    });
  }, [batchesInSelectedSilo, qtyNum]);

  const issueDisabled =
    selectedSiloIds.size === 0 ||
    selectedPolisherCount === 0 ||
    qtyNum <= 0 ||
    qtyNum > totalAvailable ||
    hasNoStock ||
    plannedDestinations.length === 0;

  const save = useMutation({
    mutationFn: async (): Promise<{ batchNumber: string; batchId: string }> => {
      if (!selectedSiloIds || selectedSiloIds.size === 0)
        throw new Error(t("Select at least one rice silo"));
      if (qtyNum <= 0) throw new Error(t("Enter input quantity"));
      if (!selectedPolishers || selectedPolishers.size === 0)
        throw new Error(t("Select at least one polisher"));
      if (qtyNum > totalAvailable)
        throw new Error(t("Requested quantity exceeds silo available quantity"));
      if (plannedDestinations.length === 0)
        throw new Error(t("Plan at least one destination silo for final rice."));

      const polishingPasses = selectedPolisherCount;
      const { data: authUser } = await supabase.auth.getUser();
      const currentUserId = authUser?.user?.id ?? null;

      const { data: batchNumResult, error: batchNumErr } = await supabase.rpc(
        "generate_polish_batch_number",
      );
      if (batchNumErr) throw batchNumErr;
      const polishBatchNumber = batchNumResult as string;

      const { data: pbData, error: pbErr } = await supabase
        .from("polishing_batches")
        .insert({
          batch_number: polishBatchNumber,
          rice_batch_id: batchesInSelectedSilo[0]?.id || null,
          input_qty_qtl: qtyNum,
          status: "in_progress",
        })
        .select("id")
        .maybeSingle();
      if (pbErr) throw pbErr;
      if (!pbData?.id) throw new Error(t("Failed to create polish batch"));

      const polisherInserts = Array.from(selectedPolishers).map((id) => ({
        polishing_batch_id: pbData.id,
        polisher_id: id,
      }));
      const { error: pbpErr } = await supabase
        .from("polishing_batch_polishers")
        .insert(polisherInserts);
      if (pbpErr) throw pbpErr;

      if (plannedDestinations.length === 0)
        throw new Error(t("Plan at least one destination silo for final rice."));
      const destinationInserts = plannedDestinations.map((dest, index) => ({
        polishing_batch_id: pbData.id,
        final_rice_silo_id: dest.finalRiceSiloId,
        quantity_qtl: null,
        remaining_qty_qtl: null,
        sequence_no: index + 1,
      }));
      // Guard: check table exists to avoid obscure Supabase schema-cache errors
      const { data: _test, error: testErr } = await supabase
        .from("polishing_batch_destinations")
        .select("id")
        .limit(1)
        .maybeSingle();
      if (testErr) {
        const msg = String(testErr.message || "");
        if (
          msg.includes("Could not find the table") ||
          msg.includes('relation "polishing_batch_destinations" does not exist')
        ) {
          throw new Error(
            t(
              "Database table 'polishing_batch_destinations' is missing. Run your migrations or create the table in the DB before issuing polishing batches.",
            ),
          );
        }
        throw testErr;
      }
      const { error: destErr } = await supabase
        .from("polishing_batch_destinations")
        .insert(destinationInserts);
      if (destErr) throw destErr;

      // allocate across batches (which may belong to multiple selected silos)
      let remaining = qtyNum;
      const deductionBySilo: Record<string, number> = {};
      for (const batch of batchesInSelectedSilo) {
        if (remaining <= 0) break;
        const avail = Number(batch.remaining_qtl || 0);
        if (avail <= 0) continue;
        const allocate = Math.min(avail, remaining);

        const { error: prErr } = await supabase.from("polishing_runs").insert({
          rice_batch_id: batch.id,
          polishing_batch_id: pbData.id,
          production_run_id: null,
          process_date: new Date().toISOString().split("T")[0],
          input_rice_qty: allocate,
          output_polished_rice_qty: null,
          rice_silo_id: batch.rice_silo_id,
          user_id: currentUserId,
        });
        if (prErr) throw prErr;

        const newRem = Math.max(0, avail - allocate);
        const { error: rbErr } = await supabase
          .from("rice_batches")
          .update({ remaining_qtl: newRem })
          .eq("id", batch.id);
        if (rbErr) throw rbErr;

        deductionBySilo[String(batch.rice_silo_id)] =
          (deductionBySilo[String(batch.rice_silo_id)] || 0) + allocate;

        remaining -= allocate;
      }

      if (remaining > 0) throw new Error(t("Failed to allocate full quantity"));

      // update storage_places per-silo
      for (const siloId of Object.keys(deductionBySilo)) {
        const siloObj = (riceSilos ?? []).find((s: any) => String(s.id) === String(siloId));
        const deduct = deductionBySilo[siloId] || 0;
        const nextQty = Math.max(0, (siloObj?.quantity || 0) - deduct);
        const { error: upErr } = await supabase
          .from("storage_places")
          .update({ quantity: nextQty })
          .eq("id", siloId);
        if (upErr) throw upErr;
      }
      return { batchNumber: polishBatchNumber, batchId: pbData.id };
    },
    onSuccess: (result) => {
      toast.success(
        t("Polishing Batch {batchNumber} created successfully.", {
          batchNumber: result.batchNumber ?? "",
        }),
      );
      onSaved();
      if (result.batchId) onIssued?.(result.batchId);
      qc.invalidateQueries({ queryKey: ["rice-batches-all"] });
      qc.invalidateQueries({ queryKey: ["storage-rice-silos"] });
      setInputQty("");
      setSelectedPolishers(new Set());
      setSelectedFinalSiloId("");
      setPlannedDestinations([]);
      setShowConfirm(false);
      setInlineError(null);
      setSelectedSiloIds(new Set());
    },
    onError: (e: any) => {
      toast.error(e.message);
      setInlineError(e.message);
    },
  });

  const handleIssueClick = (e?: any) => {
    setInlineError(null);
    if (!selectedSiloIds || selectedSiloIds.size === 0)
      return setInlineError("Select at least one rice silo");
    if (qtyNum <= 0) return setInlineError("Enter input quantity");
    if (!selectedPolishers || selectedPolishers.size === 0)
      return setInlineError("Select at least one polisher");
    if (qtyNum > totalAvailable) return setInlineError("Entered quantity exceeds available stock.");
    setShowConfirm(true);
  };

  return (
    <div className="space-y-4">
      <div className="rounded-lg bg-white shadow-sm p-4">
        <div>
          <Label className="text-sm font-semibold">{t("Rice Silo")}</Label>
          {(riceSilos ?? []).length > 0 ? (
            <div className="mt-3 grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-4 gap-3">
              {(riceSilos ?? []).map((s) => {
                const inv = (riceBatches ?? [])
                  .filter(
                    (rb: any) =>
                      String(rb.rice_silo_id) === String(s.id) && Number(rb.remaining_qtl || 0) > 0,
                  )
                  .map((rb: any) => ({
                    id: rb.id,
                    quantity: Number(rb.remaining_qtl || rb.quantity_qtl || 0),
                    variety:
                      rb.variety ||
                      (millIssuedMap
                        ? millIssuedMap[rb.mill_issued_id]?.paddy_batches?.variety
                        : undefined) ||
                      "—",
                    processStage: sentenceCaseProcess(
                      (millIssuedMap ? millIssuedMap[rb.mill_issued_id]?.process : undefined) ||
                        rb.process ||
                        defaultProcessKey(),
                    ),
                    sourceLabel: rb.batch_number || "RB",
                    loadedAt: rb.created_at || null,
                  }));
                const siloProcesses = Array.from(
                  new Set(inv.map((e) => sentenceCaseProcess(e.processStage)).filter(Boolean)),
                );
                const siloVarieties = Array.from(
                  new Set(inv.map((e) => e.variety).filter((v) => v && v !== "—")),
                );
                const isSelected = selectedSiloIds.has(String(s.id));
                return (
                  <StorageActivityCard
                    key={s.id}
                    id={String(s.id)}
                    name={s.name}
                    type="Rice Silo"
                    quantity={Number(s.quantity || 0)}
                    capacity={s.capacity ?? null}
                    activity={s.activity_status}
                    loadedAtProp={s.loaded_at}
                    isSelected={isSelected}
                    onClick={() => {
                      const next = new Set(selectedSiloIds);
                      if (next.has(String(s.id))) next.delete(String(s.id));
                      else next.add(String(s.id));
                      setSelectedSiloIds(next);
                    }}
                    viewMode="graphics"
                    siloGraphicType="rice_silo"
                    graphicHeight="h-[140px]"
                    graphicWidth="w-[120px]"
                    processes={siloProcesses}
                    varieties={siloVarieties}
                    inventory={inv}
                    loading_qty_qtl={s.loading_qty_qtl}
                    drying_qty={s.drying_qty}
                    drying_status={s.drying_status}
                    unloading_qty={s.unloading_qty}
                    loading_started_at={s.loading_started_at}
                    loaded_at={s.loaded_at}
                    drying_started_at={s.drying_started_at}
                    drying_completed_at={s.drying_completed_at}
                  />
                );
              })}
            </div>
          ) : (
            <div className="text-sm text-muted-foreground mt-2">
              {t("No rice silos available.")}
            </div>
          )}
          <div className="text-xs text-muted-foreground mt-2">
            {selectedSilos && selectedSilos.length > 0
              ? `Rice Silos: ${selectedSilos.map((s) => s.name).join(", ")} • Available Stock: ${ton(totalAvailable)}`
              : "Select one or more Rice Silos to begin."}
          </div>
        </div>
      </div>

      {selectedSilos && selectedSilos.length > 0 ? (
        <>
          <div className="rounded-lg bg-white shadow-sm p-4">
            <div className="flex items-center justify-between mb-3">
              <div className="text-lg font-semibold">{t("Batches in selected silos")}</div>
              <div className="text-sm text-muted-foreground">
                {t("Total available:")} {ton(totalAvailable)}
              </div>
            </div>
            {hasNoStock ? (
              <div className="text-sm text-muted-foreground">
                {t("No rice batches are available in this silo.")}
              </div>
            ) : (
              <div className="overflow-auto max-h-72">
                <Table className="min-w-full">
                  <TableHeader className="bg-white sticky top-0">
                    <TableRow>
                      <TableHead>{t("Batch ID")}</TableHead>
                      <TableHead>{t("Variety")}</TableHead>
                      <TableHead>{t("Original Qty")}</TableHead>
                      <TableHead>{t("Remaining Qty")}</TableHead>
                      <TableHead>{t("Loaded On")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {batchesInSelectedSilo.map((b: any, i: number) => (
                      <TableRow key={b.id} className={`${i % 2 === 0 ? "bg-muted/10" : ""}`}>
                        <TableCell className="font-mono">{b.batch_number}</TableCell>
                        <TableCell>
                          {b.variety ||
                            millIssuedMap?.[b.mill_issued_id]?.paddy_batches?.variety ||
                            "—"}
                        </TableCell>
                        <TableCell className="font-mono">
                          {ton(Number(b.quantity_qtl || 0))}
                        </TableCell>
                        <TableCell className="font-mono">
                          {ton(Number(b.remaining_qtl || 0))}
                        </TableCell>
                        <TableCell>{b.created_at ? fmtDateTime(b.created_at) : "—"}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </div>

          <div className="rounded-lg bg-white shadow-sm p-4">
            <div className="text-lg font-semibold mb-3">{t("Select Polisher")}</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {polishers?.length ? (
                polishers.map((p: any) => {
                  const selected = selectedPolishers.has(p.id);
                  return (
                    <div
                      key={p.id}
                      className={`relative rounded-lg p-4 text-left border transition-colors duration-150 h-32 flex items-center justify-center ${selected ? "border-emerald-500 bg-emerald-50" : "border-border bg-white"}`}
                      onClick={() => {
                        const newSet = new Set(selectedPolishers);
                        if (newSet.has(p.id)) newSet.delete(p.id);
                        else newSet.add(p.id);
                        setSelectedPolishers(newSet);
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={selected}
                        readOnly
                        className={`absolute right-3 top-3 h-5 w-5 rounded ${selected ? "text-emerald-600 border-emerald-600 bg-emerald-100" : "text-muted-foreground border-gray-300 bg-white"}`}
                      />
                      <div className="flex flex-col items-center">
                        <div className="mb-2 text-emerald-600">
                          <svg
                            xmlns="http://www.w3.org/2000/svg"
                            width="24"
                            height="24"
                            fill="none"
                            viewBox="0 0 24 24"
                            stroke="currentColor"
                            className="lucide lucide-factory"
                          >
                            <path
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              strokeWidth="2"
                              d="M3 21V8l7-4 7 4v13"
                            />
                          </svg>
                        </div>
                        <div className="text-sm font-semibold">{p.name}</div>
                      </div>
                    </div>
                  );
                })
              ) : (
                <div className="text-sm text-muted-foreground">
                  {t("No polishers available. Add polishers in Storage.")}
                </div>
              )}
            </div>
            <div className="mt-4 text-sm text-muted-foreground">
              {t("Selected Polishers:")} {selectedPolisherCount}
            </div>
          </div>

          <div className="rounded-lg bg-white shadow-sm p-4">
            <div className="text-lg font-semibold mb-3">{t("Issue Quantity")}</div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <Input
                  type="number"
                  step="0.001"
                  value={inputQty}
                  onChange={(e) => setInputQty(e.target.value)}
                  className="h-12 rounded-lg shadow-sm bg-white"
                  placeholder={t("Enter quantity")}
                  disabled={hasNoStock}
                />
                {inlineError ? (
                  <div className="text-xs text-red-600 mt-2">{inlineError}</div>
                ) : null}
                {hasNoStock ? (
                  <div className="text-xs text-muted-foreground mt-2">
                    {t("No rice batches are available in this silo.")}
                  </div>
                ) : null}
              </div>
              <div className="rounded-lg border border-border bg-muted p-4">
                <div className="text-sm text-muted-foreground">{t("Available Stock")}</div>
                <div className="text-xl font-semibold">{ton(totalAvailable)}</div>
              </div>
            </div>
          </div>

          <div className="rounded-lg bg-white shadow-sm p-4">
            <div className="text-lg font-semibold mb-3">{t("Batch Allocation Preview")}</div>
            {qtyNum <= 0 ? (
              <div className="text-sm text-muted-foreground">
                {t("Enter an issue quantity to preview batch allocation.")}
              </div>
            ) : allocationRows.every((row) => row.allocatedQty === 0) ? (
              <div className="text-sm text-muted-foreground">
                {t("No allocation possible for the entered quantity.")}
              </div>
            ) : (
              <div className="overflow-auto max-h-64">
                <Table className="min-w-full">
                  <TableHeader className="bg-white sticky top-0">
                    <TableRow>
                      <TableHead>{t("Batch")}</TableHead>
                      <TableHead>{t("Allocated")}</TableHead>
                      <TableHead>{t("Remaining After Issue")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {allocationRows
                      .filter((row: any) => row.allocatedQty > 0)
                      .map((row: any) => (
                        <TableRow key={row.id} className="hover:bg-muted/20">
                          <TableCell className="font-mono">{row.batch_number}</TableCell>
                          <TableCell className="font-mono">{ton(row.allocatedQty)}</TableCell>
                          <TableCell className="font-mono">
                            {ton(row.remainingAfterIssue)}
                          </TableCell>
                        </TableRow>
                      ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </div>

          <div className="rounded-lg bg-white shadow-sm p-4">
            <div className="text-lg font-semibold mb-3">{t("Final Rice Destination Plan")}</div>
            <div className="grid gap-3 md:grid-cols-2">
              <div className="space-y-1">
                <Label className="text-xs">{t("Final Rice Silo")}</Label>
                {(finalRiceSilos ?? []).length > 0 ? (
                  <div className="mt-3 grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                    {(finalRiceSilos ?? []).map((s: any) => {
                      const inv = (riceBatches ?? [])
                        .filter(
                          (rb: any) =>
                            String(rb.rice_silo_id) === String(s.id) &&
                            Number(rb.remaining_qtl || 0) > 0,
                        )
                        .map((rb: any) => ({
                          id: rb.id,
                          quantity: Number(rb.remaining_qtl || rb.quantity_qtl || 0),
                          variety:
                            rb.variety ||
                            (millIssuedMap
                              ? millIssuedMap[rb.mill_issued_id]?.paddy_batches?.variety
                              : undefined) ||
                            "—",
                          processStage: sentenceCaseProcess(
                            (millIssuedMap
                              ? millIssuedMap[rb.mill_issued_id]?.process
                              : undefined) ||
                              rb.process ||
                              defaultProcessKey(),
                          ),
                          sourceLabel: rb.batch_number || "RB",
                          loadedAt: rb.created_at || null,
                        }));
                      const siloProcesses = Array.from(
                        new Set(
                          inv.map((e) => sentenceCaseProcess(e.processStage)).filter(Boolean),
                        ),
                      );
                      const siloVarieties = Array.from(
                        new Set(inv.map((e) => e.variety).filter((v) => v && v !== "—")),
                      );
                      const isPlanned = plannedDestinations.some(
                        (d) => String(d.finalRiceSiloId) === String(s.id),
                      );
                      return (
                        <StorageActivityCard
                          key={s.id}
                          id={String(s.id)}
                          name={s.name}
                          type="Final Rice Silo"
                          quantity={Number(s.quantity || 0)}
                          capacity={s.capacity ?? null}
                          isSelected={isPlanned}
                          onClick={() => {
                            if (isPlanned) {
                              setPlannedDestinations((prev) =>
                                prev
                                  .filter((d) => String(d.finalRiceSiloId) !== String(s.id))
                                  .map((d, idx) => ({ ...d, sequence_no: idx + 1 })),
                              );
                            } else {
                              setPlannedDestinations((prev) => [
                                ...prev,
                                {
                                  finalRiceSiloId: s.id,
                                  finalRiceSiloName: s.name,
                                  sequence_no: prev.length + 1,
                                },
                              ]);
                            }
                            setInlineError(null);
                          }}
                          viewMode="graphics"
                          siloGraphicType="final_rice_silo"
                          graphicHeight="h-[140px]"
                          graphicWidth="w-[120px]"
                          processes={siloProcesses}
                          varieties={siloVarieties}
                          inventory={inv}
                        />
                      );
                    })}
                  </div>
                ) : (
                  <div className="text-sm text-muted-foreground mt-2">
                    {t("No final rice silos available.")}
                  </div>
                )}
              </div>
            </div>
            {plannedDestinations.length === 0 ? (
              <div className="text-sm text-muted-foreground mt-3">
                {t(
                  "Plan one or more final rice silos now. Completed batches will allocate to these silos.",
                )}
              </div>
            ) : (
              <div className="overflow-auto max-h-48 mt-3">
                <Table className="min-w-full">
                  <TableHeader className="bg-white sticky top-0">
                    <TableRow>
                      <TableHead>{t("Sequence")}</TableHead>
                      <TableHead>{t("Final Rice Silo")}</TableHead>
                      <TableHead></TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {plannedDestinations.map((dest) => (
                      <TableRow key={dest.finalRiceSiloId} className="hover:bg-muted/20">
                        <TableCell>{dest.sequence_no}</TableCell>
                        <TableCell>{dest.finalRiceSiloName}</TableCell>
                        <TableCell>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              setPlannedDestinations((prev) =>
                                prev
                                  .filter((d) => d.finalRiceSiloId !== dest.finalRiceSiloId)
                                  .map((d, index) => ({ ...d, sequence_no: index + 1 })),
                              );
                            }}
                          >
                            {t("Remove")}
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </div>

          <div className="flex justify-end space-x-2">
            <Button
              variant="outline"
              onClick={() => {
                setInputQty("");
                setSelectedPolishers(new Set());
                setInlineError(null);
              }}
              disabled={selectedSiloIds.size === 0 || save.isPending}
            >
              {t("Reset")}
            </Button>
            <Button
              onClick={handleIssueClick}
              disabled={issueDisabled || save.isPending}
              className="inline-flex items-center gap-2 bg-emerald-600 hover:bg-emerald-700"
            >
              {t("Issue to Selected Polishers")} <ArrowRight />
            </Button>
          </div>

          <Dialog open={showConfirm} onOpenChange={(open) => setShowConfirm(open)}>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>{t("Confirm Issue")}</DialogTitle>
              </DialogHeader>
              <div className="space-y-4 py-4">
                <div>
                  {t("Issue")} {ton(qtyNum)} {t("from selected silos:")}{" "}
                  {selectedSilos.map((s) => s.name).join(", ")}?
                </div>
                <div>
                  <div className="font-semibold">{t("Rice Batches")}</div>
                  <ul className="list-disc list-inside text-sm space-y-1">
                    {allocationRows
                      .filter((row: any) => row.allocatedQty > 0)
                      .map((row: any) => (
                        <li key={row.id}>
                          {row.batch_number} → {ton(row.allocatedQty)}
                        </li>
                      ))}
                  </ul>
                </div>
                <div>
                  <div className="font-semibold">{t("Selected Polishers")}</div>
                  <ul className="list-disc list-inside text-sm space-y-1">
                    {Array.from(selectedPolishers).map((id) => {
                      const pol = polishers?.find((p: any) => p.id === id);
                      return <li key={id}>✓ {pol?.name || id}</li>;
                    })}
                  </ul>
                </div>
                <div className="text-sm font-semibold">
                  {t("Polishing Passes:")} {selectedPolisherCount}
                </div>
                <div>
                  <div className="font-semibold">{t("Final Rice Destinations")}</div>
                  {plannedDestinations.length === 0 ? (
                    <div className="text-sm text-muted-foreground">
                      {t("No destination silos planned.")}
                    </div>
                  ) : (
                    <ul className="list-disc list-inside text-sm space-y-1">
                      {plannedDestinations.map((dest) => (
                        <li key={dest.finalRiceSiloId}>{dest.finalRiceSiloName}</li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
              <div className="flex justify-end space-x-2">
                <Button variant="ghost" onClick={() => setShowConfirm(false)}>
                  {t("Cancel")}
                </Button>
                <Button
                  disabled={save.isPending}
                  onClick={() => {
                    if (save.isPending) return;
                    save.mutate();
                  }}
                >
                  {save.isPending ? "Issuing…" : "Confirm Issue"}
                </Button>
              </div>
            </DialogContent>
          </Dialog>
        </>
      ) : null}
    </div>
  );
}

function CompletePolishingBatchForm({
  onSaved,
  initialBatchId,
}: {
  onSaved: () => void;
  initialBatchId?: string;
}) {
  const { t } = useLanguage();
  const qc = useQueryClient();
  const [selectedBatchId, setSelectedBatchId] = useState(initialBatchId ?? "");
  const [destinationQtys, setDestinationQtys] = useState<Record<string, string>>({});
  const [inlineError, setInlineError] = useState<string | null>(null);

  const { data: activeBatches } = useQuery({
    queryKey: ["active-polishing-batches"],
    queryFn: async () =>
      ((
        await supabase
          .from("polishing_batches")
          .select(
            "id, batch_number, input_qty_qtl, status, polishing_batch_destinations(id, final_rice_silo_id, quantity_qtl, remaining_qty_qtl, sequence_no)",
          )
          .eq("status", "in_progress")
          .order("created_at", { ascending: true })
      ).data ?? []) as any[],
  });

  const { data: finalRiceSilos } = useQuery({
    queryKey: ["storage-final-rice-silos"],
    queryFn: async () =>
      (
        await supabase
          .from("storage_places")
          .select("id, name, quantity, capacity")
          .eq("type", "final_rice_silo")
          .order("name")
      ).data ?? [],
  });

  const finalRiceSiloNameById = useMemo(
    () => new Map<string, string>((finalRiceSilos ?? []).map((s: any) => [s.id, s.name])),
    [finalRiceSilos],
  );

  const selectedBatch =
    (activeBatches ?? []).find((batch: any) => batch.id === selectedBatchId) || null;

  useEffect(() => {
    if (initialBatchId && initialBatchId !== selectedBatchId) {
      setSelectedBatchId(initialBatchId);
    }
  }, [initialBatchId, selectedBatchId]);

  useEffect(() => {
    if (!selectedBatch) return;
    setDestinationQtys((prev) => {
      const next: Record<string, string> = {};
      (selectedBatch.polishing_batch_destinations ?? []).forEach((dest: any) => {
        next[dest.id] =
          prev[dest.id] ?? (dest.quantity_qtl != null ? String(dest.quantity_qtl) : "");
      });
      return next;
    });
  }, [selectedBatchId, selectedBatch]);

  const destinationRows = selectedBatch?.polishing_batch_destinations ?? [];
  const totalOutput = destinationRows.reduce(
    (sum: number, dest: any) => sum + Number(destinationQtys[dest.id] || 0),
    0,
  );
  const hasIncompleteDestinations = destinationRows.some(
    (dest: any) => Number(destinationQtys[dest.id] || 0) <= 0,
  );
  const canComplete = Boolean(
    selectedBatchId && destinationRows.length > 0 && totalOutput > 0 && !hasIncompleteDestinations,
  );

  const save = useMutation({
    mutationFn: async () => {
      if (!selectedBatch) throw new Error(t("Select a polishing batch to complete."));
      if (destinationRows.length === 0)
        throw new Error(t("Selected polishing batch has no planned final rice destinations."));
      if (!canComplete)
        throw new Error(t("Enter a positive quantity for each planned destination."));

      const destinationUpdates = destinationRows.map((dest: any) => {
        if (!dest.id) throw new Error(t("Invalid polishing batch destination row."));
        const quantity = Number(destinationQtys[dest.id] || 0);
        if (quantity <= 0)
          throw new Error(t("All destination quantities must be greater than zero."));
        return {
          id: dest.id,
          polishing_batch_id: selectedBatch.id,
          final_rice_silo_id: dest.final_rice_silo_id,
          quantity_qtl: quantity,
          remaining_qty_qtl: quantity,
        };
      });

      const { error: destError } = await supabase
        .from("polishing_batch_destinations")
        .upsert(destinationUpdates, { onConflict: ["id"] });
      if (destError) throw destError;

      const { data: authUser } = await supabase.auth.getUser();
      const currentUserId = authUser?.user?.id ?? null;
      const now = new Date().toISOString();

      const { error: batchError } = await supabase
        .from("polishing_batches")
        .update({
          status: "completed",
          output_qty_qtl: totalOutput,
          completed_at: now,
          completed_by: currentUserId,
        })
        .eq("id", selectedBatch.id);
      if (batchError) throw batchError;

      const siloTotals: Record<string, number> = {};
      destinationUpdates.forEach((dest: any) => {
        siloTotals[dest.final_rice_silo_id] =
          (siloTotals[dest.final_rice_silo_id] || 0) + Number(dest.quantity_qtl || 0);
      });

      // Validate final rice silo capacity before updating inventory.
      const siloIds = Object.keys(siloTotals);
      if (siloIds.length > 0) {
        const { data: siloRows, error: siloRowsError } = await supabase
          .from("storage_places")
          .select("id, quantity, capacity")
          .in("id", siloIds);
        if (siloRowsError) throw siloRowsError;

        const siloMap = new Map<string, any>();
        (siloRows ?? []).forEach((row: any) => siloMap.set(String(row.id), row));

        for (const [siloId, qty] of Object.entries(siloTotals)) {
          const siloRow = siloMap.get(String(siloId));
          if (!siloRow) throw new Error(t("Final rice silo not found while validating capacity."));
          const currentQty = Number(siloRow.quantity ?? 0);
          const capacity = siloRow.capacity;
          if (capacity == null) {
            throw new Error(
              t(
                "Capacity not set for final rice silo {silo}. Configure silo capacity in Storage before completing polishing batches.",
                { silo: String(finalRiceSiloNameById.get(siloId) ?? siloId) },
              ),
            );
          }
          if (currentQty + qty > Number(capacity)) {
            throw new Error(
              t("Silo {silo} does not have enough remaining capacity for the allocated quantity.", {
                silo: finalRiceSiloNameById.get(siloId) ?? siloId,
              }),
            );
          }
        }
      }

      for (const [siloId, qty] of Object.entries(siloTotals)) {
        const { data: siloRow, error: siloErr } = await supabase
          .from("storage_places")
          .select("quantity")
          .eq("id", siloId)
          .maybeSingle();
        if (siloErr) throw siloErr;
        const currentQty = Number(siloRow?.quantity ?? 0);
        const { error: updateSiloErr } = await supabase
          .from("storage_places")
          .update({ quantity: currentQty + qty })
          .eq("id", siloId);
        if (updateSiloErr) throw updateSiloErr;
      }

      if (totalOutput > 0) {
        const { data: inventoryRow, error: inventoryLookupError } = await supabase
          .from("inventory")
          .select("quantity_qtl")
          .eq("product", "rice")
          .maybeSingle();
        if (inventoryLookupError) throw inventoryLookupError;
        if (!inventoryRow) throw new Error(t("Rice inventory record not found."));

        const nextRiceQty = Number(inventoryRow.quantity_qtl ?? 0) + totalOutput;
        const { error: inventoryUpdateError } = await supabase
          .from("inventory")
          .update({ quantity_qtl: nextRiceQty })
          .eq("product", "rice");
        if (inventoryUpdateError) throw inventoryUpdateError;
      }
    },
    onSuccess: () => {
      toast.success(t("Polishing batch completed and final rice destinations updated."));
      onSaved();
      qc.invalidateQueries({ queryKey: ["active-polishing-batches"] });
      qc.invalidateQueries({ queryKey: ["storage-final-rice-silos"] });
      setSelectedBatchId("");
      setDestinationQtys({});
      setInlineError(null);
    },
    onError: (e: any) => {
      toast.error(e.message);
      setInlineError(e.message);
    },
  });

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="space-y-1">
          <Label className="text-xs">{t("Polishing Batch")}</Label>
          <Select value={selectedBatchId} onValueChange={(v) => setSelectedBatchId(v)}>
            <SelectTrigger className="h-12 text-sm">
              <SelectValue placeholder={t("Select a polishing batch")} />
            </SelectTrigger>
            <SelectContent>
              {(activeBatches ?? []).map((batch: any) => (
                <SelectItem key={batch.id} value={batch.id}>
                  {batch.batch_number} — {ton(batch.input_qty_qtl)} {t("input")}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="rounded-lg border border-border bg-muted p-4">
          <div className="text-sm text-muted-foreground">{t("Selected batch output")}</div>
          <div className="text-2xl font-semibold">{ton(totalOutput)}</div>
          <div className="text-xs text-muted-foreground">
            {t("Enter the final rice quantity for each destination silo.")}
          </div>
        </div>
      </div>

      {selectedBatch ? (
        <div className="rounded-lg border border-border bg-white p-4">
          <div className="mb-3 text-sm font-semibold">{t("Planned Final Rice Destinations")}</div>
          {destinationRows.length === 0 ? (
            <div className="text-sm text-muted-foreground">
              {t("No planned destinations found for this batch.")}
            </div>
          ) : (
            <div className="grid gap-4">
              {destinationRows.map((dest: any) => {
                const silo = finalRiceSilos?.find((s: any) => s.id === dest.final_rice_silo_id) ?? {
                  id: dest.final_rice_silo_id,
                  name: finalRiceSiloNameById.get(dest.final_rice_silo_id) ?? "Unknown",
                  quantity: 0,
                  capacity: null,
                };
                return (
                  <div key={dest.id} className="rounded-lg border border-border bg-white p-4">
                    <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_280px] items-start">
                      <StorageActivityCard
                        id={String(silo.id)}
                        name={silo.name}
                        type="Final Rice Silo"
                        quantity={Number(silo.quantity || 0)}
                        capacity={silo.capacity ?? null}
                        viewMode="graphics"
                        siloGraphicType="final_rice_silo"
                        graphicHeight="h-[140px]"
                        graphicWidth="w-[120px]"
                      />
                      <div className="space-y-4">
                        <div>
                          <Label className="text-xs">{t("Quantity (ton)")}</Label>
                          <Input
                            type="number"
                            step="0.001"
                            value={destinationQtys[dest.id] ?? ""}
                            onChange={(e) =>
                              setDestinationQtys((prev) => ({ ...prev, [dest.id]: e.target.value }))
                            }
                            className="h-11"
                          />
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {t("Planned destination #")}
                          {dest.sequence_no}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          {inlineError ? <div className="text-sm text-red-600 mt-3">{inlineError}</div> : null}
          <div className="mt-4 flex justify-end">
            <Button onClick={() => save.mutate()} disabled={!canComplete || save.isPending}>
              {save.isPending ? "Completing…" : "Complete Polishing Batch"}
            </Button>
          </div>
        </div>
      ) : (
        <div className="rounded-lg border border-border bg-muted/50 p-4 text-sm text-muted-foreground">
          {t("Select a polishing batch to complete and allocate the final rice quantities.")}
        </div>
      )}
    </div>
  );
}

type PendingInputBatchGroup = {
  issueName: string;
  lots: Set<string>;
  displayLabel: string;
  totalPaddyUsed: number;
  ownerName: string;
  runIds: string[];
  runs: RunRow[];
};

function PendingInputBatchEditor({
  group,
  riceSilos,
  onSaved,
}: {
  group: PendingInputBatchGroup;
  riceSilos: any[];
  onSaved: () => void;
}) {
  const { t } = useLanguage();
  const qc = useQueryClient();
  const [f, setF] = useState({ rice: "", riceSiloIds: new Set<string>() });
  const [showTimeline, setShowTimeline] = useState(false);
  const anyRunForMeta = group.runs[0] || null;
  const batchIdForMeta = anyRunForMeta?.batch_id ?? null;
  const issuedIdForMeta =
    (group.runs.find((r) => (r.paddy_issued_for_production as any)?.id) as any)
      ?.paddy_issued_for_production?.id ?? null;
  const [meta, setMeta] = useState({
    variety: String(anyRunForMeta?.paddy_batches?.variety ?? ""),
    process: String(anyRunForMeta?.paddy_issued_for_production?.process ?? ""),
  });

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        if (mounted) {
          // If we don't have variety, try to fetch from paddy_batches by batch id
          if ((!meta.variety || meta.variety === "") && batchIdForMeta) {
            const { data, error } = await supabase
              .from("paddy_batches")
              .select("variety")
              .eq("id", batchIdForMeta)
              .maybeSingle();
            if (!error && data && mounted)
              setMeta((m) => ({ ...m, variety: data.variety ?? m.variety }));
          }
          // If we don't have process, try to fetch from paddy_issued_for_production by issued id
          if ((!meta.process || meta.process === "") && issuedIdForMeta) {
            const { data, error } = await supabase
              .from("paddy_issued_for_production")
              .select("process")
              .eq("id", issuedIdForMeta)
              .maybeSingle();
            if (!error && data && mounted)
              setMeta((m) => ({ ...m, process: data.process ?? m.process }));
          }
        }
      } catch (e) {
        // silent - optional
      }
    })();
    return () => {
      mounted = false;
    };
  }, [batchIdForMeta, issuedIdForMeta]);
  const rice = +f.rice || 0;
  const recovery = rice > 0 ? (rice / (group.totalPaddyUsed || 1)) * 100 : 0;
  const inputBatchLabel = group.displayLabel;

  const batchDetails = Array.from(
    group.runs.reduce((map, run) => {
      const batchNumber = run.paddy_batches?.batch_number || "—";
      const key = batchNumber;
      const existing = map.get(key) ?? {
        batchNumber,
        ownerName: run.paddy_batches?.owner_name || "—",
        lot: ((run.paddy_batches as any)?.paddy_intakes?.[0]?.lot_number || "").trim() || "No Lot",
        totalPaddyUsed: 0,
      };
      existing.totalPaddyUsed += Number(run.paddy_used_qtl || 0);
      map.set(key, existing);
      return map;
    }, new Map<string, { batchNumber: string; ownerName: string; lot: string; totalPaddyUsed: number }>()),
  );

  const issuedRecords = Array.from(
    new Map(
      group.runs
        .filter((run) => (run.paddy_issued_for_production as any)?.id)
        .map((run) => {
          const issued = run.paddy_issued_for_production as any;
          const lot =
            ((run.paddy_batches as any)?.paddy_intakes?.[0]?.lot_number || "").trim() || "—";
          return [
            issued.id,
            {
              id: issued.id,
              issueName: issued.issue_name || "Input Batch",
              issuedByEmail: issued.issued_by_email || null,
              issuedAt: issued.issued_at || null,
              issuedQty: issued.issued_qty ?? null,
              batchNumber: run.paddy_batches?.batch_number || "—",
              lot,
            },
          ];
        }),
    ).values(),
  );

  const paddyIssuedIds = Array.from(
    new Set(
      group.runs
        .map((run) => (run.paddy_issued_for_production as any)?.id)
        .filter((id): id is string => Boolean(id)),
    ),
  );

  const { data: auditLog } = useQuery({
    queryKey: ["input-batch-timeline", paddyIssuedIds.join(",")],
    queryFn: async () => {
      if (!paddyIssuedIds.length) return [];
      const { data } = await supabase
        .from("input_batch_timeline")
        .select("*")
        .in("paddy_issued_id", paddyIssuedIds)
        .order("created_at", { ascending: false });
      return data ?? [];
    },
  });

  const productionUsageRecords = group.runs.map((run) => ({
    batchNumber: run.paddy_batches?.batch_number || "—",
    lotNumber: ((run.paddy_batches as any)?.paddy_intakes?.[0]?.lot_number || "").trim() || "—",
    runDate: run.run_date || "—",
    paddyUsed: Number(run.paddy_used_qtl || 0),
  }));

  const save = useMutation({
    mutationFn: async () => {
      if (rice <= 0) throw new Error(t("Enter rice quantity"));
      if (rice > group.totalPaddyUsed)
        throw new Error(t("Rice output cannot exceed total paddy issued for this input batch."));
      const selectedIds = Array.from((f.riceSiloIds as Set<string>) || []);
      if (!selectedIds || selectedIds.length === 0)
        throw new Error(t("Select at least one rice silo to store the rice output."));

      // Validate combined available capacity across selected silos
      let totalAvailableCapacity = 0;
      for (const id of selectedIds) {
        const silo = (riceSilos ?? []).find((rs: any) => String(rs.id) === String(id));
        if (!silo) throw new Error(t("Selected silo not found"));
        if (silo.capacity == null)
          throw new Error(
            t(
              "Capacity not set for silo {silo}. Configure silo capacity in Storage before proceeding.",
              { silo: silo.name },
            ),
          );
        const available = Math.max(0, Number(silo.capacity || 0) - Number(silo.quantity || 0));
        totalAvailableCapacity += available;
      }
      if (rice > totalAvailableCapacity)
        throw new Error(t("Requested rice exceeds combined available capacity of selected silos."));

      // 1) Create a Rice Batch linked to the originating mill-issued record (if available)
      const millIssuedId = paddyIssuedIds.length > 0 ? paddyIssuedIds[0] : null;

      // Generate next Rice Batch number (RB-001 style)
      const { data: existingNames } = await supabase.from("rice_batches").select("batch_number");
      const existingList = Array.isArray(existingNames)
        ? existingNames.map((r: any) => String(r.batch_number || ""))
        : [];
      const nextIndex = Math.max(
        1,
        ...existingList.map((name: string) => {
          const match = String(name || "")
            .trim()
            .toUpperCase()
            .match(/RB[-\s]?(\d+)/);
          return match ? Number(match[1]) + 1 : 1;
        }),
      );
      const batchNumber = `RB-${String(nextIndex).padStart(3, "0")}`;

      const now = new Date().toISOString();
      const firstSiloId = selectedIds[0] || null;
      const { data: createdRiceBatch, error: rbErr } = await supabase
        .from("rice_batches")
        .insert({
          batch_number: batchNumber,
          quantity_qtl: rice,
          remaining_qtl: rice,
          grade: null,
          variety: meta.variety || anyRunForMeta?.paddy_batches?.variety || null,
          process: meta.process || anyRunForMeta?.paddy_issued_for_production?.process || null,
          status: "available",
          rice_silo_id: firstSiloId || null,
          polish_count: 0,
          created_at: now,
          updated_at: now,
          mill_issued_id: millIssuedId,
        })
        .select("id")
        .single();
      if (rbErr) throw rbErr;

      // 2) Allocate the rice into the selected silos in order, filling each until capacity or rice exhausted
      let remaining = rice;
      for (const id of selectedIds) {
        if (remaining <= 0) break;
        const { data: siloRow, error: siloErr } = await supabase
          .from("storage_places")
          .select("quantity, capacity")
          .eq("id", id)
          .maybeSingle();
        if (siloErr) throw siloErr;
        const currentQty = Number(siloRow?.quantity ?? 0);
        const cap = siloRow?.capacity != null ? Number(siloRow.capacity) : null;
        const avail = cap != null ? Math.max(0, cap - currentQty) : Infinity;
        const allocate = Math.min(avail, remaining);
        if (allocate > 0) {
          const { error: upErr } = await supabase
            .from("storage_places")
            .update({ quantity: currentQty + allocate })
            .eq("id", id);
          if (upErr) throw upErr;
        }
        remaining -= allocate;
      }

      // 3) Update individual production_runs for reporting (distribute rice proportionally as before)
      const totalPaddy = group.totalPaddyUsed || 1;
      let remainingRice = rice;
      const updates = group.runs.map(async (run, index) => {
        const proportion = Number(run.paddy_used_qtl || 0) / totalPaddy;
        const runRice =
          index === group.runs.length - 1
            ? remainingRice
            : Math.round(rice * proportion * 1000) / 1000;
        remainingRice -= runRice;

        // Only update real production_runs where `id` is a valid UUID (skip synthetic placeholders)
        if (!/^[0-9a-fA-F-]{36}$/.test(String(run.id || ""))) {
          return;
        }

        const { error } = await supabase
          .from("production_runs")
          .update({
            rice_qtl: runRice,
            rice_silo_id: firstSiloId,
          })
          .eq("id", run.id);
        if (error) throw error;
      });
      await Promise.all(updates);
    },
    onSuccess: () => {
      toast.success(t("Output recorded for input batch"));
      if (onSaved) onSaved();
      // Ensure relevant queries refresh so the pending group is removed
      qc.invalidateQueries({ queryKey: ["runs-all"] });
      qc.invalidateQueries({ queryKey: ["rice-batches-all"] });
      qc.invalidateQueries({ queryKey: ["storage-rice-silos"] });
      qc.invalidateQueries({ queryKey: ["mill-issued-pending"] });
    },
    onError: (e: any) => toast.error(e.message),
  });

  return (
    <Card className="p-5">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-start gap-3">
          <div>
            <div className="flex items-center gap-3">
              <div className="font-mono text-primary text-sm">{inputBatchLabel}</div>
            </div>
            {/* Show variety and process first, if available */}
            <div className="flex items-center gap-3 mt-2">
              <div className="flex items-center gap-2 bg-emerald-50 text-emerald-800 rounded-md px-3 py-1">
                <span className="text-[10px] uppercase tracking-wider text-emerald-700">
                  {t("Process")}
                </span>
                <span className="font-mono text-sm">
                  {meta.process || anyRunForMeta?.paddy_issued_for_production?.process
                    ? sentenceCaseProcess(
                        meta.process || anyRunForMeta?.paddy_issued_for_production?.process,
                      )
                    : "—"}
                </span>
              </div>
              <div className="flex items-center gap-2 bg-slate-50 text-slate-800 rounded-md px-3 py-1">
                <span className="text-[10px] uppercase tracking-wider text-slate-600">
                  {t("Variety")}
                </span>
                <span className="font-mono text-sm">
                  {meta.variety || anyRunForMeta?.paddy_batches?.variety || "—"}
                </span>
              </div>
            </div>
            <div className="text-xs text-muted-foreground">
              {t("Total paddy issued")}{" "}
              <span className="font-mono">{ton(group.totalPaddyUsed)}</span>
            </div>
            <div className="text-xs text-muted-foreground">
              {t("Enter rice output once for this entire input batch.")}
            </div>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setShowTimeline(true)}
            className="h-8 w-8 p-0 rounded-full"
            title={t("View input batch info")}
          >
            <Info className="h-4 w-4" />
          </Button>
        </div>
        <Badge variant="secondary" className="bg-warning/20 text-warning-foreground">
          {t("Awaiting output")}
        </Badge>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
        className="grid grid-cols-1 sm:grid-cols-3 gap-3"
      >
        <div className="space-y-1">
          <Label className="text-xs">{t("Rice (ton)")}</Label>
          <Input
            type="number"
            step="0.001"
            value={f.rice}
            onChange={(e) => setF({ ...f, rice: e.target.value })}
          />
        </div>
        <div className="space-y-1 sm:col-span-3">
          <Label className="text-xs">{t("Rice Silo")}</Label>
          {(riceSilos ?? []).length > 0 ? (
            <div className="mt-2 grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-4 gap-3">
              {(riceSilos ?? []).map((s: any) => {
                const inv = (group.runs ?? [])
                  .filter(
                    (run) =>
                      String(run.rice_silo_id) === String(s.id) && Number(run.rice_qtl || 0) > 0,
                  )
                  .map((run) => ({
                    id: run.id,
                    quantity: Number(run.rice_qtl || 0),
                    variety: run.paddy_batches?.variety || "—",
                    processStage: sentenceCaseProcess(
                      (run.paddy_issued_for_production as any)?.process ||
                        run.paddy_issued_for_production?.process ||
                        defaultProcessKey(),
                    ),
                    sourceLabel: run.batch_id || run.paddy_batches?.batch_number || "Run",
                    loadedAt: run.run_date || null,
                  }));
                const siloProcesses = Array.from(
                  new Set(inv.map((e) => sentenceCaseProcess(e.processStage)).filter(Boolean)),
                );
                const siloVarieties = Array.from(
                  new Set(inv.map((e) => e.variety).filter((v) => v && v !== "—")),
                );
                const isSelected = (f.riceSiloIds as Set<string>).has(String(s.id));
                return (
                  <StorageActivityCard
                    key={s.id}
                    id={String(s.id)}
                    name={s.name}
                    type="Rice Silo"
                    quantity={Number(s.quantity || 0)}
                    capacity={s.capacity ?? null}
                    isSelected={isSelected}
                    onClick={() => {
                      const next = new Set(f.riceSiloIds as Set<string>);
                      if (next.has(String(s.id))) next.delete(String(s.id));
                      else next.add(String(s.id));
                      setF({ ...f, riceSiloIds: next });
                    }}
                    viewMode="graphics"
                    siloGraphicType="rice_silo"
                    graphicHeight="h-[140px]"
                    graphicWidth="w-[120px]"
                    processes={siloProcesses}
                    varieties={siloVarieties}
                    inventory={inv}
                  />
                );
              })}
            </div>
          ) : (
            <div className="text-sm text-muted-foreground mt-2">
              {t("No rice silos available.")}
            </div>
          )}
          {f.riceSiloIds.size > 0 ? (
            <div className="text-xs text-muted-foreground mt-2">
              {t("Selected:")}{" "}
              {(riceSilos ?? [])
                .filter((s: any) => f.riceSiloIds.has(String(s.id)))
                .map((s: any) => s.name)
                .join(", ") || "—"}
            </div>
          ) : null}
        </div>
        <div className="sm:col-span-3 flex justify-end mt-1">
          <Button type="submit" disabled={save.isPending}>
            {save.isPending ? "Saving..." : `Save (${pct(recovery)} rec)`}
          </Button>
        </div>
      </form>
      {rice > group.totalPaddyUsed && (
        <p className="text-sm text-destructive mt-2">
          {t("Rice output cannot exceed total paddy issued for this input batch.")}
        </p>
      )}

      <Dialog open={showTimeline} onOpenChange={setShowTimeline}>
        <DialogContent className="max-w-2xl max-h-96 overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {t("Input Batch Info —")} {inputBatchLabel}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="rounded-lg border border-border bg-muted/50 p-4 space-y-3">
              <div className="text-sm font-medium">{t("Input batch lifecycle")}</div>
              <div className="text-xs text-muted-foreground space-y-2">
                <div className="font-medium text-foreground">
                  {t("Issued to production manager")}
                </div>
                {issuedRecords.length > 0 ? (
                  <div className="space-y-2">
                    {issuedRecords.map((issued) => (
                      <div
                        key={issued.id}
                        className="rounded-md border border-border p-3 bg-white/80"
                      >
                        <div className="text-xs text-muted-foreground">
                          {t("Batch:")}{" "}
                          <span className="font-medium text-foreground">{issued.batchNumber}</span>{" "}
                          <span className="text-xs text-muted-foreground">
                            {t("(Lot No.")} {issued.lot})
                          </span>
                        </div>
                        <div className="text-xs">
                          {t("Quantity issued:")}{" "}
                          <span className="font-mono">
                            {issued.issuedQty ? ton(issued.issuedQty) : "—"}
                          </span>
                        </div>
                        <div className="text-xs">
                          {t("Issued at:")}{" "}
                          <span className="font-mono">
                            {issued.issuedAt ? fmtDateTime(issued.issuedAt) : "—"}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="text-xs text-muted-foreground">
                    {t("No issued batch details available.")}
                  </div>
                )}
              </div>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

function RunEditor({
  run,
  riceSilos,
  onSaved,
}: {
  run: RunRow;
  riceSilos: any[];
  onSaved: () => void;
}) {
  const { t } = useLanguage();
  const [f, setF] = useState({ rice: "", riceSiloId: run.rice_silo_id || "" });
  const [showTimeline, setShowTimeline] = useState(false);
  const rice = +f.rice || 0;
  const recovery = rice > 0 ? (rice / (+run.paddy_used_qtl || 1)) * 100 : 0;
  const inputBatchLabel = formatInputBatchDisplay(
    (run.paddy_issued_for_production as any)?.issue_name,
    [((run.paddy_batches as any)?.paddy_intakes?.[0]?.lot_number || "").trim()],
  );

  // Fetch input batch timeline
  const { data: auditLog } = useQuery({
    queryKey: ["input-batch-timeline", (run.paddy_issued_for_production as any)?.id],
    queryFn: async () => {
      if (!(run.paddy_issued_for_production as any)?.id) return [];
      const { data } = await supabase
        .from("input_batch_timeline")
        .select("*")
        .eq("paddy_issued_id", (run.paddy_issued_for_production as any)?.id)
        .order("created_at", { ascending: false });
      return data ?? [];
    },
  });

  const save = useMutation({
    mutationFn: async () => {
      if (rice <= 0) throw new Error(t("Enter rice quantity"));
      if (rice > run.paddy_used_qtl) throw new Error(t("Rice output cannot exceed paddy issued."));
      if (!f.riceSiloId) throw new Error(t("Select a rice silo to store the rice output."));
      const { error } = await supabase
        .from("production_runs")
        .update({
          rice_qtl: rice,
          rice_silo_id: f.riceSiloId,
        })
        .eq("id", run.id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(t("Output recorded — inventory updated"));
      onSaved();
    },
    onError: (e: any) => toast.error(e.message),
  });

  const getActionIcon = (action: string) => {
    switch (action) {
      case "issued_to_production":
        return <Check className="h-4 w-4 text-green-600" />;
      case "production_run_added":
        return <Check className="h-4 w-4 text-blue-600" />;
      case "production_run_removed":
        return <Trash2 className="h-4 w-4 text-orange-600" />;
      default:
        return null;
    }
  };

  const getActionLabel = (action: string) => {
    switch (action) {
      case "issued_to_production":
        return "Issued to Production";
      case "production_run_added":
        return "Production Run Added";
      case "production_run_removed":
        return "Production Run Removed";
      default:
        return action;
    }
  };

  return (
    <>
      <Card className="p-5">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <div>
              <div className="font-mono text-primary text-sm">{inputBatchLabel}</div>
              <div className="text-xs text-muted-foreground">
                {run.paddy_batches?.owner_name} · {fmtDate(run.run_date)} {t("· Paddy used")}{" "}
                <span className="font-mono">{ton(run.paddy_used_qtl)}</span>
              </div>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setShowTimeline(true)}
              className="h-8 w-8 p-0 rounded-full"
              title={t("View input batch timeline")}
            >
              <Info className="h-4 w-4" />
            </Button>
          </div>
          <Badge variant="secondary" className="bg-warning/20 text-warning-foreground">
            {t("Awaiting output")}
          </Badge>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
          className="grid grid-cols-1 sm:grid-cols-3 gap-3"
        >
          <div className="space-y-1">
            <Label className="text-xs">{t("Rice (ton)")}</Label>
            <Input
              type="number"
              step="0.001"
              value={f.rice}
              onChange={(e) => setF({ ...f, rice: e.target.value })}
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">{t("Rice Silo")}</Label>
            <Select
              value={f.riceSiloId}
              onValueChange={(value) => setF({ ...f, riceSiloId: value })}
            >
              <SelectTrigger className="h-9 text-sm">
                <SelectValue placeholder={t("Select rice silo")} />
              </SelectTrigger>
              <SelectContent>
                {(riceSilos ?? []).length > 0 ? (
                  riceSilos.map((s: any) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.name}
                    </SelectItem>
                  ))
                ) : (
                  <SelectItem value="" disabled>
                    {t("No rice silos available")}
                  </SelectItem>
                )}
              </SelectContent>
            </Select>
          </div>
          <div className="sm:col-span-3 flex justify-end mt-1">
            <Button type="submit" disabled={save.isPending}>
              {save.isPending ? "Saving..." : `Save (${pct(recovery)} rec)`}
            </Button>
          </div>
        </form>
        {rice > run.paddy_used_qtl && (
          <p className="text-sm text-destructive mt-2">
            {t("Rice output cannot exceed paddy issued.")}
          </p>
        )}
      </Card>

      <Dialog open={showTimeline} onOpenChange={setShowTimeline}>
        <DialogContent className="max-w-2xl max-h-96 overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {t("Input Batch Timeline —")} {inputBatchLabel}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            {(auditLog ?? []).length > 0 ? (
              <div className="relative space-y-4">
                {auditLog.map((entry: any, idx: number) => (
                  <div key={entry.id} className="flex gap-3">
                    {/* Timeline dot and line */}
                    <div className="flex flex-col items-center">
                      <div className="rounded-full bg-muted p-2">{getActionIcon(entry.action)}</div>
                      {idx < auditLog.length - 1 && <div className="w-0.5 h-12 bg-border mt-1" />}
                    </div>

                    {/* Event content */}
                    <div className="flex-1 pt-1">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-sm">{getActionLabel(entry.action)}</span>
                        {entry.actor_email && (
                          <span className="text-xs text-muted-foreground">
                            {t("by")} {entry.actor_email.split("@")[0]}
                          </span>
                        )}
                      </div>
                      <div className="text-sm text-muted-foreground mt-1">{entry.summary}</div>
                      <div className="text-xs text-muted-foreground mt-2">
                        {fmtDate(entry.created_at)}
                      </div>

                      {/* Show details if there are any */}
                      {entry.details && (
                        <div className="text-xs bg-muted/50 rounded p-2 mt-2 space-y-1">
                          {entry.action === "issued_to_production" && entry.details.issued_qty && (
                            <div>
                              {t("Issued:")} {ton(entry.details.issued_qty)}
                            </div>
                          )}
                          {entry.action === "production_run_added" &&
                            entry.details.paddy_used_qtl && (
                              <>
                                <div>
                                  {t("Paddy used:")} {ton(entry.details.paddy_used_qtl)}
                                </div>
                                {entry.details.rice_produced && (
                                  <div>
                                    {t("Rice produced:")} {ton(entry.details.rice_produced)}
                                  </div>
                                )}
                              </>
                            )}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-center py-8 text-muted-foreground">
                <p className="text-sm">{t("No timeline data available for this input batch.")}</p>
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

function NewPolishingRunForm({
  availableRice,
  riceSilos,
  onCancel,
  onSaved,
}: {
  availableRice: AvailableRiceRow[];
  riceSilos: any[];
  onCancel: () => void;
  onSaved: () => void;
}) {
  const { t } = useLanguage();
  const [f, setF] = useState({
    productionRunId: "",
    riceBatchId: "",
    processDate: new Date().toISOString().split("T")[0],
    inputQty: "",
    outputQty: "",
    riceSiloId: "",
  });

  const inputQty = +f.inputQty || 0;
  const outputQty = +f.outputQty || 0;
  const recovery = inputQty > 0 ? (outputQty / inputQty) * 100 : 0;
  const selectedRun = availableRice.find((r) => r.run_id === f.productionRunId);
  const selectedRiceBatch = availableRice.find((r) => r.run_id === f.riceBatchId);

  const save = useMutation({
    mutationFn: async () => {
      const usingRiceBatch = Boolean(f.riceBatchId);
      if (!usingRiceBatch && !f.productionRunId)
        throw new Error(t("Select a production run or rice batch"));
      if (inputQty <= 0) throw new Error(t("Enter input rice quantity"));
      if (outputQty <= 0) throw new Error(t("Enter output polished rice quantity"));
      if (!f.riceSiloId) throw new Error(t("Select a rice silo for storage"));
      const availableQty = usingRiceBatch
        ? selectedRiceBatch?.available_qty || 0
        : selectedRun?.available_qty || 0;
      if (inputQty > availableQty) throw new Error(t("Input exceeds available rice quantity"));

      const payload: any = {
        process_date: f.processDate,
        input_rice_qty: inputQty,
        output_polished_rice_qty: outputQty,
        rice_silo_id: f.riceSiloId,
        polishing_recovery_pct: recovery,
      };
      if (usingRiceBatch) payload.rice_batch_id = f.riceBatchId;
      else payload.production_run_id = f.productionRunId;

      const { error } = await supabase.from("polishing_runs").insert(payload);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(t("Polishing run recorded"));
      onSaved();
    },
    onError: (e: any) => toast.error(e.message),
  });

  return (
    <Card className="p-5 border-blue-200 bg-blue-50">
      <h3 className="font-semibold mb-4 text-blue-900">{t("New Polishing Run")}</h3>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
        className="space-y-4"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <Label className="text-xs">{t("Production Batch (legacy)")}</Label>
            <Select
              value={f.productionRunId}
              onValueChange={(value) =>
                setF({ ...f, productionRunId: value, riceBatchId: value ? "" : f.riceBatchId })
              }
            >
              <SelectTrigger className="h-9 text-sm">
                <SelectValue placeholder={t("Select batch with available rice")} />
              </SelectTrigger>
              <SelectContent>
                {availableRice.map((r) => (
                  <SelectItem key={r.run_id} value={r.run_id}>
                    {r.input_batch_label} — {ton(r.available_qty)} {t("available")}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1">
            <Label className="text-xs">{t("Rice Batch (RB)")}</Label>
            <Select
              value={f.riceBatchId}
              onValueChange={(value) =>
                setF({ ...f, riceBatchId: value, productionRunId: value ? "" : f.productionRunId })
              }
            >
              <SelectTrigger className="h-9 text-sm">
                <SelectValue placeholder={t("Select rice batch (RB)")} />
              </SelectTrigger>
              <SelectContent>
                {availableRice.map((r) => (
                  <SelectItem key={`rb-${r.run_id}`} value={r.run_id}>
                    {r.input_batch_label} — {ton(r.available_qty)} {t("available")}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1">
            <Label className="text-xs">{t("Process Date")}</Label>
            <Input
              type="date"
              value={f.processDate}
              onChange={(e) => setF({ ...f, processDate: e.target.value })}
              className="h-9"
            />
          </div>

          <div className="space-y-1">
            <Label className="text-xs">{t("Input Rice (ton)")}</Label>
            <Input
              type="number"
              step="0.001"
              value={f.inputQty}
              onChange={(e) => setF({ ...f, inputQty: e.target.value })}
              placeholder="0"
              className="h-9"
            />
            {selectedRun && (
              <div className="text-xs text-muted-foreground">
                {t("Available:")} {ton(selectedRun.available_qty)}
              </div>
            )}
          </div>

          <div className="space-y-1">
            <Label className="text-xs">{t("Output Polished Rice (ton)")}</Label>
            <Input
              type="number"
              step="0.001"
              value={f.outputQty}
              onChange={(e) => setF({ ...f, outputQty: e.target.value })}
              placeholder="0"
              className="h-9"
            />
            {inputQty > 0 && (
              <div className="text-xs text-muted-foreground">
                {t("Recovery:")} {pct(recovery)}
              </div>
            )}
          </div>

          <div className="space-y-1 sm:col-span-2">
            <Label className="text-xs">{t("Store Polished Rice At")}</Label>
            {(riceSilos ?? []).length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-2">
                {(riceSilos ?? []).map((s: any) => {
                  const inv = (availableRice ?? [])
                    .filter((r: any) => String(r.rice_silo_id) === String(s.id))
                    .map((r: any) => ({
                      id: r.run_id,
                      quantity: Number(r.available_qty || 0),
                      variety:
                        (r.paddy_batch_details && r.paddy_batch_details[0]?.variety) ||
                        r.owner_name ||
                        "—",
                      processStage: "—",
                      sourceLabel: r.input_batch_label,
                      loadedAt: null,
                    }));
                  const siloProcesses = Array.from(
                    new Set(inv.map((e) => sentenceCaseProcess(e.processStage)).filter(Boolean)),
                  );
                  const siloVarieties = Array.from(
                    new Set(inv.map((e) => e.variety).filter((v) => v && v !== "—")),
                  );
                  return (
                    <StorageActivityCard
                      key={s.id}
                      id={String(s.id)}
                      name={s.name}
                      type="Rice Silo"
                      quantity={Number(s.quantity || 0)}
                      capacity={s.capacity ?? null}
                      isSelected={String(f.riceSiloId) === String(s.id)}
                      onClick={() => setF({ ...f, riceSiloId: String(s.id) })}
                      viewMode="graphics"
                      siloGraphicType="rice_silo"
                      graphicHeight="h-[140px]"
                      graphicWidth="w-[120px]"
                      processes={siloProcesses}
                      varieties={siloVarieties}
                      inventory={inv}
                    />
                  );
                })}
              </div>
            ) : (
              <div className="text-sm text-muted-foreground mt-2">
                {t("No rice silos available.")}
              </div>
            )}
            {f.riceSiloId ? (
              <div className="text-xs text-muted-foreground mt-2">
                {t("Selected:")}{" "}
                {(riceSilos ?? []).find((s: any) => s.id === f.riceSiloId)?.name || "—"}
              </div>
            ) : null}
          </div>
        </div>

        <div className="flex gap-2 justify-end">
          <Button type="button" variant="outline" onClick={onCancel}>
            {t("Cancel")}
          </Button>
          <Button type="submit" disabled={save.isPending}>
            {save.isPending ? "Saving..." : "Record Polishing Run"}
          </Button>
        </div>
      </form>
    </Card>
  );
}

import { sentenceCaseProcess } from "@/lib/format";
import { processKey } from "@/lib/processes";

export const INVENTORY_PRODUCTS = ["paddy", "rice", "bran", "broken_rice", "husk"] as const;
export type InventoryProduct = (typeof INVENTORY_PRODUCTS)[number];
export type InventoryFallbackStock = Record<InventoryProduct, number>;

export function computeInventoryFallback(
  intakes: any[],
  runs: any[],
  sales: any[],
): InventoryFallbackStock {
  const stockTotals: InventoryFallbackStock = {
    paddy: 0,
    rice: 0,
    bran: 0,
    broken_rice: 0,
    husk: 0,
  };

  intakes.forEach((row: any) => {
    if (row.paddy_batches?.storage_choice !== "direct_production") {
      stockTotals.paddy += Number(row.net_quantity_qtl ?? 0);
    }
  });

  runs.forEach((row: any) => {
    if (row.paddy_batches?.storage_choice !== "direct_production") {
      stockTotals.paddy -= Number(row.paddy_used_qtl ?? 0);
    }
    stockTotals.rice += Number(row.rice_qtl ?? 0);
    stockTotals.bran += Number(row.bran_qtl ?? 0);
    stockTotals.broken_rice += Number(row.broken_rice_qtl ?? 0);
    stockTotals.husk += Number(row.husk_qtl ?? 0);
  });

  sales.forEach((row: any) => {
    const product = String(row.product) as InventoryProduct;
    if (Object.prototype.hasOwnProperty.call(stockTotals, product)) {
      stockTotals[product] -= Number(row.quantity_qtl ?? 0);
    }
  });

  return stockTotals;
}

export function getInventoryQuantity(
  product: InventoryProduct,
  invRow: any,
  fallbackStock: InventoryFallbackStock,
): number {
  if (invRow && Number(invRow.quantity_qtl ?? 0) !== 0) {
    return Number(invRow.quantity_qtl ?? 0);
  }
  return fallbackStock[product] ?? Number(invRow?.quantity_qtl ?? 0);
}

export function sumTodayProduction(product: InventoryProduct, prodToday: any[]): number {
  if (product === "paddy") return 0;
  const prodKey: Record<InventoryProduct, string> = {
    rice: "rice_qtl",
    bran: "bran_qtl",
    broken_rice: "broken_rice_qtl",
    husk: "husk_qtl",
    paddy: "paddy_used_qtl",
  };
  return (prodToday ?? []).reduce(
    (sum: number, row: any) => sum + Number(row[prodKey[product]] ?? 0),
    0,
  );
}

export function sumTodaySales(product: InventoryProduct, salesToday: any[]): number {
  return (salesToday ?? [])
    .filter((row: any) => row.product === product)
    .reduce((sum: number, row: any) => sum + Number(row.quantity_qtl ?? 0), 0);
}

export type InventoryMovementHistory = {
  id: string;
  label: string;
  qty: number;
  createdAt: string | number | null;
};

export type InventoryEntry = {
  id: string;
  lotNumber: string;
  variety: string;
  quantity: number;
  processStage: string;
  sourceLabel: string;
  /** What a godown lot holds (Paddy, Rice, Husk, …). */
  product?: string;
  dryCount?: number;
  loadedAt?: string | number | null;
  unloadedAt?: string | number | null;
  loading_started_at?: string | number | null;
  loading_ended_at?: string | number | null;
  unloading_started_at?: string | number | null;
  unloading_ended_at?: string | number | null;
  /** Loading and unloading times read straight from the batch's own record, when it has one. */
  recordedTimes?: {
    loadingStart: number | null;
    loadingEnd: number | null;
    unloadingStart: number | null;
    unloadingEnd: number | null;
  };
  movementHistory: InventoryMovementHistory[];
  sourceItem?: any;
  batchId?: string | null;
  sourceType?: "plant_batch" | "dried_plant_batch" | "cooked_plant_batch" | "paddy_batch";
  sourceBatchId?: string | null;
  /** The dried or cooked batch this stock came out of, for its full drying and cooking history. */
  historyBatchId?: string | null;
  sequenceNo?: number;
  /** What has been done to the batch so far, e.g. "Dry-01:00:00 • Boil-00:40:00 • Steam-00:15:00". */
  processDone?: string;
  analysisRecords?: Array<Record<string, any>>;
  /** For rice: polished ("finished") or straight from milling ("unpolished"). Kept when it moves. */
  riceStage?: "finished" | "unpolished";
  /** The polishing record a final rice lot is still counted on. */
  destinationId?: string;
};

function normalizeProcess(value: any) {
  return processKey(value, "—");
}

function normalizeIssueName(value: any) {
  const raw = ((value || "Input Batch") as string).trim().replace(/\s+/g, " ");
  return raw || "Input Batch";
}

function formatLotNumber(issue: any) {
  const batch = getIssueRecord(issue)?.paddy_batches;
  const intakes = Array.isArray(batch?.paddy_intakes)
    ? batch.paddy_intakes
    : batch?.paddy_intakes
      ? [batch.paddy_intakes]
      : [];
  return intakes.find((item: any) => String(item?.lot_number || "").trim())?.lot_number || "—";
}

function getIssueRecord(issue: any) {
  return Array.isArray(issue) ? issue[0] : issue;
}

function resolveIssueFromEvent(event: any) {
  const candidate =
    event?.paddy_issued_for_production ?? event?.issue ?? event?.paddy_issue ?? event?.issue_record;
  if (Array.isArray(candidate)) return candidate.find(Boolean) ?? null;
  return candidate ?? null;
}

function resolveBatchFromEvent(event: any) {
  const issue =
    resolveIssueFromEvent(event) ??
    (Array.isArray(event?.paddy_issued_for_production)
      ? event.paddy_issued_for_production[0]
      : null);
  const batch = issue?.paddy_batches ?? issue?.paddy_batch ?? event?.paddy_batches ?? event?.batch;
  if (Array.isArray(batch)) return batch.find(Boolean) ?? null;
  return batch ?? null;
}

function getIssueMetadata(item: any) {
  const issue = Array.isArray(item) ? item.find(Boolean) : item;
  const batch = issue?.paddy_batches ?? issue?.paddy_batch ?? null;
  const batchRecord = Array.isArray(batch) ? (batch.find(Boolean) ?? null) : (batch ?? null);
  return {
    issue,
    batch: batchRecord,
    variety:
      item?.source_variety ||
      issue?.source_variety ||
      item?.variety ||
      issue?.variety ||
      batchRecord?.variety ||
      "",
    process:
      item?.source_process ||
      issue?.source_process ||
      item?.process ||
      issue?.process ||
      batchRecord?.process ||
      "",
    lotNumber:
      (Array.isArray(batchRecord?.paddy_intakes)
        ? batchRecord.paddy_intakes
        : batchRecord?.paddy_intakes
          ? [batchRecord.paddy_intakes]
          : []
      ).find((entry: any) => String(entry?.lot_number || "").trim())?.lot_number || "—",
  };
}

function buildBatchTimestampFields(
  loadedAt: string | number | null = null,
  unloadedAt: string | number | null = null,
  loadingStartedAt: string | number | null = null,
  loadingEndedAt: string | number | null = null,
  unloadingStartedAt: string | number | null = null,
  unloadingEndedAt: string | number | null = null,
) {
  return {
    loading_started_at: loadingStartedAt ?? loadedAt ?? null,
    loading_ended_at: loadingEndedAt ?? null,
    unloading_started_at: unloadingStartedAt ?? null,
    unloading_ended_at: unloadingEndedAt ?? null,
  };
}

function getDryingEventBatchKey(event: any) {
  return String(
    event?.paddy_issued_for_production_id ?? event?.issued_group_key ?? event?.id ?? "",
  );
}

function toNumber(value: any) {
  return Math.max(0, Number(value || 0));
}

/** Name of the batch a silo load belongs to: the stored batch name wins over derived ones. */
function loadEventBatchName(event: any, fallback?: string | null) {
  const stored = String(event?.issued_group_key || "").trim();
  if (stored) return stored;
  if (event?.dried_plant_batches?.batch_number) {
    return `Drying Batch ${event.dried_plant_batches.batch_number}`;
  }
  return fallback || "Drying batch";
}

/**
 * Names the place on each side of a movement, so a silo's history says where grain came from
 * and where it went. A cooker or boiler, and a move with deductions or additions, are named
 * in their own columns; otherwise the silo and dryer columns say it.
 */
export function nameMoveSides(events: readonly any[], names: ReadonlyMap<string, string>): any[] {
  const nameOf = (id: unknown) => (id ? names.get(String(id)) : undefined);
  return events.map((event) =>
    event.status !== "unloaded"
      ? event
      : {
          ...event,
          source_name: nameOf(event.source_place_id ?? event.paddy_silo_id ?? event.dryer_id),
          destination_name: nameOf(
            event.destination_place_id ?? event.unload_silo_id ?? event.dryer_id,
          ),
        },
  );
}

function buildPaddyTimeline(siloId: string, issued: any[] = [], dryingEvents: any[] = []) {
  const assignmentEvents: Array<{
    type: "assign";
    qty: number;
    item: any;
    createdAt: number;
    label: string;
    movementHistory?: InventoryMovementHistory[];
  }> = [];
  const drainEvents: Array<{ type: "drain"; qty: number; createdAt: number; to?: string }> = [];

  (issued ?? []).forEach((item: any) => {
    const runs = Array.isArray(item.production_runs)
      ? item.production_runs
      : item.production_runs
        ? [item.production_runs]
        : [];

    runs.forEach((run: any) => {
      if (String(run?.paddy_silo_id) !== String(siloId)) return;
      const qty = toNumber(run.paddy_used_qtl);
      if (qty <= 0) return;
      assignmentEvents.push({
        type: "assign",
        qty,
        item,
        createdAt: new Date(run.created_at || 0).getTime(),
        label: normalizeIssueName(item?.issue_name),
      });
    });
  });

  (dryingEvents ?? []).forEach((event: any) => {
    const qty = toNumber(event.qty);
    if (qty <= 0) return;

    const issueRecord = resolveIssueFromEvent(event);
    const issueMeta = getIssueMetadata(issueRecord ?? event.paddy_issued_for_production ?? event);
    const isLoadEvent =
      (event.status === "unloaded" || event.status === "issued_to_production") &&
      String(event.unload_silo_id) === String(siloId);
    if (isLoadEvent) {
      assignmentEvents.push({
        type: "assign",
        qty,
        item: issueRecord
          ? {
              issue_name: loadEventBatchName(event, issueRecord.issue_name),
              process_done: event.process_done || null,
              rice_stage: event.rice_stage || null,
              process: event.process || issueMeta.process,
              source_process: event.process || issueMeta.process,
              paddy_batches: issueMeta.batch,
              variety: event.variety || issueMeta.variety,
              source_variety: event.variety || issueMeta.variety,
              source_type: event.cooked_plant_batch_id
                ? "cooked_plant_batch"
                : event.dried_plant_batch_id
                  ? "dried_plant_batch"
                  : event.plant_batch_id
                    ? "plant_batch"
                    : "paddy_batch",
              source_batch_id:
                event.cooked_plant_batch_id ||
                event.dried_plant_batch_id ||
                event.plant_batch_id ||
                issueMeta.batch?.id ||
                null,
              plant_batch_id: event.plant_batch_id || null,
              dried_plant_batch_id: event.dried_plant_batch_id || null,
              cooked_plant_batch_id: event.cooked_plant_batch_id || null,
              drying_session_id: event.drying_session_id || null,
              paddy_issued_for_production_id: event.paddy_issued_for_production_id || null,
            }
          : {
              issue_name: loadEventBatchName(event),
              process_done: event.process_done || null,
              rice_stage: event.rice_stage || null,
              process: event.process || issueMeta.process,
              source_process: event.process || issueMeta.process,
              paddy_batches: issueMeta.batch,
              variety: event.variety || issueMeta.variety,
              source_variety: event.variety || issueMeta.variety,
              source_type: event.cooked_plant_batch_id
                ? "cooked_plant_batch"
                : event.dried_plant_batch_id
                  ? "dried_plant_batch"
                  : event.plant_batch_id
                    ? "plant_batch"
                    : "paddy_batch",
              source_batch_id:
                event.cooked_plant_batch_id ||
                event.dried_plant_batch_id ||
                event.plant_batch_id ||
                issueMeta.batch?.id ||
                null,
              plant_batch_id: event.plant_batch_id || null,
              dried_plant_batch_id: event.dried_plant_batch_id || null,
              cooked_plant_batch_id: event.cooked_plant_batch_id || null,
              drying_session_id: event.drying_session_id || null,
              paddy_issued_for_production_id: event.paddy_issued_for_production_id || null,
            },
        createdAt: new Date(event.unloaded_at || event.created_at || 0).getTime(),
        label: normalizeIssueName(loadEventBatchName(event, issueRecord?.issue_name)),
        movementHistory: [
          {
            id: `${siloId}-${event.id}-unload`,
            label:
              event.status === "issued_to_production"
                ? "Received from production"
                : event.source_name
                  ? `Received from ${event.source_name}`
                  : event.cooked_plant_batch_id
                    ? /done-boiled/i.test(String(event.process_done || ""))
                      ? "Received from boiler"
                      : "Received from cooker"
                    : "Received from dryer",
            qty,
            createdAt: event.unloaded_at || event.created_at || null,
          },
        ],
      });
    }

    // Left the silo: moved on to another container, or sold.
    if (
      (event.status === "unloaded" || event.status === "sold") &&
      String(event.paddy_silo_id) === String(siloId)
    ) {
      drainEvents.push({
        type: "drain",
        qty,
        createdAt: new Date(event.created_at || 0).getTime(),
        to: event.destination_name,
      });
    }
  });

  return [...assignmentEvents, ...drainEvents].sort((a, b) => {
    if (a.createdAt !== b.createdAt) return a.createdAt - b.createdAt;
    if (a.type === b.type) return 0;
    return a.type === "assign" ? -1 : 1;
  });
}

export function buildPaddyEntries(
  siloId: string,
  issued: any[] = [],
  dryingEvents: any[] = [],
): InventoryEntry[] {
  const timeline = buildPaddyTimeline(siloId, issued, dryingEvents);
  const queue: Array<{
    item: any;
    remainingQty: number;
    createdAt: number;
    label: string;
    movementHistory?: InventoryMovementHistory[];
  }> = [];

  timeline.forEach((event) => {
    if (event.type === "assign") {
      queue.push({
        item: event.item,
        remainingQty: event.qty,
        createdAt: event.createdAt,
        label: event.label,
        movementHistory: event.movementHistory,
      });
      return;
    }

    let remainingDrain = event.qty;
    while (remainingDrain > 0 && queue.length > 0) {
      const current = queue[0];
      const drainedQty = Math.min(current.remainingQty, remainingDrain);
      const drainEvent = {
        id: `${siloId}-${current.label}-drain-${event.createdAt}-${remainingDrain}`,
        label: `Drained from batch${event.to ? ` to ${event.to}` : ""}`,
        qty: drainedQty,
        createdAt: event.createdAt || null,
      };

      if (current.remainingQty > remainingDrain) {
        current.remainingQty -= remainingDrain;
        current.movementHistory = current.movementHistory ?? [];
        current.movementHistory.push(drainEvent);
        remainingDrain = 0;
        break;
      }

      current.movementHistory = current.movementHistory ?? [];
      current.movementHistory.push(drainEvent);
      remainingDrain -= current.remainingQty;
      queue.shift();
    }
  });

  return queue
    .filter((entry) => entry.remainingQty > 0)
    .map((entry, index) => {
      const issueMeta = getIssueMetadata(entry.item);
      return {
        id: `${siloId}-${index}`,
        lotNumber: issueMeta.lotNumber,
        variety: issueMeta.variety,
        quantity: entry.remainingQty,
        processStage: normalizeProcess(issueMeta.process),
        sourceLabel: entry.label,
        loadedAt: entry.createdAt || null,
        unloadedAt: null,
        ...buildBatchTimestampFields(entry.createdAt || null, null),
        sourceItem: entry.item,
        batchId: issueMeta.batch?.id || null,
        sourceType: entry.item?.source_type || "paddy_batch",
        processDone: entry.item?.process_done || undefined,
        riceStage: entry.item?.rice_stage || undefined,
        sourceBatchId:
          entry.item?.source_batch_id || entry.item?.batch_id || issueMeta.batch?.id || null,
        historyBatchId:
          entry.item?.source_type === "dried_plant_batch" ||
          entry.item?.source_type === "cooked_plant_batch"
            ? entry.item?.source_batch_id || null
            : entry.item?.cooked_plant_batch_id || entry.item?.dried_plant_batch_id || null,
        movementHistory: entry.movementHistory ?? [
          {
            id: `${siloId}-${index}-0`,
            label: `Assigned to ${entry.label}`,
            qty: entry.remainingQty,
            createdAt: entry.createdAt || null,
          },
        ],
      };
    });
}

export function buildPaddyHistoryEntries(
  siloId: string,
  issued: any[] = [],
  dryingEvents: any[] = [],
): InventoryEntry[] {
  const timeline = buildPaddyTimeline(siloId, issued, dryingEvents);
  const queue: Array<{
    id: string;
    item: any;
    originalQty: number;
    remainingQty: number;
    createdAt: number;
    label: string;
    movementHistory: InventoryMovementHistory[];
  }> = [];
  const history: InventoryEntry[] = [];

  timeline.forEach((event, index) => {
    if (event.type === "assign") {
      queue.push({
        id: `${siloId}-${event.createdAt}-${index}`,
        item: event.item,
        originalQty: event.qty,
        remainingQty: event.qty,
        createdAt: event.createdAt,
        label: event.label,
        movementHistory: event.movementHistory ?? [
          {
            id: `${siloId}-${event.createdAt}-${index}-0`,
            label: `Assigned to ${event.label}`,
            qty: event.qty,
            createdAt: event.createdAt || null,
          },
        ],
      });
      return;
    }

    let remainingDrain = event.qty;
    while (remainingDrain > 0 && queue.length > 0) {
      const current = queue[0];
      const consumed = Math.min(current.remainingQty, remainingDrain);
      const drainEntry = {
        id: `${current.id}-drain-${event.createdAt}-${remainingDrain}`,
        label: `Drained from ${current.label}${event.to ? ` to ${event.to}` : ""}`,
        qty: consumed,
        createdAt: event.createdAt || null,
      };
      const currentMeta = getIssueMetadata(current.item);

      if (current.remainingQty === consumed) {
        history.push({
          id: current.id,
          lotNumber: currentMeta.lotNumber,
          variety: currentMeta.variety,
          quantity: current.originalQty,
          processStage: normalizeProcess(currentMeta.process),
          sourceLabel: current.label,
          loadedAt: current.createdAt || null,
          unloadedAt: event.createdAt || null,
          ...buildBatchTimestampFields(current.createdAt || null, event.createdAt || null),
          sourceItem: current.item,
          batchId: currentMeta.batch?.id || null,
          sourceType: current.item?.source_type || "paddy_batch",
          processDone: current.item?.process_done || undefined,
          sourceBatchId: current.item?.source_batch_id || currentMeta.batch?.id || null,
          movementHistory: [...current.movementHistory, drainEntry],
        });
        queue.shift();
      } else {
        current.remainingQty -= consumed;
        current.movementHistory.push(drainEntry);
      }

      remainingDrain -= consumed;
    }
  });

  queue.forEach((current, index) => {
    const currentMeta = getIssueMetadata(current.item);
    history.push({
      id: `${current.id}-active-${index}`,
      lotNumber: currentMeta.lotNumber,
      variety: currentMeta.variety,
      quantity: current.remainingQty,
      processStage: normalizeProcess(currentMeta.process),
      sourceLabel: current.label,
      loadedAt: current.createdAt || null,
      unloadedAt: null,
      ...buildBatchTimestampFields(current.createdAt || null, null),
      sourceItem: current.item,
      batchId: currentMeta.batch?.id || null,
      sourceType: current.item?.source_type || "paddy_batch",
      processDone: current.item?.process_done || undefined,
      sourceBatchId: current.item?.source_batch_id || currentMeta.batch?.id || null,
      movementHistory: current.movementHistory,
    });
  });

  return history;
}

export function buildMillPaddyEntries(siloId: string, dryingEvents: any[] = []): InventoryEntry[] {
  // Loads and drains are netted off first-in-first-out, the same way as for paddy silos.
  return buildPaddyEntries(siloId, [], dryingEvents).map((entry) => ({
    ...entry,
    processStage: sentenceCaseProcess(entry.processStage),
  }));
}

export function buildMillPaddyHistoryEntries(
  siloId: string,
  dryingEvents: any[] = [],
): InventoryEntry[] {
  return (dryingEvents ?? [])
    .filter(
      (event: any) =>
        event.status === "unloaded" && String(event.unload_silo_id) === String(siloId),
    )
    .sort(
      (a: any, b: any) =>
        new Date(a.unloaded_at || a.created_at || 0).getTime() -
        new Date(b.unloaded_at || b.created_at || 0).getTime(),
    )
    .map((event: any, index: number) => {
      const issue = resolveIssueFromEvent(event);
      const batch = resolveBatchFromEvent(event);
      const process = event.process || issue?.process || "";
      return {
        id: `mill-history-${siloId}-${index}`,
        lotNumber: formatLotNumber(issue),
        variety: event.variety || batch?.variety || "",
        quantity: toNumber(event.qty),
        processStage: sentenceCaseProcess(normalizeProcess(process)),
        sourceLabel: loadEventBatchName(event, issue?.issue_name),
        processDone: event.process_done || undefined,
        loadedAt: issue?.created_at || event.created_at || null,
        unloadedAt: event.unloaded_at || event.created_at || null,
        ...buildBatchTimestampFields(
          issue?.created_at || event.created_at || null,
          event.unloaded_at || event.created_at || null,
        ),
        movementHistory: [
          {
            id: `mill-history-${siloId}-${index}-0`,
            label: `Unloaded from ${event.source_name ?? "dryer"}`,
            qty: toNumber(event.qty),
            createdAt: event.unloaded_at || event.created_at || null,
          },
        ],
      };
    });
}

export function buildCookerEntries(siloId: string, dryingEvents: any[] = []): InventoryEntry[] {
  const events = (dryingEvents ?? []).map((event: any) => ({
    ...event,
    batchKey: getDryingEventBatchKey(event),
    createdAt: new Date(event.created_at || event.unloaded_at || 0).getTime(),
  }));

  const assignments = events.filter(
    (event: any) => event.status === "unloaded" && String(event.unload_silo_id) === String(siloId),
  );
  const batchKeys = new Set(assignments.map((event: any) => event.batchKey));
  if (batchKeys.size === 0) return [];

  const timeline = events
    .filter((event: any) => batchKeys.has(event.batchKey))
    .map((event: any) => ({
      ...event,
      type:
        event.status === "unloaded" && String(event.unload_silo_id) === String(siloId)
          ? "assign"
          : "drain",
    }))
    .sort((a: any, b: any) => {
      if (a.createdAt !== b.createdAt) return a.createdAt - b.createdAt;
      if (a.type === b.type) return 0;
      return a.type === "assign" ? -1 : 1;
    });

  const queue: Array<{
    item: any;
    remainingQty: number;
    createdAt: number;
    label: string;
    movementHistory: InventoryMovementHistory[];
  }> = [];

  timeline.forEach((event: any) => {
    if (event.type === "assign") {
      queue.push({
        // An arrival read without its issue still carries its own process and variety.
        item: event.paddy_issued_for_production ?? {
          process: event.process,
          paddy_batches: { variety: event.variety },
        },
        remainingQty: toNumber(event.qty),
        createdAt: event.createdAt,
        label: normalizeIssueName(
          event.issued_group_key || event.paddy_issued_for_production?.issue_name || "Drying batch",
        ),
        movementHistory: [
          {
            id: `cooker-${siloId}-${event.batchKey}-assign`,
            label: "Loaded into cooker",
            qty: toNumber(event.qty),
            createdAt: event.unloaded_at || event.created_at || null,
          },
        ],
      });
      return;
    }

    let remainingDrain = toNumber(event.qty);
    while (remainingDrain > 0 && queue.length > 0) {
      const current = queue[0];
      if (current.remainingQty > remainingDrain) {
        current.remainingQty -= remainingDrain;
        current.movementHistory.push({
          id: `cooker-${siloId}-${event.batchKey}-drain-${event.createdAt}-${remainingDrain}`,
          label: "Unloaded from cooker",
          qty: remainingDrain,
          createdAt: event.createdAt || null,
        });
        remainingDrain = 0;
        break;
      }
      remainingDrain -= current.remainingQty;
      current.movementHistory.push({
        id: `cooker-${siloId}-${event.batchKey}-drain-${event.createdAt}-${current.remainingQty}`,
        label: "Unloaded from cooker",
        qty: current.remainingQty,
        createdAt: event.createdAt || null,
      });
      queue.shift();
    }
  });

  return queue
    .filter((entry) => entry.remainingQty > 0)
    .map((entry, index) => ({
      id: `${siloId}-${index}`,
      lotNumber: formatLotNumber(entry.item),
      variety: entry.item?.paddy_batches?.variety || "—",
      quantity: entry.remainingQty,
      processStage: sentenceCaseProcess(normalizeProcess(entry.item?.process)),
      sourceLabel: entry.label,
      loadedAt: entry.createdAt || null,
      unloadedAt: null,
      movementHistory: entry.movementHistory,
    }));
}

export function buildCookerHistoryEntries(
  siloId: string,
  dryingEvents: any[] = [],
): InventoryEntry[] {
  const events = (dryingEvents ?? []).map((event: any) => ({
    ...event,
    batchKey: getDryingEventBatchKey(event),
    createdAt: new Date(event.created_at || event.unloaded_at || 0).getTime(),
  }));

  const assignments = events.filter(
    (event: any) => event.status === "unloaded" && String(event.unload_silo_id) === String(siloId),
  );
  const batchKeys = new Set(assignments.map((event: any) => event.batchKey));
  if (batchKeys.size === 0) return [];

  const timeline = events
    .filter((event: any) => batchKeys.has(event.batchKey))
    .map((event: any) => ({
      ...event,
      type:
        event.status === "unloaded" && String(event.unload_silo_id) === String(siloId)
          ? "assign"
          : "drain",
    }))
    .sort((a: any, b: any) => {
      if (a.createdAt !== b.createdAt) return a.createdAt - b.createdAt;
      if (a.type === b.type) return 0;
      return a.type === "assign" ? -1 : 1;
    });

  const queue: Array<{
    item: any;
    originalQty: number;
    remainingQty: number;
    createdAt: number;
    label: string;
    movementHistory: InventoryMovementHistory[];
    batchKey: string;
  }> = [];
  const history: InventoryEntry[] = [];

  timeline.forEach((event: any) => {
    if (event.type === "assign") {
      queue.push({
        item: event.paddy_issued_for_production,
        originalQty: toNumber(event.qty),
        remainingQty: toNumber(event.qty),
        createdAt: event.createdAt,
        label: normalizeIssueName(
          event.issued_group_key || event.paddy_issued_for_production?.issue_name || "Drying batch",
        ),
        movementHistory: [
          {
            id: `cooker-history-${siloId}-${event.batchKey}-assign`,
            label: "Loaded into cooker",
            qty: toNumber(event.qty),
            createdAt: event.unloaded_at || event.created_at || null,
          },
        ],
        batchKey: event.batchKey,
      });
      return;
    }

    let remainingDrain = toNumber(event.qty);
    while (remainingDrain > 0 && queue.length > 0) {
      const current = queue[0];
      const consumed = Math.min(current.remainingQty, remainingDrain);
      const drainEvent = {
        id: `cooker-history-${siloId}-${current.batchKey}-drain-${event.createdAt}-${remainingDrain}`,
        label: "Unloaded from cooker",
        qty: consumed,
        createdAt: event.createdAt || null,
      };

      if (current.remainingQty === consumed) {
        history.push({
          id: `cooker-history-${siloId}-${current.batchKey}`,
          lotNumber: formatLotNumber(current.item),
          variety: current.item?.paddy_batches?.variety || "—",
          quantity: current.originalQty,
          processStage: sentenceCaseProcess(normalizeProcess(current.item?.process)),
          sourceLabel: current.label,
          loadedAt: current.createdAt || null,
          unloadedAt: event.createdAt || null,
          ...buildBatchTimestampFields(current.createdAt || null, event.createdAt || null),
          dryCount: undefined,
          movementHistory: [...current.movementHistory, drainEvent],
        });
        queue.shift();
      } else {
        current.remainingQty -= consumed;
        current.movementHistory.push(drainEvent);
      }

      remainingDrain -= consumed;
    }
  });

  queue.forEach((current) => {
    history.push({
      id: `cooker-history-${siloId}-${current.batchKey}-active`,
      lotNumber: formatLotNumber(current.item),
      variety: current.item?.paddy_batches?.variety || "—",
      quantity: current.remainingQty,
      processStage: sentenceCaseProcess(normalizeProcess(current.item?.process)),
      sourceLabel: current.label,
      loadedAt: current.createdAt || null,
      unloadedAt: null,
      ...buildBatchTimestampFields(current.createdAt || null, null),
      dryCount: undefined,
      movementHistory: current.movementHistory,
    });
  });

  return history;
}

export function buildDryerHistoryEntries(
  siloId: string,
  dryingEvents: any[] = [],
): InventoryEntry[] {
  const events = (dryingEvents ?? [])
    .filter((event: any) => String(event.dryer_id) === String(siloId))
    .sort(
      (a: any, b: any) =>
        new Date(a.created_at || 0).getTime() - new Date(b.created_at || 0).getTime(),
    );

  const assignmentEvents: Array<{
    type: "assign";
    qty: number;
    item: any;
    createdAt: number;
    label: string;
    movementHistory: InventoryMovementHistory[];
    batchKey: string;
  }> = [];
  const drainEvents: Array<{ type: "drain"; qty: number; createdAt: number; to?: string }> = [];

  events.forEach((event: any, index: number) => {
    const qty = toNumber(event.qty);
    if (qty <= 0) return;

    const sourceLabel =
      event.paddy_issued_for_production?.issue_name || event.issued_group_key || "Drying batch";
    const batchKey = String(
      event.paddy_issued_for_production_id || event.issued_group_key || event.id || index,
    );
    const isOutboundUnload =
      event.status === "unloaded" &&
      event.unload_silo_id &&
      String(event.unload_silo_id).trim() !== "";

    if (event.status === "issued" || (event.status === "unloaded" && !isOutboundUnload)) {
      assignmentEvents.push({
        type: "assign",
        qty,
        item: event.paddy_issued_for_production
          ? {
              issue_name: event.paddy_issued_for_production.issue_name,
              process: event.paddy_issued_for_production.process || event.process,
              variety: event.paddy_issued_for_production.paddy_batches?.variety || event.variety,
              paddy_batches: event.paddy_issued_for_production.paddy_batches,
            }
          : {
              issue_name: event.issued_group_key,
              process: event.process || "—",
              variety: event.variety,
              paddy_batches: null,
            },
        createdAt: new Date(event.created_at || 0).getTime(),
        label: sourceLabel,
        batchKey,
        movementHistory: [
          {
            id: `dryer-history-${siloId}-${batchKey}-assign`,
            label: "Issued to dryer",
            qty,
            createdAt: event.created_at || null,
          },
        ],
      });
      return;
    }

    if (isOutboundUnload) {
      drainEvents.push({
        type: "drain",
        qty,
        createdAt: new Date(event.created_at || 0).getTime(),
      });
    }
  });

  const timeline = [...assignmentEvents, ...drainEvents].sort((a, b) => {
    if (a.createdAt !== b.createdAt) return a.createdAt - b.createdAt;
    if (a.type === b.type) return 0;
    return a.type === "assign" ? -1 : 1;
  });

  const queue: Array<{
    item: any;
    remainingQty: number;
    createdAt: number;
    label: string;
    movementHistory: InventoryMovementHistory[];
    batchKey: string;
  }> = [];
  const history: InventoryEntry[] = [];

  timeline.forEach((event: any) => {
    if (event.type === "assign") {
      queue.push({
        item: event.item,
        remainingQty: event.qty,
        createdAt: event.createdAt,
        label: event.label,
        movementHistory: event.movementHistory,
        batchKey: event.batchKey,
      });
      return;
    }

    let remainingDrain = event.qty;
    while (remainingDrain > 0 && queue.length > 0) {
      const current = queue[0];
      const consumed = Math.min(current.remainingQty, remainingDrain);
      const drainEvent = {
        id: `dryer-history-${siloId}-${current.batchKey}-drain-${event.createdAt}-${remainingDrain}`,
        label: "Unloaded from dryer",
        qty: consumed,
        createdAt: event.createdAt || null,
      };

      if (current.remainingQty === consumed) {
        history.push({
          id: `dryer-history-${siloId}-${current.batchKey}`,
          lotNumber: formatLotNumber(current.item),
          variety: current.item?.paddy_batches?.variety || "—",
          quantity: current.remainingQty,
          processStage: sentenceCaseProcess(normalizeProcess(current.item?.process)),
          sourceLabel: current.label,
          loadedAt: current.createdAt || null,
          unloadedAt: event.createdAt || null,
          ...buildBatchTimestampFields(current.createdAt || null, event.createdAt || null),
          dryCount: undefined,
          movementHistory: [...current.movementHistory, drainEvent],
        });
        queue.shift();
      } else {
        current.remainingQty -= consumed;
        current.movementHistory.push(drainEvent);
      }

      remainingDrain -= consumed;
    }
  });

  queue.forEach((current) => {
    history.push({
      id: `dryer-history-${siloId}-${current.batchKey}-active`,
      lotNumber: formatLotNumber(current.item),
      variety: current.item?.paddy_batches?.variety || "—",
      quantity: current.remainingQty,
      processStage: sentenceCaseProcess(normalizeProcess(current.item?.process)),
      sourceLabel: current.label,
      loadedAt: current.createdAt || null,
      unloadedAt: null,
      ...buildBatchTimestampFields(current.createdAt || null, null),
      dryCount: undefined,
      movementHistory: current.movementHistory,
    });
  });

  return history;
}

export function buildDryerEntries(siloId: string, dryingEvents: any[] = []): InventoryEntry[] {
  const assignmentEvents: Array<{
    type: "assign";
    qty: number;
    item: any;
    createdAt: number;
    label: string;
    movementHistory: InventoryMovementHistory[];
  }> = [];
  const drainEvents: Array<{ type: "drain"; qty: number; createdAt: number; batchKey: string }> =
    [];

  (dryingEvents ?? []).forEach((event: any, index: number) => {
    const qty = toNumber(event.qty);
    if (qty <= 0) return;

    const batchKey = getDryingEventBatchKey(event);

    const isOutboundUnload =
      event.status === "unloaded" &&
      event.unload_silo_id &&
      String(event.unload_silo_id).trim() !== "";

    if (
      (event.status === "issued" || (event.status === "unloaded" && !isOutboundUnload)) &&
      String(event.dryer_id) === String(siloId)
    ) {
      assignmentEvents.push({
        type: "assign",
        qty,
        item: event.paddy_issued_for_production
          ? {
              issue_name: event.paddy_issued_for_production.issue_name,
              process: event.paddy_issued_for_production.process || event.process,
              variety: event.paddy_issued_for_production.paddy_batches?.variety || event.variety,
              paddy_batches: event.paddy_issued_for_production.paddy_batches,
            }
          : {
              issue_name: event.issued_group_key,
              process: event.process || "—",
              variety: event.variety || "—",
              paddy_batches: null,
            },
        createdAt: new Date(event.created_at || 0).getTime(),
        label: normalizeIssueName(
          event.issued_group_key || event.paddy_issued_for_production?.issue_name || "Drying batch",
        ),
        movementHistory: [
          {
            id: `${siloId}-${batchKey}-assign`,
            label: "Issued to dryer",
            qty,
            createdAt: event.created_at || null,
          },
        ],
      });
    }

    if (isOutboundUnload && String(event.dryer_id) === String(siloId)) {
      drainEvents.push({
        type: "drain",
        qty,
        createdAt: new Date(event.created_at || 0).getTime(),
        batchKey,
      });
    }
  });

  const timeline = [...assignmentEvents, ...drainEvents].sort((a, b) => {
    if (a.createdAt !== b.createdAt) return a.createdAt - b.createdAt;
    if (a.type === b.type) return 0;
    return a.type === "assign" ? -1 : 1;
  });

  const queue: Array<{
    item: any;
    remainingQty: number;
    createdAt: number;
    label: string;
    movementHistory: InventoryMovementHistory[];
  }> = [];

  timeline.forEach((event) => {
    if (event.type === "assign") {
      queue.push({
        item: event.item,
        remainingQty: event.qty,
        createdAt: event.createdAt,
        label: event.label,
        movementHistory: event.movementHistory,
      });
      return;
    }

    let remainingDrain = event.qty;
    while (remainingDrain > 0 && queue.length > 0) {
      const current = queue[0];
      const drainedQty = Math.min(current.remainingQty, remainingDrain);
      current.movementHistory.push({
        id: `dryer-${siloId}-${current.item?.batchKey ?? current.label}-drain-${event.createdAt}-${remainingDrain}`,
        label: "Unloaded from dryer",
        qty: drainedQty,
        createdAt: event.createdAt || null,
      });
      if (current.remainingQty > remainingDrain) {
        current.remainingQty -= remainingDrain;
        remainingDrain = 0;
        break;
      }
      remainingDrain -= current.remainingQty;
      queue.shift();
    }
  });

  return queue
    .filter((entry) => entry.remainingQty > 0)
    .map((entry, index) => ({
      id: `${siloId}-${index}`,
      lotNumber: formatLotNumber(entry.item),
      variety: entry.item?.variety || entry.item?.paddy_batches?.variety || "—",
      quantity: entry.remainingQty,
      processStage: sentenceCaseProcess(normalizeProcess(entry.item?.process)),
      sourceLabel: entry.label,
      loadedAt: entry.createdAt || null,
      unloadedAt: null,
      movementHistory: entry.movementHistory,
    }));
}

export function buildCurrentDryerEntries(
  siloId: string,
  currentQuantity: number,
  dryingEvents: any[] = [],
): InventoryEntry[] {
  let remaining = toNumber(currentQuantity);
  if (remaining <= 0) return [];

  const currentAssignments = (dryingEvents ?? [])
    .filter((event: any) => {
      const isOutboundUnload =
        event.status === "unloaded" &&
        event.unload_silo_id &&
        String(event.unload_silo_id).trim() !== "";
      return (
        (event.status === "issued" || (event.status === "unloaded" && !isOutboundUnload)) &&
        String(event.dryer_id) === String(siloId) &&
        toNumber(event.qty) > 0
      );
    })
    .sort(
      (a: any, b: any) =>
        new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime(),
    );

  return currentAssignments.reduce<InventoryEntry[]>((entries, event: any, index: number) => {
    if (remaining <= 0) return entries;
    const quantity = Math.min(remaining, toNumber(event.qty));
    const issue = event.paddy_issued_for_production;
    entries.push({
      id: `${siloId}-current-${event.id || index}`,
      lotNumber: formatLotNumber(issue),
      variety: issue?.paddy_batches?.variety || event.variety || "—",
      quantity,
      processStage: sentenceCaseProcess(normalizeProcess(issue?.process || event.process)),
      sourceLabel: normalizeIssueName(
        event.issued_group_key || issue?.issue_name || "Current drying batch",
      ),
      loadedAt: event.created_at || null,
      unloadedAt: null,
      movementHistory: [
        {
          id: `${siloId}-current-${event.id || index}-assign`,
          label: "Issued to dryer",
          qty: quantity,
          createdAt: event.created_at || null,
        },
      ],
    });
    remaining -= quantity;
    return entries;
  }, []);
}

/**
 * A move between two silos leaves one movement record: what arrived shows as lots of its
 * own, with the batch, variety, process and process done it came with, and what left is
 * taken from the silo's lots oldest first.
 */
export function withStorageMoves(
  siloId: string,
  entries: InventoryEntry[],
  dryingEvents: any[] = [],
): InventoryEntry[] {
  const id = String(siloId);
  const events = dryingEvents ?? [];
  const arrivals = buildPaddyEntries(
    id,
    [],
    events.filter((event: any) => String(event.unload_silo_id) === id),
  );
  let left = events.reduce(
    (sum: number, event: any) =>
      (event.status === "unloaded" || event.status === "sold") && String(event.paddy_silo_id) === id
        ? sum + toNumber(event.qty)
        : sum,
    0,
  );
  const loadedTime = (entry: InventoryEntry) => new Date(entry.loadedAt || 0).getTime();
  const all = [...entries, ...arrivals].sort((a, b) => loadedTime(a) - loadedTime(b));
  if (left <= 0) return all;
  return all.flatMap((entry) => {
    const taken = Math.min(entry.quantity, left);
    left -= taken;
    const quantity = entry.quantity - taken;
    return quantity > 0.0001 ? [{ ...entry, quantity }] : [];
  });
}

/** Lots in a godown silo, from the movements into and out of it. */
export function buildGodownEntries(siloId: string, dryingEvents: any[] = []): InventoryEntry[] {
  return buildPaddyEntries(siloId, [], dryingEvents);
}

export function buildRiceEntries(
  siloId: string,
  productionRuns: any[] = [],
  riceSales: any[] = [],
  polishingRuns: any[] = [],
  dryingEvents: any[] = [],
): InventoryEntry[] {
  const runEntries = (productionRuns ?? [])
    .filter((run: any) => String(run.rice_silo_id) === String(siloId))
    .sort(
      (a: any, b: any) =>
        new Date(a.run_date || a.created_at || 0).getTime() -
        new Date(b.run_date || b.created_at || 0).getTime(),
    )
    .map((run: any) => {
      const lotNumber = run.paddy_batches?.paddy_intakes?.[0]?.lot_number || "—";
      const variety = run.paddy_batches?.variety || "—";
      const processStage = sentenceCaseProcess(
        normalizeProcess(run.paddy_issued_for_production?.process),
      );
      const startingQty = toNumber(run.rice_qtl);
      const soldQty = (riceSales ?? [])
        .filter((sale: any) => String(sale.production_run_id) === String(run.id))
        .reduce((sum, sale) => sum + toNumber(sale.quantity), 0);
      const polishedQty = (polishingRuns ?? [])
        .filter(
          (polish: any) =>
            String(polish.production_run_id) === String(run.id) &&
            String(polish.rice_silo_id) === String(siloId),
        )
        .reduce((sum, polish) => sum + toNumber(polish.input_rice_qty), 0);
      const remainingQty = Math.max(0, startingQty - soldQty - polishedQty);
      return {
        id: run.id,
        lotNumber,
        variety,
        quantity: remainingQty,
        processStage,
        sourceLabel: run.paddy_batches?.batch_number || "Production run",
        riceStage: "unpolished" as const,
        loadedAt: run.run_date || run.created_at || null,
        unloadedAt: null,
        ...buildBatchTimestampFields(run.run_date || run.created_at || null, null),
        movementHistory: [
          {
            id: `${run.id}-in`,
            label: "Produced into rice silo",
            qty: startingQty,
            createdAt: run.run_date || run.created_at || null,
          },
          ...(soldQty > 0
            ? [{ id: `${run.id}-sale`, label: "Dispatch / sale", qty: soldQty, createdAt: null }]
            : []),
          ...(polishedQty > 0
            ? [
                {
                  id: `${run.id}-polish`,
                  label: "Moved for polishing",
                  qty: polishedQty,
                  createdAt: null,
                },
              ]
            : []),
        ],
      };
    });

  return withStorageMoves(
    siloId,
    runEntries.filter((entry) => entry.quantity > 0),
    dryingEvents,
  );
}

export function buildRiceHistoryEntries(
  siloId: string,
  productionRuns: any[] = [],
  riceSales: any[] = [],
  polishingRuns: any[] = [],
): InventoryEntry[] {
  return (productionRuns ?? [])
    .filter((run: any) => String(run.rice_silo_id) === String(siloId))
    .map((run: any) => {
      const lotNumber = run.paddy_batches?.paddy_intakes?.[0]?.lot_number || "—";
      const variety = run.paddy_batches?.variety || "—";
      const processStage = sentenceCaseProcess(
        normalizeProcess(run.paddy_issued_for_production?.process),
      );
      const startingQty = toNumber(run.rice_qtl);
      const soldQty = (riceSales ?? [])
        .filter((sale: any) => String(sale.production_run_id) === String(run.id))
        .reduce((sum, sale) => sum + toNumber(sale.quantity), 0);
      const polishedQty = (polishingRuns ?? [])
        .filter(
          (polish: any) =>
            String(polish.production_run_id) === String(run.id) &&
            String(polish.rice_silo_id) === String(siloId),
        )
        .reduce((sum, polish) => sum + toNumber(polish.input_rice_qty), 0);
      return {
        id: `rice-history-${run.id}`,
        lotNumber,
        variety,
        quantity: startingQty,
        processStage,
        sourceLabel: run.paddy_batches?.batch_number || "Production run",
        loadedAt: run.run_date || run.created_at || null,
        unloadedAt: null,
        ...buildBatchTimestampFields(run.run_date || run.created_at || null, null),
        movementHistory: [
          {
            id: `rice-history-${run.id}-in`,
            label: "Produced into rice silo",
            qty: startingQty,
            createdAt: run.run_date || run.created_at || null,
          },
          ...(soldQty > 0
            ? [
                {
                  id: `rice-history-${run.id}-sale`,
                  label: "Dispatch / sale",
                  qty: soldQty,
                  createdAt: null,
                },
              ]
            : []),
          ...(polishedQty > 0
            ? [
                {
                  id: `rice-history-${run.id}-polish`,
                  label: "Moved for polishing",
                  qty: polishedQty,
                  createdAt: null,
                },
              ]
            : []),
        ],
      };
    });
}

function resolveFinalRiceMetadata(dest: any) {
  const polishingBatch = dest.polishing_batch_id;
  const riceBatch = polishingBatch?.rice_batch_id || polishingBatch?.rice_batch;
  const variety = String(riceBatch?.variety || "").trim() || "Polished Rice";
  const processStage = sentenceCaseProcess(
    normalizeProcess(String(riceBatch?.process || "polished rice").trim() || "polished rice"),
  );

  return { variety, processStage };
}

export function buildFinalRiceEntries(
  siloId: string,
  finalRiceDestinations: any[] = [],
  dryingEvents: any[] = [],
): InventoryEntry[] {
  const polished = (finalRiceDestinations ?? [])
    .filter(
      (dest: any) =>
        String(dest.final_rice_silo_id) === String(siloId) &&
        dest.polishing_batch_id?.status === "completed" &&
        toNumber(dest.remaining_qty_qtl) > 0,
    )
    .sort((a: any, b: any) => {
      const aTime = new Date(a.polishing_batch_id?.completed_at || 0).getTime();
      const bTime = new Date(b.polishing_batch_id?.completed_at || 0).getTime();
      if (aTime !== bTime) return aTime - bTime;
      return (a.sequence_no || 0) - (b.sequence_no || 0);
    })
    .map((dest: any) => {
      const remainingQty = toNumber(dest.remaining_qty_qtl);
      const { variety, processStage } = resolveFinalRiceMetadata(dest);
      return {
        id: `final-rice-${dest.id}`,
        destinationId: String(dest.id),
        riceStage: "finished" as const,
        lotNumber: dest.polishing_batch_id?.batch_number || "—",
        variety,
        quantity: remainingQty,
        processStage,
        sourceLabel: dest.polishing_batch_id?.batch_number || "Polishing batch",
        loadedAt: dest.polishing_batch_id?.completed_at || null,
        unloadedAt: null,
        ...buildBatchTimestampFields(dest.polishing_batch_id?.completed_at || null, null),
        sequenceNo: dest.sequence_no || 0,
        movementHistory: [
          {
            id: `final-rice-${dest.id}-in`,
            label: "Finished into final rice silo",
            qty: toNumber(dest.quantity_qtl),
            createdAt: dest.polishing_batch_id?.completed_at || null,
          },
        ],
      };
    });
  return withStorageMoves(siloId, polished, dryingEvents);
}

export function buildFinalRiceHistoryEntries(
  siloId: string,
  finalRiceDestinations: any[] = [],
): InventoryEntry[] {
  return (finalRiceDestinations ?? [])
    .filter(
      (dest: any) =>
        String(dest.final_rice_silo_id) === String(siloId) &&
        dest.polishing_batch_id?.status === "completed",
    )
    .sort((a: any, b: any) => {
      const aTime = new Date(a.polishing_batch_id?.completed_at || 0).getTime();
      const bTime = new Date(b.polishing_batch_id?.completed_at || 0).getTime();
      if (aTime !== bTime) return aTime - bTime;
      return (a.sequence_no || 0) - (b.sequence_no || 0);
    })
    .map((dest: any) => {
      const { variety, processStage } = resolveFinalRiceMetadata(dest);
      return {
        id: `final-rice-history-${dest.id}`,
        destinationId: dest.id,
        lotNumber: dest.polishing_batch_id?.batch_number || "—",
        variety,
        quantity: toNumber(dest.quantity_qtl),
        processStage,
        sourceLabel: dest.polishing_batch_id?.batch_number || "Polishing batch",
        loadedAt: dest.polishing_batch_id?.completed_at || null,
        unloadedAt: null,
        ...buildBatchTimestampFields(dest.polishing_batch_id?.completed_at || null, null),
        movementHistory: [
          {
            id: `final-rice-history-${dest.id}-in`,
            label: "Finished into final rice silo",
            qty: toNumber(dest.quantity_qtl),
            createdAt: dest.polishing_batch_id?.completed_at || null,
          },
        ],
      };
    });
}

export function getDerivedQty(
  silo: {
    id: string;
    type: string;
    quantity: number | null;
    activity_status?: string | null;
    loading_qty_qtl?: number | null;
  },
  dryingEvents: any[] = [],
  productionRuns: any[] = [],
  riceSales: any[] = [],
  polishingRuns: any[] = [],
  finalRiceDestinations: any[] = [],
  issued: any[] = [],
) {
  const baseQty = Number(silo.quantity || 0);

  if (silo.type === "dryer") {
    // storage_places.quantity is reconciled by the unload lifecycle and is the
    // authoritative current fill; never preserve stale historical quantities.
    return Math.max(0, baseQty);
  }

  if (silo.type === "paddy_silo") {
    const activityStatus = String(silo.activity_status || "")
      .trim()
      .toLowerCase();
    const queuedLoadQty = Number((silo as any)?.loading_qty_qtl ?? 0);

    if (activityStatus === "loading") {
      return Math.max(0, baseQty - queuedLoadQty);
    }
    return baseQty;
  }

  if (silo.type === "mill_paddy_silo") {
    return baseQty;
  }

  if (silo.type === "cooker" || silo.type === "boiler") {
    return baseQty;
  }

  if (silo.type === "rice_silo") {
    const derivedQty = buildRiceEntries(
      silo.id,
      productionRuns,
      riceSales,
      polishingRuns,
      dryingEvents,
    ).reduce((sum, entry) => sum + entry.quantity, 0);
    return Math.max(baseQty, derivedQty);
  }

  if (silo.type === "final_rice_silo") {
    const derivedQty = buildFinalRiceEntries(silo.id, finalRiceDestinations, dryingEvents).reduce(
      (sum, entry) => sum + entry.quantity,
      0,
    );
    return Math.max(baseQty, derivedQty);
  }

  return baseQty;
}

export function allocateQuantityFromFifo(entries: InventoryEntry[], requestedQty: number) {
  const allocations: Array<{ entry: InventoryEntry; quantity: number }> = [];
  let remainingQty = Math.max(0, requestedQty);
  for (const entry of entries) {
    if (remainingQty <= 0) break;
    const qty = Math.min(entry.quantity, remainingQty);
    if (qty > 0) {
      allocations.push({ entry, quantity: qty });
      remainingQty -= qty;
    }
  }
  return allocations;
}

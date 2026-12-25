import { createFileRoute } from "@tanstack/react-router";
import { processKey } from "@/lib/processes";
import { useProcesses } from "@/lib/use-processes";
import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/db";
import { batchTimes, type PlaceActivity } from "@/lib/batch-times";
import { buildMachineContentEntries, buildMachineHistoryEntries } from "@/lib/machine-history";
import { PageHeader } from "@/components/page-header";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Progress } from "@/components/ui/progress";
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import {
  ton,
  pct,
  fmtDate,
  fmtDateTime,
  formatDurationHHMMSS,
  sentenceCaseProcess,
} from "@/lib/format";
import { SiloDisplayGraphic } from "@/components/silo-display-graphic";
import { StorageActivityCard } from "@/components/storage-activity-card";
import { toast } from "sonner";
import { MillBatchReportLink } from "@/components/mill-batch-report";
import { isMillBatchName } from "@/lib/mill-batches";
import { useLanguage } from "@/lib/language";
import { getIntlLocale } from "@/lib/language-settings";
import {
  InventoryEntry,
  buildPaddyEntries,
  buildPaddyHistoryEntries,
  buildMillPaddyEntries,
  buildMillPaddyHistoryEntries,
  buildDryerEntries,
  buildCurrentDryerEntries,
  buildDryerHistoryEntries,
  buildRiceEntries,
  buildRiceHistoryEntries,
  buildFinalRiceEntries,
  buildFinalRiceHistoryEntries,
  getDerivedQty,
  nameMoveSides,
} from "@/lib/inventory";
import {
  historyBatchIdOf,
  lotsFromInventory,
  useMismatchGuard,
} from "@/components/grain-mismatch-guard";
import { useGodownArrivals, type GodownArrivalEntry } from "@/components/godown-arrival";
import { routeMuteNote } from "@/lib/owner-alerts";
import { useOwnerAlerts } from "@/lib/use-owner-alerts";
import { transferQuantityProblem } from "@/lib/storage-moves";
import { isGodown, productLabel } from "@/lib/godown-arrivals";
import { isStorageLocationHolding, restingStatus, roomLeft } from "@/lib/storage-activity";

import {
  cookerBatchToUnload,
  equipmentProcessDone,
  isCookerLikeType,
} from "@/lib/cooker-equipment";
import { createInFlight } from "@/lib/in-flight";
import { TransferSideBox } from "@/components/transfer-side-box";
import { RouteNotice } from "@/components/route-notice";
import { useRouteNotices } from "@/lib/use-route-notices";
import { dryerSourceAllocations, newDryingSessionId, planDryerUnload } from "@/lib/dryer-issue";
import { allowedDestinations, DESTINATION_TYPES } from "@/lib/transfer-rules";
import { useTransferRules } from "@/lib/use-transfer-rules";
import { TransferAdjustmentsEditor } from "@/components/transfer-adjustments";
import {
  adjustmentPayload,
  adjustmentsError,
  receivedQuantity,
  type AdjustmentEntry,
} from "@/lib/transfer-adjustments";

/**
 * The rows of a list the screen reads. A list that could not be read says so instead of
 * looking like an empty one.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- this screen reads loosely typed rows
function loadedRows(result: { data: any[] | null; error: unknown }): any[] {
  if (result.error) {
    console.error("Silos could not load a list:", result.error);
    toast.error("Some stock records could not be loaded. The figures shown may be incomplete.", {
      id: "silos-load-failed",
    });
    throw result.error;
  }
  return result.data ?? [];
}
import {
  isGodownKind,
  isRiceKind,
  isStorageKind,
  movePath,
  siloTransferKinds as transferKindsFor,
  storageEntries,
  storageMoveLots,
} from "@/lib/storage-moves";
import type { ProcessStep } from "@/lib/processes";
const SILO_TYPES = [
  { key: "paddy_silo", label: "Paddy Silo" },
  { key: "mill_paddy_silo", label: "Mill Paddy Silo" },
  { key: "dryer", label: "Dryers" },
  { key: "cooker", label: "Cookers" },
  { key: "boiler", label: "Boilers" },
  { key: "godown", label: "Godowns" },
  { key: "godown_silos", label: "Godown Silos" },
  { key: "rice_silo", label: "Rice Silo" },
  { key: "final_rice_silo", label: "Final Rice Silos" },
] as const;

const TYPE_LABELS: Record<string, string> = {
  paddy_silo: "Paddy Silo",
  mill_paddy_silo: "Mill Paddy Silo",
  dryer: "Dryer",
  cooker: "Cooker",
  boiler: "Boiler",
  godown: "Godown",
  godown_silos: "Godown Silo",
  rice_silo: "Rice Silo",
  final_rice_silo: "Final Rice Silos",
};

type StorageSilo = {
  id: string;
  name: string;
  type: string;
  quantity: number | null;
  capacity: number | null;
  activity_status?: string | null;
  loading_started_at?: string | null;
  loaded_at?: string | null;
  loading_qty_qtl?: number | null;
  loading_process?: string | null;
  drying_started_at?: string | null;
  drying_completed_at?: string | null;
  loading_variety?: string | null;
  drying_status?: string | null;
  drying_qty?: number | string | null;
  unloading_qty?: number | string | null;
  unloading_started_at?: string | null;
};

/**
 * Silo contents come from the movement record, so a batch disappears once it has left the silo.
 * Batches that came out of a cooker get their cooking analysis attached, and the list never
 * adds up to more than the silo actually holds (oldest stock is taken as the part that left).
 */
function finalizeSiloEntries(
  entries: InventoryEntry[],
  siloQuantity: number,
  operations: any[] = [],
): InventoryEntry[] {
  let surplus = entries.reduce((sum, entry) => sum + Number(entry.quantity || 0), 0) - siloQuantity;
  const sorted = [...entries].sort(
    (a, b) => new Date(a.loadedAt || 0).getTime() - new Date(b.loadedAt || 0).getTime(),
  );
  const kept: InventoryEntry[] = [];
  sorted.forEach((entry) => {
    let quantity = Number(entry.quantity || 0);
    if (surplus > 0.0005) {
      const removed = Math.min(surplus, quantity);
      quantity -= removed;
      surplus -= removed;
    }
    if (quantity <= 0.0005) return;
    let analysisRecords = entry.analysisRecords;
    if (entry.sourceType === "cooked_plant_batch" && entry.sourceBatchId) {
      for (const operation of operations) {
        const cooked = Array.isArray(operation?.cooked_plant_batches)
          ? operation.cooked_plant_batches
          : operation?.cooked_plant_batches
            ? [operation.cooked_plant_batches]
            : [];
        const match = cooked.find((item: any) => String(item.id) === String(entry.sourceBatchId));
        if (!match) continue;
        const cookerBatch = Array.isArray(operation.cooker_plant_batches)
          ? operation.cooker_plant_batches[0]
          : operation.cooker_plant_batches;
        // Boiling or cooking analysis, so the table names the right step and not drying.
        const analysisStep =
          String(match.process_done || operation.process_done || "").toLowerCase() === "boiled"
            ? "Boiling"
            : "Cooking";
        analysisRecords = [
          ...(match.cooker_analysis_records ?? []),
          ...(cookerBatch?.cooker_analysis_records ?? []),
        ].map((record: any) => ({ ...record, analysis_step: analysisStep }));
        break;
      }
    }
    kept.push({ ...entry, quantity, analysisRecords });
  });
  return kept;
}

function formatStoredTon(value: number | string | null | undefined) {
  if (value == null || value === "") return "—";
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return "—";
  return numeric.toLocaleString(getIntlLocale(), { maximumFractionDigits: 2 });
}

function formatStoredExact(value: number | string | null | undefined) {
  if (value == null || value === "") return "—";
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return "—";
  return numeric.toLocaleString(getIntlLocale(), { maximumFractionDigits: 2 });
}

function getFillLabel(quantity: number, capacity?: number | null) {
  if (capacity == null) return "Capacity unknown";
  if (capacity === 0) return "No capacity set";
  if (quantity <= 0) return "Empty";
  if (quantity >= capacity) return "Full";
  return "Available";
}

function getLastEvent(entries: InventoryEntry[], field: "loadedAt" | "unloadedAt") {
  return entries
    .filter((entry) => entry[field])
    .sort(
      (a, b) =>
        new Date((b[field] as string) || 0).getTime() -
        new Date((a[field] as string) || 0).getTime(),
    )[0];
}

function getUnloadEvents(entry: InventoryEntry) {
  const events = (entry.movementHistory ?? []).filter((movement) =>
    String(movement.label || "")
      .toLowerCase()
      .includes("drain"),
  );
  const total = events.reduce((sum, movement) => sum + Number(movement.qty || 0), 0);
  const last = events
    .filter((movement) => movement.createdAt)
    .sort(
      (a, b) =>
        new Date(b.createdAt as string).getTime() - new Date(a.createdAt as string).getTime(),
    )[0];
  return { events, total, last };
}

function summarizeSiloContents(
  selectedSilo: StorageSilo,
  selectedInventory: InventoryEntry[],
  selectedHistory: InventoryEntry[],
) {
  const batchCount = selectedInventory.length;
  const batchSummary =
    batchCount > 0
      ? selectedInventory
          .slice(0, 3)
          .map(
            (entry) =>
              `${entry.sourceLabel || entry.lotNumber || "—"} (${entry.variety}, ${formatStoredTon(entry.quantity)})`,
          )
          .join("; ")
      : "No active batches.";

  const currentContents =
    selectedInventory.length > 0
      ? `${selectedInventory.length} batch${selectedInventory.length === 1 ? "" : "es"} present, ${selectedInventory
          .map((entry) => entry.variety)
          .filter((v) => v && v !== "—")
          .join(", ")}`
      : "No inventory currently assigned.";

  const lastLoaded = getLastEvent(selectedHistory, "loadedAt");
  const lastUnloaded = getLastEvent(selectedHistory, "unloadedAt");

  const loadText = lastLoaded
    ? `Most recently loaded: ${lastLoaded.sourceLabel || lastLoaded.lotNumber || "batch"} on ${fmtDateTime(new Date(lastLoaded.loadedAt as string))}.`
    : "No load events recorded.";

  const unloadText = lastUnloaded
    ? `Most recently unloaded: ${lastUnloaded.sourceLabel || lastUnloaded.lotNumber || "batch"} on ${fmtDateTime(new Date(lastUnloaded.unloadedAt as string))}.`
    : "No unload events recorded.";

  const contentType =
    selectedSilo.type === "rice_silo" || selectedSilo.type === "final_rice_silo" ? "rice" : "paddy";
  const siloTypeLabel = TYPE_LABELS[selectedSilo.type] || selectedSilo.type;

  return [
    `This ${siloTypeLabel} currently holds ${batchCount} batch${batchCount === 1 ? "" : "es"}.`,
    `Current contents: ${contentType} — ${currentContents}.`,
    batchSummary !== "No active batches." ? `Batches: ${batchSummary}.` : batchSummary,
    loadText,
    unloadText,
  ].filter(Boolean);
}

function generateSiloAssistantAnswer(
  question: string,
  selectedSilo: StorageSilo | null,
  selectedInventory: InventoryEntry[],
  selectedHistory: InventoryEntry[],
) {
  if (!selectedSilo) return "Select a silo to ask questions about its contents.";
  const normalized = question.trim().toLowerCase();
  const summary = summarizeSiloContents(selectedSilo, selectedInventory, selectedHistory);
  if (!normalized) return summary.join(" ");

  const isLoadedQuestion = /(load|loaded|in to|received|enter)/.test(normalized);
  const isUnloadedQuestion = /(unload|unloaded|out of|exit|left)/.test(normalized);
  const isBatchQuestion = /(batch|batches|lot|variety|split)/.test(normalized);
  const isDryingQuestion = /(dry|drying)/.test(normalized);
  const isSiloQuestion = /(silo|contains|what is|where)/.test(normalized);

  const lastLoaded = getLastEvent(selectedHistory, "loadedAt");
  const lastUnloaded = getLastEvent(selectedHistory, "unloadedAt");

  if (isLoadedQuestion && !isUnloadedQuestion) {
    return lastLoaded
      ? `The silo was most recently loaded with ${lastLoaded.sourceLabel || lastLoaded.lotNumber || "a batch"} on ${fmtDateTime(new Date(lastLoaded.loadedAt as string))}.`
      : "There are no recorded load events for this silo.";
  }

  if (isUnloadedQuestion && !isLoadedQuestion) {
    return lastUnloaded
      ? `The silo was most recently unloaded from ${lastUnloaded.sourceLabel || lastUnloaded.lotNumber || "a batch"} on ${fmtDateTime(new Date(lastUnloaded.unloadedAt as string))}.`
      : "There are no recorded unload events for this silo.";
  }

  if (isDryingQuestion) {
    const dryingBatches = selectedInventory.filter(
      (entry) => entry.processStage.toLowerCase().includes("dry") || selectedSilo.type === "dryer",
    );
    return dryingBatches.length > 0
      ? `Drying batches currently in this silo: ${dryingBatches.map((entry) => `${entry.sourceLabel || entry.lotNumber || "—"} (${entry.variety}, ${ton(entry.quantity)})`).join("; ")}.`
      : "No drying batches are currently assigned to this silo.";
  }

  if (isBatchQuestion || isSiloQuestion) {
    return summary.join(" ");
  }

  return summary.join(" ");
}

function normalizeIssueName(value: any) {
  const raw = ((value || "Input Batch") as string).trim().replace(/\s+/g, " ");
  return raw || "Input Batch";
}

function makeDryingBatchLabels(events: any[] = [], count: number) {
  const existing = new Set(
    (events ?? []).map((event: any) => String(event?.issued_group_key || "").trim()),
  );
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

function normalizeProcess(value: any) {
  return sentenceCaseProcess(processKey(value));
}

function getIssueRecord(issue: any) {
  return Array.isArray(issue) ? issue[0] : issue;
}

function getBatchRecord(issue: any) {
  const batch = getIssueRecord(issue)?.paddy_batches;
  return Array.isArray(batch) ? batch[0] : batch;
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

function getSiloSummary(type: string) {
  switch (type) {
    case "paddy_silo":
      return "Derived from production issuance and dryer movement. The silo page is the live source of truth for current paddy holding.";
    case "mill_paddy_silo":
      return "Derived from unloading events from the dryer. This shows paddy that has been moved into milling storage.";
    case "dryer":
      return "Derived from issue and unload events. The balance changes as paddy enters and leaves the dryer.";
    case "rice_silo":
      return "Derived from production output, sales and polishing movement so the current holding always reflects live stock.";
    case "final_rice_silo":
      return "Derived from polishing completion and dispatch activity so dispatch-ready stock is always current.";
    default:
      return "Storage silo.";
  }
}

function buildSiloAssistantReply(
  question: string,
  siloType: string | null,
  silos: StorageSilo[],
  inventory: InventoryEntry[],
  history: InventoryEntry[],
  quantity: number,
  capacity: number | null,
  averageFill: number,
  status: string,
) {
  const typeLabel = siloType ? (TYPE_LABELS[siloType] ?? siloType) : "Selected silo type";
  const typeLabelLower = typeLabel.toLowerCase();
  const groupLabel = siloType
    ? `${typeLabelLower.replace(/\s*silo$/, "")} silos`.trim()
    : "selected silo types";

  if (!siloType) {
    return "Select a silo type to ask questions about the current group.";
  }

  if (silos.length === 0) {
    return `There are no ${groupLabel} configured yet.`;
  }

  const normalized = question.trim().toLowerCase();
  const varietyList = Array.from(
    new Set(inventory.map((entry) => entry.variety).filter((value) => value && value !== "—")),
  );
  const processList = Array.from(
    new Set(inventory.map((entry) => entry.processStage).filter(Boolean)),
  );
  const topEntries = inventory.slice(0, 3);
  const latestMovements = history.flatMap((entry) => entry.movementHistory ?? []).slice(-3);

  const containsAny = (keywords: string[]) =>
    keywords.some((keyword) => normalized.includes(keyword));

  const defaultSummary = () => {
    const parts: string[] = [
      `${groupLabel} currently hold ${formatStoredTon(quantity)} total stock across ${silos.length} silo${silos.length === 1 ? "" : "s"}.`,
    ];
    if (capacity != null) {
      parts.push(
        `Total capacity is ${formatStoredTon(capacity)} and average fill is ${pct(averageFill * 100)}.`,
      );
    }
    if (varietyList.length > 0) {
      parts.push(`Live varieties include ${varietyList.join(", ")}.`);
    }
    return parts.join(" ");
  };

  const findSpecificSilo = () => {
    const match = normalized.match(/silo\s*(\d+)/);
    if (match) {
      const targetNumber = match[1];
      const exact = silos.find((silo) => silo.name?.toLowerCase().includes(`silo ${targetNumber}`));
      if (exact) return exact;
      const ends = silos.find((silo) => silo.name?.toLowerCase().endsWith(` ${targetNumber}`));
      if (ends) return ends;
    }

    return silos.find((silo) => silo.name?.toLowerCase().includes(normalized));
  };

  const specificSilo = findSpecificSilo();
  if (
    specificSilo &&
    containsAny(["update", "status", "how much", "holding", "stock", "fill", "capacity"])
  ) {
    const siloCapacity = specificSilo.capacity != null ? Number(specificSilo.capacity) : null;
    const siloQuantity = Number(specificSilo.quantity || 0);
    const siloFill = siloCapacity ? Math.round((siloQuantity / siloCapacity) * 100) : 0;
    const siloStatus = getFillLabel(siloQuantity, siloCapacity);
    const siloFree =
      siloCapacity != null ? formatStoredTon(Math.max(0, siloCapacity - siloQuantity)) : "unknown";
    return `${specificSilo.name} currently holds ${formatStoredTon(siloQuantity)}${siloCapacity != null ? ` of ${formatStoredTon(siloCapacity)} capacity (${siloFill}%)` : ""}. Status: ${siloStatus}. Free space: ${siloFree}.`;
  }

  if (!normalized) {
    return defaultSummary();
  }

  if (
    containsAny(["current holding", "what it holds", "what does", "what is in", "currently holds"])
  ) {
    const capacityText = capacity != null ? ` of ${formatStoredTon(capacity)} capacity` : "";
    if (topEntries.length === 0) {
      return `${typeLabel} silos currently hold ${formatStoredTon(quantity)}${capacityText}. They currently have no live lots assigned.`;
    }
    const summary = topEntries
      .map(
        (entry) =>
          `${entry.sourceLabel || entry.lotNumber || "Lot"} · ${entry.variety} · ${formatStoredTon(entry.quantity)}`,
      )
      .join(" | ");
    return `${typeLabel} silos currently hold ${formatStoredTon(quantity)}${capacityText}. Current contents include: ${summary}${inventory.length > topEntries.length ? ` · +${inventory.length - topEntries.length} more` : ""}.`;
  }

  if (
    containsAny([
      "how much",
      "quantity",
      "stock",
      "holding",
      "amount",
      "fill",
      "capacity",
      "filled",
      "full",
    ])
  ) {
    const capacityText = capacity != null ? ` with capacity ${formatStoredTon(capacity)}` : "";
    const fillText =
      capacity != null ? ` and average fill is ${Math.round((quantity / capacity) * 100)}%` : "";
    return `${typeLabel} silos currently hold ${formatStoredTon(quantity)}${capacityText}.${fillText}`;
  }

  if (containsAny(["which", "which silos", "filled", "full", "fill", "most", "least"])) {
    const filledSilos = silos.filter((silo) => {
      const siloCapacity = silo.capacity != null ? Number(silo.capacity) : null;
      return siloCapacity != null && Number(silo.quantity || 0) / siloCapacity >= 0.9;
    });
    if (filledSilos.length === 0) {
      return `No ${typeLabelLower} are currently at or above 90% capacity.`;
    }
    return `The following ${typeLabelLower} are nearly full: ${filledSilos.map((silo) => silo.name).join(", ")}.`;
  }

  if (containsAny(["inventory", "inside", "batch", "lot", "items", "what is in"])) {
    if (topEntries.length === 0) {
      return `${typeLabel} silos have no live lots assigned right now.`;
    }
    const summary = topEntries
      .map(
        (entry) =>
          `${entry.sourceLabel || entry.lotNumber || "Lot"} · ${entry.variety} · ${formatStoredTon(entry.quantity)}`,
      )
      .join(" | ");
    return `Current inventory in ${typeLabel.toLowerCase()} silos: ${summary}${inventory.length > topEntries.length ? ` · +${inventory.length - topEntries.length} more` : ""}.`;
  }

  if (containsAny(["variety", "varieties", "crop"])) {
    if (varietyList.length === 0) {
      return `No variety data is available for ${typeLabel.toLowerCase()} yet.`;
    }
    return `Varieties currently represented in ${typeLabel.toLowerCase()}: ${varietyList.join(", ")}.`;
  }

  if (containsAny(["history", "movement", "recent", "latest", "transfer"])) {
    if (latestMovements.length === 0) {
      return `${typeLabel} have no movement history yet.`;
    }
    return `Recent movements for ${typeLabel.toLowerCase()}: ${latestMovements.map((movement) => `${movement.label} (${ton(movement.qty)})`).join(" | ")}.`;
  }

  if (containsAny(["status", "summary", "overview"])) {
    const capacityText =
      capacity != null
        ? ` out of ${ton(capacity)} capacity (${Math.round((quantity / capacity) * 100)}%)`
        : "";
    return `${typeLabel} are ${status.toLowerCase()}${capacityText}.`;
  }

  if (containsAny(["process", "stage"])) {
    if (processList.length === 0) {
      return `${typeLabel} do not have any process-stage details recorded yet.`;
    }
    return `Process stages present in ${typeLabel.toLowerCase()}: ${processList.join(", ")}.`;
  }

  return defaultSummary();
}

function formatBatchLabel(entry: InventoryEntry, siloType?: string) {
  const quantityText = entry.quantity != null ? ` · ${formatStoredExact(entry.quantity)}` : "";

  if (siloType === "paddy_silo") {
    return `${entry.sourceLabel || "Input batch"}${quantityText}`;
  }

  // A Mill Batch keeps its own name wherever it is stored.
  if (isMillBatchName(entry.sourceLabel)) {
    return `${String(entry.sourceLabel).trim()}${quantityText}`;
  }

  if (siloType === "rice_silo") {
    const batchLabel =
      entry.sourceLabel && entry.sourceLabel !== "Production run"
        ? entry.sourceLabel
        : entry.lotNumber;
    return `Mill batch no. ${batchLabel || "—"}${quantityText}`;
  }

  if (siloType === "final_rice_silo") {
    const batchLabel =
      entry.sourceLabel && entry.sourceLabel !== "Polishing run"
        ? entry.sourceLabel
        : entry.lotNumber;
    return `RB ${batchLabel || "—"}${quantityText}`;
  }

  if (entry.sourceLabel && entry.sourceLabel !== "Drying batch") {
    return `${entry.sourceLabel}${quantityText}`;
  }

  if (entry.lotNumber && entry.lotNumber !== "—") {
    return `Lot ${entry.lotNumber}${quantityText}`;
  }

  return quantityText ? quantityText.slice(3) : "—";
}

/** What a godown or godown silo holds, one entry per lot with its product and variety. */
function godownLotEntries(lots: any[] | null | undefined, godownId: unknown): InventoryEntry[] {
  return (lots ?? [])
    .filter((lot: any) => String(lot.godown_id) === String(godownId))
    .map((lot: any) => ({
      id: String(lot.id),
      quantity: Number(lot.quantity_qtl || 0),
      variety: lot.variety || "—",
      processStage: "—",
      product: productLabel(lot.product),
      sourceLabel: lot.lot_number || "Lot",
      lotNumber: lot.lot_number || "—",
      movementHistory: [
        {
          id: String(lot.id),
          label: "Godown lot",
          qty: Number(lot.quantity_qtl || 0),
          createdAt: lot.updated_at || new Date().toISOString(),
        },
      ],
      loadedAt: lot.updated_at || null,
      unloadedAt: null,
    }));
}

/** The kinds of container the Silos transfer can move grain into, per kind it moves out of. */
function siloTransferKinds(sourceType: string | null | undefined): string[] {
  return transferKindsFor(sourceType, DESTINATION_TYPES);
}
/** A source that must name where its grain goes; the others may also leave the mill's stock. */
const NEEDS_DESTINATION = [
  "paddy_silo",
  "godown",
  "godown_silos",
  "rice_silo",
  "dryer",
  "cooker",
  "boiler",
];

export const Route = createFileRoute("/_authenticated/silos")({
  head: () => ({ meta: [{ title: "Silos — Rice Mill Ops" }] }),
  component: Page,
});

function Page() {
  const { t } = useLanguage();
  useProcesses();
  const qc = useQueryClient();
  const [activeTab, setActiveTab] = useState<(typeof SILO_TYPES)[number]["key"]>("paddy_silo");
  const [selectedSiloId, setSelectedSiloId] = useState<string | null>(null);
  const [traceabilityQuery, setTraceabilityQuery] = useState("");
  const [assistantQuestion, setAssistantQuestion] = useState("");
  const [assistantAnswer, setAssistantAnswer] = useState<string | null>(null);
  const [assistantStatus, setAssistantStatus] = useState<string | null>(null);
  const [movementTab, setMovementTab] = useState<"all" | "in" | "out">("all");
  const [movementShowAll, setMovementShowAll] = useState(false);
  const [batchHistoryDialogOpen, setBatchHistoryDialogOpen] = useState(false);
  const [batchHistoryEntries, setBatchHistoryEntries] = useState<Array<any>>([]);
  const [tabControlsVisible, setTabControlsVisible] = useState<Record<string, boolean>>(() => {
    const map: Record<string, boolean> = {};
    (SILO_TYPES || []).forEach((t: any) => (map[t.key] = false));
    return map;
  });
  const [transferDialogOpen, setTransferDialogOpen] = useState(false);
  const [transferSourceId, setTransferSourceId] = useState<string | null>(null);
  const [transferDestinationId, setTransferDestinationId] = useState("");
  const [transferQuantity, setTransferQuantity] = useState("");
  const [transferRemarks, setTransferRemarks] = useState("");
  const [transferAdjustments, setTransferAdjustments] = useState<AdjustmentEntry[]>([]);

  const { data: silos } = useQuery({
    queryKey: ["silos-storage-places"],
    queryFn: async () =>
      loadedRows(
        await supabase
          .from("storage_places")
          .select(
            "id, name, type, quantity, capacity, activity_status, loading_started_at, loaded_at, loading_qty_qtl, loading_process, loading_variety, drying_status, drying_qty, unloading_qty, unloading_started_at, drying_started_at, drying_completed_at",
          )
          .order("name"),
      ).map((silo: any) => ({ ...silo, capacity: silo.capacity ?? null })) as StorageSilo[],
    refetchInterval: 3000,
  });

  const unloadMutation = useMutation({
    mutationFn: async ({
      sourceId,
      destinationId,
      quantity,
      remarks,
      adjustments,
      godown,
    }: {
      sourceId: string;
      destinationId?: string;
      quantity: number;
      remarks?: string;
      adjustments?: ReturnType<typeof adjustmentPayload>;
      /** Product, lot and variety when the destination is a godown. */
      godown?: { product: string; lot: string; variety: string } | undefined;
    }) => {
      // The godown details as rows; each movement saves them in its own database step.
      const godownPlanRows = (part: number, source: string) =>
        godown && destinationId
          ? [
              {
                godown_id: destinationId,
                lot_number: godown.lot,
                product: godown.product,
                variety: godown.variety,
                quantity: part,
                source,
              },
            ]
          : null;
      const sourceSilo = (silosWithDerivedQty ?? []).find(
        (silo: StorageSilo) => String(silo.id) === String(sourceId),
      );
      if (!sourceSilo) throw new Error(t("Selected source silo was not found"));

      const qtyValue = Number(quantity || 0);
      if (!qtyValue || qtyValue <= 0) throw new Error(t("Quantity must be greater than zero"));
      if (qtyValue > Number(sourceSilo.quantity || 0))
        throw new Error(t("Selected silo does not have enough inventory to transfer"));

      const sourceQtyResult = await supabase
        .from("storage_places")
        .select("quantity")
        .eq("id", sourceId)
        .maybeSingle();
      if (sourceQtyResult.error) throw sourceQtyResult.error;
      const sourceCurrentQty = Number(sourceQtyResult.data?.quantity ?? 0);

      // A cooker or boiler is checked by its own unload, the way Plant starts it.
      if (!isCookerLikeType(sourceSilo.type)) {
        const availability = await supabase.rpc("assert_storage_locations_available", {
          p_storage_place_ids: [sourceId, ...(destinationId ? [destinationId] : [])],
        });
        if (availability.error) throw availability.error;
      }
      if (sourceCurrentQty < qtyValue && !isGodownKind(sourceSilo.type))
        throw new Error(t("Selected silo does not have enough inventory to transfer"));

      const destinationSilo = String(destinationId || "").trim()
        ? ((silosWithDerivedQty ?? []).find(
            (silo: StorageSilo) => String(silo.id) === String(destinationId),
          ) ?? null)
        : null;
      const path = destinationSilo ? movePath(sourceSilo.type, destinationSilo.type) : null;
      if (!destinationSilo && NEEDS_DESTINATION.includes(sourceSilo.type))
        throw new Error(t("Select a destination for the transfer"));
      const records = {
        issued,
        dryingEvents,
        productionRuns,
        riceSales,
        polishingRuns,
        finalRiceDestinations,
      };

      if (path === "storage") {
        // One record for the move: each lot keeps its batch, variety, process and process done.
        // The godown details go in the same step, so a refused move leaves none behind.
        const { error } = await supabase.rpc("move_stock_with_godown_plans", {
          p_source_id: sourceId,
          p_destination_id: destinationId,
          p_lots: storageMoveLots(storageEntries(sourceSilo, records), qtyValue),
          p_remarks: remarks || null,
          p_adjustments: adjustments && adjustments.length > 0 ? adjustments : null,
          p_godown_plans: godownPlanRows(qtyValue, `From ${sourceSilo.name}`),
        });
        if (error) throw error;
        return t("Moved. The batch now shows in the destination.");
      }

      if (path === "dryer_issue" || path === "cooker_issue") {
        // The same record the Plant's Issue makes, so the batch shows in the machine's
        // Active Batches and later in its Transferred Batches.
        const entries = storageEntries(sourceSilo, records);
        const sourceAllocations = dryerSourceAllocations(entries, sourceId, qtyValue);
        if (sourceAllocations.length === 0)
          throw new Error(t("Selected silo does not have identifiable source lots to issue from"));
        if (path === "cooker_issue") {
          const boiler = destinationSilo?.type === "boiler";
          const { error } = await supabase.rpc("issue_to_cooker", {
            p_cooker_id: destinationId,
            p_allocations: sourceAllocations,
            p_process: equipmentProcessDone(boiler ? "boiler" : "cooker"),
          });
          if (error) throw error;
          return boiler
            ? t("Issued to Boiler. It now shows in Plant under the Boiler's Active Batches.")
            : t("Issued to Cooker. It now shows in Plant under the Cooker's Active Batches.");
        }
        const { error } = await supabase.rpc("start_drying_batch", {
          p_session_id: newDryingSessionId(),
          p_silo_ids: [sourceId],
          p_silo_quantities: [qtyValue],
          p_silo_orders: [1],
          p_dryer_ids: [destinationId],
          p_dryer_quantities: [qtyValue],
          p_dryer_orders: [1],
          // The input batch of the lot the issue is really taken from first.
          p_paddy_issued_for_production_id: sourceAllocations[0]?.source_issue_id ?? null,
          p_source_allocations: sourceAllocations,
        });
        if (error) throw error;
        return t("Issued to Dryer. It now shows in Plant under the Dryer's Active Batches.");
      }

      if (isCookerLikeType(sourceSilo.type)) {
        // The same unload the Plant starts, so it shows in the Plant's Active Batches and
        // is completed there.
        const boiler = sourceSilo.type === "boiler";
        const { operation, mostLeft } = cookerBatchToUnload(
          cookerOperations as any[],
          sourceId,
          qtyValue,
        );
        if (!operation && mostLeft > 0)
          throw new Error(
            t("One batch in {place} holds at most {quantity} ton. Unload each batch on its own.", {
              place: sourceSilo.name,
              quantity: Number(mostLeft.toFixed(3)),
            }),
          );
        if (!operation)
          throw new Error(
            boiler
              ? t(
                  "This boiler has no batch ready to unload. An unload already started is completed in Plant.",
                )
              : t(
                  "This cooker has no batch ready to unload. An unload already started is completed in Plant.",
                ),
          );
        const { error } = await supabase.rpc("start_cooker_unload", {
          p_cooker_operation_id: operation.id,
          p_allocations: [{ destination_silo_id: destinationId, quantity: qtyValue }],
          p_godown_plans: godownPlanRows(qtyValue, boiler ? "Boiler unload" : "Cooker unload"),
        });
        if (error) throw error;
        return boiler
          ? t("Unload started. Complete it in Plant under Unload Boiler, Active Batches.")
          : t("Unload started. Complete it in Plant under Unload Cooker, Active Batches.");
      }

      if (sourceSilo.type === "dryer") {
        if (String(destinationId || "").trim() === "")
          throw new Error(t("Select a destination for the transfer"));
        // The same unload the Plant starts, taken from the dryer's finished drying batches
        // oldest first, so it shows in the Plant's Active Batches and is completed there.
        const { data: driedRows, error: driedError } = await supabase
          .from("dried_plant_batches")
          .select("id, total_quantity, unloaded_quantity, remaining_quantity, started_at")
          .eq("dryer_id", sourceId)
          .order("started_at", { ascending: true });
        if (driedError) throw driedError;
        const { data: pendingRows, error: pendingError } = await supabase
          .from("active_unload_batches")
          .select("dried_plant_batch_id, unload_quantity")
          .eq("dryer_id", sourceId)
          .eq("status", "transfer_pending");
        if (pendingError) throw pendingError;
        const plan = planDryerUnload(driedRows ?? [], pendingRows ?? [], qtyValue);
        if (plan === null)
          throw new Error(
            t(
              "This dryer does not have that much finished drying to unload. Finish the drying in Plant first.",
            ),
          );
        // Every part and its godown details in one step: all saved, or none.
        const { error } = await supabase.rpc("start_dryer_unloads", {
          p_batches: plan.map((part) => ({
            dried_batch_id: part.driedBatchId,
            unload_quantity: part.quantity,
            allocations: [
              {
                target_silo_id: destinationId,
                quantity: part.quantity,
                lot_number: godown?.lot ?? null,
              },
            ],
          })),
          p_godown_plans: plan.flatMap(
            (part) => godownPlanRows(part.quantity, "Dryer unload") ?? [],
          ),
        });
        if (error) throw error;
        return t("Unload started. Complete it in Plant under Unload Dryer, Active Batches.");
      }

      if (sourceSilo.type === "mill_paddy_silo") {
        // One issue to the mill is one Mill Batch, whatever batches are in it. Where its
        // rice is stored is chosen in Mill, Going to mill.
        const { data: transferId, error } = await supabase.rpc("issue_mill_batch", {
          p_source_silo_id: sourceId,
          p_lots: storageMoveLots(storageEntries(sourceSilo, records), qtyValue),
        });
        if (error) throw error;
        // The issue is saved by now; when its name cannot be read the message leaves it out.
        const { data: created, error: nameError } = await supabase
          .from("mill_transfers")
          .select("batch_number")
          .eq("id", transferId)
          .maybeSingle();
        if (nameError) console.error("Silos could not read the Mill Batch number:", nameError);
        const issuedAs = created?.batch_number
          ? `${t("Issued to the mill as")} ${created.batch_number}`
          : t("Issued to Mill");
        return `${issuedAs}. ${t("Choose where its rice is stored in Mill, Going to mill.")}`;
      }

      if (sourceSilo.type === "final_rice_silo") {
        // Out of stock, no destination: checked, recorded and taken off in one database step.
        const { error } = await supabase.rpc("take_stock_out_of_storage", {
          p_source_id: sourceId,
          p_lots: storageMoveLots(storageEntries(sourceSilo, records), qtyValue),
          p_remarks: remarks || null,
        });
        if (error) throw error;
        return t("Taken out of stock.");
      }

      throw new Error(t("This silo type does not support unload transfers yet"));
    },
    onSuccess: (result) => {
      toast.success(typeof result === "string" ? result : t("Transfer completed"));
      // Plant, Mill and Production read the same stock, so every screen reads it again.
      void qc.invalidateQueries();
      setTransferDialogOpen(false);
      setTransferDestinationId("");
      setTransferQuantity("");
      setTransferRemarks("");
      setTransferAdjustments([]);
      setTransferSourceId(null);
    },
    onError: (error: any) => {
      toast.error(error.message || t("Failed to complete unload transfer"));
    },
  });

  const { data: issued } = useQuery({
    queryKey: ["silos-issued"],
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

  const { data: productionRuns } = useQuery({
    queryKey: ["silos-production-runs"],
    queryFn: async () =>
      loadedRows(
        await supabase
          .from("production_runs")
          .select(
            "id, created_at, run_date, rice_qtl, paddy_used_qtl, rice_silo_id, batch_id, paddy_batches(batch_number, owner_name, variety, paddy_intakes(lot_number))), paddy_issued_for_production!paddy_issued_for_production_id(issue_name, process, issued_at)",
          )
          .order("created_at", { ascending: false }),
      ),
  });

  const { data: riceSales } = useQuery({
    queryKey: ["silos-rice-sales"],
    queryFn: async () =>
      loadedRows(await supabase.from("rice_sales").select("production_run_id, quantity")),
  });

  const { data: polishingRuns } = useQuery({
    queryKey: ["silos-polishing-runs"],
    queryFn: async () =>
      loadedRows(
        await supabase
          .from("polishing_runs")
          .select(
            "id, production_run_id, input_rice_qty, output_polished_rice_qty, rice_silo_id, process",
          ),
      ),
  });

  const { data: finalRiceDestinations } = useQuery({
    queryKey: ["silos-final-rice-destinations"],
    queryFn: async () =>
      loadedRows(
        await supabase
          .from("polishing_batch_destinations")
          .select(
            "id, final_rice_silo_id, quantity_qtl, remaining_qty_qtl, sequence_no, polishing_batch_id(id, status, batch_number, completed_at, rice_batch_id(id, variety, process))",
          ),
      ),
  });

  const { data: dryingEventRows } = useQuery({
    queryKey: ["silos-drying-events"],
    queryFn: async () =>
      loadedRows(
        await supabase
          .from("drying_events")
          .select(
            "id, qty, status, dryer_id, paddy_silo_id, unload_silo_id, plant_batch_id, drying_session_id, dried_plant_batch_id, cooked_plant_batch_id, paddy_issued_for_production_id, dried_plant_batches(batch_number), created_at, unloaded_at, process, variety, process_done, rice_stage, issued_group_key, source_place_id, destination_place_id, paddy_issued_for_production!drying_events_paddy_issued_for_production_id_fkey(issue_name, process, paddy_batches(batch_number, owner_name, variety, paddy_intakes(lot_number)))",
          )
          .order("created_at", { ascending: false }),
      ),
  });

  // Each movement with the names of the places on both sides, for the movement history.
  const dryingEvents = useMemo(
    () =>
      dryingEventRows &&
      nameMoveSides(
        dryingEventRows,
        new Map((silos ?? []).map((silo) => [String(silo.id), silo.name])),
      ),
    [dryingEventRows, silos],
  );

  const { data: plantBatches = [] } = useQuery({
    queryKey: ["silos-plant-batches"],
    queryFn: async () =>
      loadedRows(await supabase.from("plant_batches").select("id, paddy_batch_id")),
  });

  const { data: driedBatchSources = [] } = useQuery({
    queryKey: ["silos-dried-batch-sources"],
    queryFn: async () =>
      loadedRows(
        await supabase
          .from("dried_plant_batch_sources")
          .select("dried_plant_batch_id, plant_batch_id"),
      ),
  });

  const { data: plantBatchAnalyses = [] } = useQuery({
    queryKey: ["silos-plant-batch-analyses"],
    queryFn: async () =>
      loadedRows(
        await supabase
          .from("analysis_records")
          .select("*")
          .order("created_at", { ascending: true }),
      ),
  });

  const { data: activeUnloadBatches = [] } = useQuery({
    queryKey: ["active-unload-batches"],
    queryFn: async () =>
      loadedRows(
        await supabase
          .from("active_unload_batches")
          .select(
            "id, dryer_id, status, unload_quantity, started_at, active_unload_destinations(target_silo_id, quantity)",
          )
          .eq("status", "transfer_pending")
          .order("started_at", { ascending: false }),
      ),
  });

  const { data: dryerRuns = [] } = useQuery({
    queryKey: ["silos-dryer-runs"],
    queryFn: async () =>
      loadedRows(
        await supabase
          .from("dryer_runs")
          .select(
            "id, dryer_id, started_at, ended_at, dried_plant_batch_id, target_duration_seconds",
          )
          .order("started_at", { ascending: true }),
      ),
    refetchInterval: 3000,
  });

  const { data: driedPlantBatches = [] } = useQuery({
    queryKey: ["silos-dried-plant-batches"],
    queryFn: async () =>
      loadedRows(
        await supabase
          .from("dried_plant_batches")
          .select("id, dryer_id, total_quantity, unloaded_quantity, remaining_quantity")
          .order("batch_number"),
      ),
  });

  const { data: cookerOperations = [] } = useQuery({
    queryKey: ["silos-cooker-operations"],
    queryFn: async () =>
      loadedRows(
        await supabase
          .from("cooker_operations")
          .select(
            "id, cooker_id, source_paddy_silo_id, status, quantity, batch_number, plant_batch_id, issued_at, transfer_completed_at, unload_started_at, unload_completed_at, process, process_done, source_process, source_variety, paddy_batches(variety), cooker_operation_sources(source_paddy_silo_id, plant_batch_id, paddy_batches(variety), dried_plant_batch_id, dried_plant_batches(id)), cooker_plant_batches(id, batch_number, total_quantity, remaining_quantity, process, process_done, variety, cooker_analysis_records(id, stage, broken, rice, discolour_grain, moisture, created_at)), cooked_plant_batches(id, batch_number, total_quantity, remaining_quantity, process, process_done, variety, cooker_analysis_records(id, stage, broken, rice, discolour_grain, moisture, created_at)), cooker_runs(process_done, started_at, ended_at, target_duration_seconds)",
          )
          .in("status", ["issued", "cooking", "completed", "unloading", "unloaded"])
          .not("transfer_completed_at", "is", null)
          .order("issued_at", { ascending: false }),
      ),
    refetchInterval: 3000,
  });

  // Loads that reached a cooker or boiler from another place, for its Batch History.
  const { data: cookerHoldings = [] } = useQuery({
    queryKey: ["silos-cooker-holdings"],
    queryFn: async () =>
      loadedRows(
        await supabase
          .from("cooker_holding_entries")
          .select(
            "id, cooker_id, plant_batch_id, quantity, status, entered_at, transferred_at, plant_batches(plant_batch_number, process, variety)",
          )
          .order("entered_at", { ascending: false })
          .limit(1000),
      ),
    refetchInterval: 5000,
  });
  const machineHistory = (machine: { id: unknown; type: unknown }) =>
    buildMachineHistoryEntries({
      machineId: machine.id,
      machineType: machine.type,
      operations: cookerOperations as any[],
      holdings: cookerHoldings as any[],
    });

  /** What a cooker or boiler holds now, read from its own batches and waiting loads. */
  const machineContents = (machineId: unknown, machineType: unknown) =>
    buildMachineContentEntries({
      machineId,
      machineType,
      operations: cookerOperations as any[],
      holdings: cookerHoldings as any[],
    });

  const { data: cookerUnloadEvents = [] } = useQuery({
    queryKey: ["silos-cooker-unload-events"],
    queryFn: async () =>
      loadedRows(
        await supabase
          .from("storage_activity_events")
          .select("physical_place_id, event_type, workflow_id, quantity, event_at, metadata")
          .eq("workflow_type", "cooker_unload")
          .eq("event_type", "loaded")
          .order("event_at", { ascending: true }),
      ),
    refetchInterval: 3000,
  });

  const { data: dryerUnloadActivityEvents = [] } = useQuery({
    queryKey: ["silos-dryer-unload-activity-events"],
    queryFn: async () =>
      loadedRows(
        await supabase
          .from("storage_activity_events")
          .select("physical_place_id, workflow_id, quantity, event_at, metadata")
          .eq("workflow_type", "dryer_unload")
          .eq("event_type", "loaded")
          .order("event_at", { ascending: true }),
      ),
    refetchInterval: 3000,
  });

  const latestUnloadMetadataBySiloId = useMemo(() => {
    const latest = new Map<string, any>();
    [...dryerUnloadActivityEvents, ...cookerUnloadEvents].forEach((event: any) => {
      const siloId = String(event.physical_place_id || "");
      if (!siloId) return;
      const current = latest.get(siloId);
      if (
        !current ||
        new Date(event.event_at || 0).getTime() >= new Date(current.event_at || 0).getTime()
      ) {
        latest.set(siloId, event);
      }
    });
    return latest;
  }, [cookerUnloadEvents, dryerUnloadActivityEvents]);

  const { data: processCycleHistory = [] } = useQuery({
    queryKey: ["silos-process-cycle-history"],
    queryFn: async () =>
      loadedRows(
        await supabase
          .from("process_cycle_history")
          .select(
            "lineage_key, cycle_number, process_type, process_name, cooker_run_id, started_at, ended_at",
          )
          .order("cycle_number", { ascending: true })
          .order("started_at", { ascending: true }),
      ),
    refetchInterval: 3000,
  });

  const [cookerNow, setCookerNow] = useState(Date.now());
  useEffect(() => {
    const timerId = window.setInterval(() => setCookerNow(Date.now()), 1000);
    return () => window.clearInterval(timerId);
  }, []);

  const cookerMetadataById = useMemo(() => {
    const result = new Map<string, { process: string; variety: string }>();
    for (const operation of cookerOperations as any[]) {
      const cookerId = String(operation.cooker_id ?? "");
      // Only the batch still in the machine counts: one already unloaded says nothing about
      // the load that arrived after it.
      if (operation.status === "unloaded") continue;
      if (!cookerId || result.has(cookerId)) continue;
      const source = operation.cooker_operation_sources?.find(Boolean);
      const batch = Array.isArray(operation.paddy_batches)
        ? operation.paddy_batches.find(Boolean)
        : operation.paddy_batches;
      const sourceBatch = Array.isArray(source?.paddy_batches)
        ? source.paddy_batches.find(Boolean)
        : source?.paddy_batches;
      result.set(cookerId, {
        process: sentenceCaseProcess(
          source?.process ||
            source?.source_process ||
            operation.process ||
            operation.source_process ||
            "",
        ),
        variety:
          sourceBatch?.variety ||
          batch?.variety ||
          source?.source_variety ||
          operation.source_variety ||
          "",
      });
    }
    return result;
  }, [cookerOperations]);

  const cookerProcessDoneById = useMemo(() => {
    const formatDuration = (seconds: number) => {
      const total = Math.max(0, Math.floor(seconds));
      return [Math.floor(total / 3600), Math.floor((total % 3600) / 60), total % 60]
        .map((value) => String(value).padStart(2, "0"))
        .join(":");
    };
    const result = new Map<string, string>();
    for (const operation of cookerOperations as any[]) {
      const cookerId = String(operation.cooker_id ?? "");
      // Only the batch still in the machine counts: one already unloaded says nothing about
      // the load that arrived after it.
      if (operation.status === "unloaded") continue;
      if (!cookerId || result.has(cookerId)) continue;
      const runs = operation.cooker_runs ?? [];
      const drySeconds = (operation.cooker_operation_sources ?? [])
        .map((source: any) => source.dried_plant_batch_id)
        .filter(Boolean)
        .reduce((total: number, driedBatchId: string) => {
          return (
            total +
            (dryerRuns ?? [])
              .filter((run: any) => String(run.dried_plant_batch_id) === String(driedBatchId))
              .reduce((batchTotal: number, run: any) => {
                if (!run.started_at) return batchTotal;
                const end = run.ended_at ? new Date(run.ended_at).getTime() : cookerNow;
                return (
                  batchTotal +
                  Math.max(0, Math.floor((end - new Date(run.started_at).getTime()) / 1000))
                );
              }, 0)
          );
        }, 0);
      const secondsFor = (processDone: string) =>
        runs
          .filter((run: any) => run.process_done === processDone && run.started_at)
          .reduce((total: number, run: any) => {
            const end = run.ended_at ? new Date(run.ended_at).getTime() : cookerNow;
            return (
              total + Math.max(0, Math.floor((end - new Date(run.started_at).getTime()) / 1000))
            );
          }, 0);
      result.set(
        cookerId,
        `Done-${sentenceCaseProcess(operation.process_done || runs.find((run: any) => run.process_done)?.process_done || "—")} • Dry-${formatDuration(drySeconds)} • Boil-${formatDuration(secondsFor("boiled"))} • Steam-${formatDuration(secondsFor("steam"))}`,
      );
    }
    return result;
  }, [cookerOperations, cookerNow, dryerRuns]);

  const cookerProcessDoneBySourceSiloId = useMemo(() => {
    const formatDuration = (seconds: number) => {
      const total = Math.max(0, Math.floor(seconds));
      return [Math.floor(total / 3600), Math.floor((total % 3600) / 60), total % 60]
        .map((value) => String(value).padStart(2, "0"))
        .join(":");
    };
    const result = new Map<string, string>();
    for (const operation of cookerOperations as any[]) {
      if (!["issued", "cooking", "completed", "unloading"].includes(operation.status)) continue;
      const operationIssuedAt = new Date(operation.issued_at || 0).getTime();
      const drySeconds = (operation.cooker_operation_sources ?? [])
        .map((source: any) => source.dried_plant_batch_id)
        .filter(Boolean)
        .reduce(
          (total: number, driedBatchId: string) =>
            total +
            (dryerRuns ?? [])
              .filter((run: any) => String(run.dried_plant_batch_id) === String(driedBatchId))
              .reduce((batchTotal: number, run: any) => {
                if (!run.started_at) return batchTotal;
                const end = run.ended_at ? new Date(run.ended_at).getTime() : cookerNow;
                return (
                  batchTotal +
                  Math.max(0, Math.floor((end - new Date(run.started_at).getTime()) / 1000))
                );
              }, 0),
          0,
        );
      const secondsFor = (processDone: string) =>
        (operation.cooker_runs ?? [])
          .filter((run: any) => run.process_done === processDone && run.started_at)
          .reduce((total: number, run: any) => {
            const end = run.ended_at ? new Date(run.ended_at).getTime() : cookerNow;
            return (
              total + Math.max(0, Math.floor((end - new Date(run.started_at).getTime()) / 1000))
            );
          }, 0);
      const label = `Done-${sentenceCaseProcess(operation.process_done || operation.cooker_runs?.find((run: any) => run.process_done)?.process_done || "—")} • Dry-${formatDuration(drySeconds)} • Boil-${formatDuration(secondsFor("boiled"))} • Steam-${formatDuration(secondsFor("steam"))}`;
      const sourceIds = [
        operation.source_paddy_silo_id,
        ...(operation.cooker_operation_sources ?? []).map(
          (source: any) => source.source_paddy_silo_id,
        ),
      ].filter(Boolean);
      sourceIds.forEach((sourceId: string) => {
        const sourceSilo = (silos ?? []).find(
          (silo: StorageSilo) => String(silo.id) === String(sourceId),
        );
        const latestLoadAt = sourceSilo?.loaded_at ? new Date(sourceSilo.loaded_at).getTime() : 0;
        if (latestLoadAt > operationIssuedAt) return;
        if (!result.has(String(sourceId))) result.set(String(sourceId), label);
      });
    }
    return result;
  }, [cookerOperations, cookerNow, dryerRuns, silos]);

  const processHistoryBySourceSiloId = useMemo(() => {
    const lineageKeysBySilo = new Map<string, Set<string>>();
    const addLineage = (siloId: unknown, lineageKey: unknown) => {
      if (!siloId || !lineageKey) return;
      const keys = lineageKeysBySilo.get(String(siloId)) ?? new Set<string>();
      keys.add(String(lineageKey));
      lineageKeysBySilo.set(String(siloId), keys);
    };

    (dryingEvents ?? []).forEach((event: any) => {
      addLineage(
        event.paddy_silo_id,
        event.plant_batch_id ? `plant:${event.plant_batch_id}` : null,
      );
    });
    (cookerOperations as any[]).forEach((operation) => {
      const operationLineage = operation.plant_batch_id
        ? `plant:${operation.plant_batch_id}`
        : operation.paddy_batch_id
          ? `plant:${operation.paddy_batch_id}`
          : operation.dried_plant_batch_id
            ? `batch:${operation.dried_plant_batch_id}`
            : null;
      addLineage(operation.source_paddy_silo_id, operationLineage);
      (operation.cooker_operation_sources ?? []).forEach((source: any) => {
        const sourceLineage = source.plant_batch_id
          ? `plant:${source.plant_batch_id}`
          : source.paddy_batch_id
            ? `plant:${source.paddy_batch_id}`
            : source.dried_plant_batch_id
              ? `batch:${source.dried_plant_batch_id}`
              : null;
        addLineage(source.source_paddy_silo_id, sourceLineage);
      });
    });

    const formatDuration = (seconds: number) => {
      const total = Math.max(0, Math.floor(seconds));
      return [Math.floor(total / 3600), Math.floor((total % 3600) / 60), total % 60]
        .map((value) => String(value).padStart(2, "0"))
        .join(":");
    };
    const result = new Map<string, string>();
    lineageKeysBySilo.forEach((lineageKeys, siloId) => {
      const rows = (processCycleHistory as any[]).filter((row) => lineageKeys.has(row.lineage_key));
      const grouped = new Map<string, { process: string; seconds: number }>();
      rows.forEach((row) => {
        const cookerRun = (cookerOperations as any[])
          .flatMap((operation: any) => operation.cooker_runs ?? [])
          .find((run: any) => String(run.id) === String(row.cooker_run_id));
        const processName =
          row.process_type === "cooker" && (row.process_name === "Cook" || !row.process_name)
            ? cookerRun?.process_done === "boiled"
              ? "Boil"
              : "Steam"
            : row.process_name;
        const key = `${row.cycle_number}:${row.process_type}:${processName || "Dry"}`;
        const current = grouped.get(key) ?? {
          process: row.process_type === "cooker" ? processName || "Steam" : "Dry",
          seconds: 0,
        };
        if (row.started_at) {
          const end = row.ended_at ? new Date(row.ended_at).getTime() : Date.now();
          current.seconds += Math.max(
            0,
            Math.floor((end - new Date(row.started_at).getTime()) / 1000),
          );
        }
        grouped.set(key, current);
      });
      const label = Array.from(grouped.entries())
        .sort(([a], [b]) => Number(a.split(":")[0]) - Number(b.split(":")[0]))
        .map(
          ([key, value]) =>
            `${value.process} ${key.split(":")[0]} — ${formatDuration(value.seconds)}`,
        )
        .join(" • ");
      if (label) result.set(siloId, label);
    });
    return result;
  }, [cookerOperations, dryingEvents, processCycleHistory]);

  const cookerRuntimeSecondsById = useMemo(() => {
    const now = Date.now();
    const result = new Map<string, number>();
    for (const operation of cookerOperations as any[]) {
      const cookerId = String(operation.cooker_id ?? "");
      // Only the batch still in the machine counts: one already unloaded says nothing about
      // the load that arrived after it.
      if (operation.status === "unloaded") continue;
      if (!cookerId || result.has(cookerId)) continue;
      const runtimeSeconds = (operation.cooker_runs ?? []).reduce((total: number, run: any) => {
        if (!run.started_at) return total;
        const end = run.ended_at ? new Date(run.ended_at).getTime() : now;
        return total + Math.max(0, Math.floor((end - new Date(run.started_at).getTime()) / 1000));
      }, 0);
      result.set(cookerId, runtimeSeconds);
    }
    return result;
  }, [cookerOperations]);

  const dryerRuntimeSecondsById = useMemo(() => {
    const runtimeById = new Map<string, number>();
    const runsByDryer = new Map<string, any[]>();
    (dryerRuns ?? []).forEach((run: any) => {
      const dryerId = String(run.dryer_id ?? "");
      if (!dryerId) return;
      const runs = runsByDryer.get(dryerId) ?? [];
      runs.push(run);
      runsByDryer.set(dryerId, runs);
    });

    runsByDryer.forEach((runs, dryerId) => {
      const sortedRuns = runs.sort(
        (a, b) => new Date(b.started_at || 0).getTime() - new Date(a.started_at || 0).getTime(),
      );
      const activeRun = sortedRuns.find((run) => !run.ended_at) ?? null;
      const currentBatchId =
        activeRun?.dried_plant_batch_id ??
        sortedRuns
          .map((run) => run.dried_plant_batch_id)
          .find((batchId) => {
            const batch = (driedPlantBatches ?? []).find(
              (item: any) => String(item.id) === String(batchId),
            );
            return (
              batch &&
              Number(
                batch.remaining_quantity ?? batch.total_quantity - (batch.unloaded_quantity || 0),
              ) > 0
            );
          }) ??
        null;
      const completedSeconds = sortedRuns
        .filter(
          (run) =>
            String(run.dried_plant_batch_id ?? "") === String(currentBatchId ?? "") &&
            run.started_at &&
            run.ended_at,
        )
        .reduce(
          (total, run) =>
            total +
            Math.max(
              0,
              Math.floor(
                (new Date(run.ended_at).getTime() - new Date(run.started_at).getTime()) / 1000,
              ),
            ),
          0,
        );
      const activeSeconds =
        activeRun?.started_at &&
        String(activeRun.dried_plant_batch_id ?? "") === String(currentBatchId ?? "")
          ? Math.max(0, Math.floor((Date.now() - new Date(activeRun.started_at).getTime()) / 1000))
          : 0;
      runtimeById.set(dryerId, completedSeconds + activeSeconds);
    });

    return runtimeById;
  }, [dryerRuns, driedPlantBatches]);

  const { data: godownLotInventory } = useQuery({
    queryKey: ["silos-godown-lot-inventory"],
    queryFn: async () =>
      loadedRows(
        await supabase
          .from("godown_lot_inventory")
          .select("id, godown_id, lot_number, quantity_qtl, updated_at, product, variety"),
      ),
  });

  const silosWithDerivedQty = useMemo(() => {
    return (silos ?? []).map((silo: StorageSilo) => {
      if (isGodownKind(silo.type)) {
        const totalGodownQty = (godownLotInventory ?? [])
          .filter((lot: any) => String(lot.godown_id) === String(silo.id))
          .reduce((sum: number, lot: any) => sum + Number(lot.quantity_qtl || 0), 0);
        return {
          ...silo,
          quantity: Number(silo.quantity ?? (totalGodownQty || 0)),
        };
      }

      return {
        ...silo,
        quantity: getDerivedQty(
          silo,
          dryingEvents ?? [],
          productionRuns ?? [],
          riceSales ?? [],
          polishingRuns ?? [],
          finalRiceDestinations ?? [],
          issued ?? [],
        ),
      };
    });
  }, [
    silos,
    dryingEvents,
    productionRuns,
    riceSales,
    polishingRuns,
    finalRiceDestinations,
    issued,
    godownLotInventory,
  ]);

  const groupedSilos = useMemo(() => {
    return (silosWithDerivedQty ?? []).reduce(
      (acc: Record<string, StorageSilo[]>, silo: StorageSilo) => {
        const siloType = silo.type || "unknown";
        acc[siloType] = acc[siloType] ?? [];
        acc[siloType].push(silo);
        return acc;
      },
      {} as Record<string, StorageSilo[]>,
    );
  }, [silosWithDerivedQty]);

  const transferSourceSilo = useMemo(() => {
    if (!transferSourceId) return null;
    return (
      (silosWithDerivedQty ?? []).find(
        (silo: StorageSilo) => String(silo.id) === String(transferSourceId),
      ) ?? null
    );
  }, [transferSourceId, silosWithDerivedQty]);

  // Grain already issued from this silo and waiting for Transfer Complete in Plant.
  const { data: transferReserved = 0 } = useQuery({
    queryKey: ["silos-place-reserved", transferSourceId],
    enabled: transferDialogOpen && isStorageKind(transferSourceSilo?.type),
    queryFn: async () => {
      const { data, error } = await supabase.rpc("storage_place_reserved", {
        p_place_id: transferSourceId,
      });
      return Number(loadedRows({ data: [data], error })[0] ?? 0);
    },
    refetchInterval: 3000,
  });

  // A heads-up when a transfer goes into a container that holds different grain. Never a block.
  const mismatchGuard = useMismatchGuard();
  const ownerAlerts = useOwnerAlerts();
  const grainLotsOf = (silo: StorageSilo | null | undefined) => {
    const quantity = Number(silo?.quantity || 0);
    if (!silo || quantity <= 0) return [];
    const id = String(silo.id);
    if (isStorageKind(silo.type))
      return lotsFromInventory(
        storageEntries(silo, {
          issued,
          dryingEvents,
          productionRuns,
          riceSales,
          polishingRuns,
          finalRiceDestinations,
        }),
      );
    if (silo.type === "dryer")
      return lotsFromInventory(buildCurrentDryerEntries(id, quantity, dryingEvents ?? []));
    if (isCookerLikeType(silo.type)) return lotsFromInventory(machineContents(id, silo.type));
    return [];
  };
  // What this dialog can move, narrowed to what Settings allows for this kind of container.
  const transferRules = useTransferRules();
  const transferDestinationOptions = useMemo(() => {
    if (!transferSourceSilo) return [] as StorageSilo[];
    const supported = siloTransferKinds(transferSourceSilo.type);
    return allowedDestinations(
      transferRules,
      transferSourceSilo.type,
      (silosWithDerivedQty ?? []).filter(
        (silo: StorageSilo) =>
          supported.includes(silo.type) && String(silo.id) !== String(transferSourceSilo.id),
      ),
    );
  }, [transferSourceSilo, silosWithDerivedQty, transferRules]);
  // A mill paddy silo may also go out to the mill, and a final rice silo out of stock,
  // which need no destination.
  const transferNoDestinationLabel =
    transferSourceSilo?.type === "mill_paddy_silo"
      ? t("To the mill — no destination")
      : transferSourceSilo?.type === "final_rice_silo"
        ? t("Out of stock — no destination")
        : null;
  const transferNeedsDestination = NEEDS_DESTINATION.includes(transferSourceSilo?.type ?? "");
  const transferDestinationSilo =
    transferDestinationOptions.find(
      (silo: StorageSilo) => String(silo.id) === String(transferDestinationId),
    ) ?? null;
  const transferSourceLots = grainLotsOf(transferSourceSilo);
  const transferDestinationLots = grainLotsOf(transferDestinationSilo);
  // A heads-up when the destination machine is not the next step in the planned route. Never a block.
  const transferNextStep: ProcessStep | null =
    transferDestinationSilo?.type === "dryer"
      ? "dry"
      : transferDestinationSilo?.type === "boiler"
        ? "boil"
        : transferDestinationSilo?.type === "cooker"
          ? "steam"
          : null;
  const transferRouteWarning = useRouteNotices(
    transferNextStep
      ? transferSourceLots.map((lot) => ({
          batchId: lot.batchId ?? null,
          inputBatchId: lot.inputBatchId ?? null,
          process: lot.process,
        }))
      : [],
    transferNextStep ?? "dry",
  );
  // A move between two storage places is saved at once, so its deductions and additions are
  // entered here; a move into or out of a machine takes them on its active batch in Plant.
  const transferTakesAdjustments =
    Boolean(transferSourceSilo && transferDestinationSilo) &&
    movePath(transferSourceSilo!.type, transferDestinationSilo!.type) === "storage";
  // Grain moved into a godown names its product, lot and variety; rice silos send rice.
  const godownArrivals = useGodownArrivals();
  const transferGodownEntries: GodownArrivalEntry[] =
    transferSourceSilo && transferDestinationSilo && isGodown(transferDestinationSilo.type)
      ? [
          {
            key: `silos|${transferSourceSilo.id}|${transferDestinationSilo.id}`,
            godown: { id: String(transferDestinationSilo.id), name: transferDestinationSilo.name },
            product: isRiceKind(transferSourceSilo.type) ? "rice" : "paddy",
            variety: String(transferSourceLots[0]?.variety ?? ""),
            quantity: Number(transferQuantity || 0),
          },
        ]
      : [];
  // More than the source holds, or than the destination has room for, is stopped here; the
  // database refuses it as well. A move that takes deductions and additions checks the room
  // against what arrives instead.
  const transferQuantityNote = transferQuantityProblem({
    quantity: Number(transferQuantity || 0),
    source: transferSourceSilo
      ? {
          name: transferSourceSilo.name,
          quantity: Number(transferSourceSilo.quantity || 0),
          reserved: transferReserved,
        }
      : null,
    destination: transferDestinationSilo
      ? { name: transferDestinationSilo.name, room: roomLeft(transferDestinationSilo) }
      : null,
    arriving:
      transferDestinationSilo && transferTakesAdjustments
        ? receivedQuantity(
            Number(transferQuantity || 0),
            transferAdjustments,
            String(transferDestinationSilo.id),
          )
        : undefined,
  });
  const transferInFlight = useRef(createInFlight());
  const submitTransfer = (muteRoute = false) => {
    if (!transferSourceId) return;
    const nextQty = Number(transferQuantity || 0);
    if (!nextQty || nextQty <= 0) {
      toast.error(t("Enter a positive quantity"));
      return;
    }
    if (transferQuantityNote) {
      toast.error(transferQuantityNote);
      return;
    }
    if (transferNeedsDestination && !transferDestinationSilo) {
      toast.error(t("Select a compatible destination before transferring"));
      return;
    }
    const adjustmentError = transferTakesAdjustments
      ? adjustmentsError(
          nextQty,
          transferAdjustments,
          String(transferDestinationSilo?.id ?? ""),
          roomLeft(transferDestinationSilo),
        )
      : null;
    if (adjustmentError) {
      toast.error(t(adjustmentError));
      return;
    }
    const godownProblem = godownArrivals.problem(transferGodownEntries);
    if (godownProblem) {
      toast.error(godownProblem);
      return;
    }
    const transferGodown = transferGodownEntries[0]
      ? godownArrivals.arrival(transferGodownEntries[0])
      : undefined;
    void mismatchGuard.run(
      godownArrivals.guard(
        {
          movement: "Storage transfer",
          incoming: transferSourceLots,
          destinations: transferDestinationSilo
            ? [
                {
                  id: String(transferDestinationSilo.id),
                  name: transferDestinationSilo.name,
                  inside: transferDestinationLots,
                },
              ]
            : [],
        },
        transferGodownEntries,
      ),
      // A second tap before the first is saved is ignored.
      () =>
        transferInFlight.current.run("transfer", async () => {
          await unloadMutation.mutateAsync({
            godown: transferGodown,
            sourceId: transferSourceId,
            destinationId: transferDestinationSilo ? String(transferDestinationSilo.id) : "",
            quantity: nextQty,
            remarks: transferRemarks,
            adjustments: transferTakesAdjustments
              ? adjustmentPayload(
                  transferAdjustments.filter(
                    (entry) => entry.destinationId === String(transferDestinationSilo?.id ?? ""),
                  ),
                )
              : [],
          });
          if (muteRoute) transferRouteWarning.mute();
        }),
    );
  };

  const openTransferDialog = (siloId: string) => {
    setTransferSourceId(siloId);
    setTransferDestinationId("");
    setTransferQuantity("");
    setTransferRemarks("");
    setTransferAdjustments([]);
    godownArrivals.clear();
    setTransferDialogOpen(true);
  };

  const selectedSilos = groupedSilos[activeTab] ?? [];
  const activeTabInventory = useMemo(() => {
    return (selectedSilos ?? []).flatMap((silo) => {
      if (silo.type === "paddy_silo")
        return buildPaddyEntries(silo.id, issued ?? [], dryingEvents ?? []);
      if (silo.type === "mill_paddy_silo")
        return buildMillPaddyEntries(silo.id, dryingEvents ?? []);
      if (silo.type === "dryer")
        return buildCurrentDryerEntries(silo.id, Number(silo.quantity || 0), dryingEvents ?? []);
      if (isCookerLikeType(silo.type)) return machineContents(silo.id, silo.type);
      if (isGodownKind(silo.type)) return godownLotEntries(godownLotInventory, silo.id);
      if (silo.type === "rice_silo")
        return buildRiceEntries(
          silo.id,
          productionRuns ?? [],
          riceSales ?? [],
          polishingRuns ?? [],
          dryingEvents ?? [],
        );
      if (silo.type === "final_rice_silo")
        return buildFinalRiceEntries(silo.id, finalRiceDestinations ?? [], dryingEvents ?? []);
      return [] as InventoryEntry[];
    });
  }, [
    selectedSilos,
    issued,
    dryingEvents,
    productionRuns,
    riceSales,
    polishingRuns,
    finalRiceDestinations,
    godownLotInventory,
  ]);

  const activeTabHistory = useMemo(() => {
    return (selectedSilos ?? []).flatMap((silo) => {
      if (silo.type === "paddy_silo")
        return buildPaddyHistoryEntries(silo.id, issued ?? [], dryingEvents ?? []);
      if (silo.type === "mill_paddy_silo")
        return buildMillPaddyHistoryEntries(silo.id, dryingEvents ?? []);
      if (silo.type === "dryer") return buildDryerHistoryEntries(silo.id, dryingEvents ?? []);
      if (isCookerLikeType(silo.type)) return machineHistory(silo);
      if (isGodownKind(silo.type)) return godownLotEntries(godownLotInventory, silo.id);
      if (silo.type === "rice_silo")
        return buildRiceHistoryEntries(
          silo.id,
          productionRuns ?? [],
          riceSales ?? [],
          polishingRuns ?? [],
        );
      if (silo.type === "final_rice_silo")
        return buildFinalRiceHistoryEntries(silo.id, finalRiceDestinations ?? []);
      return [] as InventoryEntry[];
    });
  }, [
    cookerOperations,
    cookerHoldings,
    selectedSilos,
    issued,
    dryingEvents,
    productionRuns,
    riceSales,
    polishingRuns,
    finalRiceDestinations,
    godownLotInventory,
  ]);

  const totalQuantity = selectedSilos.reduce(
    (sum: number, silo: StorageSilo) => sum + Number(silo.quantity || 0),
    0,
  );
  const totalCapacity = selectedSilos.reduce(
    (sum: number, silo: StorageSilo) => sum + Number(silo.capacity || 0),
    0,
  );
  const averageFill = totalCapacity > 0 ? totalQuantity / totalCapacity : 0;

  // Dried stock carries the analysis taken before drying (on its plant batches) and
  // during or after drying (on the dried batch itself), wherever it is stored afterwards.
  const dryingAnalysesFor = useMemo(() => {
    const byPlantBatchId = new Map<string, any[]>();
    const byDriedBatchId = new Map<string, any[]>();
    (plantBatchAnalyses as any[]).forEach((analysis) => {
      if (analysis.plant_batch_id) {
        const key = String(analysis.plant_batch_id);
        byPlantBatchId.set(key, [...(byPlantBatchId.get(key) ?? []), analysis]);
      }
      if (analysis.dried_plant_batch_id) {
        const key = String(analysis.dried_plant_batch_id);
        byDriedBatchId.set(key, [...(byDriedBatchId.get(key) ?? []), analysis]);
      }
    });
    const plantBatchIdsByDriedBatchId = new Map<string, string[]>();
    (driedBatchSources as any[]).forEach((source) => {
      if (!source.dried_plant_batch_id || !source.plant_batch_id) return;
      const key = String(source.dried_plant_batch_id);
      plantBatchIdsByDriedBatchId.set(key, [
        ...(plantBatchIdsByDriedBatchId.get(key) ?? []),
        String(source.plant_batch_id),
      ]);
    });
    return (entry: InventoryEntry): any[] => {
      const driedBatchId =
        (entry.sourceItem as any)?.dried_plant_batch_id ||
        (entry.sourceType === "dried_plant_batch" ? entry.sourceBatchId : null);
      if (!driedBatchId) return [];
      const seen = new Set<string>();
      return [
        ...(plantBatchIdsByDriedBatchId.get(String(driedBatchId)) ?? []).flatMap(
          (plantBatchId) => byPlantBatchId.get(plantBatchId) ?? [],
        ),
        ...(byDriedBatchId.get(String(driedBatchId)) ?? []),
      ].filter((record) => {
        const key = String(record.id);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    };
  }, [plantBatchAnalyses, driedBatchSources]);

  const selectedSilo = useMemo(
    () => (silosWithDerivedQty ?? []).find((silo: any) => silo.id === selectedSiloId) ?? null,
    [silosWithDerivedQty, selectedSiloId],
  );

  const selectedInventory = useMemo(() => {
    if (!selectedSilo) return [] as InventoryEntry[];

    const plantBatchByPaddyBatchId = new Map(
      (plantBatches as any[])
        .filter((batch) => batch.paddy_batch_id)
        .map((batch) => [String(batch.paddy_batch_id), String(batch.id)]),
    );
    const analysesByPlantBatchId = new Map<string, any[]>();
    const analysesBySessionId = new Map<string, any[]>();
    const analysesByDriedBatchId = new Map<string, any[]>();
    (plantBatchAnalyses as any[]).forEach((analysis) => {
      if (analysis.plant_batch_id) {
        const records = analysesByPlantBatchId.get(String(analysis.plant_batch_id)) ?? [];
        records.push(analysis);
        analysesByPlantBatchId.set(String(analysis.plant_batch_id), records);
      }
      if (analysis.drying_session_id) {
        const records = analysesBySessionId.get(String(analysis.drying_session_id)) ?? [];
        records.push(analysis);
        analysesBySessionId.set(String(analysis.drying_session_id), records);
      }
      if (analysis.dried_plant_batch_id) {
        const records = analysesByDriedBatchId.get(String(analysis.dried_plant_batch_id)) ?? [];
        records.push(analysis);
        analysesByDriedBatchId.set(String(analysis.dried_plant_batch_id), records);
      }
    });
    const plantBatchByDriedBatchId = new Map(
      (driedBatchSources as any[]).map((source) => [
        String(source.dried_plant_batch_id),
        String(source.plant_batch_id),
      ]),
    );
    const attachAnalysis = (entries: InventoryEntry[]) =>
      entries.map((entry) => {
        const plantBatchId =
          (entry.sourceItem as any)?.plant_batch_id ||
          plantBatchByPaddyBatchId.get(String(entry.batchId ?? "")) ||
          plantBatchByDriedBatchId.get(
            String(
              (entry.sourceItem as any)?.dried_plant_batch_id || (entry as any).sourceBatchId || "",
            ),
          );
        const sessionId = (entry.sourceItem as any)?.drying_session_id;
        const driedBatchId = (entry.sourceItem as any)?.dried_plant_batch_id;
        let analysisRecords =
          (plantBatchId && analysesByPlantBatchId.get(String(plantBatchId))) ||
          (sessionId && analysesBySessionId.get(String(sessionId))) ||
          (driedBatchId && analysesByDriedBatchId.get(String(driedBatchId))) ||
          [];

        if (analysisRecords.length === 0 && selectedSilo.type === "paddy_silo") {
          const matchingEvents = (dryingEvents ?? []).filter((event: any) => {
            if (String(event.unload_silo_id) !== String(selectedSilo.id)) return false;
            const batchNumber = event.dried_plant_batches?.batch_number;
            return batchNumber == null || String(entry.sourceLabel).includes(String(batchNumber));
          });
          analysisRecords = matchingEvents.flatMap((event: any) => [
            ...(event.dried_plant_batch_id
              ? (analysesByDriedBatchId.get(String(event.dried_plant_batch_id)) ?? [])
              : []),
            ...(event.plant_batch_id
              ? (analysesByPlantBatchId.get(String(event.plant_batch_id)) ?? [])
              : []),
            ...(event.drying_session_id
              ? (analysesBySessionId.get(String(event.drying_session_id)) ?? [])
              : []),
          ]);
        }
        const driedStockAnalyses = dryingAnalysesFor(entry);
        if (driedStockAnalyses.length > 0) analysisRecords = driedStockAnalyses;
        return {
          ...entry,
          analysisRecords,
        };
      });
    const addCookerUnloadEntries = (entries: InventoryEntry[]) =>
      finalizeSiloEntries(entries, Number(selectedSilo.quantity || 0), cookerOperations as any[]);

    if (selectedSilo.type === "paddy_silo") {
      return addCookerUnloadEntries(
        attachAnalysis(buildPaddyEntries(selectedSilo.id, issued ?? [], dryingEvents ?? [])),
      );
    }

    if (selectedSilo.type === "mill_paddy_silo") {
      return addCookerUnloadEntries(
        attachAnalysis(buildMillPaddyEntries(selectedSilo.id, dryingEvents ?? [])),
      );
    }

    if (selectedSilo.type === "dryer") {
      return attachAnalysis(
        buildCurrentDryerEntries(
          selectedSilo.id,
          Number(selectedSilo.quantity || 0),
          dryingEvents ?? [],
        ),
      );
    }

    if (isCookerLikeType(selectedSilo.type)) {
      return machineContents(selectedSilo.id, selectedSilo.type);
    }

    if (isGodownKind(selectedSilo.type)) {
      return godownLotEntries(godownLotInventory, selectedSilo.id);
    }

    if (selectedSilo.type === "rice_silo") {
      return addCookerUnloadEntries(
        attachAnalysis(
          buildRiceEntries(
            selectedSilo.id,
            productionRuns ?? [],
            riceSales ?? [],
            polishingRuns ?? [],
            dryingEvents ?? [],
          ),
        ),
      );
    }

    if (selectedSilo.type === "final_rice_silo") {
      return addCookerUnloadEntries(
        attachAnalysis(
          buildFinalRiceEntries(selectedSilo.id, finalRiceDestinations ?? [], dryingEvents ?? []),
        ),
      );
    }

    return [] as InventoryEntry[];
  }, [
    selectedSilo,
    issued,
    dryingEvents,
    plantBatches,
    driedBatchSources,
    plantBatchAnalyses,
    productionRuns,
    riceSales,
    polishingRuns,
    finalRiceDestinations,
    godownLotInventory,
    cookerUnloadEvents,
    cookerOperations,
  ]);

  const selectedHistory = useMemo(() => {
    if (!selectedSilo) return [] as InventoryEntry[];

    if (selectedSilo.type === "paddy_silo") {
      return buildPaddyHistoryEntries(selectedSilo.id, issued ?? [], dryingEvents ?? []);
    }

    if (selectedSilo.type === "mill_paddy_silo") {
      return buildMillPaddyHistoryEntries(selectedSilo.id, dryingEvents ?? []);
    }

    if (selectedSilo.type === "dryer") {
      return buildDryerHistoryEntries(selectedSilo.id, dryingEvents ?? []);
    }

    if (isCookerLikeType(selectedSilo.type)) {
      return machineHistory(selectedSilo);
    }

    if (isGodownKind(selectedSilo.type)) {
      return godownLotEntries(godownLotInventory, selectedSilo.id);
    }

    if (selectedSilo.type === "rice_silo") {
      return buildRiceHistoryEntries(
        selectedSilo.id,
        productionRuns ?? [],
        riceSales ?? [],
        polishingRuns ?? [],
      );
    }

    if (selectedSilo.type === "final_rice_silo") {
      return buildFinalRiceHistoryEntries(selectedSilo.id, finalRiceDestinations ?? []);
    }

    return selectedInventory;
  }, [
    selectedSilo,
    selectedInventory,
    cookerOperations,
    cookerHoldings,
    issued,
    dryingEvents,
    productionRuns,
    riceSales,
    polishingRuns,
    finalRiceDestinations,
    godownLotInventory,
  ]);

  // When each load and unload of this place was begun, for the Batch History times.
  const activityPlaceId = selectedSilo?.id ? String(selectedSilo.id) : "";
  const { data: placeActivity = [] } = useQuery({
    queryKey: ["silos-place-activity", activityPlaceId],
    enabled: Boolean(activityPlaceId),
    queryFn: async () =>
      loadedRows(
        await supabase
          .from("storage_activity_events")
          .select("event_type, event_at, workflow_id, quantity")
          .eq("physical_place_id", activityPlaceId)
          .in("event_type", ["loading_started", "loaded", "unloading_started", "unloaded"])
          .order("event_at", { ascending: false })
          .limit(1000),
      ) as PlaceActivity[],
    refetchInterval: 15000,
  });

  const historyTimes = (entry: InventoryEntry) =>
    entry.recordedTimes ??
    batchTimes(
      // A mill paddy silo's history keeps the arrival under "unloaded" (from the dryer).
      selectedSilo?.type === "mill_paddy_silo"
        ? { ...entry, loadedAt: entry.unloadedAt ?? entry.loadedAt }
        : entry,
      placeActivity,
      { machine: selectedSilo?.type === "dryer" || isCookerLikeType(selectedSilo?.type) },
    );

  const siloMovements = useMemo(() => {
    const movements = (selectedHistory ?? []).flatMap(
      (entry: InventoryEntry) => entry.movementHistory ?? [],
    );
    const normalized = movements
      .map((m: any) => ({
        ...m,
        time: m.createdAt ? new Date(m.createdAt).getTime() : 0,
      }))
      .sort((a: any, b: any) => (b.time || 0) - (a.time || 0));
    return normalized;
  }, [selectedHistory]);

  const inMovements = useMemo(
    () =>
      siloMovements.filter((m: any) => /Assigned to|Received from|Unloaded from/i.test(m.label)),
    [siloMovements],
  );
  const outMovements = useMemo(
    () => siloMovements.filter((m: any) => /Drained from|Issued to/i.test(m.label)),
    [siloMovements],
  );

  const selectedQuantity = Number(selectedSilo?.quantity || 0);
  const selectedCapacity = selectedSilo?.capacity != null ? Number(selectedSilo.capacity) : null;
  const selectedFillPercent = selectedCapacity
    ? Math.min(Math.round((selectedQuantity / selectedCapacity) * 100), 100)
    : 0;
  const selectedStatus = getFillLabel(selectedQuantity, selectedCapacity);
  const selectedSiloProcesses = Array.from(
    new Set(
      selectedInventory
        .map((entry: InventoryEntry) => sentenceCaseProcess(entry.processStage))
        .filter((value: string | undefined) => value && value !== "—"),
    ),
  );
  const selectedSiloVarieties = Array.from(
    new Set(
      selectedInventory
        .map((entry: InventoryEntry) => entry.variety)
        .filter((value: string | undefined) => value && value !== "—"),
    ),
  );

  function renderSelectedSiloCard() {
    if (!selectedSilo)
      return (
        <div className="flex h-full flex-col items-center justify-center rounded-3xl border border-border bg-slate-50 p-8 text-center text-sm text-muted-foreground">
          <div className="font-semibold">{t("Select a silo card to view detailed status.")}</div>
          <div className="mt-3">
            {t(
              "The live inventory, lot list and movement history appear here for the selected silo.",
            )}
          </div>
        </div>
      );

    return (
      <>
        <Card className="p-6 h-full max-w-full max-h-[82vh] overflow-y-auto overflow-x-hidden">
          <div className="space-y-6">
            <div>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="text-sm uppercase tracking-wide text-muted-foreground">
                    {t("Selected silo")}
                  </div>
                  <div className="mt-2 text-xl font-semibold">{selectedSilo.name}</div>
                  <div className="text-xs text-muted-foreground mt-1">
                    {t(TYPE_LABELS[selectedSilo.type] || selectedSilo.type)}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Badge variant={selectedCapacity != null ? "secondary" : "outline"}>
                    {selectedSilo.activity_status &&
                    !isStorageLocationHolding(selectedSilo.activity_status)
                      ? String(selectedSilo.activity_status).charAt(0).toUpperCase() +
                        String(selectedSilo.activity_status).slice(1)
                      : restingStatus(selectedSilo.quantity)}
                  </Badge>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => openTransferDialog(selectedSilo.id)}
                  >
                    {t("Unload / Transfer")}
                  </Button>
                </div>
              </div>
            </div>

            <div className="rounded-3xl border border-border p-4 bg-slate-50">
              <div className="grid gap-4 sm:grid-cols-3">
                <div>
                  <div className="text-xs uppercase tracking-wide text-muted-foreground">
                    {t("Current holding")}
                  </div>
                  <div className="mt-1 font-semibold">{formatStoredExact(selectedQuantity)}</div>
                </div>
                <div>
                  <div className="text-xs uppercase tracking-wide text-muted-foreground">
                    {t("Capacity")}
                  </div>
                  <div className="mt-1 font-semibold">
                    {selectedCapacity != null ? formatStoredExact(selectedCapacity) : "—"}
                  </div>
                </div>
                <div>
                  <div className="text-xs uppercase tracking-wide text-muted-foreground">
                    {t("Fill")}
                  </div>
                  <div className="mt-1 font-semibold">
                    {selectedCapacity != null ? `${selectedFillPercent}%` : "—"}
                  </div>
                </div>
              </div>
              <div className="mt-4">
                <Progress
                  value={
                    selectedCapacity != null ? Math.min(Math.max(selectedFillPercent, 0), 100) : 0
                  }
                />
              </div>
            </div>

            <div className="rounded-3xl border border-border p-4 bg-background">
              <div className="text-xs uppercase tracking-wide text-muted-foreground">
                {t("Overview")}
              </div>
              <div className="mt-2 text-sm">{getSiloSummary(selectedSilo.type)}</div>
            </div>

            <div className="rounded-3xl border border-border p-4 bg-background">
              <div className="text-xs uppercase tracking-wide text-muted-foreground">
                {t("Process")}
              </div>
              <div className="mt-2 text-sm">
                {selectedSiloProcesses.length > 0 ? selectedSiloProcesses.join(", ") : ""}
              </div>
            </div>

            <div className="rounded-3xl border border-border p-4 bg-background">
              <div className="text-xs uppercase tracking-wide text-muted-foreground">
                {t("Variety")}
              </div>
              <div className="mt-2 text-sm">
                {selectedSiloVarieties.length > 0 ? selectedSiloVarieties.join(", ") : ""}
              </div>
            </div>

            <div className="rounded-3xl border border-border p-4 bg-background">
              <div className="text-xs uppercase tracking-wide text-muted-foreground">
                {t("Current inventory")}
              </div>
              {selectedInventory.length > 0 ? (
                <div className="mt-3 space-y-2">
                  {selectedInventory.map((entry: InventoryEntry) => (
                    <div
                      key={entry.id}
                      className="rounded-2xl border border-border p-3 bg-slate-50"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="font-medium">
                          {formatBatchLabel(entry, selectedSilo?.type)}
                        </div>
                        <Badge variant="secondary">{formatStoredExact(entry.quantity)}</Badge>
                      </div>
                      <div className="mt-1 text-xs text-muted-foreground">
                        {entry.product ? `${t(entry.product)} · ` : null}
                        {t("Var:")} {entry.variety} {t("· Stage:")}{" "}
                        {sentenceCaseProcess(entry.processStage)} {t("· Source:")}{" "}
                        {entry.sourceLabel}
                      </div>
                      <MillBatchReportLink name={entry.sourceLabel} className="mt-1" />
                      {entry.analysisRecords && entry.analysisRecords.length > 0 ? (
                        <div className="mt-3 overflow-x-auto rounded-xl border border-border bg-white p-2">
                          <div className="mb-2 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                            {t("Batch Analysis")}
                          </div>
                          <table className="w-full border-collapse text-xs">
                            <thead>
                              <tr className="border-b border-slate-200">
                                <th className="py-1 pr-2 text-left">{t("Stage")}</th>
                                <th className="py-1 pr-2 text-center">{t("Broken (%)")}</th>
                                <th className="py-1 pr-2 text-center">{t("Rice (%)")}</th>
                                <th className="py-1 pr-2 text-center">
                                  {t("Discolour Grain (%)")}
                                </th>
                                <th className="py-1 pr-2 text-center">{t("Moisture (%)")}</th>
                                <th className="py-1 text-right">{t("Recorded")}</th>
                              </tr>
                            </thead>
                            <tbody>
                              {[...entry.analysisRecords]
                                .sort(
                                  (a, b) =>
                                    new Date(a.created_at ?? 0).getTime() -
                                    new Date(b.created_at ?? 0).getTime(),
                                )
                                .map((record, index) => (
                                  <tr
                                    key={`${record.id ?? entry.id}-analysis-${index}`}
                                    className="border-b border-slate-100"
                                  >
                                    <td className="py-1 pr-2">
                                      {record.stage === "before"
                                        ? `Before ${record.analysis_step || "Drying"}`
                                        : record.stage === "during"
                                          ? `During ${record.analysis_step || "Drying"}`
                                          : record.stage === "after"
                                            ? `After ${record.analysis_step || "Drying"}`
                                            : record.stage || "—"}
                                    </td>
                                    <td className="py-1 pr-2 text-center">
                                      {record.broken != null ? `${record.broken}%` : "—"}
                                    </td>
                                    <td className="py-1 pr-2 text-center">
                                      {record.rice != null ? `${record.rice}%` : "—"}
                                    </td>
                                    <td className="py-1 pr-2 text-center">
                                      {record.discolour_grain != null
                                        ? `${record.discolour_grain}%`
                                        : "—"}
                                    </td>
                                    <td className="py-1 pr-2 text-center">
                                      {record.moisture != null ? `${record.moisture}%` : "—"}
                                    </td>
                                    <td className="py-1 text-right text-muted-foreground">
                                      {record.created_at
                                        ? fmtDateTime(new Date(record.created_at))
                                        : "—"}
                                    </td>
                                  </tr>
                                ))}
                            </tbody>
                          </table>
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="mt-3 text-sm text-muted-foreground">
                  {t("No live lots are currently assigned to this silo.")}
                </div>
              )}
            </div>

            <div className="rounded-3xl border border-border p-4 bg-background">
              <div className="text-xs uppercase tracking-wide text-muted-foreground">
                {t("Batch history")}
              </div>
              {selectedHistory.length > 0 ? (
                <div className="mt-3 space-y-3">
                  {selectedHistory.map((entry: InventoryEntry) => (
                    <div
                      key={entry.id}
                      className="rounded-2xl border border-border p-3 bg-slate-50"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="font-medium">
                            {formatBatchLabel(entry, selectedSilo?.type)}
                          </div>
                          {entry.lotNumber && entry.lotNumber !== "—" ? (
                            <div className="text-xs text-muted-foreground">
                              {t("Lot")} {entry.lotNumber}
                            </div>
                          ) : null}
                        </div>
                        <Badge variant="secondary">
                          {entry.loadedAt ? fmtDateTime(entry.loadedAt) : "—"}
                        </Badge>
                      </div>
                      <div className="mt-3 grid gap-3 sm:grid-cols-2">
                        <div>
                          <div className="text-[11px] uppercase tracking-wide text-muted-foreground">
                            {t("Variety")}
                          </div>
                          <div className="mt-1 font-medium">{entry.variety}</div>
                        </div>
                        <div>
                          <div className="text-[11px] uppercase tracking-wide text-muted-foreground">
                            {t("Process")}
                          </div>
                          <div className="mt-1 font-medium">
                            {sentenceCaseProcess(entry.processStage)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] uppercase tracking-wide text-muted-foreground">
                            {t("Loading start time")}
                          </div>
                          <div className="mt-1 font-medium">
                            {fmtDateTime(historyTimes(entry).loadingStart)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] uppercase tracking-wide text-muted-foreground">
                            {t("Loading end time")}
                          </div>
                          <div className="mt-1 font-medium">
                            {fmtDateTime(historyTimes(entry).loadingEnd)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] uppercase tracking-wide text-muted-foreground">
                            {t("Unloading start time")}
                          </div>
                          <div className="mt-1 font-medium">
                            {fmtDateTime(historyTimes(entry).unloadingStart)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] uppercase tracking-wide text-muted-foreground">
                            {t("Unloading end time")}
                          </div>
                          <div className="mt-1 font-medium">
                            {fmtDateTime(historyTimes(entry).unloadingEnd)}
                          </div>
                        </div>
                        {selectedSilo?.type === "dryer" ? (
                          <div className="sm:col-span-2">
                            <div className="text-[11px] uppercase tracking-wide text-muted-foreground">
                              {t("Dry runs")}
                            </div>
                            <div className="mt-1 font-medium">
                              {entry.dryCount ? `Dry runs: ${entry.dryCount}` : "—"}
                            </div>
                          </div>
                        ) : null}
                      </div>
                      {selectedSilo?.type !== "dryer"
                        ? (() => {
                            const unloadInfo = getUnloadEvents(entry);
                            return unloadInfo.total > 0 ? (
                              <div className="mt-3 rounded-2xl border border-border bg-muted/40 p-3 text-xs text-muted-foreground">
                                <div className="font-medium">
                                  {t("Unloaded total:")} {formatStoredExact(unloadInfo.total)}
                                </div>
                                {unloadInfo.last ? (
                                  <div>
                                    {t("Last unload:")}{" "}
                                    {fmtDateTime(new Date(unloadInfo.last.createdAt || 0))}
                                  </div>
                                ) : null}
                                {unloadInfo.events.length > 1 ? (
                                  <div className="mt-2 space-y-1">
                                    {unloadInfo.events.map((movement, idx) => (
                                      <div key={`${entry.id}-unload-${idx}`}>
                                        • {formatStoredExact(movement.qty)} {t("at")}{" "}
                                        {movement.createdAt
                                          ? fmtDateTime(new Date(movement.createdAt))
                                          : "—"}
                                      </div>
                                    ))}
                                  </div>
                                ) : null}
                              </div>
                            ) : null;
                          })()
                        : null}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="mt-3 text-sm text-muted-foreground">
                  {t("No batch history is available for this silo yet.")}
                </div>
              )}
            </div>

            <div className="rounded-3xl border border-border p-4 bg-background">
              <div className="text-xs uppercase tracking-wide text-muted-foreground">
                {t("Movement history")}
              </div>
              {siloMovements.length > 0 ? (
                <div className="mt-3">
                  <Tabs value={movementTab} onValueChange={(v) => setMovementTab(v as any)}>
                    <TabsList>
                      <TabsTrigger value="all">{t("All")}</TabsTrigger>
                      <TabsTrigger value="in">{t("IN")}</TabsTrigger>
                      <TabsTrigger value="out">{t("OUT")}</TabsTrigger>
                    </TabsList>
                    <TabsContent value="all">
                      <div className="mt-3 space-y-2">
                        {(() => {
                          const list = siloMovements;
                          const shown = movementShowAll ? list : list.slice(0, 10);
                          return (
                            <>
                              {shown.map((movement: any) => (
                                <div
                                  key={movement.id}
                                  className="rounded-2xl border border-border p-3 bg-slate-50"
                                >
                                  <div className="flex justify-between items-start">
                                    <div>
                                      <div className="text-sm font-medium">{movement.label}</div>
                                      <div className="text-xs text-muted-foreground mt-1">
                                        {ton(movement.qty)} ·{" "}
                                        {movement.createdAt ? fmtDateTime(movement.createdAt) : "—"}
                                      </div>
                                    </div>
                                    <div className="ml-4">
                                      <Button
                                        size="sm"
                                        variant="ghost"
                                        onClick={() => {
                                          const entry = (selectedHistory ?? []).find(
                                            (e: InventoryEntry) =>
                                              (e.movementHistory ?? []).some(
                                                (m: any) => m.id === movement.id,
                                              ),
                                          );
                                          if (entry) {
                                            const items = (entry.movementHistory ?? [])
                                              .slice()
                                              .sort(
                                                (a: any, b: any) =>
                                                  (b.createdAt
                                                    ? new Date(b.createdAt).getTime()
                                                    : 0) -
                                                  (a.createdAt
                                                    ? new Date(a.createdAt).getTime()
                                                    : 0),
                                              );
                                            setBatchHistoryEntries(items);
                                            setBatchHistoryDialogOpen(true);
                                          } else {
                                            const items = (
                                              siloMovements.filter(
                                                (m: any) => m.label === movement.label,
                                              ) ?? []
                                            )
                                              .slice()
                                              .sort(
                                                (a: any, b: any) => (b.time || 0) - (a.time || 0),
                                              );
                                            setBatchHistoryEntries(items as any);
                                            setBatchHistoryDialogOpen(true);
                                          }
                                        }}
                                      >
                                        {t("View batch")}
                                      </Button>
                                    </div>
                                  </div>
                                </div>
                              ))}
                              {list.length > 10 ? (
                                <div className="flex justify-center">
                                  <Button
                                    variant="link"
                                    onClick={() => setMovementShowAll((s) => !s)}
                                  >
                                    {movementShowAll
                                      ? t("Show less")
                                      : t("Show more ({count} more)", { count: list.length - 10 })}
                                  </Button>
                                </div>
                              ) : null}
                            </>
                          );
                        })()}
                      </div>
                    </TabsContent>
                    <TabsContent value="in">
                      <div className="mt-3 space-y-2">
                        {(() => {
                          const list = inMovements;
                          const shown = movementShowAll ? list : list.slice(0, 10);
                          return (
                            <>
                              {shown.map((movement: any) => (
                                <div
                                  key={movement.id}
                                  className="rounded-2xl border border-border p-3 bg-slate-50"
                                >
                                  <div className="flex justify-between items-start">
                                    <div>
                                      <div className="text-sm font-medium">{movement.label}</div>
                                      <div className="text-xs text-muted-foreground mt-1">
                                        {ton(movement.qty)} ·{" "}
                                        {movement.createdAt ? fmtDateTime(movement.createdAt) : "—"}
                                      </div>
                                    </div>
                                    <div className="ml-4">
                                      <Button
                                        size="sm"
                                        variant="ghost"
                                        onClick={() => {
                                          const entry = (selectedHistory ?? []).find(
                                            (e: InventoryEntry) =>
                                              (e.movementHistory ?? []).some(
                                                (m: any) => m.id === movement.id,
                                              ),
                                          );
                                          if (entry) {
                                            const items = (entry.movementHistory ?? [])
                                              .slice()
                                              .sort(
                                                (a: any, b: any) =>
                                                  (b.createdAt
                                                    ? new Date(b.createdAt).getTime()
                                                    : 0) -
                                                  (a.createdAt
                                                    ? new Date(a.createdAt).getTime()
                                                    : 0),
                                              );
                                            setBatchHistoryEntries(items);
                                            setBatchHistoryDialogOpen(true);
                                          } else {
                                            const items = (
                                              siloMovements.filter(
                                                (m: any) => m.label === movement.label,
                                              ) ?? []
                                            )
                                              .slice()
                                              .sort(
                                                (a: any, b: any) => (b.time || 0) - (a.time || 0),
                                              );
                                            setBatchHistoryEntries(items as any);
                                            setBatchHistoryDialogOpen(true);
                                          }
                                        }}
                                      >
                                        {t("View batch")}
                                      </Button>
                                    </div>
                                  </div>
                                </div>
                              ))}
                              {list.length > 10 ? (
                                <div className="flex justify-center">
                                  <Button
                                    variant="link"
                                    onClick={() => setMovementShowAll((s) => !s)}
                                  >
                                    {movementShowAll
                                      ? t("Show less")
                                      : t("Show more ({count} more)", { count: list.length - 10 })}
                                  </Button>
                                </div>
                              ) : null}
                            </>
                          );
                        })()}
                      </div>
                    </TabsContent>
                    <TabsContent value="out">
                      <div className="mt-3 space-y-2">
                        {(() => {
                          const list = outMovements;
                          const shown = movementShowAll ? list : list.slice(0, 10);
                          return (
                            <>
                              {shown.map((movement: any) => (
                                <div
                                  key={movement.id}
                                  className="rounded-2xl border border-border p-3 bg-slate-50"
                                >
                                  <div className="flex justify-between items-start">
                                    <div>
                                      <div className="text-sm font-medium">{movement.label}</div>
                                      <div className="text-xs text-muted-foreground mt-1">
                                        {ton(movement.qty)} ·{" "}
                                        {movement.createdAt ? fmtDateTime(movement.createdAt) : "—"}
                                      </div>
                                    </div>
                                    <div className="ml-4">
                                      <Button
                                        size="sm"
                                        variant="ghost"
                                        onClick={() => {
                                          const entry = (selectedHistory ?? []).find(
                                            (e: InventoryEntry) =>
                                              (e.movementHistory ?? []).some(
                                                (m: any) => m.id === movement.id,
                                              ),
                                          );
                                          if (entry) {
                                            const items = (entry.movementHistory ?? [])
                                              .slice()
                                              .sort(
                                                (a: any, b: any) =>
                                                  (b.createdAt
                                                    ? new Date(b.createdAt).getTime()
                                                    : 0) -
                                                  (a.createdAt
                                                    ? new Date(a.createdAt).getTime()
                                                    : 0),
                                              );
                                            setBatchHistoryEntries(items);
                                            setBatchHistoryDialogOpen(true);
                                          } else {
                                            const items = (
                                              siloMovements.filter(
                                                (m: any) => m.label === movement.label,
                                              ) ?? []
                                            )
                                              .slice()
                                              .sort(
                                                (a: any, b: any) => (b.time || 0) - (a.time || 0),
                                              );
                                            setBatchHistoryEntries(items as any);
                                            setBatchHistoryDialogOpen(true);
                                          }
                                        }}
                                      >
                                        {t("View batch")}
                                      </Button>
                                    </div>
                                  </div>
                                </div>
                              ))}
                              {list.length > 10 ? (
                                <div className="flex justify-center">
                                  <Button
                                    variant="link"
                                    onClick={() => setMovementShowAll((s) => !s)}
                                  >
                                    {movementShowAll
                                      ? t("Show less")
                                      : t("Show more ({count} more)", { count: list.length - 10 })}
                                  </Button>
                                </div>
                              ) : null}
                            </>
                          );
                        })()}
                      </div>
                    </TabsContent>
                  </Tabs>
                </div>
              ) : (
                <div className="mt-3 text-sm text-muted-foreground">
                  {t("No movement history is available for this silo yet.")}
                </div>
              )}
            </div>

            <div className="rounded-3xl border border-border p-4 bg-background">
              <div className="text-xs uppercase tracking-wide text-muted-foreground">
                {t("Summary")}
              </div>
              <div className="mt-2 flex flex-wrap gap-2 text-xs">
                <Badge variant="outline">
                  {t("Varieties:")} {uniqueVarieties.length > 0 ? uniqueVarieties.join(", ") : "—"}
                </Badge>
                <Badge variant="outline">
                  {t("Stages:")}{" "}
                  {uniqueProcesses.length > 0
                    ? uniqueProcesses.map((process) => sentenceCaseProcess(process)).join(", ")
                    : "—"}
                </Badge>
                <Badge variant="outline">
                  {t("Lots:")} {selectedInventory.length}
                </Badge>
              </div>
            </div>
          </div>
        </Card>

        <Dialog open={batchHistoryDialogOpen} onOpenChange={setBatchHistoryDialogOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t("Batch Movement History")}</DialogTitle>
            </DialogHeader>
            <div className="mt-3 space-y-2">
              {batchHistoryEntries.length > 0 ? (
                batchHistoryEntries.map((m: any) => (
                  <div key={m.id} className="rounded-2xl border border-border p-3 bg-slate-50">
                    <div className="text-sm font-medium">{m.label}</div>
                    <div className="text-xs text-muted-foreground mt-1">
                      {ton(m.qty)} · {m.createdAt ? fmtDateTime(m.createdAt) : "—"}
                    </div>
                  </div>
                ))
              ) : (
                <div className="text-sm text-muted-foreground">
                  {t("No movements for this batch.")}
                </div>
              )}
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setBatchHistoryDialogOpen(false)}>
                {t("Close")}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </>
    );
  }
  const handleAssistantAsk = () => {
    const trimmedQuestion = assistantQuestion.trim();
    setAssistantStatus(t("Asking..."));

    if (!trimmedQuestion) {
      setAssistantAnswer(t("Ask a question in plain English to get a silo-type summary."));
      setAssistantStatus(t("Ready"));
      return;
    }

    const answer = buildSiloAssistantReply(
      trimmedQuestion,
      activeTab,
      selectedSilos,
      activeTabInventory,
      activeTabHistory,
      totalQuantity,
      totalCapacity,
      averageFill,
      selectedStatus,
    );

    setAssistantAnswer(answer || t("No response could be generated."));
    setAssistantStatus(t("Ready"));
  };

  const uniqueVarieties = useMemo(() => {
    const varieties = selectedInventory
      .map((entry: InventoryEntry) => entry.variety)
      .filter((value: string | undefined) => value && value !== "—");
    return Array.from(new Set(varieties));
  }, [selectedInventory]);

  const uniqueProcesses = useMemo(() => {
    const processes = selectedInventory
      .map((entry: InventoryEntry) => entry.processStage)
      .filter((value: string | undefined) => Boolean(value));
    return Array.from(new Set(processes));
  }, [selectedInventory]);

  const traceabilityMatches = useMemo(() => {
    const query = traceabilityQuery.trim().toLowerCase();
    if (!query)
      return [] as Array<{
        lotNumber: string;
        currentLocation: string;
        currentSilo: string;
        quantityRemaining: number;
        processStage: string;
        movementHistory: Array<{ label: string; qty: number }>;
      }>;

    const records: Array<any> = [];

    (silosWithDerivedQty ?? []).forEach((silo: StorageSilo) => {
      const inventory =
        silo.type === "paddy_silo"
          ? buildPaddyEntries(silo.id, issued ?? [], dryingEvents ?? [])
          : silo.type === "mill_paddy_silo"
            ? buildMillPaddyEntries(silo.id, dryingEvents ?? [])
            : silo.type === "dryer"
              ? buildCurrentDryerEntries(silo.id, Number(silo.quantity || 0), dryingEvents ?? [])
              : silo.type === "rice_silo"
                ? buildRiceEntries(
                    silo.id,
                    productionRuns ?? [],
                    riceSales ?? [],
                    polishingRuns ?? [],
                    dryingEvents ?? [],
                  )
                : silo.type === "final_rice_silo"
                  ? buildFinalRiceEntries(silo.id, finalRiceDestinations ?? [], dryingEvents ?? [])
                  : isGodownKind(silo.type)
                    ? godownLotEntries(godownLotInventory, silo.id)
                    : isCookerLikeType(silo.type)
                      ? machineContents(silo.id, silo.type)
                      : [];

      inventory.forEach((entry: InventoryEntry) => {
        const sourceItem = (entry as any).sourceItem;
        const normalize = (v: any) =>
          String(v || "")
            .toLowerCase()
            .replace(/[-_]+/g, " ")
            .replace(/\s+/g, " ")
            .trim();

        const tokens = [
          entry.lotNumber,
          entry.sourceLabel,
          entry.batchId,
          String(entry.id),
          entry.processStage,
          sourceItem?.paddy_batches?.paddy_intakes?.[0]?.lot_number,
          sourceItem?.issue_name,
          sourceItem?.issued_group_key,
          sourceItem?.paddy_batches?.batch_number,
          silo.name,
          TYPE_LABELS[silo.type],
          String(silo.id),
        ]
          .filter(Boolean)
          .map(normalize)
          .filter(Boolean);

        // include composite forms like "paddy silo 1" when silo type + silo name form the query
        const siloTypeLabel = normalize(TYPE_LABELS[silo.type] || silo.type);
        const siloNameLabel = normalize(silo.name);
        tokens.push(`${siloTypeLabel} ${siloNameLabel}`.trim());
        tokens.push(`${siloNameLabel} ${siloTypeLabel}`.trim());

        const normalizedQuery = normalize(query);

        const matches = tokens.some(
          (t) => t.includes(normalizedQuery) || normalizedQuery.includes(t),
        );

        // also match numeric suffixes: query "paddy silo 1" -> matches silo name ending with "1"
        const numericMatch = (() => {
          const m = normalizedQuery.match(/(\d+)/);
          if (!m) return false;
          const num = m[1];
          return (
            siloNameLabel.endsWith(` ${num}`) || siloNameLabel === num || String(silo.id) === num
          );
        })();

        if (!matches && !numericMatch) return;

        records.push({
          lotNumber: entry.lotNumber,
          currentLocation: TYPE_LABELS[silo.type] || silo.type,
          currentSilo: silo.name,
          quantityRemaining: entry.quantity,
          processStage: entry.processStage,
          movementHistory: entry.movementHistory.map((item) => ({
            label: item.label,
            qty: item.qty,
          })),
        });
      });
    });

    return records;
  }, [
    traceabilityQuery,
    silosWithDerivedQty,
    issued,
    dryingEvents,
    productionRuns,
    riceSales,
    polishingRuns,
    finalRiceDestinations,
    godownLotInventory,
    cookerOperations,
    cookerHoldings,
  ]);

  return (
    <div className="max-w-7xl mx-auto">
      <PageHeader
        title={t("Silos")}
        description={t(
          "Live silo inventory derived from production transactions and movement events.",
        )}
      />

      <div className="flex justify-end mb-4">
        <Button
          type="button"
          size="sm"
          onClick={() =>
            setTabControlsVisible((s) => ({ ...(s || {}), [activeTab]: !s[activeTab] }))
          }
        >
          {tabControlsVisible[activeTab] ? t("Hide Search and AI") : t("Search and AI")}
        </Button>
      </div>

      {/* Render Search + AI controls in the top area (above the summary cards) */}
      {tabControlsVisible[activeTab] ? (
        <div className="space-y-6 mb-6">
          <Card className="p-6">
            <div className="space-y-2">
              <div className="text-sm font-medium">{t("Batch traceability search")}</div>
              <Input
                placeholder={t(
                  "Search lot number to view current location, silo and movement history",
                )}
                value={traceabilityQuery}
                onChange={(event) => setTraceabilityQuery(event.target.value)}
              />
              {traceabilityMatches.length > 0 ? (
                <div className="space-y-3 rounded-3xl border border-border p-4 bg-slate-50">
                  {traceabilityMatches.map((match, index) => (
                    <div
                      key={`${match.lotNumber}-${index}`}
                      className="rounded-2xl border border-border bg-background p-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="font-semibold">
                          {t("Lot")} {match.lotNumber}
                        </div>
                        <Badge variant="secondary">{match.currentSilo}</Badge>
                      </div>
                      <div className="mt-2 text-sm text-muted-foreground">
                        {t("Location:")} {match.currentLocation} {t("· Quantity:")}{" "}
                        {ton(match.quantityRemaining)} {t("· Process:")}{" "}
                        {sentenceCaseProcess(match.processStage)}
                      </div>
                      <div className="mt-2 text-xs text-muted-foreground">
                        {match.movementHistory
                          .map(
                            (item: { label: string; qty: number }) =>
                              `${item.label} · ${ton(item.qty)}`,
                          )
                          .join(" | ")}
                      </div>
                    </div>
                  ))}
                </div>
              ) : traceabilityQuery ? (
                <div className="text-sm text-muted-foreground">
                  {t('No matching lot found for "')}
                  {traceabilityQuery}
                  {t('" in the current transaction history.')}
                </div>
              ) : null}
            </div>
          </Card>

          <Card className="p-6">
            <div className="text-xs uppercase tracking-wide text-muted-foreground">
              {t("Ask Silo AI")}
            </div>
            <div className="mt-3 space-y-3">
              <Textarea
                rows={3}
                value={assistantQuestion}
                onChange={(event) => setAssistantQuestion(event.target.value)}
                placeholder={t(
                  "Search {type} by total stock, inventory, varieties, movement or status",
                  { type: TYPE_LABELS[activeTab]?.toLowerCase() || activeTab },
                )}
                onKeyDown={(event) => {
                  if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
                    event.preventDefault();
                    handleAssistantAsk();
                  }
                }}
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs text-muted-foreground">
                  {t("Ask at the silo-type level for totals and live status.")}
                </div>
                <Button type="button" size="sm" onClick={handleAssistantAsk}>
                  {t("Ask")}
                </Button>
              </div>
              {assistantStatus ? (
                <div className="text-xs text-muted-foreground">
                  {t("Status:")} {assistantStatus}
                </div>
              ) : null}
              <div className="rounded-2xl border border-border bg-slate-50 p-3 text-sm text-muted-foreground">
                {assistantAnswer ?? t("Ask a question and the AI response will appear here.")}
              </div>
            </div>
          </Card>
        </div>
      ) : null}

      <Card className="p-6 mb-6">
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="rounded-3xl border border-border p-4 bg-background">
            <div className="text-xs uppercase tracking-wide text-muted-foreground">
              {t("Selected silo type")}
            </div>
            <div className="mt-2 text-lg font-semibold">
              {t(TYPE_LABELS[activeTab] || "Unknown")}
            </div>
          </div>
          <div className="rounded-3xl border border-border p-4 bg-background">
            <div className="text-xs uppercase tracking-wide text-muted-foreground">
              {t("Silos")}
            </div>
            <div className="mt-2 text-lg font-semibold">{selectedSilos.length}</div>
          </div>
          <div className="rounded-3xl border border-border p-4 bg-background">
            <div className="text-xs uppercase tracking-wide text-muted-foreground">
              {t("Total quantity")}
            </div>
            <div className="mt-2 text-lg font-semibold">{ton(totalQuantity)}</div>
          </div>
        </div>
      </Card>

      {/* Traceability and AI controls are now per-tab; hidden by default. */}

      <Card className="p-3 sm:p-6">
        <Tabs
          value={activeTab}
          onValueChange={(value) => {
            setActiveTab(value as typeof activeTab);
            setSelectedSiloId(null);
          }}
          className="w-full"
        >
          <TabsList className="flex w-full justify-start gap-1 lg:justify-between">
            {SILO_TYPES.map((type) => (
              <TabsTrigger key={type.key} value={type.key} className="lg:flex-1">
                {type.label}
              </TabsTrigger>
            ))}
          </TabsList>

          {SILO_TYPES.map((type) => {
            const typeSilos = groupedSilos[type.key] ?? [];
            return (
              <TabsContent key={type.key} value={type.key}>
                <div className="space-y-4">
                  {typeSilos.length === 0 ? (
                    <Card className="p-6 text-sm text-muted-foreground">
                      {t("No")} {type.label.toLowerCase()} {t("configured yet.")}
                    </Card>
                  ) : (
                    <>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {typeSilos.map((silo: StorageSilo) => {
                          const quantity = Number(silo.quantity || 0);
                          const capacity = silo.capacity != null ? Number(silo.capacity) : null;
                          const fillPercent = capacity
                            ? Math.min(Math.round((quantity / capacity) * 100), 100)
                            : 0;
                          const baseInventoryEntries = (() => {
                            if (silo.type === "paddy_silo")
                              return buildPaddyEntries(silo.id, issued ?? [], dryingEvents ?? []);
                            if (silo.type === "mill_paddy_silo")
                              return buildMillPaddyEntries(silo.id, dryingEvents ?? []);
                            if (silo.type === "dryer") {
                              return buildCurrentDryerEntries(
                                silo.id,
                                quantity,
                                dryingEvents ?? [],
                              );
                            }
                            if (isCookerLikeType(silo.type))
                              return machineContents(silo.id, silo.type);
                            if (isGodownKind(silo.type))
                              return godownLotEntries(godownLotInventory, silo.id);
                            if (silo.type === "rice_silo")
                              return buildRiceEntries(
                                silo.id,
                                productionRuns ?? [],
                                riceSales ?? [],
                                polishingRuns ?? [],
                                dryingEvents ?? [],
                              );
                            if (silo.type === "final_rice_silo")
                              return buildFinalRiceEntries(
                                silo.id,
                                finalRiceDestinations ?? [],
                                dryingEvents ?? [],
                              );
                            return [] as InventoryEntry[];
                          })();
                          const inventoryEntries: InventoryEntry[] = [
                            "paddy_silo",
                            "mill_paddy_silo",
                          ].includes(silo.type)
                            ? finalizeSiloEntries(
                                baseInventoryEntries as InventoryEntry[],
                                quantity,
                                cookerOperations as any[],
                              )
                            : (baseInventoryEntries as InventoryEntry[]);
                          const siloHistoryEntries = (() => {
                            if (silo.type === "paddy_silo")
                              return buildPaddyHistoryEntries(
                                silo.id,
                                issued ?? [],
                                dryingEvents ?? [],
                              );
                            if (silo.type === "mill_paddy_silo")
                              return buildMillPaddyHistoryEntries(silo.id, dryingEvents ?? []);
                            if (silo.type === "dryer")
                              return buildDryerHistoryEntries(silo.id, dryingEvents ?? []);
                            if (isCookerLikeType(silo.type)) return machineHistory(silo);
                            if (isGodownKind(silo.type))
                              return godownLotEntries(godownLotInventory, silo.id);
                            if (silo.type === "rice_silo")
                              return buildRiceHistoryEntries(
                                silo.id,
                                productionRuns ?? [],
                                riceSales ?? [],
                                polishingRuns ?? [],
                              );
                            if (silo.type === "final_rice_silo")
                              return buildFinalRiceHistoryEntries(
                                silo.id,
                                finalRiceDestinations ?? [],
                              );
                            return [] as InventoryEntry[];
                          })();
                          const siloProcesses = Array.from(
                            new Set(
                              silo.type === "dryer"
                                ? inventoryEntries
                                    .map((entry: InventoryEntry) => entry.processStage)
                                    .filter((p): p is string => Boolean(p) && p !== "—")
                                    .map((p: string) => sentenceCaseProcess(p))
                                : inventoryEntries
                                    .map((entry: InventoryEntry) => entry.processStage)
                                    .filter((p): p is string => Boolean(p) && p !== "—")
                                    .map((p: string) => sentenceCaseProcess(p)),
                            ),
                          );
                          const siloVarieties = Array.from(
                            new Set(
                              silo.type === "dryer"
                                ? inventoryEntries
                                    .map((entry: InventoryEntry) => entry.variety)
                                    .filter(
                                      (value): value is string => Boolean(value) && value !== "—",
                                    )
                                : inventoryEntries
                                    .map((entry: InventoryEntry) => entry.variety)
                                    .filter(
                                      (value: string | undefined): value is string =>
                                        Boolean(value) && value !== "—",
                                    ),
                            ),
                          );
                          const cookerMetadata = cookerMetadataById.get(String(silo.id));
                          // The last unload only describes the silo while that stock is still in it.
                          const unloadMetadata =
                            quantity > 0 && inventoryEntries.length === 0
                              ? (latestUnloadMetadataBySiloId.get(String(silo.id))?.metadata ?? {})
                              : {};
                          const latestEntryProcessDone = [...inventoryEntries]
                            .sort(
                              (a, b) =>
                                new Date(b.loadedAt || 0).getTime() -
                                new Date(a.loadedAt || 0).getTime(),
                            )
                            .find((entry) => entry.processDone)?.processDone;
                          const storedProcesses =
                            quantity > 0 && silo.loading_process
                              ? String(silo.loading_process)
                                  .split(",")
                                  .map((value) => sentenceCaseProcess(value.trim()))
                                  .filter(Boolean)
                              : [];
                          const storedVarieties =
                            quantity > 0 && silo.loading_variety
                              ? String(silo.loading_variety)
                                  .split(",")
                                  .map((value) => value.trim())
                                  .filter(Boolean)
                              : [];
                          const displayProcesses = unloadMetadata.process
                            ? [sentenceCaseProcess(String(unloadMetadata.process))]
                            : isCookerLikeType(silo.type) && cookerMetadata?.process && quantity > 0
                              ? [cookerMetadata.process]
                              : siloProcesses.length > 0
                                ? siloProcesses
                                : storedProcesses;
                          const displayVarieties = unloadMetadata.variety
                            ? [String(unloadMetadata.variety)]
                            : isCookerLikeType(silo.type) && cookerMetadata?.variety && quantity > 0
                              ? [cookerMetadata.variety]
                              : siloVarieties.length > 0
                                ? siloVarieties
                                : storedVarieties;
                          // prefer persisted activity and timestamps from the storage place row
                          const persistedActivity = silo.activity_status;
                          const persistedLoadedAt = silo.loaded_at;
                          const persistedLoadingStartedAt = silo.loading_started_at;
                          const currentCookerOperation = isCookerLikeType(silo.type)
                            ? (cookerOperations as any[]).find(
                                (operation) =>
                                  String(operation.cooker_id) === String(silo.id) &&
                                  ["issued", "cooking", "completed", "unloading"].includes(
                                    operation.status,
                                  ),
                              )
                            : null;
                          const cardActivity = isCookerLikeType(silo.type)
                            ? currentCookerOperation?.status === "cooking"
                              ? silo.type === "boiler"
                                ? "Boiling"
                                : "Cooking"
                              : currentCookerOperation?.status === "issued" &&
                                  !currentCookerOperation.transfer_completed_at
                                ? "Loading"
                                : currentCookerOperation?.status === "unloading"
                                  ? "Unloading"
                                  : restingStatus(quantity)
                            : silo.type === "dryer"
                              ? String(silo.drying_status ?? "").toLowerCase() === "drying" ||
                                (dryerRuns as any[]).some(
                                  (run) =>
                                    String(run.dryer_id) === String(silo.id) && !run.ended_at,
                                )
                                ? "Drying"
                                : persistedActivity || restingStatus(quantity)
                              : (persistedActivity ?? "");
                          const activeUnloadDestinationName =
                            silo.type === "dryer"
                              ? activeUnloadBatches
                                  .filter(
                                    (batch: any) => String(batch.dryer_id) === String(silo.id),
                                  )
                                  .flatMap((batch: any) => batch.active_unload_destinations ?? [])
                                  .map((destination: any) => {
                                    const destinationSilo = (silos ?? []).find(
                                      (item: any) =>
                                        String(item.id) === String(destination.target_silo_id),
                                    );
                                    return destinationSilo?.name;
                                  })
                                  .filter(Boolean)
                                  .join(", ")
                              : "";

                          return (
                            <StorageActivityCard
                              key={silo.id}
                              id={silo.id}
                              name={silo.name || t("Unnamed silo")}
                              type={TYPE_LABELS[silo.type] || silo.type}
                              quantity={quantity}
                              capacity={capacity}
                              activity={cardActivity}
                              loadedAtProp={persistedLoadedAt}
                              processes={displayProcesses}
                              varieties={displayVarieties}
                              inventory={inventoryEntries.map((entry) => ({
                                id: entry.id,
                                quantity: entry.quantity,
                                variety: entry.variety,
                                processStage: entry.processStage,
                                processDone: entry.processDone,
                                sourceLabel: entry.sourceLabel,
                                lotNumber: entry.lotNumber,
                                product: entry.product,
                                loadedAt: entry.loadedAt,
                                analysisRecords: entry.analysisRecords?.length
                                  ? entry.analysisRecords
                                  : dryingAnalysesFor(entry),
                                historyBatchId: historyBatchIdOf(entry),
                              }))}
                              isSelected={selectedSiloId === silo.id}
                              onClick={() => setSelectedSiloId(silo.id)}
                              viewMode="graphics"
                              siloGraphicType={silo.type as any}
                              graphicHeight="h-[220px]"
                              graphicWidth="w-[140px]"
                              loading_qty_qtl={silo.loading_qty_qtl}
                              drying_qty={silo.drying_qty}
                              drying_status={silo.drying_status}
                              unloading_qty={silo.unloading_qty}
                              loading_started_at={silo.loading_started_at}
                              loaded_at={silo.loaded_at}
                              drying_started_at={silo.drying_started_at}
                              drying_completed_at={silo.drying_completed_at}
                              unloading_started_at={silo.unloading_started_at ?? null}
                              // What is on its way in: only while the place is being loaded.
                              loading_process={
                                String(cardActivity).toLowerCase() === "loading"
                                  ? silo.loading_process
                                  : null
                              }
                              loading_variety={
                                String(cardActivity).toLowerCase() === "loading"
                                  ? silo.loading_variety
                                  : null
                              }
                              movement_destination_name={activeUnloadDestinationName}
                              processDoneLabel={
                                latestEntryProcessDone
                                  ? latestEntryProcessDone
                                  : unloadMetadata.process_done
                                    ? String(unloadMetadata.process_done)
                                    : isCookerLikeType(silo.type)
                                      ? quantity > 0
                                        ? cookerProcessDoneById.get(String(silo.id))
                                        : undefined
                                      : undefined
                              }
                              total_run_time_seconds={
                                silo.type === "dryer"
                                  ? (dryerRuntimeSecondsById.get(String(silo.id)) ?? null)
                                  : isCookerLikeType(silo.type)
                                    ? (cookerRuntimeSecondsById.get(String(silo.id)) ?? null)
                                    : null
                              }
                            />
                          );
                        })}
                      </div>
                      {selectedSiloId ? (
                        <div className="mt-6 w-full">{renderSelectedSiloCard()}</div>
                      ) : null}
                    </>
                  )}
                </div>
              </TabsContent>
            );
          })}
        </Tabs>
      </Card>

      <Dialog open={transferDialogOpen} onOpenChange={setTransferDialogOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{t("Unload / transfer inventory")}</DialogTitle>
            <DialogDescription>
              {t("Move stock from")} {transferSourceSilo?.name || t("the selected silo")}{" "}
              {t("to a destination allowed in Settings.")}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="grid gap-3 sm:grid-cols-2">
              <TransferSideBox
                heading={t("Unloading from")}
                name={transferSourceSilo?.name ?? "—"}
                kind={transferSourceSilo ? TYPE_LABELS[transferSourceSilo.type] : undefined}
                lots={transferSourceLots}
                quantity={Number(transferSourceSilo?.quantity || 0)}
                capacity={transferSourceSilo?.capacity}
              />
              <TransferSideBox
                heading={t("Destination")}
                name={transferDestinationSilo?.name ?? null}
                kind={
                  transferDestinationSilo ? TYPE_LABELS[transferDestinationSilo.type] : undefined
                }
                lots={transferDestinationLots}
                quantity={Number(transferDestinationSilo?.quantity || 0)}
                capacity={transferDestinationSilo?.capacity}
              />
            </div>
            <div className="space-y-2">
              <Label>{t("Destination")}</Label>
              <Select
                value={transferDestinationId}
                onValueChange={setTransferDestinationId}
                disabled={transferDestinationOptions.length === 0 && !transferNoDestinationLabel}
              >
                <SelectTrigger>
                  <SelectValue
                    placeholder={
                      transferNoDestinationLabel
                        ? transferNoDestinationLabel
                        : transferDestinationOptions.length > 0
                          ? t("Choose destination")
                          : transferNeedsDestination
                            ? t("No destination is allowed in Settings")
                            : t("Unload this from Plant")
                    }
                  />
                </SelectTrigger>
                <SelectContent>
                  {transferNoDestinationLabel && (
                    <SelectItem value="mill">{transferNoDestinationLabel}</SelectItem>
                  )}
                  {transferDestinationOptions.map((option) => (
                    <SelectItem key={option.id} value={option.id}>
                      {option.name} ({t(TYPE_LABELS[option.type] || option.type)})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label>{t("Quantity")}</Label>
              <Input
                type="number"
                min="0"
                step="0.1"
                placeholder={t("Enter quantity")}
                value={transferQuantity}
                onChange={(event) => setTransferQuantity(event.target.value)}
              />
              {transferReserved > 0 && !transferQuantityNote && (
                <p className="text-sm text-muted-foreground">
                  {t(
                    "{quantity} ton is waiting for Transfer Complete in Plant and cannot be moved.",
                    {
                      quantity: Number(transferReserved.toFixed(3)),
                    },
                  )}
                </p>
              )}
              {transferQuantityNote && (
                <p className="text-sm text-destructive" role="alert">
                  {transferQuantityNote}
                </p>
              )}
            </div>

            {transferGodownEntries.map((entry) => (
              <div key={entry.key}>{godownArrivals.fields(entry)}</div>
            ))}
            {transferTakesAdjustments && Number(transferQuantity || 0) > 0 ? (
              <TransferAdjustmentsEditor
                sourceTypes={[transferSourceSilo!.type]}
                destinations={[
                  {
                    id: String(transferDestinationSilo!.id),
                    name: transferDestinationSilo!.name,
                    quantity: Number(transferQuantity || 0),
                    room: roomLeft(transferDestinationSilo),
                  },
                ]}
                entries={transferAdjustments}
                onChange={setTransferAdjustments}
              />
            ) : transferDestinationSilo ? (
              <p className="text-sm text-muted-foreground">
                {t(
                  "Deductions and additions for this move are entered on its active batch in Plant.",
                )}
              </p>
            ) : null}

            <div className="space-y-2">
              <Label>{t("Remarks")}</Label>
              <Textarea
                placeholder={t("Optional note for the transfer")}
                value={transferRemarks}
                onChange={(event) => setTransferRemarks(event.target.value)}
              />
            </div>
            <RouteNotice messages={transferRouteWarning.messages} />
            {transferRouteWarning.canMute && (
              <p className="text-sm text-muted-foreground">{t(routeMuteNote(ownerAlerts))}</p>
            )}
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setTransferDialogOpen(false)}>
              {t("Cancel")}
            </Button>
            <Button
              type="button"
              onClick={() => submitTransfer()}
              disabled={unloadMutation.isPending || Boolean(transferQuantityNote)}
            >
              {unloadMutation.isPending
                ? t("Saving...")
                : transferRouteWarning.messages.length > 0
                  ? t("Transfer anyway")
                  : t("Confirm transfer")}
            </Button>
            {transferRouteWarning.canMute && (
              <Button
                type="button"
                variant="secondary"
                onClick={() => submitTransfer(true)}
                disabled={unloadMutation.isPending || Boolean(transferQuantityNote)}
              >
                {t("Transfer & don't warn again for this batch")}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {mismatchGuard.dialog}
    </div>
  );
}

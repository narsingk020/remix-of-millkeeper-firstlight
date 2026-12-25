export type StorageActivityRow = {
  quantity?: number | string | null;
  capacity?: number | string | null;
  activity_status?: string | null;
  loading_qty_qtl?: number | string | null;
  drying_status?: string | null;
  drying_qty?: number | string | null;
  unloading_qty?: number | string | null;
};

export type DryerActivityDisplayStatus = {
  status: "Drying" | "Loading" | "Unloading" | "Holding" | "Empty";
  color: string;
};

export function getDryerActivityDisplayStatus(input: {
  isRunning: boolean;
  activityStatus?: string | null;
  hasActiveUnload: boolean;
  hasCurrentBatch?: boolean;
  quantity: number | string | null | undefined;
}): DryerActivityDisplayStatus {
  if (input.isRunning) return { status: "Drying", color: "text-emerald-700" };

  const activityStatus = String(input.activityStatus ?? "")
    .trim()
    .toLowerCase();
  if (activityStatus === "loading") return { status: "Loading", color: "text-blue-700" };
  if (activityStatus === "unloading" || input.hasActiveUnload) {
    return { status: "Unloading", color: "text-orange-700" };
  }
  // Grain in the dryer is held whether or not a drying batch exists yet: a load can arrive
  // straight from intake or another machine before the dryer is ever started.
  if (toStorageNumber(input.quantity) > 0) {
    return { status: "Holding", color: "text-blue-700" };
  }
  return { status: "Empty", color: "text-slate-700" };
}

export function isStorageLocationHolding(
  activity?: string | null,
  dryingStatus?: string | null,
): boolean {
  const currentActivity = String(activity ?? "")
    .trim()
    .toLowerCase();
  const currentDryingStatus = String(dryingStatus ?? "")
    .trim()
    .toLowerCase();
  return RESTING.includes(currentActivity || currentDryingStatus);
}

/** A place that is not part of any work right now, whether or not it holds grain. */
const RESTING = ["", "holding", "empty", "available"];

/** What a place at rest is called: Empty with nothing inside, Holding otherwise. */
export function restingStatus(quantity: number | string | null | undefined): "Holding" | "Empty" {
  return toStorageNumber(quantity) > 0 ? "Holding" : "Empty";
}

/** How full a place is, 0 to 100: never above full, and 0 when no capacity is set. */
export function fillPercent(
  quantity: number | string | null | undefined,
  capacity: number | string | null | undefined,
): number {
  const full = toStorageNumber(capacity);
  if (full <= 0) return 0;
  return Math.min(100, Math.max(0, Math.round((toStorageNumber(quantity) / full) * 100)));
}

/**
 * The room left in a place for grain to arrive, or null when it has no capacity set. Loads
 * already on their way in take up room too, the same as the database counts it; `own` is the
 * part of them that belongs to the very movement the room is asked for.
 */
export function roomLeft(
  place?: {
    capacity?: number | string | null;
    quantity?: number | string | null;
    loading_qty_qtl?: number | string | null;
  } | null,
  own: number | string | null = 0,
): number | null {
  if (!place || place.capacity == null) return null;
  const arriving = Math.max(0, toStorageNumber(place.loading_qty_qtl) - toStorageNumber(own));
  return Math.max(0, toStorageNumber(place.capacity) - toStorageNumber(place.quantity) - arriving);
}

const words = (value: string) => {
  const text = value.replace(/_/g, " ").trim().toLowerCase();
  return text.charAt(0).toUpperCase() + text.slice(1);
};

/**
 * Why a place cannot be chosen right now, in words for its card: the work it is busy with,
 * or the move that holds it. Null when it is free.
 */
export function busyReason(input: {
  activity?: string | null;
  dryingStatus?: string | null;
  lockWorkflow?: string | null;
}): string | null {
  const phase = String(input.activity || input.dryingStatus || "")
    .trim()
    .toLowerCase();
  if (!RESTING.includes(phase)) return words(phase);
  const lock = String(input.lockWorkflow ?? "").trim();
  return lock ? words(lock) : null;
}

export function toStorageNumber(value: number | string | null | undefined): number {
  const numeric = Number(value ?? 0);
  return Number.isFinite(numeric) ? numeric : 0;
}

export function getPendingActivityQuantity(row?: StorageActivityRow | null): number {
  if (!row) return 0;

  const activityStatus = String(row.activity_status ?? "")
    .trim()
    .toLowerCase();
  const dryingStatus = String(row.drying_status ?? "")
    .trim()
    .toLowerCase();
  const loadingQty = toStorageNumber(row.loading_qty_qtl);
  const dryingQty = toStorageNumber(row.drying_qty);
  const unloadingQty = toStorageNumber(row.unloading_qty);

  if (activityStatus === "loading") return Math.max(0, loadingQty);
  if (activityStatus === "unloading") return Math.max(0, unloadingQty || loadingQty);

  if (dryingStatus === "loading" || dryingStatus === "unloading") {
    return Math.max(0, dryingQty);
  }

  const positiveCandidates = [loadingQty, dryingQty, unloadingQty].filter((value) => value > 0);
  return positiveCandidates.length ? Math.max(...positiveCandidates) : 0;
}

export function getTrueAvailableCapacity(row?: StorageActivityRow | null): number {
  if (!row || row.capacity == null) return 0;
  const capacity = toStorageNumber(row.capacity);
  const actualQty = toStorageNumber(row.quantity);
  const pendingQty = getPendingActivityQuantity(row);
  return Math.max(0, capacity - actualQty - pendingQty);
}

export type StatusTone = "ready" | "running" | "transferring" | "idle";

const MACHINE_TYPES = ["dryer", "cooker", "boiler"];

/**
 * The colour a card wears so its state reads at a glance:
 * running (drying / cooking / boiling), transferring (loading / unloading),
 * ready (a machine that is not busy, or a store holding stock), idle (an empty store).
 */
export function getStatusTone(input: {
  activity?: string | null;
  dryingStatus?: string | null;
  quantity: number | string | null | undefined;
  placeType?: string | null;
}): StatusTone {
  const phase = String(input.activity || input.dryingStatus || "")
    .trim()
    .toLowerCase();
  if (["drying", "cooking", "boiling", "steaming", "running"].includes(phase)) return "running";
  if (phase === "loading" || phase === "unloading") return "transferring";
  if (MACHINE_TYPES.includes(String(input.placeType ?? "").toLowerCase())) return "ready";
  return toStorageNumber(input.quantity) > 0 ? "ready" : "idle";
}

export const STATUS_TONE_CLASSES: Record<StatusTone, string> = {
  ready: "border-2 border-emerald-400 bg-emerald-50",
  running: "border-2 border-amber-400 bg-amber-50",
  transferring: "border-2 border-blue-400 bg-blue-50",
  idle: "border-2 border-slate-300 bg-slate-50",
};

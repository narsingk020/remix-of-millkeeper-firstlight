// How grain moves between two containers of any kind. A silo-to-silo move is one record
// made by the `move_stock_between_storage` database function; a move into a dryer, cooker
// or boiler is an issue; a move out of one is its unload. Shared by Silos and Plant so
// every screen offers the same movements and records them the same way.

import {
  buildCookerEntries,
  buildCurrentDryerEntries,
  buildFinalRiceEntries,
  buildGodownEntries,
  buildMillPaddyEntries,
  buildPaddyEntries,
  buildRiceEntries,
  type InventoryEntry,
} from "./inventory";

/** Containers that only hold grain. */
export const STORAGE_KINDS = [
  "godown",
  "paddy_silo",
  "mill_paddy_silo",
  "godown_silos",
  "rice_silo",
  "final_rice_silo",
] as const;
/** Containers that work on grain. */
export const MACHINE_KINDS = ["dryer", "cooker", "boiler"] as const;

/** One container of each kind, as shown on its card. */
export const PLACE_KIND_LABELS: Record<string, string> = {
  godown: "Godown",
  paddy_silo: "Paddy Silo",
  mill_paddy_silo: "Mill Paddy Silo",
  godown_silos: "Godown Silo",
  rice_silo: "Rice Silo",
  final_rice_silo: "Final Rice Silo",
  dryer: "Dryer",
  cooker: "Cooker",
  boiler: "Boiler",
};

const DESTINATION_GROUPS: Record<string, string> = {
  godown: "To Godowns",
  godown_silos: "To Godowns",
  paddy_silo: "To Silos",
  mill_paddy_silo: "To Silos",
  rice_silo: "To Silos",
  final_rice_silo: "To Silos",
  dryer: "To Dryers",
  cooker: "To Cookers",
  boiler: "To Boilers",
};

/**
 * The heading over a list of destinations, named after what they are:
 * "To Boilers" when every one is a boiler, "To Destinations" when the kinds differ or are not known.
 */
export function destinationsHeading(types: unknown[]): string {
  const groups = new Set(types.map((type) => DESTINATION_GROUPS[String(type)] ?? ""));
  const only = groups.size === 1 ? [...groups][0] : "";
  return only || "To Destinations";
}

/** The storage kinds whose lots come from production and polishing records. */
export function isRiceKind(type: unknown): boolean {
  return type === "rice_silo" || type === "final_rice_silo";
}

/** A godown and a godown silo keep their grain the same way, by lot. */
export function isGodownKind(type: unknown): boolean {
  return type === "godown" || type === "godown_silos";
}

export function isStorageKind(type: unknown): boolean {
  return (STORAGE_KINDS as readonly string[]).includes(String(type));
}

export function isMachineKind(type: unknown): boolean {
  return (MACHINE_KINDS as readonly string[]).includes(String(type));
}

export type MovePath =
  "storage" | "dryer_issue" | "cooker_issue" | "dryer_unload" | "cooker_unload";

/** Which kind of record moves grain from one kind of container into another. */
export function movePath(sourceType: unknown, destinationType: unknown): MovePath | null {
  const source = String(sourceType ?? "");
  const destination = String(destinationType ?? "");
  if (!isStorageKind(destination) && !isMachineKind(destination)) return null;
  if (source === "dryer") return "dryer_unload";
  if (source === "cooker" || source === "boiler") return "cooker_unload";
  if (!isStorageKind(source)) return null;
  if (isStorageKind(destination)) return "storage";
  return destination === "dryer" ? "dryer_issue" : "cooker_issue";
}

/** The kinds of container the Silos transfer can move grain into, per kind it moves out of. */
export function siloTransferKinds(
  sourceType: unknown,
  destinationTypes: readonly string[],
): string[] {
  if (!isStorageKind(sourceType) && !isMachineKind(sourceType)) return [];
  return destinationTypes.filter((type) => movePath(sourceType, type) !== null);
}

export type StorageRecords = {
  issued?: readonly any[] | null;
  dryingEvents?: readonly any[] | null;
  productionRuns?: readonly any[] | null;
  riceSales?: readonly any[] | null;
  polishingRuns?: readonly any[] | null;
  finalRiceDestinations?: readonly any[] | null;
};

/** What a silo of any kind holds right now, oldest first. */
export function storageEntries(
  silo: { id: unknown; type?: unknown },
  records: StorageRecords,
): InventoryEntry[] {
  const id = String(silo.id);
  const events = [...(records.dryingEvents ?? [])];
  const entries =
    silo.type === "paddy_silo"
      ? buildPaddyEntries(id, [...(records.issued ?? [])], events)
      : silo.type === "mill_paddy_silo"
        ? buildMillPaddyEntries(id, events)
        : isGodownKind(silo.type)
          ? buildGodownEntries(id, events)
          : silo.type === "rice_silo"
            ? buildRiceEntries(
                id,
                [...(records.productionRuns ?? [])],
                [...(records.riceSales ?? [])],
                [...(records.polishingRuns ?? [])],
                events,
              )
            : silo.type === "final_rice_silo"
              ? buildFinalRiceEntries(id, [...(records.finalRiceDestinations ?? [])], events)
              : [];
  return [...entries].sort(
    (a, b) => new Date(a.loadedAt || 0).getTime() - new Date(b.loadedAt || 0).getTime(),
  );
}

/**
 * What a place of any kind holds right now, oldest first. A dryer, cooker or boiler never
 * lists more than it holds, and what its batch records do not cover shows as one unnamed lot.
 */
export function placeEntries(
  place: { id: unknown; type?: unknown; quantity?: unknown },
  records: StorageRecords,
): InventoryEntry[] {
  if (!isMachineKind(place.type)) return storageEntries(place, records);
  const id = String(place.id);
  const events = [...(records.dryingEvents ?? [])];
  const total = Math.max(0, Number(place.quantity || 0));
  const built =
    place.type === "dryer"
      ? buildCurrentDryerEntries(id, total, events)
      : buildCookerEntries(id, events);
  let left = total;
  const entries: InventoryEntry[] = [];
  for (const entry of built) {
    if (left <= 0.0001) break;
    const quantity = Math.min(left, Number(entry.quantity || 0));
    if (quantity <= 0) continue;
    entries.push({ ...entry, quantity: Number(quantity.toFixed(3)) });
    left -= quantity;
  }
  if (left > 0.0001)
    entries.push({
      id: `${id}-contents`,
      lotNumber: "—",
      variety: "—",
      quantity: Number(left.toFixed(3)),
      processStage: "—",
      sourceLabel: "—",
      movementHistory: [],
    });
  return entries;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuidOrNull = (value: unknown) => (UUID.test(String(value ?? "")) ? String(value) : null);
const textOrNull = (value: unknown) => {
  const text = String(value ?? "").trim();
  return text && text !== "—" ? text : null;
};

export type StorageMoveLot = {
  quantity: number;
  batch_name: string | null;
  variety: string | null;
  process: string | null;
  process_done: string | null;
  lot_number: string | null;
  rice_stage: string | null;
  plant_batch_id: string | null;
  dried_plant_batch_id: string | null;
  cooked_plant_batch_id: string | null;
  paddy_issued_for_production_id: string | null;
};

/**
 * Takes `quantity` from a silo's lots in the order given, oldest first, each keeping the
 * batch, variety, process and process done it carries into the destination.
 */
export function storageMoveLots(
  entries: readonly InventoryEntry[],
  quantity: number,
): StorageMoveLot[] {
  let remaining = Number(quantity || 0);
  const lots: StorageMoveLot[] = [];
  for (const entry of entries) {
    if (remaining <= 0.0001) break;
    const take = Number(Math.min(remaining, Number(entry.quantity || 0)).toFixed(3));
    if (take <= 0) continue;
    const item = entry.sourceItem ?? {};
    const sourceId = entry.sourceBatchId ?? null;
    lots.push({
      quantity: take,
      batch_name: textOrNull(entry.sourceLabel),
      variety: textOrNull(entry.variety),
      process: textOrNull(item.process ?? entry.processStage),
      process_done: textOrNull(entry.processDone),
      lot_number: textOrNull(entry.lotNumber),
      rice_stage: entry.riceStage ?? null,
      plant_batch_id: uuidOrNull(
        item.plant_batch_id ?? (entry.sourceType === "plant_batch" ? sourceId : null),
      ),
      dried_plant_batch_id: uuidOrNull(
        item.dried_plant_batch_id ?? (entry.sourceType === "dried_plant_batch" ? sourceId : null),
      ),
      cooked_plant_batch_id: uuidOrNull(
        item.cooked_plant_batch_id ?? (entry.sourceType === "cooked_plant_batch" ? sourceId : null),
      ),
      paddy_issued_for_production_id: uuidOrNull(
        item.paddy_issued_for_production_id ?? (item.batch_id ? item.id : null),
      ),
    });
    remaining -= take;
  }
  if (remaining > 0.0001) {
    // Stock in the silo beyond what the batch records cover still moves with the last lot.
    const last = lots[lots.length - 1];
    if (last) last.quantity = Number((last.quantity + remaining).toFixed(3));
    else
      lots.push({
        quantity: Number(remaining.toFixed(3)),
        batch_name: null,
        variety: null,
        process: null,
        process_done: null,
        lot_number: null,
        rice_stage: null,
        plant_batch_id: null,
        dried_plant_batch_id: null,
        cooked_plant_batch_id: null,
        paddy_issued_for_production_id: null,
      });
  }
  return lots;
}

/**
 * Why a quantity cannot be moved, in the same words the database uses when it refuses:
 * more than the source holds, or more than the destination has room for. Null when it
 * fits, when nothing is typed yet, or when the destination has no set capacity.
 */
export function transferQuantityProblem(input: {
  quantity: number;
  /** `reserved` is what is already issued from the source and waiting for Transfer Complete. */
  source: { name: string; quantity: number; reserved?: number } | null;
  destination: { name: string; room: number | null } | null;
  /** What reaches the destination after deductions and additions, when it differs from `quantity`. */
  arriving?: number;
}): string | null {
  const { quantity, source, destination } = input;
  const arriving = input.arriving ?? quantity;
  if (!(quantity > 0)) return null;
  if (source && quantity > source.quantity + 0.0001)
    return `Only ${Number(source.quantity.toFixed(3))} ton is in ${source.name} to move`;
  const free = source ? Math.max(0, source.quantity - (source.reserved ?? 0)) : 0;
  if (source && quantity > free + 0.0001)
    return `Only ${Number(free.toFixed(3))} ton is free to move from ${source.name}; the rest is waiting for Transfer Complete`;
  if (destination && destination.room != null && arriving > destination.room + 0.0001)
    return `${destination.name} has room for only ${Number(destination.room.toFixed(3))} ton`;
  return null;
}

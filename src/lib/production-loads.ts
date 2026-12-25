import { roomLeft, toStorageNumber } from "./storage-activity";

export type FillStep = { id: string; name: string; requestedTon: number; availableTon: number };

/**
 * How an issue fills the picked places, in the order they were picked: each takes what it has
 * room for, counting loads already on their way in, until nothing is left to place.
 */
export function fillPlan(places: readonly any[], quantity: number): FillStep[] {
  const plan: FillStep[] = [];
  let left = toStorageNumber(quantity);
  for (const place of places) {
    const availableTon = roomLeft(place) ?? 0;
    const requestedTon = Math.min(left, availableTon);
    if (requestedTon <= 0) continue;
    plan.push({
      id: String(place.id),
      name: String(place.name || "Silo"),
      requestedTon,
      availableTon,
    });
    left = Math.max(0, left - requestedTon);
  }
  return plan;
}

/** The places an Issue to Production is loading into, each with what that issue sent there. */
export function loadsInProgress<T extends { id: unknown }>(
  places: readonly T[],
  sent: readonly { loading_place_id: unknown; paddy_used_qtl: unknown }[],
): Array<T & { sent_qty: number }> {
  const byPlace = new Map<string, number>();
  for (const row of sent) {
    const id = String(row.loading_place_id);
    byPlace.set(id, (byPlace.get(id) ?? 0) + (Number(row.paddy_used_qtl) || 0));
  }
  return places.flatMap((place) => {
    const quantity = byPlace.get(String(place.id));
    return quantity === undefined ? [] : [{ ...place, sent_qty: Number(quantity.toFixed(3)) }];
  });
}

import { createContext, useCallback, useContext } from "react";

/** Cookers steam, boilers boil; both run through the same steps and screens. */
export type CookerEquipment = "cooker" | "boiler";

/** What a run on this equipment is recorded as. */
export function equipmentProcessDone(equipment: CookerEquipment): "steam" | "boiled" {
  return equipment === "boiler" ? "boiled" : "steam";
}

export function isCookerLikeType(type: unknown): boolean {
  return type === "cooker" || type === "boiler";
}

const firstRow = (relation: any): any => (Array.isArray(relation) ? relation[0] : relation) ?? null;

/** What is left to unload of one cooker or boiler batch. */
function leftToUnload(operation: any): number {
  const batch =
    firstRow(operation.cooked_plant_batches) ?? firstRow(operation.cooker_plant_batches) ?? null;
  return Number(batch?.remaining_quantity ?? operation.quantity ?? 0);
}

/**
 * The batch an unload of `quantity` is taken from: one that still holds that much, a finished
 * batch before one still running, and one not started yet last; the newest of equals, the way
 * Plant picks it. An unload already under way is never picked again.
 */
export function cookerBatchToUnload(
  operations: readonly any[],
  machineId: unknown,
  quantity: number,
): { operation: any | null; mostLeft: number } {
  const order = ["completed", "cooking", "issued"];
  const ready = operations
    .filter(
      (item) =>
        String(item.cooker_id) === String(machineId) &&
        order.includes(item.status) &&
        leftToUnload(item) > 0.0001,
    )
    .sort(
      (a, b) =>
        order.indexOf(a.status) - order.indexOf(b.status) ||
        new Date(b.issued_at || 0).getTime() - new Date(a.issued_at || 0).getTime(),
    );
  return {
    operation: ready.find((item) => quantity <= leftToUnload(item) + 0.0001) ?? null,
    mostLeft: Math.max(0, ...ready.map(leftToUnload)),
  };
}

const BOILER_WORDS: Array<[RegExp, string]> = [
  [/COOKERS/g, "BOILERS"],
  [/COOKER/g, "BOILER"],
  [/COOKING/g, "BOILING"],
  [/COOKED/g, "BOILED"],
  [/COOK/g, "BOIL"],
  [/Cookers/g, "Boilers"],
  [/Cooker/g, "Boiler"],
  [/Cooking/g, "Boiling"],
  [/Cooked/g, "Boiled"],
  [/Cook/g, "Boil"],
  [/cookers/g, "boilers"],
  [/cooker/g, "boiler"],
  [/cooking/g, "boiling"],
  [/cooked/g, "boiled"],
  [/\bcook\b/g, "boil"],
];

/** Rewords cooker screen text for a boiler: "Issue to Cooker" becomes "Issue to Boiler". */
export function equipmentWords(equipment: CookerEquipment, text: string): string {
  if (equipment !== "boiler") return text;
  return BOILER_WORDS.reduce((result, [pattern, word]) => result.replace(pattern, word), text);
}

export const CookerEquipmentContext = createContext<CookerEquipment>("cooker");

export function useEquipmentWords() {
  const equipment = useContext(CookerEquipmentContext);
  return useCallback((text: string) => equipmentWords(equipment, text), [equipment]);
}

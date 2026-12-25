import { describe, expect, it } from "vitest";
import { cookerBatchToUnload } from "@/lib/cooker-equipment";
import { buildPaddyEntries, buildPaddyHistoryEntries, nameMoveSides } from "@/lib/inventory";

const load = (id: string, status: string, left: number, issued: string, cooker = "c1") => ({
  id,
  cooker_id: cooker,
  status,
  issued_at: issued,
  cooker_plant_batches: [{ remaining_quantity: left }],
});

describe("the batch a Cooker or Boiler unload from Silos is taken from", () => {
  it("takes a finished batch, not a newer load that was never started", () => {
    const { operation } = cookerBatchToUnload(
      [load("new", "issued", 10, "2026-12-02"), load("done", "completed", 10, "2026-12-01")],
      "c1",
      5,
    );
    expect(operation?.id).toBe("done");
  });

  it("skips batches that are too small, empty, already unloading or in another machine", () => {
    const operations = [
      load("small", "completed", 3, "2026-12-05"),
      load("empty", "completed", 0, "2026-12-04"),
      load("leaving", "unloading", 20, "2026-12-03"),
      load("other", "completed", 20, "2026-12-02", "c2"),
      load("fits", "completed", 8, "2026-12-01"),
    ];
    expect(cookerBatchToUnload(operations, "c1", 8).operation?.id).toBe("fits");
    expect(cookerBatchToUnload(operations, "c1", 11)).toEqual({ operation: null, mostLeft: 8 });
  });
});

describe("a silo's history names the place on the other side", () => {
  const names = new Map([
    ["a", "Paddy Silo A"],
    ["b", "Paddy Silo B"],
    ["c", "Cooker 1"],
  ]);
  const event = (fields: Record<string, unknown>) => ({
    status: "unloaded",
    qty: 5,
    created_at: "2026-12-01T10:00:00Z",
    unloaded_at: "2026-12-01T10:00:00Z",
    ...fields,
  });

  it("names the cooker an unload came from and the silo a move came from", () => {
    const events = nameMoveSides(
      [
        event({ id: "1", unload_silo_id: "b", source_place_id: "c", cooked_plant_batch_id: "x" }),
        event({ id: "2", unload_silo_id: "b", paddy_silo_id: "a" }),
      ],
      names,
    );
    const labels = buildPaddyEntries("b", [], events).flatMap((entry) =>
      entry.movementHistory.map((move) => move.label),
    );
    expect(labels).toEqual(["Received from Cooker 1", "Received from Paddy Silo A"]);
  });

  it("links both sides of a move that had a deduction", () => {
    const events = nameMoveSides(
      [
        event({ id: "0", unload_silo_id: "a", dryer_id: "d", created_at: "2026-11-30" }),
        event({ id: "1", paddy_silo_id: "a", unload_silo_id: null, destination_place_id: "b" }),
        event({ id: "2", unload_silo_id: "b", source_place_id: "a", qty: 4.5 }),
      ],
      names,
    );
    const left = buildPaddyHistoryEntries("a", [], events).flatMap(
      (entry) => entry.movementHistory,
    );
    expect(left.some((move) => move.label.endsWith("to Paddy Silo B"))).toBe(true);
    expect(buildPaddyEntries("b", [], events)[0]?.movementHistory[0]?.label).toBe(
      "Received from Paddy Silo A",
    );
  });
});

import { describe, expect, it } from "vitest";
import { fillPlan, loadsInProgress } from "@/lib/production-loads";

describe("issuing paddy to production", () => {
  it("fills places in order and leaves room for loads already on their way in", () => {
    const plan = fillPlan(
      [
        // Room 30 - 10 - 16 = 4, although the place does not say it is loading.
        {
          id: "a",
          name: "A",
          capacity: 30,
          quantity: 10,
          loading_qty_qtl: 16,
          activity_status: "holding",
        },
        { id: "full", name: "Full", capacity: 10, quantity: 10 },
        { id: "b", name: "B", capacity: 50, quantity: 0 },
      ],
      9,
    );
    expect(plan.map((step) => [step.id, step.requestedTon])).toEqual([
      ["a", 4],
      ["b", 5],
    ]);
  });

  it("shows what the issue sent, not other loads heading into the same place", () => {
    const loads = loadsInProgress(
      [
        { id: "a", loading_qty_qtl: 11 },
        { id: "done", loading_qty_qtl: 3 },
      ],
      [
        { loading_place_id: "a", paddy_used_qtl: "6.000" },
        { loading_place_id: "a", paddy_used_qtl: 2 },
      ],
    );
    expect(loads).toEqual([{ id: "a", loading_qty_qtl: 11, sent_qty: 8 }]);
  });
});

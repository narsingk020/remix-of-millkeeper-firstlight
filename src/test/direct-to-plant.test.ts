import { describe, expect, it } from "vitest";
import { planUnload, roomLeftForUnload, settleUnload } from "@/lib/direct-to-plant";

const places = [
  { id: "silo", name: "Silo 1", quantity: 40, capacity: 50 },
  { id: "dryer", name: "Dryer 1", quantity: 0, capacity: 30 },
  {
    id: "busy",
    name: "Silo 2",
    quantity: 10,
    capacity: 50,
    activity_status: "loading",
    loading_qty_qtl: 40,
  },
];

describe("Direct to Plant unloading into several places", () => {
  it("fills the picked places in order, each up to its free capacity", () => {
    const plan = planUnload(["silo", "dryer"], places, 25);
    expect(plan.shares).toEqual([
      { id: "silo", name: "Silo 1", quantity: 10 },
      { id: "dryer", name: "Dryer 1", quantity: 15 },
    ]);
    expect(plan.left).toBe(0);
  });

  it("counts grain on its way in even when the place shows it is running", () => {
    const running = [
      {
        id: "d",
        name: "Dryer 2",
        quantity: 5,
        capacity: 30,
        activity_status: "drying",
        loading_qty_qtl: 20,
      },
    ];
    const plan = planUnload(["d"], running, 10);
    expect(plan.shares).toEqual([{ id: "d", name: "Dryer 2", quantity: 5 }]);
    expect(plan.left).toBe(5);
  });

  it("reports what the picked places cannot hold", () => {
    expect(planUnload(["silo"], places, 25).left).toBe(15);
    expect(planUnload(["busy"], places, 5).left).toBe(5);
  });

  it("sends the weighed quantity in the same order, the last place taking less", () => {
    const sent = settleUnload(
      [
        { id: "silo", name: "Silo 1", quantity: 10 },
        { id: "dryer", name: "Dryer 1", quantity: 15 },
      ],
      18,
    );
    expect(sent.map((share) => share.quantity)).toEqual([10, 8]);
  });
});

describe("roomLeftForUnload", () => {
  it("keeps the room of other loads on their way in", () => {
    // 20 t place holding 8 t with another 5 t arriving: 7 t is left for this truck.
    expect(roomLeftForUnload({ capacity: 20, quantity: 8, arriving: 5 })).toBe(7);
  });
  it("does not count this truck's own reserved share against it", () => {
    // Of the 9 t arriving, 6 t is this truck: only the other 3 t takes room.
    expect(roomLeftForUnload({ capacity: 20, quantity: 8, arriving: 9, own: 6 })).toBe(9);
  });
  it("has no limit when no capacity is set, and never goes below zero", () => {
    expect(roomLeftForUnload({ capacity: null, quantity: 8, arriving: 5 })).toBeNull();
    expect(roomLeftForUnload({ capacity: 10, quantity: 8, arriving: 5 })).toBe(0);
  });
});

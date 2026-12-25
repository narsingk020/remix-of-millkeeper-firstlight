import { describe, expect, it } from "vitest";
import {
  busyReason,
  fillPercent,
  getDryerActivityDisplayStatus,
  isStorageLocationHolding,
  restingStatus,
  roomLeft,
} from "@/lib/storage-activity";

describe("dryer activity display status", () => {
  const base = {
    isRunning: false,
    hasActiveUnload: false,
    hasCurrentBatch: false,
    quantity: 0,
  };

  it("shows Loading during a pending transfer, even before stock arrives", () => {
    expect(getDryerActivityDisplayStatus({ ...base, activityStatus: " loading " }).status).toBe(
      "Loading",
    );
  });

  it("shows Unloading while an unload is pending", () => {
    expect(getDryerActivityDisplayStatus({ ...base, activityStatus: "unloading" }).status).toBe(
      "Unloading",
    );
  });

  it("keeps a running dryer labeled Drying", () => {
    expect(
      getDryerActivityDisplayStatus({ ...base, isRunning: true, activityStatus: "loading" }).status,
    ).toBe("Drying");
  });
});

describe("what a storage card says about a place", () => {
  it("calls a place with nothing inside Empty and one with grain Holding", () => {
    expect(restingStatus(0)).toBe("Empty");
    expect(restingStatus(null)).toBe("Empty");
    expect(restingStatus(12)).toBe("Holding");
  });

  it("never shows a fill above 100% and shows 0% without a capacity", () => {
    expect(fillPercent(34, 30)).toBe(100);
    expect(fillPercent(15, 30)).toBe(50);
    expect(fillPercent(5, 0)).toBe(0);
    expect(fillPercent(5, null)).toBe(0);
  });

  it("lets an empty or free place be chosen and names what a busy one is doing", () => {
    expect(isStorageLocationHolding("Empty", null)).toBe(true);
    expect(isStorageLocationHolding("Drying", null)).toBe(false);
    expect(busyReason({ activity: "Empty" })).toBeNull();
    expect(busyReason({ activity: "drying" })).toBe("Drying");
    expect(busyReason({ activity: "holding", lockWorkflow: "issue_to_dryer" })).toBe(
      "Issue to dryer",
    );
  });

  it("works out the room left in a place", () => {
    expect(roomLeft({ capacity: 30, quantity: 26 })).toBe(4);
    expect(roomLeft({ capacity: 30, quantity: 34 })).toBe(0);
    expect(roomLeft({ capacity: null, quantity: 5 })).toBeNull();
  });

  it("counts loads on their way in, except the movement's own", () => {
    const place = { capacity: 30, quantity: 10, loading_qty_qtl: 8 };
    expect(roomLeft(place)).toBe(12);
    expect(roomLeft(place, 5)).toBe(17);
    expect(roomLeft(place, 8)).toBe(20);
  });
});

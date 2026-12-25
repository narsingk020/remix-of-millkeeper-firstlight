import { describe, expect, it } from "vitest";
import { transferQuantityProblem } from "@/lib/storage-moves";
import { firstDryCount } from "@/lib/processes";

describe("a transfer cannot move more than the source holds or the destination has room for", () => {
  const source = { name: "Paddy Silo C", quantity: 40 };
  const dryer = { name: "Dryer 1", room: 30 };

  it("stops a quantity above what the source holds", () => {
    expect(transferQuantityProblem({ quantity: 41, source, destination: null })).toBe(
      "Only 40 ton is in Paddy Silo C to move",
    );
  });

  it("stops grain that is waiting for Transfer Complete from being moved again", () => {
    const issued = { ...source, reserved: 15 };
    expect(transferQuantityProblem({ quantity: 26, source: issued, destination: null })).toBe(
      "Only 25 ton is free to move from Paddy Silo C; the rest is waiting for Transfer Complete",
    );
    expect(transferQuantityProblem({ quantity: 25, source: issued, destination: null })).toBeNull();
  });

  it("stops a quantity above the destination's room", () => {
    expect(transferQuantityProblem({ quantity: 35, source, destination: dryer })).toBe(
      "Dryer 1 has room for only 30 ton",
    );
  });

  it("lets through what fits, and a destination with no set capacity", () => {
    expect(transferQuantityProblem({ quantity: 30, source, destination: dryer })).toBeNull();
    expect(
      transferQuantityProblem({ quantity: 40, source, destination: { name: "Yard", room: null } }),
    ).toBeNull();
  });
});

describe("a transfer with deductions or additions is checked against what arrives", () => {
  const source = { name: "Paddy Silo C", quantity: 40 };
  const silo = { name: "Paddy Silo D", room: 30 };

  it("stops a move whose arriving quantity is above the destination's room", () => {
    expect(transferQuantityProblem({ quantity: 35, source, destination: silo, arriving: 35 })).toBe(
      "Paddy Silo D has room for only 30 ton",
    );
    expect(transferQuantityProblem({ quantity: 29, source, destination: silo, arriving: 31 })).toBe(
      "Paddy Silo D has room for only 30 ton",
    );
  });

  it("lets through a move that fits once its deductions are taken off", () => {
    expect(
      transferQuantityProblem({ quantity: 32, source, destination: silo, arriving: 30 }),
    ).toBeNull();
  });
});

describe("the optional first drying is one drying, not every drying before the route", () => {
  it("counts only the first of several dryings before a Cooker-first route", () => {
    expect(firstDryCount(["steam", "dry"], ["dry", "dry", "dry"], true)).toBe(1);
  });

  it("counts none when the option is off or the route starts with drying", () => {
    expect(firstDryCount(["steam", "dry"], ["dry"], false)).toBe(0);
    expect(firstDryCount(["dry", "boil"], ["dry"], true)).toBe(0);
  });
});

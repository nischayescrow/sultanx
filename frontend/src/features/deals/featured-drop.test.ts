import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { CAR_OF_WEEK_PAIRS, FEATURED_COPY, earlierCars, featuredIssues, featuredPreview, launchOf, type FeaturedRow } from "./featured-drop.logic.ts";

const at = (day: string) => `${day}T16:00:00.000Z`; // Thursday 20:00 GST
const D1: FeaturedRow = { cars: ["CAR-003", "CAR-004", "CAR-002"], accessories: [], at: "2026-12-31T21:00:00.000Z" };
const D2: FeaturedRow = { cars: ["CAR-005"], accessories: [], at: at("2027-01-07") };
const row = (day: string, car: string, featured: FeaturedRow["featured"], over: Partial<FeaturedRow> = {}): FeaturedRow => ({
  cars: [car],
  accessories: [],
  at: at(day),
  featured,
  ...over,
});

describe("BF80 earlier-car week (ADM-11 mirror of the game rules)", () => {
  it("lists only cars of normal drops that opened before", () => {
    const f = row("2027-01-14", "CAR-002", "car_of_week");
    assert.deepEqual(earlierCars([D1, D2, f], at("2027-01-21")).sort(), ["CAR-002", "CAR-003", "CAR-004", "CAR-005"]);
    assert.deepEqual(earlierCars([D1, D2], at("2027-01-07")).sort(), ["CAR-002", "CAR-003", "CAR-004"]);
    assert.deepEqual(earlierCars([D1, D2], "not a date"), []);
  });

  it("the launch is the first normal drop, whatever the order", () => {
    assert.equal(launchOf([D2, D1, row("2026-12-01", "CAR-002", "redrop")])?.at, D1.at);
    assert.equal(launchOf([]), null);
  });

  it("a normal drop has no earlier-car issues", () => {
    assert.deepEqual(featuredIssues({ ...D2, featured: null }, [D1]), []);
  });

  it("Car of the week: a Drop 01 car in the launch month passes", () => {
    for (const car of ["CAR-002", "CAR-003", "CAR-004"]) {
      assert.deepEqual(featuredIssues(row("2027-01-21", car, "car_of_week"), [D1, D2]), []);
    }
  });

  it("Legendary case: a late 7 Jan CAR-005 runs CAR-003 as Car of the week; the hint lists it", () => {
    assert.deepEqual(featuredIssues(row("2027-01-07", "CAR-003", "car_of_week"), [D1]), []);
    assert.ok(CAR_OF_WEEK_PAIRS.includes("Legendary → CAR-003"));
    assert.ok(FEATURED_COPY.car_of_week.includes("7 Jan Stallion Gold (Legendary)"));
  });

  it("one car, no accessories, must be in an earlier drop", () => {
    const two = featuredIssues(row("2027-01-21", "CAR-002", "car_of_week", { cars: ["CAR-002", "CAR-004"] }), [D1, D2]);
    assert.ok(two.some((t) => /exactly one car/.test(t)));
    const acc = featuredIssues(row("2027-01-21", "CAR-002", "car_of_week", { accessories: ["RIM-001"] }), [D1, D2]);
    assert.ok(acc.some((t) => /no accessories/.test(t)));
    const fresh = featuredIssues(row("2027-02-04", "CAR-014", "redrop"), [D1, D2]);
    assert.ok(fresh.some((t) => /CAR-014 must be in an earlier drop/.test(t)));
  });

  it("Car of the week: only the launch month and only a Drop 01 car", () => {
    assert.ok(featuredIssues(row("2027-02-04", "CAR-002", "car_of_week"), [D1, D2]).some((t) => /launch month/.test(t)));
    assert.ok(featuredIssues(row("2027-01-21", "CAR-005", "car_of_week"), [D1, D2]).some((t) => /not a Drop 01 car/.test(t)));
  });

  it("Re-Drop kind: only after the launch month, any earlier car", () => {
    for (const car of ["CAR-005", "CAR-002"]) assert.deepEqual(featuredIssues(row("2027-02-04", car, "redrop"), [D1, D2]), []);
    assert.ok(featuredIssues(row("2027-01-21", "CAR-005", "redrop"), [D1, D2]).some((t) => /only after the launch month/.test(t)));
  });

  it("the launch month comes from the first drop, not a fixed month", () => {
    const m1: FeaturedRow = { cars: ["CAR-001"], accessories: [], at: at("2027-03-04") };
    assert.deepEqual(featuredIssues(row("2027-03-25", "CAR-001", "car_of_week"), [m1]), []);
    assert.deepEqual(featuredIssues(row("2027-04-08", "CAR-001", "redrop"), [m1]), []);
  });

  it("the switch shows the label and the push text of each case", () => {
    const c = featuredPreview("car_of_week", "Sandstorm", "Sandstorm");
    assert.deepEqual([c.label, c.variant, c.pushTitle, c.pushBody, c.button], [
      "Car of the week", "C", "Sandstorm is Car of the week", "See it in the Showroom tonight.", "See the Car",
    ]);
    const d = featuredPreview("redrop", "Dune Run", "Dune Runner");
    assert.deepEqual([d.label, d.variant, d.pushTitle, d.pushBody, d.button], [
      "RE-DROP · Dune Run", "D", "Dune Runner is back", "Tonight's Re-Drop is in the Showroom.", "See the Car",
    ]);
  });
});

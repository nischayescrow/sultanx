import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { specViewOf, variantNames } from "./draft-spec.ts";

/** A stored spec; only its shape matters here. */
type Spec = { hypothesis: { if: string; then: string; because: string }; updated_at: string | null };
type Gov = Parameters<typeof specViewOf<Spec>>[0] & object;

const SPEC: Spec = {
  hypothesis: { if: "the banner is shorter", then: "taps rise", because: "less to read" },
  updated_at: "2026-12-17T10:00:00.000Z",
};

const LIVE = {
  exp_id: "EX-003",
  spec: SPEC,
  spec_gaps: ["decision rule"],
  variants: [{ id: "A", name: "Current", notes: "today" }],
};

const list = (over: Partial<Gov> = {}): Gov => ({
  experiments: [LIVE],
  unregistered_specs: [
    {
      exp_id: "EX-001",
      spec: SPEC,
      spec_gaps: [],
      variants: [
        { id: "A", name: "Control", notes: "" },
        { id: "B", name: "Short", notes: "new copy" },
      ],
    },
  ],
  ...over,
});

describe("specViewOf (draft-only tests)", () => {
  it("a test in the live registry comes from its governance row", () => {
    const v = specViewOf(list(), "EX-003");
    assert.equal(v?.live, true);
    assert.equal(v?.spec, SPEC);
    assert.deepEqual(v?.gaps, ["decision rule"]);
    assert.deepEqual(variantNames(v), { A: { name: "Current", notes: "today" } });
  });

  it("a test that is only in a draft keeps its saved spec and variant names", () => {
    const v = specViewOf(list(), "EX-001");
    assert.equal(v?.live, false);
    assert.equal(v?.spec?.hypothesis.if, "the banner is shorter");
    assert.deepEqual(variantNames(v), {
      A: { name: "Control", notes: "" },
      B: { name: "Short", notes: "new copy" },
    });
    assert.deepEqual(v?.gaps, []);
  });

  it("an older game server without variants / spec_gaps still shows the spec", () => {
    const v = specViewOf(
      list({ unregistered_specs: [{ exp_id: "EX-001", spec: SPEC }] }),
      "EX-001",
    );
    assert.equal(v?.spec, SPEC);
    assert.deepEqual(v?.variants, []);
    assert.deepEqual(v?.gaps, []);
  });

  it("the live row wins when a test is in both lists", () => {
    const v = specViewOf(list({ unregistered_specs: [{ exp_id: "EX-003", spec: null }] }), "EX-003");
    assert.equal(v?.live, true);
    assert.equal(v?.spec, SPEC);
  });

  it("nothing stored, or not loaded yet: null, and no variant names", () => {
    assert.equal(specViewOf(list(), "EX-099"), null);
    assert.equal(specViewOf(null, "EX-001"), null);
    assert.deepEqual(variantNames(null), {});
  });
});

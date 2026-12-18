import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { HELP_LINK_LABEL, linkKindOf, urlBox, withLinkKind } from "./help-centre.logic.ts";
import type { HelpArticle } from "./game-config.type.ts";

const article = (over: Partial<HelpArticle> = {}): HelpArticle => ({
  id: "store_refunds",
  title: { en: "Refunds from the store", ar: null },
  body: null,
  steps: [],
  ...over,
});

describe("help centre link type (BF85)", () => {
  it("names the three types as the GDD does", () => {
    assert.equal(HELP_LINK_LABEL.store_support, "Contact the store");
    assert.equal(HELP_LINK_LABEL.manage_subscriptions, "Manage subscriptions");
    assert.equal(HELP_LINK_LABEL.none, "No link");
  });

  it("a value saved before BF85 reads store_links true as Contact the store", () => {
    assert.equal(linkKindOf(article({ store_links: true })), "store_support");
    assert.equal(linkKindOf(article({ store_links: false })), "none");
    assert.equal(linkKindOf(article()), "none");
  });

  it("link_kind wins over a stale store_links", () => {
    assert.equal(linkKindOf(article({ link_kind: "manage_subscriptions", store_links: true })), "manage_subscriptions");
  });

  it("changing the type keeps the store_links mirror true only for Contact the store", () => {
    const a = withLinkKind(article(), "store_support");
    assert.deepEqual([a.link_kind, a.store_links], ["store_support", true]);
    const b = withLinkKind(a, "manage_subscriptions");
    assert.deepEqual([b.link_kind, b.store_links], ["manage_subscriptions", false]);
    const c = withLinkKind(b, "none");
    assert.deepEqual([c.link_kind, c.store_links], ["none", false]);
    assert.equal(a.id, "store_refunds");
  });
});

describe("help centre URL box", () => {
  it("empty means not set", () => {
    assert.deepEqual(urlBox("  "), { value: null, error: null });
  });

  it("takes an https address and trims it", () => {
    assert.deepEqual(urlBox(" https://support.google.com/googleplay "), {
      value: "https://support.google.com/googleplay",
      error: null,
    });
  });

  it("refuses text that is not an address, http and over 300 characters", () => {
    assert.equal(urlBox("support").error, "Not a valid address");
    assert.equal(urlBox("http://example.com").error, "Use an https:// address");
    assert.equal(urlBox("https://example.com/" + "a".repeat(300)).error, "At most 300 characters");
  });
});

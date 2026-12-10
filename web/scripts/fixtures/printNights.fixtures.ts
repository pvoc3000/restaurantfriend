// lib/printNights — what a print covers, and when a night's tray guides are
// stale (Mark, 2026-12-10).
//
// Modelled on DF02's Thu Dec 10: a plan schedule and SO-10261 printed whole at
// 5:04 PM, then SO-10305 scheduled at 7:51 PM. The guides on the wall did not
// have its 26 donuts and nothing said so.

import { eq, ok, no, test } from "./harness";
import {
  guideNights,
  printStamps,
  scheduleName,
  selectionNights,
  staleGuides,
  type NightSchedule,
} from "../../src/lib/printNights";

const PRINTED = "2026-12-10T01:04:34.5+00:00"; // 5:04 PM Pacific, a trimmed fraction
const s = (id: string, extra: Partial<NightSchedule> = {}): NightSchedule => ({
  id,
  date: "2026-12-10",
  kitchenId: "k2",
  kitchenCode: "DF02",
  source: "special_order",
  title: `#${id}`,
  sellsCode: "DF02",
  guidesPrintedAt: PRINTED,
  guidesPrintedBy: "Karina",
  linesChangedAt: "2026-12-09T20:00:00+00:00",
  ...extra,
});

const plan = s("plan", { source: "plan", title: null });
const knotted = s("SO-10261");
const late = s("SO-10305", { guidesPrintedAt: null, guidesPrintedBy: null, linesChangedAt: "2026-12-10T03:51:08.566+00:00" });
const df01 = s("df01plan", { kitchenId: "k1", kitchenCode: "DF01", source: "plan", title: null, sellsCode: "DF01" });

test("a night printed whole and untouched since is not stale", () => {
  eq(staleGuides([plan, knotted]), null);
});

test("a night whose guides never printed is never stale", () => {
  eq(staleGuides([plan, knotted, late].map((x) => ({ ...x, guidesPrintedAt: null }))), null);
});

test("a late order makes the night stale, named as ADDED", () => {
  const stale = staleGuides([plan, knotted, late]);
  ok(stale, "stale");
  eq(stale!.printedAt, PRINTED);
  eq(stale!.printedBy, "Karina");
  eq(stale!.changed.map((c) => [c.schedule.id, c.added]), [["SO-10305", true]]);
});

test("a par edit after printing is CHANGED, not added", () => {
  const edited = { ...plan, linesChangedAt: "2026-12-10T02:00:00+00:00" };
  eq(staleGuides([edited, knotted])!.changed.map((c) => [c.schedule.id, c.added]), [["plan", false]]);
});

test("instants, not strings: .5 is later than .499999 though it sorts first as text", () => {
  const justBefore = { ...plan, linesChangedAt: "2026-12-10T01:04:34.499999+00:00" };
  eq(staleGuides([justBefore, knotted]), null, "changed before the print");
  const justAfter = { ...plan, linesChangedAt: "2026-12-10T01:04:34.51+00:00" };
  ok(staleGuides([justAfter, knotted]), "changed after the print");
});

test("reprinting the whole night clears it", () => {
  const again = "2026-12-10T04:00:00+00:00";
  eq(staleGuides([plan, knotted, late].map((x) => ({ ...x, guidesPrintedAt: again }))), null);
});

test("one schedule of three is a partial night, and says what it lacks", () => {
  const [night] = selectionNights([plan, knotted, late, df01], ["SO-10305"]);
  no(night.complete, "complete");
  eq(night.missing.map((x) => x.id), ["plan", "SO-10261"]);
  ok(night.stale, "stale");
});

test("all three is complete; the other kitchen's night is not touched", () => {
  const nights = selectionNights([plan, knotted, late, df01], ["plan", "SO-10261", "SO-10305"]);
  eq(nights.map((n) => [n.kitchenCode, n.complete]), [["DF02", true]]);
});

test("a mixed selection: DF02 complete, DF01 partial", () => {
  const df01so = s("SO-10303", { kitchenId: "k1", kitchenCode: "DF01", sellsCode: "DF01" });
  const nights = selectionNights(
    [plan, knotted, late, df01, df01so],
    ["plan", "SO-10261", "SO-10305", "SO-10303"]
  );
  eq(nights.map((n) => [n.kitchenCode, n.complete]), [["DF01", false], ["DF02", true]]);
});

test("guide nights: complete ones, and partial ones whose guides are stale", () => {
  const all = [plan, knotted, late];
  eq(guideNights(selectionNights(all, ["SO-10305"])).map((n) => n.kitchenCode), ["DF02"], "stale partial");
  const fresh = all.map((x) => ({ ...x, guidesPrintedAt: null }));
  eq(guideNights(selectionNights(fresh, ["SO-10305"])), [], "partial, never printed");
  eq(guideNights(selectionNights(fresh, ["plan", "SO-10261", "SO-10305"])).length, 1, "complete");
});

test("stamps: premade alone stamps only the selection; guides stamp the whole night", () => {
  const all = [plan, knotted, late];
  const whole = guideNights(selectionNights(all, ["plan", "SO-10261", "SO-10305"]));
  const fresh = all.map((x) => ({ ...x, guidesPrintedAt: null }));
  eq(printStamps(["SO-10305"], guideNights(selectionNights(fresh, ["SO-10305"])), { premade: true, guides: true }), {
    printed: ["SO-10305"],
    guides: [],
  }, "a partial night that is not stale prints no guides, so stamps none");
  eq(printStamps(["SO-10305"], guideNights(selectionNights(all, ["SO-10305"])), { premade: true, guides: true }), {
    printed: ["SO-10305", "plan", "SO-10261"],
    guides: ["plan", "SO-10261", "SO-10305"],
  }, "a late order's print that reprints the stale guides stamps the whole night");
  eq(printStamps(["plan", "SO-10261", "SO-10305"], whole, { premade: false, guides: true }), {
    printed: ["plan", "SO-10261", "SO-10305"],
    guides: ["plan", "SO-10261", "SO-10305"],
  });
  eq(printStamps(["plan", "SO-10261", "SO-10305"], whole, { premade: false, guides: false }), {
    printed: [],
    guides: [],
  }, "kitchen sheets only stamp no schedule");
});

test("names: an order by its title without the hash, a plan by its shop", () => {
  eq(scheduleName(late), "SO-10305");
  eq(scheduleName({ source: "special_order", title: "#SO-10305 · Food Tours", sellsCode: "DF02" }), "SO-10305 · Food Tours");
  eq(scheduleName(plan), "the DF02 plan schedule");
});

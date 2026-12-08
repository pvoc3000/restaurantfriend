"use client";

import { Fragment, type ReactNode } from "react";
import { STALE_ORDER, STALE_LABEL, type StaleBucket } from "@/lib/lastOrdered";
import { TextInput } from "@/components/ui/TextInput";
import { SearchGlyph } from "@/components/ui/SearchGlyph";
import { PickList } from "@/components/ui/PickList";
import { ControlField } from "@/components/ui/ControlField";
import { PAUSED } from "@/components/ui/FilterMenus";
import { FilterToggle } from "@/components/ui/FilterToggle";

export type ActiveFilter = "active" | "inactive" | "all";
export type StaleFilter = StaleBucket | "any";

export const ACTIVE_TABS: { key: ActiveFilter; label: string }[] = [
  { key: "active", label: "Active" },
  { key: "inactive", label: "Inactive" },
  { key: "all", label: "All" },
];

/**
 * Whether the filters a `ListFilters` row carries are all at their widest — the
 * toggle's `idle`. Pass only the filters the row shows. The caller asks too, to
 * know whether "off" means anything (`off = filtersOff && !idle`).
 */
export function listFiltersIdle({
  category,
  active,
  stale,
}: {
  category?: string;
  active?: ActiveFilter;
  stale?: StaleFilter;
}): boolean {
  return !category && (active ?? "all") === "all" && (stale ?? "any") === "any";
}

/**
 * The catalog filter bar — search, category, active state, last-ordered age.
 * Rendered identically wherever it appears so the controls mean the same thing
 * everywhere it is used. Each filter is optional; pass only the ones a screen
 * actually has data for.
 *
 * ONE CAPTIONED ROW OF PICKLISTS (Mark, 2026-09-14), replacing a row of typing
 * controls over a row of two TabPickers: Show and Last ordered sit to the right
 * of Category. A collapsed picker needs its caption — its face shows a value,
 * not what it filters — and `items-end` levels the uncaptioned search box with
 * the fields.
 *
 * THE FILTER TOGGLE (`ui/FilterToggle`) sits between the search and the first
 * filter: the search always refines, and the toggle sets every filter here
 * aside. The caller owns `filtersOff` and skips the filters while it is set
 * (and not idle); this row dims them, and picking any value switches them back
 * on.
 */
export function ListFilters({
  term,
  onTerm,
  placeholder = "Search…",
  filtersOff,
  onFiltersOff,
  categories,
  category,
  onCategory,
  active,
  onActive,
  stale,
  onStale,
  staleCounts,
  totalCount,
}: {
  term: string;
  onTerm: (value: string) => void;
  placeholder?: string;
  /** The toggle is off: the filters keep their values and stop filtering. */
  filtersOff: boolean;
  onFiltersOff: (off: boolean) => void;
  categories?: string[];
  category?: string;
  onCategory?: (value: string) => void;
  active?: ActiveFilter;
  onActive?: (value: ActiveFilter) => void;
  stale?: StaleFilter;
  onStale?: (value: StaleFilter) => void;
  staleCounts?: Record<string, number>;
  totalCount?: number;
}) {
  const showCategory = !!(categories && onCategory);
  const showActive = !!(active && onActive);
  const showStale = !!(stale && onStale);
  const idle = listFiltersIdle({
    category: showCategory ? category : undefined,
    active: showActive ? active : undefined,
    stale: showStale ? stale : undefined,
  });
  const off = filtersOff && !idle;
  const dim = off ? PAUSED : undefined;

  const filters: { key: string; node: ReactNode }[] = [];
  if (showCategory) {
    filters.push({
      key: "category",
      node: (
        <div className={dim}>
          <ControlField label="Category">
            <PickList
              variant="field"
              ariaLabel="Category"
              value={category ?? ""}
              repick
              onPick={(v) => {
                onFiltersOff(false);
                onCategory!(v);
              }}
              options={[
                { value: "", label: "All categories" },
                ...categories!.map((c) => ({ value: c, label: c })),
              ]}
              className="w-56"
            />
          </ControlField>
        </div>
      ),
    });
  }
  if (showActive) {
    filters.push({
      key: "active",
      node: (
        <div className={dim}>
          <ControlField label="Show">
            <PickList
              variant="field"
              fit
              ariaLabel="Active state"
              value={active!}
              repick
              onPick={(v) => {
                onFiltersOff(false);
                onActive!(v as ActiveFilter);
              }}
              options={ACTIVE_TABS.map((t) => ({ value: t.key, label: t.label }))}
            />
          </ControlField>
        </div>
      ),
    });
  }
  if (showStale) {
    filters.push({
      key: "stale",
      node: (
        <div className={dim}>
          <ControlField label="Last ordered">
            <PickList
              variant="field"
              fit
              ariaLabel="Last ordered"
              value={stale!}
              repick
              onPick={(v) => {
                onFiltersOff(false);
                onStale!(v as StaleFilter);
              }}
              options={(["any", ...STALE_ORDER] as StaleFilter[]).map((t) => ({
                value: t,
                label: t === "any" ? "Any age" : STALE_LABEL[t],
                hint: String(t === "any" ? totalCount ?? 0 : staleCounts?.[t] ?? 0),
              }))}
            />
          </ControlField>
        </div>
      ),
    });
  }
  const [first, ...rest] = filters;

  return (
    <div className="flex min-w-0 flex-wrap items-end gap-3">
      <TextInput
        value={term}
        onValueChange={onTerm}
        aria-label={placeholder}
        clearLabel="Clear the search"
        search
        icon={<SearchGlyph />}
      />

      {/* The filter toggle, flush against the search box and the first
          filter (`-ml-3` takes back the row's gap). */}
      {first && (
        <div className="-ml-3 flex items-end">
          <FilterToggle
            on={!filtersOff}
            idle={idle}
            onToggle={() => onFiltersOff(!filtersOff)}
          />
          {first.node}
        </div>
      )}

      {rest.map((f) => (
        <Fragment key={f.key}>{f.node}</Fragment>
      ))}
    </div>
  );
}

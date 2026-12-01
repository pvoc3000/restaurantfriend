"use client";

import { createContext, useContext, useState } from "react";

import { TextInput } from "@/components/ui/TextInput";
import { SearchGlyph } from "@/components/ui/SearchGlyph";

/**
 * THE PLAN'S SEARCH, shared between where it is TYPED and where it is APPLIED
 * (Mark, 2026-12-01). The box sits in the record's field block beside Sells at
 * and Ends, which the server page renders; the trays it filters are
 * `PlanMatrix`'s. A context lets a server-rendered block hold a client field
 * without the whole title block moving into the client.
 */
const PlanSearchContext = createContext<{
  search: string;
  setSearch: (next: string) => void;
}>({ search: "", setSearch: () => {} });

export function PlanSearchProvider({
  initialSearch,
  children,
}: {
  /** `?q=` as the page opened, so a found set survives a reload. */
  initialSearch: string;
  children: React.ReactNode;
}) {
  const [search, setSearchState] = useState(initialSearch);

  // View state in the URL (conventions), written with `replaceState` so a
  // keystroke does not re-run the server page. Keeps every other param — the
  // breadcrumb trail and review mode ride there too.
  function setSearch(next: string) {
    setSearchState(next);
    const url = new URL(window.location.href);
    if (next.trim()) url.searchParams.set("q", next);
    else url.searchParams.delete("q");
    window.history.replaceState(null, "", `${url.pathname}${url.search}`);
  }

  return (
    <PlanSearchContext.Provider value={{ search, setSearch }}>
      {children}
    </PlanSearchContext.Provider>
  );
}

export function usePlanSearch() {
  return useContext(PlanSearchContext);
}

/** The Find box itself — the app's search box, filling its grid track. */
export function PlanSearchField() {
  const { search, setSearch } = usePlanSearch();
  return (
    <TextInput
      value={search}
      onValueChange={setSearch}
      fullWidth
      search
      aria-label="Find an item on this plan"
      clearLabel="Clear the search"
      icon={<SearchGlyph />}
    />
  );
}

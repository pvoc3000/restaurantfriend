"use client";

import { useMemo, useState } from "react";
import { PageHeading } from "@/components/ui/PageHeading";
import Link from "next/link";
import { DataTable, type DataColumn } from "@/components/catalog/DataTable";
import { FilterMenus } from "@/components/ui/FilterMenus";
import { TextInput } from "@/components/ui/TextInput";
import { SearchGlyph } from "@/components/ui/SearchGlyph";
import { SEARCH_PEN } from "@/components/ui/fieldMetrics";
import { NewCustomer } from "@/components/specialOrders/NewCustomer";
import { usePublishRecordSet } from "@/lib/recordSet";
import { withFrom } from "@/lib/breadcrumbs";
import {
  applyListFilters,
  appliedFilterValues,
  filterHref,
  parseFilterSearch,
  parseFilterValues,
  parseListSort,
  urlFilterParams,
  type FilterDimension,
  type FilterValues,
  type ListSort,
  type RawSearchParams,
} from "@/lib/filterMenus";
import { sortRows } from "@/lib/tableSort";
import { customerLabel, money } from "@/lib/specialOrders";

export type CustomerRow = {
  id: string;
  first_name: string | null;
  last_name: string | null;
  company: string | null;
  phone: string | null;
  email: string | null;
  city: string | null;
  /** Derived on the server — never a column. */
  orderCount: number;
  lastOrder: string | null;
  /** What they owe, in 144's three parts (`customer_balances`). */
  invoiced: number;
  notInvoiced: number;
  credit: number;
};

const PATH = "/customers";

const SORT_KEYS = ["name", "company", "phone", "email", "city", "orders", "last", "invoiced", "uninvoiced", "credit"] as const;

/**
 * The customer book.
 *
 * FileMaker kept `Num_Orders_c`, `Spent_Total_c` and `BalanceDue_c` as calc
 * fields on the customer, and every one of them is DERIVED here instead
 * (decision 6's rule reaching the other table): a stored count goes wrong the
 * first time an order is deleted, and this list is where anybody would notice
 * last.
 *
 * THE THREE MENUS ARE ABOUT THE RELATIONSHIP, not about the fields. "Who owes
 * us money", "who is a wholesale account", "who we have never sold anything
 * to" are the questions this screen is opened with; a menu over `city` would
 * be a menu over a column.
 */
export function CustomersList({
  rows,
  initialFilters,
  initialSearch = "",
  canWrite,
  orgId,
}: {
  rows: CustomerRow[];
  initialFilters?: RawSearchParams;
  initialSearch?: string;
  canWrite: boolean;
  orgId: string;
}) {
  const dimensions = useMemo<FilterDimension<CustomerRow>[]>(
    () => [
      {
        key: "owing",
        label: "Balance",
        options: [
          { value: "owing", label: "Owes Money" },
          { value: "clear", label: "Settled" },
        ],
        matches: (r, v) => (v === "owing" ? r.invoiced + r.notInvoiced > 0 : r.invoiced + r.notInvoiced <= 0),
      },
      {
        key: "company",
        label: "Kind",
        options: [
          { value: "company", label: "Company" },
          { value: "person", label: "Person" },
        ],
        matches: (r, v) => (v === "company" ? Boolean(r.company) : !r.company),
      },
      {
        key: "activity",
        label: "Orders",
        options: [
          { value: "any", label: "Has Ordered" },
          { value: "none", label: "Never Ordered" },
        ],
        matches: (r, v) => (v === "any" ? r.orderCount > 0 : r.orderCount === 0),
      },
    ],
    []
  );

  const [search, setSearch] = useState(() => {
    const live = urlFilterParams(PATH);
    return live ? parseFilterSearch(live) : initialSearch;
  });
  const [filters, setFilters] = useState<FilterValues>(() =>
    parseFilterValues(dimensions, urlFilterParams(PATH) ?? initialFilters ?? {})
  );
  const [sort, setSort] = useState<ListSort | null>(() =>
    parseListSort(urlFilterParams(PATH) ?? initialFilters ?? {}, SORT_KEYS)
  );

  function writeUrl(f: FilterValues, q: string, s: ListSort | null) {
    window.history.replaceState(null, "", filterHref(PATH, dimensions, f, q, s));
  }
  const changeFilters = (next: FilterValues) => { setFilters(next); writeUrl(next, search, sort); };
  const changeSearch = (next: string) => { setSearch(next); writeUrl(filters, next, sort); };
  const changeSort = (next: ListSort) => { setSort(next); writeUrl(filters, search, next); };

  const searched = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) =>
      [r.first_name, r.last_name, r.company, r.email, r.phone, r.city].some((v) =>
        (v ?? "").toLowerCase().includes(q)
      )
    );
  }, [rows, search]);

  // The search REFINES the menus; the bar's filter toggle sets them aside —
  // `appliedFilterValues`.
  const applied = useMemo(
    () => appliedFilterValues(dimensions, filters),
    [dimensions, filters]
  );
  const visible = useMemo(
    () => applyListFilters(searched, dimensions, applied),
    [searched, dimensions, applied]
  );

  const listHref = filterHref(PATH, dimensions, filters, search, sort);
  const detailHref = (id: string) =>
    withFrom(`/customers/${id}`, { href: listHref, label: "Customers" });

  const columns: DataColumn<CustomerRow>[] = [
    {
      key: "name",
      label: "Name",
      width: 240,
      pinned: true,
      wrap: true,
      sortValue: (r) => `${r.last_name ?? ""} ${r.first_name ?? ""}`.trim().toLowerCase(),
      sortTiebreaks: [(r) => r.company ?? ""],
      render: (r) => (
        <Link href={detailHref(r.id)} className="font-medium hover:underline">
          {customerLabel(r)}
        </Link>
      ),
    },
    {
      key: "phone",
      label: "Phone",
      width: 150,
      sortValue: (r) => r.phone ?? "",
      sortTiebreaks: [(r) => r.last_name ?? ""],
      render: (r) => <span className="text-muted">{r.phone ?? "—"}</span>,
    },
    {
      key: "email",
      label: "Email",
      width: 260,
      wrap: true,
      sortValue: (r) => r.email ?? "",
      sortTiebreaks: [(r) => r.last_name ?? ""],
      render: (r) => <span className="text-muted">{r.email ?? "—"}</span>,
    },
    {
      key: "city",
      label: "City",
      width: 140,
      hideWhenCompact: true,
      sortValue: (r) => r.city ?? "",
      sortTiebreaks: [(r) => r.last_name ?? ""],
      render: (r) => <span className="text-muted">{r.city ?? "—"}</span>,
    },
    {
      key: "orders",
      label: "Orders",
      width: 90,
      align: "right",
      sortValue: (r) => r.orderCount,
      sortTiebreaks: [(r) => r.last_name ?? ""],
      render: (r) => <span className="tabular-nums text-muted">{r.orderCount}</span>,
    },
    {
      key: "last",
      label: "Last order",
      width: 130,
      sortValue: (r) => r.lastOrder ?? "",
      sortTiebreaks: [(r) => r.last_name ?? ""],
      render: (r) => <span className="tabular-nums text-muted">{r.lastOrder ?? "—"}</span>,
    },
    {
      key: "invoiced",
      label: "Invoiced",
      width: 110,
      align: "right",
      sortValue: (r) => r.invoiced,
      sortTiebreaks: [(r) => r.last_name ?? ""],
      render: (r) => owedCell(r.invoiced),
    },
    {
      key: "uninvoiced",
      label: "Not Invoiced",
      width: 110,
      align: "right",
      sortValue: (r) => r.notInvoiced,
      sortTiebreaks: [(r) => r.last_name ?? ""],
      render: (r) => owedCell(r.notInvoiced),
    },
    {
      key: "credit",
      label: "Credit",
      width: 100,
      align: "right",
      sortValue: (r) => r.credit,
      sortTiebreaks: [(r) => r.last_name ?? ""],
      render: (r) =>
        r.credit > 0 ? (
          <span className="tabular-nums">{money(r.credit)}</span>
        ) : (
          <span className="text-faint">—</span>
        ),
    },
  ];

  const sorted = sortRows(visible, columns, sort);
  usePublishRecordSet(PATH, sorted.map((r) => ({ id: r.id, href: detailHref(r.id) })));

  return (
    <div className="space-y-4">
      {/* This screen had no title at all, the same gap `/special-orders` had
          (Mark, 2026-09-03). Org-wide: decision 8 makes a customer the ORG's. */}
      <PageHeading
        title="Customers"
        visible={visible.length}
        total={rows.length}
        noun="customers"
        // The create command rides in the TITLE row (Mark, 2026-09-10), where it
        // had been the filter bar's `rowAction`.
        action={canWrite ? <NewCustomer orgId={orgId} roster={rows} /> : null}
      />

      <FilterMenus
        rows={searched}
        total={rows.length}
        noun="customers"
        dimensions={dimensions}
        values={filters}
        onChange={changeFilters}
        // `PageHeading` states the count now — see `showCount`.
        showCount={false}
        leading={
          <div className={`${SEARCH_PEN} space-y-1.5`}>
            <span className="block text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">
              Search
            </span>
            <TextInput
              value={search}
              onValueChange={changeSearch}
              fullWidth
              // `search` for the sunken dress (Mark, 2026-09-13).
              search
              aria-label="Search customers"
              clearLabel="Clear the search"
              icon={<SearchGlyph />}
            />
          </div>
        }
      />

    <DataTable
      rows={sorted}
      sort={sort}
      onSortChange={changeSort}
      defaultSort={{ key: "name", dir: "asc" }}
      columns={columns}
      rowKey={(r) => r.id}
      storageKey="customers.v1"
      compactBelow={1280}
      columnChooser
      empty={<p className="text-sm text-muted">No customers match these filters.</p>}
    />
    </div>
  );
}

function owedCell(value: number) {
  return value > 0 ? (
    <span className="tabular-nums text-accent">{money(value)}</span>
  ) : (
    <span className="text-faint">—</span>
  );
}

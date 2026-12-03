import { describe, expect, it } from "vitest";
import {
  activeListSort,
  AGING_STOCK_HREF,
  agingLabel,
  agingTooltip,
  DEFAULT_LIST_SORT,
  isOverYear,
  loadToStockHref,
  NO_ACCESS,
  parseListState,
  priceSourceLabel,
  printFilters,
  rangeProblem,
  startCaption,
  stateToSearch,
  toggleSort,
  toQuery,
  withFilters,
} from "@/features/aging-stock/model";

const params = (query: string) => new URLSearchParams(query);

describe("UT-AG-01 URL state (FE-AG-001)", () => {
  it("routes and texts", () => {
    expect(AGING_STOCK_HREF).toBe("/report/aging-stock");
    expect(NO_ACCESS).toBe("You don't have access to Aging Stock");
    expect(loadToStockHref("a/b")).toBe("/inventory/load-to-stock/a%2Fb");
  });

  it("parses every filter and round-trips; defaults stay out of the URL", () => {
    const state = parseListState(params("q=ruby&location=Vault&from=2026-01-01&to=2026-02-01&sort=amount&dir=desc&page=3&size=50"));
    expect(state).toEqual({ q: "ruby", location: "Vault", from: "2026-01-01", to: "2026-02-01", sort: "amount", dir: "desc", page: 3, pageSize: 50 });
    expect(stateToSearch(state)).toBe("q=ruby&location=Vault&from=2026-01-01&to=2026-02-01&sort=amount&dir=desc&page=3&size=50");
    expect(stateToSearch(parseListState(params("")))).toBe("");
  });

  it("unknown or malformed values fall back", () => {
    const state = parseListState(params("sort=balance;drop&from=01/02/2026&page=999&size=7"));
    expect(state.sort).toBeNull();
    expect(state.from).toBe("");
    expect(state.page).toBe(1);
    expect(state.pageSize).toBe(25);
    expect(parseListState(params("sort=loadDate")).sort).toBeNull();
  });

  it("default sort is Aging descending; a header flips or starts ascending; filters go back to page 1", () => {
    const state = parseListState(params("page=2"));
    expect(activeListSort(state)).toEqual(DEFAULT_LIST_SORT);
    expect(DEFAULT_LIST_SORT).toEqual({ key: "aging", dir: "desc" });
    expect(toggleSort(state, activeListSort(state), "aging")).toMatchObject({ sort: "aging", dir: "asc", page: 1 });
    expect(toggleSort(state, activeListSort(state), "stockId")).toMatchObject({ sort: "stockId", dir: "asc" });
    expect(withFilters(state, { q: "x" }).page).toBe(1);
  });

  it("query: default sort omitted; the Load date column sends aging with the direction reversed", () => {
    expect(toQuery(parseListState(params("")))).toEqual({ page: 1, pageSize: 25 });
    expect(toQuery(parseListState(params("sort=agingStart")))).toMatchObject({ sort: "aging", dir: "desc" });
    expect(toQuery(parseListState(params("sort=agingStart&dir=desc")))).toMatchObject({ sort: "aging", dir: "asc" });
    expect(toQuery(parseListState(params("sort=balancePcs&dir=desc")))).toMatchObject({ sort: "balancePcs", dir: "desc" });
  });

  it("a reversed range is a problem and is not sent", () => {
    expect(rangeProblem("2026-02-01", "2026-01-01")).toBe("The end date is before the start date.");
    const query = toQuery(parseListState(params("from=2026-02-01&to=2026-01-01")));
    expect(query.from).toBeUndefined();
    expect(query.to).toBeUndefined();
  });

  it("print filters name the Load date range", () => {
    expect(printFilters(parseListState(params("q=ruby&from=2026-01-01")))).toEqual(["Search: ruby", "Load date: 01/01/2026 – …"]);
  });
});

describe("UT-AG-02 aging display (FE-AG-003)", () => {
  it("only more than 365 days is red", () => {
    expect(isOverYear(0)).toBe(false);
    expect(isOverYear(365)).toBe(false);
    expect(isOverYear(366)).toBe(true);
  });

  it("accessible name and tooltip", () => {
    expect(agingLabel(1)).toBe("1 day");
    expect(agingLabel(30)).toBe("30 days");
    expect(agingLabel(1200)).toBe("1,200 days, over one year");
    expect(agingTooltip("2025-01-10")).toBe("Loaded 10/01/2025");
    expect(agingTooltip("")).toBeUndefined();
  });

  it("the Location change caption follows a restart only", () => {
    expect(startCaption("LOAD", false)).toBe("");
    expect(startCaption("TRANSFER", true)).toBe("Location change");
    expect(startCaption("MERGE_SPLIT", true)).toBe("Location change");
    expect(startCaption("TRANSFER", false)).toBe("Location change");
    expect(startCaption("", false)).toBe("");
  });
});

describe("UT-AG-03 price caption (FE-AG-004)", () => {
  it("source plus unit; no price leaves Stock Value's caption", () => {
    expect(priceSourceLabel("PRICE_LIST", "CT")).toBe("Price list /ct");
    expect(priceSourceLabel("LAST_SALE", "PCS")).toBe("Last sale /pc");
    expect(priceSourceLabel("LAST_SALE", null)).toBe("Last sale");
    expect(priceSourceLabel("NONE", "CT")).toBeNull();
    expect(priceSourceLabel("FUTURE", "CT")).toBeNull();
  });
});

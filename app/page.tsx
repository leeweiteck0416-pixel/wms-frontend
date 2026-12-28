"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";

interface Item {
  id: number;
  sku: string;
  name: string;
  qty: number;
  warehouse: string;
  version: number;
}

interface PageResponse<T> {
  items: T[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
}

type SortField = "sku" | "name" | "warehouse" | "qty" | "version";
type SortDir = "asc" | "desc";

const API = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8080";
const PAGE_SIZE = 10;

async function extractErrorMessage(res: Response, fallback: string): Promise<string> {
  const raw = await res.text();
  if (!raw) return fallback;
  try {
    const data = JSON.parse(raw) as { error?: string };
    if (typeof data.error === "string" && data.error.trim()) {
      return data.error.trim();
    }
    return fallback;
  } catch {
    return raw.trim() || fallback;
  }
}

export default function WmsPage() {
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  // Filters, pagination & sorting (backend-driven)
  const [filter, setFilter] = useState("");
  const [keyword, setKeyword] = useState("");
  const [page, setPage] = useState(0);
  const [totalElements, setTotalElements] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [sortField, setSortField] = useState<SortField | null>(null);
  const [sortDir, setSortDir] = useState<SortDir>("desc");

  // Create modal
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({ sku: "", name: "", qty: "0", warehouse: "WH-A" });
  const [busy, setBusy] = useState(false);

  // Stock adjustment modal
  const [target, setTarget] = useState<Item | null>(null);
  const [type, setType] = useState<"in" | "out">("in");
  const [amount, setAmount] = useState("1");

  // Delete confirmation modal
  const [deleteTarget, setDeleteTarget] = useState<Item | null>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 3000);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const reportError = useCallback((message: string) => {
    setToast(null);
    setError(message);
  }, []);

  // 1. GET /api/items
  const load = useCallback(
    async (opts?: {
      wh?: string;
      q?: string;
      pageNum?: number;
      field?: SortField | null;
      dir?: SortDir;
    }) => {
      const wh = (opts?.wh ?? filter).trim();
      const q = (opts?.q ?? keyword).trim();
      const pageNum = opts?.pageNum ?? page;
      const field = opts?.field !== undefined ? opts.field : sortField;
      const dir = opts?.dir ?? sortDir;

      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({
          page: String(pageNum),
          size: String(PAGE_SIZE),
          sort: field ? `${field},${dir}` : "updatedAt,desc",
        });
        if (wh) params.set("warehouse", wh);
        if (q) params.set("q", q);

        const res = await fetch(`${API}/api/items?${params.toString()}`, { cache: "no-store" });
        if (!res.ok) {
          throw new Error(await extractErrorMessage(res, `Failed to load items (${res.status})`));
        }

        const data = (await res.json()) as PageResponse<Item>;
        setItems(Array.isArray(data.items) ? data.items : []);
        setPage(data.page ?? pageNum);
        setTotalElements(data.totalElements ?? 0);
        setTotalPages(data.totalPages ?? 0);
      } catch (e) {
        reportError(e instanceof Error ? e.message : "Network error");
      } finally {
        setLoading(false);
      }
    },
    [filter, keyword, page, sortField, sortDir, reportError]
  );

  useEffect(() => {
    void load({ wh: "", q: "", pageNum: 0, field: null, dir: "desc" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSort = (field: SortField) => {
    let nextField: SortField | null = field;
    let nextDir: SortDir = "desc";

    if (sortField === field) {
      if (sortDir === "desc") {
        nextDir = "asc";
      } else {
        nextField = null;
        nextDir = "desc";
      }
    }

    setSortField(nextField);
    setSortDir(nextDir);
    setPage(0);
    void load({ pageNum: 0, field: nextField, dir: nextDir });
  };

  const handleClearSort = () => {
    if (sortField === null) return;
    setSortField(null);
    setSortDir("desc");
    setPage(0);
    void load({ pageNum: 0, field: null, dir: "desc" });
  };

  const renderSortIndicator = (field: SortField) => {
    if (sortField !== field) return <span className="ml-1 text-muted-foreground/50">↕</span>;
    return <span className="ml-1">{sortDir === "asc" ? "↑" : "↓"}</span>;
  };

  const handleSearch = () => {
    setPage(0);
    void load({ wh: filter, q: keyword, pageNum: 0 });
  };

  const handleReset = () => {
    setFilter("");
    setKeyword("");
    setPage(0);
    setSortField(null);
    setSortDir("desc");
    void load({ wh: "", q: "", pageNum: 0, field: null, dir: "desc" });
  };

  // 2. POST /api/items
  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const qtyNum = Number(form.qty);
    if (!Number.isFinite(qtyNum) || qtyNum < 0) {
      reportError("Initial quantity must be a number greater than or equal to 0");
      return;
    }

    const skuTrimmed = form.sku.trim();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`${API}/api/items`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sku: skuTrimmed,
          name: form.name.trim(),
          qty: Math.trunc(qtyNum),
          warehouse: form.warehouse.trim(),
        }),
      });
      if (!res.ok) {
        throw new Error(await extractErrorMessage(res, `Failed to create item (${res.status})`));
      }
      setForm({ sku: "", name: "", qty: "0", warehouse: "WH-A" });
      setCreateOpen(false);
      await load({ pageNum: 0 });
      showToast(`Created item ${skuTrimmed}`);
    } catch (e) {
      reportError(e instanceof Error ? e.message : "Failed to create item");
    } finally {
      setBusy(false);
    }
  };

  // 3. PATCH /api/items/{id}/qty
  const handleAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!target) return;
    const rawNum = Number(amount);
    const num = Math.trunc(rawNum);
    if (!Number.isFinite(rawNum) || !num || num <= 0) {
      reportError("Quantity must be a positive integer");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const delta = type === "in" ? num : -num;
      const res = await fetch(`${API}/api/items/${target.id}/qty`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ delta, version: target.version }),
      });
      if (!res.ok) {
        throw new Error(await extractErrorMessage(res, `Failed to adjust stock (${res.status})`));
      }
      const actionLabel = type === "in" ? `Inbound +${num}` : `Outbound -${num}`;
      const skuLabel = target.sku;
      const is200 = res.status === 200;
      setTarget(null);
      setAmount("1");
      await load({ pageNum: page });
      showToast(
        is200
          ? `${actionLabel} on ${skuLabel} succeeded`
          : `${actionLabel} on ${skuLabel} completed (${res.status})`
      );
    } catch (e) {
      reportError(e instanceof Error ? e.message : "Failed to adjust stock");
    } finally {
      setBusy(false);
    }
  };

  // 4. DELETE /api/items/{id}
  const handleDelete = async () => {
    if (!deleteTarget) return;
    const skuLabel = deleteTarget.sku;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`${API}/api/items/${deleteTarget.id}`, { method: "DELETE" });
      if (!res.ok) {
        throw new Error(await extractErrorMessage(res, `Failed to delete item (${res.status})`));
      }
      const nextPage = items.length === 1 && page > 0 ? page - 1 : page;
      setDeleteTarget(null);
      await load({ pageNum: nextPage });
      showToast(`Deleted item ${skuLabel}`);
    } catch (e) {
      reportError(e instanceof Error ? e.message : "Failed to delete item");
    } finally {
      setBusy(false);
    }
  };

  const currentQty = target ? Math.trunc(Number(target.qty)) || 0 : 0;
  const parsedAmount = Number(amount);
  const validAmount = Number.isFinite(parsedAmount) && Math.trunc(parsedAmount) > 0
    ? Math.trunc(parsedAmount)
    : 0;
  const previewQty = currentQty + (type === "in" ? validAmount : -validAmount);

  const rangeStart = totalElements === 0 ? 0 : page * PAGE_SIZE + 1;
  const rangeEnd = Math.min((page + 1) * PAGE_SIZE, totalElements);

  return (
    <main className="mx-auto min-h-screen w-full max-w-7xl space-y-5 p-6">
      {toast && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-50 rounded-md border border-emerald-600/40 bg-emerald-600 px-4 py-2.5 text-sm font-medium text-white shadow-lg"
        >
          {toast}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">WMS Inventory</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Note: Hosted on Render free tier — the backend may take ~1 minute to wake up. Please refresh in a few minutes if it doesn&apos;t load.
          </p>
        </div>
        <Button onClick={() => setCreateOpen(true)}>New Item</Button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Input
          className="max-w-xs"
          placeholder="Filter by warehouse (e.g. WH-A)"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              handleSearch();
            }
          }}
        />
        <Input
          className="max-w-xs"
          placeholder="Search SKU or name"
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              handleSearch();
            }
          }}
        />
        <Button variant="secondary" onClick={handleSearch}>Search</Button>
        <Button variant="outline" onClick={handleReset}>Reset</Button>
        {sortField !== null && (
          <Button variant="ghost" onClick={handleClearSort}>
            Clear sort
          </Button>
        )}
      </div>

      {error && (
        <div className="rounded-md border border-destructive/50 bg-destructive/10 px-4 py-2 text-sm text-destructive">
          {error}
        </div>
      )}

      <Card>
        <CardContent className="overflow-x-auto p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>
                  <button
                    type="button"
                    className="inline-flex items-center font-medium hover:text-foreground"
                    onClick={() => handleSort("sku")}
                  >
                    SKU{renderSortIndicator("sku")}
                  </button>
                </TableHead>
                <TableHead>
                  <button
                    type="button"
                    className="inline-flex items-center font-medium hover:text-foreground"
                    onClick={() => handleSort("name")}
                  >
                    Name{renderSortIndicator("name")}
                  </button>
                </TableHead>
                <TableHead>
                  <button
                    type="button"
                    className="inline-flex items-center font-medium hover:text-foreground"
                    onClick={() => handleSort("warehouse")}
                  >
                    Warehouse{renderSortIndicator("warehouse")}
                  </button>
                </TableHead>
                <TableHead className="text-right">
                  <button
                    type="button"
                    className="ml-auto inline-flex items-center font-medium hover:text-foreground"
                    onClick={() => handleSort("qty")}
                  >
                    Qty{renderSortIndicator("qty")}
                  </button>
                </TableHead>
                <TableHead className="text-center">
                  <button
                    type="button"
                    className="inline-flex items-center font-medium hover:text-foreground"
                    onClick={() => handleSort("version")}
                  >
                    Version{renderSortIndicator("version")}
                  </button>
                </TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                <TableRow>
                  <TableCell colSpan={6} className="h-24 text-center text-muted-foreground">
                    Loading...
                  </TableCell>
                </TableRow>
              ) : items.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="h-24 text-center text-muted-foreground">
                    No items found
                  </TableCell>
                </TableRow>
              ) : (
                items.map((item) => (
                  <TableRow key={item.id}>
                    <TableCell className="font-mono font-medium">{item.sku}</TableCell>
                    <TableCell>{item.name}</TableCell>
                    <TableCell><Badge variant="outline">{item.warehouse}</Badge></TableCell>
                    <TableCell className="text-right font-mono">{Math.trunc(Number(item.qty))}</TableCell>
                    <TableCell className="text-center text-xs text-muted-foreground">v{item.version}</TableCell>
                    <TableCell className="space-x-2 text-right">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => { setTarget(item); setType("in"); setAmount("1"); }}
                      >
                        Adjust
                      </Button>
                      <Button size="sm" variant="destructive" onClick={() => setDeleteTarget(item)}>
                        Delete
                      </Button>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* Pagination Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">
        <span>
          Showing {rangeStart}-{rangeEnd} of {totalElements} items
        </span>
        <div className="flex items-center gap-3">
          <Button
            size="sm"
            variant="outline"
            disabled={loading || page <= 0}
            onClick={() => {
              const prev = page - 1;
              setPage(prev);
              void load({ pageNum: prev });
            }}
          >
            Previous
          </Button>
          <span className="font-mono text-foreground">
            {totalPages > 0 ? `${page + 1} / ${totalPages}` : "0 / 0"}
          </span>
          <Button
            size="sm"
            variant="outline"
            disabled={loading || totalPages === 0 || page + 1 >= totalPages}
            onClick={() => {
              const next = page + 1;
              setPage(next);
              void load({ pageNum: next });
            }}
          >
            Next
          </Button>
        </div>
      </div>

      {/* Create Item Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-[400px]">
          <DialogHeader><DialogTitle>New Item</DialogTitle></DialogHeader>
          <form onSubmit={handleCreate} className="space-y-3 pt-2">
            <div className="space-y-1.5">
              <Label htmlFor="sku">SKU</Label>
              <Input
                id="sku"
                placeholder="e.g. SKU-001"
                required
                value={form.sku}
                onChange={(e) => setForm({ ...form, sku: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="name">Name</Label>
              <Input
                id="name"
                placeholder="e.g. Carton 40x30"
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="qty">Initial Qty</Label>
                <Input
                  id="qty"
                  type="number"
                  step={1}
                  min={0}
                  required
                  value={form.qty}
                  onChange={(e) => setForm({ ...form, qty: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="wh">Warehouse</Label>
                <Input
                  id="wh"
                  placeholder="e.g. WH-A"
                  required
                  value={form.warehouse}
                  onChange={(e) => setForm({ ...form, warehouse: e.target.value })}
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={busy}>{busy ? "Saving..." : "Save"}</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Adjust Stock Dialog */}
      <Dialog open={!!target} onOpenChange={(v) => !v && setTarget(null)}>
        <DialogContent className="sm:max-w-[400px]">
          <DialogHeader><DialogTitle>Adjust Stock: {target?.sku}</DialogTitle></DialogHeader>
          <form onSubmit={handleAdjust} className="space-y-3 pt-2">
            <div className="flex gap-2">
              <Button type="button" className="flex-1" variant={type === "in" ? "default" : "outline"} onClick={() => setType("in")}>
                Inbound (+)
              </Button>
              <Button type="button" className="flex-1" variant={type === "out" ? "default" : "outline"} onClick={() => setType("out")}>
                Outbound (-)
              </Button>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="amount">Quantity</Label>
              <Input
                id="amount"
                type="number"
                step={1}
                min={1}
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </div>
            {target && (
              <p className="text-sm text-muted-foreground">
                {currentQty} →{" "}
                <span className="font-mono font-semibold text-foreground">
                  {previewQty}
                </span>
              </p>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setTarget(null)}>Cancel</Button>
              <Button type="submit" disabled={busy}>{busy ? "Submitting..." : "Confirm"}</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <Dialog open={!!deleteTarget} onOpenChange={(v) => !v && setDeleteTarget(null)}>
        <DialogContent className="sm:max-w-[380px]">
          <DialogHeader><DialogTitle>Confirm Delete</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">
            Are you sure you want to delete{" "}
            <span className="font-mono font-medium text-foreground">{deleteTarget?.sku}</span>{" "}
            ({deleteTarget?.name})? This action cannot be undone.
          </p>
          <div className="flex justify-end gap-2 pt-3">
            <Button type="button" variant="outline" onClick={() => setDeleteTarget(null)}>Cancel</Button>
            <Button type="button" variant="destructive" disabled={busy} onClick={() => void handleDelete()}>
              {busy ? "Deleting..." : "Delete"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </main>
  );
}
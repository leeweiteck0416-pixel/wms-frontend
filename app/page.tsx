"use client";

import { useEffect, useState, useCallback } from "react";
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

const API = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8080";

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
  const [filter, setFilter] = useState("");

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

  const load = useCallback(async (wh = "") => {
    setLoading(true);
    setError(null);
    try {
      const q = wh.trim() ? `?warehouse=${encodeURIComponent(wh.trim())}` : "";
      const res = await fetch(`${API}/api/items${q}`, { cache: "no-store" });
      if (!res.ok) {
        throw new Error(await extractErrorMessage(res, `Failed to load items (${res.status})`));
      }
      setItems(await res.json());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Network error");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const qtyNum = Number(form.qty);
    if (!Number.isFinite(qtyNum) || qtyNum < 0) {
      setError("Initial quantity must be a number greater than or equal to 0");
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`${API}/api/items`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sku: form.sku.trim(),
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
      await load(filter);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to create item");
    } finally {
      setBusy(false);
    }
  };

  const handleAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!target) return;
    const rawNum = Number(amount);
    const num = Math.trunc(rawNum);
    if (!Number.isFinite(rawNum) || !num || num <= 0) {
      setError("Quantity must be a positive integer");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const delta = type === "in" ? num : -num;
      const res = await fetch(`${API}/api/items/${target.id}/qty`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ delta }),
      });
      if (!res.ok) {
        throw new Error(await extractErrorMessage(res, `Failed to adjust stock (${res.status})`));
      }
      setTarget(null);
      setAmount("1");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to adjust stock");
    } finally {
      setBusy(false);
      await load(filter);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`${API}/api/items/${deleteTarget.id}`, { method: "DELETE" });
      if (!res.ok) {
        throw new Error(await extractErrorMessage(res, `Failed to delete item (${res.status})`));
      }
      setDeleteTarget(null);
      await load(filter);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to delete item");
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

  return (
    <main className="mx-auto min-h-screen w-full max-w-7xl space-y-5 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">WMS Inventory</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Note: Hosted on Render free tier — the backend may take ~1 minute to wake up. Please refresh in a few minutes if it doesn&apos;t load.
          </p>
        </div>
        <Button onClick={() => setCreateOpen(true)}>New Item</Button>
      </div>

      <div className="flex flex-wrap gap-2">
        <Input
          className="max-w-xs"
          placeholder="Filter by warehouse (e.g. WH-A)"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void load(filter);
            }
          }}
        />
        <Button variant="secondary" onClick={() => void load(filter)}>Search</Button>
        <Button variant="outline" onClick={() => { setFilter(""); void load(""); }}>Reset</Button>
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
                <TableHead>SKU</TableHead>
                <TableHead>Name</TableHead>
                <TableHead>Warehouse</TableHead>
                <TableHead className="text-right">Qty</TableHead>
                <TableHead className="text-center">Version</TableHead>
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
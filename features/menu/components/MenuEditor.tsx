// Lets owners and managers maintain menu details and toggle sold-out items.
"use client";

import { useState } from "react";
import { generateReactHelpers } from "@uploadthing/react";
import type { UploadRouter } from "@/app/api/uploadthing/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { focusFormField } from "@/lib/form-feedback";
import { readApiResponse } from "@/lib/read-api-response";
import { BoneyardSkeleton, ListSkeleton } from "@/features/admin-panel/components/LoadingSkeletons";
import { LoadingSpinner } from "@/features/admin-panel/components/LoadingSpinner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

const { useUploadThing } = generateReactHelpers<UploadRouter>();
type MenuItem = { id: string; name: string; description: string | null; price: string | number; category: string; dietaryType: string | null; imageUrl: string | null; available: boolean; sortOrder: number; isFeatured: boolean };

export function MenuEditor({ tenant }: { tenant: string }) {
  const queryClient = useQueryClient();
  const [imageUrl, setImageUrl] = useState("");
  const menuQuery = useQuery({
    queryKey: ["menu-admin", tenant],
    queryFn: async () => {
      const response = await fetch(`/api/admin/menu?tenant=${encodeURIComponent(tenant)}`);
      const result = await readApiResponse<MenuItem[]>(response);
      if (!result.success) throw new Error(result.errormsg);
      return result.data as MenuItem[];
    },
  });
  const [editing, setEditing] = useState<MenuItem | null>(null);
  const itemMutation = useMutation({
    mutationFn: async ({ id, values }: { id?: string; values: Record<string, string | number | boolean> }) => {
      const response = id
        ? await fetch(`/api/admin/menu/${encodeURIComponent(id)}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...values, tenant, imageUrl: imageUrl || null }) })
        : await fetch("/api/admin/menu", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...values, available: true, tenant, imageUrl }) });
      const result = await readApiResponse<MenuItem>(response);
      if (!result.success) throw new Error(result.errormsg);
      return result.data;
    },
    onSuccess: (_data, { id }) => { setImageUrl(""); setEditing(null); toast.success(id ? "Menu item updated." : "Menu item added."); void queryClient.invalidateQueries({ queryKey: ["menu-admin", tenant] }); },
  });
  const deleteMutation = useMutation({
    mutationFn: async (item: MenuItem) => {
      const response = await fetch(`/api/admin/menu/${encodeURIComponent(item.id)}?tenant=${encodeURIComponent(tenant)}`, { method: "DELETE" });
      const result = await readApiResponse<null>(response);
      if (!result.success) throw new Error(result.errormsg);
    },
    onSuccess: (_data, item) => {
      toast.success(`${item.name} deleted.`);
      if (editing?.id === item.id) cancelEdit();
      void queryClient.invalidateQueries({ queryKey: ["menu-admin", tenant] });
    },
    onError: (error) => toast.error(error.message || "Could not delete this menu item. Please try again."),
  });

  function startEdit(item: MenuItem) {
    setEditing(item);
    setImageUrl(item.imageUrl ?? "");
    requestAnimationFrame(() => {
      const form = document.getElementById("menu-item-form");
      form?.scrollIntoView({ behavior: "smooth", block: "start" });
      (form?.querySelector<HTMLInputElement>("#menu-name"))?.focus({ preventScroll: true });
    });
  }

  function cancelEdit() {
    setEditing(null);
    setImageUrl("");
  }

  function deleteItem(item: MenuItem) {
    if (!window.confirm(`Delete "${item.name}" from your menu? This cannot be undone. To hide it for today only, use "Mark sold out" instead.`)) return;
    deleteMutation.mutate(item);
  }
  const toggleMutation = useMutation({
    mutationFn: async ({ id, available }: { id: string; available: boolean }) => {
      const response = await fetch(`/api/admin/menu/${id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ tenant, available }) });
      const result = await readApiResponse<null>(response);
      if (!result.success) throw new Error(result.errormsg);
    },
    onSuccess: () => { toast.success("Availability updated."); void queryClient.invalidateQueries({ queryKey: ["menu-admin", tenant] }); },
    onError: (error) => toast.error(error.message || "Could not update availability. Please try again."),
  });
  const { startUpload, isUploading } = useUploadThing("menuImage", { onClientUploadComplete: (files) => { setImageUrl(files[0]?.url ?? ""); toast.success("Photo uploaded."); } });

  async function submit(formData: FormData, form: HTMLFormElement) {
    try {
      await itemMutation.mutateAsync({ id: editing?.id, values: {
        name: String(formData.get("name")), description: String(formData.get("description") || ""), price: Number(formData.get("price")),
        category: String(formData.get("category")), dietaryType: String(formData.get("dietaryType")),
        sortOrder: Number(formData.get("sortOrder") || 0), isFeatured: formData.get("isFeatured") === "on",
      } });
      (document.getElementById("menu-item-form") as HTMLFormElement | null)?.reset();
    } catch (cause) { const message = cause instanceof Error ? cause.message : "We could not save this menu item."; toast.error(message); focusFormField(form, message); }
  }

  return <div className="w-full space-y-6">
    <Card><CardHeader><CardTitle>{editing ? `Edit ${editing.name}` : "Add menu item"}</CardTitle></CardHeader><CardContent>
      <form id="menu-item-form" key={editing?.id ?? "new"} onSubmit={(event) => { event.preventDefault(); void submit(new FormData(event.currentTarget), event.currentTarget); }} className="grid scroll-mt-16 gap-3 sm:grid-cols-2">
        <div className="space-y-1.5"><Label htmlFor="menu-name">Name</Label><Input id="menu-name" name="name" required maxLength={100} defaultValue={editing?.name} /></div>
        <div className="space-y-1.5"><Label htmlFor="menu-category">Category</Label><Input id="menu-category" name="category" required maxLength={80} defaultValue={editing?.category} /></div>
        <div className="space-y-1.5"><Label htmlFor="menu-price">Price</Label><Input id="menu-price" name="price" type="number" min="0" step="0.01" inputMode="decimal" required defaultValue={editing ? Number(editing.price) : undefined} /></div>
        <div className="space-y-1.5"><Label htmlFor="menu-dietary">Dietary type</Label><Select name="dietaryType" defaultValue={editing?.dietaryType ?? "veg"} required><SelectTrigger id="menu-dietary"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="veg">Vegetarian</SelectItem><SelectItem value="non_veg">Non-vegetarian</SelectItem><SelectItem value="egg">Contains egg</SelectItem></SelectContent></Select></div>
        <div className="space-y-1.5 sm:col-span-2"><Label htmlFor="menu-description">Description (optional)</Label><textarea id="menu-description" name="description" defaultValue={editing?.description ?? ""} maxLength={1000} rows={2} className="min-h-20 w-full rounded-md border border-input bg-transparent px-3 py-2 text-base outline-none focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm" /></div>
        <div className="space-y-1.5"><Label htmlFor="menu-sort-order">Sort order</Label><Input id="menu-sort-order" name="sortOrder" type="number" min="0" defaultValue={editing?.sortOrder ?? 0} inputMode="numeric" /></div>
        <label className="flex min-h-11 items-center gap-2 text-sm"><input name="isFeatured" type="checkbox" defaultChecked={editing?.isFeatured ?? false} />Feature on the home page</label>
        <div className="space-y-1.5 sm:col-span-2"><Label htmlFor="menu-photo">Photo (optional, up to 4 MB)</Label><Input id="menu-photo" type="file" accept="image/*" disabled={isUploading} onChange={(event) => { const file = event.target.files?.[0]; if (file) { void startUpload([file], { tenant }).then((uploaded) => { if (!uploaded) toast.error("Photo upload failed. Please try again."); }).catch(() => toast.error("Photo upload failed. Please try again.")); } }} />{isUploading && <p role="status" className="text-sm text-muted-foreground"><LoadingSpinner label="Uploading photo…" /></p>}
          {editing && imageUrl && !isUploading && <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">{imageUrl === editing.imageUrl ? "The current photo will be kept. Choose a file to replace it." : "New photo ready to save."}<Button type="button" variant="ghost" size="sm" onClick={() => setImageUrl("")}>Remove photo</Button></p>}</div>
        <CardFooter className="justify-end gap-2 p-0 sm:col-span-2">{editing && <Button type="button" variant="outline" onClick={cancelEdit} disabled={itemMutation.isPending}>Cancel</Button>}<Button type="submit" disabled={itemMutation.isPending || isUploading}>{itemMutation.isPending ? <LoadingSpinner label="Saving…" /> : editing ? "Save changes" : "Add item"}</Button></CardFooter>
      </form>
    </CardContent></Card>
    <Card><CardHeader><CardTitle>Menu items</CardTitle></CardHeader><CardContent>{menuQuery.isError && <p role="alert">We could not load the menu. Refresh the page to try again.</p>}
      <BoneyardSkeleton name="menu-items" loading={menuQuery.isLoading} fallback={<ListSkeleton label="Loading menu items" />} fixture={<ListSkeleton label="Loading menu items" />}>
      <div className="overflow-x-auto"><Table><TableHeader><TableRow>{["Item", "Category", "Price", "Dietary type", "Availability", "Action"].map((label) => <TableHead key={label}>{label}</TableHead>)}</TableRow></TableHeader><TableBody>{menuQuery.data?.map((item) => <TableRow key={item.id}><TableCell className="font-medium">{item.name}</TableCell><TableCell>{item.category}</TableCell><TableCell>{Number(item.price).toFixed(2)}</TableCell><TableCell>{item.dietaryType ?? "Set type"}</TableCell><TableCell>{item.available ? "Available" : "Sold out"}</TableCell><TableCell>{(() => {
          const toggling = toggleMutation.isPending && toggleMutation.variables?.id === item.id;
          const deleting = deleteMutation.isPending && deleteMutation.variables?.id === item.id;
          return <div className="flex gap-2">
            <Button type="button" variant="outline" disabled={toggling || deleting} onClick={() => toggleMutation.mutate({ id: item.id, available: !item.available })}>{toggling ? <LoadingSpinner label="Updating…" /> : item.available ? "Mark sold out" : "Mark available"}</Button>
            <Button type="button" variant="ghost" disabled={deleting} aria-label={`Edit ${item.name}`} onClick={() => startEdit(item)}>Edit</Button>
            <Button type="button" variant="destructive" disabled={deleting} aria-label={`Delete ${item.name}`} onClick={() => deleteItem(item)}>{deleting ? <LoadingSpinner label="Deleting…" /> : "Delete"}</Button>
          </div>;
        })()}</TableCell></TableRow>)}
        {menuQuery.data?.length === 0 && <TableRow><TableCell colSpan={6} className="h-32 text-center text-muted-foreground">No menu items yet — add your first item above.</TableCell></TableRow>}
      </TableBody></Table></div>
      </BoneyardSkeleton>
    </CardContent></Card>
  </div>;
}

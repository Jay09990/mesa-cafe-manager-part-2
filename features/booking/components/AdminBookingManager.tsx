// Shows a tenant-scoped booking list (today first) with status actions and an on-demand entry form.
"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { focusFormField } from "@/lib/form-feedback";
import { readApiResponse } from "@/lib/read-api-response";
import { addDaysToDate } from "@/lib/time";
import { BoneyardSkeleton, TableSkeleton } from "@/features/admin-panel/components/LoadingSkeletons";
import { LoadingSpinner } from "@/features/admin-panel/components/LoadingSpinner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

type Booking = { id: string; name: string; phone: string; date: string; time: string; partySize: number; source: string; status: string };
type StatusAction = "confirmed" | "cancelled" | "no_show";
const statusDone: Record<StatusAction, string> = { confirmed: "confirmed", cancelled: "cancelled", no_show: "marked as no-show" };

type View = "today" | "upcoming" | "requests" | "past";
const LIST_LIMIT = 100;
const emptyMessages: Record<View, string> = {
  today: "No bookings today — share your booking link or add one.",
  upcoming: "No upcoming bookings yet — share your booking link or add one.",
  requests: "No requests waiting. New online requests will show up here.",
  past: "No past bookings yet.",
};

async function fetchBookings(tenant: string, filters: Record<string, string>) {
  const params = new URLSearchParams({ tenant, limit: String(LIST_LIMIT), ...filters });
  const response = await fetch(`/api/admin/bookings?${params}`);
  const result = await readApiResponse<{ bookings: Booking[] }>(response);
  if (!result.success) throw new Error(result.errormsg);
  return result.data.bookings as Booking[];
}

export function AdminBookingManager({ tenant, today }: { tenant: string; today: string }) {
  const queryClient = useQueryClient();
  const [view, setView] = useState<View>("today");
  const [formOpen, setFormOpen] = useState(false);
  const viewFilters: Record<View, Record<string, string>> = {
    today: { date: today },
    upcoming: { from: addDaysToDate(today, 1) },
    requests: { status: "pending", from: today },
    past: { to: addDaysToDate(today, -1), order: "desc" },
  };
  const bookingsQuery = useQuery({
    queryKey: ["admin-bookings", tenant, view, today],
    queryFn: () => fetchBookings(tenant, viewFilters[view]),
  });
  const requestsQuery = useQuery({
    queryKey: ["admin-bookings", tenant, "requests", today],
    queryFn: () => fetchBookings(tenant, viewFilters.requests),
  });
  const requestCount = requestsQuery.data?.length ?? 0;
  const saveMutation = useMutation({
    mutationFn: async (values: Record<string, string | number | boolean>) => {
      const response = await fetch("/api/admin/bookings", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...values, tenant }) });
      const result = await readApiResponse<Booking>(response);
      if (!result.success) throw new Error(result.errormsg);
      return result.data;
    },
    onSuccess: (booking) => {
      toast.success(`Booking added for ${booking.name}.`);
      setFormOpen(false);
      setView(booking.date === today ? "today" : booking.date > today ? "upcoming" : "past");
      return Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin-bookings", tenant] }),
        queryClient.invalidateQueries({ queryKey: ["dashboard-today", tenant] }),
        queryClient.invalidateQueries({ queryKey: ["dashboard-trends", tenant] }),
      ]);
    },
  });

  const statusMutation = useMutation({
    mutationFn: async ({ id, status }: { booking: Booking; id: string; status: StatusAction }) => {
      const response = await fetch(`/api/admin/bookings/${encodeURIComponent(id)}/status`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ tenant, status }) });
      const result = await readApiResponse<Booking>(response);
      if (!result.success) throw new Error(result.errormsg);
      return result.data;
    },
    onSuccess: (_data, { booking, status }) => {
      toast.success(`${booking.name}'s booking ${statusDone[status]}.`);
      return Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin-bookings", tenant] }),
        queryClient.invalidateQueries({ queryKey: ["dashboard-today", tenant] }),
        queryClient.invalidateQueries({ queryKey: ["dashboard-trends", tenant] }),
      ]);
    },
    onError: (error) => toast.error(error.message || "We could not update this booking. Please try again."),
  });

  function changeStatus(booking: Booking, status: StatusAction) {
    if (status === "cancelled" && !window.confirm(`Cancel ${booking.name}'s booking for ${booking.partySize} on ${booking.date} at ${booking.time}? If they gave an email address, they will be told it was cancelled.`)) return;
    statusMutation.mutate({ booking, id: booking.id, status });
  }

  function statusActions(booking: Booking) {
    const busy = statusMutation.isPending && statusMutation.variables?.id === booking.id;
    const pendingStatus = busy ? statusMutation.variables?.status : undefined;
    const action = (status: StatusAction, label: string, variant: "default" | "outline" | "destructive") => <Button key={status} type="button" variant={variant} disabled={busy} onClick={() => changeStatus(booking, status)} aria-label={`${label}: ${booking.name}, ${booking.date} ${booking.time}`}>{pendingStatus === status ? <LoadingSpinner label="Saving…" /> : label}</Button>;
    if (booking.status === "pending") return [action("confirmed", "Confirm", "default"), action("cancelled", "Cancel", "destructive")];
    if (booking.status === "confirmed") return [action("no_show", "No-show", "outline"), action("cancelled", "Cancel", "destructive")];
    return [action("confirmed", "Restore", "outline")];
  }

  async function submit(formData: FormData, form: HTMLFormElement) {
    try {
      await saveMutation.mutateAsync({
        name: String(formData.get("name")), phone: String(formData.get("phone")), email: String(formData.get("email") || ""),
        partySize: Number(formData.get("partySize")), date: String(formData.get("date")), time: String(formData.get("time")),
        notes: String(formData.get("notes") || ""), source: String(formData.get("source")), sendConfirmation: formData.get("sendConfirmation") === "on",
      });
      form.reset();
    } catch (cause) { focusFormField(form, cause instanceof Error ? cause.message : "booking details"); }
  }

  const tabs: Array<{ value: View; label: string }> = [
    { value: "today", label: "Today" },
    { value: "upcoming", label: "Upcoming" },
    { value: "requests", label: requestCount ? `Requests (${requestCount}${requestCount >= LIST_LIMIT ? "+" : ""})` : "Requests" },
    { value: "past", label: "Past" },
  ];

  return <div className="w-full space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <Tabs value={view} onValueChange={(value) => setView(value as View)}>
        <TabsList aria-label="Which bookings to show">{tabs.map((tab) => <TabsTrigger key={tab.value} value={tab.value}>{tab.label}</TabsTrigger>)}</TabsList>
      </Tabs>
      {!formOpen && <Button type="button" onClick={() => { setFormOpen(true); requestAnimationFrame(() => document.getElementById("booking-name")?.focus()); }}>Add booking</Button>}
    </div>
    {requestCount > 0 && view !== "requests" && <p role="status" className="text-sm">
      {requestCount === 1 ? "1 online request is" : `${requestCount} online requests are`} waiting for you to confirm.{" "}
      <button type="button" className="font-medium underline underline-offset-4" onClick={() => setView("requests")}>Review requests</button>
    </p>}
    {formOpen && <Card>
      <CardHeader><CardTitle>Add booking</CardTitle></CardHeader>
      <CardContent><form onSubmit={(event) => { event.preventDefault(); void submit(new FormData(event.currentTarget), event.currentTarget); }} className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5"><Label htmlFor="booking-name">Name</Label><Input id="booking-name" name="name" required /></div>
        <div className="space-y-1.5"><Label htmlFor="booking-phone">Phone</Label><Input id="booking-phone" name="phone" type="tel" required /></div>
        <div className="space-y-1.5"><Label htmlFor="booking-email">Email (optional)</Label><Input id="booking-email" name="email" type="email" /></div>
        <div className="space-y-1.5"><Label htmlFor="booking-party-size">Party size</Label><Input id="booking-party-size" name="partySize" type="number" min="1" inputMode="numeric" required defaultValue="2" /></div>
        <div className="space-y-1.5"><Label htmlFor="booking-date">Date</Label><Input id="booking-date" name="date" type="date" required defaultValue={today} /></div>
        <div className="space-y-1.5"><Label htmlFor="booking-time">Time</Label><Input id="booking-time" name="time" type="time" required /></div>
        <div className="space-y-1.5"><Label htmlFor="booking-source">Source</Label><Select name="source" defaultValue="phone"><SelectTrigger id="booking-source"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="phone">Phone</SelectItem><SelectItem value="walk_in">Walk-in</SelectItem></SelectContent></Select></div>
        <div className="space-y-1.5"><Label htmlFor="booking-notes">Notes (optional)</Label><Input id="booking-notes" name="notes" /></div>
        <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" name="sendConfirmation" />Email confirmation if an address is provided</label>
        {saveMutation.isError && <p role="alert" className="text-sm text-destructive sm:col-span-2">{saveMutation.error.message}</p>}
        <CardFooter className="justify-end gap-2 p-0 sm:col-span-2"><Button type="button" variant="outline" disabled={saveMutation.isPending} onClick={() => { setFormOpen(false); saveMutation.reset(); }}>Cancel</Button><Button type="submit" disabled={saveMutation.isPending}>{saveMutation.isPending ? <LoadingSpinner label="Saving…" /> : "Add booking"}</Button></CardFooter>
      </form></CardContent>
    </Card>}
    <Card>
      <CardContent>
      {bookingsQuery.isError && <p role="alert">We could not load bookings. Refresh the page to try again.</p>}
      <BoneyardSkeleton name="booking-table" loading={bookingsQuery.isLoading} fallback={<TableSkeleton columns={7} rows={5} label="Loading bookings" />} fixture={<TableSkeleton columns={7} rows={5} label="Loading bookings" />}>
      <div className="overflow-x-auto">
        <Table><TableHeader><TableRow>{["Date", "Time", "Name", "Phone", "Party", "Source", "Status", "Actions"].map((label) => <TableHead key={label}>{label}</TableHead>)}</TableRow></TableHeader>
          <TableBody>{bookingsQuery.data?.map((booking) => <TableRow key={booking.id}><TableCell>{booking.date}</TableCell><TableCell>{booking.time}</TableCell><TableCell>{booking.name}</TableCell><TableCell>{booking.phone}</TableCell><TableCell>{booking.partySize}</TableCell><TableCell><Badge variant="secondary">{booking.source.replaceAll("_", " ")}</Badge></TableCell><TableCell><Badge variant={booking.status === "pending" ? "outline" : booking.status === "cancelled" || booking.status === "no_show" ? "destructive" : "default"}>{booking.status === "no_show" ? "No-show" : booking.status.charAt(0).toUpperCase() + booking.status.slice(1)}</Badge></TableCell><TableCell><div className="flex gap-2">{statusActions(booking)}</div></TableCell></TableRow>)}
            {bookingsQuery.data?.length === 0 && <TableRow><TableCell colSpan={8} className="h-32 text-center text-muted-foreground">{emptyMessages[view]}</TableCell></TableRow>}
          </TableBody>
        </Table>
      </div>
      {bookingsQuery.data?.length === LIST_LIMIT && <p className="mt-3 text-sm text-muted-foreground">Showing the first {LIST_LIMIT} bookings.</p>}
      </BoneyardSkeleton>
      </CardContent>
    </Card>
  </div>;
}

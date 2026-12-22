import React, { useState, useEffect } from "react";
import { base44 } from "@/api/base44Client";
import { withShopRecords } from "@/lib/shopRecords";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useLocation} from 'react-router-dom';
import { Calendar, Pencil, Trash2, User, Car, Wrench, Send, Loader2, ClipboardList } from "lucide-react";
import EstimateFormDialog from "../components/estimates/EstimateFormDialog";
import { useEmailSend } from "@/hooks/useEmailSend";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { fuzzyMatch } from "@/utils/fuzzySearch";
import { formatPhone } from "@/utils/formatPhone";
import PageHeader from "../components/shared/PageHeader";
import SearchBar from "../components/shared/SearchBar";
import EmptyState from "../components/shared/EmptyState";
import StatusBadge from "../components/shared/StatusBadge";
import AppointmentFormDialog from "../components/appointments/AppointmentFormDialog";
import RepairOrderFormDialog from "../components/orders/RepairOrderFormDialog";
import DateFilter, { applyDateFilter } from "../components/shared/DateFilter";

export default function Appointments() {
  const _location = useLocation();
  const _urlQ = new URLSearchParams(_location.search).get("q") || "";
  const [search, setSearch] = useState(_urlQ);
  // Sync search if URL param changes (e.g. navigating from GlobalSearch)
  React.useEffect(() => {
    const q = new URLSearchParams(_location.search).get("q") || "";
    if (q) setSearch(q);
  }, [_location.search]);
  const [view, setView] = useState(() => new URLSearchParams(window.location.search).get("view") || "upcoming");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [roPrompt, setRoPrompt] = useState(null); // appointment to create RO from
  const [roDialogOpen, setRoDialogOpen] = useState(false);
  const [estimateDialogOpen, setEstimateDialogOpen] = useState(false);
  const [estimateFromAppt, setEstimateFromAppt] = useState(null);
  const [dateRange, setDateRange] = useState(null);
  const [user, setUser] = useState(null);
  const queryClient = useQueryClient();

  useEffect(() => {
    base44.auth.me().then(setUser);
  }, []);

  // Auto-open dialog if coming from customer profile or global search
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const customerId = params.get("customerId");
    const appointmentId = params.get("appointmentId");
    if (appointmentId) {
      base44.entities.Appointment.get(appointmentId).then(appt => {
        if (appt) { setEditing(appt); setDialogOpen(true); }
      }).catch(() => {});
    } else if (customerId) {
      setEditing({ _prefillCustomerId: customerId, _prefillCustomerName: params.get("customerName") || "" });
      setDialogOpen(true);
    }
  }, []);

  const { data: appointments = [], isLoading } = useQuery({
    queryKey: ["appointments", user?.email],
    queryFn: () => user ? withShopRecords("Appointment", base44.entities.Appointment.filter({ $or: [{ shop_email: user.email }, { shop_owner_email: user.email }] }, "-date", 200)) : Promise.resolve([]),
    enabled: !!user,
  });
  const { data: customers = [] } = useQuery({
    queryKey: ["customers", user?.email],
    queryFn: () => user ? withShopRecords("Customer", base44.entities.Customer.filter({ created_by: user.email }, "-created_date", 10000)) : Promise.resolve([]),
    enabled: !!user,
  });
  const { data: vehicles = [] } = useQuery({
    queryKey: ["vehicles", user?.email],
    queryFn: () => user ? withShopRecords("Vehicle", base44.entities.Vehicle.filter({ created_by: user.email }, "-created_date", 200)) : Promise.resolve([]),
    enabled: !!user,
  });
  const { data: mechanics = [] } = useQuery({
    queryKey: ["mechanics", user?.email],
    queryFn: () => user ? base44.entities.Mechanic.filter({ created_by: user.email }, "-created_date", 50) : Promise.resolve([]),
    enabled: !!user,
  });

  const today = new Date().toISOString().split("T")[0];
  const filtered = applyDateFilter(
    appointments
      .filter(a => {
        if (view === "upcoming") return a.date >= today && a.status !== "cancelled";
        if (view === "today") return a.date === today;
        if (view === "past") return a.date < today;
        return true;
      })
      .filter(a => fuzzyMatch(search, [a.customer_name, a.service_type, a.vehicle_info, a.mechanic_name, a.notes]))
      .sort((a, b) => {
        if (a.date === b.date) return (a.time_slot || "").localeCompare(b.time_slot || "");
        return a.date.localeCompare(b.date);
      }),
    dateRange,
    r => r.date
  );

  const handleDelete = async (id) => {
    if (window.confirm("Delete this appointment?")) {
      await base44.entities.Appointment.delete(id);
      queryClient.invalidateQueries({ queryKey: ["appointments"] });
    }
  };

  const handleStatusChange = async (appt, newStatus) => {
    await base44.entities.Appointment.update(appt.id, { status: newStatus });
    queryClient.invalidateQueries({ queryKey: ["appointments"] });
    if (newStatus === "in_progress" || newStatus === "completed") {
      setRoPrompt(appt);
    }
  };

  const { sending: sendingEmail, sendEmail } = useEmailSend();

  const sendAppointmentEmail = (e, a) => {
    e.stopPropagation();
    const cachedEmail = customers.find(c => c.id === a.customer_id)?.email || null;
    sendEmail(a.id, "appointment", cachedEmail, a.customer_id, a.customer_name, a);
  };

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ["appointments"] });
    queryClient.invalidateQueries({ queryKey: ["customers"] });
    queryClient.invalidateQueries({ queryKey: ["vehicles"] });
  };

  // Group appointments by date
  const grouped = filtered.reduce((acc, a) => {
    const d = a.date || "No Date";
    if (!acc[d]) acc[d] = [];
    acc[d].push(a);
    return acc;
  }, {});


  // URL persistence — keeps filters in sync so Back/Forward restores layout
  const _navigate = useNavigate();
  const _pushParams = React.useCallback((updates) => {
    const p = new URLSearchParams(window.location.search);
    Object.entries(updates).forEach(([k, v]) => {
      if (!v || v === 'all' || v === 1) p.delete(k);
      else p.set(k, String(v));
    });
    const qs = p.toString();
    _navigate({ search: qs ? '?' + qs : '' }, { replace: true });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [_navigate]);
  React.useEffect(() => {
    const _p = new URLSearchParams(_location.search);
    const _q = _p.get('q') || '';
    setSearch(prev => prev !== _q ? _q : prev);
    const _view = _p.get('view') || 'upcoming';
    setView(prev => prev !== _view ? _view : prev);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [_location.search]);
  return (
    <div className="space-y-6">
      <PageHeader title="Appointments" subtitle={dateRange ? `${filtered.length} appointments found` : `${appointments.length} total`}
        onAdd={() => { setEditing(null); setDialogOpen(true); }} addLabel="Book Appointment" />

      <div className="flex flex-col sm:flex-row gap-4">
        <div className="flex-1">
          <SearchBar value={search} onChange={(v) => { setSearch(v); _pushParams({ q: v }); }} placeholder="Search by customer or service..." />
        </div>
        <Tabs value={view} onValueChange={setView}>
          <TabsList className="bg-gray-800/50">
            <TabsTrigger value="upcoming" className="text-xs data-[state=active]:bg-sky-500/20 data-[state=active]:text-sky-400">Upcoming</TabsTrigger>
            <TabsTrigger value="today" className="text-xs data-[state=active]:bg-sky-500/20 data-[state=active]:text-sky-400">Today</TabsTrigger>
            <TabsTrigger value="past" className="text-xs data-[state=active]:bg-sky-500/20 data-[state=active]:text-sky-400">Past</TabsTrigger>
            <TabsTrigger value="all" className="text-xs data-[state=active]:bg-sky-500/20 data-[state=active]:text-sky-400">All</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      <DateFilter onChange={setDateRange} />

      {isLoading ? (
        <div className="space-y-3">
          {[1,2,3].map(i => <div key={i} className="h-24 rounded-xl bg-gray-800/30 animate-pulse" />)}
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState icon={Calendar} title="No appointments found" description="Book your first appointment."
          onAction={() => { setEditing(null); setDialogOpen(true); }} actionLabel="Book Appointment" />
      ) : (
        <>
        {/* RO Prompt Banner */}
        {roPrompt && (
          <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <Wrench className="w-5 h-5 text-amber-400 flex-shrink-0" />
              <div>
                <p className="text-amber-300 font-medium text-sm">Create a Repair Order for this appointment?</p>
                <p className="text-gray-400 text-xs mt-0.5">{roPrompt.customer_name} · {roPrompt.vehicle_info} · {roPrompt.service_type}</p>
              </div>
            </div>
            <div className="flex gap-2 flex-shrink-0">
              <Button size="sm" onClick={() => { setRoDialogOpen(true); }}
                className="bg-amber-500 hover:bg-amber-600 text-white gap-1.5">
                <Wrench className="w-3.5 h-3.5" /> Create RO
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setRoPrompt(null)} className="text-gray-400 hover:text-white">
                Dismiss
              </Button>
            </div>
          </div>
        )}

        <div className="space-y-6">
          {Object.entries(grouped).map(([date, appts]) => (
            <div key={date}>
              <h3 className="text-sm font-medium text-gray-500 mb-3">
                {new Date(date + "T12:00:00").toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" })}
                {date === today && <span className="ml-2 text-sky-400">· Today</span>}
              </h3>
              <div className="space-y-2">
                {appts.map(a => (
                   <div key={a.id} className="rounded-xl border border-gray-800/50 bg-gray-900/50 p-4 hover:border-sky-500/30 hover:bg-gray-800/50 transition-all flex items-center justify-between gap-4">
                     <button className="flex items-center gap-4 min-w-0 flex-1 text-left"
                       onClick={() => { setEditing(a); setDialogOpen(true); }}>
                       <div className="w-16 text-center flex-shrink-0">
                         <p className="text-sky-400 font-semibold text-sm">{a.time_slot}</p>
                       </div>
                       <div className="min-w-0">
                         <div className="flex items-center gap-2 flex-wrap">
                           <span className="text-blue-400 font-medium text-sm capitalize">{a.customer_name}</span>
                           <StatusBadge status={a.status} />
                           {a.source === "web_booking" && (
                             <span className="text-[9px] font-bold tracking-wide px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                               🌐 WEB
                             </span>
                           )}
                           {a.price_estimate > 0 && (
                             <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-400 border border-sky-500/30">
                               ~${a.price_estimate}
                             </span>
                           )}
                         </div>
                         {(() => { const c = customers.find(c => c.id === a.customer_id); return c?.phone ? <p className="text-xs text-amber-400">{formatPhone(c.phone)}{c.email ? ` · ${c.email}` : ""}</p> : null; })()}
                         <div className="flex items-center gap-3 text-xs text-gray-500 mt-1">
                           <span className="flex items-center gap-1 text-green-400 capitalize"><Car className="w-3 h-3" />{a.vehicle_info}</span>
                           <span>{a.service_type}</span>
                           {a.mechanic_name && (
                             <span className="flex items-center gap-1"><User className="w-3 h-3" />{a.mechanic_name}</span>
                           )}
                         </div>
                       </div>
                     </button>
                     <div className="flex gap-1 flex-shrink-0 items-center">
                       {a.status === "scheduled" && (
                         <Button variant="ghost" size="icon" className="h-8 w-8 text-purple-400 hover:text-purple-300" title="Create Estimate"
                           onClick={async e => { e.stopPropagation(); await base44.entities.Appointment.update(a.id, { status: "in_progress" }); queryClient.invalidateQueries({ queryKey: ["appointments"] }); setEstimateFromAppt({ customer_id: a.customer_id, customer_name: a.customer_name, vehicle_id: a.vehicle_id, vehicle_info: a.vehicle_info, service_reason: a.service_type, notes: a.notes }); setEstimateDialogOpen(true); }}>
                           <ClipboardList className="w-3.5 h-3.5" />
                         </Button>
                       )}
                       <Button variant="ghost" size="icon" className="h-8 w-8 text-gray-500 hover:text-sky-400" title="Send Confirmation Email" onClick={e => sendAppointmentEmail(e, a)} disabled={sendingEmail === a.id}>
                         {sendingEmail === a.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                       </Button>
                       <select
                         value={a.status}
                         onChange={e => handleStatusChange(a, e.target.value)}
                         onClick={e => e.stopPropagation()}
                         className="text-xs bg-gray-800 border border-gray-700 text-white rounded px-2 py-1 mr-1"
                       >
                         <option value="scheduled">Scheduled</option>
                         <option value="confirmed">Confirmed</option>
                         <option value="in_progress">In Progress</option>
                         <option value="completed">Completed</option>
                         <option value="cancelled">Cancelled</option>
                       </select>
                       <Button variant="ghost" size="icon" className="h-8 w-8 text-gray-500 hover:text-white"
                         onClick={() => { setEditing(a); setDialogOpen(true); }}>
                         <Pencil className="w-3.5 h-3.5" />
                       </Button>
                       <Button variant="ghost" size="icon" className="h-8 w-8 text-gray-500 hover:text-rose-400"
                         onClick={() => handleDelete(a.id)}>
                         <Trash2 className="w-3.5 h-3.5" />
                       </Button>
                     </div>
                   </div>
                 ))}
              </div>
            </div>
          ))}
        </div>
        </>
      )}

      <AppointmentFormDialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        appointment={editing}
        onSaved={refresh}
        customers={customers}
        vehicles={vehicles}
        mechanics={mechanics}
      />

      <EstimateFormDialog
        open={estimateDialogOpen}
        onClose={() => { setEstimateDialogOpen(false); setEstimateFromAppt(null); }}
        estimate={estimateFromAppt}
        customers={customers}
        vehicles={vehicles}
        parts={[]}
        onSaved={() => { setEstimateDialogOpen(false); setEstimateFromAppt(null); queryClient.invalidateQueries({ queryKey: ["estimates"] }); }}
      />

      {roPrompt && (
        <RepairOrderFormDialog
          open={roDialogOpen}
          onClose={() => { setRoDialogOpen(false); setRoPrompt(null); }}
          order={{
            customer_id: roPrompt.customer_id,
            customer_name: roPrompt.customer_name,
            vehicle_id: roPrompt.vehicle_id,
            vehicle_info: roPrompt.vehicle_info,
            mechanic_id: roPrompt.mechanic_id,
            mechanic_name: roPrompt.mechanic_name,
            description: roPrompt.service_type,
          }}
          onSaved={() => { setRoDialogOpen(false); setRoPrompt(null); queryClient.invalidateQueries({ queryKey: ["orders"] }); }}
          customers={customers}
          vehicles={vehicles}
          mechanics={mechanics}
          parts={[]}
        />
      )}
    </div>
  );
}
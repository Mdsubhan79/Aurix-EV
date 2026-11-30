import React, { useEffect, useMemo, useState, useCallback, useRef } from "react";
import { createPortal } from "react-dom";

import {
  Plus, Trash2, RefreshCw, ArrowLeft, Eye, Pencil, Download, MessageCircle,
  Printer, Calculator, Search, X, Check
} from "lucide-react";
import { api, socket, S, Field, Modal, Empty, inr, fmtDate, todayISO, PeriodPicker, defaultPeriod, periodParams } from "./App";

const VEHICLE_SPEC_FIELDS = [
  ["model", "Model"],
  ["color", "Color"],
  ["batteryType", "Battery"],
  ["motorPower", "Motor Power"],
  ["wheelSize", "Wheel Size"],
];

function emptyItem() {
  return {
    scooter: null, sparePart: null, battery: null, batteryNo: "", name: "", description: "", chassisNo: "", motorNo: "", warranty: "",
    model: "", color: "", scooterPrice: 0, batteryType: "", batteryPrice: 0, motorPower: "",
    wheelSize: "",
    actualPrice: 0, sellingPrice: 0, qty: 1,
  };
}

function emptyDraft(business) {
  return {
    date: todayISO(),
    customerName: "",
    customerPhone: "",
    customerAddress: "",
    customerAadhar: "",
    location: "",
    type: "sale",
    serviceDesc: "",
    items: [],
    gstRate: business?.gstRate ?? 18,
    paymentMode: "Cash",
    motorWarranty: "12 Months",
    batteryWarranty: "18 Months",
    warrantyNote: "",
    freeService: "",
    noInvoice: false,
  };
}

// GST-inclusive: sellingPrice already includes GST.
function computeTotals(items, gstRate) {
  const grandTotal = items.reduce((s, it) => s + Number(it.sellingPrice || 0) * Number(it.qty || 1), 0);
  const rate = Number(gstRate) || 0;
  const gstAmount = rate > 0 ? +((grandTotal * rate) / (100 + rate)).toFixed(2) : 0;
  const subtotal = +(grandTotal - gstAmount).toFixed(2);
  const total = +grandTotal.toFixed(2);
  return { subtotal, gstAmount, total };
}

function useToast() {
  const [toast, setToast] = useState(null);
  const show = useCallback((message, kind = "success") => {
    setToast({ message, kind });
    setTimeout(() => setToast(null), 2800);
  }, []);
  const node = toast ? (
    <div style={{
      position: "fixed", bottom: 24, left: "50%", transform: "translateX(-50%)",
      background: toast.kind === "error" ? "#3A1414" : "#16231A",
      border: `1px solid ${toast.kind === "error" ? "#FF6B6B" : "#8FAE2A"}`,
      color: toast.kind === "error" ? "#FF6B6B" : "#C4F135",
      padding: "10px 18px", borderRadius: 10, fontSize: 13, fontWeight: 600,
      zIndex: 999, boxShadow: "0 8px 24px rgba(0,0,0,0.4)", maxWidth: "90vw", textAlign: "center"
    }}>{toast.message}</div>
  ) : null;
  return [node, show];
}

function usePrintRoot() {
  const ref = useRef(null);
  if (ref.current === null && typeof document !== "undefined") {
    let el = document.getElementById("bill-print-root");
    if (!el) {
      el = document.createElement("div");
      el.id = "bill-print-root";
      document.body.appendChild(el);
    }
    ref.current = el;
  }
  return ref.current;
}

function usePrintStyles() {
  useEffect(() => {
    const existing = document.getElementById("bill-print-css");
    if (existing) existing.remove();
    const style = document.createElement("style");
    style.id = "bill-print-css";
    style.innerHTML = `
      @page { size: A4; margin: 10mm; }
      @media screen {
        #bill-print-root { display: none !important; }
      }
      @media print {
        html, body { margin: 0 !important; padding: 0 !important; height: auto !important; min-height: 0 !important; background: #fff !important; }
        /* html/body/#root have min-height:100vh for the screen UI; this cancels it for print
           so the printed page doesn't reserve a blank extra viewport below the invoice. */
        /* Hide every top-level element except the print node itself. */
        body > *:not(#bill-print-root) { display: none !important; }
        #bill-print-root {
          display: block !important;
          position: static !important;
          margin: 0 !important;
          padding: 0 !important;
          width: auto !important;
          height: auto !important;
          min-height: 0 !important;
          overflow: visible !important;
        }
        #bill-print-root * { visibility: visible !important; }
        #bill-print-root table, #bill-print-root tr { page-break-inside: avoid; }
        #bill-print-root > div > div { page-break-inside: avoid; }
      }
    `;
    document.head.appendChild(style);
  }, []);
}

const WARRANTY_OPTIONS = ["3 Months", "6 Months", "9 Months", "12 Months", "18 Months", "24 Months", "36 Months", "No warranty"];

// Warranty lines for a bill. Old bills (field missing) keep the previous 12 / 18 month wording.
function warrantyLines(bill) {
  const motor = String(bill.motorWarranty ?? "12 Months").trim();
  const battery = String(bill.batteryWarranty ?? "18 Months").trim();
  const note = String(bill.warrantyNote || "").trim();
  const lines = [];
  if (motor) lines.push(`Motor, Controller & Charger Warranty: ${motor}`);
  if (battery) lines.push(`Battery Warranty: ${battery}`);
  const freeService = String(bill.freeService || "").trim();
  if (freeService) lines.push(`Free Service: ${freeService}`);
  if (note) lines.push(note);
  return lines;
}

function InvoiceCard({ bill, business, innerRef, forPrint }) {
  return (
    <div
      id={forPrint ? undefined : "bill-preview"}
      ref={innerRef}
      style={{
        background: "#fff", color: "#12151A",
        width: "190mm",
        maxWidth: "190mm",
        minHeight: "273mm",
        display: "flex",
        flexDirection: "column",
        boxSizing: "border-box",
        margin: "0 auto",
        padding: 28,
        borderRadius: forPrint ? 0 : 8,
        fontFamily: "'Inter',sans-serif",
        border: forPrint ? "none" : "1px solid #eee",
        boxShadow: forPrint ? "none" : "0 1px 3px rgba(0,0,0,0.08)",
        fontSize: 13,
      }}
    >
      <div>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 16, borderBottom: "2px solid #0F4B3A", paddingBottom: 18, marginBottom: 20 }}>
          <div style={{ display: "flex", gap: 14, alignItems: "center" }}>
            {business?.logoUrl && <img src={business.logoUrl} crossOrigin="anonymous" style={{ width: 68, height: 68, objectFit: "contain", border: "1px solid #eee", borderRadius: 8 }} />}
            <div>
              <div style={{ fontSize: 24, fontWeight: 700, color: "#0F4B3A" }}>{business?.name || "Business"}</div>
              <div style={{ color: "#666", fontSize: 13 }}>{business?.tagline || ""}</div>
            </div>
          </div>
          <div style={{ textAlign: "right", fontSize: 13, color: "#333" }}>
            {bill.invoiceNumber ? <div>No: <b>{bill.invoiceNumber}</b></div> : null}
            <div>Date: <b>{fmtDate(bill.date)}</b></div>
          </div>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginBottom: 20, fontSize: 13 }}>
          <div style={{ border: "1px solid #eee", borderRadius: 8, padding: 14 }}>
            <b>🏢 Business Details</b>
            <div style={{ marginTop: 8, lineHeight: 1.9 }}>
              Address: {business?.address || "N/A"}<br />
              GSTIN: {business?.gstin || "N/A"}<br />
              Phone: {business?.phone || "N/A"}<br />
              Email: {business?.email || "N/A"}
            </div>
          </div>
          <div style={{ border: "1px solid #eee", borderRadius: 8, padding: 14 }}>
            <b>👤 Customer Details</b>
            <div style={{ marginTop: 8, lineHeight: 1.9 }}>
              Name: {bill.customerName || "Walk-in"}<br />
              Phone: {bill.customerPhone || "N/A"}<br />
              {bill.customerAadhar ? <>Aadhar: {bill.customerAadhar}<br /></> : null}
              Address: {bill.customerAddress || "N/A"}
            </div>
          </div>
        </div>

        {bill.type === "sale" && (bill.items || []).some((it) => it.model || it.color || it.batteryType || it.motorPower || it.wheelSize) && (
          <div style={{ border: "1px solid #eee", borderRadius: 8, padding: 14, marginBottom: 20 }}>
            <b style={{ fontSize: 13 }}>🔧 Vehicle Specifications</b>
            {(bill.items || []).map((it, i) => (
              <div key={i} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(110px,1fr))", gap: 10, marginTop: 10, fontSize: 12 }}>
                <div>MODEL<br /><b>{it.model || "N/A"}</b></div>
                <div>COLOR<br /><b>{it.color || "N/A"}</b></div>
                <div>BATTERY<br /><b>{it.batteryType || "N/A"}</b></div>
                <div>MOTOR<br /><b>{it.motorPower || "N/A"}</b></div>
                <div>WHEEL<br /><b>{it.wheelSize || "N/A"}</b></div>
              </div>
            ))}
          </div>
        )}

        {bill.type !== "sale" && bill.serviceDesc && (
          <div style={{ border: "1px solid #eee", borderRadius: 8, padding: 14, marginBottom: 20, fontSize: 13 }}>
            <b>{bill.type === "repair" ? "Repair details" : "Service details"}</b>
            <div style={{ marginTop: 6, whiteSpace: "pre-line" }}>{bill.serviceDesc}</div>
          </div>
        )}

        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13, marginBottom: 20 }}>
          <thead>
            <tr style={{ background: "#0F4B3A", color: "#fff" }}>
              <th style={{ padding: 10, textAlign: "left" }}>Item</th>
              <th style={{ padding: 10, textAlign: "left" }}>Description</th>
              <th style={{ padding: 10, textAlign: "right" }}>Qty</th>
              <th style={{ padding: 10, textAlign: "right" }}>Price</th>
              <th style={{ padding: 10, textAlign: "right" }}>Amount</th>
            </tr>
          </thead>
          <tbody>
            {(bill.items || []).map((it, i) => {
              const unitPrice = Number(it.sellingPrice || 0);
              return (
                <tr key={i}>
                  <td style={{ border: "1px solid #ddd", padding: 10, fontWeight: 600 }}>{it.name}</td>
                  <td style={{ border: "1px solid #ddd", padding: 10, fontSize: 11.5 }}>
                    {it.chassisNo ? <>Chassis: {it.chassisNo}<br /></> : null}
                    {it.motorNo ? <>Motor: {it.motorNo}<br /></> : null}
                    {it.batteryType ? <>Battery: {it.batteryType}<br /></> : null}
                    {it.batteryNo ? <>Battery No: {it.batteryNo}<br /></> : null}
                    <span style={{ color: "#0F4B3A" }}>GST included</span>
                  </td>
                  <td style={{ border: "1px solid #ddd", padding: 10, textAlign: "right" }}>{it.qty}</td>
                  <td style={{ border: "1px solid #ddd", padding: 10, textAlign: "right" }}>{inr(unitPrice)}</td>
                  <td style={{ border: "1px solid #ddd", padding: 10, textAlign: "right", fontWeight: 600 }}>{inr(unitPrice * it.qty)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>

        <div style={{ display: "flex", justifyContent: "flex-end" }}>
          <div style={{ border: "1px solid #eee", borderRadius: 8, padding: 16, width: 280, fontSize: 13 }}>
            <div style={{ marginBottom: 10 }}>
              <span style={{ background: "#eef7ee", color: "#0F4B3A", padding: "4px 12px", borderRadius: 20, fontSize: 12, fontWeight: 700 }}>
                {(bill.paymentMode || "Cash").toUpperCase()}
              </span>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", padding: "3px 0" }}><span>Subtotal</span><span>{inr(bill.subtotal)}</span></div>
            <div style={{ display: "flex", justifyContent: "space-between", padding: "3px 0" }}><span>GST ({bill.gstRate}%)</span><span>{inr(bill.gstAmount)}</span></div>
            <div style={{ display: "flex", justifyContent: "space-between", borderTop: "1px solid #ddd", marginTop: 10, paddingTop: 10, fontWeight: 700, color: "#0F4B3A", fontSize: 16 }}>
              <span>TOTAL</span><span>{inr(bill.total)}</span>
            </div>
          </div>
        </div>

        {warrantyLines(bill).length > 0 && (
          <div style={{ border: "1px solid #f0d98c", background: "#fffbea", borderRadius: 8, padding: 14, marginTop: 20, fontSize: 12.5 }}>
            <b>Warranty Information</b>
            <div style={{ marginTop: 6, whiteSpace: "pre-line" }}>{warrantyLines(bill).join("\n")}</div>
          </div>
        )}
      </div>

      <div style={{ marginTop: "auto", paddingTop: 24, textAlign: "center", fontSize: 12.5, color: "#555" }}>
        <div>If you have any questions about this invoice, please contact us at {business?.phone || "N/A"}</div>
        <div style={{ fontWeight: 700, marginTop: 6 }}>Thank you!</div>
        <div style={{ textAlign: "right", marginTop: 40 }}>
          _______________________<br />
          Authorized Signatory<br />
          <b>{business?.name || "Business"}</b>
        </div>
      </div>
    </div>
  );
}

export default function Billing({ business }) {
  usePrintStyles();
  const printRoot = usePrintRoot();
  const previewRef = useRef(null);
  const [toastNode, showToast] = useToast();

  const [mode, setMode] = useState("list");
  const [bills, setBills] = useState([]);
  const [scooters, setScooters] = useState([]);
  const [loading, setLoading] = useState(true);
  const [deleting, setDeleting] = useState(null);
  const [search, setSearch] = useState("");
  const [filterDate, setFilterDate] = useState("");
  const [period, setPeriod] = useState(defaultPeriod()); // year filter

  const [draft, setDraft] = useState(emptyDraft(business));
  const [editingId, setEditingId] = useState(null);
  const [viewing, setViewing] = useState(null);
  const [saving, setSaving] = useState(false);
  const [spareParts, setSpareParts] = useState([]);   // stock from the Spare Parts tab
  const [origSpare, setOrigSpare] = useState({});       // qty of each part already on the bill being edited

  const loadBills = useCallback(
    () => api.get("/bills", { params: periodParams(period) }).then((res) => setBills(res.data)),
    [period]
  );

  const loadScooters = useCallback(() => api.get("/scooters").then((res) => setScooters(res.data)), []);

  const loadSpareParts = useCallback(
    () => api.get("/spare-parts").then((res) => setSpareParts(Array.isArray(res.data) ? res.data : [])).catch(() => {}),
    []
  );
  useEffect(() => { loadSpareParts(); }, [loadSpareParts]);
  useEffect(() => {
    const refresh = () => loadSpareParts();
    const events = ["sparepart:created", "sparepart:updated", "sparepart:deleted"];
    events.forEach((ev) => socket.on(ev, refresh));
    return () => events.forEach((ev) => socket.off(ev, refresh));
  }, [loadSpareParts]);

  // battery catalogue (pick a battery for each scooter on a sale bill)
  const [batteries, setBatteries] = useState([]);
  const loadBatteries = useCallback(
    () => api.get("/batteries").then((res) => setBatteries(Array.isArray(res.data) ? res.data : [])).catch(() => {}),
    []
  );
  useEffect(() => { loadBatteries(); }, [loadBatteries]);
  useEffect(() => {
    const refresh = () => loadBatteries();
    const events = ["battery:created", "battery:updated", "battery:deleted"];
    events.forEach((ev) => socket.on(ev, refresh));
    return () => events.forEach((ev) => socket.off(ev, refresh));
  }, [loadBatteries]);

  // bills reload when the year changes; scooters only load once
  useEffect(() => {
    setLoading(true);
    loadBills().finally(() => setLoading(false));
  }, [loadBills]);

  useEffect(() => { loadScooters(); }, [loadScooters]);

  useEffect(() => {
    const refresh = () => loadBills();
    const refreshScooters = () => loadScooters();
    socket.on("bill:created", refresh);
    socket.on("bill:updated", refresh);
    socket.on("bill:deleted", refresh);
    socket.on("scooter:created", refreshScooters);
    socket.on("scooter:updated", refreshScooters);
    socket.on("scooter:deleted", refreshScooters);
    return () => {
      socket.off("bill:created", refresh);
      socket.off("bill:updated", refresh);
      socket.off("bill:deleted", refresh);
      socket.off("scooter:created", refreshScooters);
      socket.off("scooter:updated", refreshScooters);
      socket.off("scooter:deleted", refreshScooters);
    };
  }, [loadBills, loadScooters]);

  const totals = useMemo(() => computeTotals(draft.items, draft.gstRate), [draft.items, draft.gstRate]);

  /* ----------------------------- actions ----------------------------- */
  const openCreate = () => { setDraft(emptyDraft(business)); setEditingId(null); setOrigSpare({}); loadSpareParts(); setMode("create"); };

  const openEdit = (bill) => {
    setDraft({
      date: (bill.date || "").slice(0, 10) || todayISO(),
      customerName: bill.customerName || "",
      customerPhone: bill.customerPhone || "",
      customerAddress: bill.customerAddress || "",
      customerAadhar: bill.customerAadhar || "",
      location: bill.location || "",
      type: bill.type || "sale",
      serviceDesc: bill.serviceDesc || "",
      items: (bill.items || []).map((it) => ({ ...emptyItem(), ...it })),
      gstRate: bill.gstRate ?? business?.gstRate ?? 18,
      paymentMode: bill.paymentMode || "Cash",
      motorWarranty: bill.motorWarranty ?? "12 Months",
      batteryWarranty: bill.batteryWarranty ?? "18 Months",
      warrantyNote: bill.warrantyNote || "",
      freeService: bill.freeService || "",
      noInvoice: !!bill.noInvoice,
    });
    setEditingId(bill._id);
    // parts already on this bill were taken out of stock earlier, so they stay available while editing
    const orig = {};
    (bill.items || []).forEach((it) => { if (it.sparePart) orig[it.sparePart] = (orig[it.sparePart] || 0) + Number(it.qty || 0); });
    setOrigSpare(orig);
    loadSpareParts();
    setMode("edit"); // internal state switch only, never a URL route, so this can't 404
  };

  const openView = (bill) => { setViewing(bill); setMode("view"); };
  const backToList = () => { setMode("list"); setViewing(null); loadBills(); };

  const addItem = (scooterId) => {
    const sc = scooters.find((s) => s._id === scooterId);
    if (!sc) return;
    setDraft((d) => ({
      ...d,
      items: [...d.items, {
        ...emptyItem(),
        scooter: sc._id, name: sc.name, chassisNo: sc.chassisNo, motorNo: sc.motorNo,
        warranty: "",
        scooterPrice: Number(sc.scooterPrice) || 0,
        batteryType: "", batteryPrice: 0,
        actualPrice: 0, sellingPrice: 0, qty: 1,
      }],
    }));
  };
  /* ---------------- battery from catalogue (sale bills) ---------------- */
  const pickBattery = (idx, id) => {
    const b = batteries.find((x) => x._id === id);
    setDraft((d) => ({
      ...d,
      items: d.items.map((it, i) => {
        if (i !== idx) return it;
        if (!b) return { ...it, battery: null, batteryNo: "", batteryType: "", batteryPrice: 0 };
        return {
          ...it,
          battery: b._id,
          batteryNo: b.batteryNo || "",
          batteryType: [b.name, b.spec].filter(Boolean).join(" · "),
          batteryPrice: Number(b.batteryPrice) || 0,
        };
      }),
    }));
  };

  /* ---------------- spare parts (repair bills) ---------------- */
  // how many units of this part can still go on the bill (stock + what this bill already holds - other lines)
  const availableFor = (it, idx) => {
    const part = spareParts.find((p) => p._id === it.sparePart);
    if (!part) return 9999;
    const others = draft.items.reduce((sum, x, i) => (i !== idx && x.sparePart === it.sparePart ? sum + Number(x.qty || 0) : sum), 0);
    return Math.max(0, Number(part.qty || 0) + (origSpare[it.sparePart] || 0) - others);
  };

  const leftInStock = (part) => {
    const used = draft.items.reduce((sum, x) => (x.sparePart === part._id ? sum + Number(x.qty || 0) : sum), 0);
    return Number(part.qty || 0) + (origSpare[part._id] || 0) - used;
  };

  const addSparePart = (partId) => {
    const part = spareParts.find((p) => p._id === partId);
    if (!part) return;
    const existingIdx = draft.items.findIndex((it) => it.sparePart === partId);
    if (existingIdx >= 0) {
      const it = draft.items[existingIdx];
      const max = availableFor(it, existingIdx);
      if (Number(it.qty || 1) >= max) return showToast(`Only ${max} in stock`, "error");
      updateItem(existingIdx, "qty", Number(it.qty || 1) + 1);
      return;
    }
    if (leftInStock(part) <= 0) return showToast("This part is out of stock", "error");
    setDraft((d) => ({
      ...d,
      items: [...d.items, {
        ...emptyItem(),
        sparePart: part._id,
        name: part.name,
        description: part.partNumber ? `Part # ${part.partNumber}` : "",
        actualPrice: Number(part.costPrice) || 0,
        sellingPrice: Number(part.sellingPrice) || 0,
        qty: 1,
      }],
    }));
  };

  const setQty = (idx, raw) => {
    const it = draft.items[idx];
    let n = Math.max(1, Math.floor(Number(raw)) || 1);
    if (it.sparePart) {
      const max = availableFor(it, idx);
      if (n > max) { n = Math.max(1, max); showToast(`Only ${max} in stock`, "error"); }
    }
    updateItem(idx, "qty", n);
  };

  const removeItem = (idx) => setDraft((d) => ({ ...d, items: d.items.filter((_, i) => i !== idx) }));
  const updateItem = (idx, field, value) => setDraft((d) => ({
    ...d,
    items: d.items.map((it, i) => (i === idx ? { ...it, [field]: value } : it)),
  }));

  const addServiceCharge = () => setDraft((d) => ({
    ...d,
    items: [...d.items, { ...emptyItem(), name: d.type === "repair" ? "Repair charge" : "Service charge", actualPrice: 0, sellingPrice: 0, qty: 1 }],
  }));

  const buildPayload = () => ({
    date: draft.date,
    customerName: draft.customerName,
    customerPhone: draft.customerPhone,
    customerAddress: draft.customerAddress,
    customerAadhar: draft.customerAadhar,
    location: draft.location,
    type: draft.type,
    serviceDesc: draft.serviceDesc,
    items: draft.items,
    gstRate: Number(draft.gstRate) || 0,
    paymentMode: draft.paymentMode,
    motorWarranty: draft.motorWarranty.trim(),
    batteryWarranty: draft.batteryWarranty.trim(),
    warrantyNote: draft.warrantyNote.trim(),
    freeService: draft.freeService.trim(),
    noInvoice: !!draft.noInvoice,
  });

  const removeSoldScootersFromCatalogue = async (items) => {
    const soldScooterIds = (items || []).filter((it) => it.scooter).map((it) => it.scooter);
    if (soldScooterIds.length === 0) return;
    await Promise.all(soldScooterIds.map((id) => api.delete(`/scooters/${id}`).catch(() => {})));
    loadScooters();
  };

  // batteries picked from the catalogue leave it once the bill is created (same as scooters)
  const removeSoldBatteriesFromCatalogue = async (items) => {
    const ids = (items || []).filter((it) => it.battery).map((it) => it.battery);
    if (ids.length === 0) return;
    await Promise.all(ids.map((id) => api.delete(`/batteries/${id}`).catch(() => {})));
    loadBatteries();
  };

  const saveBill = async (e) => {
    e.preventDefault();
    if (!draft.customerName || !draft.customerPhone) {
      showToast("Please fill customer name and phone number", "error");
      return;
    }
    if (draft.items.length === 0) {
      showToast("Add at least one item to the bill", "error");
      return;
    }
    if (draft.items.some((it) => !it.name || !it.sellingPrice)) {
      showToast("Every item needs a name and a price", "error");
      return;
    }
    const overIdx = draft.items.findIndex((it, i) => it.sparePart && Number(it.qty || 1) > availableFor(it, i));
    if (overIdx >= 0) {
      showToast(`Not enough stock for ${draft.items[overIdx].name}`, "error");
      return;
    }
    setSaving(true);
    try {
      const payload = buildPayload();
      let res;
      if (mode === "edit" && editingId) {
        res = await api.put(`/bills/${editingId}`, payload);
        showToast("Bill updated");
      } else {
        res = await api.post("/bills", payload);
        showToast("Bill created");
        await removeSoldScootersFromCatalogue(draft.items);
        await removeSoldBatteriesFromCatalogue(draft.items);
      }
      setViewing(res.data);
      setMode("view");
      loadBills();
      loadSpareParts();
    } catch (err) {
      showToast(err.response?.data?.message || "Failed to save bill", "error");
    } finally {
      setSaving(false);
    }
  };

  const deleteBill = async (id) => {
    if (!window.confirm("Permanently delete this bill?")) return;
    setDeleting(id);
    try {
      await api.delete(`/bills/${id}`);
      showToast("Bill deleted");
      loadBills();
    } catch (err) {
      showToast(err.response?.data?.message || "Failed to delete bill", "error");
    } finally {
      setDeleting(null);
    }
  };

  const shareWhatsApp = (bill) => {
    let text = `*${business?.name || "Invoice"}*\n${business?.address || ""}\nPh: ${business?.phone || ""}\n`;
    if (business?.gstin) text += `GSTIN: ${business.gstin}\n`;
    text += `\n🧾 *${bill.invoiceNumber ? "INVOICE" : "BILL"}* ${bill.invoiceNumber || ""}\nDate: ${fmtDate(bill.date)}\n\n`;
    text += `*Customer*\nName: ${bill.customerName || "Walk-in"}\nPhone: ${bill.customerPhone || "N/A"}\n`;
    if (bill.customerAadhar) text += `Aadhar: ${bill.customerAadhar}\n`;
    if (bill.customerAddress) text += `Address: ${bill.customerAddress}\n`;
    text += `\n*Items*\n`;
    (bill.items || []).forEach((it, i) => {
      const unitPrice = Number(it.sellingPrice || 0);
      text += `\n${i + 1}. *${it.name}*\nQty: ${it.qty}\nPrice: ${inr(unitPrice)} (GST incl.)\nAmount: ${inr(unitPrice * it.qty)}\n`;
      if (it.model) text += `Model: ${it.model}\n`;
      if (it.color) text += `Color: ${it.color}\n`;
      if (it.batteryType) text += `Battery: ${it.batteryType}\n`;
      if (it.batteryNo) text += `Battery No: ${it.batteryNo}\n`;
      if (it.chassisNo) text += `Chassis No: ${it.chassisNo}\n`;
      if (it.motorNo) text += `Motor No: ${it.motorNo}\n`;
    });
    text += `\n*Payment:* ${(bill.paymentMode || "Cash").toUpperCase()}\n`;
    text += `Subtotal: ${inr(bill.subtotal)}\nGST (${bill.gstRate}%): ${inr(bill.gstAmount)}\n*TOTAL: ${inr(bill.total)}*\n`;
    if (bill.serviceDesc) text += `\n*Notes*\n${bill.serviceDesc}\n`;
    const wl = warrantyLines(bill);
    if (wl.length) text += `\n*Warranty*\n${wl.join("\n")}\n`;
    text += `\nThank you for your business! 🙏`;

    const phone = (bill.customerPhone || "").replace(/\D/g, "");
    window.open(phone ? `https://wa.me/${phone}?text=${encodeURIComponent(text)}` : `https://wa.me/?text=${encodeURIComponent(text)}`, "_blank");
  };

  const downloadPDF = async (bill) => {
    const node = previewRef.current;
    if (!node) return showToast("Invoice element not found", "error");
    showToast("Generating PDF…");
    try {
      const [{ default: jsPDF }, { default: html2canvas }] = await Promise.all([import("jspdf"), import("html2canvas")]);
      const canvas = await html2canvas(node, { scale: 2, useCORS: true, backgroundColor: "#ffffff" });

      const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
      const pageW = 210, pageH = 297, margin = 8;
      const maxW = pageW - margin * 2, maxH = pageH - margin * 2;

      const ratio = canvas.width / canvas.height;
      let w = maxW, h = w / ratio;
      if (h > maxH) { h = maxH; w = h * ratio; }
      const x = (pageW - w) / 2, y = margin;

      const imgData = canvas.toDataURL("image/jpeg", 0.95);
      pdf.addImage(imgData, "JPEG", x, y, w, h);

      const customerName = (bill.customerName || "Customer").replace(/[^a-zA-Z0-9]/g, "_");
      pdf.save(`Invoice_${customerName}_${bill.invoiceNumber || "Invoice"}.pdf`);
      showToast("PDF downloaded successfully");
    } catch (error) {
      console.error("PDF error:", error);
      showToast("Failed to download PDF", "error");
    }
  };

  /* ============================= LIST ============================= */
  if (mode === "list") {
    const filtered = bills.filter((b) => {
      const q = search.toLowerCase();
      const matchSearch = (b.customerName || "").toLowerCase().includes(q) || (b.invoiceNumber || "").toLowerCase().includes(q);
      const matchDate = !filterDate || new Date(b.date).toDateString() === new Date(filterDate).toDateString();
      return matchSearch && matchDate;
    });

    return (
      <div>
        <PeriodPicker period={period} setPeriod={setPeriod} />

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, marginBottom: 16 }}>
          <span style={{ background: "rgba(196,241,53,0.12)", color: "#C4F135", padding: "3px 10px", borderRadius: 20, fontSize: 12, fontWeight: 700 }}>
            {bills.length} total
          </span>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button onClick={openCreate} style={S.primaryBtn}><Plus size={16} /> New bill</button>
            <button onClick={() => { setLoading(true); loadBills().finally(() => setLoading(false)); }} style={S.ghostBtn}>
              <RefreshCw size={15} /> Refresh
            </button>
          </div>
        </div>

        <div style={{ display: "flex", gap: 10, marginBottom: 16, flexWrap: "wrap" }}>
          <div style={{ ...S.searchBox, flex: 1, minWidth: 180 }}>
            <Search size={15} color="#5A616F" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search customer or invoice no." style={S.searchInput} />
          </div>
          <input type="date" value={filterDate} onChange={(e) => setFilterDate(e.target.value)} style={{ ...S.input, width: 170 }} />
        </div>

        {loading ? <Empty text="Loading bills…" /> : filtered.length === 0 ? <Empty text="No bills found." /> : (
          <div style={{ ...S.card, padding: 0, overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13, minWidth: 560 }}>
              <thead>
                <tr style={{ color: "#8B93A1", textAlign: "left" }}>
                  <th style={S.th}>Invoice</th><th style={S.th}>Customer</th><th style={S.th}>Type</th>
                  <th style={S.th}>Date</th><th style={{ ...S.th, textAlign: "right" }}>Total</th><th style={{ ...S.th, textAlign: "center" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((b) => (
                  <tr key={b._id} style={{ borderTop: "1px solid #232833" }}>
                    <td style={{ ...S.td, fontFamily: "'JetBrains Mono',monospace" }}>{b.invoiceNumber || <span style={{ color: "#5A616F", fontFamily: "'Inter',sans-serif" }}>No number</span>}</td>
                    <td style={S.td}>{b.customerName || "Walk-in"}</td>
                    <td style={S.td}>{b.type}</td>
                    <td style={S.td}>{fmtDate(b.date)}</td>
                    <td style={{ ...S.td, textAlign: "right", fontFamily: "'JetBrains Mono',monospace", color: "#C4F135", fontWeight: 700 }}>{inr(b.total)}</td>
                    <td style={{ ...S.td, textAlign: "center" }}>
                      <div style={{ display: "flex", gap: 6, justifyContent: "center" }}>
                        <button onClick={() => openView(b)} style={S.iconBtn}><Eye size={14} /></button>
                        <button onClick={() => openEdit(b)} style={S.iconBtn}><Pencil size={14} /></button>
                        <button disabled={deleting === b._id} onClick={() => deleteBill(b._id)} style={{ ...S.iconBtn, color: "#FF6B6B", opacity: deleting === b._id ? 0.5 : 1 }}>
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {toastNode}
      </div>
    );
  }

  /* ========================= CREATE / EDIT ========================= */
  if (mode === "create" || mode === "edit") {
    return (
      <div style={{ maxWidth: 680 }}>
        <button onClick={() => setMode("list")} style={{ ...S.ghostBtn, marginBottom: 16 }}>
          <ArrowLeft size={15} /> Back
        </button>

        <form onSubmit={saveBill} style={S.card}>
          <div style={S.cardTitle}>👤 Customer details</div>
          <div style={{ ...S.formGrid, marginTop: 10, marginBottom: 20 }}>
            <div style={{ display: "flex", gap: 10 }}>
              <Field label="Customer name *" value={draft.customerName} onChange={(v) => setDraft((d) => ({ ...d, customerName: v }))} placeholder="Customer name" />
              <Field label="Phone *" value={draft.customerPhone} onChange={(v) => setDraft((d) => ({ ...d, customerPhone: v }))} placeholder="98765 43210" />
            </div>
            <Field label="Address" value={draft.customerAddress} onChange={(v) => setDraft((d) => ({ ...d, customerAddress: v }))} placeholder="Customer address" />
            <div style={{ display: "flex", gap: 10 }}>
              <Field label="Aadhar number" value={draft.customerAadhar} onChange={(v) => setDraft((d) => ({ ...d, customerAadhar: v }))} placeholder="XXXX XXXX XXXX" />
              <Field label="Location / branch" value={draft.location} onChange={(v) => setDraft((d) => ({ ...d, location: v }))} placeholder="e.g. Main Showroom" />
            </div>
            <div style={{ display: "flex", gap: 10 }}>
              <Field label="Date" type="date" value={draft.date} onChange={(v) => setDraft((d) => ({ ...d, date: v }))} />
              <div style={{ flex: 1 }}>
                <label style={S.fieldLabel}>Bill type</label>
                <select value={draft.type} onChange={(e) => {
                  const t = e.target.value;
                  setDraft((d) => {
                    const isDefault = d.motorWarranty === "12 Months" && d.batteryWarranty === "18 Months";
                    const isEmpty = !d.motorWarranty && !d.batteryWarranty;
                    const w = t !== "sale" && isDefault ? { motorWarranty: "", batteryWarranty: "" }
                      : t === "sale" && isEmpty ? { motorWarranty: "12 Months", batteryWarranty: "18 Months" } : {};
                    return { ...d, type: t, ...w };
                  });
                }} style={S.input}>
                  <option value="sale">Sale</option><option value="service">Service</option><option value="repair">Repair</option>
                </select>
              </div>
            </div>
          </div>
          <label style={{
            display: "flex", alignItems: "flex-start", gap: 10, padding: "10px 12px", marginBottom: 16, cursor: "pointer", borderRadius: 10,
            border: "1px solid " + (draft.noInvoice ? "#C4F135" : "#2A2F3A"),
            background: draft.noInvoice ? "rgba(196,241,53,0.06)" : "#171B23",
          }}>
            <input
              type="checkbox"
              checked={!!draft.noInvoice}
              onChange={(e) => setDraft((d) => ({ ...d, noInvoice: e.target.checked }))}
              style={{ marginTop: 2, accentColor: "#C4F135", width: 16, height: 16, flexShrink: 0 }}
            />
            <div>
              <div style={{ fontSize: 13, fontWeight: 700 }}>Add bill without invoice number</div>
              <div style={{ fontSize: 11.5, color: "#8B93A1", marginTop: 2 }}>
                No INV / SRV / RPR number is generated and the numbering sequence is not used.
              </div>
            </div>
          </label>


          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div style={S.cardTitle}>📦 {draft.type === "sale" ? "Products" : draft.type === "repair" ? "Repair items" : "Service items"}</div>
          </div>
          <div style={{ marginTop: 10, display: "flex", gap: 8, flexWrap: "wrap" }}>
            {draft.type === "sale" && (
              <select onChange={(e) => { if (e.target.value) { addItem(e.target.value); e.target.value = ""; } }} style={{ ...S.input, flex: 1, minWidth: 200 }} defaultValue="">
                <option value="" disabled>
                  {scooters.length === 0 ? "No scooters in stock" : "Add scooter from catalogue…"}
                </option>
                {scooters.map((s) => <option key={s._id} value={s._id}>{s.name} — {inr(s.scooterPrice)}</option>)}
              </select>
            )}
            {draft.type === "repair" && (
              <select onChange={(e) => { if (e.target.value) { addSparePart(e.target.value); e.target.value = ""; } }} style={{ ...S.input, flex: 1, minWidth: 200 }} defaultValue="">
                <option value="" disabled>
                  {spareParts.filter((p) => leftInStock(p) > 0).length === 0 ? "No spare parts in stock" : "Add spare part from stock…"}
                </option>
                {spareParts.filter((p) => leftInStock(p) > 0).map((p) => (
                  <option key={p._id} value={p._id}>
                    {p.name}{p.partNumber ? ` (${p.partNumber})` : ""} — {leftInStock(p)} in stock — {inr(p.sellingPrice)}
                  </option>
                ))}
              </select>
            )}
            {draft.type !== "sale" && (
              <button type="button" onClick={addServiceCharge} style={S.ghostBtn}><Plus size={14} /> Add {draft.type === "repair" ? "labour / other" : draft.type} item</button>
            )}
          </div>

          {/* One description field for the whole bill */}
          {draft.type !== "sale" && (
            <div style={{ marginTop: 10 }}>
              <label style={{ fontSize: 11, color: "#8B93A1", display: "block", marginBottom: 4 }}>Describe the work done (optional)</label>
              <textarea value={draft.serviceDesc} onChange={(e) => setDraft((d) => ({ ...d, serviceDesc: e.target.value }))} placeholder={draft.type === "repair" ? "e.g. Replaced front brake pads" : "e.g. Routine service and inspection"} rows={2} style={S.input} />
            </div>
          )}

          {draft.items.map((it, idx) => (
            <div key={idx} style={{ background: "#12151A", border: "1px solid #232833", borderRadius: 10, padding: 12, marginTop: 10 }}>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 8 }}>
                <b style={{ fontSize: 13 }}>
                  {draft.type === "sale" ? `Item ${idx + 1}${it.scooter ? " · from catalogue" : ""}` : `${draft.type === "repair" ? "Repair" : "Service"} item ${idx + 1}`}
                </b>
                <button type="button" onClick={() => removeItem(idx)} style={{ background: "none", border: "none", color: "#FF6B6B", cursor: "pointer" }}><Trash2 size={14} /></button>
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
                <div style={{ flex: 2, minWidth: 140 }}>
                  <input value={it.name} onChange={(e) => updateItem(idx, "name", e.target.value)} placeholder={draft.type === "sale" ? "Item name *" : `${draft.type === "repair" ? "Repair" : "Service"} name *`} style={S.input} />
                </div>
                <div style={{ width: 70 }}>
                  <input type="number" min="1" value={it.qty} onChange={(e) => setQty(idx, e.target.value)} max={it.sparePart ? availableFor(it, idx) : undefined} placeholder="Qty" style={S.input} />
                </div>
              </div>
              {draft.type === "sale" && (
                <>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
                    <input value={it.chassisNo} onChange={(e) => updateItem(idx, "chassisNo", e.target.value)} placeholder="Chassis no." style={{ ...S.input, flex: 1, minWidth: 120 }} />
                    <input value={it.motorNo} onChange={(e) => updateItem(idx, "motorNo", e.target.value)} placeholder="Motor no." style={{ ...S.input, flex: 1, minWidth: 120 }} />
                  </div>
                  <div style={{ marginBottom: 10 }}>
                    <label style={{ fontSize: 11, color: "#8B93A1", display: "block", marginBottom: 4 }}>Warranty</label>
                    <input value={it.warranty} onChange={(e) => updateItem(idx, "warranty", e.target.value)} placeholder="e.g. 12 months" style={S.input} />
                  </div>

                  {/* Scooter price — catalogue reference only, never copied into Selling price */}
                  {Number(it.scooterPrice) > 0 && (
                    <div style={{ marginBottom: 10 }}>
                      <label style={{ fontSize: 11, color: "#8B93A1", display: "block", marginBottom: 4 }}>Scooter price (catalogue reference)</label>
                      <div style={{ ...S.input, background: "#171B23", color: "#8B93A1", display: "flex", alignItems: "center" }}>{inr(it.scooterPrice)}</div>
                    </div>
                  )}

                  <div style={{ marginBottom: 10 }}>
                    <div style={{ fontSize: 10.5, color: "#5A616F", fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.4, marginBottom: 5 }}>Battery (this sale)</div>
                    <select value={it.battery || ""} onChange={(e) => pickBattery(idx, e.target.value)} style={{ ...S.input, marginBottom: 8 }}>
                      <option value="">{batteries.length === 0 ? "No batteries in catalogue — type below" : "Select battery from catalogue…"}</option>
                      {it.battery && !batteries.some((b) => b._id === it.battery) && (
                        <option value={it.battery}>{it.batteryType || "Selected battery"}</option>
                      )}
                      {batteries
                        .filter((b) => !draft.items.some((x, i) => i !== idx && x.battery === b._id))
                        .map((b) => (
                          <option key={b._id} value={b._id}>
                            {b.name}{b.spec ? ` · ${b.spec}` : ""}{b.batteryNo ? ` · #${b.batteryNo}` : ""}{Number(b.batteryPrice) > 0 ? ` — ${inr(b.batteryPrice)}` : ""}
                          </option>
                        ))}
                    </select>
                    <input value={it.batteryNo || ""} onChange={(e) => updateItem(idx, "batteryNo", e.target.value)} placeholder="Battery no. (optional)" style={{ ...S.input, marginBottom: 8 }} />
                    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                      <div>
                        <label style={{ fontSize: 11, color: "#8B93A1", display: "block", marginBottom: 4 }}>Battery info</label>
                        <input value={it.batteryType} onChange={(e) => updateItem(idx, "batteryType", e.target.value)} placeholder="e.g. 60V 30Ah Lithium" style={S.input} />
                      </div>
                      <div>
                        <label style={{ fontSize: 11, color: "#8B93A1", display: "block", marginBottom: 4 }}>Battery price (GST incl.)</label>
                        <input type="number" value={it.batteryPrice} onChange={(e) => updateItem(idx, "batteryPrice", Number(e.target.value) || 0)} placeholder="0" style={S.input} />
                      </div>
                    </div>
                  </div>

                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(110px,1fr))", gap: 6, marginBottom: 10 }}>
                    {VEHICLE_SPEC_FIELDS.filter(([field]) => field !== "batteryType").map(([field, label]) => (
                      <input key={field} value={it[field]} onChange={(e) => updateItem(idx, field, e.target.value)} placeholder={label} style={{ ...S.input, fontSize: 12, padding: "7px 9px" }} />
                    ))}
                  </div>
                </>
              )}

              <div style={{ marginBottom: 4 }}>
                <div style={{ fontSize: 10.5, color: "#5A616F", fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.4, marginBottom: 5 }}>Pricing (per unit)</div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <div style={{ flex: 1, minWidth: 130 }}>
                    <label style={{ fontSize: 11, color: "#8B93A1", display: "block", marginBottom: 4 }}>Actual (cost) price</label>
                    <input type="number" value={it.actualPrice} onChange={(e) => updateItem(idx, "actualPrice", Number(e.target.value) || 0)} placeholder="0" style={S.input} />
                  </div>
                  <div style={{ flex: 1, minWidth: 130 }}>
                    <label style={{ fontSize: 11, color: "#C4F135", display: "block", marginBottom: 4 }}>Selling price (GST incl.) *</label>
                    <input type="number" value={it.sellingPrice} onChange={(e) => updateItem(idx, "sellingPrice", Number(e.target.value) || 0)} placeholder="0" style={S.input} />
                  </div>
                </div>
                <div style={{ fontSize: 10.5, color: "#5A616F", marginTop: 4 }}>The bill amount for this item is Selling price × Qty.</div>
              </div>

              {it.battery && (
                <div style={{ marginTop: 8, fontSize: 11, color: "#8FAE2A" }}>
                  This battery will be removed from the battery catalogue once the bill is created.
                </div>
              )}

              {it.sparePart && (
                <div style={{ marginTop: 8, fontSize: 11, color: "#8FAE2A" }}>
                  Spare part · {availableFor(it, idx)} available. Stock reduces by {it.qty || 1} when the bill is saved.
                </div>
              )}

              {it.scooter && (
                <div style={{ marginTop: 8, fontSize: 11, color: "#8FAE2A" }}>
                  This item will be removed from the catalogue once the bill is created.
                </div>
              )}
            </div>
          ))}
          <div style={{ marginTop: 18, borderTop: "1px solid #2A2F3A", paddingTop: 14 }}>
            <div style={S.cardTitle}>🛡️ Warranty (printed on this invoice)</div>
            <datalist id="warranty-options">
              {WARRANTY_OPTIONS.map((o) => <option key={o} value={o} />)}
            </datalist>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 8 }}>
              <div style={{ flex: 1, minWidth: 160 }}>
                <label style={S.fieldLabel}>Motor, Controller & Charger</label>
                <input list="warranty-options" value={draft.motorWarranty} onChange={(e) => setDraft((d) => ({ ...d, motorWarranty: e.target.value }))} placeholder="e.g. 12 Months" style={S.input} />
              </div>
              <div style={{ flex: 1, minWidth: 160 }}>
                <label style={S.fieldLabel}>Battery</label>
                <input list="warranty-options" value={draft.batteryWarranty} onChange={(e) => setDraft((d) => ({ ...d, batteryWarranty: e.target.value }))} placeholder="e.g. 18 Months" style={S.input} />
              </div>
              <div style={{ flex: 1, minWidth: 160 }}>
                <label style={S.fieldLabel}>Free service period</label>
                <input list="warranty-options" value={draft.freeService} onChange={(e) => setDraft((d) => ({ ...d, freeService: e.target.value }))} placeholder="e.g. 6 Months" style={S.input} />
              </div>
            </div>
            <div style={{ marginTop: 10 }}>
              <label style={S.fieldLabel}>Extra warranty note (optional)</label>
              <textarea value={draft.warrantyNote} onChange={(e) => setDraft((d) => ({ ...d, warrantyNote: e.target.value }))} placeholder="e.g. Free service for 6 months, tyres not covered" rows={2} style={S.input} />
            </div>
            <div style={{ fontSize: 10.5, color: "#5A616F", marginTop: 4 }}>Type any period or pick one. Leave a box empty to hide that line on the invoice.</div>
          </div>


          <div style={{ display: "flex", gap: 10, marginTop: 18 }}>
            <div style={{ flex: 1 }}>
              <label style={S.fieldLabel}>Payment mode</label>
              <select value={draft.paymentMode} onChange={(e) => setDraft((d) => ({ ...d, paymentMode: e.target.value }))} style={S.input}>
                <option>Cash</option><option>UPI</option><option>Card</option><option>Bank Transfer</option><option>EMI</option>
              </select>
            </div>
            <Field label="GST rate %" value={String(draft.gstRate)} onChange={(v) => setDraft((d) => ({ ...d, gstRate: v.replace(/[^0-9.]/g, "") }))} placeholder="18" />
          </div>

          <div style={{ marginTop: 18, borderTop: "1px solid #2A2F3A", paddingTop: 14 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 6, color: "#8B93A1", fontSize: 12.5, marginBottom: 8 }}>
              <Calculator size={13} /> Bill summary (prices are GST-inclusive)
            </div>
            <div style={S.rowLine}><span style={{ color: "#8B93A1", fontSize: 13 }}>Subtotal (excl. GST)</span><span style={{ fontFamily: "'JetBrains Mono',monospace" }}>{inr(totals.subtotal)}</span></div>
            <div style={S.rowLine}><span style={{ color: "#8B93A1", fontSize: 13 }}>GST ({draft.gstRate}%, included)</span><span style={{ fontFamily: "'JetBrains Mono',monospace" }}>{inr(totals.gstAmount)}</span></div>
            <div style={{ ...S.rowLine, borderTop: "1px solid #2A2F3A", paddingTop: 8, marginTop: 4 }}>
              <span style={{ fontWeight: 700 }}>Grand total</span>
              <span style={{ fontFamily: "'JetBrains Mono',monospace", fontWeight: 700, color: "#C4F135", fontSize: 17 }}>{inr(totals.total)}</span>
            </div>
          </div>

          <button type="submit" disabled={saving} style={{ ...S.primaryBtn, width: "100%", marginTop: 18, opacity: saving ? 0.6 : 1 }}>
            <Check size={16} /> {saving ? (mode === "edit" ? "Updating…" : "Creating…") : (mode === "edit" ? "Update bill" : "Create bill")}
          </button>
        </form>
        {toastNode}
      </div>
    );
  }

  /* ============================= VIEW ============================= */
  const bill = viewing;
  if (!bill) { setMode("list"); return null; }

  return (
    <div>
      <div className="no-print" style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: 10, marginBottom: 16 }}>
        <button onClick={backToList} style={S.ghostBtn}><ArrowLeft size={15} /> Back</button>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button onClick={() => openEdit(bill)} style={S.ghostBtn}><Pencil size={14} /> Edit Bill</button>
          <button onClick={() => shareWhatsApp(bill)} style={{ ...S.primaryBtn, background: "#25D366", color: "#fff" }}><MessageCircle size={15} /> WhatsApp</button>
          <button onClick={() => downloadPDF(bill)} style={{ ...S.primaryBtn, background: "#3D8BFD", color: "#fff" }}><Download size={15} /> Download PDF</button>
          <button onClick={() => window.print()} style={{ ...S.primaryBtn, background: "#12151A", color: "#fff", border: "1px solid #2A2F3A" }}><Printer size={14} /> Print Bill</button>
        </div>
      </div>

      {/* On-screen copy — also the PDF capture target via previewRef */}
      <InvoiceCard bill={bill} business={business} innerRef={previewRef} />

      {/* Print-only copy, portaled outside #root so no app layout leaks into the printed page */}
      {printRoot && createPortal(<InvoiceCard bill={bill} business={business} forPrint />, printRoot)}

      {toastNode}
    </div>
  );
}

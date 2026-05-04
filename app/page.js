"use client";

import { useState, useRef, useEffect } from "react";
import { login, logout, checkAuth, getAppData, saveCompanyData, saveInvoiceData } from "./actions";

const CO_STORE_KEY  = "billing-co-v1";
const INV_STORE_KEY = "billing-invoices-v1";
const CTR_STORE_KEY = "billing-counter-v1";

const pad6  = (n) => String(n).padStart(6, "0");
const fmt   = (n) => Number(n || 0).toFixed(2);

// Amount = Qty × Rate (exact, no intermediate rounding)
const lineAmt    = (it) => (Number(it.qty) || 0) * (Number(it.rate) || 0);
const grandTotal = (items) => (items || []).reduce((a, it) => a + lineAmt(it), 0);

function watermark(text) {
  const t = String(text || "").slice(0, 20).replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  // Scaled down by 50% for smaller, repeating watermark
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="110" height="80"><text x="55" y="38" text-anchor="middle" dominant-baseline="middle" fill="#0f2744" opacity="0.045" font-size="9" font-weight="700" transform="rotate(-30 55 38)">${t}</text></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

function numWords(n) {
  const a = ["","One","Two","Three","Four","Five","Six","Seven","Eight","Nine","Ten","Eleven","Twelve","Thirteen","Fourteen","Fifteen","Sixteen","Seventeen","Eighteen","Nineteen"];
  const b = ["","","Twenty","Thirty","Forty","Fifty","Sixty","Seventy","Eighty","Ninety"];
  const w = (x) => {
    if (!x) return "";
    if (x < 20) return a[x] + " ";
    if (x < 100) return b[Math.floor(x/10)] + " " + (x%10 ? a[x%10]+" " : "");
    if (x < 1000) return a[Math.floor(x/100)] + " Hundred " + w(x%100);
    if (x < 100000) return w(Math.floor(x/1000)) + "Thousand " + w(x%1000);
    if (x < 10000000) return w(Math.floor(x/100000)) + "Lakh " + w(x%100000);
    return w(Math.floor(x/10000000)) + "Crore " + w(x%10000000);
  };
  const rs = Math.floor(n), ps = Math.round((n - rs) * 100);
  return (w(rs) || "Zero ").trim() + " Rupees" + (ps ? " and " + w(ps).trim() + " Paise" : "") + " Only";
}

function printPdfTitle(coName, invNo) {
  const n = String(coName || "Invoice").replace(/[<>"/\\|?*]+/g, "").trim().slice(0, 42);
  return `${n || "Invoice"}-INV-${String(invNo).replace(/\s+/g, "-")}`;
}

const uid     = () => Math.random().toString(36).slice(2) + Date.now().toString(36);
const ni      = () => ({ id: uid(), desc: "", qty: 1, rate: "" });
const mkBlank = (num) => ({
  no: pad6(num),
  date: new Date().toISOString().split("T")[0],
  po: "",
  engineNo: "", engineKva: "", chNo: "",
  receiverName: "", remark: "",
  cust: { name: "", addr: "", gst: "", pan: "", ph: "" },
  items: [ni()],
  notes: "",
  sig: null,
});

const toBase64 = (file, cb) => {
  const r = new FileReader();
  r.onload = (e) => cb(e.target.result);
  r.readAsDataURL(file);
};

const makeQR = (amt, upi, name, no) => {
  if (!upi || !upi.trim()) return null;
  const data = `upi://pay?pa=${encodeURIComponent(upi.trim())}&pn=${encodeURIComponent(name)}&am=${Number(amt).toFixed(2)}&tn=${encodeURIComponent(no)}&cu=INR`;
  return `https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=${encodeURIComponent(data)}&ecc=M`;
};

const G = {
  card:  { background: "#fff", border: "1px solid #e2e8f0", borderRadius: 12, padding: "18px 22px", marginBottom: 16 },
  label: { fontSize: 10, fontWeight: 700, color: "#94a3b8", textTransform: "uppercase", letterSpacing: "0.07em", display: "block", marginBottom: 5 },
  input: { width: "100%", padding: "8px 11px", border: "1.5px solid #e2e8f0", borderRadius: 8, fontSize: 13, color: "#1e293b", background: "#fff", fontFamily: "inherit" },
  btn:   (bg, cl = "#fff") => ({ padding: "9px 18px", background: bg, color: cl, border: "none", borderRadius: 8, fontSize: 13, fontWeight: 700, cursor: "pointer" }),
};

const noSuggest = { autoComplete: "off", spellCheck: false, "data-gramm": "false" };

function Field({ label, nameKey, ph = "", type = "text", value, onChange }) {
  return (
    <div style={{ marginBottom: 12 }}>
      <label style={G.label}>{label}</label>
      <input {...noSuggest} style={G.input} type={type} value={value ?? ""} placeholder={ph || label} onChange={(e) => onChange(nameKey, e.target.value)} />
    </div>
  );
}

function UploadZone({ field, label, current, inputRef, onChange }) {
  return (
    <div style={{ marginBottom: 16 }}>
      <label style={G.label}>{label}</label>
      <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <button type="button" onClick={() => inputRef.current.click()} style={{ ...G.btn("#f1f5f9", "#475569"), border: "1.5px dashed #cbd5e1", padding: "10px 16px" }}>
          📁 {current ? "Change" : "Upload"} {label}
        </button>
        {current ? (
          <>
            <img src={current} alt={label} style={{ maxHeight: 50, maxWidth: 160, objectFit: "contain", borderRadius: 6, border: "1px solid #e2e8f0" }} />
            <button type="button" onClick={() => onChange(field, null)} style={{ ...G.btn("#fee2e2", "#ef4444"), padding: "6px 12px", fontSize: 11 }}>✕ Remove</button>
          </>
        ) : (
          <span style={{ fontSize: 12, color: "#94a3b8" }}>No file chosen</span>
        )}
      </div>
      <input ref={inputRef} type="file" accept="image/*" style={{ display: "none" }}
        onChange={(e) => { if (e.target.files[0]) toBase64(e.target.files[0], (b) => onChange(field, b)); }} />
    </div>
  );
}

// ─── Root ────────────────────────────────────────────────────────────────────
function LoginView({ onLogin }) {
  const [email, setEmail] = useState("");
  const [pass, setPass] = useState("");
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true); setErr("");
    const res = await login(email, pass);
    if (res.success) onLogin();
    else setErr(res.error);
    setLoading(false);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", minHeight: "100vh", background: "#f8fafc", padding: 20 }}>
      <form onSubmit={handleSubmit} style={{ ...G.card, width: "100%", maxWidth: 360, display: "flex", flexDirection: "column", gap: 16 }}>
        <h2 style={{ fontSize: 24, fontWeight: 900, color: "#0f172a", textAlign: "center", marginBottom: 8 }}>Admin Login</h2>
        <input style={G.input} type="email" placeholder="Email Address" value={email} onChange={e => setEmail(e.target.value)} required />
        <input style={G.input} type="password" placeholder="Password" value={pass} onChange={e => setPass(e.target.value)} required />
        {err && <div style={{ color: "#ef4444", fontSize: 13, fontWeight: 600, textAlign: "center" }}>{err}</div>}
        <button type="submit" disabled={loading} style={{ ...G.btn("#10b981"), padding: "12px", fontSize: 16, fontWeight: 800 }}>
          {loading ? "Logging in..." : "Login"}
        </button>
      </form>
    </div>
  );
}

export default function Page() {
  const [isAuth, setIsAuth] = useState(null);
  const [counter,  setCounter]  = useState(1);
  const [savedNos, setSavedNos] = useState([]);
  const [list,     setList]     = useState([]);
  const [view,     setView]     = useState("create");
  const [preview,  setPreview]  = useState(null);
  const [inv,      setInv]      = useState(() => mkBlank(1));
  const [noWarn,   setNoWarn]   = useState("");

  const [co, setCo] = useState({
    name: "", tagline: "",
    addr: "", pin: "", mob: "", gst: "", lut: "",
    bank: "", acc: "", ifsc: "", upi: "",
    logo: null, sig: null,
  });

  useEffect(() => {
    try {
      if (typeof window === "undefined") return;
      // Check auth status and load cloud data
      checkAuth().then(auth => {
        setIsAuth(auth);
        if (auth) {
          getAppData().then(data => {
            if (data?.co) setCo(c => ({ ...c, ...data.co }));
            if (data?.invoices && Array.isArray(data.invoices) && data.invoices.length) {
              setList(data.invoices);
              setSavedNos(data.invoices.map(b => b.no));
            }
            if (data?.counter) {
              const n = parseInt(data.counter, 10);
              if (!isNaN(n)) { setCounter(n); setInv(mkBlank(n)); }
            }
          });
        }
      });

      // Load fast local cache immediately
      const rawCo = localStorage.getItem(CO_STORE_KEY);
      if (rawCo) { const p = JSON.parse(rawCo); if (p) setCo((c) => ({ ...c, ...p })); }
      const rawInv = localStorage.getItem(INV_STORE_KEY);
      if (rawInv) { const arr = JSON.parse(rawInv); if (Array.isArray(arr) && arr.length) { setList(arr); setSavedNos(arr.map((b) => b.no)); } }
      const rawCtr = localStorage.getItem(CTR_STORE_KEY);
      if (rawCtr) { const n = parseInt(rawCtr, 10); if (!isNaN(n)) { setCounter(n); setInv(mkBlank(n)); } }
    } catch {}
  }, []);

  const persistCo = () => {
    try { 
      localStorage.setItem(CO_STORE_KEY, JSON.stringify(co)); 
      saveCompanyData(co); // async sync to cloud
      return true; 
    }
    catch { return false; }
  };

  const persistInvoices = (newList, newCounter) => {
    try {
      localStorage.setItem(INV_STORE_KEY, JSON.stringify(newList));
      localStorage.setItem(CTR_STORE_KEY, String(newCounter));
      saveInvoiceData(newList, newCounter); // async sync to cloud
    } catch {}
  };

  const grand = grandTotal(inv.items);

  const updItem = (id, f, v) => setInv((p) => ({ ...p, items: p.items.map((i) => i.id === id ? { ...i, [f]: v } : i) }));
  const addItem = () => setInv((p) => ({ ...p, items: [...p.items, ni()] }));
  const delItem = (id) => setInv((p) => ({ ...p, items: p.items.filter((i) => i.id !== id) }));
  const updCust = (f, v) => setInv((p) => ({ ...p, cust: { ...p.cust, [f]: v } }));
  const upd     = (f, v) => setInv((p) => ({ ...p, [f]: v }));

  const handleNoChange = (v) => {
    setInv((p) => ({ ...p, no: v }));
    setNoWarn(savedNos.includes(v) ? `⚠️ Invoice ${v} already exists!` : "");
  };

  const handleSave = () => {
    if (!inv.cust.name.trim()) { alert("Please enter Customer / Company Name."); return; }
    if (savedNos.includes(inv.no)) { alert(`Invoice #${inv.no} already exists.`); return; }
    const nextNum = counter + 1;
    const saved   = { ...inv, co: { ...co }, grand, savedAt: new Date().toISOString() };
    const newList = [saved, ...list];
    setList(newList);
    setSavedNos((p) => [...p, inv.no]);
    setCounter(nextNum);
    setPreview(saved);
    setView("preview");
    setInv(mkBlank(nextNum));
    setNoWarn("");
    persistInvoices(newList, nextNum);
  };

  const handleDelete = (no) => {
    if (!confirm(`Delete invoice #${no}? This cannot be undone.`)) return;
    const newList = list.filter((b) => b.no !== no);
    const newNos  = newList.map((b) => b.no);
    setList(newList);
    setSavedNos(newNos);
    persistInvoices(newList, counter);
  };

  const isActive = (id) => view === id || (view === "preview" && id === "list");

  const handleLogout = async () => {
    await logout();
    setIsAuth(false);
  };

  if (isAuth === null) return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", minHeight: "100vh", background: "#f8fafc", gap: 16 }}>
      <div style={{ width: 44, height: 44, border: "4px solid #e2e8f0", borderTopColor: "#000", borderRadius: "50%", animation: "spin 0.8s linear infinite" }} />
      <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
    </div>
  );
  
  if (isAuth === false) return <LoginView onLogin={() => setIsAuth(true)} />;

  return (
    <div className="app-shell">

      {/* Sidebar — desktop only */}
      <nav className="sidebar no-print" style={{ width: 192, background: "#000", padding: "14px 8px", flexDirection: "column", gap: 3, height: "100vh", position: "sticky", top: 0, flexShrink: 0 }}>
        <div style={{ padding: "2px 6px 16px", marginBottom: 8, borderBottom: "1px solid #262626" }}>
          <div style={{ fontSize: 15, fontWeight: 800, color: "#fff", lineHeight: 1.3 }}>⚡ {co.name || "Billing"}</div>
          {co.tagline && <div style={{ fontSize: 9.5, color: "#475569", marginTop: 3 }}>{co.tagline}</div>}
        </div>
        {[["create","✏️","New Bill"],["list","📂",`Bills (${list.length})`],["settings","⚙️","Settings"]].map(([id, icon, label]) => (
          <button key={id} type="button" onClick={() => setView(id)}
            style={{ display: "flex", alignItems: "center", gap: 8, padding: "9px 10px", borderRadius: 8, background: isActive(id) ? "#262626" : "transparent", color: isActive(id) ? "#fff" : "#94a3b8", fontSize: 13, fontWeight: 600, border: "none", cursor: "pointer", width: "100%", textAlign: "left" }}>
            <span>{icon}</span><span>{label}</span>
          </button>
        ))}
        <div style={{ marginTop: "auto", display: "flex", flexDirection: "column", gap: 12 }}>
          <button type="button" onClick={handleLogout} style={{ background: "transparent", color: "#ef4444", border: "1px solid #ef4444", padding: "6px 0", borderRadius: 6, fontSize: 12, fontWeight: 600, cursor: "pointer", width: "100%" }}>Logout</button>
          <div style={{ padding: "10px 6px 0", borderTop: "1px solid #262626", fontSize: 9, color: "#525252" }}>
            Next bill: <strong style={{ color: "#fafafa" }}>{pad6(counter)}</strong>
          </div>
        </div>
      </nav>

      {/* Bottom nav — mobile only */}
      <nav className="bottom-nav no-print">
        {[["create","✏️","New Bill"],["list","📂",`Bills`],["settings","⚙️","Settings"]].map(([id, icon, label]) => (
          <button key={id} type="button" onClick={() => setView(id)}
            style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 3, padding: "8px 4px", background: "transparent", border: "none", cursor: "pointer", color: isActive(id) ? "#fff" : "#6b7280" }}>
            <span style={{ fontSize: 20 }}>{icon}</span>
            <span style={{ fontSize: 10, fontWeight: 600 }}>{label}</span>
            {id === "list" && list.length > 0 && (
              <span style={{ position: "absolute", marginTop: -18, marginLeft: 18, background: "#10b981", color: "#fff", borderRadius: 10, fontSize: 9, padding: "1px 5px", fontWeight: 700 }}>{list.length}</span>
            )}
          </button>
        ))}
      </nav>

      <div className="main-content">
        {view === "settings" && <SettingsView co={co} setCo={setCo} onSave={persistCo} />}
        {view === "create"   && <CreateView inv={inv} grand={grand} updItem={updItem} addItem={addItem} delItem={delItem} updCust={updCust} upd={upd} noWarn={noWarn} onNoChange={handleNoChange} onSave={handleSave} setInv={setInv} />}
        {view === "list"     && <InvoiceList list={list} onView={(i) => { setPreview(i); setView("preview"); }} onCreate={() => setView("create")} onDelete={handleDelete} />}
        {view === "preview" && preview && <PrintView inv={preview} onBack={() => setView("list")} />}
      </div>
    </div>
  );
}

// ─── Settings ────────────────────────────────────────────────────────────────
function SettingsView({ co, setCo, onSave }) {
  const logoRef = useRef();
  const sigRef  = useRef();
  const [note, setNote] = useState(""); const [ok, setOk] = useState(true);
  const set = (f, v) => setCo((p) => ({ ...p, [f]: v }));
  const handleSave = () => {
    const r = onSave ? onSave() : true;
    setOk(r); setNote(r ? "Saved." : "Could not save.");
    setTimeout(() => setNote(""), 2800);
  };

  return (
    <div className="form-pad" style={{ padding: 24, maxWidth: 820 }}>
      <div className="page-head" style={{ marginBottom: 22 }}>
        <div>
          <h2 style={{ fontSize: 20, fontWeight: 800, color: "#0f172a" }}>Company Settings</h2>
          <p style={{ fontSize: 13, color: "#94a3b8", marginTop: 4 }}>These details appear on every invoice</p>
        </div>
        {note && <span style={{ fontSize: 13, fontWeight: 600, color: ok ? "#16a34a" : "#dc2626" }}>{note}</span>}
      </div>

      <div className="g2-set">
        <div style={G.card}>
          <div style={{ fontSize: 11, fontWeight: 700, color: "#475569", marginBottom: 14, textTransform: "uppercase" }}>🏢 Company Info</div>
          <Field label="Company Name"           nameKey="name"    value={co.name}    onChange={set} />
          {/* <Field label="Tagline / Specialisation" nameKey="tagline" value={co.tagline} ph="e.g. Generator Repair & Service Specialist" onChange={set} /> */}
          <Field label="GST Number (optional)"  nameKey="gst"     value={co.gst}     ph="24XXXXX0000X1ZX" onChange={set} />
          <Field label="Address"                nameKey="addr"    value={co.addr}    ph="Street, Area, City" onChange={set} />
          <Field label="PIN Code"               nameKey="pin"     value={co.pin}     onChange={set} />
          <Field label="Mobile"                 nameKey="mob"     value={co.mob}     type="tel" onChange={set} />
          <Field label="LUT Number (optional)"  nameKey="lut"     value={co.lut}     ph="e.g. AD2404240162979 DATE-09/04/2024" onChange={set} />
        </div>
        <div>
          <div style={G.card}>
            <div style={{ fontSize: 11, fontWeight: 700, color: "#475569", marginBottom: 14, textTransform: "uppercase" }}>🏦 Bank & UPI</div>
            <Field label="Bank Name"       nameKey="bank" value={co.bank} onChange={set} />
            <Field label="Account Number"  nameKey="acc"  value={co.acc}  onChange={set} />
            <Field label="IFSC Code"       nameKey="ifsc" value={co.ifsc} onChange={set} />
            <Field label="UPI ID"          nameKey="upi"  value={co.upi}  ph="yourname@upi" onChange={set} />
          </div>
          <div style={G.card}>
            <div style={{ fontSize: 11, fontWeight: 700, color: "#475569", marginBottom: 14, textTransform: "uppercase" }}>🖼 Logo & Signature</div>
            <UploadZone field="logo" label="Company Logo" current={co.logo} inputRef={logoRef} onChange={set} />
            <UploadZone field="sig"  label="Authorised Signature" current={co.sig} inputRef={sigRef} onChange={set} />
          </div>
        </div>
      </div>

      <div style={{ paddingTop: 8, paddingBottom: 32, display: "flex", justifyContent: "flex-end" }}>
        <button type="button" onClick={handleSave} style={{ ...G.btn("#171717"), padding: "13px 32px", fontSize: 15, fontWeight: 800, width: "100%", maxWidth: 320 }}>💾 Save Settings</button>
      </div>
    </div>
  );
}

// ─── Create View ──────────────────────────────────────────────────────────────
function CreateView({ inv, grand, updItem, addItem, delItem, updCust, upd, noWarn, onNoChange, onSave, setInv }) {
  return (
    <form autoComplete="off" onSubmit={(e) => e.preventDefault()} className="form-pad" style={{ padding: 24, maxWidth: 900 }}>
      <div className="page-head">
        <h2 style={{ fontSize: 20, fontWeight: 800, color: "#0f172a" }}>New Bill</h2>
      </div>

      {/* Invoice Header */}
      <div style={G.card}>
        <div className="g3" style={{ marginBottom: 14 }}>
          <div>
            <label style={G.label}>Bill No</label>
            <input {...noSuggest} style={{ ...G.input, ...(noWarn ? { borderColor: "#f59e0b" } : {}) }} value={inv.no} onChange={(e) => onNoChange(e.target.value)} />
            {noWarn && <div style={{ fontSize: 11, color: "#f59e0b", marginTop: 4, fontWeight: 600 }}>{noWarn}</div>}
          </div>
          <div>
            <label style={G.label}>Date</label>
            <input {...noSuggest} style={G.input} type="date" value={inv.date} onChange={(e) => upd("date", e.target.value)} />
          </div>
          <div>
            <label style={G.label}>P.O. Number (optional)</label>
            <input {...noSuggest} style={G.input} value={inv.po} placeholder="Reference number" onChange={(e) => upd("po", e.target.value)} />
          </div>
        </div>
        <div className="g3">
          <div>
            <label style={G.label}>Engine No. (optional)</label>
            <input {...noSuggest} style={G.input} value={inv.engineNo} placeholder="Engine number" onChange={(e) => upd("engineNo", e.target.value)} />
          </div>
          <div>
            <label style={G.label}>Engine KVA (optional)</label>
            <input {...noSuggest} style={G.input} value={inv.engineKva} placeholder="KVA rating" onChange={(e) => upd("engineKva", e.target.value)} />
          </div>
          <div>
            <label style={G.label}>Ch No. (optional)</label>
            <input {...noSuggest} style={G.input} value={inv.chNo} placeholder="Chassis number" onChange={(e) => upd("chNo", e.target.value)} />
          </div>
          <div>
            <label style={G.label}>Receiver's Name (optional)</label>
            <input {...noSuggest} style={G.input} value={inv.receiverName} placeholder="Person receiving goods" onChange={(e) => upd("receiverName", e.target.value)} />
          </div>
          <div>
            <label style={G.label}>Remark (optional)</label>
            <input {...noSuggest} style={G.input} value={inv.remark} placeholder="Remark" onChange={(e) => upd("remark", e.target.value)} />
          </div>
        </div>
      </div>

      {/* Customer */}
      <div style={G.card}>
        <div style={{ fontSize: 11, fontWeight: 700, color: "#475569", marginBottom: 14, textTransform: "uppercase", letterSpacing: "0.06em" }}>Bill To — Customer</div>
        <div className="g2">
          {[["Customer / Company Name *","name","text"],["Contact Number","ph","tel"],["Address","addr","text"],["GST Number (optional)","gst","text"],["PAN Number (optional)","pan","text"]].map(([l,k,t]) => (
            <div key={k}>
              <label style={G.label}>{l}</label>
              <input {...noSuggest} style={G.input} type={t} value={inv.cust[k] || ""} onChange={(e) => updCust(k, e.target.value)} />
            </div>
          ))}
        </div>
      </div>

      {/* Line Items — Sr, Description, Qty, Rate, Amount (Qty × Rate) */}
      <div style={G.card}>
        <div style={{ fontSize: 11, fontWeight: 700, color: "#475569", marginBottom: 14, textTransform: "uppercase", letterSpacing: "0.06em" }}>Line Items</div>
        <div className="tbl-wrap">
        <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 480 }}>
          <thead>
            <tr>
              {["#","Description","Qty","Rate (₹)","Amount (₹)",""].map((h) => (
                <th key={h} style={{ padding: "8px 10px", textAlign: "left", fontSize: 10, fontWeight: 700, color: "#94a3b8", textTransform: "uppercase", borderBottom: "2px solid #e2e8f0", background: "#f8fafc", whiteSpace: "nowrap" }}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {inv.items.map((item, idx) => (
              <tr key={item.id} style={{ borderBottom: "1px solid #f1f5f9" }}>
                <td style={{ padding: "8px 10px", color: "#94a3b8", fontWeight: 700, fontSize: 12, width: 32 }}>{idx+1}</td>
                <td style={{ padding: "8px 10px", minWidth: 260 }}>
                  <input {...noSuggest} style={G.input} value={item.desc} placeholder="Item or service name" onChange={(e) => updItem(item.id, "desc", e.target.value)} />
                </td>
                <td style={{ padding: "8px 10px", width: 80 }}>
                  <input {...noSuggest} style={{ ...G.input, width: 68 }} type="number" min="0" step="any" value={item.qty} onChange={(e) => updItem(item.id, "qty", e.target.value)} />
                </td>
                <td style={{ padding: "8px 10px", width: 120 }}>
                  <input {...noSuggest} style={{ ...G.input, width: 108 }} type="number" min="0" step="any" value={item.rate} placeholder="0.00" onChange={(e) => updItem(item.id, "rate", e.target.value)} />
                </td>
                <td style={{ padding: "8px 10px", fontWeight: 800, color: "#0f172a", fontSize: 15, width: 130 }}>
                  ₹{fmt(lineAmt(item))}
                </td>
                <td style={{ padding: "8px 6px", width: 38 }}>
                  <button type="button" onClick={() => delItem(item.id)} disabled={inv.items.length === 1}
                    style={{ background: "#fee2e2", color: "#ef4444", border: "none", borderRadius: 6, padding: "5px 9px", cursor: "pointer", fontSize: 13, opacity: inv.items.length === 1 ? 0.3 : 1 }}>✕</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>{/* end tbl-wrap */}

        <div className="total-bar">
          <button type="button" onClick={addItem} style={G.btn("#f1f5f9", "#475569")}>+ Add Item</button>
          <div style={{ background: "#f8fafc", borderRadius: 10, padding: "12px 20px", display: "flex", alignItems: "center", gap: 20 }}>
            <span style={{ fontSize: 13, color: "#64748b" }}>Total Amount</span>
            <span style={{ fontSize: 20, fontWeight: 800, color: "#0f172a" }}>₹{fmt(grand)}</span>
          </div>
        </div>
      </div>

      <div style={G.card}>
        <label style={G.label}>Notes / Remarks (optional)</label>
        <textarea {...noSuggest} style={{ ...G.input, resize: "vertical", minHeight: 58 }} value={inv.notes} placeholder="Additional notes..." onChange={(e) => setInv((p) => ({ ...p, notes: e.target.value }))} />
      </div>

      <div className="save-btn-wrap" style={{ display: "flex", justifyContent: "flex-end", paddingBottom: 32 }}>
        <button type="button" onClick={onSave} style={{ ...G.btn("#10b981"), padding: "13px 30px", fontSize: 15, fontWeight: 800 }}>💾 Save & Preview Invoice</button>
      </div>
    </form>
  );
}

// ─── Invoice List ─────────────────────────────────────────────────────────────
function InvoiceList({ list, onView, onCreate, onDelete }) {
  return (
    <div style={{ padding: 24, maxWidth: 860 }}>
      <div className="page-head">
        <div>
          <h2 style={{ fontSize: 20, fontWeight: 800, color: "#0f172a" }}>Saved Bills</h2>
          <p style={{ fontSize: 13, color: "#94a3b8", marginTop: 3 }}>{list.length} bill{list.length !== 1 ? "s" : ""} saved</p>
        </div>
        <button type="button" onClick={onCreate} style={{ ...G.btn("#171717"), padding: "10px 20px" }}>✏️ New Bill</button>
      </div>
      {list.length === 0 ? (
        <div className="empty-state">
          <div style={{ fontSize: 44, marginBottom: 14 }}>📄</div>
          <div style={{ fontSize: 16, fontWeight: 700, color: "#1e293b", marginBottom: 8 }}>No bills yet</div>
          <p style={{ fontSize: 13, color: "#94a3b8", marginBottom: 16 }}>Your saved invoices will appear here.</p>
          <button type="button" onClick={onCreate} style={{ ...G.btn("#171717"), padding: "10px 22px" }}>Create First Bill</button>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {list.map((b, i) => (
            <div key={i} className="inv-list-item">
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 800, fontSize: 15, color: "#1e293b", display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <span>#{b.no}</span>
                  <span style={{ fontSize: 12, fontWeight: 400, color: "#94a3b8" }}>{b.date}</span>
                </div>
                <div style={{ fontSize: 12, color: "#94a3b8", marginTop: 3, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                  {b.cust.name || "—"} · {b.items.length} item{b.items.length !== 1 ? "s" : ""}
                </div>
              </div>
              <div className="inv-list-right" style={{ display: "flex", alignItems: "center", gap: 12, flexShrink: 0 }}>
                <div style={{ fontWeight: 800, fontSize: 16, color: "#0f172a" }}>₹{fmt(b.grand)}</div>
                <button type="button" onClick={() => onView(b)} style={{ ...G.btn("#171717"), padding: "8px 16px" }}>View →</button>
                <button type="button" onClick={() => onDelete(b.no)} style={{ ...G.btn("#fee2e2", "#ef4444"), padding: "8px 10px", fontSize: 13 }} title="Delete">🗑</button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Print View ───────────────────────────────────────────────────────────────
function PrintView({ inv, onBack }) {
  const { co, items, no, date, po, cust, notes, sig,
          engineNo, engineKva, chNo, receiverName, remark } = inv;
  const grand     = grandTotal(items);
  const useSig    = sig || co.sig;
  const qr        = makeQR(grand, co.upi, co.name, no);
  const words     = numWords(grand);
  const dateLabel = date
    ? new Date(`${date}T12:00:00`).toLocaleDateString("en-IN", { day: "2-digit", month: "2-digit", year: "numeric" })
    : "—";

  useEffect(() => {
    const prev = document.title;
    document.title = printPdfTitle(co.name, no);
    return () => { document.title = prev; };
  }, [co.name, no]);

  const TH = (extra = {}) => ({ padding: "12px 14px", fontSize: 12, fontWeight: 800, color: "#fff", background: "#0f172a", border: "3px solid #0f172a", textAlign: "center", textTransform: "uppercase", letterSpacing: "0.05em", ...extra });
  const TD = (extra = {}) => ({ padding: "10px 14px", fontSize: 13, color: "#1e293b", border: "3px solid #0f172a", verticalAlign: "top", ...extra });

  return (
    <div className="print-wrap" style={{ padding: "20px 20px 40px", background: "#eef2f6", minHeight: "100vh" }}>
      {/* Top Toolbar (Back) */}
      <div className="print-toolbar no-print" style={{ justifyContent: "flex-start", marginBottom: 20 }}>
        <button type="button" onClick={onBack} style={{ ...G.btn("#fff", "#475569"), border: "2px solid #e2e8f0", fontWeight: 700, padding: "10px 20px" }}>← Back to Bills</button>
      </div>

      {/* Invoice Document */}
      <div className="print-doc" style={{ position: "relative", fontFamily: "'Arial', sans-serif", background: "#fff", border: "3px solid #0f172a", maxWidth: 860, margin: "0 auto", boxShadow: "0 4px 20px rgba(0,0,0,.12)" }}>
        {/* Watermark */}
        <div aria-hidden style={{ position: "absolute", inset: 0, pointerEvents: "none", zIndex: 0, backgroundImage: watermark(co.name), backgroundSize: "110px 80px", WebkitPrintColorAdjust: "exact", printColorAdjust: "exact" }} />
        <div style={{ position: "relative", zIndex: 1 }}>
        <div className="bill-header">
        <div className="bill-company-header" style={{ padding: "16px 20px 12px", borderBottom: "3px solid #0f172a", display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
          <div>
          <div style={{ fontSize: 24, fontWeight: 900, color: "#0f172a", letterSpacing: "0.02em" }}>{co.name}</div>
          {co.tagline && <div style={{ fontSize: 11, color: "#475569", marginTop: 2 }}>{co.tagline}</div>}
          {co.addr && <div style={{ fontSize: 11, color: "#334155", marginTop: 4, lineHeight: 1.6, whiteSpace: "pre-wrap", maxWidth: 400 }}>{co.addr}{co.pin ? ", " + co.pin : ""}</div>}
          {co.mob && <div style={{ fontSize: 11, color: "#334155" }}>Mobile No. {co.mob}</div>}
          {co.gst && <div style={{ fontSize: 11, fontWeight: 700, color: "#0f172a", marginTop: 2 }}>GST NO. {co.gst}</div>}
          {co.lut && <div style={{ fontSize: 10, color: "#475569", marginTop: 2 }}>LUT NO- {co.lut}</div>}
          </div>
          {co.logo && (
            <img src={co.logo} alt="logo" style={{ maxHeight: 80, maxWidth: 140, objectFit: "contain", flexShrink: 0 }} />
          )}
        </div>

        {/* ── Customer + Invoice Info ── */}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", borderBottom: "3px solid #0f172a" }}>
          <div className="bill-customer-left" style={{ padding: "16px 20px", borderRight: "3px solid #0f172a" }}>
            <div style={{ fontSize: 12, fontWeight: 800, color: "#1a3a5c", marginBottom: 6, textTransform: "uppercase", letterSpacing: "0.05em" }}>Bill To:</div>
            <div style={{ fontSize: 16, fontWeight: 900, color: "#1a3a5c", marginBottom: 6 }}>{cust.name || "—"}</div>
            {cust.addr && <div style={{ fontSize: 13, fontWeight: 600, color: "#1e293b", lineHeight: 1.6, marginBottom: 8 }}>{cust.addr}</div>}
            {cust.gst  && <div style={{ fontSize: 12, color: "#1e293b", marginBottom: 2 }}><strong>GST NO.</strong> {cust.gst}</div>}
            {cust.pan  && <div style={{ fontSize: 12, color: "#1e293b", marginBottom: 2 }}><strong>PAN NO.</strong> {cust.pan}</div>}
            {cust.ph   && <div style={{ fontSize: 12, color: "#1e293b", marginTop: 6 }}><strong>Contact No.</strong> {cust.ph}</div>}
          </div>
          <div style={{ padding: "16px 20px" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
              <tbody>
                {[
                  ["Bill No.", no],
                  ["Date",      dateLabel],
                  ["Ch No.",      chNo],
                  ["Engine No.",  engineNo, engineKva ? `Engine KVA: ${engineKva}` : ""],
                  ["P.O. No.",    po],
                  ["Receiver's Name", receiverName],
                  ["Remark",     remark],
                ].map(([label, val, extra]) => (val || extra) ? (
                  <tr key={label}>
                    <td style={{ padding: "4px 8px 4px 0", color: "#475569", fontWeight: 700, whiteSpace: "nowrap", width: 130 }}>{label}</td>
                    <td style={{ padding: "4px 6px", color: "#1e293b", fontWeight: 800 }}>:</td>
                    <td style={{ padding: "4px 0", fontWeight: 800, color: "#0f172a" }}>
                      {val}{extra && <span style={{ display: "block", marginTop: 2, fontSize: 11, color: "#475569", fontWeight: 800 }}>{extra}</span>}
                    </td>
                  </tr>
                ) : null)}
              </tbody>
            </table>
          </div>
        </div>
        </div>{/* end bill-header */}

        <div className="tbl-wrap">
        <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 340 }}>
          <thead>
            <tr>
              <th style={TH({ width: 50 })}>Sr.</th>
              <th style={TH({ textAlign: "left" })}>Description of Goods / Service</th>
              <th style={TH({ width: 90 })}>Quantity</th>
              <th style={TH({ width: 120 })}>Rate (₹)</th>
              <th style={TH({ width: 130 })}>Amount (₹)</th>
            </tr>
          </thead>
          <tbody>
            {items.map((it, i) => (
              <tr key={it.id} style={{ background: i % 2 === 0 ? "#fff" : "#f8fafc" }}>
                <td style={TD({ textAlign: "center", fontWeight: 800 })}>{i+1}</td>
                <td style={TD({ textAlign: "left", fontWeight: 600 })}>{it.desc || "—"}</td>
                <td style={TD({ textAlign: "center", fontWeight: 600 })}>{it.qty}</td>
                <td style={TD({ textAlign: "right", fontWeight: 600 })}>{fmt(it.rate)}</td>
                <td style={TD({ textAlign: "right", fontWeight: 800, color: "#0f172a" })}>{fmt(lineAmt(it))}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr style={{ background: "#e8edf5" }}>
              <td colSpan={3} style={{ ...TD(), fontWeight: 700, fontSize: 12, color: "#475569", fontStyle: "italic", verticalAlign: "middle" }}>
                Rs. {words}
              </td>
              <td style={{ ...TD(), textAlign: "right", fontWeight: 900, fontSize: 13, color: "#1a3a5c", verticalAlign: "middle" }}>TOTAL</td>
              <td style={{ ...TD(), textAlign: "right", fontWeight: 900, fontSize: 16, color: "#1a3a5c", verticalAlign: "middle" }}>₹{fmt(grand)}</td>
            </tr>
          </tfoot>
        </table>
        </div>{/* end tbl-wrap */}

        {/* ── Notes ── */}
        {notes && (
          <div style={{ padding: "8px 16px", borderTop: "1px solid #e2e8f0", fontSize: 11, color: "#475569", fontStyle: "italic" }}>
            <strong>Notes:</strong> {notes}
          </div>
        )}

        {/* ── Bottom: QR left | Signature right ── */}
        <div className="print-footer">
          {/* QR Code — bottom left */}
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start" }}>
            {qr ? (
              <>
                <div style={{ fontSize: 10, fontWeight: 700, color: "#64748b", marginBottom: 6, textTransform: "uppercase", letterSpacing: "0.06em" }}>Scan &amp; Pay</div>
                <img src={qr} alt="UPI QR" style={{ width: 110, height: 110, border: "1px solid #e2e8f0", borderRadius: 6, padding: 3 }} />
                {co.upi && <div style={{ fontSize: 9, color: "#94a3b8", marginTop: 4 }}>{co.upi}</div>}
              </>
            ) : (
              co.bank && (
                <div>
                  <div style={{ fontSize: 10, fontWeight: 700, color: "#1a3a5c", marginBottom: 6, textTransform: "uppercase" }}>Bank Details</div>
                  {co.bank && <div style={{ fontSize: 11, marginBottom: 2 }}><span style={{ color: "#64748b" }}>Bank: </span><strong>{co.bank}</strong></div>}
                  {co.acc  && <div style={{ fontSize: 11, marginBottom: 2 }}><span style={{ color: "#64748b" }}>A/C No: </span><strong>{co.acc}</strong></div>}
                  {co.ifsc && <div style={{ fontSize: 11 }}><span style={{ color: "#64748b" }}>IFSC: </span><strong>{co.ifsc}</strong></div>}
                </div>
              )
            )}
            {/* Show bank details below QR if both exist */}
            {qr && (co.bank || co.acc || co.ifsc) && (
              <div style={{ marginTop: 10 }}>
                <div style={{ fontSize: 10, fontWeight: 700, color: "#1a3a5c", marginBottom: 4, textTransform: "uppercase" }}>Bank Details</div>
                {co.bank && <div style={{ fontSize: 10, marginBottom: 1 }}><span style={{ color: "#64748b" }}>Bank: </span><strong>{co.bank}</strong></div>}
                {co.acc  && <div style={{ fontSize: 10, marginBottom: 1 }}><span style={{ color: "#64748b" }}>A/C No: </span><strong>{co.acc}</strong></div>}
                {co.ifsc && <div style={{ fontSize: 10 }}><span style={{ color: "#64748b" }}>IFSC: </span><strong>{co.ifsc}</strong></div>}
              </div>
            )}
          </div>

          {/* Signature — bottom right */}
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end" }}>
            <div style={{ fontSize: 10, fontWeight: 700, color: "#1a3a5c", marginBottom: 8, textTransform: "uppercase" }}>for {co.name}</div>
            {useSig ? (
              <img src={useSig} alt="signature" style={{ maxHeight: 64, maxWidth: 200, objectFit: "contain", display: "block", marginBottom: 6 }} />
            ) : (
              <div style={{ height: 56, width: 180, borderBottom: "1px solid #94a3b8", marginBottom: 6 }} />
            )}
            <div style={{ fontSize: 10, color: "#64748b", textAlign: "right" }}>AUTHORISED SIGNATORY</div>
          </div>
        </div>

        </div>{/* end zIndex wrapper */}
      </div>{/* end print-doc */}

      {/* Bottom Toolbar (Print) */}
      <div className="print-toolbar no-print" style={{ marginTop: 24, justifyContent: "center" }}>
        <div className="print-toolbar-right" style={{ width: "100%", maxWidth: 860, margin: "0 auto", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div className="hint-box" style={{ padding: "9px 14px", background: "#fff", borderRadius: 8, border: "2px solid #e2e8f0", fontSize: 13, color: "#475569", fontWeight: 600 }}>
            💡 <strong>Ctrl+P</strong> → Save as PDF → A4 Portrait
          </div>
          <button type="button" onClick={() => window.print()} style={{ ...G.btn("#0f172a"), padding: "14px 32px", fontSize: 16, fontWeight: 900, boxShadow: "0 4px 12px rgba(0,0,0,0.15)", width: "100%", maxWidth: 400 }}>🖨️ Print / Save PDF</button>
        </div>
      </div>
    </div>
  );
}

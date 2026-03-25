import { useState, useEffect, useCallback, useMemo } from "react";
import {
  LineChart, Line, BarChart, Bar, PieChart, Pie, Cell,
  XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer
} from "recharts";

/* ═══════════════════════════════════════════════════════
   KONFIGURATION — Hier deine Supabase-Daten eintragen!
   ═══════════════════════════════════════════════════════ */
const SUPABASE_URL = "https://oqexoqllmwxbzwrcpycp.supabase.co";
const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im9xZXhvcWxsbXd4Ynp3cmNweWNwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzQ0NDE2ODYsImV4cCI6MjA5MDAxNzY4Nn0.d0FNoNNqb8Vcxnnkn9LtiOPmv2u1mdqgGZkYaiygCu8";

/* ═══════════════════════════════════════════════════════
   Supabase REST Client (kein SDK nötig)
   ═══════════════════════════════════════════════════════ */
const supa = {
  headers: {
    "Content-Type": "application/json",
    apikey: SUPABASE_ANON_KEY,
    Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
  },
  async query(table, params = "") {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/${table}?${params}`, { headers: this.headers });
    if (!r.ok) throw new Error(`DB Error: ${r.status}`);
    return r.json();
  },
  async insert(table, data) {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/${table}`, {
      method: "POST", headers: { ...this.headers, Prefer: "return=representation" },
      body: JSON.stringify(data),
    });
    if (!r.ok) { const e = await r.json().catch(() => ({})); throw new Error(e.message || `Insert Error: ${r.status}`); }
    return r.json();
  },
  async delete(table, id) {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/${table}?id=eq.${id}`, {
      method: "DELETE", headers: this.headers,
    });
    if (!r.ok) throw new Error(`Delete Error: ${r.status}`);
  },
};

/* ═══════════════════════════════════════════════════════
   Crypto: SHA-256 Hash für Passwörter
   ═══════════════════════════════════════════════════════ */
async function sha256(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, "0")).join("");
}

/* ═══════════════════════════════════════════════════════
   Constants
   ═══════════════════════════════════════════════════════ */
const ACTIVITY_TYPES = [
  { id: "essen", label: "Essen gehen", emoji: "🍽️", color: "#E8913A" },
  { id: "telefonat", label: "Telefonat", emoji: "📞", color: "#4A90D9" },
  { id: "geschichte", label: "Geschichte", emoji: "💬", color: "#6BBF6A" },
  { id: "sonstiges", label: "Sonstiges", emoji: "🎯", color: "#B07CC6" },
];
const CHART_COLORS = ["#E8913A", "#4A90D9", "#6BBF6A", "#B07CC6", "#D94F5C", "#50C4C4", "#F0C040", "#8B6E5A"];

function formatDate(d) { return new Date(d).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" }); }
function formatMinutes(m) {
  if (m < 60) return `${m} Min`;
  const h = Math.floor(m / 60), r = m % 60;
  return r > 0 ? `${h}h ${r}m` : `${h}h`;
}

/* ═══════════════════════════════════════════════════════
   MAIN APP
   ═══════════════════════════════════════════════════════ */
export default function ChefTimeTracker() {
  const [users, setUsers] = useState([]);
  const [entries, setEntries] = useState([]);
  const [currentUser, setCurrentUser] = useState(null);
  const [view, setView] = useState("log");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [syncing, setSyncing] = useState(false);

  // Check saved session
  useEffect(() => {
    const saved = sessionStorage.getItem("ctt-user");
    if (saved) {
      try { setCurrentUser(JSON.parse(saved)); } catch {}
    }
    setLoading(false);
  }, []);

  // Load data when logged in
  const loadData = useCallback(async () => {
    if (!currentUser) return;
    setSyncing(true);
    try {
      const [u, e] = await Promise.all([
        supa.query("ctt_users", "select=id,username,display_name,role&order=created_at.asc"),
        supa.query("ctt_entries", "order=date.desc,created_at.desc"),
      ]);
      setUsers(u);
      setEntries(e);
      setError(null);
    } catch (err) {
      setError("Verbindungsfehler: " + err.message);
    }
    setSyncing(false);
  }, [currentUser]);

  useEffect(() => { loadData(); }, [loadData]);

  // Auto-refresh every 30s
  useEffect(() => {
    if (!currentUser) return;
    const iv = setInterval(loadData, 30000);
    return () => clearInterval(iv);
  }, [currentUser, loadData]);

  const login = useCallback(async (username, password) => {
    const hash = await sha256(password);
    const res = await supa.query("ctt_users", `username=eq.${encodeURIComponent(username)}&password_hash=eq.${hash}&select=id,username,display_name,role`);
    if (res.length === 0) throw new Error("Falsche Anmeldedaten");
    const user = res[0];
    setCurrentUser(user);
    sessionStorage.setItem("ctt-user", JSON.stringify(user));
    return user;
  }, []);

  const logout = useCallback(() => {
    setCurrentUser(null);
    setView("log");
    sessionStorage.removeItem("ctt-user");
  }, []);

  const addEntry = useCallback(async (entry) => {
    await supa.insert("ctt_entries", entry);
    await loadData();
  }, [loadData]);

  const deleteEntry = useCallback(async (id) => {
    await supa.delete("ctt_entries", id);
    await loadData();
  }, [loadData]);

  const addUser = useCallback(async (username, password, displayName) => {
    const hash = await sha256(password);
    await supa.insert("ctt_users", { username, password_hash: hash, display_name: displayName, role: "user" });
    await loadData();
  }, [loadData]);

  const deleteUser = useCallback(async (id) => {
    await supa.delete("ctt_users", id);
    await loadData();
  }, [loadData]);

  if (loading) return <LoadingScreen />;
  if (!currentUser) return <LoginScreen onLogin={login} />;

  return (
    <div style={S.app}>
      <Header user={currentUser} view={view} setView={setView} onLogout={logout}
        isAdmin={currentUser.role === "admin"} syncing={syncing} error={error} onRefresh={loadData} />
      <main style={S.main}>
        {view === "log" && (
          <LogView user={currentUser} entries={entries} users={users}
            onAddEntry={addEntry} onDeleteEntry={deleteEntry} />
        )}
        {view === "dashboard" && <DashboardView entries={entries} users={users} />}
        {view === "manage" && currentUser.role === "admin" && (
          <ManageView users={users} onAddUser={addUser} onDeleteUser={deleteUser} />
        )}
      </main>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════
   LOADING SCREEN
   ═══════════════════════════════════════════════════════ */
function LoadingScreen() {
  return (
    <div style={{ ...S.app, display: "flex", alignItems: "center", justifyContent: "center", minHeight: "100vh" }}>
      <div style={{ textAlign: "center" }}>
        <div style={{ fontSize: 48, marginBottom: 16, animation: "ctt-pulse 1.5s ease-in-out infinite" }}>⏱️</div>
        <p style={{ fontFamily: "'DM Sans', sans-serif", color: "#8A8A8E", fontSize: 14 }}>Lädt...</p>
        <style>{`@keyframes ctt-pulse { 0%,100% { transform: scale(1); } 50% { transform: scale(1.15); } }`}</style>
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════
   LOGIN
   ═══════════════════════════════════════════════════════ */
function LoginScreen({ onLogin }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [shake, setShake] = useState(false);

  const handleLogin = async () => {
    if (!username || !password) return;
    setBusy(true);
    setError("");
    try {
      await onLogin(username.trim(), password);
    } catch (e) {
      setError(e.message);
      setShake(true);
      setTimeout(() => setShake(false), 500);
    }
    setBusy(false);
  };

  return (
    <div style={S.loginBg}>
      <link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;700&family=Space+Mono:wght@400;700&display=swap" rel="stylesheet" />
      <div style={{ ...S.loginCard, animation: shake ? "ctt-shake 0.4s ease" : "ctt-slideUp 0.5s ease" }}>
        <div style={S.loginLogo}>⏱️</div>
        <h1 style={S.loginTitle}>Chef Time</h1>
        <p style={S.loginSubtitle}>Quality Time Tracker</p>
        <div style={S.inputGroup}>
          <input style={S.input} placeholder="Username" value={username}
            onChange={e => { setUsername(e.target.value); setError(""); }}
            onKeyDown={e => e.key === "Enter" && handleLogin()} disabled={busy} />
        </div>
        <div style={S.inputGroup}>
          <input style={S.input} type="password" placeholder="Passwort" value={password}
            onChange={e => { setPassword(e.target.value); setError(""); }}
            onKeyDown={e => e.key === "Enter" && handleLogin()} disabled={busy} />
        </div>
        {error && <p style={S.error}>{error}</p>}
        <button style={{ ...S.btnPrimary, opacity: busy ? 0.6 : 1 }} onClick={handleLogin} disabled={busy}>
          {busy ? "Prüfe..." : "Anmelden"}
        </button>
      </div>
      <style>{`
        @keyframes ctt-slideUp { from { opacity:0; transform: translateY(30px); } to { opacity:1; transform: translateY(0); } }
        @keyframes ctt-shake { 0%,100% { transform: translateX(0); } 20%,60% { transform: translateX(-8px); } 40%,80% { transform: translateX(8px); } }
      `}</style>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════
   HEADER
   ═══════════════════════════════════════════════════════ */
function Header({ user, view, setView, onLogout, isAdmin, syncing, error, onRefresh }) {
  return (
    <header style={S.header}>
      <link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;700&family=Space+Mono:wght@400;700&display=swap" rel="stylesheet" />
      <div style={S.headerLeft}>
        <span style={{ fontSize: 22 }}>⏱️</span>
        <span style={S.headerTitle}>Chef Time</span>
        {syncing && <span style={{ fontSize: 10, color: "#E8913A", animation: "ctt-pulse 1s infinite" }}>⟳</span>}
        {error && <span style={{ fontSize: 10, color: "#D94F5C" }}>⚠</span>}
      </div>
      <nav style={S.nav}>
        {["log", "dashboard"].concat(isAdmin ? ["manage"] : []).map(v => (
          <button key={v} onClick={() => setView(v)}
            style={{ ...S.navBtn, ...(view === v ? S.navBtnActive : {}) }}>
            {v === "log" ? "📝" : v === "dashboard" ? "📊" : "⚙️"}
            <span style={S.navLabel}>{v === "log" ? "Eintragen" : v === "dashboard" ? "Dashboard" : "Verwalten"}</span>
          </button>
        ))}
      </nav>
      <div style={S.headerRight}>
        <button onClick={onRefresh} style={S.refreshBtn} title="Aktualisieren">🔄</button>
        <span style={S.userName}>{user.display_name}</span>
        <button onClick={onLogout} style={S.logoutBtn}>✕</button>
      </div>
    </header>
  );
}

/* ═══════════════════════════════════════════════════════
   LOG VIEW
   ═══════════════════════════════════════════════════════ */
function LogView({ user, entries, users, onAddEntry, onDeleteEntry }) {
  const [activityType, setActivityType] = useState("essen");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [duration, setDuration] = useState("");
  const [restaurant, setRestaurant] = useState("");
  const [notes, setNotes] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(null);

  const handleSubmit = async () => {
    if (!duration || isNaN(Number(duration)) || Number(duration) <= 0) return;
    setSaving(true);
    try {
      await onAddEntry({
        user_id: user.id,
        user_name: user.display_name,
        activity_type: activityType,
        date,
        duration: Number(duration),
        restaurant: restaurant.trim() || null,
        notes: notes.trim() || null,
      });
      setDuration(""); setRestaurant(""); setNotes(""); setShowForm(false);
    } catch (e) { alert("Fehler: " + e.message); }
    setSaving(false);
  };

  const handleDelete = async (id) => {
    try { await onDeleteEntry(id); } catch (e) { alert("Fehler: " + e.message); }
    setConfirmDelete(null);
  };

  return (
    <div style={S.container}>
      {!showForm ? (
        <button style={S.fabBtn} onClick={() => setShowForm(true)}>+ Neuer Eintrag</button>
      ) : (
        <div style={{ ...S.card, animation: "ctt-slideUp 0.3s ease" }}>
          <h3 style={S.cardTitle}>Neuer Eintrag</h3>
          <div style={S.typeGrid}>
            {ACTIVITY_TYPES.map(t => (
              <button key={t.id} onClick={() => setActivityType(t.id)}
                style={{ ...S.typeBtn, ...(activityType === t.id ? { background: t.color + "22", borderColor: t.color, color: t.color } : {}) }}>
                <span style={{ fontSize: 22 }}>{t.emoji}</span>
                <span style={{ fontSize: 12 }}>{t.label}</span>
              </button>
            ))}
          </div>
          <div style={S.formRow}>
            <div style={S.formCol}>
              <label style={S.label}>Datum</label>
              <input type="date" value={date} onChange={e => setDate(e.target.value)} style={S.input} />
            </div>
            <div style={S.formCol}>
              <label style={S.label}>Dauer (Min)</label>
              <input type="number" value={duration} onChange={e => setDuration(e.target.value)} placeholder="z.B. 90" style={S.input} min="1" />
            </div>
          </div>
          {activityType === "essen" && (
            <div style={S.inputGroup}>
              <label style={S.label}>Restaurant</label>
              <input value={restaurant} onChange={e => setRestaurant(e.target.value)} placeholder="Name des Restaurants" style={S.input} />
            </div>
          )}
          <div style={S.inputGroup}>
            <label style={S.label}>Notizen / Geschichte</label>
            <textarea value={notes} onChange={e => setNotes(e.target.value)} placeholder="Was war los?" style={{ ...S.input, minHeight: 80, resize: "vertical" }} />
          </div>
          <div style={{ display: "flex", gap: 10 }}>
            <button style={{ ...S.btnPrimary, opacity: saving ? 0.6 : 1 }} onClick={handleSubmit} disabled={saving}>
              {saving ? "Speichert..." : "Speichern"}
            </button>
            <button style={S.btnSecondary} onClick={() => setShowForm(false)}>Abbrechen</button>
          </div>
        </div>
      )}

      <h3 style={{ ...S.cardTitle, marginTop: 24 }}>Alle Einträge</h3>
      {entries.length === 0 ? (
        <p style={S.empty}>Noch keine Einträge. Leg los! 🚀</p>
      ) : (
        <div style={S.entryList}>
          {entries.map(e => {
            const type = ACTIVITY_TYPES.find(t => t.id === e.activity_type) || ACTIVITY_TYPES[3];
            return (
              <div key={e.id} style={S.entryCard}>
                <div style={S.entryHeader}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <span style={{ ...S.typeBadge, background: type.color + "22", color: type.color }}>{type.emoji} {type.label}</span>
                    <span style={S.entryUser}>{e.user_name}</span>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <span style={S.entryMeta}>{formatDate(e.date)} · {formatMinutes(e.duration)}</span>
                    {e.user_id === user.id && (
                      confirmDelete === e.id ? (
                        <div style={{ display: "flex", gap: 4 }}>
                          <button onClick={() => handleDelete(e.id)} style={{ ...S.delBtn, color: "#D94F5C" }}>✓</button>
                          <button onClick={() => setConfirmDelete(null)} style={S.delBtn}>✕</button>
                        </div>
                      ) : (
                        <button onClick={() => setConfirmDelete(e.id)} style={S.delBtn}>🗑</button>
                      )
                    )}
                  </div>
                </div>
                {e.restaurant && <p style={S.entryRestaurant}>📍 {e.restaurant}</p>}
                {e.notes && <p style={S.entryNotes}>{e.notes}</p>}
              </div>
            );
          })}
        </div>
      )}
      <style>{`@keyframes ctt-slideUp { from { opacity:0; transform: translateY(15px); } to { opacity:1; transform: translateY(0); } }`}</style>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════
   DASHBOARD VIEW
   ═══════════════════════════════════════════════════════ */
function DashboardView({ entries, users }) {
  const [period, setPeriod] = useState("all");

  const filtered = useMemo(() => {
    if (period === "all") return entries;
    const cutoff = new Date();
    if (period === "month") cutoff.setDate(cutoff.getDate() - 30);
    if (period === "week") cutoff.setDate(cutoff.getDate() - 7);
    return entries.filter(e => new Date(e.date) >= cutoff);
  }, [entries, period]);

  const barData = useMemo(() => {
    const map = {};
    filtered.forEach(e => { map[e.user_name] = (map[e.user_name] || 0) + e.duration; });
    return Object.entries(map).map(([name, minuten]) => ({ name, minuten })).sort((a, b) => b.minuten - a.minuten);
  }, [filtered]);

  const lineData = useMemo(() => {
    if (!filtered.length) return [];
    const weekMap = {};
    filtered.forEach(e => {
      const d = new Date(e.date);
      const ws = new Date(d); ws.setDate(d.getDate() - d.getDay() + 1);
      const key = ws.toISOString().slice(0, 10);
      if (!weekMap[key]) weekMap[key] = {};
      weekMap[key][e.user_name] = (weekMap[key][e.user_name] || 0) + e.duration;
    });
    return Object.entries(weekMap).sort(([a], [b]) => a.localeCompare(b)).map(([week, data]) => ({ week: formatDate(week), ...data }));
  }, [filtered]);

  const allUserNames = useMemo(() => [...new Set(filtered.map(e => e.user_name))], [filtered]);

  const pieData = useMemo(() => {
    const map = {};
    filtered.forEach(e => {
      const t = ACTIVITY_TYPES.find(t => t.id === e.activity_type) || ACTIVITY_TYPES[3];
      map[t.label] = { value: (map[t.label]?.value || 0) + e.duration, color: t.color };
    });
    return Object.entries(map).map(([name, d]) => ({ name, value: d.value, color: d.color }));
  }, [filtered]);

  const totalMinutes = filtered.reduce((s, e) => s + e.duration, 0);
  const uniqueRestaurants = new Set(filtered.filter(e => e.restaurant).map(e => e.restaurant.toLowerCase())).size;

  return (
    <div style={S.container}>
      <div style={S.periodBar}>
        {[["all", "Gesamt"], ["month", "30 Tage"], ["week", "7 Tage"]].map(([k, l]) => (
          <button key={k} onClick={() => setPeriod(k)} style={{ ...S.periodBtn, ...(period === k ? S.periodBtnActive : {}) }}>{l}</button>
        ))}
      </div>

      <div style={S.statsRow}>
        <div style={S.statCard}><span style={S.statNum}>{formatMinutes(totalMinutes)}</span><span style={S.statLabel}>Gesamtzeit</span></div>
        <div style={S.statCard}><span style={S.statNum}>{filtered.length}</span><span style={S.statLabel}>Einträge</span></div>
        <div style={S.statCard}><span style={S.statNum}>{uniqueRestaurants}</span><span style={S.statLabel}>Restaurants</span></div>
      </div>

      {filtered.length === 0 ? <p style={S.empty}>Keine Daten für diesen Zeitraum.</p> : (
        <>
          <div style={S.chartCard}>
            <h3 style={S.chartTitle}>⏱️ Zeit pro Mitarbeiter</h3>
            <ResponsiveContainer width="100%" height={240}>
              <BarChart data={barData} margin={{ top: 5, right: 10, left: -10, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#2A2A2E" />
                <XAxis dataKey="name" tick={{ fill: "#8A8A8E", fontSize: 12 }} />
                <YAxis tick={{ fill: "#8A8A8E", fontSize: 11 }} tickFormatter={formatMinutes} />
                <Tooltip contentStyle={S.tooltip} formatter={formatMinutes} />
                <Bar dataKey="minuten" radius={[6, 6, 0, 0]}>
                  {barData.map((_, i) => <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div style={S.chartCard}>
            <h3 style={S.chartTitle}>📈 Trend (Wöchentlich)</h3>
            <ResponsiveContainer width="100%" height={240}>
              <LineChart data={lineData} margin={{ top: 5, right: 10, left: -10, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#2A2A2E" />
                <XAxis dataKey="week" tick={{ fill: "#8A8A8E", fontSize: 11 }} />
                <YAxis tick={{ fill: "#8A8A8E", fontSize: 11 }} tickFormatter={formatMinutes} />
                <Tooltip contentStyle={S.tooltip} formatter={formatMinutes} />
                <Legend />
                {allUserNames.map((name, i) => (
                  <Line key={name} type="monotone" dataKey={name} stroke={CHART_COLORS[i % CHART_COLORS.length]} strokeWidth={2} dot={{ r: 3 }} />
                ))}
              </LineChart>
            </ResponsiveContainer>
          </div>

          <div style={S.chartCard}>
            <h3 style={S.chartTitle}>🎯 Aktivitätsverteilung</h3>
            <ResponsiveContainer width="100%" height={260}>
              <PieChart>
                <Pie data={pieData} cx="50%" cy="50%" outerRadius={90} innerRadius={45} dataKey="value"
                  label={({ name, percent }) => `${name} ${(percent * 100).toFixed(0)}%`} labelLine={{ stroke: "#555" }}>
                  {pieData.map((d, i) => <Cell key={i} fill={d.color} />)}
                </Pie>
                <Tooltip contentStyle={S.tooltip} formatter={formatMinutes} />
              </PieChart>
            </ResponsiveContainer>
          </div>

          <div style={S.chartCard}>
            <h3 style={S.chartTitle}>🏆 Rangliste</h3>
            {barData.map((d, i) => (
              <div key={d.name} style={S.rankRow}>
                <span style={S.rankPos}>{i === 0 ? "🥇" : i === 1 ? "🥈" : i === 2 ? "🥉" : `${i + 1}.`}</span>
                <span style={S.rankName}>{d.name}</span>
                <div style={S.rankBarOuter}>
                  <div style={{ ...S.rankBarInner, width: `${(d.minuten / barData[0].minuten) * 100}%`, background: CHART_COLORS[i % CHART_COLORS.length] }} />
                </div>
                <span style={S.rankValue}>{formatMinutes(d.minuten)}</span>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/* ═══════════════════════════════════════════════════════
   MANAGE VIEW (Admin only)
   ═══════════════════════════════════════════════════════ */
function ManageView({ users, onAddUser, onDeleteUser }) {
  const [newName, setNewName] = useState("");
  const [newUser, setNewUser] = useState("");
  const [newPass, setNewPass] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  const addUser = async () => {
    if (!newName.trim() || !newUser.trim() || !newPass.trim()) { setMsg("❌ Alle Felder ausfüllen!"); return; }
    setBusy(true);
    try {
      await onAddUser(newUser.trim().toLowerCase(), newPass.trim(), newName.trim());
      setNewName(""); setNewUser(""); setNewPass("");
      setMsg("✅ Mitarbeiter hinzugefügt!");
      setTimeout(() => setMsg(""), 3000);
    } catch (e) {
      setMsg("❌ " + (e.message.includes("duplicate") ? "Username existiert bereits!" : e.message));
    }
    setBusy(false);
  };

  return (
    <div style={S.container}>
      <div style={S.card}>
        <h3 style={S.cardTitle}>Neuen Mitarbeiter anlegen</h3>
        <div style={S.inputGroup}>
          <input style={S.input} placeholder="Anzeigename" value={newName} onChange={e => setNewName(e.target.value)} />
        </div>
        <div style={S.formRow}>
          <div style={S.formCol}>
            <input style={S.input} placeholder="Username" value={newUser} onChange={e => setNewUser(e.target.value)} />
          </div>
          <div style={S.formCol}>
            <input style={S.input} type="password" placeholder="Passwort" value={newPass} onChange={e => setNewPass(e.target.value)} />
          </div>
        </div>
        {msg && <p style={{ ...S.error, color: msg.startsWith("✅") ? "#6BBF6A" : "#D94F5C" }}>{msg}</p>}
        <button style={{ ...S.btnPrimary, opacity: busy ? 0.6 : 1 }} onClick={addUser} disabled={busy}>
          {busy ? "Speichert..." : "Hinzufügen"}
        </button>
      </div>

      <h3 style={{ ...S.cardTitle, marginTop: 24 }}>Mitarbeiter ({users.length})</h3>
      {users.map(u => (
        <div key={u.id} style={S.userRow}>
          <div>
            <span style={S.userDisplayName}>{u.display_name}</span>
            <span style={S.userUsername}>@{u.username}</span>
            {u.role === "admin" && <span style={S.adminBadge}>Admin</span>}
          </div>
          {u.role !== "admin" && (
            <button onClick={() => onDeleteUser(u.id)} style={S.delBtn}>🗑</button>
          )}
        </div>
      ))}
    </div>
  );
}

/* ═══════════════════════════════════════════════════════
   STYLES
   ═══════════════════════════════════════════════════════ */
const S = {
  app: { fontFamily: "'DM Sans', -apple-system, sans-serif", background: "#111113", minHeight: "100vh", color: "#E5E5EA" },
  loginBg: { minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: "linear-gradient(145deg, #111113 0%, #1A1A1F 50%, #111113 100%)", padding: 20 },
  loginCard: { background: "#1C1C1E", borderRadius: 20, padding: 36, width: "100%", maxWidth: 360, textAlign: "center", border: "1px solid #2A2A2E", boxShadow: "0 20px 60px rgba(0,0,0,0.5)" },
  loginLogo: { fontSize: 56, marginBottom: 8 },
  loginTitle: { fontFamily: "'Space Mono', monospace", fontSize: 28, fontWeight: 700, color: "#E8913A", margin: "0 0 4px" },
  loginSubtitle: { fontSize: 14, color: "#8A8A8E", margin: "0 0 28px" },
  header: { display: "flex", alignItems: "center", justifyContent: "space-between", padding: "10px 12px", background: "#1C1C1E", borderBottom: "1px solid #2A2A2E", position: "sticky", top: 0, zIndex: 100, flexWrap: "wrap", gap: 6 },
  headerLeft: { display: "flex", alignItems: "center", gap: 8 },
  headerTitle: { fontFamily: "'Space Mono', monospace", fontWeight: 700, fontSize: 15, color: "#E8913A" },
  headerRight: { display: "flex", alignItems: "center", gap: 8 },
  userName: { fontSize: 12, color: "#8A8A8E" },
  nav: { display: "flex", gap: 3 },
  navBtn: { background: "transparent", border: "1px solid transparent", color: "#8A8A8E", padding: "5px 8px", borderRadius: 8, fontSize: 13, cursor: "pointer", fontFamily: "'DM Sans', sans-serif", display: "flex", alignItems: "center", gap: 4 },
  navBtnActive: { background: "#E8913A22", borderColor: "#E8913A44", color: "#E8913A" },
  navLabel: { fontSize: 12, display: "inline" },
  logoutBtn: { background: "transparent", border: "1px solid #3A3A3E", color: "#8A8A8E", padding: "4px 8px", borderRadius: 6, fontSize: 12, cursor: "pointer", fontFamily: "'DM Sans', sans-serif" },
  refreshBtn: { background: "transparent", border: "none", fontSize: 14, cursor: "pointer", padding: "2px 4px" },
  container: { maxWidth: 640, margin: "0 auto", padding: "16px 12px" },
  card: { background: "#1C1C1E", borderRadius: 16, padding: 18, border: "1px solid #2A2A2E" },
  cardTitle: { fontFamily: "'Space Mono', monospace", fontSize: 15, fontWeight: 700, color: "#E5E5EA", margin: "0 0 14px" },
  inputGroup: { marginBottom: 12 },
  input: { width: "100%", background: "#2A2A2E", border: "1px solid #3A3A3E", borderRadius: 10, padding: "10px 14px", color: "#E5E5EA", fontSize: 14, fontFamily: "'DM Sans', sans-serif", outline: "none", boxSizing: "border-box" },
  label: { display: "block", fontSize: 12, color: "#8A8A8E", marginBottom: 4, fontWeight: 500 },
  formRow: { display: "flex", gap: 10, marginBottom: 12 },
  formCol: { flex: 1 },
  error: { fontSize: 13, color: "#D94F5C", margin: "8px 0" },
  btnPrimary: { background: "linear-gradient(135deg, #E8913A, #D47A28)", border: "none", color: "#fff", padding: "11px 24px", borderRadius: 10, fontSize: 14, fontWeight: 600, cursor: "pointer", fontFamily: "'DM Sans', sans-serif", width: "100%", boxShadow: "0 4px 14px rgba(232,145,58,0.3)" },
  btnSecondary: { background: "transparent", border: "1px solid #3A3A3E", color: "#8A8A8E", padding: "11px 24px", borderRadius: 10, fontSize: 14, cursor: "pointer", fontFamily: "'DM Sans', sans-serif", flex: "0 0 auto" },
  fabBtn: { background: "linear-gradient(135deg, #E8913A, #D47A28)", border: "none", color: "#fff", padding: "14px 28px", borderRadius: 14, fontSize: 15, fontWeight: 600, cursor: "pointer", fontFamily: "'DM Sans', sans-serif", width: "100%", boxShadow: "0 4px 20px rgba(232,145,58,0.25)" },
  typeGrid: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 16 },
  typeBtn: { display: "flex", flexDirection: "column", alignItems: "center", gap: 4, padding: "12px 8px", borderRadius: 12, border: "1px solid #3A3A3E", background: "#2A2A2E", color: "#8A8A8E", cursor: "pointer", fontFamily: "'DM Sans', sans-serif" },
  entryList: { display: "flex", flexDirection: "column", gap: 10 },
  entryCard: { background: "#1C1C1E", borderRadius: 14, padding: "12px 14px", border: "1px solid #2A2A2E" },
  entryHeader: { display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 6 },
  typeBadge: { display: "inline-flex", alignItems: "center", gap: 4, padding: "3px 10px", borderRadius: 20, fontSize: 12, fontWeight: 500 },
  entryUser: { fontSize: 13, fontWeight: 600, color: "#E5E5EA" },
  entryMeta: { fontSize: 11, color: "#8A8A8E" },
  entryRestaurant: { fontSize: 13, color: "#E8913A", margin: "5px 0 0" },
  entryNotes: { fontSize: 13, color: "#AEAEB2", margin: "5px 0 0", lineHeight: 1.5 },
  delBtn: { background: "transparent", border: "none", cursor: "pointer", fontSize: 14, padding: "2px 6px", borderRadius: 6, color: "#8A8A8E" },
  empty: { textAlign: "center", color: "#8A8A8E", fontSize: 14, padding: 40 },
  periodBar: { display: "flex", gap: 6, marginBottom: 16 },
  periodBtn: { flex: 1, padding: "8px", borderRadius: 8, border: "1px solid #3A3A3E", background: "#1C1C1E", color: "#8A8A8E", fontSize: 13, cursor: "pointer", fontFamily: "'DM Sans', sans-serif", textAlign: "center" },
  periodBtnActive: { background: "#E8913A22", borderColor: "#E8913A", color: "#E8913A" },
  statsRow: { display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10, marginBottom: 20 },
  statCard: { background: "#1C1C1E", borderRadius: 14, padding: "14px 10px", border: "1px solid #2A2A2E", textAlign: "center", display: "flex", flexDirection: "column", gap: 4 },
  statNum: { fontFamily: "'Space Mono', monospace", fontSize: 18, fontWeight: 700, color: "#E8913A" },
  statLabel: { fontSize: 10, color: "#8A8A8E", textTransform: "uppercase", letterSpacing: 0.5 },
  chartCard: { background: "#1C1C1E", borderRadius: 16, padding: "14px 10px", border: "1px solid #2A2A2E", marginBottom: 14 },
  chartTitle: { fontFamily: "'Space Mono', monospace", fontSize: 13, fontWeight: 700, color: "#E5E5EA", margin: "0 0 10px" },
  tooltip: { background: "#2A2A2E", border: "1px solid #3A3A3E", borderRadius: 8, color: "#E5E5EA", fontSize: 12 },
  rankRow: { display: "flex", alignItems: "center", gap: 8, padding: "8px 0", borderBottom: "1px solid #2A2A2E" },
  rankPos: { fontSize: 16, width: 28, textAlign: "center" },
  rankName: { fontSize: 13, fontWeight: 600, width: 70, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" },
  rankBarOuter: { flex: 1, height: 8, background: "#2A2A2E", borderRadius: 4, overflow: "hidden" },
  rankBarInner: { height: "100%", borderRadius: 4, transition: "width 0.6s ease" },
  rankValue: { fontSize: 11, color: "#8A8A8E", fontFamily: "'Space Mono', monospace", width: 55, textAlign: "right" },
  userRow: { display: "flex", justifyContent: "space-between", alignItems: "center", padding: "12px 14px", background: "#1C1C1E", borderRadius: 12, border: "1px solid #2A2A2E", marginBottom: 8 },
  userDisplayName: { fontSize: 14, fontWeight: 600 },
  userUsername: { fontSize: 12, color: "#8A8A8E", marginLeft: 8 },
  adminBadge: { fontSize: 10, background: "#E8913A33", color: "#E8913A", padding: "2px 8px", borderRadius: 10, marginLeft: 8, fontWeight: 600 },
  main: { paddingBottom: 40 },
};

/**
 * DROPPED — Persistencia en caché local (localStorage) y respaldos CSV / JSON
 */
window.Dropped = window.Dropped || {};

(function (App) {
  const { STORAGE_KEYS, DEFAULT_SETTINGS, SAMPLE_ORDERS } = App.Config;

  function deepClone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function mergeSettings(saved) {
    const base = deepClone(DEFAULT_SETTINGS);
    if (!saved || typeof saved !== "object") return base;
    return {
      ...base,
      ...saved,
      locker: { ...base.locker, ...(saved.locker || {}) },
      deadlines: { ...base.deadlines, ...(saved.deadlines || {}) }
    };
  }

  function touchLastSaved() {
    try {
      localStorage.setItem(STORAGE_KEYS.LAST_SAVED, new Date().toISOString());
    } catch {
      // Ignorar si el almacenamiento está restringido
    }
  }

  function getStorageHealth() {
    try {
      const testKey = "__dropped_cache_test__";
      localStorage.setItem(testKey, "1");
      localStorage.removeItem(testKey);

      let totalBytes = 0;
      Object.values(STORAGE_KEYS).forEach((k) => {
        const val = localStorage.getItem(k);
        if (val) totalBytes += val.length * 2;
      });

      return {
        available: true,
        kbUsed: Math.max(0.1, Math.round((totalBytes / 1024) * 10) / 10),
        lastSaved: localStorage.getItem(STORAGE_KEYS.LAST_SAVED) || null
      };
    } catch {
      return { available: false, kbUsed: 0, lastSaved: null };
    }
  }

  function isOnboarded() {
    try {
      return localStorage.getItem(STORAGE_KEYS.ONBOARDED) === "1";
    } catch {
      return false;
    }
  }

  function markOnboarded() {
    try {
      localStorage.setItem(STORAGE_KEYS.ONBOARDED, "1");
    } catch {
      // Ignorar
    }
  }

  function loadSettings() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.SETTINGS);
      return raw ? mergeSettings(JSON.parse(raw)) : deepClone(DEFAULT_SETTINGS);
    } catch {
      return deepClone(DEFAULT_SETTINGS);
    }
  }

  function saveSettings(settings) {
    const clean = mergeSettings(settings);
    localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(clean));
    touchLastSaved();
    return clean;
  }

  function loadMode() {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.MODE);
      return saved === "live" ? "live" : "demo";
    } catch {
      return "demo";
    }
  }

  function saveMode(mode) {
    const clean = mode === "live" ? "live" : "demo";
    localStorage.setItem(STORAGE_KEYS.MODE, clean);
    return clean;
  }

  function loadOrders(mode = "live") {
    const key = mode === "demo" ? STORAGE_KEYS.DEMO_ORDERS : STORAGE_KEYS.ORDERS;
    try {
      const raw = localStorage.getItem(key);
      if (raw !== null) {
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
      }
      if (mode === "demo") {
        const seeded = deepClone(SAMPLE_ORDERS);
        localStorage.setItem(key, JSON.stringify(seeded));
        return seeded;
      }
      return [];
    } catch {
      return mode === "demo" ? deepClone(SAMPLE_ORDERS) : [];
    }
  }

  function saveOrders(orders, mode = "live") {
    const key = mode === "demo" ? STORAGE_KEYS.DEMO_ORDERS : STORAGE_KEYS.ORDERS;
    localStorage.setItem(key, JSON.stringify(orders));
    touchLastSaved();
  }

  function resetDemoOrders() {
    const fresh = deepClone(SAMPLE_ORDERS);
    localStorage.setItem(STORAGE_KEYS.DEMO_ORDERS, JSON.stringify(fresh));
    touchLastSaved();
    return fresh;
  }

  // =========================================================================
  // EXPORTACIÓN (JSON y CSV compatible con Excel)
  // =========================================================================
  function triggerDownload(content, filename, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function exportBackup(settings, orders) {
    const payload = {
      app: "DROPPED",
      version: 2,
      exportedAt: new Date().toISOString(),
      settings,
      orders
    };
    const stamp = new Date().toISOString().slice(0, 10);
    triggerDownload(JSON.stringify(payload, null, 2), `dropped-respaldo-${stamp}.json`, "application/json");
  }

  const CSV_HEADERS = [
    "id",
    "clientName",
    "clientContact",
    "store",
    "description",
    "tracking",
    "pricingMode",
    "weightLbs",
    "fixedFeeUsd",
    "deliveryType",
    "status",
    "isPersonalShopper",
    "productValueUsd",
    "depositPaid",
    "createdAt",
    "freightUsd_ref",
    "totalHnl_ref",
    "pendingHnl_ref"
  ];

  function csvEscape(value) {
    const str = String(value ?? "");
    if (/[",\r\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  }

  function exportOrdersCsv(orders, settings) {
    const rows = [CSV_HEADERS.join(",")];
    orders.forEach((o) => {
      const fin = App.Calc ? App.Calc.calculateOrderFinancials(o, settings) : null;
      const line = [
        o.id || "",
        o.clientName || "",
        o.clientContact || "",
        o.store || "Otra",
        o.description || "",
        o.tracking || "",
        o.pricingMode || "weight",
        o.weightLbs ?? 0,
        o.fixedFeeUsd ?? 0,
        o.deliveryType || "pickup_kennedy",
        o.status || "cotizado",
        o.isPersonalShopper ? "true" : "false",
        o.productValueUsd ?? 0,
        o.depositPaid ? "true" : "false",
        o.createdAt || new Date().toISOString(),
        fin ? fin.freightUsd : "",
        fin ? fin.totalHnl : "",
        fin ? fin.pendingHnl : ""
      ].map(csvEscape);
      rows.push(line.join(","));
    });

    const stamp = new Date().toISOString().slice(0, 10);
    // BOM UTF-8 (\uFEFF) para que Excel abra acentos y ñ correctamente
    triggerDownload("\uFEFF" + rows.join("\r\n"), `dropped-pedidos-${stamp}.csv`, "text/csv;charset=utf-8");
  }

  // =========================================================================
  // IMPORTACIÓN (Auto-detección CSV o JSON)
  // =========================================================================
  function parseCsvRows(text) {
    const clean = text.replace(/^\uFEFF/, "");
    const rows = [];
    let row = [];
    let field = "";
    let inQuotes = false;

    for (let i = 0; i < clean.length; i++) {
      const ch = clean[i];
      const next = clean[i + 1];

      if (inQuotes) {
        if (ch === '"' && next === '"') {
          field += '"';
          i++;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          field += ch;
        }
      } else {
        if (ch === '"') {
          inQuotes = true;
        } else if (ch === ",") {
          row.push(field);
          field = "";
        } else if (ch === "\r" && next === "\n") {
          row.push(field);
          rows.push(row);
          row = [];
          field = "";
          i++;
        } else if (ch === "\n" || ch === "\r") {
          row.push(field);
          rows.push(row);
          row = [];
          field = "";
        } else {
          field += ch;
        }
      }
    }
    if (field.length > 0 || row.length > 0) {
      row.push(field);
      rows.push(row);
    }
    return rows.filter((r) => r.some((cell) => cell.trim() !== ""));
  }

  function parseCsvBackup(csvText) {
    const rows = parseCsvRows(csvText);
    if (rows.length < 2) {
      throw new Error("El archivo CSV está vacío o no contiene pedidos.");
    }

    const headers = rows[0].map((h) => h.trim());
    const idx = (name) => headers.indexOf(name);

    if (idx("clientName") === -1) {
      throw new Error("El CSV no tiene el formato de respaldo DROPPED (falta la columna clientName).");
    }

    const get = (row, name, fallback = "") => {
      const i = idx(name);
      return i >= 0 && row[i] !== undefined ? row[i].trim() : fallback;
    };

    const orders = rows.slice(1).map((r, n) => ({
      id: get(r, "id") || `ord-csv-${Date.now()}-${n}`,
      clientName: get(r, "clientName") || "Cliente sin nombre",
      clientContact: get(r, "clientContact"),
      store: get(r, "store") || "Otra",
      description: get(r, "description"),
      tracking: get(r, "tracking"),
      pricingMode: get(r, "pricingMode") === "fixed" ? "fixed" : "weight",
      weightLbs: Math.max(0, Number(get(r, "weightLbs", "1")) || 0),
      fixedFeeUsd: Math.max(0, Number(get(r, "fixedFeeUsd", "0")) || 0),
      deliveryType: get(r, "deliveryType") || "pickup_kennedy",
      status: get(r, "status") || "cotizado",
      isPersonalShopper: get(r, "isPersonalShopper").toLowerCase() === "true",
      productValueUsd: Math.max(0, Number(get(r, "productValueUsd", "0")) || 0),
      depositPaid: get(r, "depositPaid").toLowerCase() === "true",
      createdAt: get(r, "createdAt") || new Date().toISOString()
    }));

    return { format: "csv", settings: null, orders };
  }

  function parseBackupFile(fileText, fileName = "") {
    const trimmed = String(fileText || "").trim();
    const isJson = fileName.toLowerCase().endsWith(".json") || trimmed.startsWith("{") || trimmed.startsWith("[");

    if (isJson) {
      const data = JSON.parse(trimmed);
      if (!data || typeof data !== "object" || !Array.isArray(data.orders)) {
        throw new Error("El archivo JSON no tiene un formato válido de respaldo DROPPED.");
      }
      return {
        format: "json",
        settings: mergeSettings(data.settings),
        orders: data.orders
      };
    }

    return parseCsvBackup(trimmed);
  }

  App.Storage = {
    loadSettings,
    saveSettings,
    loadMode,
    saveMode,
    loadOrders,
    saveOrders,
    resetDemoOrders,
    getStorageHealth,
    isOnboarded,
    markOnboarded,
    exportBackup,
    exportOrdersCsv,
    parseBackupFile,
    getSampleOrders: () => deepClone(SAMPLE_ORDERS)
  };
})(window.Dropped);

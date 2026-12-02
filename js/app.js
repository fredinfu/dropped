/**
 * DROPPED — Controlador principal de la SPA
 * Gestiona navegación, Dashboard, CRUD de pedidos, Calculadora/DMs y Configuración.
 */
(function (App) {
  const { ORDER_STATUSES, DELIVERY_OPTIONS, LOCAL_LIMITS, getStatusMeta } = App.Config;
  const {
    loadSettings,
    saveSettings,
    loadMode,
    saveMode,
    loadOrders,
    saveOrders,
    resetDemoOrders,
    compressReceiptImage,
    estimateDataUrlKb,
    getStorageHealth,
    isOnboarded,
    markOnboarded,
    exportBackup,
    exportOrdersCsv,
    parseBackupFile
  } = App.Storage;
  const { formatUsd, formatHnl, calculateOrderFinancials, calculateDashboardMetrics, getDeadlineInfo, computeWeightFreightUsd, getDeliveryFeeHnl, round2 } = App.Calc;
  const { generateTemplate, generateAddressMessage, generateRulesMessage } = App.Templates;

  // Estado global de la aplicación
  const initialMode = loadMode();
  const state = {
    view: "dashboard",
    mode: initialMode, // "demo" | "live"
    settings: loadSettings(),
    orders: loadOrders(initialMode),
    search: "",
    filterStatus: "all",
    filterStore: "all",
    activeTemplate: "quote",
    draftReceiptImage: ""
  };

  // Helpers DOM y seguridad XSS
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function showToast(message) {
    const container = $("#toast-container");
    const el = document.createElement("div");
    el.className = "toast";
    el.textContent = message;
    container.appendChild(el);
    setTimeout(() => el.remove(), 2600);
  }

  async function copyToClipboard(text, successMsg = "Copiado al portapapeles") {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        ta.remove();
      }
      showToast(successMsg);
    } catch {
      showToast("No se pudo copiar automáticamente; selecciona el texto manualmente.");
    }
  }

  // =========================================================================
  // NAVEGACIÓN
  // =========================================================================
  const VIEW_TITLES = {
    dashboard: "Dashboard",
    orders: "Clientes y Pedidos",
    calculator: "Cotizar & Mensajes DM",
    settings: "Configuración y Respaldo"
  };

  function setView(viewName) {
    state.view = viewName;
    $$(".view").forEach((v) => v.classList.toggle("active", v.id === `view-${viewName}`));
    $$(".nav-item, .bottom-nav-item").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.view === viewName);
    });
    $("#page-title").textContent = VIEW_TITLES[viewName] || "DROPPED";
    window.scrollTo({ top: 0, behavior: "instant" });

    if (viewName === "dashboard") renderDashboard();
    if (viewName === "orders") renderOrders();
    if (viewName === "calculator") renderCalculator();
    if (viewName === "settings") populateSettingsForm();
  }

  // =========================================================================
  // MODO DEMO / MODO REAL (INICIAR DE CERO)
  // =========================================================================
  function switchMode(targetMode, { startEmptyIfDemoLeftovers = false } = {}) {
    state.mode = saveMode(targetMode);
    let loaded = loadOrders(state.mode);

    // Si en una versión anterior quedaron solo pedidos ord-demo-* en live, iniciar limpio en 0
    if (
      state.mode === "live" &&
      startEmptyIfDemoLeftovers &&
      loaded.length > 0 &&
      loaded.every((o) => String(o.id || "").startsWith("ord-demo-"))
    ) {
      loaded = [];
      saveOrders(loaded, "live");
    }

    state.orders = loaded;
    syncGlobalUI();
    renderCurrentView();

    if (state.mode === "demo") {
      showToast("Modo Demo activado (tus datos reales siguen guardados)");
    } else if (state.orders.length === 0) {
      showToast("Modo Real listo — iniciando desde cero");
    } else {
      showToast(`Modo Real activado (${state.orders.length} pedidos tuyos)`);
    }
  }

  // =========================================================================
  // RENDER: GLOBAL / TOPBAR
  // =========================================================================
  function getReceiptPhotoCount(excludeOrderId = null) {
    return state.orders.filter((o) => Boolean(o.receiptImage) && o.id !== excludeOrderId).length;
  }

  function isReceiptLimitReached(excludeOrderId = null) {
    return getReceiptPhotoCount(excludeOrderId) >= LOCAL_LIMITS.MAX_RECEIPT_PHOTOS;
  }

  function openLimitModal() {
    $("#limit-firebase-link").href = LOCAL_LIMITS.FIREBASE_APP_URL;
    $("#limit-modal").classList.remove("hidden");
  }

  function closeLimitModal() {
    $("#limit-modal").classList.add("hidden");
  }

  function syncGlobalUI() {
    $("#topbar-exchange-rate").value = state.settings.exchangeRate;
    $("#nav-orders-count").textContent = state.orders.length;

    const isDemo = state.mode === "demo";
    $("#demo-banner").classList.toggle("hidden", !isDemo);
    const topBtn = $("#topbar-mode-btn");
    topBtn.classList.toggle("is-demo", isDemo);
    $("#topbar-mode-label").textContent = isDemo ? "Modo Demo" : "Ver Demo";
    $("#sidebar-mode-btn").textContent = isDemo ? "Iniciar de cero" : "Ver Modo Demo";

    // Banner de límite de 100 pedidos con foto en versión local (aviso desde 80 fotos)
    const photoCount = getReceiptPhotoCount();
    const limitBanner = $("#limit-banner");
    const showLimitBanner = photoCount >= LOCAL_LIMITS.WARN_RECEIPTS_AT;
    limitBanner.classList.toggle("hidden", !showLimitBanner);
    if (showLimitBanner) {
      const full = photoCount >= LOCAL_LIMITS.MAX_RECEIPT_PHOTOS;
      limitBanner.classList.toggle("is-full", full);
      $("#limit-banner-tag").textContent = `${photoCount} / ${LOCAL_LIMITS.MAX_RECEIPT_PHOTOS} fotos`;
      $("#limit-banner-msg").textContent = full
        ? "Límite de 100 fotos alcanzado. Puedes seguir creando pedidos sin foto o migrar tu respaldo a Firebase."
        : `Llevas ${photoCount} de ${LOCAL_LIMITS.MAX_RECEIPT_PHOTOS} pedidos con foto en la versión local. Prepara tu respaldo para Firebase.`;
    }

    updateClientsDatalist();
  }

  function updateClientsDatalist() {
    const names = [...new Set(state.orders.map((o) => o.clientName).filter(Boolean))];
    $("#clients-datalist").innerHTML = names.map((n) => `<option value="${escapeHtml(n)}"></option>`).join("");
  }

  // =========================================================================
  // RENDER: DASHBOARD
  // =========================================================================
  function renderDashboard() {
    const metrics = calculateDashboardMetrics(state.orders, state.settings);

    // 1. Fechas límite de campaña
    const deadlineItems = [
      { label: "Shein", date: state.settings.deadlines.shein, type: "cutoff" },
      { label: "eBay", date: state.settings.deadlines.ebay, type: "cutoff" },
      { label: "Amazon / USA", date: state.settings.deadlines.amazon, type: "cutoff" },
      { label: "Entregas TGU", date: state.settings.deadlines.deliveryStart, type: "delivery" }
    ];

    $("#dashboard-deadlines").innerHTML = deadlineItems
      .map((item) => {
        const info = getDeadlineInfo(item.date);
        const cls = item.type === "delivery" ? "delivery" : info.urgent ? "urgent" : "";
        return `
          <div class="deadline-card ${cls}">
            <div class="deadline-top">
              <span class="deadline-store">${escapeHtml(item.label)}</span>
              <span class="deadline-badge">${escapeHtml(info.badge)}</span>
            </div>
            <span class="deadline-date">${escapeHtml(info.formatted)}</span>
          </div>
        `;
      })
      .join("");

    // 2. Tarjetas KPI
    const photoCount = getReceiptPhotoCount();
    $("#dashboard-kpis").innerHTML = `
      <div class="kpi-card">
        <span class="kpi-label">Clientes / Paquetes</span>
        <span class="kpi-value">${metrics.activeClients} <span style="font-size:0.95rem;color:var(--text-muted);font-weight:600">/ ${metrics.totalOrders}</span></span>
        <span class="kpi-sub">Pedidos con foto: ${photoCount} / ${LOCAL_LIMITS.MAX_RECEIPT_PHOTOS}</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Libras Acumuladas</span>
        <span class="kpi-value">${metrics.totalLbs} lb</span>
        <span class="kpi-sub">${metrics.activeSuitcaseLbs} lb en tránsito / maleta</span>
      </div>
      <div class="kpi-card highlight">
        <span class="kpi-label">Ingresos Proyectados</span>
        <span class="kpi-value">${formatUsd(metrics.projectedUsd)}</span>
        <span class="kpi-sub">${formatHnl(metrics.projectedHnl)}</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Saldo Pendiente</span>
        <span class="kpi-value" style="color:var(--accent-hover)">${formatUsd(metrics.pendingUsd)}</span>
        <span class="kpi-sub">${formatHnl(metrics.pendingHnl)} por cobrar</span>
      </div>
    `;

    // 3. Capacidad de maletas
    const cap = Math.max(1, Number(state.settings.suitcaseCapacityLbs) || 50);
    const pct = Math.min(100, Math.round((metrics.activeSuitcaseLbs / cap) * 100));
    const bar = $("#capacity-bar");
    bar.style.width = `${pct}%`;
    bar.classList.toggle("over", metrics.activeSuitcaseLbs > cap);
    $("#capacity-label").textContent = `${metrics.activeSuitcaseLbs} / ${cap} lb`;
    const remaining = round2(cap - metrics.activeSuitcaseLbs);
    $("#capacity-helper").textContent =
      remaining >= 0
        ? `Quedan ${remaining} lb disponibles en maleta (excluye cotizados y entregados).`
        : `Excediste la meta por ${Math.abs(remaining)} lb. Considera abrir otra maleta.`;

    // Casillero USA mini
    $("#dash-locker-name").textContent = state.settings.locker.name;
    $("#dash-locker-address").textContent = state.settings.locker.address;
    $("#dash-locker-phone").textContent = state.settings.locker.phone;

    // 4. Pipeline por estado
    $("#dashboard-pipeline").innerHTML = ORDER_STATUSES.map(
      (st) => `
      <button class="pipeline-row" data-filter-jump="${st.id}" type="button">
        <span class="pipeline-left">
          <span class="status-dot" style="background:${st.color}"></span>
          <span>${escapeHtml(st.label)}</span>
        </span>
        <span class="pipeline-count">${metrics.statusCounts[st.id] || 0}</span>
      </button>
    `
    ).join("");

    // 5. Pedidos recientes
    const recent = [...state.orders]
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      .slice(0, 4);

    if (!recent.length) {
      $("#dashboard-recent").innerHTML = `
        <div class="empty-state">
          <strong>Aún no hay pedidos registrados</strong>
          Crea tu primer pedido con el botón "+ Pedido".
        </div>
      `;
      return;
    }

    $("#dashboard-recent").innerHTML = recent
      .map((ord) => {
        const st = getStatusMeta(ord.status);
        const fin = calculateOrderFinancials(ord, state.settings);
        return `
          <div class="recent-item">
            <div class="recent-main">
              <div class="recent-title">
                <span>${escapeHtml(ord.clientName)}</span>
                <span class="status-badge ${st.badgeClass}">${escapeHtml(st.label)}</span>
              </div>
              <div class="recent-desc">${escapeHtml(ord.store)} · ${escapeHtml(ord.description)}</div>
            </div>
            <div class="recent-right">
              <strong>${formatHnl(fin.pendingHnl > 0 ? fin.pendingHnl : fin.totalHnl)}</strong>
              <div class="muted">${ord.pricingMode === "fixed" ? "Tarifa fija" : `${ord.weightLbs} lb`}</div>
            </div>
          </div>
        `;
      })
      .join("");
  }

  // =========================================================================
  // RENDER: PEDIDOS (CRUD)
  // =========================================================================
  function getFilteredOrders() {
    const q = state.search.trim().toLowerCase();
    return [...state.orders]
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      .filter((ord) => {
        if (state.filterStatus !== "all" && ord.status !== state.filterStatus) return false;
        if (state.filterStore !== "all" && ord.store !== state.filterStore) return false;
        if (q) {
          const hay = `${ord.clientName} ${ord.clientContact} ${ord.description} ${ord.tracking} ${ord.store}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
  }

  function renderOrders() {
    const list = getFilteredOrders();
    $("#orders-results-meta").textContent = `Mostrando ${list.length} de ${state.orders.length} pedidos`;

    if (!list.length) {
      const restoreHint =
        state.orders.length === 0 && state.mode === "live"
          ? `<div style="margin-top:0.85rem;display:flex;justify-content:center;gap:0.5rem;flex-wrap:wrap;">
               <button class="btn btn-primary btn-sm" id="empty-new-order-btn" type="button">+ Crear primer pedido</button>
               <button class="btn btn-secondary btn-sm" id="empty-restore-btn" type="button">Restaurar backup (.CSV / .JSON)</button>
             </div>`
          : "";
      $("#orders-list").innerHTML = `
        <div class="empty-state" style="grid-column: 1 / -1;">
          <strong>No se encontraron pedidos</strong>
          ${state.orders.length === 0 ? "Tu espacio está listo para empezar desde cero o restaurar un respaldo." : "Prueba ajustando los filtros o agrega un nuevo pedido."}
          ${restoreHint}
        </div>
      `;
      const emptyNew = $("#empty-new-order-btn");
      if (emptyNew) emptyNew.addEventListener("click", () => openOrderModal());
      const emptyRestore = $("#empty-restore-btn");
      if (emptyRestore) emptyRestore.addEventListener("click", () => $("#import-backup-input").click());
      return;
    }

    $("#orders-list").innerHTML = list
      .map((ord) => {
        const st = getStatusMeta(ord.status);
        const fin = calculateOrderFinancials(ord, state.settings);
        const deliveryMeta = DELIVERY_OPTIONS[ord.deliveryType] || DELIVERY_OPTIONS.pickup_kennedy;

        const statusOptionsHtml = ORDER_STATUSES.map(
          (s) => `<option value="${s.id}" ${s.id === ord.status ? "selected" : ""}>${escapeHtml(s.label)}</option>`
        ).join("");

        return `
          <article class="order-card" data-order-id="${escapeHtml(ord.id)}">
            <div class="order-card-top">
              <div>
                <div class="order-client">${escapeHtml(ord.clientName)}</div>
                <div class="order-contact">${escapeHtml(ord.clientContact)}</div>
              </div>
              <span class="status-badge ${st.badgeClass}">${escapeHtml(st.label)}</span>
            </div>

            <div class="order-tags">
              <span class="tag tag-store">${escapeHtml(ord.store)}</span>
              <span class="tag">${ord.pricingMode === "fixed" ? `Tarifa fija ${formatUsd(ord.fixedFeeUsd)}` : `${ord.weightLbs} lb (${fin.billableLbs} lb fact.)`}</span>
              <span class="tag">${escapeHtml(deliveryMeta.short)}${fin.deliveryHnl > 0 ? ` +L${fin.deliveryHnl}` : ""}</span>
              ${ord.isPersonalShopper ? `<span class="tag tag-shopper">Personal Shopper ${ord.depositPaid ? "· 50% ✓" : "· 50% pend."}</span>` : ""}
              ${
                ord.receiptImage
                  ? `<button class="receipt-chip" data-view-receipt="${escapeHtml(ord.id)}" type="button" title="Ver comprobante de transferencia">🧾 Comprobante (${estimateDataUrlKb(ord.receiptImage)} KB)</button>`
                  : ""
              }
            </div>

            <p class="order-desc">${escapeHtml(ord.description)}</p>

            ${
              ord.tracking
                ? `<div class="order-tracking">
                     <span>Tracking:</span>
                     <code>${escapeHtml(ord.tracking)}</code>
                     <button class="btn-link" data-copy-tracking="${escapeHtml(ord.tracking)}" type="button">Copiar</button>
                   </div>`
                : `<div class="muted" style="font-size:0.78rem;">Sin tracking registrado aún</div>`
            }

            <div class="order-financials">
              <div class="fin-cell">
                <span>Flete + Envío TGU</span>
                <strong>${formatUsd(fin.freightAndDeliveryUsd)} · ${formatHnl(fin.freightAndDeliveryHnl)}</strong>
              </div>
              <div class="fin-cell">
                <span>${ord.status === "entregado" ? "Estado de cobro" : "Saldo pendiente"}</span>
                <strong style="color:${ord.status === "entregado" ? "var(--success)" : "var(--accent-hover)"}">
                  ${ord.status === "entregado" ? "Pagado ✓" : `${formatHnl(fin.pendingHnl)} (${formatUsd(fin.pendingUsd)})`}
                </strong>
              </div>
            </div>

            <div class="order-card-footer">
              <select class="inline-status-select" data-quick-status="${escapeHtml(ord.id)}" aria-label="Cambiar estado">
                ${statusOptionsHtml}
              </select>
              <div class="order-actions">
                <button class="btn btn-secondary btn-xs" data-msg-order="${escapeHtml(ord.id)}" type="button" title="Generar mensaje DM">DM</button>
                <button class="btn btn-ghost btn-xs" data-edit-order="${escapeHtml(ord.id)}" type="button">Editar</button>
                <button class="btn btn-danger-outline btn-xs" data-delete-order="${escapeHtml(ord.id)}" type="button">Borrar</button>
              </div>
            </div>
          </article>
        `;
      })
      .join("");
  }

  // =========================================================================
  // MODAL: CREAR / EDITAR PEDIDO
  // =========================================================================
  function setModalReceiptPreview(dataUrl, customMetaText = "") {
    state.draftReceiptImage = dataUrl || "";
    const wrap = $("#order-receipt-preview-wrap");
    const img = $("#order-receipt-preview");
    const removeBtn = $("#order-receipt-remove");
    const meta = $("#order-receipt-meta");
    const uploadLabel = $("#order-receipt-upload-label");
    const limitBtn = $("#order-receipt-limit-btn");

    const editingId = $("#order-id").value || null;
    const locked = !state.draftReceiptImage && isReceiptLimitReached(editingId);

    uploadLabel.classList.toggle("hidden", locked);
    limitBtn.classList.toggle("hidden", !locked);

    if (state.draftReceiptImage) {
      img.src = state.draftReceiptImage;
      wrap.classList.remove("hidden");
      removeBtn.classList.remove("hidden");
      meta.textContent = customMetaText || `Comprobante guardado (${estimateDataUrlKb(state.draftReceiptImage)} KB)`;
    } else {
      img.removeAttribute("src");
      wrap.classList.add("hidden");
      removeBtn.classList.add("hidden");
      meta.textContent = locked
        ? "Límite de 100 fotos alcanzado (puedes guardar el pedido sin foto)"
        : "Sin comprobante adjunto";
    }
  }

  function openReceiptLightbox(orderId) {
    const ord = state.orders.find((o) => o.id === orderId);
    if (!ord || !ord.receiptImage) return;
    const kb = estimateDataUrlKb(ord.receiptImage);
    $("#receipt-modal-title").textContent = `Comprobante — ${ord.clientName}`;
    $("#receipt-modal-sub").textContent = `${ord.store} · ${kb} KB comprimido en caché`;
    $("#receipt-lightbox-img").src = ord.receiptImage;

    const ext = ord.receiptImage.startsWith("data:image/webp") ? "webp" : "jpg";
    const safeName = ord.clientName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "cliente";
    const dl = $("#receipt-download-link");
    dl.href = ord.receiptImage;
    dl.download = `comprobante-${safeName}.${ext}`;

    $("#receipt-modal").classList.remove("hidden");
  }

  function closeReceiptLightbox() {
    $("#receipt-modal").classList.add("hidden");
  }

  function openOrderModal(orderId = null) {
    const form = $("#order-form");
    form.reset();
    $("#order-id").value = orderId || "";
    setModalReceiptPreview("");

    if (orderId) {
      const ord = state.orders.find((o) => o.id === orderId);
      if (!ord) return;
      $("#order-modal-title").textContent = "Editar Pedido";
      $("#order-id").value = ord.id;
      $("#order-client-name").value = ord.clientName;
      $("#order-client-contact").value = ord.clientContact;
      $("#order-store").value = ord.store;
      $("#order-status").value = ord.status;
      $("#order-description").value = ord.description;
      $("#order-tracking").value = ord.tracking || "";
      $("#order-pricing-mode").value = ord.pricingMode;
      $("#order-weight").value = ord.weightLbs ?? 1;
      $("#order-fixed-fee").value = ord.fixedFeeUsd ?? 30;
      $("#order-delivery").value = ord.deliveryType;
      $("#order-personal-shopper").checked = Boolean(ord.isPersonalShopper);
      $("#order-product-value").value = ord.productValueUsd || "";
      $("#order-deposit-paid").checked = Boolean(ord.depositPaid);
      setModalReceiptPreview(ord.receiptImage || "");
    } else {
      $("#order-modal-title").textContent = "Nuevo Pedido";
      $("#order-status").value = "cotizado";
      $("#order-pricing-mode").value = "weight";
      $("#order-weight").value = 1;
      $("#order-delivery").value = "pickup_kennedy";
    }

    syncOrderModalFields();
    $("#order-modal").classList.remove("hidden");
    $("#order-client-name").focus();
  }

  function closeOrderModal() {
    $("#order-modal").classList.add("hidden");
  }

  function syncOrderModalFields() {
    const mode = $("#order-pricing-mode").value;
    $("#order-weight-group").classList.toggle("hidden", mode === "fixed");
    $("#order-fixed-group").classList.toggle("hidden", mode !== "fixed");

    const isShopper = $("#order-personal-shopper").checked;
    $("#order-shopper-fields").classList.toggle("hidden", !isShopper);

    const draft = readOrderFormValues();
    const fin = calculateOrderFinancials(draft, state.settings);
    const shopperTxt = draft.isPersonalShopper && fin.depositUsd > 0
      ? `<span>Anticipo 50%: <strong>${formatUsd(fin.depositUsd)}</strong></span>`
      : "";

    $("#order-form-preview").innerHTML = `
      <span>Total estimado: <strong>${formatUsd(fin.totalUsd)} (${formatHnl(fin.totalHnl)})</strong></span>
      ${shopperTxt || `<span>Saldo pendiente: <strong>${formatHnl(fin.pendingHnl)}</strong></span>`}
    `;
  }

  function readOrderFormValues() {
    return {
      id: $("#order-id").value || `ord-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      clientName: $("#order-client-name").value.trim(),
      clientContact: $("#order-client-contact").value.trim(),
      store: $("#order-store").value,
      status: $("#order-status").value,
      description: $("#order-description").value.trim(),
      tracking: $("#order-tracking").value.trim(),
      pricingMode: $("#order-pricing-mode").value,
      weightLbs: Math.max(0, Number($("#order-weight").value) || 0),
      fixedFeeUsd: Math.max(0, Number($("#order-fixed-fee").value) || 0),
      deliveryType: $("#order-delivery").value,
      isPersonalShopper: $("#order-personal-shopper").checked,
      productValueUsd: Math.max(0, Number($("#order-product-value").value) || 0),
      depositPaid: $("#order-deposit-paid").checked,
      receiptImage: state.draftReceiptImage || ""
    };
  }

  function handleOrderSubmit(e) {
    e.preventDefault();
    const values = readOrderFormValues();
    const existingIdx = state.orders.findIndex((o) => o.id === values.id);

    // El límite de 100 aplica únicamente a pedidos con foto adjunta
    if (values.receiptImage && isReceiptLimitReached(existingIdx >= 0 ? values.id : null)) {
      values.receiptImage = "";
      setModalReceiptPreview("");
      openLimitModal();
      showToast("Límite de 100 fotos alcanzado. Guarda el pedido sin foto o migra a Firebase.");
      return;
    }

    const prevOrders = [...state.orders];

    if (existingIdx >= 0) {
      state.orders[existingIdx] = {
        ...state.orders[existingIdx],
        ...values,
        updatedAt: new Date().toISOString()
      };
    } else {
      state.orders.unshift({
        ...values,
        createdAt: new Date().toISOString()
      });
    }

    const res = saveOrders(state.orders, state.mode);
    if (!res.ok) {
      state.orders = prevOrders;
      showToast(res.error);
      return;
    }

    showToast(existingIdx >= 0 ? "Pedido actualizado" : "Pedido creado");
    closeOrderModal();
    syncGlobalUI();
    renderCurrentView();
  }

  // =========================================================================
  // RENDER: CALCULADORA & GENERADOR DE MENSAJES
  // =========================================================================
  function renderCalculator() {
    const select = $("#calc-order-select");
    const prevVal = select.value;
    select.innerHTML =
      `<option value="">— Cotización manual rápida —</option>` +
      state.orders
        .map((o) => `<option value="${escapeHtml(o.id)}">${escapeHtml(o.clientName)} — ${escapeHtml(o.store)} (${o.pricingMode === "fixed" ? formatUsd(o.fixedFeeUsd) : `${o.weightLbs} lb`})</option>`)
        .join("");
    if (prevVal && state.orders.some((o) => o.id === prevVal)) {
      select.value = prevVal;
    }

    updateCalculatorOutput();
  }

  function loadOrderIntoCalculator(orderId, defaultTemplate = "billing") {
    const ord = state.orders.find((o) => o.id === orderId);
    if (!ord) return;

    setView("calculator");
    $("#calc-order-select").value = ord.id;
    $("#calc-client-name").value = ord.clientName;
    $("#calc-client-phone").value = ord.clientContact || "";
    $("#calc-mode").value = ord.pricingMode;
    $("#calc-weight-min").value = ord.weightLbs || 1;
    $("#calc-weight-max").value = "";
    $("#calc-fixed-usd").value = ord.fixedFeeUsd || 30;
    $("#calc-delivery").value = ord.deliveryType;
    $("#calc-product-usd").value = ord.isPersonalShopper ? ord.productValueUsd : "";
    $("#calc-deposit-paid").checked = Boolean(ord.depositPaid);

    state.activeTemplate = ord.status === "cotizado" ? "quote" : defaultTemplate;
    $$(".tab-btn").forEach((b) => b.classList.toggle("active", b.dataset.template === state.activeTemplate));
    updateCalculatorOutput();
  }

  function normalizeWhatsAppPhone(raw) {
    const digits = String(raw || "").replace(/\D/g, "");
    if (digits.length === 8) return `504${digits}`; // Número local de Honduras (+504)
    if (digits.length >= 10) return digits;
    return "";
  }

  function getCalculatorInput() {
    return {
      clientName: $("#calc-client-name").value.trim(),
      clientPhone: $("#calc-client-phone").value.trim(),
      mode: $("#calc-mode").value,
      weightMin: Number($("#calc-weight-min").value) || 1,
      weightMax: Number($("#calc-weight-max").value) || 0,
      fixedUsd: Number($("#calc-fixed-usd").value) || 0,
      deliveryType: $("#calc-delivery").value,
      productUsd: Number($("#calc-product-usd").value) || 0,
      depositPaid: $("#calc-deposit-paid").checked
    };
  }

  function updateCalculatorOutput() {
    const input = getCalculatorInput();
    $("#calc-weight-fields").classList.toggle("hidden", input.mode === "fixed");
    $("#calc-fixed-fields").classList.toggle("hidden", input.mode !== "fixed");

    const rate = Number(state.settings.exchangeRate) || 25.5;
    const deliveryHnl = getDeliveryFeeHnl(input.deliveryType, state.settings);
    const freightMinUsd =
      input.mode === "fixed"
        ? round2(Math.max(0, input.fixedUsd))
        : computeWeightFreightUsd(input.weightMin, state.settings);
    const freightMaxUsd =
      input.mode === "weight" && input.weightMax > input.weightMin
        ? computeWeightFreightUsd(input.weightMax, state.settings)
        : null;

    const productHnl = round2(input.productUsd * rate);
    const depositHnl = input.productUsd > 0 ? round2(input.productUsd * 0.5 * rate) : 0;
    const totalMinHnl = round2(freightMinUsd * rate + deliveryHnl + productHnl - (input.depositPaid ? depositHnl : 0));
    const totalMaxHnl = freightMaxUsd ? round2(freightMaxUsd * rate + deliveryHnl + productHnl - (input.depositPaid ? depositHnl : 0)) : null;

    $("#calc-live-summary").innerHTML = `
      <div class="calc-summary-row">
        <span>Flete (${input.mode === "fixed" ? "tarifa fija" : `tasa L${rate.toFixed(2)}`})</span>
        <strong>${freightMaxUsd ? `${formatUsd(freightMinUsd)} – ${formatUsd(freightMaxUsd)}` : formatUsd(freightMinUsd)}</strong>
      </div>
      <div class="calc-summary-row">
        <span>Entrega en TGU</span>
        <strong>${deliveryHnl > 0 ? `+${formatHnl(deliveryHnl)}` : "Pick-up Gratis (L0)"}</strong>
      </div>
      ${
        input.productUsd > 0
          ? `<div class="calc-summary-row">
               <span>Anticipo 50% Personal Shopper</span>
               <strong>${formatUsd(input.productUsd * 0.5)} (${input.depositPaid ? "Pagado ✓" : "Pendiente"})</strong>
             </div>`
          : ""
      }
      <div class="calc-summary-row calc-summary-total">
        <span>Total a cobrar</span>
        <span>${totalMaxHnl ? `${formatHnl(totalMinHnl)} – ${formatHnl(totalMaxHnl)}` : `${formatHnl(totalMinHnl)} (${formatUsd(totalMinHnl / rate)})`}</span>
      </div>
    `;

    $("#message-preview").value = generateTemplate(state.activeTemplate, input, state.settings);
  }

  // =========================================================================
  // RENDER: CONFIGURACIÓN Y RESPALDO
  // =========================================================================
  function renderStorageHealth() {
    const box = $("#storage-health-box");
    if (!box) return;
    const health = getStorageHealth();
    box.classList.toggle("warn", !health.available);

    if (!health.available) {
      box.innerHTML = `
        <span class="cache-status-left">⚠️ Caché local bloqueada (modo incógnito o permisos)</span>
        <span>Usa Exportar CSV/JSON para guardar</span>
      `;
      return;
    }

    const lastText = health.lastSaved
      ? new Date(health.lastSaved).toLocaleString("es-HN", { dateStyle: "short", timeStyle: "short" })
      : "Ahora";
    const modeLabel = state.mode === "demo" ? "Modo Demo" : "Modo Real";
    const receiptCount = state.orders.filter((o) => Boolean(o.receiptImage)).length;
    box.innerHTML = `
      <span class="cache-status-left">
        <span class="status-dot" style="background:var(--success)"></span>
        Caché local activa en este dispositivo (${modeLabel})
      </span>
      <span class="muted">${health.kbUsed} KB (${health.percentUsed}%) · ${receiptCount} comprobantes · ${escapeHtml(lastText)}</span>
    `;
  }

  function populateSettingsForm() {
    const s = state.settings;
    $("#set-rate-lb").value = s.ratePerLbUsd;
    $("#set-min-fee").value = s.minPackageFeeUsd;
    $("#set-exchange-rate").value = s.exchangeRate;
    $("#set-delivery-hnl").value = s.deliveryFeeHnl;
    $("#set-rounding").value = s.roundingMode;
    $("#set-capacity").value = s.suitcaseCapacityLbs;
    $("#set-locker-name").value = s.locker.name;
    $("#set-locker-address").value = s.locker.address;
    $("#set-locker-phone").value = s.locker.phone;
    $("#set-date-shein").value = s.deadlines.shein;
    $("#set-date-ebay").value = s.deadlines.ebay;
    $("#set-date-amazon").value = s.deadlines.amazon;
    $("#set-date-delivery").value = s.deadlines.deliveryStart;
    renderStorageHealth();
  }

  function handleSettingsSubmit(e) {
    e.preventDefault();
    state.settings = saveSettings({
      ratePerLbUsd: Math.max(1, Number($("#set-rate-lb").value) || 9),
      minPackageFeeUsd: Math.max(1, Number($("#set-min-fee").value) || 9),
      exchangeRate: Math.max(1, Number($("#set-exchange-rate").value) || 25.5),
      deliveryFeeHnl: Math.max(0, Number($("#set-delivery-hnl").value) || 0),
      roundingMode: $("#set-rounding").value,
      suitcaseCapacityLbs: Math.max(1, Number($("#set-capacity").value) || 50),
      locker: {
        name: $("#set-locker-name").value.trim(),
        address: $("#set-locker-address").value.trim(),
        phone: $("#set-locker-phone").value.trim()
      },
      deadlines: {
        shein: $("#set-date-shein").value,
        ebay: $("#set-date-ebay").value,
        amazon: $("#set-date-amazon").value,
        deliveryStart: $("#set-date-delivery").value
      }
    });

    syncGlobalUI();
    showToast("Configuración guardada");
  }

  function renderCurrentView() {
    if (state.view === "dashboard") renderDashboard();
    else if (state.view === "orders") renderOrders();
    else if (state.view === "calculator") renderCalculator();
    else if (state.view === "settings") populateSettingsForm();
  }

  // =========================================================================
  // INICIALIZACIÓN Y EVENTOS
  // =========================================================================
  function populateStatusSelects() {
    const options = ORDER_STATUSES.map((s) => `<option value="${s.id}">${escapeHtml(s.label)}</option>`).join("");
    $("#orders-filter-status").innerHTML = `<option value="all">Todos los estados</option>${options}`;
    $("#order-status").innerHTML = options;
  }

  function bindEvents() {
    // Navegación
    $$(".nav-item, .bottom-nav-item").forEach((btn) => {
      btn.addEventListener("click", () => setView(btn.dataset.view));
    });

    $$("[data-jump-view]").forEach((btn) => {
      btn.addEventListener("click", () => setView(btn.dataset.jumpView));
    });

    // Tasa de cambio en vivo desde la barra superior
    $("#topbar-exchange-rate").addEventListener("input", (e) => {
      const val = Number(e.target.value);
      if (val >= 1) {
        state.settings.exchangeRate = val;
        saveSettings(state.settings);
        renderCurrentView();
      }
    });

    // Botones Nuevo Pedido
    ["#sidebar-new-order-btn", "#topbar-new-order-btn", "#orders-new-btn"].forEach((sel) => {
      $(sel).addEventListener("click", () => openOrderModal());
    });

    // Alternar Modo Demo / Iniciar de cero (Modo Real)
    ["#topbar-mode-btn", "#sidebar-mode-btn"].forEach((sel) => {
      $(sel).addEventListener("click", () => {
        if (state.mode === "demo") {
          switchMode("live", { startEmptyIfDemoLeftovers: true });
        } else {
          switchMode("demo");
        }
      });
    });

    $("#banner-start-fresh-btn").addEventListener("click", () => {
      switchMode("live", { startEmptyIfDemoLeftovers: true });
    });

    $("#banner-reset-demo-btn").addEventListener("click", () => {
      state.orders = resetDemoOrders();
      syncGlobalUI();
      renderCurrentView();
      showToast("5 pedidos de ejemplo restaurados");
    });

    // Copiar Dirección USA / Reglas
    ["#sidebar-copy-locker-btn", "#dash-copy-locker-btn"].forEach((sel) => {
      $(sel).addEventListener("click", () => {
        copyToClipboard(generateAddressMessage({ clientName: "" }, state.settings), "Dirección USA copiada");
      });
    });

    $("#dash-copy-rules-btn").addEventListener("click", () => {
      copyToClipboard(generateRulesMessage(state.settings), "Reglas y fechas límite copiadas");
    });

    // Pipeline click → filtrar pedidos
    $("#dashboard-pipeline").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-filter-jump]");
      if (!btn) return;
      state.filterStatus = btn.dataset.filterJump;
      $("#orders-filter-status").value = state.filterStatus;
      setView("orders");
    });

    // Buscador y filtros de Pedidos
    $("#orders-search").addEventListener("input", (e) => {
      state.search = e.target.value;
      renderOrders();
    });

    $("#orders-filter-status").addEventListener("change", (e) => {
      state.filterStatus = e.target.value;
      renderOrders();
    });

    $("#orders-filter-store").addEventListener("change", (e) => {
      state.filterStore = e.target.value;
      renderOrders();
    });

    // Acciones en tarjetas de Pedidos (delegación)
    $("#orders-list").addEventListener("click", (e) => {
      const editBtn = e.target.closest("[data-edit-order]");
      if (editBtn) return openOrderModal(editBtn.dataset.editOrder);

      const delBtn = e.target.closest("[data-delete-order]");
      if (delBtn) {
        const id = delBtn.dataset.deleteOrder;
        if (confirm("¿Eliminar este pedido de forma permanente?")) {
          state.orders = state.orders.filter((o) => o.id !== id);
          saveOrders(state.orders, state.mode);
          syncGlobalUI();
          renderOrders();
          showToast("Pedido eliminado");
        }
        return;
      }

      const msgBtn = e.target.closest("[data-msg-order]");
      if (msgBtn) return loadOrderIntoCalculator(msgBtn.dataset.msgOrder);

      const trackBtn = e.target.closest("[data-copy-tracking]");
      if (trackBtn) return copyToClipboard(trackBtn.dataset.copyTracking, "Tracking copiado");

      const receiptBtn = e.target.closest("[data-view-receipt]");
      if (receiptBtn) return openReceiptLightbox(receiptBtn.dataset.viewReceipt);
    });

    // Cambio rápido de estado en tarjeta
    $("#orders-list").addEventListener("change", (e) => {
      const sel = e.target.closest("[data-quick-status]");
      if (!sel) return;
      const ord = state.orders.find((o) => o.id === sel.dataset.quickStatus);
      if (!ord) return;
      ord.status = sel.value;
      ord.updatedAt = new Date().toISOString();
      saveOrders(state.orders, state.mode);
      renderOrders();
      showToast(`Estado actualizado a: ${getStatusMeta(ord.status).label}`);
    });

    // Modal de pedido
    $("#order-modal-close").addEventListener("click", closeOrderModal);
    $("#order-modal-cancel").addEventListener("click", closeOrderModal);
    $("#order-modal").addEventListener("click", (e) => {
      if (e.target.id === "order-modal") closeOrderModal();
    });
    $("#order-form").addEventListener("submit", handleOrderSubmit);

    // Subir y comprimir foto de comprobante de transferencia
    $("#order-receipt-input").addEventListener("change", async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      $("#order-receipt-meta").textContent = "Comprimiendo imagen para texto...";
      try {
        const result = await compressReceiptImage(file);
        setModalReceiptPreview(
          result.dataUrl,
          `Original ${result.originalKb} KB → Comprimido ${result.compressedKb} KB (-${result.savingsPct}%)`
        );
        showToast(`Comprobante comprimido a ${result.compressedKb} KB`);
      } catch (err) {
        setModalReceiptPreview("");
        showToast(err.message || "Error al comprimir la imagen");
      }
      e.target.value = "";
    });

    $("#order-receipt-remove").addEventListener("click", () => {
      setModalReceiptPreview("");
    });

    $("#order-receipt-limit-btn").addEventListener("click", openLimitModal);

    // Lightbox de comprobante
    $("#receipt-modal-close").addEventListener("click", closeReceiptLightbox);
    $("#receipt-modal-ok").addEventListener("click", closeReceiptLightbox);
    $("#receipt-modal").addEventListener("click", (e) => {
      if (e.target.id === "receipt-modal") closeReceiptLightbox();
    });

    // Autocompletar contacto si el cliente ya existe
    $("#order-client-name").addEventListener("change", (e) => {
      const name = e.target.value.trim().toLowerCase();
      const match = state.orders.find((o) => o.clientName.toLowerCase() === name);
      if (match && !$("#order-client-contact").value.trim()) {
        $("#order-client-contact").value = match.clientContact;
      }
    });

    [
      "#order-pricing-mode",
      "#order-weight",
      "#order-fixed-fee",
      "#order-delivery",
      "#order-personal-shopper",
      "#order-product-value",
      "#order-deposit-paid",
      "#order-status"
    ].forEach((sel) => {
      $(sel).addEventListener("input", syncOrderModalFields);
      $(sel).addEventListener("change", syncOrderModalFields);
    });

    // Calculadora & Plantillas
    $("#calc-order-select").addEventListener("change", (e) => {
      if (e.target.value) loadOrderIntoCalculator(e.target.value, state.activeTemplate);
    });

    $("#calc-reset-btn").addEventListener("click", () => {
      $("#calc-order-select").value = "";
      $("#calc-client-name").value = "";
      $("#calc-client-phone").value = "";
      $("#calc-mode").value = "weight";
      $("#calc-weight-min").value = "2";
      $("#calc-weight-max").value = "";
      $("#calc-fixed-usd").value = "35";
      $("#calc-delivery").value = "pickup_kennedy";
      $("#calc-product-usd").value = "";
      $("#calc-deposit-paid").checked = false;
      updateCalculatorOutput();
    });

    [
      "#calc-client-name",
      "#calc-client-phone",
      "#calc-mode",
      "#calc-weight-min",
      "#calc-weight-max",
      "#calc-fixed-usd",
      "#calc-delivery",
      "#calc-product-usd",
      "#calc-deposit-paid"
    ].forEach((sel) => {
      $(sel).addEventListener("input", updateCalculatorOutput);
      $(sel).addEventListener("change", updateCalculatorOutput);
    });

    $$(".tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.activeTemplate = btn.dataset.template;
        $$(".tab-btn").forEach((b) => b.classList.toggle("active", b === btn));
        updateCalculatorOutput();
      });
    });

    $("#copy-message-btn").addEventListener("click", () => {
      copyToClipboard($("#message-preview").value, "Mensaje copiado — listo para pegar");
    });

    $("#send-whatsapp-btn").addEventListener("click", () => {
      const phone = normalizeWhatsAppPhone($("#calc-client-phone").value);
      if (!phone) {
        showToast("Ingresa un número de WhatsApp válido (8+ dígitos) para enviarlo directo");
        $("#calc-client-phone").focus();
        return;
      }
      const msg = encodeURIComponent($("#message-preview").value);
      window.open(`https://wa.me/${phone}?text=${msg}`, "_blank", "noopener,noreferrer");
    });

    // Configuración y Respaldo (CSV + JSON)
    $("#settings-form").addEventListener("submit", handleSettingsSubmit);

    $("#export-csv-btn").addEventListener("click", () => {
      exportOrdersCsv(state.orders, state.settings);
      showToast(`Respaldo .csv descargado (${state.orders.length} pedidos)`);
    });

    $("#export-json-btn").addEventListener("click", () => {
      exportBackup(state.settings, state.orders);
      showToast("Respaldo completo .json descargado");
    });

    function handleBackupFileSelect(file, { switchToLive = false, closeWelcome = false } = {}) {
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = parseBackupFile(String(reader.result), file.name);
          const importedPhotos = parsed.orders.filter((o) => Boolean(o.receiptImage)).length;
          if (importedPhotos > LOCAL_LIMITS.MAX_RECEIPT_PHOTOS) {
            if (closeWelcome) $("#welcome-modal").classList.add("hidden");
            showToast(`Este respaldo tiene ${importedPhotos} fotos (límite local: ${LOCAL_LIMITS.MAX_RECEIPT_PHOTOS}). Restáuralo en Firebase.`);
            openLimitModal();
            return;
          }
          if (parsed.settings) {
            state.settings = saveSettings(parsed.settings);
          }
          if (switchToLive || state.mode === "demo") {
            state.mode = saveMode("live");
          }
          state.orders = parsed.orders;
          saveOrders(state.orders, state.mode);
          markOnboarded();
          if (closeWelcome) $("#welcome-modal").classList.add("hidden");
          syncGlobalUI();
          renderCurrentView();
          const fmt = parsed.format.toUpperCase();
          showToast(`Respaldo ${fmt} restaurado en Modo Real (${state.orders.length} pedidos)`);
        } catch (err) {
          showToast(err.message || "Error al importar el archivo de respaldo");
        }
      };
      reader.readAsText(file);
    }

    $("#import-backup-input").addEventListener("change", (e) => {
      const file = e.target.files && e.target.files[0];
      handleBackupFileSelect(file, { switchToLive: true });
      e.target.value = "";
    });

    $("#open-welcome-btn").addEventListener("click", () => {
      $("#welcome-modal").classList.remove("hidden");
    });

    // Modal de Bienvenida / Restaurar Backup (primer uso en dispositivo nuevo)
    const closeWelcomeModal = () => {
      markOnboarded();
      $("#welcome-modal").classList.add("hidden");
    };

    $("#welcome-modal-close").addEventListener("click", closeWelcomeModal);
    $("#welcome-demo-btn").addEventListener("click", () => {
      closeWelcomeModal();
      switchMode("demo");
    });
    $("#welcome-fresh-btn").addEventListener("click", () => {
      closeWelcomeModal();
      switchMode("live", { startEmptyIfDemoLeftovers: true });
    });
    $("#welcome-import-input").addEventListener("change", (e) => {
      const file = e.target.files && e.target.files[0];
      handleBackupFileSelect(file, { switchToLive: true, closeWelcome: true });
      e.target.value = "";
    });

    $("#load-demo-btn").addEventListener("click", () => {
      state.orders = resetDemoOrders();
      state.mode = saveMode("demo");
      syncGlobalUI();
      renderCurrentView();
      showToast("Modo Demo activado con los 5 pedidos de ejemplo");
    });

    $("#clear-data-btn").addEventListener("click", () => {
      const label = state.mode === "demo" ? "del Modo Demo" : "reales guardados";
      if (confirm(`¿Borrar TODOS los pedidos ${label} en este navegador?`)) {
        state.orders = [];
        saveOrders(state.orders, state.mode);
        syncGlobalUI();
        renderCurrentView();
        showToast("Todos los pedidos fueron eliminados");
      }
    });

    // Modal y Banner de límite de 100 pedidos / Migración a Firebase
    $("#limit-banner-export-btn").addEventListener("click", () => {
      exportBackup(state.settings, state.orders);
      showToast("Respaldo completo .json descargado");
    });
    $("#limit-banner-migrate-btn").addEventListener("click", openLimitModal);
    $("#limit-modal-close").addEventListener("click", closeLimitModal);
    $("#limit-modal-ok").addEventListener("click", closeLimitModal);
    $("#limit-modal").addEventListener("click", (e) => {
      if (e.target.id === "limit-modal") closeLimitModal();
    });
    $("#limit-export-json-btn").addEventListener("click", () => {
      exportBackup(state.settings, state.orders);
      showToast("Respaldo completo .json descargado — listo para Firebase");
    });
    $("#limit-export-csv-btn").addEventListener("click", () => {
      exportOrdersCsv(state.orders, state.settings);
      showToast("Respaldo .csv descargado — listo para Firebase");
    });

    // Cerrar modales con Escape
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        if (!$("#order-modal").classList.contains("hidden")) closeOrderModal();
        if (!$("#receipt-modal").classList.contains("hidden")) closeReceiptLightbox();
        if (!$("#limit-modal").classList.contains("hidden")) closeLimitModal();
      }
    });
  }

  // Boot
  populateStatusSelects();
  bindEvents();
  syncGlobalUI();
  renderDashboard();

  // Si es un dispositivo/navegador nuevo sin datos propios, ofrecer restaurar backup
  if (!isOnboarded()) {
    $("#welcome-modal").classList.remove("hidden");
  }
})(window.Dropped);

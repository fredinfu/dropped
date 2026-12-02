/**
 * DROPPED — Lógica de tarifas, conversiones USD/HNL, métricas y alertas de fechas
 */
window.Dropped = window.Dropped || {};

(function (App) {
  function round2(num) {
    return Math.round((Number(num) + Number.EPSILON) * 100) / 100;
  }

  function formatUsd(amount) {
    return `$${round2(amount).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }

  function formatHnl(amount) {
    return `L${round2(amount).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }

  /**
   * Calcula el flete por libra según la regla configurada.
   * Por defecto: libra o fracción redondeada hacia arriba, mínimo $9 USD (1 lb).
   */
  function computeWeightFreightUsd(weightLbs, settings) {
    const w = Math.max(0, Number(weightLbs) || 0);
    if (w === 0) return round2(settings.minPackageFeeUsd);
    const billableLbs = settings.roundingMode === "exact" ? Math.max(1, w) : Math.max(1, Math.ceil(w));
    const raw = billableLbs * Number(settings.ratePerLbUsd);
    return round2(Math.max(Number(settings.minPackageFeeUsd), raw));
  }

  function getDeliveryFeeHnl(deliveryType, settings) {
    return deliveryType === "delivery_tgu" ? Number(settings.deliveryFeeHnl || 0) : 0;
  }

  /**
   * Desglose financiero completo de un pedido.
   */
  function calculateOrderFinancials(order, settings) {
    const rate = Math.max(0.01, Number(settings.exchangeRate) || 25.5);
    const freightUsd =
      order.pricingMode === "fixed"
        ? round2(Math.max(0, Number(order.fixedFeeUsd) || 0))
        : computeWeightFreightUsd(order.weightLbs, settings);

    const freightHnl = round2(freightUsd * rate);
    const deliveryHnl = round2(getDeliveryFeeHnl(order.deliveryType, settings));
    const deliveryUsd = round2(deliveryHnl / rate);

    const isShopper = Boolean(order.isPersonalShopper && Number(order.productValueUsd) > 0);
    const productUsd = isShopper ? round2(Number(order.productValueUsd)) : 0;
    const depositUsd = isShopper ? round2(productUsd * 0.5) : 0;
    const depositHnl = round2(depositUsd * rate);

    // Total facturable al cliente (flete + delivery + producto si es Personal Shopper)
    const totalUsd = round2(freightUsd + deliveryUsd + productUsd);
    const totalHnl = round2(freightHnl + deliveryHnl + productUsd * rate);

    // Saldo pendiente según estado y si el anticipo ya se pagó
    let pendingUsd = totalUsd;
    let pendingHnl = totalHnl;

    if (order.status === "entregado") {
      pendingUsd = 0;
      pendingHnl = 0;
    } else if (isShopper && order.depositPaid) {
      pendingUsd = round2(Math.max(0, totalUsd - depositUsd));
      pendingHnl = round2(Math.max(0, totalHnl - depositHnl));
    }

    const billableLbs =
      order.pricingMode === "fixed"
        ? Number(order.weightLbs) || 0
        : settings.roundingMode === "exact"
        ? Math.max(1, Number(order.weightLbs) || 0)
        : Math.max(1, Math.ceil(Number(order.weightLbs) || 0));

    return {
      freightUsd,
      freightHnl,
      deliveryHnl,
      deliveryUsd,
      productUsd,
      depositUsd,
      depositHnl,
      totalUsd,
      totalHnl,
      pendingUsd,
      pendingHnl,
      billableLbs,
      freightAndDeliveryUsd: round2(freightUsd + deliveryUsd),
      freightAndDeliveryHnl: round2(freightHnl + deliveryHnl)
    };
  }

  /**
   * Métricas agregadas para el Dashboard.
   */
  function calculateDashboardMetrics(orders, settings) {
    const clientSet = new Set();
    let totalLbs = 0;
    let activeSuitcaseLbs = 0;
    let projectedUsd = 0;
    let projectedHnl = 0;
    let pendingUsd = 0;
    let pendingHnl = 0;
    let collectedUsd = 0;

    const statusCounts = {};
    App.Config.ORDER_STATUSES.forEach((s) => {
      statusCounts[s.id] = 0;
    });

    orders.forEach((order) => {
      const key = (order.clientContact || order.clientName || "").trim().toLowerCase();
      if (key) clientSet.add(key);

      const lbs = Math.max(0, Number(order.weightLbs) || 0);
      totalLbs += lbs;
      if (order.status !== "cotizado" && order.status !== "entregado") {
        activeSuitcaseLbs += lbs;
      }

      const fin = calculateOrderFinancials(order, settings);
      projectedUsd += fin.totalUsd;
      projectedHnl += fin.totalHnl;
      pendingUsd += fin.pendingUsd;
      pendingHnl += fin.pendingHnl;
      collectedUsd += fin.totalUsd - fin.pendingUsd;

      if (statusCounts[order.status] !== undefined) {
        statusCounts[order.status] += 1;
      }
    });

    return {
      activeClients: clientSet.size,
      totalOrders: orders.length,
      totalLbs: round2(totalLbs),
      activeSuitcaseLbs: round2(activeSuitcaseLbs),
      projectedUsd: round2(projectedUsd),
      projectedHnl: round2(projectedHnl),
      pendingUsd: round2(pendingUsd),
      pendingHnl: round2(pendingHnl),
      collectedUsd: round2(collectedUsd),
      statusCounts
    };
  }

  /**
   * Calcula días restantes y formato legible en español para fechas límite.
   */
  function getDeadlineInfo(isoDateStr) {
    if (!isoDateStr) return { formatted: "Sin fecha", badge: "—", urgent: false, passed: false };
    const [y, m, d] = isoDateStr.split("-").map(Number);
    const target = new Date(y, (m || 1) - 1, d || 1);
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const diffDays = Math.round((target - today) / 86400000);

    const months = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
    const formatted = `${target.getDate()} de ${months[target.getMonth()]}`;

    let badge = "";
    if (diffDays < 0) badge = "Cerrado";
    else if (diffDays === 0) badge = "¡Hoy!";
    else if (diffDays === 1) badge = "Mañana";
    else badge = `En ${diffDays} días`;

    return {
      formatted,
      badge,
      diffDays,
      urgent: diffDays >= 0 && diffDays <= 4,
      passed: diffDays < 0
    };
  }

  App.Calc = {
    round2,
    formatUsd,
    formatHnl,
    computeWeightFreightUsd,
    getDeliveryFeeHnl,
    calculateOrderFinancials,
    calculateDashboardMetrics,
    getDeadlineInfo
  };
})(window.Dropped);

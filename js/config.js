/**
 * DROPPED — Configuración por defecto, catálogos y datos de ejemplo
 */
window.Dropped = window.Dropped || {};

(function (App) {
  const STORAGE_KEYS = {
    SETTINGS: "dropped_settings_v1",
    ORDERS: "dropped_orders_v1",
    DEMO_ORDERS: "dropped_demo_orders_v1",
    MODE: "dropped_mode_v1",
    ONBOARDED: "dropped_onboarded_v1",
    LAST_SAVED: "dropped_last_saved_v1"
  };

  const LOCAL_LIMITS = {
    MAX_RECEIPT_PHOTOS: 100,
    WARN_RECEIPTS_AT: 80,
    FIREBASE_APP_URL: "https://dropped-tgu.web.app"
  };

  const CURRENT_YEAR = new Date().getFullYear();

  const DEFAULT_SETTINGS = {
    ratePerLbUsd: 9,
    minPackageFeeUsd: 9,
    exchangeRate: 25.5,
    deliveryFeeHnl: 90,
    roundingMode: "ceil", // "ceil" (libra o fracción) | "exact" (fracción exacta, mín. 1 lb)
    suitcaseCapacityLbs: 50,
    locker: {
      name: "Jhoseny Aguilar",
      address: "2000 Yates Cir, Knightdale, NC 27545, Estados Unidos",
      phone: "+1 (984) 332-8779"
    },
    deadlines: {
      shein: `${CURRENT_YEAR}-12-05`,
      ebay: `${CURRENT_YEAR}-12-08`,
      amazon: `${CURRENT_YEAR}-12-15`,
      deliveryStart: `${CURRENT_YEAR}-12-23`
    }
  };

  const ORDER_STATUSES = [
    { id: "cotizado", label: "Cotizado", badgeClass: "st-cotizado", color: "#94a3b8" },
    { id: "comprado", label: "Comprado / En tránsito USA", badgeClass: "st-comprado", color: "#60a5fa" },
    { id: "recibido_nc", label: "Recibido en NC", badgeClass: "st-recibido_nc", color: "#c084fc" },
    { id: "en_maleta", label: "En maleta / Viajando a HN", badgeClass: "st-en_maleta", color: "#fbbf24" },
    { id: "listo", label: "Listo para entrega", badgeClass: "st-listo", color: "#ff4d6d" },
    { id: "entregado", label: "Entregado y Pagado", badgeClass: "st-entregado", color: "#2dd4bf" }
  ];

  const DELIVERY_OPTIONS = {
    pickup_kennedy: { label: "Pick-up Col. Kennedy", short: "Pick-up Kennedy", feeHnl: 0 },
    pickup_san_angel: { label: "Pick-up Col. San Ángel", short: "Pick-up San Ángel", feeHnl: 0 },
    delivery_tgu: { label: "Delivery Tegucigalpa", short: "Delivery TGU", usesConfigFee: true }
  };

  const SAMPLE_ORDERS = [
    {
      id: "ord-demo-1",
      clientName: "Camila Reyes",
      clientContact: "@camila.reyes",
      store: "Shein",
      description: "Pedido ropa navideña (5 prendas + accesorios)",
      tracking: "92612903128338449512",
      pricingMode: "weight",
      weightLbs: 3.2,
      fixedFeeUsd: 0,
      deliveryType: "delivery_tgu",
      status: "recibido_nc",
      isPersonalShopper: false,
      productValueUsd: 0,
      depositPaid: false,
      createdAt: new Date(Date.now() - 86400000 * 4).toISOString()
    },
    {
      id: "ord-demo-2",
      clientName: "Andrés Mejía",
      clientContact: "+504 9876-5432",
      store: "Amazon",
      description: "AirPods Pro 2da Gen + Case protector",
      tracking: "TBA314829104500",
      pricingMode: "fixed",
      weightLbs: 0.8,
      fixedFeeUsd: 25,
      deliveryType: "pickup_kennedy",
      status: "en_maleta",
      isPersonalShopper: true,
      productValueUsd: 199,
      depositPaid: true,
      createdAt: new Date(Date.now() - 86400000 * 3).toISOString()
    },
    {
      id: "ord-demo-3",
      clientName: "Valeria Ochoa",
      clientContact: "@valeriaochoa.hn",
      store: "Sephora",
      description: "Rare Beauty Blush + Sol de Janeiro Set",
      tracking: "1Z999AA10123456784",
      pricingMode: "weight",
      weightLbs: 1.4,
      fixedFeeUsd: 0,
      deliveryType: "pickup_san_angel",
      status: "listo",
      isPersonalShopper: false,
      productValueUsd: 0,
      depositPaid: false,
      createdAt: new Date(Date.now() - 86400000 * 2).toISOString()
    },
    {
      id: "ord-demo-4",
      clientName: "Diego Zelaya",
      clientContact: "@diegoz_tgu",
      store: "eBay",
      description: "Tenis New Balance 550 Talla 10 US",
      tracking: "",
      pricingMode: "weight",
      weightLbs: 2.8,
      fixedFeeUsd: 0,
      deliveryType: "delivery_tgu",
      status: "comprado",
      isPersonalShopper: false,
      productValueUsd: 0,
      depositPaid: false,
      createdAt: new Date(Date.now() - 86400000).toISOString()
    },
    {
      id: "ord-demo-5",
      clientName: "Sofía Martínez",
      clientContact: "@sofimartinez",
      store: "Amazon",
      description: "Termo Stanley 40oz Rose Quartz",
      tracking: "TBA314900112233",
      pricingMode: "weight",
      weightLbs: 1.9,
      fixedFeeUsd: 0,
      deliveryType: "pickup_kennedy",
      status: "entregado",
      isPersonalShopper: false,
      productValueUsd: 0,
      depositPaid: false,
      createdAt: new Date(Date.now() - 86400000 * 6).toISOString()
    }
  ];

  App.Config = {
    STORAGE_KEYS,
    LOCAL_LIMITS,
    DEFAULT_SETTINGS,
    ORDER_STATUSES,
    DELIVERY_OPTIONS,
    SAMPLE_ORDERS,
    getStatusMeta(statusId) {
      return ORDER_STATUSES.find((s) => s.id === statusId) || ORDER_STATUSES[0];
    }
  };
})(window.Dropped);

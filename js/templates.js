/**
 * DROPPED — Generador de plantillas de mensajes (1-Click Copy para IG DM / WhatsApp)
 */
window.Dropped = window.Dropped || {};

(function (App) {
  const { formatUsd, formatHnl, computeWeightFreightUsd, getDeliveryFeeHnl, getDeadlineInfo, round2 } = App.Calc;

  function greeting(name) {
    const clean = (name || "").trim();
    return clean ? `¡Hola ${clean}! 👋` : "¡Hola! 👋";
  }

  function generateQuoteMessage(input, settings) {
    const rate = Number(settings.exchangeRate) || 25.5;
    const deliveryHnl = getDeliveryFeeHnl(input.deliveryType, settings);
    const deliveryUsd = round2(deliveryHnl / rate);
    const isFixed = input.mode === "fixed";

    let costLines = "";
    if (isFixed) {
      const feeUsd = round2(Math.max(0, Number(input.fixedUsd) || 0));
      const totalUsd = round2(feeUsd + deliveryUsd);
      const totalHnl = round2(feeUsd * rate + deliveryHnl);
      costLines =
        `📦 *Modalidad:* Tarifa fija especial\n` +
        `💵 *Flete estimado:* ${formatUsd(feeUsd)} (${formatHnl(feeUsd * rate)})`;
      if (deliveryHnl > 0) {
        costLines += `\n🛵 *Delivery TGU:* +${formatHnl(deliveryHnl)}\n✨ *Total estimado:* ${formatUsd(totalUsd)} / ${formatHnl(totalHnl)}`;
      }
    } else {
      const wMin = Math.max(0.1, Number(input.weightMin) || 1);
      const wMax = Number(input.weightMax) > wMin ? Number(input.weightMax) : null;
      const fMinUsd = computeWeightFreightUsd(wMin, settings);
      const fMinHnl = round2(fMinUsd * rate);

      if (wMax) {
        const fMaxUsd = computeWeightFreightUsd(wMax, settings);
        const fMaxHnl = round2(fMaxUsd * rate);
        costLines =
          `⚖️ *Peso estimado:* entre ${wMin} lb y ${wMax} lb\n` +
          `💵 *Flete estimado:* ${formatUsd(fMinUsd)} – ${formatUsd(fMaxUsd)} (${formatHnl(fMinHnl)} – ${formatHnl(fMaxHnl)})`;
      } else {
        costLines =
          `⚖️ *Peso estimado:* ${wMin} lb\n` +
          `💵 *Flete estimado:* ${formatUsd(fMinUsd)} (${formatHnl(fMinHnl)})`;
      }
      if (deliveryHnl > 0) {
        costLines += `\n🛵 *Delivery TGU:* +${formatHnl(deliveryHnl)} (o pick-up gratis en Col. Kennedy / San Ángel)`;
      }
    }

    const productUsd = Number(input.productUsd) || 0;
    const shopperNote =
      productUsd > 0
        ? `\n🛍️ *Personal Shopper:* Producto ${formatUsd(productUsd)} — se requiere *50% de anticipo* (${formatUsd(productUsd * 0.5)} / ${formatHnl(productUsd * 0.5 * rate)}) para realizar la compra.`
        : `\n🛒 *Cómo funciona:* Tú realizas la compra directamente en la tienda con nuestra dirección en USA y pagas el flete hasta que recibas tu paquete en Tegucigalpa.`;

    return (
      `${greeting(input.clientName)}\n` +
      `Aquí tienes tu cotización estimada con *DROPPED*:\n\n` +
      `${costLines}\n` +
      `📌 Tarifa base: ${formatUsd(settings.ratePerLbUsd)}/lb (mínimo ${formatUsd(settings.minPackageFeeUsd)} por paquete | Tasa L${rate.toFixed(2)}).\n` +
      `${shopperNote}\n\n` +
      `Avísame si te animas y te paso la dirección de nuestro casillero en USA 🚀`
    );
  }

  function generateAddressMessage(input, settings) {
    const { name, address, phone } = settings.locker;
    return (
      `${greeting(input.clientName)}\n` +
      `Estos son los datos de nuestro casillero en Estados Unidos para tu compra:\n\n` +
      `👤 *Nombre:* ${name}\n` +
      `📍 *Dirección:* ${address}\n` +
      `📞 *Teléfono:* ${phone}\n\n` +
      `*Solo sigue estos 3 pasos:*\n` +
      `1️⃣ Realiza tu compra en la tienda y coloca exactamente esa dirección de envío.\n` +
      `2️⃣ Cuando la tienda envíe tu paquete, mándanos por aquí el *número de tracking*.\n` +
      `3️⃣ Al llegar a Tegucigalpa lo pesamos en báscula y pagas el flete al momento de la entrega 🙌`
    );
  }

  function generateBillingMessage(input, settings) {
    const rate = Number(settings.exchangeRate) || 25.5;
    const isFixed = input.mode === "fixed";
    const weight = Number(input.weightMin) || 1;
    const freightUsd = isFixed
      ? round2(Math.max(0, Number(input.fixedUsd) || 0))
      : computeWeightFreightUsd(weight, settings);
    const freightHnl = round2(freightUsd * rate);
    const deliveryHnl = getDeliveryFeeHnl(input.deliveryType, settings);

    const productUsd = Number(input.productUsd) || 0;
    const productHnl = round2(productUsd * rate);
    const depositPaid = Boolean(input.depositPaid);
    const depositUsd = productUsd > 0 ? round2(productUsd * 0.5) : 0;
    const depositHnl = round2(depositUsd * rate);

    const totalHnl = round2(freightHnl + deliveryHnl + productHnl - (depositPaid ? depositHnl : 0));
    const totalUsd = round2(totalHnl / rate);

    const weightLine = isFixed
      ? `📦 *Tarifa especial:* ${formatUsd(freightUsd)} (${formatHnl(freightHnl)})`
      : `⚖️ *Peso final en báscula:* ${weight} lb\n💵 *Flete:* ${formatUsd(freightUsd)} (${formatHnl(freightHnl)})`;

    let extras = "";
    if (productUsd > 0) {
      extras += `\n🛍️ *Producto:* ${formatUsd(productUsd)} (${formatHnl(productHnl)})`;
      if (depositPaid) {
        extras += `\n✅ *Anticipo 50% recibido:* -${formatUsd(depositUsd)} (-${formatHnl(depositHnl)})`;
      }
    }
    if (deliveryHnl > 0) {
      extras += `\n🛵 *Delivery en TGU:* +${formatHnl(deliveryHnl)}`;
    } else {
      const point = input.deliveryType === "pickup_san_angel" ? "Col. San Ángel" : "Col. Kennedy";
      extras += `\n📍 *Entrega:* Pick-up gratuito en ${point} (L0)`;
    }

    return (
      `${greeting(input.clientName)}\n` +
      `¡Tu paquete ya está *LISTO PARA ENTREGA* en Tegucigalpa! 🎉\n\n` +
      `${weightLine}${extras}\n` +
      `──────────────────\n` +
      `💰 *Total a pagar:* ${formatHnl(totalHnl)} (${formatUsd(totalUsd)})\n\n` +
      `Opciones de entrega:\n` +
      `• Pick-up gratis en *Col. Kennedy* o *Col. San Ángel*\n` +
      `• Delivery a domicilio en TGU por *+${formatHnl(settings.deliveryFeeHnl)}*\n\n` +
      `¿Cómo prefieres coordinar tu entrega? 🙌`
    );
  }

  function generateRulesMessage(settings) {
    const shein = getDeadlineInfo(settings.deadlines.shein).formatted;
    const ebay = getDeadlineInfo(settings.deadlines.ebay).formatted;
    const amazon = getDeadlineInfo(settings.deadlines.amazon).formatted;
    const start = getDeadlineInfo(settings.deadlines.deliveryStart).formatted;

    return (
      `✨ *DROPPED — Fechas Límite y Reglas* ✨\n\n` +
      `📅 *Último día para comprar:*\n` +
      `• *Shein:* ${shein}\n` +
      `• *eBay:* ${ebay}\n` +
      `• *Amazon / Tiendas USA:* ${amazon}\n` +
      `🚚 *Inicio de entregas en TGU:* ${start}\n\n` +
      `💵 *Tarifas:*\n` +
      `• ${formatUsd(settings.ratePerLbUsd)} USD por libra o fracción (mínimo ${formatUsd(settings.minPackageFeeUsd)} por paquete).\n` +
      `• Artículos especiales (celulares, consolas, laptops): tarifa fija.\n` +
      `• Pick-up GRATIS en Col. Kennedy / Col. San Ángel o Delivery TGU (+${formatHnl(settings.deliveryFeeHnl)}).\n\n` +
      `¡Escríbenos con el link o peso estimado para cotizar tu pedido! 🚀`
    );
  }

  function generateTemplate(templateId, input, settings) {
    switch (templateId) {
      case "quote":
        return generateQuoteMessage(input, settings);
      case "address":
        return generateAddressMessage(input, settings);
      case "billing":
        return generateBillingMessage(input, settings);
      case "rules":
        return generateRulesMessage(settings);
      default:
        return generateQuoteMessage(input, settings);
    }
  }

  App.Templates = {
    generateTemplate,
    generateAddressMessage,
    generateRulesMessage
  };
})(window.Dropped);

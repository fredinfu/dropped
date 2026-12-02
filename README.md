# DROPPED — Gestor de Encomiendas USA → Tegucigalpa

Prototipo SPA estático (100% cliente, sin backend) para gestionar compras online, casillero en Estados Unidos (Knightdale, NC) y entregas en Tegucigalpa, Honduras.

## Estructura del Proyecto

```text
Dropped/
├── index.html          # Aplicación Single Page (Mobile-First, Modo Oscuro)
├── css/
│   └── styles.css      # Estilos responsivos (acentos rojo coral + blanco)
├── js/
│   ├── config.js       # Tarifas, estados, casillero USA y pedidos de ejemplo
│   ├── storage.js      # Sincronización con localStorage y respaldo .json
│   ├── calculations.js # Cálculo de flete, conversión USD/HNL, KPIs y alertas
│   ├── templates.js    # Generador 1-Click de mensajes para IG DM / WhatsApp
│   └── app.js          # Controlador SPA, CRUD, filtros y eventos
└── README.md
```

## Uso Local

No requiere compilación ni servidor: puedes abrir `index.html` directamente en tu navegador.

## Despliegue en GitHub Pages

1. Sube esta carpeta a un repositorio de GitHub.
2. Ve a **Settings → Pages**.
3. En **Build and deployment**, selecciona **Deploy from a branch**, rama `main` y carpeta `/ (root)`.
4. Guarda y en menos de un minuto tu app estará activa sin errores de rutas (todas las rutas son relativas).

## Respaldo de Datos

Los datos se guardan automáticamente en `localStorage`. En la pestaña **Configuración** puedes exportar e importar respaldos en formato `.json` en cualquier momento.

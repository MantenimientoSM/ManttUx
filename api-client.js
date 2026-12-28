// Constante con la URL de despliegue de Apps Script
const APPS_SCRIPT_URL = "https://script.google.com/macros/s/AKfycbx9bOhLwEys51JdSYCdnSgdGkymzzJQzLx6wygaJ7VUWeUqMzScCr2TevMm2XpDjmwcuA/exec";

// Configuración de sincronización segura (solo afecta al cliente Web)
const DEFAULT_TIMEOUT_MS = 25000;
const POLLING_TIMEOUT_MS = 10000;
const POLLING_ACTIONS = new Set(["obtenerUltimaModificacion"]);
const inFlightPolling = new Set();

/**
 * Función central unificada para enviar peticiones POST al backend doPost(e)
 */
async function callBackend(action, params = {}) {
  // Si se ejecuta dentro de Google Apps Script Web App
  if (typeof google !== 'undefined' && google.script && google.script.run) {
    return new Promise((resolve, reject) => {
      const runner = google.script.run
        .withSuccessHandler(function (res) { resolve(res); })
        .withFailureHandler(function (err) { reject(err); });

      if (typeof runner[action] === 'function') {
        const args = Object.values(params);
        runner[action](...args);
      } else {
        reject(new Error("Función no definida en google.script.run: " + action));
      }
    });
  }

  const isPolling = POLLING_ACTIONS.has(action);

  // Optimización Web: si es polling de verificación y la pestaña está oculta
  // o ya hay una verificación idéntica en curso, se omite sin lanzar error.
  if (isPolling) {
    if (typeof document !== "undefined" && document.hidden) {
      return { exito: false, omitida: true, mensaje: "Pestaña en segundo plano" };
    }
    if (inFlightPolling.has(action)) {
      return { exito: false, omitida: true, mensaje: "Sincronización en curso" };
    }
    inFlightPolling.add(action);
  }

  const controller = new AbortController();
  const timeoutMs = isPolling ? POLLING_TIMEOUT_MS : DEFAULT_TIMEOUT_MS;
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  // Entorno Web (GitHub Pages) con anti-caché para sincronización en tiempo real
  try {
    const payload = {
      action: action,
      ...params
    };

    const response = await fetch(`${APPS_SCRIPT_URL}?_t=${Date.now()}`, {
      method: "POST",
      cache: "no-store",
      signal: controller.signal,
      headers: {
        "Content-Type": "text/plain;charset=utf-8"
      },
      body: JSON.stringify(payload),
      redirect: "follow"
    });

    const textResult = await response.text();

    if (!textResult || textResult.trim().startsWith("<")) {
      throw new Error("El servidor devolvió una página HTML.");
    }

    let jsonResult = JSON.parse(textResult);
    if (typeof jsonResult === "string") {
      jsonResult = JSON.parse(jsonResult);
    }

    return jsonResult;
  } catch (error) {
    const msg = error.name === "AbortError"
      ? `Tiempo de espera agotado (${timeoutMs / 1000}s)`
      : error.message;

    console.error(`Error en la acción '${action}':`, error);
    return {
      exito: false,
      mensaje: "Error de conexión: " + msg
    };
  } finally {
    clearTimeout(timeoutId);
    if (isPolling) {
      inFlightPolling.delete(action);
    }
  }
}

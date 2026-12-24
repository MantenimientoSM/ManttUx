// Constante con la URL de despliegue de Apps Script
const APPS_SCRIPT_URL = "https://script.google.com/macros/s/AKfycbx9bOhLwEys51JdSYCdnSgdGkymzzJQzLx6wygaJ7VUWeUqMzScCr2TevMm2XpDjmwcuA/exec";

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

  // Entorno Web (GitHub Pages) con anti-caché para sincronización en tiempo real
  try {
    const payload = {
      action: action,
      ...params
    };

    const response = await fetch(`${APPS_SCRIPT_URL}?_t=${Date.now()}`, {
      method: "POST",
      cache: "no-store",
      headers: {
        "Content-Type": "text/plain;charset=utf-8"
      },
      body: JSON.stringify(payload),
      redirect: "follow"
    });

    const textResult = await response.text();

    if (textResult.trim().startsWith("<")) {
      throw new Error("El servidor devolvió una página HTML.");
    }

    let jsonResult = JSON.parse(textResult);
    if (typeof jsonResult === "string") {
      jsonResult = JSON.parse(jsonResult);
    }

    return jsonResult;
  } catch (error) {
    console.error(`Error en la acción '${action}':`, error);
    return {
      exito: false,
      mensaje: "Error de conexión: " + error.message
    };
  }
}

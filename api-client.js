// Constante obligatoria con la URL de despliegue de Apps Script
const APPS_SCRIPT_URL = "https://script.google.com/macros/s/AKfycbx9bOhLwEys51JdSYCdnSgdGkymzzJQzLx6wygaJ7VUWeUqMzScCr2TevMm2XpDjmwcuA/exec";
const MANTUX_SESSION_KEY = "usuario_manttux";

/**
 * Función central unificada para enviar peticiones POST al backend doPost(e)
 */
async function callBackend(action, params = {}) {
  // Si estamos en entorno Google Web App puro
  if (typeof google !== 'undefined' && google.script && google.script.run) {
    return new Promise((resolve, reject) => {
      var runner = google.script.run
        .withSuccessHandler(function(res) { resolve(res); })
        .withFailureHandler(function(err) { reject(err); });

      if (typeof runner[action] === 'function') {
        var args = Object.values(params);
        runner[action](...args);
      } else {
        reject(new Error("Función no definida en google.script.run: " + action));
      }
    });
  }

  // Si estamos en entorno Móvil (Capacitor / WebView / Web estándar)
  try {
    const sesion = leerSesionManttUx();
    const payload = {
      action: action,
      ...params
    };
    if (sesion && sesion.email) {
      if (!payload.usuarioEmail) payload.usuarioEmail = sesion.email;
      if (!payload.emailSolicitante) payload.emailSolicitante = sesion.email;
    }

    console.log("--> Enviando a Apps Script:", payload);

    const response = await fetch(APPS_SCRIPT_URL, {
      method: "POST",
      headers: {
        "Content-Type": "text/plain;charset=utf-8"
      },
      body: JSON.stringify(payload),
      redirect: "follow"
    });

    const textResult = await response.text();
    console.log("<-- Respuesta recibida (raw):", textResult);

    if (textResult.trim().startsWith("<")) {
      console.error("Respuesta HTML de error recibida de Google");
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

/* ==========================================================================
   SESIÓN LOCAL Y GESTIÓN CENTRALIZADA DE USUARIOS PIMO (COSTA 2)
   ========================================================================== */

function guardarSesionManttUx(usuario) {
  if (!usuario) return;
  try {
    const email = (usuario.email || usuario.usuarioEmail || usuario.correo || "").trim().toLowerCase();
    const normalizada = { ...usuario, email };
    localStorage.setItem(MANTUX_SESSION_KEY, JSON.stringify(normalizada));
    if (email) localStorage.setItem("usuario_email", email);
  } catch (e) {
    console.warn("No se pudo persistir sesión local:", e);
  }
}

function leerSesionManttUx() {
  try {
    const raw = localStorage.getItem(MANTUX_SESSION_KEY) || localStorage.getItem("user");
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch (e) {
    return null;
  }
}

function limpiarSesionManttUx() {
  try {
    localStorage.removeItem(MANTUX_SESSION_KEY);
    localStorage.removeItem("user");
    localStorage.removeItem("usuario_email");
  } catch (e) {}
}

function detectarCanalManttUx() {
  const esNativo = Boolean(
    window.Capacitor &&
    typeof window.Capacitor.isNativePlatform === "function" &&
    window.Capacitor.isNativePlatform()
  );
  return esNativo ? "ANDROID_APK" : "WEB";
}

async function registrarUsuarioPIMO(datos) {
  const sesion = leerSesionManttUx();
  return callBackend("registrarUsuarioPIMO", {
    nombre: (datos.nombre || "").trim(),
    email: (datos.email || "").trim().toLowerCase(),
    telefono: (datos.telefono || "").trim(),
    rol: (datos.rol || "coordinador").trim().toLowerCase(),
    regional: (datos.regional || "COSTA 2").trim(),
    hojaInforme: (datos.hojaInforme || "SINCELEJO").trim().toUpperCase(),
    clave: datos.clave || "",
    estadoSolicitado: "PENDIENTE",
    canal: datos.canal || detectarCanalManttUx(),
    usuarioEmail: sesion ? sesion.email : ""
  });
}

async function cambiarClaveUsuarioPIMO(datos) {
  const email = (datos.email || "").trim().toLowerCase();
  return callBackend("cambiarClaveUsuarioPIMO", {
    email,
    usuarioEmail: email,
    claveActual: datos.claveActual || "",
    nuevaClave: datos.nuevaClave || "",
    canal: detectarCanalManttUx()
  });
}

async function listarUsuariosPIMO(usuarioEmail) {
  const sesion = leerSesionManttUx();
  return callBackend("listarUsuariosPIMO", {
    usuarioEmail: (usuarioEmail || (sesion && sesion.email) || "").trim().toLowerCase()
  });
}

async function actualizarUsuarioPIMO(payload) {
  return callBackend("actualizarUsuarioPIMO", payload);
}

/* ==========================================================================
   INTEGRACIÓN NATIVA DE CAPACITOR & NOTIFICACIONES PUSH
   ========================================================================== */

function getCapacitorPlugin(pluginName) {
  if (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins[pluginName]) {
    return window.Capacitor.Plugins[pluginName];
  }
  if (typeof Capacitor !== 'undefined' && Capacitor.Plugins && Capacitor.Plugins[pluginName]) {
    return Capacitor.Plugins[pluginName];
  }
  if (window[pluginName]) {
    return window[pluginName];
  }
  return null;
}

async function mostrarNotificacionLocal(titulo, cuerpo) {
  try {
    const localNotif = getCapacitorPlugin('LocalNotifications');
    if (localNotif) {
      await localNotif.schedule({
        notifications: [
          {
            title: titulo,
            body: cuerpo,
            id: new Date().getTime() & 0xFFFFFFFF,
            schedule: { at: new Date(Date.now() + 100) },
            sound: null,
            attachments: null,
            actionTypeId: "",
            extra: null
          }
        ]
      });
    }
  } catch (e) {
    console.warn("No se pudo mostrar la notificación local:", e);
  }
}

async function registrarNotificacionesPush(emailUsuario) {
  try {
    const esNativo = window.Capacitor &&
                     typeof window.Capacitor.isNativePlatform === 'function' &&
                     window.Capacitor.isNativePlatform();

    if (!esNativo) {
      console.log("FCM: Entorno web/localhost detectado. Omitiendo notificaciones nativas.");
      return;
    }

    if (!emailUsuario) {
      console.warn("FCM: No se proporcionó un email válido para asociar el token.");
      return;
    }

    const pushPlugin = getCapacitorPlugin('PushNotifications');
    if (!pushPlugin) {
      console.warn("FCM: Plugin PushNotifications no disponible en Capacitor.");
      return;
    }

    let permStatus = await pushPlugin.checkPermissions();
    if (permStatus.receive === 'prompt') {
      permStatus = await pushPlugin.requestPermissions();
    }
    if (permStatus.receive !== 'granted') {
      console.warn("FCM: Permiso de notificaciones push denegado por el usuario.");
      return;
    }

    try {
      await pushPlugin.createChannel({
        id: 'default',
        name: 'Notificaciones Generales',
        description: 'Alertas de mantenimientos y actualizaciones',
        importance: 5,
        visibility: 1,
        sound: 'default',
        vibration: true
      });
    } catch (errChannel) {
      console.warn("No se pudo crear el canal de notificación:", errChannel);
    }

    await pushPlugin.removeAllListeners();

    pushPlugin.addListener('registration', async (token) => {
      localStorage.setItem("fcm_token", token.value);
      try {
        await callBackend("registrarTokenFCM", {
          email: emailUsuario,
          usuarioEmail: emailUsuario,
          tokenFCM: token.value,
          token: token.value,
          dispositivo: navigator.userAgent
        });
      } catch (errBackend) {
        console.error("Error al enviar token a Apps Script:", errBackend);
      }
    });

    pushPlugin.addListener('pushNotificationReceived', (notification) => {
      if (typeof mostrarNotificacionLocal === 'function') {
        mostrarNotificacionLocal(
          notification.title || "ManttUx",
          notification.body || "Tienes un nuevo radicado asignado o una actualización."
        );
      }
    });

    await pushPlugin.register();

    const tokenGuardado = localStorage.getItem("fcm_token");
    if (tokenGuardado) {
      callBackend("registrarTokenFCM", {
        email: emailUsuario,
        usuarioEmail: emailUsuario,
        tokenFCM: tokenGuardado,
        token: tokenGuardado,
        dispositivo: navigator.userAgent
      }).catch(err => console.error("FCM: Error al re-sincronizar token local:", err));
    }
  } catch (error) {
    console.error("Error al inicializar Notificaciones Push FCM:", error);
  }
}

function alIniciarSesionExitosa(datosUsuario) {
  guardarSesionManttUx(datosUsuario);
  const email = typeof datosUsuario === 'string'
    ? datosUsuario
    : (datosUsuario.email || datosUsuario.usuarioEmail || datosUsuario.correo);
  if (email) {
    localStorage.setItem("usuario_email", email);
    registrarNotificacionesPush(email);
  }
}

/* ==========================================================================
   BOTÓN ATRÁS: CERRAR/CANCELAR MODALES Y DOBLE PULSACIÓN PARA SALIR
   ========================================================================== */

let ultimaPulsacionAtrasTs = 0;
const VENTANA_DOBLE_ATRAS_MS = 2000;

function cerrarModalActivoEnPantalla() {
  const overlayActivo = document.querySelector('.modal-overlay.active');
  if (overlayActivo) {
    if (overlayActivo.id && typeof cerrarModal === 'function') {
      cerrarModal(overlayActivo.id);
    } else {
      overlayActivo.classList.remove('active');
      overlayActivo.style.display = 'none';
    }
    ultimaPulsacionAtrasTs = 0;
    return true;
  }
  return false;
}

function configurarBotonAtrasNativo() {
  const appPlugin = getCapacitorPlugin('App');
  if (!appPlugin) return;

  if (typeof appPlugin.removeAllListeners === 'function') {
    appPlugin.removeAllListeners('backButton').catch(() => {});
  }

  appPlugin.addListener('backButton', async () => {
    if (cerrarModalActivoEnPantalla()) return;

    const ahora = Date.now();
    if (ahora - ultimaPulsacionAtrasTs <= VENTANA_DOBLE_ATRAS_MS) {
      ultimaPulsacionAtrasTs = 0;
      const dialogPlugin = getCapacitorPlugin('Dialog');
      if (dialogPlugin) {
        const result = await dialogPlugin.confirm({
          title: 'Cerrar ManttUx',
          message: '¿Estás seguro de que deseas salir de la aplicación?',
          okButtonTitle: 'Sí, Salir',
          cancelButtonTitle: 'Cancelar'
        });
        if (result && result.value) appPlugin.exitApp();
      } else if (window.confirm("¿Estás seguro de que deseas salir de ManttUx?")) {
        appPlugin.exitApp();
      }
    } else {
      ultimaPulsacionAtrasTs = ahora;
      if (typeof showToast === 'function') {
        showToast("Presiona atrás nuevamente para salir de ManttUx", 'info');
      }
    }
  });
}

async function solicitarPermisosNotificaciones() {
  try {
    const notifPlugin = getCapacitorPlugin('LocalNotifications');
    if (notifPlugin) await notifPlugin.requestPermissions();
  } catch (e) {}
}

document.addEventListener("DOMContentLoaded", async () => {
  await solicitarPermisosNotificaciones();
  configurarBotonAtrasNativo();

  const sesion = leerSesionManttUx();
  const email = (sesion && sesion.email) || localStorage.getItem("usuario_email");
  if (email) {
    localStorage.setItem("usuario_email", email);
    await registrarNotificacionesPush(email);
  }
});

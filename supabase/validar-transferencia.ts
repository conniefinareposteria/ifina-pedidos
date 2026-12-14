// =====================================================================================
// Edge Function "bright-task" (validar transferencias) — Connie Repostería Fina
// -------------------------------------------------------------------------------------
// Qué hace, en orden:
//   1. LEER      La IA lee el comprobante (hasta 10 fotos, o PDF) y saca los datos.
//   2. ORDENAR   Se limpian los datos (monto, fecha, clave) y se ve qué falta.
//   3. CUENTA    Se revisa que sea a una cuenta del negocio (CLABE o tarjeta).
//   4. REPETIDO  Un comprobante solo puede pagar una vez.
//   5. BANXICO   Se pregunta a Banxico (CEP) si el dinero de verdad llegó.
//   6. GUARDAR   Se guarda en la tabla "transferencias" y se regresa el resultado.
//
// Acciones (body.accion):
//   validar     { archivos:[{archivo,tipo}] (máx. 10), monto_esperado? }   sistema (caja, pedidos)
//   reintentar  { id }                                                     sistema: volver a preguntar a Banxico
//   releer      { id, archivos? }                                          sistema: volver a leer sus fotos guardadas (+ fotos nuevas) y revisar
//   revisar_pendientes { ids }                                             sistema: releer varias pendientes (de 5 en 5)
//   revisar     {}                                                         sistema: revisar las pendientes
//   ticket      { archivos, insumos, tiendas }                             sistema (directora): leer ticket de compra
//   liga_ver    { token }                                                  público: liga de pago del cliente
//   liga_pagar  { token, archivos }                                        público: el cliente sube su comprobante
//   cuenta_ver     { token }                                               público: liga de acceso de "Mi cuenta" (quién es)
//   cuenta_activar { token, password }                                     público: el cliente crea (o cambia) su contraseña
//   cuenta_pagar   { folio }                                               cliente con sesión: liga de pago de SU pedido
//
// Todo comprobante que se sube se guarda en la carpeta privada "comprobantes" (transferencias.archivos),
// para poder revisarlo a mano siempre.
//
// Secrets en Supabase:
//   ANTHROPIC_API_KEY   llave de la IA
//   CLABE_DEPOSITOS     CLABE principal (la que se muestra en la liga de pago)
//   CLABES_EXTRA        opcional: otras CLABEs y números de tarjeta de débito, separados por coma
//   NOMBRE_CUENTA       opcional: a nombre de quién está la cuenta (se muestra en la liga)
//
// Cómo funciona Banxico (CEP), según la librería pública de referencia (cuenca-mx/cep-python):
//   - POST https://www.banxico.org.mx/cep/valida.do con fecha (dd-mm-aaaa), clave de rastreo, banco que envía,
//     banco que recibe, cuenta que recibe y monto. Los CINCO datos tienen que coincidir.
//   - Si la encuentra, GET descarga.do?formato=XML (con las cookies de la sesión) regresa el comprobante oficial.
//   - La "fecha" es la FECHA DE OPERACIÓN del SPEI: lo que se manda después del cierre (~6 pm) o en fin de semana
//     queda con fecha del siguiente día hábil. Por eso se prueba la fecha del comprobante y el siguiente día hábil.
//   - Banxico limita las consultas seguidas ("imagen de seguridad" / "máximo de consultas"): se hacen pocas, con pausa,
//     y si avisa del límite se para y se dice "reintenta en un minuto" (nunca se confunde con "no llegó").
// =====================================================================================
import { createClient } from "npm:@supabase/supabase-js@2";

// ---------------------------------- Configuración ----------------------------------
const MODELO = "claude-haiku-5-5";
const MODELO_RESPALDO = "claude-sonnet-5-5";   // si el primero falla o no regresa datos
const MAX_CONSULTAS_BANXICO = 10;              // por comprobante
const PAUSA_BANXICO_MS = 700;                  // entre consultas, para no activar el límite de Banxico
const TITULAR = () => Deno.env.get("NOMBRE_CUENTA") || "Jose Pablo Felix Grijalva";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (d: unknown, status = 200) =>
  new Response(JSON.stringify(d), { status, headers: { ...CORS, "Content-Type": "application/json" } });

// ---------------------------------- Bancos ----------------------------------
// Claves SPEI (catálogo de Banxico, tomado de la librería pública clabe-python). Prefijo CLABE → clave.
const BANCO_POR_PREFIJO: Record<string, string> = {
  "002": "40002", "012": "40012", "014": "40014", "021": "40021", "030": "40030", "036": "40036", "042": "40042",
  "044": "40044", "058": "40058", "059": "40059", "062": "40062", "072": "40072", "113": "40113", "124": "40124",
  "127": "40127", "130": "40130", "132": "40132", "136": "40136", "137": "40137", "138": "40138", "140": "40140",
  "143": "40143", "145": "40145", "147": "40147", "148": "40148", "152": "40152", "156": "40156", "166": "37166",
  "167": "40167", "638": "40638", "646": "90646", "661": "90661", "699": "90699", "710": "90710", "721": "90721",
  "722": "90722", "723": "90723", "728": "90728",
};
// Nombres como vienen en los comprobantes → clave SPEI (se comparan sin acentos y en mayúsculas)
const BANCO_POR_NOMBRE: [string, string][] = [
  ["CITIBANAMEX", "40002"], ["CITI BANAMEX", "40002"], ["BANAMEX", "40002"],
  ["BBVA", "40012"], ["BANCOMER", "40012"], ["SANTANDER", "40014"], ["HSBC", "40021"], ["BANBAJIO", "40030"],
  ["BAJIO", "40030"], ["INBURSA", "40036"], ["MIFEL", "40042"], ["SCOTIABANK", "40044"], ["SCOTIA", "40044"],
  ["HEY BANCO", "40167"], ["BANREGIO", "40058"], ["INVEX", "40059"], ["AFIRME", "40062"], ["BANORTE", "40072"],
  ["BANCO AZTECA", "40127"], ["AZTECA", "40127"], ["COMPARTAMOS", "40130"], ["MULTIVA", "40132"],
  ["BANCOPPEL", "40137"], ["COPPEL", "40137"], ["UALA", "40138"], ["CONSUBANCO", "40140"], ["CIBANCO", "40143"],
  ["BANCO BASE", "40145"], ["BANCREA", "40152"], ["SABADELL", "40156"], ["BIENESTAR", "37166"],
  ["NUBANK", "40638"], ["NU MEXICO", "40638"], ["NU", "40638"], ["STP", "90646"], ["KLAR", "90661"],
  ["FONDEADORA", "90699"], ["NVIO", "90710"], ["ALBO", "90721"], ["MERCADO PAGO", "90722"], ["MERCADOPAGO", "90722"],
  ["CUENCA", "90723"], ["SPIN", "90728"],
];
// Si no se sabe de qué banco salió, se prueban estos (los más comunes en México), en este orden
const BANCOS_COMUNES = ["40012", "40072", "40014", "40002", "40137", "40127", "40638", "90722", "40021", "40044", "40036", "40058", "90646"];

const norm = (s: string) => (s || "").toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  .replace(/[^A-Z0-9 ]/g, " ").replace(/\s+/g, " ").trim();

function bancoPorNombre(nombre: string): string {
  const n = " " + norm(nombre) + " ";
  if (!n.trim()) return "";
  for (const [alias, clave] of BANCO_POR_NOMBRE) if (n.includes(" " + alias + " ")) return clave;
  return "";
}
// Banco emisor por el formato de la clave de rastreo (cuando el comprobante no dice el banco)
function bancoPorClave(clave: string): string {
  const c = clave.toUpperCase();
  if (/^MBAN/.test(c)) return "40012";     // BBVA (app)
  if (/TRANSBPI/.test(c)) return "40137";  // BanCoppel
  return "";
}

// ---------------------------------- Cuentas del negocio ----------------------------------
// Pueden ser CLABE (18 dígitos: el banco sale del prefijo) o tarjeta de débito (16 dígitos: el banco no se sabe por el número,
// se usa el banco destino que dice el comprobante o, si no, se prueban los bancos de las CLABEs).
// En la base se guarda la CLABE tal cual, y la tarjeta como "tarjeta@claveBanco".
const CLABE = (Deno.env.get("CLABE_DEPOSITOS") || "").replace(/\D/g, "");
const CUENTAS = [CLABE, ...(Deno.env.get("CLABES_EXTRA") || "").split(/[,;\n]+/).map((c) => c.replace(/\D/g, ""))]
  .filter((c, i, a) => (c.length === 18 || c.length === 16) && a.indexOf(c) === i);
const BANCOS_DE_CLABES = [...new Set(CUENTAS.filter((c) => c.length === 18).map((c) => BANCO_POR_PREFIJO[c.slice(0, 3)]).filter(Boolean))];

type Destino = { cuenta: string; receptor: string };
const destinoATexto = (d: Destino) => d.cuenta.length === 16 ? `${d.cuenta}@${d.receptor}` : d.cuenta;
function textoADestino(t: string): Destino | null {
  if (!t) return null;
  const [cuenta, receptor] = t.split("@");
  if (receptor) return { cuenta, receptor };
  const r = BANCO_POR_PREFIJO[cuenta.slice(0, 3)];
  return r ? { cuenta, receptor: r } : null;
}
// Cuentas del negocio que pueden ser la del comprobante (por los últimos dígitos visibles)
function destinosPosibles(ultimos: string, bancoDestino: string): Destino[] {
  // Los comprobantes muestran los últimos dígitos de la CLABE, de la tarjeta o del NÚMERO DE CUENTA (BBVA, por ejemplo,
  // muestra la cuenta). El número de cuenta va dentro de la CLABE (posiciones 7 a 17; el último dígito es de control).
  const u = ultimos.slice(-4);
  const coincide = (c: string) => c.endsWith(u) || (c.length === 18 && c.slice(6, 17).endsWith(u));
  const cuentas = ultimos.length >= 3 ? CUENTAS.filter(coincide) : CUENTAS;
  return cuentas.flatMap((c) => {
    if (c.length === 18) { const r = BANCO_POR_PREFIJO[c.slice(0, 3)]; return r ? [{ cuenta: c, receptor: r }] : []; }
    return (bancoDestino ? [bancoDestino] : BANCOS_DE_CLABES).map((r) => ({ cuenta: c, receptor: r }));
  });
}

// ---------------------------------- Utilidades ----------------------------------
const n = (v: unknown) => Number(v) || 0;
const fmt = (v: number) => "$" + v.toLocaleString("es-MX", { maximumFractionDigits: 2 });
const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));
const hoyMx = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Mazatlan" });
const unir = (l: string[]) => l.length > 1 ? l.slice(0, -1).join(", ") + " y " + l[l.length - 1] : (l[0] || "");

// "$1,350.00", "$350⁰⁰", "650.00 MXN", "60,00", 650 → número
function aNumero(v: unknown): number {
  if (typeof v === "number") return isFinite(v) && v > 0 ? v : 0;
  let t = String(v ?? "").replace(/[^\d.,]/g, "");
  if (/,\d{2}$/.test(t) && !t.includes(".")) t = t.replace(",", ".");
  t = t.replace(/,/g, "");
  const x = parseFloat(t);
  return isFinite(x) && x > 0 ? Math.round(x * 100) / 100 : 0;
}
// "2026-11-27", "27/11/2026", "27-11-2026" → "2026-11-27"
function aFecha(v: unknown): string {
  const t = String(v ?? "").trim();
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  m = t.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})/);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return "";
}
const sumarDias = (iso: string, d: number) => { const f = new Date(iso + "T12:00:00Z"); f.setUTCDate(f.getUTCDate() + d); return f.toISOString().slice(0, 10); };
const esHabil = (iso: string) => { const w = new Date(iso + "T12:00:00Z").getUTCDay(); return w !== 0 && w !== 6; };
const siguienteHabil = (iso: string) => { let f = sumarDias(iso, 1); while (!esHabil(f)) f = sumarDias(f, 1); return f; };
// Fechas de operación posibles para Banxico: la del comprobante (si es día hábil) y el siguiente día hábil
// (por transferencias después del cierre, en fin de semana o día festivo). Nunca más de 4 días adelante de hoy.
function fechasPosibles(iso: string): string[] {
  const tope = sumarDias(hoyMx(), 4);
  const l = esHabil(iso) ? [iso, siguienteHabil(iso)] : [siguienteHabil(iso), iso];
  l.push(siguienteHabil(l[0] === iso ? siguienteHabil(iso) : l[0]));   // por si hubo día festivo
  return [...new Set(l)].filter((f) => f <= tope);
}
const fechaBanxico = (iso: string) => { const [a, m, d] = iso.split("-"); return `${d}-${m}-${a}`; };

// ---------------------------------- 1. LEER (IA) ----------------------------------
type Archivo = { archivo: string; tipo: string };
function archivosDe(body: Record<string, unknown>, max = 10): Archivo[] {
  const lista = Array.isArray(body.archivos) ? body.archivos as Archivo[] : [{ archivo: String(body.archivo || ""), tipo: String(body.tipo || "image/jpeg") }];
  return lista.filter((a) => a && a.archivo).slice(0, max).map((a) => ({ archivo: String(a.archivo), tipo: String(a.tipo || "image/jpeg") }));
}
const bloquesDe = (archivos: Archivo[]) => archivos.map(({ archivo, tipo }) => /pdf/i.test(tipo)
  ? { type: "document", source: { type: "base64", media_type: "application/pdf", data: archivo } }
  : { type: "image", source: { type: "base64", media_type: tipo || "image/jpeg", data: archivo } });

// Pregunta a la IA; si el modelo principal falla o no regresa JSON, intenta con el de respaldo
async function preguntarIA(archivos: Archivo[], pide: string, maxTokens: number): Promise<Record<string, unknown>> {
  const errores: string[] = [];
  for (const modelo of [MODELO, MODELO_RESPALDO]) {
    try {
      const r = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "x-api-key": Deno.env.get("ANTHROPIC_API_KEY") || "", "anthropic-version": "2023-06-01", "content-type": "application/json" },
        body: JSON.stringify({ model: modelo, max_tokens: maxTokens, messages: [{ role: "user", content: [...bloquesDe(archivos), { type: "text", text: pide }] }] }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d?.error?.message || "error " + r.status);
      const texto = (d.content || []).map((c: { text?: string }) => c.text || "").join("");
      return jsonDeTexto(texto);
    } catch (e) {
      const m = String((e as Error).message || e);
      console.error("IA", modelo, "falló:", m);
      errores.push(m);
    }
  }
  throw new Error("La IA no pudo leer la imagen (" + errores.join(" / ") + ")");
}
// Saca el JSON de la respuesta (tolera ```json, comas sobrantes y texto alrededor)
function jsonDeTexto(texto: string): Record<string, unknown> {
  const m = texto.match(/\{[\s\S]*\}/);
  if (!m) throw new Error("respuesta sin datos" + (texto ? ": " + texto.slice(0, 80) : " (vacía)"));
  try { return JSON.parse(m[0]); }
  catch { return JSON.parse(m[0].replace(/,\s*([}\]])/g, "$1").replace(/\/\/[^\n]*/g, "")); }
}

const PIDE_COMPROBANTE = `Es el comprobante de una transferencia bancaria en México. Responde SOLO un JSON (sin texto extra) con:
{"es_comprobante": true/false,
 "clave_rastreo": "clave de rastreo completa, sin espacios (si viene partida en dos renglones, júntala). Si no hay clave de rastreo, null",
 "clave_cortada": true/false — true si la clave de rastreo se ve CORTADA: toca la orilla de la foto, le tapa algo, termina en "..." o se ve que le faltan caracteres,
 "referencia_numerica": "el NÚMERO DE REFERENCIA (también 'referencia', 'referencia numérica', 'ref.'): solo dígitos, normalmente de 1 a 7. NO es el folio, ni el número de operación, ni la clave de rastreo, ni la cuenta. Si no aparece, null",
 "fecha_operacion": "AAAA-MM-DD: la 'fecha de operación' si el comprobante la trae; si no, la fecha de la transferencia",
 "hora": "HH:MM en formato 24 h, si aparece",
 "monto": "el monto transferido tal como aparece (ej. $350.00)",
 "banco_origen": "banco o app desde donde se ENVIÓ (BBVA, BanCoppel, Nu, Santander...). Si no está escrito, dedúcelo del logo o diseño; si no se puede, null",
 "banco_destino": "banco que RECIBE",
 "cuenta_destino_ultimos": "últimos dígitos visibles de la cuenta, CLABE o tarjeta que RECIBE (ej. *7997 → 7997), solo números",
 "nombre_ordenante": "quien envía, si aparece",
 "nombre_beneficiario": "a quien se le envía, si aparece",
 "concepto": "concepto, si aparece"}`;

type Lectura = {
  esComprobante: boolean; clave: string; claveCortada: boolean; fecha: string; monto: number; bancoOrigen: string; bancoDestino: string;
  ultimos: string; ordenante: string; concepto: string; referencia: string; crudo: Record<string, unknown>;
};
async function leerComprobante(archivos: Archivo[]): Promise<Lectura> {
  const varias = archivos.length > 1 ? `Son ${archivos.length} fotos del MISMO comprobante (partes distintas). Junta los datos de todas.\n` : "";
  const L = await preguntarIA(archivos, varias + PIDE_COMPROBANTE, 1500);
  return {
    esComprobante: L.es_comprobante !== false,
    clave: String(L.clave_rastreo || "").replace(/\s+/g, "").replace(/\.+$/, "").replace(/^null$/i, ""),
    claveCortada: L.clave_cortada === true || /\.\.\.|…/.test(String(L.clave_rastreo || "")),
    fecha: aFecha(L.fecha_operacion ?? L.fecha),
    monto: aNumero(L.monto),
    bancoOrigen: String(L.banco_origen || "").replace(/^null$/i, ""),
    bancoDestino: String(L.banco_destino || "").replace(/^null$/i, ""),
    ultimos: String(L.cuenta_destino_ultimos || "").replace(/\D/g, ""),
    ordenante: String(L.nombre_ordenante || "").replace(/^null$/i, ""),
    concepto: String(L.concepto || "").replace(/^null$/i, ""),
    referencia: referenciaDe(L),
    crudo: L,
  };
}
// Número de referencia limpio (de la lectura de la IA; también sirve con la "lectura" guardada en la tabla)
// deno-lint-ignore no-explicit-any
function referenciaDe(L: any): string {
  const r = String((L && L.referencia_numerica) || "").replace(/\D/g, "").replace(/^0+(?=\d)/, "");
  return r.length >= 1 && r.length <= 7 ? r : "";
}

// ---------------------------------- 5. BANXICO ----------------------------------
type Consulta =
  | { tipo: "liquidada"; monto: number; ordenante: string; banco: string; concepto: string; fecha: string; clave?: string }
  | { tipo: "en_proceso" | "devuelta" | "no_encontrada" | "limite" | "error"; texto?: string };

// fetch que guarda cookies y sigue redirecciones a mano (Banxico usa cookies de sesión y a veces redirige con 307)
async function pedirConCookies(url: string, init: RequestInit, galleta: Map<string, string>): Promise<Response> {
  let u = url;
  for (let i = 0; i < 4; i++) {
    const headers = new Headers(init.headers);
    headers.set("User-Agent", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36");
    if (galleta.size) headers.set("Cookie", [...galleta].map(([k, v]) => `${k}=${v}`).join("; "));
    const r = await fetch(u, { ...init, headers, redirect: "manual" });
    // @ts-ignore getSetCookie existe en Deno
    const sets: string[] = r.headers.getSetCookie ? r.headers.getSetCookie() : (r.headers.get("set-cookie") ? [r.headers.get("set-cookie") as string] : []);
    for (const s of sets) { const [kv] = s.split(";"); const j = kv.indexOf("="); if (j > 0) galleta.set(kv.slice(0, j).trim(), kv.slice(j + 1).trim()); }
    if (r.status >= 300 && r.status < 400 && r.headers.get("location")) { await r.body?.cancel(); u = new URL(r.headers.get("location") as string, u).toString(); continue; }
    return r;
  }
  throw new Error("Banxico redirigió demasiadas veces");
}

async function consultarBanxico(p: { fecha: string; clave: string; emisor: string; destino: Destino; monto: number; porReferencia?: boolean }): Promise<Consulta> {
  const galleta = new Map<string, string>();
  const datos = new URLSearchParams({
    tipoCriterio: p.porReferencia ? "R" : "T", captcha: "c", tipoConsulta: "1",
    fecha: fechaBanxico(p.fecha), criterio: p.clave, emisor: p.emisor, receptor: p.destino.receptor,
    cuenta: p.destino.cuenta, monto: p.monto.toFixed(2), receptorParticipante: "0",
  });
  let html: string;
  try {
    const r = await pedirConCookies("https://www.banxico.org.mx/cep/valida.do", {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: datos.toString(),
    }, galleta);
    if (!r.ok) return { tipo: "error", texto: "Banxico respondió " + r.status };
    html = await r.text();
  } catch (e) { return { tipo: "error", texto: String((e as Error).message || e) }; }
  const t = html.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ")
    .replace(/&aacute;/g, "á").replace(/&eacute;/g, "é").replace(/&iacute;/g, "í").replace(/&oacute;/g, "ó").replace(/&uacute;/g, "ú")
    .replace(/&reg;/g, "").replace(/\s+/g, " ");

  if (/imagen de seguridad|m[aá]ximo de consultas/i.test(t)) return { tipo: "limite" };
  if (/no se encontr[oó] ning[uú]n pago|operaci[oó]n no encontrada|no ha recibido una orden de pago/i.test(t)) return { tipo: "no_encontrada" };
  // Banxico identificó el pago pero no da el comprobante: trae "Estado del pago en Banxico"
  if (/se identific[oó] el siguiente pago/i.test(t)) {
    const estado = (t.match(/Estado del pago en Banxico\s+([A-Za-zÁÉÍÓÚáéíóú ]+?)\s+Fecha/i) || [])[1] || "";
    const monto = aNumero((t.match(/Monto\s+([\d.,]+)/i) || [])[1]);
    if (/liquidad/i.test(estado)) return { tipo: "liquidada", monto: monto || p.monto, ordenante: "", banco: "", concepto: "", fecha: p.fecha };
    if (/devuel|rechaz|cancel/i.test(estado)) return { tipo: "devuelta", texto: estado };
    return { tipo: "en_proceso", texto: estado };
  }
  if (!/descargar cep|descarga\.do/i.test(html)) { console.error("Banxico respuesta rara:", t.slice(0, 300)); return { tipo: "error", texto: "respuesta inesperada de Banxico" }; }

  // Encontrada: se baja el XML oficial para tener monto y nombre de quien pagó
  try {
    const r2 = await pedirConCookies("https://www.banxico.org.mx/cep/descarga.do?formato=XML", { method: "GET" }, galleta);
    const xml = await r2.text();
    if (/m[aá]ximo de consultas|n&uacute;mero m&aacute;ximo/i.test(xml)) return { tipo: "liquidada", monto: p.monto, ordenante: "", banco: "", concepto: "", fecha: p.fecha };
    const attr = (tag: string, a: string) => (xml.match(new RegExp("<" + tag + "\\b[^>]*\\s" + a + '="([^"]*)"')) || [])[1] || "";
    const nom = attr("Ordenante", "Nombre");
    return {
      tipo: "liquidada",
      monto: aNumero(attr("Beneficiario", "MontoPago")) || p.monto,
      ordenante: nom && nom !== "NA" ? nom : "",
      banco: attr("Ordenante", "BancoEmisor"),
      concepto: attr("Beneficiario", "Concepto"),
      fecha: attr("SPEI_Tercero", "FechaOperacion") || p.fecha,
      // La clave de rastreo real (sirve cuando se buscó por número de referencia: así se detecta si la suben otra vez)
      clave: attr("SPEI_Tercero", "claveRastreo") || attr("SPEI_Tercero", "ClaveRastreo"),
    };
  } catch {
    // valida.do ya dijo que existe: aunque no se pudo bajar el XML, sí llegó
    return { tipo: "liquidada", monto: p.monto, ordenante: "", banco: "", concepto: "", fecha: p.fecha };
  }
}

// Prueba las combinaciones posibles (fechas × banco emisor × cuenta × monto) con un tope de consultas.
// Para en cuanto la encuentra o Banxico avisa del límite.
type Busqueda = { encontrada: Extract<Consulta, { tipo: "liquidada" }> | null; emisor: string; destino: Destino | null; peor: Consulta["tipo"]; consultas: number; detalle?: string };
async function buscarEnBanxico(p: { fecha: string; fechas?: string[]; clave: string; emisores: string[]; destinos: Destino[]; montos: number[]; porReferencia?: boolean }): Promise<Busqueda> {
  const intentos: { fecha: string; emisor: string; destino: Destino; monto: number }[] = [];
  for (const monto of p.montos) for (const fecha of (p.fechas || fechasPosibles(p.fecha))) for (const emisor of p.emisores)
    for (const destino of p.destinos) if (destino.receptor !== emisor) intentos.push({ fecha, emisor, destino, monto });
  // orden: primero lo más probable (fecha del comprobante, banco leído, primer monto), ya viene así por los ciclos
  let peor: Consulta["tipo"] = "no_encontrada", detalle = "", consultas = 0;
  const rango: Record<string, number> = { no_encontrada: 0, error: 1, en_proceso: 2, devuelta: 3, limite: 4 };
  for (const it of intentos.slice(0, MAX_CONSULTAS_BANXICO)) {
    if (consultas) await esperar(PAUSA_BANXICO_MS);
    consultas++;
    const c = await consultarBanxico({ fecha: it.fecha, clave: p.clave, emisor: it.emisor, destino: it.destino, monto: it.monto, porReferencia: p.porReferencia });
    if (c.tipo === "liquidada") return { encontrada: c, emisor: it.emisor, destino: it.destino, peor: "liquidada", consultas };
    if (rango[c.tipo] > rango[peor]) { peor = c.tipo; detalle = c.texto || ""; }
    if (c.tipo === "limite") break;
    if (c.tipo === "error" && consultas >= 3) break;
  }
  return { encontrada: null, emisor: p.emisores[0] || "", destino: p.destinos.length === 1 ? p.destinos[0] : null, peor, consultas, detalle };
}

const TEXTO_BUSQUEDA: Record<string, string> = {
  no_encontrada: "Banxico no la encuentra con estos datos. Si se acaba de hacer, espera unos minutos y vuelve a revisar; si no aparece, puede ser falsa.",
  en_proceso: "Banxico la tiene EN PROCESO: todavía no se deposita. Vuelve a revisar en unos minutos.",
  devuelta: "Banxico dice que esta transferencia fue DEVUELTA: el dinero no llegó.",
  limite: "Banxico pidió esperar por muchas consultas seguidas. Vuelve a revisar en 1 o 2 minutos.",
  error: "No se pudo consultar a Banxico en este momento. Vuelve a revisar en unos minutos.",
};

// ---------------------------------- 2-6. VALIDAR UN COMPROBANTE ----------------------------------
// Regresa la fila guardada en "transferencias" (+ duplicada / faltan) o { error }.
// deno-lint-ignore no-explicit-any
type Fila = Record<string, any>;
// deno-lint-ignore no-explicit-any
async function validarComprobante(admin: any, archivos: Archivo[], ctx: { subidoPor: string | null; ligaId: number | null; montoEsperado: number;
  existente?: Fila; rutasPrevias?: string[]; cuantasPrevias?: number }): Promise<Fila> {
  // 1. Leer
  let L: Lectura | null = null;
  // Sin fecha en el comprobante: se toma el día en que se subió (y los dos anteriores)
  const hoyBase = ctx.existente?.created_at ? new Date(ctx.existente.created_at).toLocaleDateString("en-CA", { timeZone: "America/Mazatlan" }) : hoyMx();
  const guardar = async (fila: Fila): Promise<Fila> => {
    // Se vuelve a revisar una que ya estaba guardada (otra foto o un ajuste nuevo): se actualiza ESE registro, no se crea otro
    if (ctx.existente) {
      const limpio: Fila = { clave_rastreo: null, fecha: null, monto: null, banco_emisor_nombre: null, banco_emisor: null, ordenante: null, concepto: null,
        cuenta_destino: null, ...fila, lectura: L ? L.crudo : ctx.existente.lectura, revisado_at: new Date().toISOString() };
      const previas = ctx.rutasPrevias || [], cuantas = ctx.cuantasPrevias ?? previas.length;
      const nuevas = archivos.length > cuantas ? await guardarArchivos(admin, ctx.existente.id, archivos.slice(cuantas), previas.length) : [];
      if (nuevas.length) limpio.archivos = [...(ctx.rutasPrevias || []), ...nuevas];
      const { data, error } = await admin.from("transferencias").update(limpio).eq("id", ctx.existente.id).select().single();
      if (error) return { error: "No se pudo guardar: " + error.message };
      return data;
    }
    const { data, error } = await admin.from("transferencias").insert([{ subido_por: ctx.subidoPor, liga_id: ctx.ligaId, lectura: L ? L.crudo : null, ...fila }]).select().single();
    if (error) { console.error("No se pudo guardar:", error.message); return { error: "No se pudo guardar: " + error.message }; }
    const rutas = await guardarArchivos(admin, data.id, archivos);
    if (rutas.length) { await admin.from("transferencias").update({ archivos: rutas }).eq("id", data.id); data.archivos = rutas; }
    return data;
  };
  try { L = await leerComprobante(archivos); }
  catch (e) {
    // No se pudo leer (falla de la IA o foto muy borrosa): se guarda la foto para revisarla a mano
    return guardar({ estado: "manual", detalle: "No se pudo leer la foto (se ve borrosa, oscura o incompleta). Agrega otra foto del comprobante completo, derecha y con luz." });
  }
  if (!L) return { error: "No se pudo leer el comprobante." };
  if (!L.esComprobante) return { error: "Eso no parece un comprobante de transferencia." };

  // 2. Ordenar datos
  const monto = L.monto || ctx.montoEsperado;          // si no se leyó, el esperado (Banxico confirma si es correcto)
  const emisorLeido = bancoPorNombre(L.bancoOrigen) || bancoPorClave(L.clave);
  const base: Fila = {
    clave_rastreo: L.clave || null, fecha: L.fecha || null, monto: L.monto || null,
    banco_emisor_nombre: L.bancoOrigen || null, banco_emisor: emisorLeido || null, ordenante: L.ordenante || null, concepto: L.concepto || null,
  };

  // 3. ¿Es a una cuenta del negocio?
  const destinos = destinosPosibles(L.ultimos, bancoPorNombre(L.bancoDestino));
  if (!destinos.length) return guardar({ ...base, estado: "otra_cuenta", detalle: `Este comprobante es a otra cuenta (termina en ${L.ultimos.slice(-4)}), no a las del negocio.` });

  // 4. ¿Ya se usó?
  // Con las fichas que ya existen del mismo comprobante: si alguna ya pagó algo → repetido; si ya está confirmada y libre → se usa esa
  // (no se crea otro registro). Regresa null si se puede seguir.
  const yaUsado = async (previasTodas: Fila[]): Promise<Fila | null> => {
    const previas = previasTodas.filter((x: Fila) => x.estado !== "otra_cuenta");
    // Se está revisando otra vez una guardada y el mismo comprobante YA está confirmado en otro registro: esta se marca repetida
    if (ctx.existente) {
      const conf = previas.find((x: Fila) => x.id !== ctx.existente!.id && x.estado === "liquidada");
      if (conf) return { ...(await marcarRepetida(admin, ctx.existente, conf)), duplicada: true };
    }
    for (const t of previas.filter((x: Fila) => !ctx.existente || x.id !== ctx.existente.id)) {
      if (t.pedido_id || t.venta_id) return { ...t, duplicada: true, detalle: "Este comprobante ya se usó en otro pago." };
      if (t.liga_id && t.liga_id !== ctx.ligaId) {
        const { data: otra } = await admin.from("pago_ligas").select("transferencia_id").eq("id", t.liga_id).maybeSingle();
        if (otra && otra.transferencia_id === t.id) return { ...t, duplicada: true, detalle: "Este comprobante ya se usó en otro pago." };
      }
    }
    // Ya confirmado por Banxico y sin usar (ej. se reintentó el cobro): se usa ese mismo registro
    const ok = previas.find((t: Fila) => t.estado === "liquidada" && (!ctx.existente || t.id !== ctx.existente.id));
    if (ok && !ctx.existente) return ok;
    return null;
  };
  if (L.clave) {
    const { data: previas } = await admin.from("transferencias").select("*").eq("clave_rastreo", L.clave).order("id", { ascending: false });
    const r = await yaUsado(previas || []);
    if (r) return r;
  } else if (L.referencia && L.monto && L.fecha) {
    // Sin clave de rastreo pero con número de referencia: el mismo comprobante tiene el mismo monto y referencia, y fecha cercana
    // (la fecha guardada puede ser la de operación de Banxico: en fin de semana es el siguiente día hábil)
    const { data: mismas } = await admin.from("transferencias").select("*").eq("monto", L.monto).order("id", { ascending: false });
    const cerca = (f: string | null) => !f || Math.abs(new Date(f + "T12:00:00Z").getTime() - new Date(L!.fecha + "T12:00:00Z").getTime()) <= 4 * 86400000;
    const r = await yaUsado((mismas || []).filter((t: Fila) => referenciaDe(t.lectura) === L!.referencia && cerca(t.fecha)));
    if (r) return r;
  }

  // Del mismo banco que la cuenta que recibe: no pasa por Banxico (no es SPEI) → a mano. Se revisa ANTES de pedir datos:
  // aunque se vea la clave, Banxico nunca la va a tener.
  const porSpei = destinos.filter((d) => d.receptor !== emisorLeido);
  if (emisorLeido && !porSpei.length) {
    return guardar({ ...base, cuenta_destino: destinos.length === 1 ? destinoATexto(destinos[0]) : null, estado: "manual",
      detalle: MARCA_MISMO_BANCO + (L.bancoOrigen ? " (" + L.bancoOrigen + " → " + L.bancoOrigen + ")" : "") + ": Banxico no registra las transferencias dentro del mismo banco, así que el sistema no la puede confirmar. Ve en la app del banco que llegó y toca \"Ya llegó\"." });
  }

  // ¿Qué falta para poder preguntar a Banxico? Sin clave de rastreo se puede buscar con el número de referencia.
  const cortada = !!L.clave && (L.claveCortada || claveIncompleta(L.clave, emisorLeido));
  const conReferencia = (!L.clave || cortada) && !!L.referencia;
  const faltan = [!L.clave && !conReferencia && "la clave de rastreo (o el número de referencia)",
    cortada && !conReferencia && `la clave de rastreo completa (en la foto se ve cortada: ${L.clave}…)`,
    // sin fecha sí se busca (el día que se subió, el anterior y el antepasado); solo se pide si de todos modos hace falta otra foto
    !L.fecha && ((!L.clave && !conReferencia) || (cortada && !conReferencia) || !monto) && "la fecha", !monto && "el monto"].filter(Boolean) as string[];
  if (faltan.length) {
    return { ...(await guardar({ ...base, estado: "manual", detalle: `En el comprobante no se ve ${unir(faltan)}. Agrega otra foto donde se vea.` })), faltan };
  }

  // 5. Banxico: solo con el monto del comprobante (el que se escribió en el sistema solo se compara, no se busca)
  const montos = [monto];
  const emisores = emisorLeido ? [emisorLeido] : BANCOS_COMUNES;
  const sinFecha = !L.fecha;
  const fechasSin = sinFecha ? [hoyBase, sumarDias(hoyBase, -1), sumarDias(hoyBase, -2)] : undefined;
  let b = await buscarEnBanxico({ fecha: L.fecha || hoyBase, fechas: fechasSin,
    clave: conReferencia ? L.referencia : L.clave, emisores, destinos: porSpei, montos, porReferencia: conReferencia });
  // Con clave no apareció pero el comprobante también trae número de referencia: se intenta con él
  if (!b.encontrada && !conReferencia && L.referencia && b.peor === "no_encontrada") {
    await esperar(PAUSA_BANXICO_MS);
    const b2 = await buscarEnBanxico({ fecha: L.fecha || hoyBase, fechas: fechasSin, clave: L.referencia, emisores, destinos: porSpei, montos, porReferencia: true });
    if (b2.encontrada || b2.peor !== "no_encontrada") b = b2;
  }

  // 6. Guardar
  if (b.encontrada) {
    const e = b.encontrada;
    // Se encontró por número de referencia: Banxico da la clave de rastreo real. Se guarda, y si ese mismo pago
    // ya estaba registrado (se subió otra vez), no se crea otro registro confirmado.
    const claveBanxico = !L.clave && e.clave ? e.clave : "";
    if (claveBanxico) {
      const { data: previas } = await admin.from("transferencias").select("*").eq("clave_rastreo", claveBanxico).order("id", { ascending: false });
      const r = await yaUsado(previas || []);
      if (r) return r;
    }
    return guardar({ ...base, clave_rastreo: base.clave_rastreo || claveBanxico || null, fecha: e.fecha || L.fecha, monto: e.monto, banco_emisor: b.emisor, cuenta_destino: b.destino ? destinoATexto(b.destino) : null,
      ordenante: e.ordenante || base.ordenante, banco_emisor_nombre: e.banco || base.banco_emisor_nombre, concepto: e.concepto || base.concepto,
      estado: "liquidada", revisado_at: new Date().toISOString(), detalle: "Banxico confirma que sí llegó." });
  }
  // No se leyó el monto y con el esperado no aparece: lo más probable es que el monto sea otro
  if (!L.monto && b.peor === "no_encontrada") {
    return { ...(await guardar({ ...base, estado: "manual", detalle: `En el comprobante no se ve el monto (con ${fmt(ctx.montoEsperado)} Banxico no la encuentra). Pide otra foto donde se vea.` })), faltan: ["el monto"] };
  }
  // Fin de semana / después del cierre: la fecha de operación todavía no llega y Banxico aún no la da.
  // El dinero ya está en la cuenta: se revisa en la app del banco y "Revisar transferencias" la confirma ese día.
  if (L.fecha > hoyMx() && (b.peor === "no_encontrada" || b.peor === "error")) {
    return guardar({ ...base, banco_emisor: emisorLeido || null, cuenta_destino: b.destino ? destinoATexto(b.destino) : null,
      estado: "manual", revisado_at: new Date().toISOString(), detalle: textoFutura(L.fecha) });
  }
  const conQue = b.peor === "no_encontrada"
    ? ` Se buscó con: ${conReferencia ? "número de referencia " + L.referencia : "clave " + L.clave + (L.referencia ? " (y referencia " + L.referencia + ")" : "")}, ${sinFecha ? "hoy, ayer y antier (el comprobante no trae fecha; si es más vieja, pide foto donde se vea la fecha)" : fechaCorta(L.fecha)}, ${fmt(monto)}${L.bancoOrigen ? ", desde " + L.bancoOrigen : ""}${L.ultimos ? ", a la cuenta que termina en " + L.ultimos.slice(-4) : ""}. Si uno de estos datos no es igual al del comprobante, ese es el problema.`
    : "";
  return guardar({ ...base, banco_emisor: emisorLeido || null, cuenta_destino: b.destino ? destinoATexto(b.destino) : null,
    estado: "no_encontrada", revisado_at: new Date().toISOString(), detalle: TEXTO_BUSQUEDA[b.peor] + conQue });
}
const fechaCorta = (iso: string) => new Date(iso + "T12:00:00Z").toLocaleDateString("es-MX", { day: "numeric", month: "long", timeZone: "UTC" });
// Claves con formato conocido que salen más cortas de lo normal = la foto la cortó
// (Scotiabank: AAAAMMDD + 40044 + 17 caracteres = 30)
function claveIncompleta(clave: string, emisor: string): boolean {
  if (emisor === "40044" || /^20\d{6}40044/.test(clave)) return clave.length < 30;
  return false;
}
const MARCA_FUTURA = "Banxico la registra el";
const MARCA_MISMO_BANCO = "Es del mismo banco que la cuenta del negocio";
// El mismo comprobante se subió más de una vez y ya está confirmado en otro registro: esta copia sale de pendientes.
// (No se marca como "liquidada" para que no cuente como un segundo pago.)
// deno-lint-ignore no-explicit-any
async function marcarRepetida(admin: any, t: Fila, conf: Fila): Promise<Fila> {
  // Si esta copia ya está ligada a un pago distinto del confirmado, no se esconde: es un comprobante usado dos veces y hay que verlo
  const ligadaDistinto = (t.pedido_id && conf.pedido_id && t.pedido_id !== conf.pedido_id) || (t.venta_id && conf.venta_id && t.venta_id !== conf.venta_id)
    || (t.pedido_id && conf.venta_id) || (t.venta_id && conf.pedido_id);
  if (ligadaDistinto) return t;
  const { data } = await admin.from("transferencias").update({ estado: "repetida", revisado_at: new Date().toISOString(),
    detalle: `Es el mismo comprobante que ya está confirmado (registro ${conf.id}${conf.venta_id ? ", venta L-" + conf.venta_id : conf.pedido_id ? ", pedido" : ""}). Se quita de pendientes.` })
    .eq("id", t.id).select().single();
  return data || { ...t, estado: "repetida" };
}
const NOMBRE_BANCO: Record<string, string> = {};
for (const [alias, clave] of BANCO_POR_NOMBRE) if (!NOMBRE_BANCO[clave]) NOMBRE_BANCO[clave] = alias.charAt(0) + alias.slice(1).toLowerCase();
// Cuentas del negocio para escoger a mano, sin mostrar el número completo
const cuentasParaEscoger = () => CUENTAS.map((c, i) => ({ i, ultimos: c.slice(-4), cuenta: c.length === 18 ? c.slice(13, 17) : "",
  texto: c.length === 18 ? `${NOMBRE_BANCO[BANCO_POR_PREFIJO[c.slice(0, 3)]] || "Banco"} · CLABE ••${c.slice(-4)} (cuenta ••${c.slice(13, 17)})` : `Tarjeta ••${c.slice(-4)}` }));
const esReferencia = (c: string) => /^\d{1,7}$/.test(c || "");

// La directora corrige o completa los datos que Banxico pide y se vuelve a revisar
// deno-lint-ignore no-explicit-any
async function corregirDatos(admin: any, t: Fila, d: Fila): Promise<Fila> {
  if (t.estado === "liquidada") return t;
  const clave = String(d.clave || "").replace(/\s+/g, "");
  const monto = aNumero(d.monto), fecha = aFecha(d.fecha), emisor = /^\d{5}$/.test(String(d.banco_emisor || "")) ? String(d.banco_emisor) : "";
  const i = d.cuenta === "" || d.cuenta == null ? -1 : Number(d.cuenta);
  const c = i >= 0 ? CUENTAS[i] : "";
  const destinos: Destino[] = c ? (c.length === 18 ? [{ cuenta: c, receptor: BANCO_POR_PREFIJO[c.slice(0, 3)] }] : BANCOS_DE_CLABES.map((r) => ({ cuenta: c, receptor: r })))
    : destinosPosibles("", "");
  const ahora = new Date().toISOString();
  const base: Fila = { clave_rastreo: clave || null, monto: monto || null, fecha: fecha || null, banco_emisor: emisor || null,
    banco_emisor_nombre: emisor ? (NOMBRE_BANCO[emisor] || t.banco_emisor_nombre) : t.banco_emisor_nombre,
    cuenta_destino: destinos.length === 1 ? destinoATexto(destinos[0]) : (c ? c : t.cuenta_destino), revisado_at: ahora };
  const guardar = async (f: Fila) => { const { data, error } = await admin.from("transferencias").update({ ...base, ...f }).eq("id", t.id).select().single();
    return error ? { error: "No se pudo guardar: " + error.message } : data; };
  const faltan = [!clave && "la clave de rastreo (o número de referencia)", !monto && "el monto", !fecha && "la fecha"].filter(Boolean) as string[];
  if (faltan.length) return { ...(await guardar({ estado: "manual", detalle: `Falta ${unir(faltan)}. Escríbelo y vuelve a revisar.` })), faltan };
  if (!esReferencia(clave)) {
    const { data: otra } = await admin.from("transferencias").select("*").eq("clave_rastreo", clave).eq("estado", "liquidada").neq("id", t.id).limit(1);
    if (otra && otra.length) { await guardar({}); return { ...(await marcarRepetida(admin, t, otra[0])), duplicada: true }; }
  }
  const porSpei = destinos.filter((x) => x.receptor !== emisor);
  if (emisor && !porSpei.length)
    return guardar({ estado: "manual", detalle: MARCA_MISMO_BANCO + `: Banxico no registra las transferencias dentro del mismo banco. Ve en la app del banco que llegó y toca \"Ya llegó\".` });
  const b = await buscarEnBanxico({ fecha, clave, emisores: emisor ? [emisor] : BANCOS_COMUNES, destinos: porSpei, montos: [monto], porReferencia: esReferencia(clave) });
  if (b.encontrada) {
    const e = b.encontrada;
    return guardar({ estado: "liquidada", detalle: "Banxico confirma que sí llegó.", monto: e.monto, fecha: e.fecha || fecha, banco_emisor: b.emisor,
      cuenta_destino: b.destino ? destinoATexto(b.destino) : base.cuenta_destino, ...(e.ordenante ? { ordenante: e.ordenante } : {}) });
  }
  if (fecha > hoyMx() && (b.peor === "no_encontrada" || b.peor === "error")) return guardar({ estado: "manual", detalle: textoFutura(fecha) });
  return guardar({ estado: "no_encontrada", detalle: TEXTO_BUSQUEDA[b.peor] + (b.peor === "no_encontrada" ? " Se buscó con los datos escritos: si alguno no es igual al del comprobante, corrígelo." : "") });
}
function textoFutura(iso: string) {
  const dia = new Date(iso + "T12:00:00Z").toLocaleDateString("es-MX", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
  return `Transferencia de fin de semana o fuera de horario: ${MARCA_FUTURA} ${dia}. Revisa en la app del banco que el dinero llegó; ese día se confirma sola.`;
}

// Guarda las fotos/PDF del comprobante en la carpeta privada "comprobantes" (no detiene nada si falla)
// deno-lint-ignore no-explicit-any
async function guardarArchivos(admin: any, id: number, archivos: Archivo[], desde = 0): Promise<string[]> {
  const rutas: string[] = [];
  const mes = hoyMx().slice(0, 7);
  for (let i = 0; i < archivos.length; i++) {
    try {
      const a = archivos[i];
      const bytes = Uint8Array.from(atob(a.archivo), (c) => c.charCodeAt(0));
      const ext = /pdf/i.test(a.tipo) ? "pdf" : /png/i.test(a.tipo) ? "png" : "jpg";
      const ruta = `${mes}/${id}-${desde + i + 1}.${ext}`;
      const { error } = await admin.storage.from("comprobantes").upload(ruta, bytes, { contentType: a.tipo || "image/jpeg", upsert: true });
      if (error) console.error("No se pudo guardar el archivo:", error.message); else rutas.push(ruta);
    } catch (e) { console.error("Archivo:", e); }
  }
  return rutas;
}

// Baja de la carpeta "comprobantes" las fotos ya guardadas de una transferencia (para volver a leerlas sin tomar otra foto)
// deno-lint-ignore no-explicit-any
async function archivosGuardados(admin: any, rutas: string[]): Promise<Archivo[]> {
  const lista: Archivo[] = [];
  for (const ruta of (rutas || []).slice(0, 10)) {
    try {
      const { data, error } = await admin.storage.from("comprobantes").download(ruta);
      if (error || !data) continue;
      const bytes = new Uint8Array(await data.arrayBuffer());
      let bin = ""; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      lista.push({ archivo: btoa(bin), tipo: /\.pdf$/i.test(ruta) ? "application/pdf" : /\.png$/i.test(ruta) ? "image/png" : "image/jpeg" });
    } catch (e) { console.error("No se pudo bajar", ruta, e); }
  }
  return lista;
}

// Vuelve a leer y revisar una transferencia guardada con sus fotos (+ las nuevas que se agreguen). Actualiza el mismo registro.
// deno-lint-ignore no-explicit-any
async function releerGuardada(admin: any, t: Fila, nuevos: Archivo[], subidoPor: string | null): Promise<Fila> {
  if (t.estado === "liquidada") return t;
  const rutas: string[] = Array.isArray(t.archivos) ? t.archivos : [];
  const previos = await archivosGuardados(admin, rutas);
  const todos = [...previos, ...nuevos].slice(0, 10);
  if (!todos.length) return t.estado === "no_encontrada" ? await revisarGuardada(admin, t) : { ...t, error: "Esta transferencia no tiene fotos guardadas: agrega una." };
  // Mismo banco: no hay nada que revisar con Banxico (solo se vuelve a leer si agregaron foto nueva)
  if (!nuevos.length && String(t.detalle || "").startsWith(MARCA_MISMO_BANCO)) return t;
  return await validarComprobante(admin, todos, { subidoPor, ligaId: t.liga_id || null, montoEsperado: n(t.monto),
    existente: t, rutasPrevias: rutas, cuantasPrevias: Math.min(previos.length, todos.length) });
}

// Volver a preguntar a Banxico por una transferencia guardada (sin gastar en la IA)
// deno-lint-ignore no-explicit-any
async function revisarGuardada(admin: any, t: Fila): Promise<Fila> {
  // Fecha que todavía no llega (fin de semana / fuera de horario): espera su día y ese día se revisa sola
  if (t.estado === "no_encontrada" && t.fecha && t.fecha > hoyMx()) {
    const { data } = await admin.from("transferencias").update({ estado: "manual", detalle: textoFutura(t.fecha), revisado_at: new Date().toISOString() }).eq("id", t.id).select().single();
    return data || t;
  }
  // Clave de rastreo cortada en la foto: Banxico nunca la va a encontrar así; se dice exactamente qué falta
  if (t.estado === "no_encontrada" && t.clave_rastreo && claveIncompleta(t.clave_rastreo, t.banco_emisor || "")) {
    const { data } = await admin.from("transferencias").update({ estado: "manual", revisado_at: new Date().toISOString(),
      detalle: `En el comprobante no se ve la clave de rastreo completa (en la foto se ve cortada: ${t.clave_rastreo}…). Agrega otra foto donde se vea completa.` }).eq("id", t.id).select().single();
    return data || t;
  }
  const futura = t.estado === "manual" && String(t.detalle || "").includes(MARCA_FUTURA);
  if ((t.estado !== "no_encontrada" && !futura) || !t.clave_rastreo || !t.monto || !t.fecha) return t;
  if (futura && t.fecha > hoyMx()) return t;   // todavía no llega el día
  const guardado = textoADestino(t.cuenta_destino || "");
  const emisor = t.banco_emisor || bancoPorNombre(t.banco_emisor_nombre || "") || bancoPorClave(t.clave_rastreo);
  const destinos = (guardado ? [guardado] : destinosPosibles("", "")).filter((d) => d.receptor !== emisor);
  // Mismo comprobante ya confirmado en otro registro: sale de pendientes
  if (!esReferencia(t.clave_rastreo)) {
    const { data: otra } = await admin.from("transferencias").select("*").eq("clave_rastreo", t.clave_rastreo).eq("estado", "liquidada").neq("id", t.id).limit(1);
    if (otra && otra.length) return await marcarRepetida(admin, t, otra[0]);
  }
  const b = await buscarEnBanxico({ fecha: t.fecha, clave: t.clave_rastreo, emisores: emisor ? [emisor] : BANCOS_COMUNES, destinos, montos: [n(t.monto)], porReferencia: esReferencia(t.clave_rastreo) });
  const upd: Fila = { revisado_at: new Date().toISOString() };
  if (b.encontrada) {
    Object.assign(upd, { estado: "liquidada", detalle: "Banxico confirma que sí llegó.", monto: b.encontrada.monto, fecha: b.encontrada.fecha || t.fecha,
      banco_emisor: b.emisor, cuenta_destino: b.destino ? destinoATexto(b.destino) : t.cuenta_destino });
    if (b.encontrada.ordenante) upd.ordenante = b.encontrada.ordenante;
  } else if (!futura) {
    upd.detalle = TEXTO_BUSQUEDA[b.peor];
  }
  const { data } = await admin.from("transferencias").update(upd).eq("id", t.id).select().single();
  return data || { ...t, ...upd };
}

// ---------------------------------- Liga de pago (página pública del cliente) ----------------------------------
// deno-lint-ignore no-explicit-any
const pagadoDe = (p: any) => n(p.anticipo) + n(p.pago_entrega) + n(p.descuento_entrega) + (Array.isArray(p.pagos) ? p.pagos.reduce((a: number, x: any) => a + n(x?.monto), 0) : 0);
const mayus = (t: string) => String(t || "").replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
// deno-lint-ignore no-explicit-any
function descripcion(p: any) {
  if (p.categoria === "pastel") return `Pastel ${mayus(p.tamano_o_sabor)}${p.sabor ? " de " + mayus(p.sabor).toLowerCase() : ""}`;
  const tipo = ({ cupcake: "Cupcakes", individual: "Cuchareables", panque: "Panqués" } as Record<string, string>)[p.categoria] || mayus(p.categoria);
  return `${tipo}${p.sabor ? ": " + p.sabor : ""}`;
}
// deno-lint-ignore no-explicit-any
async function datosLiga(admin: any, token: string) {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  const { data: liga } = await admin.from("pago_ligas").select("*").eq("token", token).maybeSingle();
  if (!liga) return null;
  const cuenta = { clabe: CLABE, banco: "Banorte", titular: TITULAR() };
  if (liga.tipo === "venta") {
    const pagada = liga.estado === "pagada";
    return { liga, fechaPedido: "", nombreCompleto: "",
      resumen: { tipo: "venta", folio: "Compra en mostrador", cliente: "", productos: Array.isArray(liga.detalle) ? liga.detalle : [],
        total: n(liga.monto), pagado: pagada ? n(liga.monto) : 0, falta: pagada ? 0 : n(liga.monto), exacto: true, estado: liga.estado, ...cuenta } };
  }
  const { data: peds } = await admin.from("pedidos")
    .select("id,folio,created_at,nombre_cliente,categoria,tamano_o_sabor,sabor,fecha_entrega,entrega,precio,anticipo,pago_entrega,descuento_entrega,pagos,domicilio_costo,domicilio_estado")
    .eq("folio", liga.folio).order("id");
  if (!peds || !peds.length) return null;
  // deno-lint-ignore no-explicit-any
  // El servicio a domicilio se cobra junto con el pedido (si el repartidor no lo cobró directo)
  // deno-lint-ignore no-explicit-any
  const domicilioDe = (p: any) => p.domicilio_estado === "cobrado" ? 0 : n(p.domicilio_costo);
  // deno-lint-ignore no-explicit-any
  const domicilio = peds.reduce((a: number, p: any) => a + domicilioDe(p), 0);
  // deno-lint-ignore no-explicit-any
  const total = peds.reduce((a: number, p: any) => a + n(p.precio), 0) + domicilio, pagado = peds.reduce((a: number, p: any) => a + pagadoDe(p), 0);
  // deno-lint-ignore no-explicit-any
  const capturado = peds.map((p: any) => p.created_at).filter(Boolean).sort()[0];
  return {
    liga, nombreCompleto: String(peds[0].nombre_cliente || "").trim(),
    fechaPedido: capturado ? new Date(capturado).toLocaleDateString("en-CA", { timeZone: "America/Mazatlan" }) : "",
    resumen: {
      tipo: "pedido", folio: "P-" + liga.folio, cliente: String(peds[0].nombre_cliente || "").trim().split(/\s+/)[0] || "",
      // deno-lint-ignore no-explicit-any
      productos: [...peds.map((p: any) => ({ descripcion: descripcion(p), precio: n(p.precio) })),
        ...(domicilio > 0 ? [{ descripcion: "Servicio a domicilio", precio: domicilio }] : [])],
      fecha_entrega: peds[0].fecha_entrega, entrega: peds[0].entrega, total, pagado, falta: Math.max(0, total - pagado), ...cuenta,
    },
  };
}
// Aviso a quien mandó la liga; los de "revisar" también a la directora (sin repetir)
// deno-lint-ignore no-explicit-any
async function avisar(admin: any, para: string | null, aviso: Fila) {
  const destinos = new Set<string>(para ? [para] : []);
  if (aviso.tipo === "revisar" || !para) {
    const { data: dirs } = await admin.from("perfiles").select("user_id").eq("rol", "director");
    (dirs || []).forEach((d: Fila) => destinos.add(d.user_id));
  }
  for (const u of destinos) {
    if (aviso.transferencia_id) {
      const { data: ya } = await admin.from("avisos").select("id").eq("transferencia_id", aviso.transferencia_id).eq("para", u).limit(1);
      if (ya && ya.length) continue;
    }
    await admin.from("avisos").insert([{ para: u, ...aviso }]);
  }
}
const palabras = (t: string) => norm(t).split(" ").filter((w) => w.length >= 3);
function mismoNombre(a: string, b: string) { const pa = palabras(a), pb = new Set(palabras(b)); return !pa.length || !pb.size || pa.some((w) => pb.has(w)); }
const textoCliente = (faltan: string[]) => `En tu comprobante no alcanzamos a ver ${unir(faltan)}. Sube otra foto donde se vea completo; si no cabe en una, puedes subir varias fotos.`;
const textoEspera = (r: Fila) => /DEVUELTA/.test(r.detalle || "") ? "Banxico indica que tu transferencia fue devuelta: el dinero no llegó. Revisa con tu banco."
  : /EN PROCESO/.test(r.detalle || "") ? "Tu transferencia está en proceso en Banxico. Vuelve a subir el comprobante en unos minutos."
  : /esperar/.test(r.detalle || "") ? "Estamos revisando muchas transferencias. Vuelve a subir tu comprobante en 1 o 2 minutos."
  : "Tu transferencia todavía no aparece en Banxico. Si la acabas de hacer, espera unos minutos y vuelve a subir el comprobante.";

// Mensaje común para el cliente según el resultado (null = se decide en cada flujo)
function respuestaComun(r: Fila): { estado: string; texto: string } | null {
  if (r.error) return { estado: "mal", texto: /leer|comprobante de transferencia/.test(r.error) ? "No pudimos leer tu comprobante. Intenta con una captura más clara o el PDF del banco. (" + r.error + ")"
    : "No pudimos revisar tu comprobante en este momento. Intenta de nuevo en unos minutos. (" + r.error + ")" };
  if (r.duplicada) return { estado: "mal", texto: "Este comprobante ya se usó en otro pago. Si crees que es un error, escríbenos por WhatsApp." };
  if (r.estado === "otra_cuenta") return { estado: "mal", texto: "Este comprobante es a otra cuenta. Revisa que la CLABE sea la que aparece arriba." };
  if (r.faltan?.length) return { estado: "mal", texto: textoCliente(r.faltan) };
  if (r.estado === "no_encontrada") return { estado: "espera", texto: textoEspera(r) };
  return null;
}

// deno-lint-ignore no-explicit-any
async function accionLiga(admin: any, body: Fila) {
  const d = await datosLiga(admin, String(body.token || ""));
  if (!d || (!d.liga.activa && d.resumen.falta > 0)) return { error: "Esta liga ya no es válida. Pídenos una nueva por WhatsApp." };
  if (body.accion === "liga_ver") return d.resumen;
  if (d.resumen.falta <= 0) return { ...d.resumen, resultado: { estado: "ok", texto: "Ya está pagado. ¡Gracias!" } };
  if (d.liga.intentos >= 15) return { ...d.resumen, resultado: { estado: "mal", texto: "Se alcanzó el límite de intentos con esta liga. Escríbenos por WhatsApp." } };
  const archivos = archivosDe(body);
  if (!archivos.length || archivos.reduce((a, x) => a + x.archivo.length, 0) > 28_000_000)
    return { ...d.resumen, resultado: { estado: "mal", texto: "Sube la foto o el PDF de tu comprobante (máximo 15 MB)." } };
  await admin.from("pago_ligas").update({ intentos: d.liga.intentos + 1 }).eq("id", d.liga.id);

  const r = await validarComprobante(admin, archivos, { subidoPor: null, ligaId: d.liga.id, montoEsperado: d.liga.tipo === "venta" ? n(d.liga.monto) : 0 });
  if (d.liga.tipo === "venta") return { ...d.resumen, ...(await ligaVenta(admin, d, r)) };
  // Pedido: si Banxico todavía no la da, se avisa para revisarla a mano (solo la primera vez que suben esa clave)
  if (r.estado === "no_encontrada" && r.id) {
    const { data: antes } = await admin.from("transferencias").select("id").eq("clave_rastreo", r.clave_rastreo).eq("liga_id", d.liga.id);
    if ((antes || []).length <= 1) {
      await avisar(admin, d.liga.creada_por, { tipo: "revisar", folio: d.liga.folio, transferencia_id: r.id,
        texto: `Revisa en la app del banco: ${d.resumen.cliente || "Cliente"} · ${d.resumen.folio} subió un comprobante${r.monto ? " de " + fmt(n(r.monto)) : ""}${r.fecha ? " del " + r.fecha : ""} que Banxico todavía no confirma. ${r.detalle || ""}` });
    }
  }
  const res = respuestaComun(r) || (await ligaPedido(admin, d, r));
  const nuevo = await datosLiga(admin, String(body.token || ""));
  return { ...(nuevo ? nuevo.resumen : { ...d.resumen, falta: 0 }), resultado: res };
}

// Liga de pedido: puede pagar todo o una parte; se registra solo y se avisa
// deno-lint-ignore no-explicit-any
async function ligaPedido(admin: any, d: any, r: Fila): Promise<{ estado: string; texto: string }> {
  const quien = `${d.resumen.cliente || "Cliente"} · ${d.resumen.folio}`;
  const antes = r.fecha && d.fechaPedido && String(r.fecha) < d.fechaPedido;
  if (r.estado === "liquidada" && !antes) {
    const { error } = await admin.rpc("registrar_pago_folio", { p_folio: d.liga.folio, p_monto: n(r.monto), p_transferencia: r.id });
    if (error) return /un_solo_uso|ya se us/i.test(error.message) ? { estado: "mal", texto: "Este comprobante ya se usó en otro pago." } : { estado: "mal", texto: "No pudimos registrar tu pago. Escríbenos por WhatsApp." };
    const falta = Math.max(0, d.resumen.falta - n(r.monto)), demas = Math.max(0, n(r.monto) - d.resumen.falta);
    const otroNombre = r.ordenante && !mismoNombre(String(r.ordenante), d.nombreCompleto);
    await avisar(admin, d.liga.creada_por, { tipo: "info", folio: d.liga.folio, transferencia_id: r.id,
      texto: `Pago recibido por la liga: ${quien} · ${fmt(n(r.monto))} (Banxico lo confirmó). Pagó: ${r.ordenante || "sin nombre"}${otroNombre ? " (no coincide con el cliente, revisa que sea correcto)" : ""}.`
        + (demas > 0 ? ` Pagó ${fmt(demas)} de más: si se devuelve, solo a la misma cuenta de donde vino.` : falta > 0 ? " Falta " + fmt(falta) + "." : " Ya quedó pagado.") });
    if (falta <= 0) await admin.from("pago_ligas").update({ activa: false }).eq("id", d.liga.id);
    return { estado: "ok", texto: `¡Gracias! Recibimos tu pago de ${fmt(n(r.monto))}.` + (demas > 0 ? ` Pagaste ${fmt(demas)} de más; te contactamos para regresártelo.` : falta > 0 ? ` Te faltan ${fmt(falta)}.` : " Tu pedido ya está pagado.") };
  }
  // Sí llegó pero es de antes de que se capturara el pedido (puede ser un comprobante viejo), o hay que revisarla a mano
  await avisar(admin, d.liga.creada_por, { tipo: "revisar", folio: d.liga.folio, transferencia_id: r.id,
    texto: antes
      ? `Ojo, transferencia ANTERIOR al pedido: ${quien} subió una de ${fmt(n(r.monto))} del ${r.fecha}, y el pedido se capturó el ${d.fechaPedido}. Puede ser un comprobante viejo. Pagó: ${r.ordenante || "sin nombre"}.`
      : `Revisa en la app del banco que el dinero esté DISPONIBLE: ${quien} subió un comprobante${r.monto ? " de " + fmt(n(r.monto)) : ""}${r.fecha ? " del " + r.fecha : ""}${r.ordenante ? ", pagó " + r.ordenante : ""}. ${r.detalle || ""}` });
  return { estado: "revision", texto: "Recibimos tu comprobante. Lo confirmamos en un momento y te avisamos." };
}

// Liga de caja (venta): monto EXACTO y de hoy (o el siguiente día hábil si es fin de semana); la caja lo ve sola
// deno-lint-ignore no-explicit-any
async function ligaVenta(admin: any, d: any, r: Fila) {
  const monto = n(d.liga.monto);
  const mal = (texto: string) => ({ resultado: { estado: "mal", texto } });
  const comun = respuestaComun(r);
  if (comun) return { resultado: comun };
  if (r.fecha && (String(r.fecha) < hoyMx() || String(r.fecha) > sumarDias(hoyMx(), 4))) return mal("La transferencia no es de hoy. Haz una transferencia nueva por el monto exacto.");
  if (r.monto && Math.abs(n(r.monto) - monto) > 0.009) return mal(`Tu transferencia es por ${fmt(n(r.monto))} y el monto a pagar es ${fmt(monto)}. Tienen que ser iguales; pide ayuda en caja.`);
  if (r.estado === "liquidada") {
    await admin.from("pago_ligas").update({ estado: "pagada", transferencia_id: r.id, activa: false }).eq("id", d.liga.id);
    return { pagado: monto, falta: 0, estado: "pagada", resultado: { estado: "ok", texto: `¡Gracias! Recibimos tu pago de ${fmt(monto)}.` } };
  }
  await admin.from("pago_ligas").update({ estado: "revisar", transferencia_id: r.id }).eq("id", d.liga.id);
  return { resultado: { estado: "revision", texto: "Recibimos tu comprobante. En caja lo confirman en un momento." } };
}

// ---------------------------------- Tickets de compra (Compras) ----------------------------------
async function leerTicket(archivos: Archivo[], insumos: { id: number; nombre: string; unidad: string }[], tiendas: string[]) {
  const varias = archivos.length > 1
    ? `Son ${archivos.length} fotos del MISMO ticket (partes de un ticket largo, en orden; pueden encimarse). Junta todo en un solo ticket y NO repitas los renglones que salgan en dos fotos.\n` : "";
  const lista = insumos.map((i) => `${i.id}|${i.nombre}|${i.unidad === "kg" ? "g" : i.unidad}`).join("\n");
  const pide = varias + `Es un ticket o factura de compra de insumos de una repostería en México. Léelo con cuidado y responde SOLO un JSON (sin texto extra):
{"es_ticket": true/false,
 "tienda": "nombre comercial de la tienda o proveedor",
 "fecha": "YYYY-MM-DD", "hora": "HH:MM o null", "folio": "folio o número de ticket, o null",
 "forma_pago": "efectivo / tarjeta / transferencia / otro, o null",
 "total": número sin comas (el total pagado),
 "productos": [{"descripcion": "tal cual viene en el ticket",
   "cantidad": número de piezas/cajas/paquetes compradas,
   "importe": número, lo que se pagó por ese renglón (cantidad × precio, con descuentos e impuestos del renglón si vienen),
   "insumo_id": el id de la lista de abajo que corresponde, o null si no es ninguno,
   "contenido": cuánto trae CADA pieza en la unidad del insumo (g, ml o pza). Ej. "LECHERA 48/375GR" por caja = 18000 g; "AZUCAR ZULKA 10/KG" = 10000 g; "ACEITE 12/800ML" por caja = 9600 ml; huevo caja 360 pzas = 360. null si no se puede saber}]}
Tiendas conocidas: ${tiendas.join(", ") || "ninguna"}.
Insumos (id|nombre|unidad):
${lista}`;
  return await preguntarIA(archivos, pide, 4000);
}

// ---------------------------------- Cuentas de clientes ("Mi cuenta") ----------------------------------
// El cliente entra con su teléfono y contraseña. Por dentro, Supabase usa un correo que nadie ve ni recibe:
// <10 dígitos>@clientes.conniereposteria.com. La cuenta solo se crea con una liga de acceso que manda el personal
// (así se comprueba que el número es suyo). La misma liga sirve para cambiar la contraseña si se le olvida.
const tel10 = (t: string) => String(t || "").replace(/\D/g, "").slice(-10);
const correoCliente = (t: string) => `${tel10(t)}@clientes.conniereposteria.com`;
// deno-lint-ignore no-explicit-any
async function accesoValido(admin: any, token: string) {
  if (!/^[A-Za-z0-9_-]{24,64}$/.test(token)) return null;
  const { data: a } = await admin.from("clientes_acceso").select("*").eq("token", token).maybeSingle();
  if (!a || a.usado_at || new Date(a.expira) < new Date()) return null;
  const { data: c } = await admin.from("clientes").select("*").eq("id", a.cliente_id).maybeSingle();
  if (!c || tel10(c.telefono).length !== 10) return null;
  return { acceso: a, cliente: c };
}
// deno-lint-ignore no-explicit-any
async function accionCuenta(admin: any, body: Fila) {
  const v = await accesoValido(admin, String(body.token || ""));
  if (!v) return { error: "Esta liga ya no es válida o ya se usó. Pídenos una nueva por WhatsApp." };
  const { cliente } = v;
  const tel = tel10(cliente.telefono);
  // ¿Esta persona (mismo teléfono) ya tiene cuenta?
  const { data: mismos } = await admin.from("clientes").select("id,user_id,telefono");
  const ligado = (mismos || []).find((x: Fila) => x.user_id && tel10(x.telefono) === tel);
  if (body.accion === "cuenta_ver") {
    return { nombre: String(cliente.nombre || "").trim().split(/\s+/)[0], telefono: "•••• " + tel.slice(-4), tiene_cuenta: !!ligado };
  }
  const password = String(body.password || "");
  if (password.length < 6) return { error: "La contraseña debe tener al menos 6 caracteres." };
  let userId = ligado?.user_id as string | undefined;
  if (userId) {
    const { error } = await admin.auth.admin.updateUserById(userId, { password });
    if (error) return { error: "No se pudo guardar la contraseña: " + error.message };
  } else {
    const { data, error } = await admin.auth.admin.createUser({ email: correoCliente(tel), password, email_confirm: true, user_metadata: { tipo: "cliente" } });
    if (error) {
      // Ya existía el usuario (sin ligar): se busca y se le pone la contraseña
      const { data: lista } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
      const u = (lista?.users || []).find((x: Fila) => x.email === correoCliente(tel));
      if (!u) return { error: "No se pudo crear la cuenta: " + error.message };
      userId = u.id;
      await admin.auth.admin.updateUserById(userId, { password });
    } else userId = data.user.id;
    const { error: e2 } = await admin.from("clientes").update({ user_id: userId }).eq("id", cliente.id);
    if (e2) return { error: "No se pudo ligar la cuenta: " + e2.message };
  }
  await admin.from("clientes_acceso").update({ usado_at: new Date().toISOString() }).eq("token", v.acceso.token);
  return { ok: true, telefono: tel };
}

// El cliente (con su sesión) quiere pagar un pedido suyo: se usa la liga activa del folio o se crea una
// deno-lint-ignore no-explicit-any
async function cuentaPagar(admin: any, userId: string, folio: number) {
  const { data: yo } = await admin.from("clientes").select("id,telefono").eq("user_id", userId).maybeSingle();
  if (!yo) return { error: "No encontramos tu cuenta." };
  const { data: peds } = await admin.from("pedidos").select("id,folio,cliente_id,telefono").eq("folio", folio);
  const { data: mios } = await admin.from("clientes").select("id,telefono");
  const ids = new Set((mios || []).filter((c: Fila) => c.id === yo.id || (tel10(c.telefono).length === 10 && tel10(c.telefono) === tel10(yo.telefono))).map((c: Fila) => c.id));
  const esMio = (peds || []).some((p: Fila) => ids.has(p.cliente_id) || (tel10(p.telefono).length === 10 && tel10(p.telefono) === tel10(yo.telefono)));
  if (!esMio) return { error: "Ese pedido no está en tu cuenta." };
  const { data: activa } = await admin.from("pago_ligas").select("token").eq("tipo", "pedido").eq("folio", folio).eq("activa", true).limit(1);
  if (activa && activa.length) return { token: activa[0].token };
  const b = new Uint8Array(18); crypto.getRandomValues(b);
  const token = btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const { error } = await admin.from("pago_ligas").insert([{ token, tipo: "pedido", folio, activa: true, creada_por: null }]);
  if (error) return { error: "No se pudo preparar el pago: " + error.message };
  return { token };
}

// ---------------------------------- Servidor ----------------------------------
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  if (CLABE.length !== 18) return json({ error: "Falta el secret CLABE_DEPOSITOS en Supabase." }, 500);

  let body: Fila = {};
  try { body = await req.json(); } catch { return json({ error: "Solicitud vacía." }, 400); }

  // Liga de pago: la usa el cliente sin cuenta; solo sirve con un token válido
  if (body.accion === "liga_ver" || body.accion === "liga_pagar") {
    try { return json(await accionLiga(admin, body)); }
    catch (e) { console.error("liga:", e); return json({ error: "No se pudo cargar: " + String((e as Error).message || e) }, 500); }
  }

  if (body.accion === "cuenta_ver" || body.accion === "cuenta_activar") {
    try { return json(await accionCuenta(admin, body)); }
    catch (e) { console.error("cuenta:", e); return json({ error: "No se pudo: " + String((e as Error).message || e) }, 500); }
  }

  // Revisión automática (pg_cron cada 10 min): pocas a la vez para que Banxico no bloquee; sigue sola aunque nadie tenga la página abierta
  if (body.accion === "cron_revisar") {
    const { data: cfg } = await admin.from("config_privada").select("valor").eq("clave", "cron_secreto").maybeSingle();
    if (!cfg || !body.secreto || body.secreto !== cfg.valor) return json({ error: "Sin permiso." }, 403);
    const { data: todas } = await admin.from("transferencias").select("*").in("estado", ["no_encontrada", "manual"]).gte("fecha", sumarDias(hoyMx(), -60))
      .order("revisado_at", { ascending: true, nullsFirst: true }).limit(200);
    // Las que Banxico no encuentra y las de fin de semana cuyo día ya llegó
    const filas = (todas || []).filter((t: Fila) => t.estado === "no_encontrada" || (String(t.detalle || "").includes(MARCA_FUTURA) && t.fecha <= hoyMx())).slice(0, 3);
    const cambios: unknown[] = [];
    for (const t of filas) {
      // Sin monto no se le puede preguntar a Banxico: se vuelve a leer la foto con la IA (una vez); sin foto, se dice qué falta
      if (!t.monto) {
        const tieneFotos = Array.isArray(t.archivos) && t.archivos.length > 0;
        const r = tieneFotos && !t.releida_ia ? await releerGuardada(admin, t, [], null) : null;
        if (tieneFotos && !t.releida_ia) await admin.from("transferencias").update({ releida_ia: true }).eq("id", t.id);
        if (!r || (!r.monto && r.estado === "no_encontrada")) {
          await admin.from("transferencias").update({ estado: "manual", revisado_at: new Date().toISOString(),
            detalle: "No se pudo leer el monto del comprobante" + (tieneFotos ? "" : " y no hay foto guardada") + ". Revisa en la app del banco si llegó y toca \"Ya llegó\", o agrega otra foto donde se vea el monto." }).eq("id", t.id);
        }
        if (r) cambios.push({ id: t.id, antes: t.estado, ahora: r.estado });
        continue;
      }
      const r = await revisarGuardada(admin, t);
      await admin.from("transferencias").update({ revisado_at: new Date().toISOString() }).eq("id", t.id);
      if (r.estado !== t.estado) cambios.push({ id: t.id, antes: t.estado, ahora: r.estado });
      if (/esperar/.test(r.detalle || "")) break;
      await esperar(PAUSA_BANXICO_MS);
    }
    return json({ revisadas: (filas || []).length, cambios });
  }

  // Lo demás necesita sesión
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  const { data: u } = await admin.auth.getUser(token);
  if (!u?.user) return json({ error: "Inicia sesión otra vez." }, 401);
  if (body.accion === "cuenta_pagar") {
    try { return json(await cuentaPagar(admin, u.user.id, Number(body.folio))); }
    catch (e) { return json({ error: "No se pudo: " + String((e as Error).message || e) }, 500); }
  }
  // Lo demás: solo personal (directora y colaborador)
  const { data: perfil } = await admin.from("perfiles").select("rol").eq("user_id", u.user.id).maybeSingle();
  if (!perfil || !["director", "colaborador"].includes(perfil.rol)) return json({ error: "Sin permiso." }, 403);

  try {
    if (body.accion === "ticket") {
      if (perfil.rol !== "director") return json({ error: "Sin permiso." }, 403);
      const archivos = archivosDe(body, 5);
      if (!archivos.length) return json({ error: "Falta la foto del ticket." }, 400);
      const ins = Array.isArray(body.insumos) ? (body.insumos as { id: number; nombre: string; unidad: string }[]).slice(0, 400) : [];
      const tie = Array.isArray(body.tiendas) ? (body.tiendas as string[]).slice(0, 50) : [];
      try { return json({ lectura: await leerTicket(archivos, ins, tie) }); }
      catch (e) { return json({ error: String((e as Error).message || e) }); }
    }

    // Revisar las pendientes de los últimos 60 días (sin IA, solo Banxico)
    if (body.accion === "revisar") {
      const desde = sumarDias(hoyMx(), -60);
      const { data: todas } = await admin.from("transferencias").select("*").in("estado", ["no_encontrada", "manual"]).gte("fecha", desde).order("fecha").limit(80);
      const filas = (todas || []).filter((t: Fila) => t.estado === "no_encontrada" || (String(t.detalle || "").includes(MARCA_FUTURA) && t.fecha <= hoyMx())).slice(0, 40);
      const cambios: unknown[] = [];
      for (const t of filas || []) {
        const r = await revisarGuardada(admin, t);
        if (r.estado !== t.estado) cambios.push({ id: t.id, antes: t.estado, ahora: r.estado, monto: r.monto, ordenante: r.ordenante, pedido_id: t.pedido_id, venta_id: t.venta_id });
        if (/esperar/.test(r.detalle || "")) break;   // Banxico pidió esperar: se sigue la próxima vez
        await esperar(PAUSA_BANXICO_MS);
      }
      return json({ revisadas: (filas || []).length, cambios });
    }

    // Datos para corregir a mano (solo directora): cuentas del negocio sin el número completo
    if (body.accion === "cuentas") {
      if (perfil.rol !== "director") return json({ error: "Sin permiso." }, 403);
      return json({ cuentas: cuentasParaEscoger() });
    }
    if (body.accion === "corregir") {
      if (perfil.rol !== "director") return json({ error: "Sin permiso." }, 403);
      const { data: t } = await admin.from("transferencias").select("*").eq("id", Number(body.id)).maybeSingle();
      if (!t) return json({ error: "No se encontró." }, 404);
      return json(await corregirDatos(admin, t, body));
    }

    if (body.accion === "reintentar") {
      const { data: t } = await admin.from("transferencias").select("*").eq("id", Number(body.id)).maybeSingle();
      if (!t) return json({ error: "No se encontró." }, 404);
      return json(await revisarGuardada(admin, t));
    }

    // Volver a leer una guardada (con sus fotos) y, si se manda, agregarle fotos nuevas
    if (body.accion === "releer") {
      const { data: t } = await admin.from("transferencias").select("*").eq("id", Number(body.id)).maybeSingle();
      if (!t) return json({ error: "No se encontró." }, 404);
      return json(await releerGuardada(admin, t, archivosDe(body), u.user.id));
    }

    // Botón "Revisar todas las pendientes": el sistema manda los ids en grupos chicos (para no pasarse de tiempo)
    if (body.accion === "revisar_pendientes") {
      const ids = (Array.isArray(body.ids) ? body.ids : []).map(Number).filter(Boolean).slice(0, 5);
      const { data: filas } = await admin.from("transferencias").select("*").in("id", ids);
      const resultados: unknown[] = [];
      let limite = false;
      for (const t of filas || []) {
        if (limite) { resultados.push({ id: t.id, estado: t.estado, sin_revisar: true }); continue; }
        const r = await releerGuardada(admin, t, [], u.user.id);
        resultados.push({ id: t.id, antes: t.estado, estado: r.estado || t.estado, detalle: r.detalle || r.error || "", duplicada: !!r.duplicada });
        if (/esperar/.test(r.detalle || "")) limite = true;   // Banxico pidió esperar
      }
      return json({ resultados, limite });
    }

    if (body.accion === "validar") {
      const archivos = archivosDe(body);
      if (!archivos.length) return json({ error: "Falta el comprobante." }, 400);
      const r = await validarComprobante(admin, archivos, { subidoPor: u.user.id, ligaId: null, montoEsperado: aNumero(body.monto_esperado) });
      return json(r, r.error ? 500 : 200);
    }
    return json({ error: "Acción no válida." }, 400);
  } catch (e) {
    console.error("error:", e);
    return json({ error: "Error inesperado: " + String((e as Error).message || e) }, 500);
  }
});

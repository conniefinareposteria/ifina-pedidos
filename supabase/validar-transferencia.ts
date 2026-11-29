// Edge Function "validar-transferencia" (Supabase)
// 1) La IA (Claude) lee el comprobante (foto o PDF) que manda la clienta.
// 2) Se consulta a Banxico (CEP) si esa transferencia de verdad llegó a la cuenta del negocio.
// 3) Se guarda en la tabla "transferencias" (sql/041) y se regresa el resultado al sistema.
// Acciones: { accion:'validar', archivo:<base64>, tipo:<mime>, monto_esperado? }  |  { accion:'revisar' }
//           { accion:'liga_ver', token } | { accion:'liga_pagar', token, archivos:[{archivo,tipo}] (máx. 2) }  (públicas: liga de pago del cliente)
//           { accion:'ticket', archivos:[{archivo,tipo}], insumos:[{id,nombre,unidad}], tiendas:[nombre] }  (solo directora: lee un ticket de compra;
//             varias fotos = partes del MISMO ticket)
// Secrets necesarios en Supabase: ANTHROPIC_API_KEY, CLABE_DEPOSITOS (la CLABE principal donde se reciben las transferencias).
// Opcional: CLABES_EXTRA (otras CLABEs o números de TARJETA de débito del negocio que también reciben transferencias, separadas por coma;
// los espacios o guiones dentro de cada número no importan).
// Opcional: NOMBRE_CUENTA (a nombre de quién está la cuenta; se muestra en la liga de pago).
import { createClient } from "npm:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (d: unknown, status = 200) =>
  new Response(JSON.stringify(d), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const CLABE = (Deno.env.get("CLABE_DEPOSITOS") || "").replace(/\D/g, "");
// Todas las cuentas del negocio: la principal (la que se muestra en la liga de pago) y las extra.
// Pueden ser CLABE (18 dígitos) o tarjeta de débito (16 dígitos). De la CLABE sale el banco (072 → 40072 Banorte,
// 012 → 40012 BBVA, 002 → 40002 Banamex); de una tarjeta no, así que se usa el banco destino del comprobante
// o se prueban los bancos de las CLABEs. Internamente una tarjeta con su banco se guarda como "tarjeta@40002".
const CUENTAS = [CLABE, ...(Deno.env.get("CLABES_EXTRA") || "").split(/[,;\n]+/).map((c) => c.replace(/\D/g, ""))]
  .filter((c, i, a) => (c.length === 18 || c.length === 16) && a.indexOf(c) === i);
const BANCOS_CLABE = [...new Set(CUENTAS.filter((c) => c.length === 18).map((c) => "40" + c.slice(0, 3)))];
const cuentaDe = (c: string) => c.split("@")[0];
const receptorDe = (c: string) => c.includes("@") ? c.split("@")[1] : "40" + c.slice(0, 3);
// Cada cuenta con su banco: una tarjeta se prueba con el banco destino (si se sabe) o con los de las CLABEs
const conBanco = (cs: string[], bancoDestino = "") => cs.flatMap((c) => c.length === 16 && !c.includes("@")
  ? (bancoDestino ? [bancoDestino] : BANCOS_CLABE).map((r) => c + "@" + r) : [c]);
const MODELO = "claude-haiku-5-5";
const MODELO_RESPALDO = "claude-sonnet-5-5";   // si el rápido no regresa datos, se intenta con este

// Claves Banxico de los bancos más comunes (por si no se puede bajar la lista de Banxico)
const BANCOS: Record<string, string> = {
  "BANAMEX": "40002", "CITIBANAMEX": "40002", "BBVA": "40012", "BANCOMER": "40012", "SANTANDER": "40014",
  "HSBC": "40021", "BAJIO": "40030", "INBURSA": "40036", "SCOTIABANK": "40044", "BANREGIO": "40058",
  "AFIRME": "40062", "BANORTE": "40072", "AZTECA": "40127", "BANCOPPEL": "40137", "STP": "90646", "NU": "90638",
  "MERCADO PAGO": "90722",
};
// Banco emisor por el formato de la clave de rastreo (cuando el comprobante no dice el banco)
function emisorPorClave(clave: string) {
  const c = clave.toUpperCase();
  if (/^MBAN/.test(c)) return "40012";          // BBVA (app)
  if (/TRANSBPI/.test(c)) return "40137";       // BanCoppel
  return "";
}
const norm = (s: string) => (s || "").toUpperCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Z0-9 ]/g, " ").replace(/\s+/g, " ").trim();

// ---------- 1) Leer el comprobante con la IA ----------
type Archivo = { archivo: string; tipo: string };
// Saca la lista de archivos del body: { archivos:[{archivo,tipo}] } o { archivo, tipo } (máx. 2 fotos del mismo comprobante)
function archivosDe(body: Record<string, unknown>): Archivo[] {
  const lista = Array.isArray(body.archivos) ? body.archivos as Archivo[] : [{ archivo: String(body.archivo || ""), tipo: String(body.tipo || "image/jpeg") }];
  return lista.filter((a) => a && a.archivo).slice(0, 2).map((a) => ({ archivo: String(a.archivo), tipo: String(a.tipo || "image/jpeg") }));
}
async function leerComprobante(archivos: Archivo[], modelo = MODELO) {
  const bloques = archivos.map(({ archivo, tipo }) => /pdf/i.test(tipo)
    ? { type: "document", source: { type: "base64", media_type: "application/pdf", data: archivo } }
    : { type: "image", source: { type: "base64", media_type: tipo || "image/jpeg", data: archivo } });
  const varias = archivos.length > 1 ? `Son ${archivos.length} fotos del MISMO comprobante (partes distintas). Junta los datos de todas.\n` : "";
  const pide = varias + `Es el comprobante de una transferencia bancaria en México. Responde SOLO un JSON (sin texto extra) con:
{"es_comprobante": true/false,
 "clave_rastreo": "clave de rastreo completa tal cual, sin espacios (puede venir partida en dos renglones: júntala); si no hay, la referencia numérica; si no hay ninguna, null",
 "es_clave_rastreo": true si el dato anterior es la clave de rastreo, false si es referencia,
 "fecha": "YYYY-MM-DD de la operación",
 "monto": número sin comas ni signo de pesos (ej. 650.00 → 650),
 "banco_origen": "banco o app desde donde se ENVIÓ (ej. BBVA, BanCoppel, Nu, Santander). Si no está escrito, dedúcelo del logo o diseño del comprobante (ej. azul marino con 'Transferir' y clave que empieza con MBAN = BBVA); si no se puede, null",
 "banco_destino": "banco que RECIBE",
 "cuenta_destino_ultimos": "últimos dígitos visibles de la cuenta, CLABE o tarjeta destino (ej. *7997 → 7997), solo números",
 "nombre_ordenante": "quien envía, si aparece",
 "nombre_beneficiario": "a quien se le envía, si aparece",
 "concepto": "concepto si aparece"}`;
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": Deno.env.get("ANTHROPIC_API_KEY") || "", "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: modelo, max_tokens: 1500, messages: [{ role: "user", content: [...bloques, { type: "text", text: pide }] }] }),
  });
  const d = await r.json();
  if (!r.ok) throw new Error("La IA no pudo leer el comprobante: " + (d?.error?.message || r.status));
  const texto = (d.content || []).map((c: { text?: string }) => c.text || "").join("");
  if (!texto.includes("{")) {
    console.error("IA sin JSON:", modelo, d.stop_reason, texto.slice(0, 300));
    throw new Error(`La IA no regresó datos (${modelo}, ${d.stop_reason || "sin motivo"}${texto ? ": " + texto.slice(0, 80) : ", respuesta vacía"})`);
  }
  return jsonDeTexto(texto, "comprobante");
}
// Saca el JSON de la respuesta de la IA (tolera ```json, comas sobrantes y texto alrededor)
// Convierte "$1,350.00", "650.00 MXN", "60,00" o 650 en número
function aNumero(v: unknown): number {
  if (typeof v === "number") return isFinite(v) ? v : 0;
  let t = String(v ?? "").replace(/[^\d.,]/g, "");
  if (/,\d{2}$/.test(t) && !t.includes(".")) t = t.replace(",", ".");
  t = t.replace(/,/g, "");
  const x = parseFloat(t);
  return isFinite(x) ? x : 0;
}
function jsonDeTexto(texto: string, que: string) {
  const m = texto.match(/\{[\s\S]*\}/);
  if (!m) { console.error("IA sin JSON (" + que + "):", texto.slice(0, 500)); throw new Error("La IA no regresó datos del " + que); }
  try { return JSON.parse(m[0]); }
  catch {
    try { return JSON.parse(m[0].replace(/,\s*([}\]])/g, "$1").replace(/\/\/[^\n]*/g, "")); }
    catch (e) { console.error("IA JSON inválido (" + que + "):", m[0].slice(0, 500)); throw new Error("La IA regresó datos incompletos del " + que); }
  }
}
// Lee el comprobante; si falla, lo intenta una vez más
async function leerComprobanteConReintento(archivos: Archivo[]) {
  try { return await leerComprobante(archivos); }
  catch (e) {
    console.error("Primer intento de lectura falló:", (e as Error).message);
    try { return await leerComprobante(archivos, MODELO_RESPALDO); }
    catch (e2) { throw new Error((e as Error).message + " / " + (e2 as Error).message); }
  }
}

// ---------- Tickets de compra (Compras) ----------
async function leerTicket(archivos: { archivo: string; tipo: string }[], insumos: { id: number; nombre: string; unidad: string }[], tiendas: string[]) {
  const bloques = archivos.map(({ archivo, tipo }) => /pdf/i.test(tipo)
    ? { type: "document", source: { type: "base64", media_type: "application/pdf", data: archivo } }
    : { type: "image", source: { type: "base64", media_type: tipo || "image/jpeg", data: archivo } });
  const varias = archivos.length > 1
    ? `Son ${archivos.length} fotos del MISMO ticket (partes de un ticket largo, en orden; pueden encimarse). Junta todo en un solo ticket y NO repitas los renglones que salgan en dos fotos.\n`
    : "";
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
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": Deno.env.get("ANTHROPIC_API_KEY") || "", "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: MODELO, max_tokens: 4000, messages: [{ role: "user", content: [...bloques, { type: "text", text: pide }] }] }),
  });
  const d = await r.json();
  if (!r.ok) throw new Error("La IA no pudo leer el ticket: " + (d?.error?.message || r.status));
  const texto = (d.content || []).map((c: { text?: string }) => c.text || "").join("");
  return jsonDeTexto(texto, "ticket");
}

// ---------- 2) Banxico ----------
const fechaBanxico = (iso: string) => { const [a, m, d] = iso.split("-"); return `${d}-${m}-${a}`; };

// Lista de bancos de Banxico para esa fecha (si no se puede, se usa la lista corta de arriba)
async function claveBanco(nombre: string, fechaIso: string): Promise<string> {
  const n = norm(nombre);
  if (!n) return "";
  try {
    const r = await fetch(`https://www.banxico.org.mx/cep/instituciones.do?fecha=${fechaBanxico(fechaIso)}`, { headers: { "User-Agent": "Mozilla/5.0" } });
    const t = await r.text();
    let lista: [string, string][] = [];
    try {
      const j = JSON.parse(t);
      const arr = Array.isArray(j) ? j : (j.instituciones || j.emisores || []);
      lista = arr.map((x: unknown) => Array.isArray(x) ? [String(x[0]), String(x[1])] : [String((x as Record<string, unknown>).clave ?? ""), String((x as Record<string, unknown>).nombre ?? "")]) as [string, string][];
    } catch { /* no es JSON */ }
    const exacto = lista.find(([, nom]) => norm(nom) === n);
    const parecido = exacto || lista.find(([, nom]) => norm(nom).includes(n) || n.includes(norm(nom)));
    if (parecido && /^\d{5}$/.test(parecido[0])) return parecido[0];
  } catch { /* se usa la lista corta */ }
  for (const [k, v] of Object.entries(BANCOS)) if (n === k || n.includes(k)) return v;
  return "";
}

async function consultarBanxico(p: { fecha: string; clave: string; emisor: string; monto: number; cuenta?: string }) {
  const cuenta = p.cuenta || CLABE;
  const datos = new URLSearchParams({
    tipoCriterio: "T", fecha: fechaBanxico(p.fecha), criterio: p.clave, emisor: p.emisor, receptor: receptorDe(cuenta),
    cuenta: cuentaDe(cuenta), receptorParticipante: "0", monto: p.monto.toFixed(2), captcha: "c", tipoConsulta: "1",
  });
  const r1 = await fetch("https://www.banxico.org.mx/cep/valida.do", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "Mozilla/5.0" }, body: datos,
  });
  const texto = (await r1.text()).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  if (/no encontrad/i.test(texto)) return { encontrada: false };
  if (!/descargar cep/i.test(texto)) return { encontrada: false, raro: texto.slice(0, 200) };
  // @ts-ignore getSetCookie existe en Deno
  const sets: string[] = r1.headers.getSetCookie ? r1.headers.getSetCookie() : [r1.headers.get("set-cookie") || ""];
  const cookie = sets.map((c) => c.split(";")[0]).filter(Boolean).join("; ");
  const r2 = await fetch("https://www.banxico.org.mx/cep/descarga.do?formato=XML", { headers: { Cookie: cookie, "User-Agent": "Mozilla/5.0" } });
  const xml = await r2.text();
  const attr = (tag: string, a: string) => (xml.match(new RegExp("<" + tag + "[^>]*\\s" + a + '="([^"]*)"')) || [])[1] || "";
  return {
    encontrada: true,
    ordenante: attr("Ordenante", "Nombre"), banco: attr("Ordenante", "BancoEmisor"),
    monto: Number(attr("Beneficiario", "MontoPago")) || p.monto, concepto: attr("Beneficiario", "Concepto"),
    fecha_banxico: attr("SPEI_Tercero", "FechaOperacion"), hora: attr("SPEI_Tercero", "Hora"),
  };
}

// Volver a consultar a Banxico una transferencia guardada (sin gastar en la IA)
// deno-lint-ignore no-explicit-any
async function revisarUna(admin: any, t: Record<string, any>) {
  if (!t.clave_rastreo || !t.banco_emisor || !t.monto || !t.fecha || t.estado === "manual" || t.estado === "otra_cuenta") return t;
  try {
    // Si no se sabe a cuál cuenta fue, se prueba en todas las del negocio (las de otro banco que el emisor)
    const cuentas = t.cuenta_destino ? [t.cuenta_destino] : conBanco(CUENTAS).filter((c) => receptorDe(c) !== t.banco_emisor);
    let b: Awaited<ReturnType<typeof consultarBanxico>> = { encontrada: false }, cuenta: string | null = null;
    for (const c of cuentas) { b = await consultarBanxico({ fecha: t.fecha, clave: t.clave_rastreo, emisor: t.banco_emisor, monto: Number(t.monto), cuenta: c }); if (b.encontrada) { cuenta = c; break; } }
    const upd: Record<string, unknown> = { revisado_at: new Date().toISOString(), estado: b.encontrada ? "liquidada" : "no_encontrada",
      detalle: b.encontrada ? "Banxico confirma que sí llegó." : "Banxico todavía no la encuentra. Si se acaba de hacer, espera unos minutos y vuelve a revisar; si no aparece, puede ser falsa." };
    if (b.encontrada && b.ordenante) upd.ordenante = b.ordenante;
    if (cuenta) upd.cuenta_destino = cuenta;
    const { data } = await admin.from("transferencias").update(upd).eq("id", t.id).select().single();
    return data || { ...t, ...upd };
  } catch { return t; }
}

// Datos que no se alcanzaron a leer del comprobante
const unir = (l: string[]) => l.length > 1 ? l.slice(0, -1).join(", ") + " y " + l[l.length - 1] : (l[0] || "");
const textoFaltan = (faltan: string[]) => `En el comprobante no se ve ${unir(faltan)}. Pide otra foto donde se vea (se pueden subir 2 fotos).`;
const conFaltan = (r: Record<string, any>, faltan: string[]) => (r && !r.error ? { ...r, faltan } : r);
const textoCliente = (faltan: string[]) => `En tu comprobante no alcanzamos a ver ${unir(faltan)}. Sube otra foto donde se vea completo; si no cabe en una, puedes subir 2 fotos.`;

// ---------- Validar un comprobante (lo usa el sistema y la liga de pago) ----------
// deno-lint-ignore no-explicit-any
async function procesarComprobante(admin: any, archivos: Archivo[], subidoPor: string | null, ligaId: number | null, montoEsperado = 0): Promise<Record<string, any>> {

  // 1) Leer
  let L: Record<string, unknown>;
  try { L = await leerComprobanteConReintento(archivos); }
  catch (e) { return { estado: "manual", detalle: "No se pudo leer el comprobante: " + String((e as Error).message || e) + ". Revísalo a mano." }; }

  const guardar = async (fila: Record<string, unknown>) => {
    const { data, error } = await admin.from("transferencias").insert([{ subido_por: subidoPor, liga_id: ligaId, lectura: L, ...fila }]).select().single();
    if (error) { console.error("No se pudo guardar la transferencia:", error.message, JSON.stringify(fila).slice(0, 300)); return { error: "No se pudo guardar: " + error.message }; }
    return data as Record<string, any>;
  };

  if (L.es_comprobante === false) { console.error("La IA dice que no es comprobante:", JSON.stringify(L).slice(0, 400)); return { estado: "manual", detalle: "Eso no parece un comprobante de transferencia." }; }
  const clave = String(L.clave_rastreo || "").replace(/\s+/g, "");
  const fecha = String(L.fecha || "");
  // Si la IA no leyó el monto, se usa el esperado: Banxico solo la encuentra si el monto coincide, así que no se puede colar uno falso
  const montoSupuesto = !aNumero(L.monto) && montoEsperado > 0;
  const monto = aNumero(L.monto) || (montoSupuesto ? montoEsperado : 0);
  const base = { clave_rastreo: clave || null, fecha: /^\d{4}-\d{2}-\d{2}$/.test(fecha) ? fecha : null, monto: monto || null,
    banco_emisor_nombre: L.banco_origen || null, ordenante: L.nombre_ordenante || null, concepto: L.concepto || null };

  // ¿Es a alguna de las cuentas del negocio? (si no se ven los últimos dígitos, se prueban todas)
  const ult = String(L.cuenta_destino_ultimos || "").replace(/\D/g, "");
  const bancoDestino = L.banco_destino ? await claveBanco(String(L.banco_destino), String(L.fecha || "")) : "";
  const candidatas = conBanco(ult.length >= 3 ? CUENTAS.filter((c) => c.endsWith(ult.slice(-4))) : CUENTAS, bancoDestino);
  if (!candidatas.length) {
    return guardar({ ...base, estado: "otra_cuenta", detalle: `Este comprobante es a otra cuenta (termina en ${ult.slice(-4)}), no a las del negocio.` });
  }

  // ¿Ya se usó este comprobante?
  if (clave) {
    const { data: previa } = await admin.from("transferencias").select("*").eq("clave_rastreo", clave).neq("estado", "otra_cuenta").limit(1);
    if (previa && previa.length) {
      const t = previa[0];
      // Ya está ligado a un pedido o venta: es un comprobante repetido
      if (t.pedido_id || t.venta_id) return { ...t, duplicada: true, detalle: "Este comprobante ya se usó en otro pago." };
      // Ya lo usó otra liga de cobro (ej. en caja, antes de que se guardara la venta)
      if (t.liga_id && t.liga_id !== ligaId) {
        const { data: otra } = await admin.from("pago_ligas").select("transferencia_id").eq("id", t.liga_id).maybeSingle();
        if (otra && otra.transferencia_id === t.id) return { ...t, duplicada: true, detalle: "Este comprobante ya se usó en otro pago." };
      }
      // Ya confirmado por Banxico pero sin pago guardado (ej. se reintentó): se usa ese mismo.
      // Si antes falló (no se leyó bien, no apareció, etc.) se vuelve a leer desde cero.
      if (t.estado === "liquidada") return t;
    }
  }

  let emisor = await claveBanco(String(L.banco_origen || ""), base.fecha || "");
  if (!emisor && clave) emisor = emisorPorClave(clave);
  // Del mismo banco que la cuenta destino no pasa por Banxico (SPEI): se revisa a mano
  const porSpei = candidatas.filter((c) => !emisor || receptorDe(c) !== emisor);
  if (emisor && !porSpei.length) return guardar({ ...base, banco_emisor: emisor, cuenta_destino: candidatas.length === 1 ? candidatas[0] : null, estado: "manual",
    detalle: "Es del mismo banco que la cuenta del negocio: no pasa por Banxico. Revísala a mano en la app del banco." });
  // Si no se sabe de qué banco salió, se prueba con los bancos más comunes (Banxico confirma cuál es)
  if (!emisor && clave && base.fecha && monto) {
    const comunes = [...new Set(Object.values(BANCOS))].filter((e) => porSpei.some((c) => receptorDe(c) !== e));
    for (const e of comunes) {
      for (const c of porSpei.filter((x) => receptorDe(x) !== e).slice(0, 2)) {
        try {
          const b = await consultarBanxico({ fecha: base.fecha, clave, emisor: e, monto, cuenta: c });
          if (b.encontrada) return guardar({ ...base, banco_emisor: e, cuenta_destino: c, estado: "liquidada", revisado_at: new Date().toISOString(),
            ordenante: b.ordenante || base.ordenante, banco_emisor_nombre: b.banco || base.banco_emisor_nombre, monto: b.monto, concepto: b.concepto || base.concepto,
            detalle: "Banxico confirma que sí llegó." });
        } catch { /* se sigue con el siguiente */ }
      }
    }
  }
  if (!clave || !base.fecha || !monto || !emisor) {
    const faltan = [!clave && "la clave de rastreo", !base.fecha && "la fecha", !monto && "el monto", !emisor && "el banco desde donde se envió"].filter(Boolean) as string[];
    return conFaltan(await guardar({ ...base, banco_emisor: emisor || null, estado: "manual", detalle: textoFaltan(faltan) }), faltan);
  }

  // 2) Banxico (en cada cuenta posible hasta encontrarla)
  try {
    let b: Awaited<ReturnType<typeof consultarBanxico>> = { encontrada: false };
    let cuenta = porSpei[0];
    for (const c of porSpei) { b = await consultarBanxico({ fecha: base.fecha, clave, emisor, monto, cuenta: c }); if (b.encontrada) { cuenta = c; break; } }
    if (b.encontrada) {
      return guardar({ ...base, banco_emisor: emisor, cuenta_destino: cuenta, estado: "liquidada", revisado_at: new Date().toISOString(),
        ordenante: b.ordenante || base.ordenante, banco_emisor_nombre: b.banco || base.banco_emisor_nombre, monto: b.monto, concepto: b.concepto || base.concepto,
        detalle: "Banxico confirma que sí llegó." });
    }
    if (montoSupuesto) return conFaltan(await guardar({ ...base, monto: null, banco_emisor: emisor, estado: "manual",
      detalle: textoFaltan(["el monto"]) + " (Con el monto esperado, " + fmt(montoEsperado) + ", Banxico no la encontró.)" }), ["el monto"]);
    return guardar({ ...base, banco_emisor: emisor, cuenta_destino: porSpei.length === 1 ? porSpei[0] : null, estado: "no_encontrada", revisado_at: new Date().toISOString(),
      detalle: "Banxico todavía no la encuentra. Si se acaba de hacer, espera unos minutos y vuelve a revisar; si no aparece, puede ser falsa." });
  } catch (e) {
    return guardar({ ...base, banco_emisor: emisor, estado: "no_encontrada", detalle: "No se pudo consultar a Banxico en este momento (" + String((e as Error).message || e) + "). Se volverá a revisar." });
  }
}

// ---------- Liga de pago (página pública: el cliente ve su pedido y sube su comprobante) ----------
const n = (v: unknown) => Number(v) || 0;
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
  if (liga.tipo === "venta") {
    const pagada = liga.estado === "pagada";
    return { liga, peds: [], fechaPedido: "", nombreCompleto: "",
      resumen: { tipo: "venta", folio: "Compra en mostrador", cliente: "", productos: Array.isArray(liga.detalle) ? liga.detalle : [],
        total: n(liga.monto), pagado: pagada ? n(liga.monto) : 0, falta: pagada ? 0 : n(liga.monto), exacto: true,
        estado: liga.estado, clabe: CLABE, banco: "Banorte", titular: Deno.env.get("NOMBRE_CUENTA") || "Jose Pablo Felix Grijalva" } };
  }
  const { data: peds } = await admin.from("pedidos")
    .select("id,folio,created_at,nombre_cliente,categoria,tamano_o_sabor,sabor,fecha_entrega,entrega,precio,anticipo,pago_entrega,descuento_entrega,pagos")
    .eq("folio", liga.folio).order("id");
  if (!peds || !peds.length) return null;
  // deno-lint-ignore no-explicit-any
  const total = peds.reduce((a: number, p: any) => a + n(p.precio), 0);
  // deno-lint-ignore no-explicit-any
  const pagado = peds.reduce((a: number, p: any) => a + pagadoDe(p), 0);
  // Día (hora de Culiacán) en que se capturó el pedido: una transferencia anterior no se acepta sola
  // deno-lint-ignore no-explicit-any
  const capturado = peds.map((p: any) => p.created_at).filter(Boolean).sort()[0];
  const fechaPedido = capturado ? new Date(capturado).toLocaleDateString("en-CA", { timeZone: "America/Mazatlan" }) : "";
  return {
    liga, peds, fechaPedido, nombreCompleto: String(peds[0].nombre_cliente || "").trim(),
    resumen: {
      tipo: "pedido",
      folio: "P-" + liga.folio,
      cliente: String(peds[0].nombre_cliente || "").trim().split(/\s+/)[0] || "",
      // deno-lint-ignore no-explicit-any
      productos: peds.map((p: any) => ({ descripcion: descripcion(p), precio: n(p.precio) })),
      fecha_entrega: peds[0].fecha_entrega, entrega: peds[0].entrega,
      total, pagado, falta: Math.max(0, total - pagado),
      clabe: CLABE, banco: "Banorte", titular: Deno.env.get("NOMBRE_CUENTA") || "Jose Pablo Felix Grijalva",
    },
  };
}
const fmt = (v: number) => "$" + v.toLocaleString("es-MX", { maximumFractionDigits: 2 });
// Aviso a quien mandó la liga; los de "revisar" también a la directora
// deno-lint-ignore no-explicit-any
async function avisar(admin: any, para: string | null, aviso: Record<string, unknown>) {
  const destinos = new Set<string>(para ? [para] : []);
  if (aviso.tipo === "revisar" || !para) {
    const { data: dirs } = await admin.from("perfiles").select("user_id").eq("rol", "director");
    // deno-lint-ignore no-explicit-any
    (dirs || []).forEach((d: any) => destinos.add(d.user_id));
  }
  for (const u of destinos) {
    if (aviso.transferencia_id) {
      const { data: ya } = await admin.from("avisos").select("id").eq("transferencia_id", aviso.transferencia_id).eq("para", u).limit(1);
      if (ya && ya.length) continue;
    }
    await admin.from("avisos").insert([{ para: u, ...aviso }]);
  }
}
// ¿El nombre de quien pagó (según Banxico) se parece al del cliente? (al menos una palabra en común)
const palabras = (t: string) => norm(t).split(" ").filter((w) => w.length >= 3);
function mismoNombre(a: string, b: string) { const pa = palabras(a), pb = new Set(palabras(b)); return !pa.length || !pb.size || pa.some((w) => pb.has(w)); }
// deno-lint-ignore no-explicit-any
async function accionLiga(admin: any, body: Record<string, unknown>) {
  const d = await datosLiga(admin, String(body.token || ""));
  if (!d) return { error: "Esta liga ya no es válida. Pídenos una nueva por WhatsApp." };
  if (!d.liga.activa && d.resumen.falta > 0) return { error: "Esta liga ya no es válida. Pídenos una nueva por WhatsApp." };
  if (body.accion === "liga_ver") return d.resumen;
  if (d.resumen.falta <= 0) return { ...d.resumen, resultado: { estado: "ok", texto: "Este pedido ya está pagado. ¡Gracias!" } };
  if (d.liga.intentos >= 15) return { ...d.resumen, resultado: { estado: "mal", texto: "Se alcanzó el límite de intentos con esta liga. Escríbenos por WhatsApp." } };
  const archivos = archivosDe(body);
  if (!archivos.length || archivos.reduce((a, x) => a + x.archivo.length, 0) > 28_000_000) return { ...d.resumen, resultado: { estado: "mal", texto: "Sube la foto o el PDF de tu comprobante (máximo 15 MB)." } };
  await admin.from("pago_ligas").update({ intentos: d.liga.intentos + 1 }).eq("id", d.liga.id);

  const r = await procesarComprobante(admin, archivos, null, d.liga.id, d.liga.tipo === "venta" ? n(d.liga.monto) : 0);
  if (d.liga.tipo === "venta") return { ...d.resumen, ...(await cobroCaja(admin, d, r)) };
  const quien = `${d.resumen.cliente || "Cliente"} · ${d.resumen.folio}`;
  let res: { estado: string; texto: string };
  if (r.error) res = { estado: "mal", texto: "No pudimos revisar tu comprobante en este momento. Intenta de nuevo en unos minutos. (" + r.error + ")" };
  else if (r.duplicada) res = { estado: "mal", texto: "Este comprobante ya se usó en otro pago. Si crees que es un error, escríbenos por WhatsApp." };
  else if (r.estado === "otra_cuenta") res = { estado: "mal", texto: "Este comprobante es a otra cuenta. Revisa que la CLABE sea la que aparece arriba." };
  else if (r.faltan?.length) res = { estado: "mal", texto: textoCliente(r.faltan) };
  else if (r.estado === "liquidada" && n(r.monto) > 0 && r.fecha && d.fechaPedido && String(r.fecha) < d.fechaPedido) {
    // Transferencia de antes de que se capturara el pedido: puede ser un comprobante viejo → la revisa una persona
    await avisar(admin, d.liga.creada_por, { tipo: "revisar", folio: d.liga.folio, transferencia_id: r.id,
      texto: `Ojo, transferencia ANTERIOR al pedido: ${quien} subió una de ${fmt(n(r.monto))} del ${r.fecha}, y el pedido se capturó el ${d.fechaPedido}. Puede ser un comprobante viejo. Pagó: ${r.ordenante || "sin nombre"}.` });
    res = { estado: "revision", texto: "Recibimos tu comprobante. Lo confirmamos en un momento y te avisamos." };
  }
  else if (r.estado === "liquidada" && n(r.monto) > 0) {
    const { error } = await admin.rpc("registrar_pago_folio", { p_folio: d.liga.folio, p_monto: n(r.monto), p_transferencia: r.id });
    if (error) {
      res = /un_solo_uso|ya se us/i.test(error.message) ? { estado: "mal", texto: "Este comprobante ya se usó en otro pago." } : { estado: "mal", texto: "No pudimos registrar tu pago. Escríbenos por WhatsApp." };
    } else {
      const falta = Math.max(0, d.resumen.falta - n(r.monto)), demas = Math.max(0, n(r.monto) - d.resumen.falta);
      const otroNombre = r.ordenante && !mismoNombre(String(r.ordenante), d.nombreCompleto);
      await avisar(admin, d.liga.creada_por, { tipo: "info", folio: d.liga.folio, transferencia_id: r.id,
        texto: `Pago recibido por la liga: ${quien} · ${fmt(n(r.monto))} (Banxico lo confirmó). Pagó: ${r.ordenante || "sin nombre"}${otroNombre ? " (no coincide con el cliente, revisa que sea correcto)" : ""}.`
          + (demas > 0 ? ` Pagó ${fmt(demas)} de más: si se devuelve, solo a la misma cuenta de donde vino.` : falta > 0 ? " Falta " + fmt(falta) + "." : " Ya quedó pagado.") });
      if (falta <= 0) await admin.from("pago_ligas").update({ activa: false }).eq("id", d.liga.id);
      res = { estado: "ok", texto: `¡Gracias! Recibimos tu pago de ${fmt(n(r.monto))}.` + (demas > 0 ? ` Pagaste ${fmt(demas)} de más; te contactamos para regresártelo.` : falta > 0 ? ` Te faltan ${fmt(falta)}.` : " Tu pedido ya está pagado.") };
    }
  } else if (r.estado === "manual") {
    if (r.id) {
      await avisar(admin, d.liga.creada_por, { tipo: "revisar", folio: d.liga.folio, transferencia_id: r.id,
        texto: `Revisa en la app del banco que el dinero esté DISPONIBLE (no retenido): ${quien} subió un comprobante${r.monto ? " de " + fmt(n(r.monto)) : ""}${r.fecha ? " del " + r.fecha : ""}${r.ordenante ? ", pagó " + r.ordenante : ""}.${r.fecha && d.fechaPedido && String(r.fecha) < d.fechaPedido ? " Ojo: es de antes de que se capturara el pedido (" + d.fechaPedido + ")." : ""} ${r.detalle || ""}` });
      res = { estado: "revision", texto: "Recibimos tu comprobante. Lo confirmamos en un momento y te avisamos." };
    } else res = { estado: "mal", texto: "No pudimos leer tu comprobante. Intenta con una foto más clara o el PDF del banco." + (r.detalle ? " (" + r.detalle + ")" : "") };
  } else res = { estado: "espera", texto: "Tu transferencia todavía no aparece en Banxico. Si la acabas de hacer, espera 2 o 3 minutos y vuelve a subir el comprobante." };

  const nuevo = await datosLiga(admin, String(body.token || ""));
  return { ...(nuevo ? nuevo.resumen : { ...d.resumen, falta: 0 }), resultado: res };
}

// Cobro en caja: tiene que ser de HOY y por el monto EXACTO; la caja lo ve solo (sin avisos)
// deno-lint-ignore no-explicit-any
async function cobroCaja(admin: any, d: any, r: Record<string, any>) {
  const hoy = new Date().toLocaleDateString("en-CA", { timeZone: "America/Mazatlan" });
  const monto = n(d.liga.monto);
  const mal = (texto: string) => ({ resultado: { estado: "mal", texto } });
  if (r.error) return mal("No pudimos revisar tu comprobante en este momento. Intenta de nuevo o pide ayuda en caja. (" + r.error + ")");
  if (r.duplicada) return mal("Este comprobante ya se usó en otro pago.");
  if (r.estado === "otra_cuenta") return mal("Este comprobante es a otra cuenta. Revisa que la CLABE sea la que aparece arriba.");
  if (r.faltan?.length) return mal(textoCliente(r.faltan));
  // En fin de semana o día festivo, la "fecha de operación" del SPEI es el siguiente día hábil (ej. sábado → lunes):
  // se acepta de hoy hasta 4 días adelante, pero nunca de días anteriores.
  const tope = new Date(Date.now() + 4 * 864e5).toLocaleDateString("en-CA", { timeZone: "America/Mazatlan" });
  if (r.fecha && (String(r.fecha) < hoy || String(r.fecha) > tope)) return mal("La transferencia no es de hoy. Haz una transferencia nueva por el monto exacto.");
  if (r.monto && Math.abs(n(r.monto) - monto) > 0.009) return mal(`Tu transferencia es por ${fmt(n(r.monto))} y el monto a pagar es ${fmt(monto)}. Tienen que ser iguales; pide ayuda en caja.`);
  if (r.estado === "liquidada") {
    await admin.from("pago_ligas").update({ estado: "pagada", transferencia_id: r.id, activa: false }).eq("id", d.liga.id);
    return { pagado: monto, falta: 0, estado: "pagada", resultado: { estado: "ok", texto: `¡Gracias! Recibimos tu pago de ${fmt(monto)}.` } };
  }
  if (r.estado === "manual" && r.id) {
    await admin.from("pago_ligas").update({ estado: "revisar", transferencia_id: r.id }).eq("id", d.liga.id);
    return { resultado: { estado: "revision", texto: "Recibimos tu comprobante. En caja lo confirman en un momento." } };
  }
  if (r.estado === "manual") return mal("No pudimos leer tu comprobante. Intenta con una foto más clara o el PDF del banco." + (r.detalle ? " (" + r.detalle + ")" : ""));
  return { resultado: { estado: "espera", texto: "Tu transferencia todavía no aparece en Banxico. Espera 1 o 2 minutos y vuelve a subir el comprobante." } };
}

// ---------- Servidor ----------
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  if (CLABE.length !== 18) return json({ error: "Falta el secret CLABE_DEPOSITOS en Supabase." }, 500);

  let body: Record<string, unknown> = {};
  try { body = await req.json(); } catch { return json({ error: "Solicitud vacía." }, 400); }

  // ---- Liga de pago: la usa el cliente sin cuenta; solo sirve con un token válido de su pedido
  if (body.accion === "liga_ver" || body.accion === "liga_pagar") {
    try { return json(await accionLiga(admin, body)); }
    catch (e) { return json({ error: "No se pudo cargar: " + String((e as Error).message || e) }, 500); }
  }

  // Solo directora y colaborador
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  const { data: u } = await admin.auth.getUser(token);
  if (!u?.user) return json({ error: "Inicia sesión otra vez." }, 401);
  const { data: perfil } = await admin.from("perfiles").select("rol").eq("user_id", u.user.id).maybeSingle();
  if (!perfil || !["director", "colaborador"].includes(perfil.rol)) return json({ error: "Sin permiso." }, 403);
  // ---- Leer un ticket de compra (solo directora): regresa lo leído; el sistema lo guarda después de revisarlo
  if (body.accion === "ticket") {
    if (perfil.rol !== "director") return json({ error: "Sin permiso." }, 403);
    const lista = Array.isArray(body.archivos) ? body.archivos as { archivo: string; tipo: string }[] : [{ archivo: String(body.archivo || ""), tipo: String(body.tipo || "image/jpeg") }];
    const archivos = lista.filter((a) => a && a.archivo).slice(0, 5).map((a) => ({ archivo: String(a.archivo), tipo: String(a.tipo || "image/jpeg") }));
    if (!archivos.length) return json({ error: "Falta la foto del ticket." }, 400);
    try {
      const ins = Array.isArray(body.insumos) ? (body.insumos as { id: number; nombre: string; unidad: string }[]).slice(0, 400) : [];
      const tie = Array.isArray(body.tiendas) ? (body.tiendas as string[]).slice(0, 50) : [];
      return json({ lectura: await leerTicket(archivos, ins, tie) });
    } catch (e) { return json({ error: String((e as Error).message || e) }); }
  }

  // ---- Volver a revisar (botón "Revisar transferencias"): sin IA, solo Banxico
  if (body.accion === "revisar") {
    const desde = new Date(Date.now() - 60 * 864e5).toISOString().slice(0, 10);
    const { data: filas } = await admin.from("transferencias").select("*")
      .in("estado", ["no_encontrada", "liquidada"]).gte("fecha", desde).order("fecha").limit(150);
    const cambios: unknown[] = [];
    for (const t of filas || []) {
      if (!t.clave_rastreo || !t.banco_emisor || !t.monto) continue;
      try {
        const cuentas = t.cuenta_destino ? [t.cuenta_destino] : t.estado === "liquidada" ? [CLABE] : conBanco(CUENTAS).filter((c) => receptorDe(c) !== t.banco_emisor);
        let b: Awaited<ReturnType<typeof consultarBanxico>> = { encontrada: false };
        for (const c of cuentas) { b = await consultarBanxico({ fecha: t.fecha, clave: t.clave_rastreo, emisor: t.banco_emisor, monto: Number(t.monto), cuenta: c }); if (b.encontrada) { if (!t.cuenta_destino) t.cuenta_destino_nueva = c; break; } }
        const nuevo = b.encontrada ? "liquidada" : "no_encontrada";
        const upd: Record<string, unknown> = { revisado_at: new Date().toISOString() };
        if (t.cuenta_destino_nueva) upd.cuenta_destino = t.cuenta_destino_nueva;
        if (nuevo !== t.estado) {
          upd.estado = nuevo;
          upd.detalle = nuevo === "liquidada" ? "Banxico ya la confirma: sí llegó." : "Antes aparecía y ahora Banxico ya no la encuentra. Revísala en el banco.";
          if (b.encontrada && b.ordenante) upd.ordenante = b.ordenante;
          cambios.push({ id: t.id, antes: t.estado, ahora: nuevo, monto: t.monto, ordenante: t.ordenante, pedido_id: t.pedido_id, venta_id: t.venta_id });
        }
        await admin.from("transferencias").update(upd).eq("id", t.id);
      } catch { /* si Banxico falla, se intenta la próxima vez */ }
      await new Promise((r) => setTimeout(r, 400));   // sin saturar a Banxico
    }
    return json({ revisadas: (filas || []).length, cambios });
  }

  // ---- Reintentar una (ej. Banxico aún no la tenía hace un minuto)
  if (body.accion === "reintentar") {
    const { data: t } = await admin.from("transferencias").select("*").eq("id", Number(body.id)).maybeSingle();
    if (!t) return json({ error: "No se encontró." }, 404);
    return json(await revisarUna(admin, t));
  }

  if (body.accion !== "validar") return json({ error: "Acción no válida." }, 400);
  const archivos = archivosDe(body);
  if (!archivos.length) return json({ error: "Falta el comprobante." }, 400);
  const r = await procesarComprobante(admin, archivos, u.user.id, null, aNumero(body.monto_esperado));
  return json(r, r.error ? 500 : 200);
});

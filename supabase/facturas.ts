// =====================================================================================
// Edge Function "facturas" — Connie Repostería Fina
// -------------------------------------------------------------------------------------
// Acciones (body.accion):
//   leer_constancia { archivos:[{archivo,tipo}] (máx. 4) }   cliente con sesión: la IA lee su constancia de
//                   situación fiscal y regresa los campos para que el cliente los confirme. El archivo se guarda
//                   en la carpeta privada "facturas" (constancias/<cliente>/<fecha>-N.ext).
//   enviar          { id }                                     directora o contador: manda al cliente la factura
//                   (PDF + XML que subió el contador) por correo desde el Gmail del negocio y la marca "enviada".
//
// Secrets en Supabase:
//   ANTHROPIC_API_KEY    llave de la IA (la misma de las transferencias)
//   GMAIL_USUARIO        opcional: correo que manda (por defecto conniefinareposteria@gmail.com)
//   GMAIL_APP_PASSWORD   contraseña de aplicación de Google para ese correo (16 letras)
// =====================================================================================
import { createClient } from "npm:@supabase/supabase-js@2";
import nodemailer from "npm:nodemailer@6.9.16";

const MODELO = "claude-haiku-5-5";
const MODELO_RESPALDO = "claude-sonnet-5-5";
const CORREO = () => Deno.env.get("GMAIL_USUARIO") || "conniefinareposteria@gmail.com";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (d: unknown, status = 200) =>
  new Response(JSON.stringify(d), { status, headers: { ...CORS, "Content-Type": "application/json" } });
// deno-lint-ignore no-explicit-any
type Fila = Record<string, any>;

// ---------------------------------- IA ----------------------------------
type Archivo = { archivo: string; tipo: string };
const bloquesDe = (archivos: Archivo[]) => archivos.map(({ archivo, tipo }) => /pdf/i.test(tipo)
  ? { type: "document", source: { type: "base64", media_type: "application/pdf", data: archivo } }
  : { type: "image", source: { type: "base64", media_type: tipo || "image/jpeg", data: archivo } });
function jsonDeTexto(texto: string): Fila {
  const m = texto.match(/\{[\s\S]*\}/);
  if (!m) throw new Error("respuesta sin datos");
  try { return JSON.parse(m[0]); } catch { return JSON.parse(m[0].replace(/,\s*([}\]])/g, "$1")); }
}
async function preguntarIA(archivos: Archivo[], pide: string): Promise<Fila> {
  const errores: string[] = [];
  for (const modelo of [MODELO, MODELO_RESPALDO]) {
    try {
      const r = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "x-api-key": Deno.env.get("ANTHROPIC_API_KEY") || "", "anthropic-version": "2023-06-01", "content-type": "application/json" },
        body: JSON.stringify({ model: modelo, max_tokens: 700, messages: [{ role: "user", content: [...bloquesDe(archivos), { type: "text", text: pide }] }] }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d?.error?.message || "error " + r.status);
      return jsonDeTexto((d.content || []).map((c: { text?: string }) => c.text || "").join(""));
    } catch (e) { errores.push(String((e as Error).message || e)); }
  }
  throw new Error("No se pudo leer el documento (" + errores.join(" / ") + ")");
}

const REGIMENES: Record<string, string> = { "601": "General de Ley Personas Morales", "603": "Personas Morales con Fines no Lucrativos",
  "605": "Sueldos y Salarios e Ingresos Asimilados a Salarios", "606": "Arrendamiento", "607": "Régimen de Enajenación o Adquisición de Bienes",
  "608": "Demás ingresos", "610": "Residentes en el Extranjero sin Establecimiento Permanente en México", "611": "Ingresos por Dividendos (socios y accionistas)",
  "612": "Personas Físicas con Actividades Empresariales y Profesionales", "614": "Ingresos por intereses", "615": "Régimen de los ingresos por obtención de premios",
  "616": "Sin obligaciones fiscales", "620": "Sociedades Cooperativas de Producción que optan por diferir sus ingresos", "621": "Incorporación Fiscal",
  "622": "Actividades Agrícolas, Ganaderas, Silvícolas y Pesqueras", "623": "Opcional para Grupos de Sociedades", "624": "Coordinados",
  "625": "Régimen de las Actividades Empresariales con ingresos a través de Plataformas Tecnológicas", "626": "Régimen Simplificado de Confianza" };

const PIDE_CONSTANCIA = `Es (o debería ser) una Constancia de Situación Fiscal del SAT de México. Responde SOLO un JSON (sin texto extra):
{"es_constancia": true/false,
 "legible": true/false (false si está borrosa o cortada y no se pueden leer bien los datos),
 "tipo": "fisica" o "moral",
 "rfc": "RFC exactamente como aparece, sin espacios",
 "nombre": "Persona física: Nombre(s) + Primer Apellido + Segundo Apellido, en MAYÚSCULAS y en ese orden. Persona moral: la Denominación/Razón Social SIN el régimen de capital (sin 'S.A. DE C.V.', 'S. DE R.L.', 'S.C.', etc.)",
 "cp": "Código Postal del domicilio fiscal (5 dígitos)",
 "regimenes": ["claves de 3 dígitos de TODOS los regímenes que aparecen en la sección 'Regímenes', usando esta lista: ${Object.entries(REGIMENES).map(([k, v]) => k + " " + v).join("; ")}"],
 "fecha_emision": "AAAA-MM-DD, la fecha en que se emitió la constancia, si aparece"}
Si un dato no se ve, pon null. No inventes nada.`;

async function leerConstancia(admin: Fila, userId: string, body: Fila) {
  const { data: cli } = await admin.from("clientes").select("id").eq("user_id", userId).maybeSingle();
  if (!cli) return { error: "No encontramos tu cuenta." };
  const lista = (Array.isArray(body.archivos) ? body.archivos : []).filter((a: Archivo) => a && a.archivo).slice(0, 4)
    .map((a: Archivo) => ({ archivo: String(a.archivo), tipo: String(a.tipo || "image/jpeg") }));
  if (!lista.length) return { error: "Falta la foto o el PDF de tu constancia." };
  if (lista.some((a: Archivo) => a.archivo.length > 11_000_000)) return { error: "El archivo es muy pesado. Prueba con una foto más ligera o el PDF." };
  if (lista.some((a: Archivo) => !/^(image\/(jpeg|png|webp|gif)|application\/pdf)$/i.test(a.tipo))) return { error: "Sube una foto (JPG o PNG) o el PDF de tu constancia." };

  // 1) Guardar el archivo (siempre, para tenerlo en nuestros archivos)
  const sello = new Date().toISOString().replace(/[-:.TZ]/g, "").slice(0, 14);
  const base = `constancias/${cli.id}/${sello}`;
  for (let i = 0; i < lista.length; i++) {
    const a = lista[i];
    const ext = /pdf/i.test(a.tipo) ? "pdf" : (a.tipo.split("/")[1] || "jpg").replace("jpeg", "jpg");
    const bytes = Uint8Array.from(atob(a.archivo), (c) => c.charCodeAt(0));
    const { error } = await admin.storage.from("facturas").upload(`${base}-${i + 1}.${ext}`, bytes, { contentType: a.tipo, upsert: true });
    if (error) return { error: "No se pudo guardar el archivo: " + error.message };
  }
  // 2) Leer con IA
  let d: Fila;
  try { d = await preguntarIA(lista, PIDE_CONSTANCIA); }
  catch (e) { return { constancia: base, error: String((e as Error).message || e) + ". Puedes llenar los datos a mano." }; }
  if (d.es_constancia === false) return { constancia: null, error: "Eso no parece una Constancia de Situación Fiscal. Revisa el archivo o llena los datos a mano." };
  const rfc = String(d.rfc || "").toUpperCase().replace(/[^A-ZÑ&0-9]/g, "");
  const cp = String(d.cp || "").replace(/\D/g, "").slice(0, 5);
  const regs = (Array.isArray(d.regimenes) ? d.regimenes : []).map((r: unknown) => String(r).replace(/\D/g, "")).filter((r: string) => REGIMENES[r]);
  const datos = {
    rfc: /^[A-ZÑ&]{3,4}[0-9]{6}[A-Z0-9]{3}$/.test(rfc) ? rfc : (rfc || null),
    razon_social: d.nombre ? String(d.nombre).toUpperCase().replace(/\s+/g, " ").trim() : null,
    cp: cp.length === 5 ? cp : null,
    regimen: regs[0] || null,
    regimenes: regs,
    tipo: d.tipo === "moral" ? "moral" : "fisica",
    fecha_emision: d.fecha_emision || null,
  };
  const faltan = [!datos.rfc && "RFC", !datos.razon_social && "nombre o razón social", !datos.cp && "código postal", !datos.regimen && "régimen"].filter(Boolean);
  return { constancia: base, datos, legible: d.legible !== false, faltan };
}

// ---------------------------------- Correo ----------------------------------
const pesos = (n: unknown) => "$" + Number(n || 0).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const folioDe = (c: Fila) => (c.tipo === "pedido" ? "Pedido P-" : "Compra L-") + c.folio;
const fechaDe = (f: string) => f ? new Date(f.length === 10 ? f + "T12:00:00" : f).toLocaleDateString("es-MX", { day: "numeric", month: "long", year: "numeric", timeZone: "America/Mazatlan" }) : "";

function correoHtml(s: Fila, nombre: string) {
  const filas = (s.conceptos || []).map((c: Fila) => `<tr><td style="padding:10px 0;border-bottom:1px solid #EDE6DA;">
      <div style="font-weight:700;color:#3D3A2F;">${esc(folioDe(c))}</div>
      <div style="font-size:13px;color:#7A7366;">${esc(c.descripcion || "")} · ${esc(fechaDe(c.fecha))}</div></td>
      <td style="padding:10px 0;border-bottom:1px solid #EDE6DA;text-align:right;font-weight:700;color:#3D3A2F;white-space:nowrap;">${pesos(c.monto)}</td></tr>`).join("");
  return `<!doctype html><html><body style="margin:0;background:#F6F1EA;font-family:Helvetica,Arial,sans-serif;">
  <div style="max-width:560px;margin:0 auto;padding:28px 18px;">
    <div style="text-align:center;margin-bottom:18px;">
      <div style="font-family:Georgia,'Times New Roman',serif;font-style:italic;font-size:34px;color:#C98A2B;">Connie</div>
      <div style="font-size:11px;letter-spacing:4px;color:#7A7366;">REPOSTERÍA FINA</div></div>
    <div style="background:#FFFDF8;border:1px solid #EDE6DA;border-radius:16px;padding:24px;">
      <p style="font-size:17px;color:#3D3A2F;margin:0 0 10px;">Hola ${esc(nombre)},</p>
      <p style="font-size:15px;color:#3D3A2F;line-height:1.5;margin:0 0 16px;">Gracias por tu compra. Te mandamos la factura que nos pediste; va adjunta en PDF y XML.</p>
      <table style="width:100%;border-collapse:collapse;font-size:15px;">${filas}
        <tr><td style="padding:12px 0 0;font-weight:700;color:#3D3A2F;">Total</td><td style="padding:12px 0 0;text-align:right;font-weight:800;font-size:18px;color:#3D3A2F;">${pesos(s.total)}</td></tr></table>
      <div style="margin-top:16px;padding:12px;border-radius:10px;background:#F6F1EA;font-size:13px;color:#5A5447;line-height:1.5;">
        <b>${esc((s.datos || {}).razon_social || "")}</b> · RFC ${esc((s.datos || {}).rfc || "")}${s.uuid_fiscal ? `<br>Folio fiscal: ${esc(s.uuid_fiscal)}` : ""}</div>
      <p style="font-size:13px;color:#7A7366;line-height:1.5;margin:16px 0 0;">¿Algún dato salió mal? Responde a este correo y lo corregimos.</p>
    </div>
    <p style="text-align:center;font-size:12px;color:#9A9385;margin-top:16px;">Connie Repostería Fina · Culiacán, Sinaloa</p>
  </div></body></html>`;
}

async function enviar(admin: Fila, id: number) {
  const pass = (Deno.env.get("GMAIL_APP_PASSWORD") || "").replace(/\s/g, "");
  if (!pass) return { error: "Falta configurar el correo del negocio (contraseña de aplicación de Gmail en Supabase). Avísale a la directora." };
  const { data: s } = await admin.from("facturas_solicitudes").select("*").eq("id", id).maybeSingle();
  if (!s) return { error: "No se encontró la solicitud." };
  if (s.estado === "cancelada") return { error: "Esa solicitud está cancelada." };
  const arch = s.archivos || {};
  if (!arch.pdf && !arch.xml) return { error: "Primero sube el PDF y el XML de la factura." };
  const para = String((s.datos || {}).correo || "").trim();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(para)) return { error: "El cliente no tiene un correo válido." };

  const adjuntos: Fila[] = [];
  const nombreBase = `Factura ${String((s.datos || {}).rfc || "")} ${s.uuid_fiscal ? String(s.uuid_fiscal).slice(0, 8) : "#" + s.id}`.trim();
  for (const [k, ruta] of [["pdf", arch.pdf], ["xml", arch.xml]] as [string, string][]) {
    if (!ruta) continue;
    const { data, error } = await admin.storage.from("facturas").download(ruta);
    if (error || !data) return { error: `No se pudo abrir el ${k.toUpperCase()}: ${error?.message || "vacío"}` };
    adjuntos.push({ filename: `${nombreBase}.${k}`, content: new Uint8Array(await data.arrayBuffer()), contentType: k === "pdf" ? "application/pdf" : "application/xml" });
  }
  const nombre = String((s.datos || {}).cliente || (s.datos || {}).razon_social || "").trim().split(/\s+/)[0] || "";
  const nombreBonito = nombre ? nombre.charAt(0).toUpperCase() + nombre.slice(1).toLowerCase() : "";
  const folios = (s.conceptos || []).map((c: Fila) => (c.tipo === "pedido" ? "P-" : "L-") + c.folio).join(", ");
  try {
    const t = nodemailer.createTransport({ host: "smtp.gmail.com", port: 465, secure: true, auth: { user: CORREO(), pass } });
    const info = await t.sendMail({
      from: `"Connie Repostería Fina" <${CORREO()}>`, to: para, replyTo: CORREO(),
      subject: `Tu factura de Connie Repostería · ${folios} · ${pesos(s.total)}`,
      text: `Hola ${nombreBonito},\n\nGracias por tu compra. Te mandamos la factura de ${folios} por ${pesos(s.total)}. Va adjunta en PDF y XML.\n\n¿Algún dato salió mal? Responde a este correo.\n\nConnie Repostería Fina`,
      html: correoHtml(s, nombreBonito), attachments: adjuntos,
    });
    await admin.from("facturas_solicitudes").update({ estado: "enviada", enviada_at: new Date().toISOString(), enviada_a: para, envio_error: null,
      nota: s.nota }).eq("id", id);
    return { ok: true, para, mensaje: info.messageId || null };
  } catch (e) {
    const m = String((e as Error).message || e);
    await admin.from("facturas_solicitudes").update({ envio_error: m.slice(0, 300) }).eq("id", id);
    return { error: /Invalid login|Username and Password|535/i.test(m)
      ? "Gmail no aceptó la contraseña de aplicación. Revisa que esté bien guardada en Supabase."
      : "No se pudo mandar el correo: " + m };
  }
}

// ---------------------------------- Servidor ----------------------------------
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  let body: Fila = {};
  try { body = await req.json(); } catch { return json({ error: "Solicitud vacía." }, 400); }
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  const { data: u } = await admin.auth.getUser(token);
  if (!u?.user) return json({ error: "Inicia sesión otra vez." }, 401);
  try {
    if (body.accion === "leer_constancia") return json(await leerConstancia(admin, u.user.id, body));
    if (body.accion === "enviar") {
      const { data: perfil } = await admin.from("perfiles").select("rol").eq("user_id", u.user.id).maybeSingle();
      if (!perfil || !["director", "contador"].includes(perfil.rol)) return json({ error: "Sin permiso." }, 403);
      return json(await enviar(admin, Number(body.id)));
    }
    return json({ error: "Acción no válida." }, 400);
  } catch (e) {
    console.error(e);
    return json({ error: "No se pudo: " + String((e as Error).message || e) }, 500);
  }
});

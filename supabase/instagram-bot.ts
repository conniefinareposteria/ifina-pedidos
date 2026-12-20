// =====================================================================================
// Edge Function "instagram-bot" — Asistente de Instagram de Connie Repostería Fina
// -------------------------------------------------------------------------------------
// 1. Meta (app "Connie asistente") manda aquí cada mensaje directo de Instagram (webhook).
// 2. Se guarda el mensaje (asistente_chats / asistente_mensajes).
// 3. Si el asistente está prendido y el chat no lo atiende una persona, Claude contesta con los datos del sistema
//    (catálogo y precios, lo que hay hoy en el local, si la agenda está cerrada, instrucciones del dueño).
// 4. Lo particular (decorados, eventos, quejas, fotos de referencia…) NO lo contesta: avisa a la directora.
// 5. Si el dueño contesta él mismo desde Instagram, el bot se calla 12 horas en ese chat.
// Secretos (Supabase → Edge Functions → Secrets): ANTHROPIC_API_KEY (ya existe), IG_ACCESS_TOKEN, IG_APP_SECRET, IG_VERIFY_TOKEN.
// verify_jwt = false (Meta no manda sesión de Supabase; se valida con la firma X-Hub-Signature-256).
// =====================================================================================
import { createClient } from "npm:@supabase/supabase-js@2";

const MODELO = "claude-haiku-5-5";
const MODELO_RESPALDO = "claude-sonnet-5-5";
const GRAPH = "https://graph.instagram.com/v25.0";
const HORAS_HUMANO = 12;
const WHATSAPP = "667 139 0756";
const PAGINA = "conniereposteria.com";
const DIRECCION = "Av. Teniente Juan de la Barrera Nte. 1141, Col. Chapultepec, Culiacán";
const HORARIO = "Martes a sábado de 11:00 am a 6:30 pm, domingo de 12:00 a 4:00 pm, lunes cerrado";
const HORARIO_LOCAL: Record<number, [number, number]> = { 0: [12, 16], 2: [11, 18.5], 3: [11, 18.5], 4: [11, 18.5], 5: [11, 18.5], 6: [11, 18.5] };

type Fila = Record<string, any>;
const admin = () => createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const ahoraMx = () => {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/Mazatlan", weekday: "short", hour: "numeric", minute: "numeric", hour12: false, year: "numeric", month: "2-digit", day: "2-digit" })
    .formatToParts(new Date()).map((x) => [x.type, x.value]));
  const dia = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(p.weekday);
  return { dia, hora: Number(p.hour) % 24 + Number(p.minute) / 60, fecha: `${p.year}-${p.month}-${p.day}` };
};
const bonito = (s: string) => String(s || "").replace(/^cc_/, "cheesecake ").replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
const pesos = (v: unknown) => "$" + Number(v || 0).toLocaleString("es-MX");

// ---------- Firma de Meta ----------
async function firmaValida(req: Request, cuerpo: string): Promise<boolean> {
  const secreto = Deno.env.get("IG_APP_SECRET") || "";
  const firma = req.headers.get("x-hub-signature-256") || "";
  if (!secreto || !firma.startsWith("sha256=")) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secreto), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(cuerpo)));
  const hex = [...mac].map((b) => b.toString(16).padStart(2, "0")).join("");
  const esperado = "sha256=" + hex;
  if (esperado.length !== firma.length) return false;
  let dif = 0; for (let i = 0; i < esperado.length; i++) dif |= esperado.charCodeAt(i) ^ firma.charCodeAt(i);
  return dif === 0;
}

// ---------- Instagram ----------
async function enviarInstagram(igId: string, texto: string): Promise<string | null> {
  // Instagram acepta hasta 1000 bytes por mensaje
  let t = texto.trim(); while (new TextEncoder().encode(t).length > 990) t = t.slice(0, -10).trim() + "…";
  const r = await fetch(`${GRAPH}/me/messages`, {
    method: "POST",
    headers: { "Authorization": "Bearer " + (Deno.env.get("IG_ACCESS_TOKEN") || ""), "Content-Type": "application/json" },
    body: JSON.stringify({ recipient: { id: igId }, message: { text: t } }),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) { console.error("Instagram no aceptó el mensaje:", JSON.stringify(d).slice(0, 300)); return null; }
  return d.message_id || null;
}
async function perfilInstagram(igId: string): Promise<{ usuario: string | null; nombre: string | null }> {
  try {
    const r = await fetch(`${GRAPH}/${igId}?fields=name,username`, { headers: { "Authorization": "Bearer " + (Deno.env.get("IG_ACCESS_TOKEN") || "") } });
    const d = await r.json();
    return { usuario: d.username || null, nombre: d.name || null };
  } catch { return { usuario: null, nombre: null }; }
}

// ---------- Datos del sistema para el bot ----------
async function contexto(db: any, cfg: Fila): Promise<string> {
  const [tam, sab, cupS, ind, pan, ocu, exi] = await Promise.all([
    db.from("tamanos_pastel").select("tamano,precio,personas").order("precio"),
    db.from("sabores_pasteles").select("nombre,descripcion,pan,relleno,betun,incluye_corona,extra_tamano"),
    db.from("sabores_cupcakes").select("nombre,descripcion"),
    db.from("individuales").select("nombre,precio,descripcion"),
    db.from("panques").select("nombre,precio,descripcion"),
    db.from("productos_ocultos").select("tabla,producto"),
    db.from("existencias_local").select("datos,updated_at").eq("id", 1).maybeSingle(),
  ]);
  const oculto = new Set((ocu.data || []).map((o: Fila) => o.tabla + "|" + o.producto));
  const visible = (tabla: string, n: string) => !oculto.has(tabla + "|" + n);
  const tams = (tam.data || []).filter((t: Fila) => Number(t.precio) > 1);
  const pasteles = tams.filter((t: Fila) => !/^cheesecake/.test(t.tamano));
  const cheese = tams.filter((t: Fila) => /^cheesecake/.test(t.tamano));
  const sabores = (sab.data || []).filter((s: Fila) => visible("sabores_pasteles", s.nombre));
  const cupcake = (ind.data || []).find((i: Fila) => i.nombre === "cupcake");
  const l: string[] = [];
  l.push("TAMAÑOS Y PRECIOS DE PASTEL (precio base; algunos sabores cuestan más, se indica):");
  pasteles.forEach((t: Fila) => l.push(`- ${bonito(t.tamano)}: ${pesos(t.precio)}${t.personas ? ` (aprox. ${t.personas} personas)` : ""}`));
  l.push("SABORES DE PASTEL:");
  sabores.filter((s: Fila) => !s.nombre.startsWith("cc_")).forEach((s: Fila) => l.push(`- ${bonito(s.nombre)}: ${[s.descripcion, s.pan && "pan " + s.pan, s.relleno && "relleno " + s.relleno, s.betun && "cubierta " + s.betun].filter(Boolean).join("; ")}${s.incluye_corona ? " (incluye corona)" : ""}`));
  if (cheese.length) {
    l.push("CHEESECAKES (tamaños): " + cheese.map((t: Fila) => `${t.tamano === "cheesecake" ? "chico" : "mini"} ${pesos(t.precio)}${t.personas ? ` (${t.personas} personas)` : ""}`).join(", "));
    l.push("SABORES DE CHEESECAKE:");
    sabores.filter((s: Fila) => s.nombre.startsWith("cc_")).forEach((s: Fila) => {
      const extra = s.extra_tamano ? " (cuesta más: " + Object.entries(s.extra_tamano).map(([t, v]) => `${t === "cheesecake" ? "chico" : "mini"} +${pesos(v)}`).join(", ") + ")" : "";
      l.push(`- ${bonito(s.nombre).replace(/^Cheesecake /i, "")}: ${[s.descripcion, s.betun].filter(Boolean).join("; ")}${extra}`);
    });
  }
  if (cupcake) l.push(`CUPCAKES: ${pesos(cupcake.precio)} cada uno. Sabores: ${(cupS.data || []).filter((s: Fila) => visible("sabores_cupcakes", s.nombre)).map((s: Fila) => bonito(s.nombre)).join(", ")}.`);
  const indiv = (ind.data || []).filter((i: Fila) => i.nombre !== "cupcake" && Number(i.precio) > 1 && visible("individuales", i.nombre));
  if (indiv.length) l.push("CUCHAREABLES E INDIVIDUALES: " + indiv.map((i: Fila) => `${bonito(i.nombre)} ${pesos(i.precio)}`).join(", ") + ".");
  const panq = (pan.data || []).filter((p: Fila) => Number(p.precio) > 1 && visible("panques", p.nombre));
  if (panq.length) l.push("PANQUÉS: " + panq.map((p: Fila) => `${bonito(p.nombre)} ${pesos(p.precio)}`).join(", ") + ".");
  // Lo que hay hoy en el local (solo en horario y si es de hoy)
  const a = ahoraMx(), h = HORARIO_LOCAL[a.dia];
  const abierto = !!h && a.hora >= h[0] && a.hora < h[1];
  const d = exi.data?.datos;
  if (abierto && d && d.fecha === a.fecha && d.cats) {
    const partes = Object.entries(d.cats).map(([cat, lista]: [string, any]) => (lista || []).filter((x: Fila) => x.c > 0).length
      ? `${cat}: ${(lista as Fila[]).filter((x) => x.c > 0).map((x) => `${x.n} (${x.c})`).join(", ")}` : `${cat}: no queda`);
    l.push("LO QUE HAY AHORITA EN EL LOCAL (para comprar sin pedido; puede cambiar): " + partes.join(" | "));
  } else {
    l.push(abierto ? "Lo que hay hoy en el local: no hay dato actualizado; que vengan o pregunten por WhatsApp." : "El local está cerrado en este momento.");
  }
  l.push(cfg.pedidos_cerrados
    ? "AGENDA DE PEDIDOS: CERRADA por ahora. No se están tomando pedidos nuevos; solo hay lo que esté en el local."
    : `AGENDA DE PEDIDOS: abierta. Se agenda en ${PAGINA} (eligen pastel, tamaño y fecha). Pedidos con al menos 2 días de anticipación.`);
  if (String(cfg.instrucciones || "").trim()) l.push("INSTRUCCIONES DEL DUEÑO (tienen prioridad): " + cfg.instrucciones.trim());
  return l.join("\n");
}

function sistemaPrompt(datos: string): string {
  const a = ahoraMx();
  return `Eres el asistente de mensajes de Instagram de Connie Repostería Fina, repostería en Culiacán, Sinaloa.
Hoy es ${a.fecha} (hora de Culiacán ${Math.floor(a.hora)}:${String(Math.round((a.hora % 1) * 60)).padStart(2, "0")}).
Datos fijos: página para agendar ${PAGINA}; WhatsApp de pedidos y cotizaciones ${WHATSAPP}; dirección ${DIRECCION}; horario ${HORARIO}.

DATOS DEL SISTEMA (úsalos tal cual, NO inventes precios, sabores ni existencias):
${datos}

CÓMO CONTESTAR:
- Español de México, cálido y breve (2 a 4 renglones). Trata de "tú". Máximo un emoji.
- Contesta solo lo básico: precios del catálogo, sabores, tamaños, horario, dirección, cómo agendar (${PAGINA}), qué hay hoy en el local.
- Si algo no está en los datos, no lo inventes: di que lo confirma una persona.
- Para agendar, manda a ${PAGINA}. Si la agenda está cerrada, dilo amablemente y ofrece lo que haya en el local.
- NO contestes tú (pásalo a una persona, "escalar": true) si es: pastel decorado o personalizado, cotización especial, evento o pedido grande, foto de referencia, queja o problema con un pedido, pagos o transferencias, cambios o cancelaciones de un pedido, facturas, o cualquier cosa delicada o que no sepas.
  En ese caso responde algo como "¡Gracias! En un momento te atiende una persona del equipo por aquí" y, si sirve, menciona el WhatsApp ${WHATSAPP}.
- Nunca prometas fechas, disponibilidad de pedidos ni descuentos.

Responde SOLO un JSON: {"respuesta": "texto para el cliente", "escalar": true/false, "motivo": "si escalar, en pocas palabras para el dueño"}`;
}

async function preguntarClaude(sistema: string, historial: { role: string; content: string }[]): Promise<Fila> {
  for (const modelo of [MODELO, MODELO_RESPALDO]) {
    try {
      const r = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "x-api-key": Deno.env.get("ANTHROPIC_API_KEY") || "", "anthropic-version": "2023-06-01", "content-type": "application/json" },
        body: JSON.stringify({ model: modelo, max_tokens: 600, system: sistema, messages: historial }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d?.error?.message || "error " + r.status);
      const texto = (d.content || []).map((c: Fila) => c.text || "").join("");
      const m = texto.match(/\{[\s\S]*\}/);
      if (!m) throw new Error("sin JSON");
      const j = JSON.parse(m[0]);
      if (!j.respuesta) throw new Error("sin respuesta");
      return j;
    } catch (e) { console.error("Claude", modelo, "falló:", String((e as Error).message || e)); }
  }
  return { respuesta: "¡Gracias por escribir! En un momento te atiende una persona del equipo.", escalar: true, motivo: "El asistente no pudo contestar (error de la IA)." };
}

async function avisarDirectora(db: any, texto: string) {
  const { data: dirs } = await db.from("perfiles").select("user_id").eq("rol", "director");
  for (const d of dirs || []) await db.from("avisos").insert([{ para: d.user_id, tipo: "info", texto }]);
}

// ---------- Un mensaje que llegó ----------
async function procesar(db: any, ev: Fila, cuentaId: string) {
  const msg = ev.message; if (!msg || msg.is_deleted || msg.is_unsupported) return;
  const esEco = !!msg.is_echo;
  const igId = esEco ? ev.recipient?.id : ev.sender?.id;
  if (!igId || igId === cuentaId) return;
  const ahora = new Date().toISOString();

  // Asegura el chat
  let { data: chat } = await db.from("asistente_chats").select("*").eq("ig_id", igId).maybeSingle();
  if (!chat) {
    const p = await perfilInstagram(igId);
    const r = await db.from("asistente_chats").insert([{ ig_id: igId, usuario: p.usuario, nombre: p.nombre }]).select().single();
    chat = r.data || { ig_id: igId, estado: "bot" };
  }

  if (esEco) {
    // Mensaje que salió de la cuenta. Si lo mandó el bot, ya está guardado (mismo mid). Si no, lo escribió el dueño: el bot se calla.
    await new Promise((r) => setTimeout(r, 2500));
    const { data: ya } = await db.from("asistente_mensajes").select("id").eq("mid", msg.mid).maybeSingle();
    if (ya) return;
    await db.from("asistente_mensajes").insert([{ ig_id: igId, de: "dueno", texto: msg.text || null, adjuntos: msg.attachments || null, mid: msg.mid }]);
    await db.from("asistente_chats").update({ humano_hasta: new Date(Date.now() + HORAS_HUMANO * 3600e3).toISOString(), ultimo_at: ahora }).eq("ig_id", igId);
    return;
  }

  // Mensaje del cliente (si ya se guardó, Meta lo reintentó: no se contesta dos veces)
  const ins = await db.from("asistente_mensajes").insert([{ ig_id: igId, de: "cliente", texto: msg.text || null, adjuntos: msg.attachments || null, mid: msg.mid }]).select().maybeSingle();
  if (ins.error) return;
  await db.from("asistente_chats").update({ ultimo_at: ahora }).eq("ig_id", igId);

  const { data: cfg } = await db.from("asistente_config").select("*").eq("id", 1).maybeSingle();
  if (!cfg?.activo) return;
  if (chat.estado !== "bot") return;                                              // lo atiende una persona
  if (chat.humano_hasta && new Date(chat.humano_hasta) > new Date()) return;       // el dueño contestó hace poco

  // Historial (últimos 12 mensajes) para que el bot entienda la plática
  const { data: hist } = await db.from("asistente_mensajes").select("de,texto,adjuntos").eq("ig_id", igId).order("created_at", { ascending: false }).limit(12);
  const mensajes: { role: string; content: string }[] = [];
  for (const m of (hist || []).reverse()) {
    const fotos = Array.isArray(m.adjuntos) ? m.adjuntos.length : 0;
    const t = (m.texto || "") + (fotos ? ` [mandó ${fotos} ${fotos === 1 ? "foto/archivo" : "fotos/archivos"}]` : "");
    if (!t.trim()) continue;
    const role = m.de === "cliente" ? "user" : "assistant";
    if (mensajes.length && mensajes[mensajes.length - 1].role === role) mensajes[mensajes.length - 1].content += "\n" + t;
    else mensajes.push({ role, content: role === "assistant" ? JSON.stringify({ respuesta: t, escalar: false }) : t });
  }
  while (mensajes.length && mensajes[0].role !== "user") mensajes.shift();
  if (!mensajes.length) return;

  const r = await preguntarClaude(sistemaPrompt(await contexto(db, cfg)), mensajes);
  const mid = await enviarInstagram(igId, String(r.respuesta));
  await db.from("asistente_mensajes").insert([{ ig_id: igId, de: "bot", texto: String(r.respuesta), mid: mid || null }]);
  if (r.escalar) {
    await db.from("asistente_chats").update({ estado: "escalado", motivo: String(r.motivo || "Necesita una persona").slice(0, 200) }).eq("ig_id", igId);
    const quien = chat.usuario ? "@" + chat.usuario : (chat.nombre || "Un cliente");
    await avisarDirectora(db, `Instagram: ${quien} necesita que le contestes. ${r.motivo || ""} Contesta en Instagram y luego, en la pestaña Asistente, toca "Ya lo atendí".`);
  }
}

Deno.serve(async (req) => {
  const url = new URL(req.url);
  // Verificación del webhook (Meta la hace una vez al configurar la URL)
  if (req.method === "GET") {
    const ok = url.searchParams.get("hub.mode") === "subscribe" && url.searchParams.get("hub.verify_token") === (Deno.env.get("IG_VERIFY_TOKEN") || "\u0000");
    return ok ? new Response(url.searchParams.get("hub.challenge") || "", { status: 200 }) : new Response("Sin permiso", { status: 403 });
  }
  if (req.method !== "POST") return new Response("ok");
  const cuerpo = await req.text();
  if (!(await firmaValida(req, cuerpo))) return new Response("Firma inválida", { status: 401 });
  let body: Fila = {};
  try { body = JSON.parse(cuerpo); } catch { return new Response("ok"); }
  const db = admin();
  const trabajo = (async () => {
    for (const entry of body.entry || []) {
      for (const ev of entry.messaging || []) {
        try { await procesar(db, ev, String(entry.id || "")); } catch (e) { console.error("procesar:", e); }
      }
    }
  })();
  // Meta pide respuesta rápida: se contesta 200 y el trabajo sigue en segundo plano
  // @ts-ignore EdgeRuntime existe en Supabase
  if (typeof EdgeRuntime !== "undefined" && EdgeRuntime.waitUntil) EdgeRuntime.waitUntil(trabajo); else await trabajo;
  return new Response("ok");
});

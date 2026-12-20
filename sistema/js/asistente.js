// ---------- Asistente de Instagram (solo directora) ----------
// El bot vive en la Edge Function "instagram-bot" (supabase/instagram-bot.ts). Aquí se prende/apaga, se le dan instrucciones
// y se ven los chats que necesitan una persona. Datos: asistente_config, asistente_chats, asistente_mensajes (SQL 077).
let asisCfg = null;

async function abrirAsistente(){
  activarVistaDirectora('tab-asistente', 'view-asistente');
  await cargarAsistente();
}
async function cargarAsistente(){
  const cont = document.getElementById('asis-res');
  cont.innerHTML = '<div class="hint">Cargando…</div>';
  const [cfg, chats] = await Promise.all([
    sb.from('asistente_config').select('*').eq('id', 1).maybeSingle(),
    sb.from('asistente_chats').select('*').order('ultimo_at', { ascending: false }).limit(40),
  ]);
  if(cfg.error){ cont.innerHTML = '<div class="msg err">No se pudo cargar: ' + escHtml(cfg.error.message) + '</div>'; return; }
  asisCfg = cfg.data || { activo: false, pedidos_cerrados: false, instrucciones: '' };
  const lista = chats.data || [];
  const porContestar = lista.filter(c=> c.estado === 'escalado');
  const quien = c=> c.usuario ? '@' + c.usuario : (c.nombre || 'Cliente de Instagram');
  const hace = t=> { const m = Math.round((Date.now() - new Date(t)) / 60000); return m < 60 ? `hace ${Math.max(1, m)} min` : m < 1440 ? `hace ${Math.round(m / 60)} h` : new Date(t).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' }); };
  const estadoTxt = c=> c.estado === 'escalado' ? 'Necesita que le contestes' : c.estado === 'humano' ? 'Lo atiendes tú' : (c.humano_hasta && new Date(c.humano_hasta) > new Date() ? 'Contestaste tú hace poco (el bot espera)' : 'Lo atiende el asistente');
  cont.innerHTML = `
    <div class="asis-switch">
      <button type="button" class="${asisCfg.activo ? 'primary' : 'btn-secundario'}" onclick="guardarAsis({ activo: ${!asisCfg.activo} })">${asisCfg.activo ? 'Asistente PRENDIDO · tocar para apagar' : 'Asistente APAGADO · tocar para prender'}</button>
      <button type="button" class="${asisCfg.pedidos_cerrados ? 'primary' : 'btn-secundario'}" onclick="guardarAsis({ pedidos_cerrados: ${!asisCfg.pedidos_cerrados} })">${asisCfg.pedidos_cerrados ? 'Agenda CERRADA · tocar para abrir' : 'Agenda ABIERTA · tocar para cerrar'}</button>
    </div>
    <div class="hint" style="margin:6px 0 14px;">${asisCfg.activo ? 'El asistente contesta solo lo básico (precios, sabores, horario, cómo agendar, qué hay hoy en el local). Lo demás te lo pasa a ti.' : 'Apagado: los mensajes se guardan aquí, pero nadie contesta automáticamente.'}</div>
    <label for="asis-instr" style="font-weight:700;">Instrucciones para el asistente</label>
    <div class="hint" style="margin:0 0 4px;">Ejemplos: "Estos días solo hay lo del local", "El 24 cerramos a las 3 pm", "Ya no hay rosca".</div>
    <textarea id="asis-instr" rows="3" maxlength="800">${escHtml(asisCfg.instrucciones || '')}</textarea>
    <button type="button" class="btn-secundario" style="margin-top:6px;" onclick="guardarAsis({ instrucciones: document.getElementById('asis-instr').value.trim() })">Guardar instrucciones</button>
    <div class="msg" id="asis-msg"></div>

    <div class="prep-sec">Por contestar ${porContestar.length ? '(' + porContestar.length + ')' : ''}</div>
    ${porContestar.length ? porContestar.map(c=> `<div class="prep-card asis-escalado">
        <div style="display:flex; justify-content:space-between; gap:8px;"><b style="font-size:17px;">${escHtml(quien(c))}</b><span class="hint" style="margin:0;">${hace(c.ultimo_at)}</span></div>
        <div style="margin:4px 0 8px;">${escHtml(c.motivo || '')}</div>
        <div id="asis-msgs-${escHtml(c.ig_id)}"></div>
        <div style="display:flex; gap:8px; flex-wrap:wrap; margin-top:8px;">
          <button type="button" class="primary" onclick="estadoChatAsis('${escHtml(c.ig_id)}', 'bot')">Ya lo atendí (que siga el asistente)</button>
          <button type="button" class="btn-secundario" onclick="estadoChatAsis('${escHtml(c.ig_id)}', 'humano')">Lo atiendo yo siempre</button>
          <a href="#" class="link-accion" style="margin:8px 0 0;" onclick="verMsgsAsis('${escHtml(c.ig_id)}'); return false;">Ver mensajes</a>
        </div></div>`).join('') : '<div class="hint">Nada pendiente.</div>'}

    <div class="prep-sec">Conversaciones recientes</div>
    ${lista.length ? lista.map(c=> `<details class="prep-big" ontoggle="if(this.open) verMsgsAsis('${escHtml(c.ig_id)}', 'det')"><summary>
        <div class="prep-big-izq"><div class="prep-big-nom" style="font-size:17px;">${escHtml(quien(c))}</div><div class="prep-big-sub">${estadoTxt(c)}</div></div>
        <div class="prep-big-der"><div class="prep-big-sub">${hace(c.ultimo_at)}</div></div></summary>
        <div class="prep-big-det"><div id="asis-det-${escHtml(c.ig_id)}"></div>
        ${c.estado !== 'bot' ? `<button type="button" class="btn-secundario" style="margin-top:8px;" onclick="estadoChatAsis('${escHtml(c.ig_id)}', 'bot')">Que lo atienda el asistente</button>` : `<button type="button" class="btn-secundario" style="margin-top:8px;" onclick="estadoChatAsis('${escHtml(c.ig_id)}', 'humano')">Que no conteste este chat (lo atiendo yo)</button>`}
        </div></details>`).join('') : '<div class="hint">Todavía no llega ningún mensaje. Cuando Instagram esté conectado, aquí aparecen.</div>'}`;
}
async function guardarAsis(cambios){
  const msg = document.getElementById('asis-msg');
  const { error } = await sb.from('asistente_config').update({ ...cambios, updated_at: new Date().toISOString() }).eq('id', 1);
  if(error){ msg.className = 'msg err'; msg.textContent = 'No se pudo guardar: ' + error.message; return; }
  await cargarAsistente();
  const m2 = document.getElementById('asis-msg'); m2.className = 'msg ok'; m2.textContent = 'Guardado.';
}
async function estadoChatAsis(igId, estado){
  const { error } = await sb.from('asistente_chats').update({ estado, motivo: estado === 'bot' ? null : undefined, humano_hasta: null }).eq('ig_id', igId);
  if(error){ alert('No se pudo: ' + error.message); return; }
  cargarAsistente();
}
async function verMsgsAsis(igId, donde){
  const el = document.getElementById((donde === 'det' ? 'asis-det-' : 'asis-msgs-') + igId); if(!el) return;
  el.innerHTML = '<div class="hint">Cargando…</div>';
  const { data, error } = await sb.from('asistente_mensajes').select('*').eq('ig_id', igId).order('created_at', { ascending: false }).limit(20);
  if(error){ el.innerHTML = '<div class="hint">No se pudo: ' + escHtml(error.message) + '</div>'; return; }
  const quien = { cliente: 'Cliente', bot: 'Asistente', dueno: 'Tú' };
  el.innerHTML = (data || []).reverse().map(m=> `<div class="asis-msg asis-${m.de}"><b>${quien[m.de] || m.de}:</b> ${escHtml(m.texto || '')}${Array.isArray(m.adjuntos) && m.adjuntos.length ? ` <i>(${m.adjuntos.length} foto/archivo)</i>` : ''}
    <span class="hint" style="margin:0; font-size:12px;">${new Date(m.created_at).toLocaleString('es-MX', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</span></div>`).join('') || '<div class="hint">Sin mensajes.</div>';
}

// Liga de pago por WhatsApp y avisos.
// · Desde un pedido: "Mandar liga de pago" crea (o reusa) una liga única para su folio y abre WhatsApp con el mensaje.
//   El cliente abre conniereposteria.com/pago.html?t=…, ve su pedido y sube su comprobante; se valida con Banxico
//   (función bright-task) y el pago se registra solo. Una transferencia solo se puede usar una vez (sql/045).
// · Avisos: a quien mandó la liga le aparece "Pago recibido…" o "Revisa en la app del banco…" arriba de la pantalla.
const URL_PAGO = 'https://conniereposteria.com/pago.html?t=';
let ligaActual = null;

function tokenLiga(){
  const b = new Uint8Array(18); crypto.getRandomValues(b);
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
// Número para WhatsApp: siempre con lada de país 52 una sola vez, venga como venga guardado
// (6671234567 · +52 667 123 4567 · 52 1 667… · 0052… · 044 667…). Si es de otro país (+1…), se deja igual.
function telWhats(t){
  let d = String(t || '').replace(/\D/g, '');
  if(d.startsWith('00')) d = d.slice(2);
  if(d.length === 13 && (d.startsWith('044') || d.startsWith('045'))) d = d.slice(3);
  if(d.length === 13 && d.startsWith('521')) d = '52' + d.slice(3);
  if(d.length === 10) d = '52' + d;
  return d.length >= 11 ? d : '';
}
function telBonito(d){ return d.startsWith('52') && d.length === 12 ? `+52 ${d.slice(2, 5)} ${d.slice(5, 8)} ${d.slice(8)}` : '+' + d; }

async function accionLigaPago(){
  const p = pedidoAccion; if(!p) return;
  cerrarModal('acc');
  const msg = document.getElementById('lp-msg'); msg.className = 'msg'; msg.textContent = '';
  document.getElementById('lp-titulo').textContent = 'Liga de pago — ' + (p.nombre_cliente || 'Pedido');
  document.getElementById('lp-cuerpo').innerHTML = '<div class="loading">Preparando la liga…</div>';
  abrirModal('lp');
  if(!p.folio){ document.getElementById('lp-cuerpo').innerHTML = '<div class="empty">Este pedido no tiene folio.</div>'; return; }
  // Reusar la liga activa del folio, o crear una nueva
  let { data: ligas, error } = await sb.from('pago_ligas').select('*').eq('folio', p.folio).eq('activa', true).order('id', { ascending: false }).limit(1);
  if(error){ document.getElementById('lp-cuerpo').innerHTML = `<div class="empty">No se pudo crear la liga: ${escHtml(error.message)}. ¿Ya se corrió el SQL 045?</div>`; return; }
  let liga = (ligas || [])[0];
  if(!liga){
    const r = await sb.from('pago_ligas').insert([{ token: tokenLiga(), folio: p.folio, activa: true }]).select().single();
    if(r.error){ document.getElementById('lp-cuerpo').innerHTML = `<div class="empty">No se pudo crear la liga: ${escHtml(r.error.message)}</div>`; return; }
    liga = r.data;
  }
  ligaActual = liga;
  const nombre = String(p.nombre_cliente || '').trim().split(/\s+/)[0] || '';
  const url = URL_PAGO + liga.token;
  const texto = `Hola${nombre ? ' ' + nombre : ''}, aquí está el resumen de tu pedido ${folioPed(p.folio)} de Connie Repostería Fina y los datos para tu transferencia. Cuando la hagas, sube tu comprobante en esta liga y se confirma al momento:\n${url}`;
  const tel = telWhats(p.telefono);
  document.getElementById('lp-cuerpo').innerHTML = `
    <div class="lp-texto">${escHtml(texto).replace(/\n/g, '<br>')}</div>
    ${tel ? `<a class="primary lp-wa" href="https://wa.me/${tel}?text=${encodeURIComponent(texto)}" target="_blank" rel="noopener">Mandar a ${escHtml(telBonito(tel))} (el teléfono del pedido)</a>` : '<div class="hint">Este pedido no tiene teléfono: copia el mensaje y mándalo tú.</div>'}
    <button type="button" class="btn-secundario" style="width:100%; margin-top:10px;" onclick="copiarRepartidor(${escHtml(JSON.stringify(texto))}, this)">Copiar mensaje</button>
    <div class="hint" style="margin-top:6px;">Si quien te está escribiendo no es el del teléfono del pedido (ej. lo pidió para otra persona), copia el mensaje y pégalo en su chat.</div>
    <div class="hint" style="margin-top:12px;">Cuando el cliente suba su comprobante te aparece un aviso aquí en el sistema.</div>`;
}

// ---------- Avisos ----------
let avisosTimer = null;
async function cargarAvisos(){
  const caja = document.getElementById('avisos-barra'); if(!caja) return;
  const { data, error } = await sb.from('avisos').select('*').eq('visto', false).order('id');
  if(error){ caja.innerHTML = ''; return; }
  const previos = caja.dataset.ids || '';
  const ids = (data || []).map(a=> a.id).join(',');
  caja.dataset.ids = ids;
  caja.innerHTML = (data || []).map(a=> `<div class="aviso-item ${a.tipo === 'revisar' ? 'revisar' : ''}">
      <div><b>${a.tipo === 'revisar' ? 'Revisar pago' : 'Pago recibido'}</b> ${escHtml(a.texto)}</div>
      <div class="aviso-botones">${a.transferencia_id ? `<button type="button" class="no" onclick="verComprobante(${Number(a.transferencia_id)})">Ver comprobante</button>` : ''}${a.tipo === 'revisar' && a.transferencia_id
        ? `<button type="button" onclick="confirmarAviso(${a.id}, true, this)">Sí llegó, registrar</button><button type="button" class="no" onclick="confirmarAviso(${a.id}, false, this)">No llegó</button>`
        : `<button type="button" onclick="avisoVisto(${a.id})">Entendido</button>`}</div></div>`).join('');
  // Llegó un aviso nuevo: refrescar lo que se está viendo (el pago ya quedó en el pedido)
  if(ids && ids !== previos && previos !== '' && typeof refrescarVistaActual === 'function') refrescarVistaActual();
}
// Abre las fotos/PDF guardados de un comprobante (ligas temporales de 10 minutos; solo personal)
async function verComprobante(transferenciaId){
  const w = window.open('', '_blank');   // se abre antes de esperar, para que el navegador no la bloquee
  const { data: t, error } = await sb.from('transferencias').select('archivos,clave_rastreo,monto,fecha,ordenante').eq('id', transferenciaId).maybeSingle();
  const rutas = (t && t.archivos) || [];
  if(error || !rutas.length){ if(w) w.close(); alert(error ? 'No se pudo abrir: ' + error.message : 'Este comprobante no tiene foto guardada (se subió antes de que se guardaran).'); return; }
  const { data: firmadas, error: e2 } = await sb.storage.from('comprobantes').createSignedUrls(rutas, 600);
  if(e2 || !firmadas){ if(w) w.close(); alert('No se pudo abrir: ' + (e2 ? e2.message : '')); return; }
  const urls = firmadas.map(f => f.signedUrl).filter(Boolean);
  if(!w){ urls.forEach(u => window.open(u, '_blank')); return; }
  const cabeza = [t.clave_rastreo && 'Clave: ' + t.clave_rastreo, t.monto && 'Monto: ' + fmtDinero(t.monto), t.fecha && 'Fecha: ' + t.fecha, t.ordenante && 'Pagó: ' + t.ordenante].filter(Boolean).map(escHtml).join(' · ');
  w.document.write(`<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Comprobante</title>
    <style>body{margin:0;background:#222;color:#eee;font:15px Arial,sans-serif;text-align:center;} p{padding:12px;margin:0;} img{max-width:100%;display:block;margin:0 auto 12px;} a{color:#fff;display:block;padding:14px;}</style></head>
    <body><p>${cabeza}</p>${urls.map(u => /\.pdf\?/i.test(u) ? `<a href="${u}">Abrir PDF del comprobante</a>` : `<img src="${u}" alt="Comprobante">`).join('')}</body></html>`);
  w.document.close();
}
async function avisoVisto(id){ await sb.from('avisos').update({ visto: true }).eq('id', id); cargarAvisos(); }
async function confirmarAviso(id, llego, btn){
  if(llego && !confirm('¿Ya revisaste en la app del banco que el dinero está disponible? Se registra el pago en el pedido.')) return;
  btn.disabled = true;
  const { error } = await sb.rpc('confirmar_aviso_transferencia', { p_aviso: id, p_llego: llego });
  if(error){ btn.disabled = false; alert('No se pudo: ' + error.message); return; }
  await cargarAvisos();
  if(typeof refrescarVistaActual === 'function') refrescarVistaActual();
}
function iniciarAvisos(){
  cargarAvisos();
  clearInterval(avisosTimer);
  avisosTimer = setInterval(()=>{ if(!document.hidden) cargarAvisos(); }, 60000);
}
document.addEventListener('visibilitychange', ()=>{ if(!document.hidden && avisosTimer) cargarAvisos(); });

// Facturas: lo que piden los clientes en conniereposteria.com/factura (solo la directora).
//  · Por hacer: solicitudes pendientes con todos los datos listos para copiar o mandar a los contadores.
//  · Hechas: historial por mes.
// Si una factura salió mal, "Cancelar solicitud" libera esos pedidos/tickets para que el cliente la pida de nuevo.
// Datos: tabla facturas_solicitudes y funciones de sql/055.

let facDatos = [];
let facTab = 'pendiente';
let facCorreo = '';
// Número de WhatsApp de los contadores (52 + 10 dígitos). Vacío = WhatsApp deja escoger el chat o grupo.
const FAC_WHATSAPP_CONTADORES = '';

const FAC_REGIMENES = { '601':'General de ley personas morales','603':'Personas morales con fines no lucrativos','605':'Sueldos y salarios',
  '606':'Arrendamiento','607':'Enajenación o adquisición de bienes','608':'Demás ingresos','610':'Residentes en el extranjero',
  '611':'Ingresos por dividendos','612':'Actividades empresariales y profesionales','614':'Ingresos por intereses','615':'Ingresos por premios',
  '616':'Sin obligaciones fiscales','620':'Sociedades cooperativas de producción','621':'Incorporación fiscal',
  '622':'Actividades agrícolas, ganaderas, silvícolas y pesqueras','623':'Opcional para grupos de sociedades','624':'Coordinados',
  '625':'Actividades empresariales por plataformas tecnológicas','626':'Régimen Simplificado de Confianza' };
const FAC_USOS = { G01:'Adquisición de mercancías', G03:'Gastos en general', S01:'Sin efectos fiscales' };
// Forma de pago con la clave del SAT (si se pagó con varias, va la del monto mayor)
function facFormaPago(m){
  return ({ efectivo:'01 Efectivo', transferencia:'03 Transferencia electrónica', tarjeta:'04 Tarjeta de crédito o 28 de débito (confirmar)',
    terminal:'04 Tarjeta de crédito o 28 de débito (confirmar)' })[m] || 'Revisar cómo pagó';
}
const facFolio = c => (c.tipo === 'pedido' ? 'P-' : 'L-') + c.folio;
const facFecha = f => f ? new Date(String(f).length === 10 ? f + 'T12:00:00' : f).toLocaleDateString('es-MX', { day:'numeric', month:'short', year:'numeric' }) : '';
const facMonto = n => '$' + Number(n || 0).toLocaleString('es-MX', { minimumFractionDigits:2, maximumFractionDigits:2 });

function abrirFacturas(){
  activarVistaDirectora('tab-facturas', 'view-facturas');
  cargarFacturas();
}
function tabFacturas(t){
  facTab = t;
  document.querySelectorAll('#fac-tabs button').forEach(b=> b.classList.toggle('sel', b.dataset.f === t));
  pintarFacturas();
}
async function cargarFacturas(){
  const cont = document.getElementById('fac-contenido');
  cont.innerHTML = '<div class="loading">Cargando...</div>';
  const [sol, cfg] = await Promise.all([
    traerTodas(()=> sb.from('facturas_solicitudes').select('*')),
    sb.from('facturas_config').select('correo_contadores').eq('id', 1).maybeSingle()
  ]);
  if(sol.error){ cont.innerHTML = `<div class="empty">No se pudieron cargar: ${escHtml(sol.error.message)} (revisa que ya se haya corrido el SQL 055).</div>`; return; }
  facDatos = sol.data || [];
  facCorreo = (cfg.data && cfg.data.correo_contadores) || '';
  document.getElementById('fac-correo').value = facCorreo;
  ponerBadgeFacturas(facDatos.filter(s=> s.estado === 'pendiente').length);
  pintarFacturas();
}
function ponerBadgeFacturas(n){
  const b = document.getElementById('fac-badge'); if(!b) return;
  b.style.display = n ? 'inline-block' : 'none'; b.textContent = n;
}
async function guardarCorreoContadores(){
  const v = document.getElementById('fac-correo').value.trim(), m = document.getElementById('fac-correo-msg');
  if(v && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)){ m.textContent = 'Ese correo no es válido.'; return; }
  const { error } = await sb.from('facturas_config').update({ correo_contadores: v || null }).eq('id', 1);
  m.textContent = error ? 'No se pudo guardar: ' + error.message : 'Guardado.';
  if(!error) facCorreo = v;
}

// Texto con todo lo que necesitan los contadores
function textoFactura(s){
  const d = s.datos || {};
  const conceptos = (s.conceptos || []).map(c=> `- ${facFolio(c)} · ${facFecha(c.fecha)} · ${c.descripcion || ''} · ${facMonto(c.monto)} · Forma de pago: ${facFormaPago(c.metodo)}`).join('\n');
  return `SOLICITUD DE FACTURA #${s.id}
Solicitada: ${facFecha(s.created_at)}
Cliente: ${d.cliente || ''}${d.numero ? ' (cliente ' + numCliente(d.numero) + ')' : ''}${d.telefono ? ' · Tel. ' + d.telefono : ''}

DATOS FISCALES
RFC: ${d.rfc || ''}
Nombre o razón social: ${d.razon_social || ''}
Código postal fiscal: ${d.cp || ''}
Régimen fiscal: ${d.regimen || ''} ${FAC_REGIMENES[d.regimen] || ''}
Uso CFDI: ${d.uso_cfdi || ''} ${FAC_USOS[d.uso_cfdi] || ''}
Correo para enviar la factura: ${d.correo || ''}

CONCEPTOS (montos con impuestos incluidos)
${conceptos}

TOTAL: ${facMonto(s.total)}
Método de pago: PUE (pagado en una sola exhibición)`;
}

function tarjetaFactura(s){
  const d = s.datos || {};
  const hecha = s.estado === 'hecha';
  return `<div class="fac-card" data-id="${s.id}">
    <div class="fac-cab"><div><b>${escHtml(d.razon_social || d.cliente || 'Sin nombre')}</b>
      <small>Solicitud #${s.id} · ${escHtml(facFecha(s.created_at))}${hecha && s.hecha_at ? ' · Facturada el ' + escHtml(facFecha(s.hecha_at)) : ''}</small></div>
      <div class="fac-total">${facMonto(s.total)}</div></div>
    ${hecha ? `<details class="fac-ver"><summary>Ver datos</summary><pre class="fac-texto">${escHtml(textoFactura(s))}</pre></details>` : `<pre class="fac-texto">${escHtml(textoFactura(s))}</pre>`}
    <div class="fac-acc" style="margin-top:10px;">
      <button type="button" data-a="copiar">Copiar datos</button>
      <button type="button" data-a="whatsapp">Mandar por WhatsApp</button>
      <button type="button" data-a="correo">Mandar por correo</button>
      ${hecha ? '<button type="button" data-a="pendiente">Regresar a por hacer</button>'
              : '<button type="button" class="primary" data-a="hecha">Marcar como facturada</button>'}
      <button type="button" class="fac-cancelar" data-a="cancelada">Cancelar solicitud</button>
    </div>
    <div class="hint fac-msg" style="margin:6px 0 0;"></div>
  </div>`;
}
function pintarFacturas(){
  const cont = document.getElementById('fac-contenido');
  if(facTab === 'pendiente'){
    const L = facDatos.filter(s=> s.estado === 'pendiente').sort((a, b)=> String(a.created_at).localeCompare(String(b.created_at)));
    const tot = L.reduce((a, s)=> a + Number(s.total || 0), 0);
    cont.innerHTML = L.length
      ? `<div class="hint" style="font-weight:700; margin:0 0 10px;">${L.length} ${L.length === 1 ? 'factura por hacer' : 'facturas por hacer'} · ${facMonto(tot)}</div>${L.map(tarjetaFactura).join('')}`
      : '<div class="empty">No hay facturas por hacer.</div>';
  } else {
    const L = facDatos.filter(s=> s.estado === 'hecha').sort((a, b)=> String(b.hecha_at || b.created_at).localeCompare(String(a.hecha_at || a.created_at)));
    if(!L.length){ cont.innerHTML = '<div class="empty">Todavía no hay facturas hechas.</div>'; }
    else {
      const meses = {};
      L.forEach(s=>{ const f = new Date(s.hecha_at || s.created_at); const k = f.getFullYear() + '-' + String(f.getMonth() + 1).padStart(2, '0'); (meses[k] = meses[k] || []).push(s); });
      cont.innerHTML = Object.keys(meses).sort().reverse().map((k, i)=>{
        const lista = meses[k], suma = lista.reduce((a, s)=> a + Number(s.total || 0), 0);
        const nom = new Date(k + '-15T12:00:00').toLocaleDateString('es-MX', { month:'long', year:'numeric' });
        return `<details class="fac-mes"${i === 0 ? ' open' : ''}><summary><b>${nom.charAt(0).toUpperCase() + nom.slice(1)}</b>
          <span>${lista.length} ${lista.length === 1 ? 'factura' : 'facturas'} · ${facMonto(suma)}</span></summary>
          <div class="fac-folios hint">Folios facturados (para quitarlos de la factura global): ${lista.flatMap(s=> (s.conceptos || []).map(facFolio)).join(', ')}</div>
          ${lista.map(tarjetaFactura).join('')}</details>`;
      }).join('');
    }
  }
  cont.querySelectorAll('.fac-card button[data-a]').forEach(b=> b.onclick = ()=> accionFactura(b));
}
async function accionFactura(btn){
  const card = btn.closest('.fac-card'), s = facDatos.find(x=> String(x.id) === card.dataset.id), msg = card.querySelector('.fac-msg');
  const a = btn.dataset.a;
  if(a === 'copiar'){
    try { await navigator.clipboard.writeText(textoFactura(s)); msg.textContent = 'Datos copiados.'; }
    catch(e){ msg.textContent = 'No se pudo copiar. Mantén presionado el texto para copiarlo.'; }
    return;
  }
  if(a === 'whatsapp'){
    // Sin número fijo: WhatsApp pregunta a qué chat o grupo mandarlo (sirve para el grupo de los contadores)
    window.open(`https://wa.me/${FAC_WHATSAPP_CONTADORES}?text=${encodeURIComponent(textoFactura(s))}`, '_blank');
    return;
  }
  if(a === 'correo'){
    const asunto = `Factura · ${(s.datos || {}).razon_social || ''} · ${facMonto(s.total)}`;
    if(!facCorreo) msg.textContent = 'Tip: guarda arriba el correo de los contadores para que salga ya puesto.';
    location.href = `mailto:${encodeURIComponent(facCorreo)}?subject=${encodeURIComponent(asunto)}&body=${encodeURIComponent(textoFactura(s))}`;
    return;
  }
  if(a === 'cancelada' && !confirm('¿Cancelar esta solicitud? Esos pedidos y tickets quedan libres y el cliente la puede pedir otra vez (por ejemplo, con sus datos corregidos).')) return;
  btn.disabled = true;
  const { error } = await sb.rpc('factura_marcar', { p_id: s.id, p_estado: a, p_nota: null });
  if(error){ btn.disabled = false; msg.textContent = 'No se pudo guardar: ' + error.message; return; }
  s.estado = a; s.hecha_at = a === 'hecha' ? new Date().toISOString() : null;
  if(a === 'cancelada') facDatos = facDatos.filter(x=> x !== s);
  ponerBadgeFacturas(facDatos.filter(x=> x.estado === 'pendiente').length);
  pintarFacturas();
}

// Aviso en la pestaña: cuántas facturas hay por hacer (se revisa cada 2 minutos)
async function revisarFacturasPendientes(){
  if(typeof rolActual === 'undefined' || rolActual !== 'director' || document.hidden) return;
  const { count, error } = await sb.from('facturas_solicitudes').select('id', { count:'exact', head:true }).eq('estado', 'pendiente');
  if(!error && typeof count === 'number') ponerBadgeFacturas(count);
}
setTimeout(revisarFacturasPendientes, 4000);
setInterval(revisarFacturasPendientes, 120000);

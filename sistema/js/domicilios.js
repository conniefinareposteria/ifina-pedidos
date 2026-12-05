// Domicilios / Envíos.
// El servicio a domicilio NO es del negocio: se le cobra al cliente y se le pasa completo al repartidor.
//  · Directora: ve todos los domicilios, cuánto se le debe a Envíos (viajes y compras) y marca lo que ya le pagó.
//  · Envíos (repartidor): saludo, sus envíos del día con contacto (llamar / WhatsApp), mapa y el avance
//    por recoger → en camino → entregado (el cliente lo ve en "Mi cuenta"). Si el cliente le pagó el viaje, lo marca.
//    No cobra el pedido: si falta dinero, se le avisa para que lo pague el cliente al local.
// Datos: domicilios_lista, domicilio_marcar (sql/052), envio_marcar y compras de Envíos (sql/059).

let domDatos = [];
let domSel = new Set();
let domBuscar = '';
let domCompras = [];      // listas de compras que hizo Envíos (para lo que se le debe)
let domEfectivo = [];    // efectivo que cobró Envíos y todavía no entrega (se descuenta de lo que se le debe)
let domCobrando = null;  // id del pedido donde se está capturando un cobro en efectivo
let domFiltro = 'pendientes';   // 'pendientes' | 'entregados'
let domRuta = { clave: '', orden: [], coords: {}, calculando: false };   // ruta sugerida de lo pendiente
const LOCAL_DIRECCION = 'Av. Teniente Juan de la Barrera Nte. 1141, Chapultepec, 80040 Culiacán Rosales, Sinaloa';
const esDirDom = () => rolActual === 'director';
const ENVIO_TXT = { por_recoger:'Por recoger', en_camino:'En camino', entregado:'Entregado' };

function abrirDomicilios(){
  activarVistaDirectora('tab-domicilios', 'view-domicilios');
  if(!document.getElementById('dom-desde').value) rangoDomicilios(esDirDom() ? 'semana' : 'hoy');
  else cargarDomicilios();
}
function rangoDomicilios(tipo){
  const hoy = new Date();
  const lunes = new Date(hoy); lunes.setDate(hoy.getDate() - ((hoy.getDay() + 6) % 7));
  let desde = lunes, hasta = new Date(lunes); hasta.setDate(lunes.getDate() + 6);
  if(tipo === 'hoy'){ desde = new Date(hoy); hasta = new Date(hoy); }
  if(tipo === 'manana'){ desde = new Date(hoy); desde.setDate(hoy.getDate() + 1); hasta = new Date(desde); }
  if(tipo === 'pasada'){ desde = new Date(lunes); desde.setDate(lunes.getDate() - 7); hasta = new Date(lunes); hasta.setDate(lunes.getDate() - 1); }
  if(tipo === 'mes'){ desde = new Date(hoy.getFullYear(), hoy.getMonth(), 1); hasta = new Date(hoy.getFullYear(), hoy.getMonth() + 1, 0); }
  document.getElementById('dom-desde').value = fechaStrDesdeDate(desde);
  document.getElementById('dom-hasta').value = fechaStrDesdeDate(hasta);
  document.querySelectorAll('#dom-rapido button').forEach(b=> b.classList.toggle('sel', b.dataset.p === tipo));
  cargarDomicilios();
}
['dom-desde','dom-hasta'].forEach(id=> document.getElementById(id).addEventListener('change', ()=>{
  document.querySelectorAll('#dom-rapido button').forEach(b=> b.classList.remove('sel'));
  cargarDomicilios();
}));

async function cargarDomicilios(){
  const desde = document.getElementById('dom-desde').value, hasta = document.getElementById('dom-hasta').value;
  const cont = document.getElementById('dom-contenido');
  // En Envíos los botones rápidos son Hoy / Mañana / Esta semana / Este mes
  document.querySelectorAll('#dom-rapido button').forEach(b=> b.style.display = (esDirDom() ? ['semana','pasada','mes'] : ['hoy','manana','semana','mes']).includes(b.dataset.p) ? '' : 'none');
  if(!desde || !hasta || hasta < desde){ cont.innerHTML = '<div class="empty">Escoge las fechas.</div>'; return; }
  cont.innerHTML = '<div class="loading">Cargando...</div>';
  const mesIni = new Date(); mesIni.setDate(1);
  const [r, rc, re] = await Promise.all([
    sb.rpc('domicilios_lista', { desde, hasta }),
    sb.from('envio_efectivo').select('id,pedido_id,monto,created_at').is('liquidado_at', null).order('id'),
    sb.from('compras_listas').select('id,fecha,cerrada,cerrada_at,ticket_total,mandado_costo,fotos,pagado_at,enviada_at').eq('para_repartidor', true).order('id', { ascending:false }).limit(200)
  ]);
  if(r.error){ cont.innerHTML = `<div class="empty">No se pudieron cargar: ${escHtml(r.error.message)}</div>`; return; }
  domDatos = r.data || []; domSel = new Set();
  domCompras = rc.error ? [] : (rc.data || []);
  domEfectivo = re.error ? [] : (re.data || []);
  pintarDomicilios();
}

const domEstadoTxt = d => d.domicilio_estado === 'pagado' ? `Pagado${d.domicilio_pagado_a ? ' a ' + d.domicilio_pagado_a : ''}${d.domicilio_pagado_at ? ' · ' + fechaDia(d.domicilio_pagado_at) : ''}`
  : d.domicilio_estado === 'cobrado' ? 'Te lo pagó el cliente' : (esDirDom() ? 'Pendiente de pagar' : 'Por pagarte');
function saludoHora(){ const h = new Date().getHours(); return h < 12 ? 'Buenos días' : h < 19 ? 'Buenas tardes' : 'Buenas noches'; }
const domTexto = d => [d.folio, d.nombre_cliente, d.recibe_nombre, d.telefono, d.recibe_telefono, d.direccion, d.sabor, d.notas].join(' ').toLowerCase();

function pintarDomicilios(){
  const cont = document.getElementById('dom-contenido');
  const q = domBuscar.trim().toLowerCase();
  const L = q ? domDatos.filter(d=> domTexto(d).includes(q) || String(d.folio || '') === q.replace(/\D/g, '')) : domDatos;
  const quien = esDirDom();
  const suma = (lista, f) => lista.filter(f).reduce((a, d)=> a + (Number(d.domicilio_costo) || 0), 0);
  const total = suma(domDatos, ()=> true), pagado = suma(domDatos, d=> d.domicilio_estado === 'pagado'), cobrado = suma(domDatos, d=> d.domicilio_estado === 'cobrado');
  const pendiente = suma(domDatos, d=> d.domicilio_estado === 'pendiente');
  const sinCosto = domDatos.filter(d=> !(Number(d.domicilio_costo) > 0)).length;
  const porHacer = domDatos.filter(d=> d.envio_estado !== 'entregado').length;
  // Compras de Envíos: lo que se le debe (ticket + mandado)
  const cerradas = domCompras.filter(c=> c.cerrada);
  const debeCompras = cerradas.filter(c=> !c.pagado_at);
  const sumaC = (l, k) => l.reduce((a, c)=> a + (Number(c[k]) || 0), 0);
  const abiertas = domCompras.filter(c=> !c.cerrada);
  const efectivoTraes = domEfectivo.reduce((a, e)=> a + (Number(e.monto) || 0), 0);
  const debeTotal = pendiente + sumaC(debeCompras, 'ticket_total') + sumaC(debeCompras, 'mandado_costo');
  const neto = debeTotal - efectivoTraes;

  const intro = quien ? '' : `<div class="dom-hola">
      <div class="dom-hola-t">${saludoHora()}${nombrePersona ? ', ' + escHtml(nombrePersona) : ''}</div>
      <div>${porHacer ? `Tienes <b>${porHacer} ${porHacer === 1 ? 'envío pendiente' : 'envíos pendientes'}</b> en estas fechas. Abajo está todo: a quién llamar, la dirección y el pedido.` : 'No tienes envíos pendientes en estas fechas. ¡Gracias!'}</div>
      ${abiertas.length ? `<div style="margin-top:6px;">También tienes <b>${abiertas.length === 1 ? 'una lista de compras' : abiertas.length + ' listas de compras'}</b> en la pestaña Compras.</div>` : ''}
    </div>`;
  const pend = L.filter(d=> d.envio_estado !== 'entregado'), hechos = L.filter(d=> d.envio_estado === 'entregado');
  const ver = domFiltro === 'entregados' ? hechos : pend;
  // La ruta es del primer día que tenga entregas pendientes (normalmente hoy)
  const diaRuta = pend.length ? pend.map(d=> fechaStrDesdeDate(new Date(d.fecha_entrega))).sort()[0] : '';
  const pendRuta = pend.filter(d=> fechaStrDesdeDate(new Date(d.fecha_entrega)) === diaRuta);
  // Pendientes: en el orden de la ruta sugerida (si ya se calculó); si no, por hora
  const pos = id => { const i = domRuta.orden.indexOf(id); return i < 0 ? 999 : i; };
  const ordenados = domFiltro === 'pendientes' ? ver.slice().sort((a, b)=> pos(a.id) - pos(b.id) || new Date(a.fecha_entrega) - new Date(b.fecha_entrega)) : ver;
  const dias = {};
  ordenados.forEach(d=>{ const f = fechaStrDesdeDate(new Date(d.fecha_entrega)); (dias[f] = dias[f] || []).push(d); });
  const bloques = Object.keys(dias).sort().map(f=>{
    const nombreDia = new Date(f + 'T12:00:00').toLocaleDateString('es-MX', { weekday:'long', day:'numeric', month:'long' });
    return `<h3 class="hz-h2 dom-dia">${nombreDia.charAt(0).toUpperCase() + nombreDia.slice(1)} <span class="hint" style="margin:0; font-family:inherit;">· ${dias[f].length} ${dias[f].length === 1 ? 'envío' : 'envíos'}</span></h3>
      <div class="dom-grid">${dias[f].map(tarjetaDomicilio).join('')}</div>`;
  }).join('');
  cont.innerHTML = `${intro}
    <div class="res-kpis">
      <div><small>Envíos</small><b>${domDatos.length}</b><span class="res-cambio">${porHacer} por entregar${quien && sinCosto ? ' · ' + sinCosto + ' sin costo' : ''}</span></div>
      <div><small>Viajes generados</small><b>${fmtDinero(total)}</b><span class="res-cambio">${fmtDinero(pagado)} pagado · ${fmtDinero(cobrado)} del cliente</span></div>
      <div><small>${quien ? 'Le debes de viajes' : 'Te deben de viajes'}</small><b>${fmtDinero(pendiente)}</b><span class="res-cambio">en estas fechas</span></div>
      <div><small>${quien ? 'Le debes de compras' : 'Te deben de compras'}</small><b>${fmtDinero(sumaC(debeCompras, 'ticket_total') + sumaC(debeCompras, 'mandado_costo'))}</b><span class="res-cambio">${fmtDinero(sumaC(debeCompras, 'ticket_total'))} tickets · ${fmtDinero(sumaC(debeCompras, 'mandado_costo'))} mandados</span></div>
      ${efectivoTraes ? `<div><small>${quien ? 'Efectivo que trae Envíos' : 'Efectivo que traes'}</small><b>${fmtDinero(efectivoTraes)}</b><span class="res-cambio">cobrado a clientes · se descuenta</span></div>` : ''}
    </div>
    ${efectivoTraes ? `<div class="hz-card dom-neto">
      <div class="dom-neto-f"><span>${quien ? 'Le debes' : 'Te debemos'} (viajes + compras)</span><b>${fmtDinero(debeTotal)}</b></div>
      <div class="dom-neto-f"><span>Menos el efectivo que ${quien ? 'trae' : 'traes'}</span><b>− ${fmtDinero(efectivoTraes)}</b></div>
      <div class="dom-neto-f tot"><span>${neto >= 0 ? (quien ? 'Le pagas' : 'Te pagamos') : (quien ? 'Te debe entregar' : 'Entregas al local')}</span><b>${fmtDinero(Math.abs(neto))}</b></div>
      ${quien ? `<button type="button" class="btn-secundario" style="margin-top:8px;" onclick="domLiquidarEfectivo()">Ya se descontó o me lo entregó (${fmtDinero(efectivoTraes)})</button>` : ''}
    </div>` : ''}
    <input type="search" class="fin-buscar" id="dom-buscar" placeholder="Buscar por nombre, teléfono, dirección o folio" value="${escHtml(domBuscar)}" style="margin:6px 0 10px;">
    ${quien && pendiente > 0 ? `<div class="hz-card dom-pagar">
      <div><b>Marcar viajes como pagados</b><div class="hint" style="margin:2px 0 0;">Selecciona los servicios (o "todos los pendientes") y a quién se le depositó.</div></div>
      <div class="dom-pagar-form"><input type="text" id="dom-pagado-a" placeholder="¿A quién? (Pedro)" maxlength="60">
        <button type="button" class="btn-secundario" onclick="domSeleccionarPendientes()">Todos los pendientes</button>
        <button type="button" class="primary" id="dom-btn-pagar" onclick="domMarcarPagado()">Marcar pagado (<span id="dom-n-sel">0</span>)</button></div>
      <div class="msg" id="dom-msg"></div></div>` : '<div class="msg" id="dom-msg"></div>'}
    <div class="dom-filtro">
      <button type="button" class="${domFiltro === 'pendientes' ? 'sel' : ''}" onclick="domFiltro='pendientes'; pintarDomicilios()">Por entregar <span>${pend.length}</span></button>
      <button type="button" class="${domFiltro === 'entregados' ? 'sel' : ''}" onclick="domFiltro='entregados'; pintarDomicilios()">Entregados <span>${hechos.length}</span></button>
    </div>
    ${domFiltro === 'pendientes' && pendRuta.length ? htmlRuta(pendRuta, diaRuta) : ''}
    ${bloques || `<div class="empty">${domFiltro === 'pendientes' ? 'No hay envíos por entregar en estas fechas.' : 'Todavía no hay envíos entregados en estas fechas.'}</div>`}
    ${htmlComprasEnvios(cerradas)}
    ${quien ? '<div class="hint" style="margin:12px 0 0;">El servicio a domicilio no cuenta como venta: es del repartidor.</div>' : ''}`;
  const b = document.getElementById('dom-buscar');
  b.oninput = ()=>{ domBuscar = b.value; const pos = b.selectionStart; pintarDomicilios(); const n = document.getElementById('dom-buscar'); n.focus(); n.setSelectionRange(pos, pos); };
  actualizarSelDom();
  if(domFiltro === 'pendientes' && pendRuta.length) prepararRuta(pendRuta);
}
// Compras que hizo Envíos: ticket + mandado, y si ya se le pagó
function htmlComprasEnvios(cerradas){
  if(!cerradas.length) return '';
  const quien = esDirDom();
  return `<h3 class="hz-h2 dom-dia">Compras ${quien ? 'de Envíos' : 'que hiciste'}</h3><div class="dom-grid">${cerradas.slice(0, 40).map(c=>{
    const tot = (Number(c.ticket_total) || 0) + (Number(c.mandado_costo) || 0);
    return `<div class="hz-card dom-card">
      <div class="dom-top"><div><b class="dom-hora">${escHtml(fechaDia(c.cerrada_at || c.fecha))}</b></div><div class="dom-costo">${fmtDinero(tot)}</div></div>
      <span class="hz-etq ${c.pagado_at ? 'ok' : 'esp'}">${c.pagado_at ? 'Pagado · ' + escHtml(fechaDia(c.pagado_at)) : (quien ? 'Pendiente de pagar' : 'Por pagarte')}</span>
      <div class="dom-linea"><small>Ticket</small>${fmtDinero(c.ticket_total)} · <small style="display:inline">Mandado</small> ${fmtDinero(c.mandado_costo)}</div>
      ${(c.fotos || []).length ? `<div class="dom-linea"><a href="#" onclick="verFotosCompraEnvios(${c.id}); return false;">Ver ${(c.fotos || []).length === 1 ? 'foto del ticket' : (c.fotos || []).length + ' fotos del ticket'}</a></div>` : ''}
      ${quien ? `<div class="dom-acc"><button type="button" class="btn-secundario" onclick="pagarCompraEnvios(${c.id}, ${c.pagado_at ? 'false' : 'true'})">${c.pagado_at ? 'Deshacer pago' : 'Marcar pagado'}</button></div>` : ''}
    </div>`; }).join('')}</div>`;
}
async function pagarCompraEnvios(id, pagado){
  if(pagado && !confirm('¿Marcar esta compra (ticket + mandado) como pagada a Envíos?')) return;
  const { error } = await sb.rpc('compra_envios_pagar', { p_ids: [id], p_pagado: pagado });
  if(error){ alert('No se pudo: ' + error.message); return; }
  cargarDomicilios();
}
async function verFotosCompraEnvios(id){
  const c = domCompras.find(x=> x.id === id); if(!c) return;
  for(const ruta of (c.fotos || [])){
    const { data, error } = await sb.storage.from('tickets').createSignedUrl(ruta, 300);
    if(!error && data) window.open(data.signedUrl, '_blank');
  }
}

function tarjetaDomicilio(d){
  const hora = new Date(d.fecha_entrega).toLocaleTimeString('es-MX', { hour:'numeric', minute:'2-digit' });
  const prod = d.categoria === 'pastel' ? `Pastel ${formatNombre(d.tamano_o_sabor).toLowerCase()} ${formatNombre(d.sabor)}` : ({ cupcake:'Cupcakes', individual:'Cuchareables', panque:'Panqués' }[d.categoria] || formatNombre(d.categoria || '')) + (d.sabor ? ': ' + d.sabor : '');
  const num = t => { const x = String(t || '').replace(/\D/g, ''); return x.length === 10 ? '52' + x : x; };
  // WhatsApp con el saludo ya escrito (solo el nombre de pila); lo demás lo escribe el repartidor
  const msgWa = nombre => `Hola ${String(nombre || '').trim().split(/\s+/)[0] || ''}, te hablo de Connie Repostería para hacer entrega de tu pedido${d.folio ? ' con folio ' + folioPed(d.folio) : ''}: ${prod}.`;
  const contacto = (titulo, nombre, tel, principal) => !tel && !nombre ? '' : `<div class="dom-contacto${principal ? ' principal' : ''}">
      <small>${titulo}</small><b>${escHtml(nombre || '')}</b> ${tel ? `<span class="hz-mini">${escHtml(tel)}</span>` : ''}
      ${tel ? `<div class="dom-botones"><a class="dom-btn" href="tel:${escHtml(String(tel).replace(/\D/g, ''))}">Llamar</a><a class="dom-btn" href="https://wa.me/${num(tel)}?text=${encodeURIComponent(msgWa(nombre))}" target="_blank" rel="noopener">WhatsApp</a></div>` : ''}
    </div>`;
  const recibe = d.recibe_nombre || d.recibe_telefono;
  const dir = d.direccion ? d.direccion + (/culiac/i.test(d.direccion) ? '' : ', Culiacán, Sinaloa') : '';
  const det = d.direccion_detalle || {};
  const refs = det.referencias || det.referencia || '';
  const mapa = dir ? `<a class="dom-btn" href="https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(dir)}" target="_blank" rel="noopener">Cómo llegar (Google Maps)</a>` : '';
  const costo = Number(d.domicilio_costo) || 0;
  const quien = esDirDom();
  // Avance del envío
  const est = d.envio_estado || 'por_recoger';
  const paso = est === 'por_recoger' ? `<button type="button" class="primary" onclick="domEnvio(${d.id}, 'en_camino')">Ya lo recogí</button>`
    : est === 'en_camino' ? `<button type="button" class="primary" onclick="domEnvio(${d.id}, 'entregado')">Entregado</button>
        <button type="button" class="btn-secundario" onclick="domEnvio(${d.id}, 'por_recoger')">Deshacer</button>`
    : (!d.entregado || quien ? `<button type="button" class="btn-secundario" onclick="domEnvio(${d.id}, 'en_camino')">Deshacer</button>` : '');
  let pago = '';
  if(quien){
    pago = d.domicilio_estado === 'pendiente'
      ? `<button type="button" class="btn-secundario" onclick="domMarcar([${d.id}], 'cobrado')">Lo cobró del cliente</button>`
      : `<button type="button" class="btn-secundario" onclick="domMarcar([${d.id}], 'pendiente')">Deshacer pago</button>`;
  } else if(d.domicilio_estado === 'pendiente' && costo > 0){
    pago = `<button type="button" class="btn-secundario" onclick="domMarcar([${d.id}], 'cobrado')">El cliente me pagó el viaje</button>`;
  } else if(d.domicilio_estado === 'cobrado'){
    pago = `<button type="button" class="btn-secundario" onclick="domMarcar([${d.id}], 'pendiente')">Deshacer pago</button>`;
  }
  const chk = quien && d.domicilio_estado === 'pendiente' && costo > 0
    ? `<label class="dom-sel"><input type="checkbox" class="dom-chk" data-id="${d.id}" ${domSel.has(d.id) ? 'checked' : ''} onchange="domToggle(${d.id}, this.checked)"> Seleccionar</label>` : '';
  const falta = Number(d.falta) || 0;
  return `<div class="hz-card dom-card${est === 'entregado' ? ' dom-hecho' : ''}">
    <div class="dom-top"><div>${est !== 'entregado' && domRuta.orden.includes(d.id) ? `<span class="dom-parada">${domRuta.orden.indexOf(d.id) + 1}</span>` : ''}<b class="dom-hora">${hora}</b>${d.folio ? `<span class="hz-mini"> · ${folioPed(d.folio)}</span>` : ''}${quien && d.domicilio_quien ? `<span class="hz-mini"> · lleva ${escHtml(d.domicilio_quien)}</span>` : ''}</div>
      <div class="dom-costo">${costo > 0 ? fmtDinero(costo) : '<span class="hz-mini">sin costo</span>'}</div></div>
    <div class="dom-estados"><span class="dom-envio ${est}">${ENVIO_TXT[est]}</span><span class="hz-etq ${d.domicilio_estado === 'pendiente' ? 'esp' : 'ok'}">Viaje: ${escHtml(domEstadoTxt(d))}</span></div>
    ${recibe ? contacto('Recibe (llama primero)', d.recibe_nombre, d.recibe_telefono, true) + contacto('Hizo el pedido', d.nombre_cliente, d.telefono, false)
             : contacto('Cliente', d.nombre_cliente, d.telefono, true)}
    <div class="dom-linea"><small>Dirección</small>${escHtml(d.direccion || 'Sin dirección')}${refs ? `<div class="hz-mini">${escHtml(refs)}</div>` : ''}
      ${mapa ? `<div class="dom-botones">${mapa}</div>` : ''}</div>
    <div class="dom-linea"><small>Pedido</small>${escHtml(prod)}
      ${d.notas ? `<div class="hz-mini">${escHtml(d.notas)}</div>` : ''}</div>
    ${htmlPagoPedido(d, falta)}
    <div class="dom-acc">${paso}${pago}${chk}</div>
  </div>`;
}
async function domEnvio(id, estado){
  const msg = document.getElementById('dom-msg');
  const { error } = await sb.rpc('envio_marcar', { p_ids: [id], p_estado: estado });
  if(error){ if(msg){ msg.className = 'msg err'; msg.textContent = 'No se pudo guardar: ' + error.message; } return; }
  const d = domDatos.find(x=> x.id === id); if(d) d.envio_estado = estado;
  pintarDomicilios();
}
function domToggle(id, si){ si ? domSel.add(id) : domSel.delete(id); actualizarSelDom(); }
function domSeleccionarPendientes(){
  domDatos.filter(d=> d.domicilio_estado === 'pendiente' && Number(d.domicilio_costo) > 0).forEach(d=> domSel.add(d.id));
  document.querySelectorAll('.dom-chk').forEach(c=> c.checked = domSel.has(Number(c.dataset.id)));
  actualizarSelDom();
}
function actualizarSelDom(){
  const n = document.getElementById('dom-n-sel'); if(!n) return;
  const suma = domDatos.filter(d=> domSel.has(d.id)).reduce((a, d)=> a + (Number(d.domicilio_costo) || 0), 0);
  n.textContent = domSel.size + (domSel.size ? ' · ' + fmtDinero(suma) : '');
  document.getElementById('dom-btn-pagar').disabled = !domSel.size;
}
async function domMarcarPagado(){
  if(!domSel.size) return;
  const a = (document.getElementById('dom-pagado-a').value || '').trim() || 'Pedro';
  const ids = [...domSel];
  const suma = domDatos.filter(d=> domSel.has(d.id)).reduce((x, d)=> x + (Number(d.domicilio_costo) || 0), 0);
  if(!confirm(`¿Marcar ${ids.length} ${ids.length === 1 ? 'servicio' : 'servicios'} como pagados a ${a}? Total ${fmtDinero(suma)}.`)) return;
  await domMarcar(ids, 'pagado', a);
}
async function domMarcar(ids, estado, pagadoA){
  const msg = document.getElementById('dom-msg');
  const { error } = await sb.rpc('domicilio_marcar', { p_ids: ids, p_estado: estado, p_pagado_a: pagadoA || null });
  if(error){ if(msg){ msg.className = 'msg err'; msg.textContent = 'No se pudo guardar: ' + error.message; } return; }
  cargarDomicilios();
}

// ---------- Ruta sugerida: orden por hora y cercanía, mapa y Google Maps ----------
// Las direcciones se ubican con OpenStreetMap (gratis) y se guardan en este celular para no buscarlas otra vez.
function dirCompleta(d){ return d.direccion ? d.direccion + (/culiac/i.test(d.direccion) ? '' : ', Culiacán, Sinaloa') : ''; }
function htmlRuta(pend, dia){
  const n = pend.length;
  const lista = domRuta.orden.map(id=> pend.find(d=> d.id === id)).filter(Boolean);
  const sinUbicar = lista.filter(d=> !domRuta.coords[dirCompleta(d)]).length;
  return `<div class="hz-card dom-ruta">
    <div class="dom-ruta-t"><b>Tu ruta ${dia === fechaHoyStr() ? 'de hoy' : 'del ' + escHtml(fechaDia(dia))}</b><span class="hint" style="margin:0;">${n} ${n === 1 ? 'entrega' : 'entregas'} · por hora y cercanía</span></div>
    <div id="dom-mapa" class="dom-mapa">${domRuta.calculando ? '<div class="loading" style="padding:40px 0;">Ubicando direcciones en el mapa…</div>' : ''}</div>
    ${sinUbicar ? `<div class="hint" style="margin:6px 0 0;">${sinUbicar} ${sinUbicar === 1 ? 'dirección no se encontró' : 'direcciones no se encontraron'} en el mapa; van por su hora.</div>` : ''}
    <a class="primary dom-ruta-btn" href="${urlRutaGoogle(lista.length ? lista : pend)}" target="_blank" rel="noopener">Abrir la ruta completa en Google Maps</a>
  </div>`;
}
function urlRutaGoogle(lista){
  const dirs = lista.map(dirCompleta).filter(Boolean).slice(0, 10);
  if(!dirs.length) return '#';
  const destino = dirs[dirs.length - 1], paradas = dirs.slice(0, -1);
  return 'https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=' + encodeURIComponent(destino) + (paradas.length ? '&waypoints=' + encodeURIComponent(paradas.join('|')) : '');
}
async function geocodificar(dir){
  const k = 'geo:' + dir;
  try { const c = localStorage.getItem(k); if(c) return c === 'x' ? null : JSON.parse(c); } catch(_){}
  try {
    const url = 'https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=mx&viewbox=-107.55,24.95,-107.25,24.65&bounded=0&q=' + encodeURIComponent(dir);
    const r = await fetch(url, { headers: { 'Accept-Language': 'es' } });
    const j = await r.json();
    const p = j && j[0] ? [Number(j[0].lat), Number(j[0].lon)] : null;
    try { localStorage.setItem(k, p ? JSON.stringify(p) : 'x'); } catch(_){}
    return p;
  } catch(e){ return null; }
}
const distKm = (a, b) => { const R = 6371, r = x => x * Math.PI / 180, dLa = r(b[0] - a[0]), dLo = r(b[1] - a[1]);
  const h = Math.sin(dLa / 2) ** 2 + Math.cos(r(a[0])) * Math.cos(r(b[0])) * Math.sin(dLo / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); };
async function prepararRuta(pend){
  const clave = pend.map(d=> d.id + ':' + d.envio_estado).sort().join(',');
  if(domRuta.clave === clave || domRuta.calculando){ if(!domRuta.calculando) pintarMapaRuta(pend); return; }
  domRuta.calculando = true; domRuta.clave = clave;
  const dirs = [LOCAL_DIRECCION, ...new Set(pend.map(dirCompleta).filter(Boolean))];
  for(const dir of dirs){
    if(domRuta.coords[dir] !== undefined) continue;
    const enCache = (()=>{ try { return localStorage.getItem('geo:' + dir); } catch(_){ return null; } })();
    domRuta.coords[dir] = await geocodificar(dir);
    if(!enCache) await new Promise(r=> setTimeout(r, 1100));   // OpenStreetMap pide 1 búsqueda por segundo
  }
  // Orden: primero lo más temprano; entre los que se entregan en la misma hora (±60 min), el más cercano
  const pendientes = pend.slice().sort((a, b)=> new Date(a.fecha_entrega) - new Date(b.fecha_entrega));
  const orden = []; let aqui = domRuta.coords[LOCAL_DIRECCION];
  // Lo que ya recogió (en camino) va primero
  const resto = pendientes.filter(d=> d.envio_estado === 'en_camino').concat(pendientes.filter(d=> d.envio_estado !== 'en_camino'));
  while(resto.length){
    const t0 = new Date(resto[0].fecha_entrega).getTime();
    const ventana = resto.filter(d=> d.envio_estado === resto[0].envio_estado && new Date(d.fecha_entrega).getTime() - t0 <= 60 * 60000);
    let mejor = ventana[0];
    if(aqui){ let m = Infinity; ventana.forEach(d=>{ const c = domRuta.coords[dirCompleta(d)]; if(c){ const x = distKm(aqui, c); if(x < m){ m = x; mejor = d; } } }); }
    orden.push(mejor.id); resto.splice(resto.indexOf(mejor), 1);
    aqui = domRuta.coords[dirCompleta(mejor)] || aqui;
  }
  domRuta.orden = orden; domRuta.calculando = false;
  pintarDomicilios();
}
function cargarLeaflet(){
  if(window.L && window.L.map) return Promise.resolve();
  if(cargarLeaflet.p) return cargarLeaflet.p;
  cargarLeaflet.p = new Promise((ok, mal)=>{
    const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css'; document.head.appendChild(css);
    const js = document.createElement('script'); js.src = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js'; js.onload = ok; js.onerror = mal; document.head.appendChild(js);
  });
  return cargarLeaflet.p;
}
async function pintarMapaRuta(pend){
  const cont = document.getElementById('dom-mapa'); if(!cont) return;
  try { await cargarLeaflet(); } catch(e){ cont.innerHTML = '<div class="hint" style="margin:0;">No se pudo cargar el mapa.</div>'; return; }
  cont.innerHTML = '';
  const mapa = L.map(cont, { zoomControl: true, attributionControl: true });
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(mapa);
  const puntos = [];
  const local = domRuta.coords[LOCAL_DIRECCION];
  if(local){ L.marker(local, { icon: L.divIcon({ className: 'dom-pin local', html: 'C', iconSize: [28, 28] }) }).addTo(mapa).bindPopup('Connie (local)'); puntos.push(local); }
  domRuta.orden.forEach((id, i)=>{
    const d = pend.find(x=> x.id === id); if(!d) return;
    const c = domRuta.coords[dirCompleta(d)]; if(!c) return;
    const hora = new Date(d.fecha_entrega).toLocaleTimeString('es-MX', { hour:'numeric', minute:'2-digit' });
    L.marker(c, { icon: L.divIcon({ className: 'dom-pin', html: String(i + 1), iconSize: [28, 28] }) }).addTo(mapa)
      .bindPopup(`<b>${i + 1}. ${escHtml(d.recibe_nombre || d.nombre_cliente || '')}</b><br>${escHtml(hora)} · ${escHtml(d.direccion || '')}`);
    puntos.push(c);
  });
  if(puntos.length > 1) L.polyline(puntos, { color: '#3D3A2F', weight: 3, opacity: .7, dashArray: '6 6' }).addTo(mapa);
  if(puntos.length) mapa.fitBounds(L.latLngBounds(puntos).pad(0.2)); else mapa.setView([24.8, -107.39], 12);
}

// ---------- Pago del pedido: cuánto lleva pagado y cobro en efectivo por Envíos ----------
function htmlPagoPedido(d, falta){
  const total = Number(d.total_pedido) || 0, pagado = Math.max(0, total - falta);
  const efe = Array.isArray(d.efectivo) ? d.efectivo : [];
  const lineasEfe = efe.map(e=> `<div class="dom-efe">Recibido en efectivo por Envíos: <b>${fmtDinero(e.monto)}</b>${e.liquidado_at ? ' · ya entregado' : ` <button type="button" class="dom-link" onclick="domDeshacerEfectivo(${e.id})">Deshacer</button>`}</div>`).join('');
  const form = domCobrando === d.id ? `<div class="dom-cobro">
      <label>¿Cuánto efectivo recibiste?</label>
      <div class="dom-cobro-f"><input type="text" inputmode="decimal" id="dom-cobro-monto" value="${falta}" class="mini-input">
        <button type="button" class="primary" onclick="domGuardarEfectivo(${d.id})">Guardar</button>
        <button type="button" class="btn-secundario" onclick="domCobrando=null; pintarDomicilios()">Cancelar</button></div>
      <div class="msg" id="dom-cobro-msg"></div></div>` : '';
  return `<div class="dom-linea dom-pago"><small>Pago del pedido</small>
      ${falta > 0.009 ? `<div class="dom-pago-f"><span>Total ${fmtDinero(total)}</span><span>Ya pagó ${fmtDinero(pagado)}</span><b>Falta ${fmtDinero(falta)}</b></div>` : `<div><b>Pagado completo</b> · ${fmtDinero(total)}</div>`}
      ${lineasEfe}
      ${falta > 0.009 && domCobrando !== d.id ? `<div class="dom-botones"><button type="button" class="dom-btn" onclick="domCobrando=${d.id}; pintarDomicilios()">Recibí efectivo</button></div>` : ''}
      ${form}</div>`;
}
async function domGuardarEfectivo(id){
  const msg = document.getElementById('dom-cobro-msg');
  const monto = Number(String(document.getElementById('dom-cobro-monto').value || '').replace(/[^\d.]/g, ''));
  if(!(monto > 0)){ msg.className = 'msg err'; msg.textContent = 'Escribe cuánto recibiste.'; return; }
  const { error } = await sb.rpc('envio_cobrar_efectivo', { p_id: id, p_monto: monto });
  if(error){ msg.className = 'msg err'; msg.textContent = error.message; return; }
  domCobrando = null;
  cargarDomicilios();
}
async function domDeshacerEfectivo(efId){
  if(!confirm('¿Quitar este cobro en efectivo?')) return;
  const { error } = await sb.rpc('envio_efectivo_deshacer', { p_efectivo_id: efId });
  if(error){ alert(error.message); return; }
  cargarDomicilios();
}
async function domLiquidarEfectivo(){
  const ids = domEfectivo.map(e=> e.id);
  if(!ids.length) return;
  if(!confirm('¿Ese efectivo ya te lo entregó o ya lo descontaste de su pago?')) return;
  const { error } = await sb.rpc('envio_efectivo_liquidar', { p_ids: ids });
  if(error){ alert('No se pudo guardar: ' + error.message); return; }
  cargarDomicilios();
}

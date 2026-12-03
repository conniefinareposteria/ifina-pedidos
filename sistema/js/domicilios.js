// Domicilios: lo que se le debe al repartidor por los viajes.
// El servicio a domicilio NO es del negocio: se le cobra al cliente y se le pasa completo al repartidor.
//  · Directora: ve todos los domicilios de la semana, cuánto se le debe y marca lo que ya le pagó (a Pedro o a quien hizo el viaje).
//  · Repartidor: ve sus servicios con cliente, teléfono, dirección y el pedido. No cobra el pedido;
//    si el cliente le pagó directo el viaje, lo marca para que no se le pague dos veces.
// Datos: funciones domicilios_lista y domicilio_marcar (sql/052).

let domDatos = [];
let domSel = new Set();
const esDirDom = () => rolActual === 'director';

function abrirDomicilios(){
  activarVistaDirectora('tab-domicilios', 'view-domicilios');
  if(!document.getElementById('dom-desde').value) rangoDomicilios('semana');
  else cargarDomicilios();
}
function rangoDomicilios(tipo){
  const hoy = new Date();
  const lunes = new Date(hoy); lunes.setDate(hoy.getDate() - ((hoy.getDay() + 6) % 7));
  let desde = lunes, hasta = new Date(lunes); hasta.setDate(lunes.getDate() + 6);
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
  if(!desde || !hasta || hasta < desde){ cont.innerHTML = '<div class="empty">Escoge las fechas.</div>'; return; }
  cont.innerHTML = '<div class="loading">Cargando...</div>';
  const { data, error } = await sb.rpc('domicilios_lista', { desde, hasta });
  if(error){ cont.innerHTML = `<div class="empty">No se pudieron cargar: ${escHtml(error.message)}</div>`; return; }
  domDatos = data || []; domSel = new Set();
  pintarDomicilios();
}

const domEstadoTxt = d => d.domicilio_estado === 'pagado' ? `Pagado${d.domicilio_pagado_a ? ' a ' + d.domicilio_pagado_a : ''}${d.domicilio_pagado_at ? ' · ' + fechaDia(d.domicilio_pagado_at) : ''}`
  : d.domicilio_estado === 'cobrado' ? 'Lo cobró del cliente' : 'Pendiente de pagar';

function pintarDomicilios(){
  const cont = document.getElementById('dom-contenido');
  const L = domDatos;
  if(!L.length){ cont.innerHTML = '<div class="empty">No hay domicilios en estas fechas.</div>'; return; }
  const suma = f => L.filter(f).reduce((a, d)=> a + (Number(d.domicilio_costo) || 0), 0);
  const total = suma(()=> true), pagado = suma(d=> d.domicilio_estado === 'pagado'), cobrado = suma(d=> d.domicilio_estado === 'cobrado');
  const pendiente = suma(d=> d.domicilio_estado === 'pendiente');
  const sinCosto = L.filter(d=> !(Number(d.domicilio_costo) > 0)).length;
  // Por día
  const dias = {};
  L.forEach(d=>{ const f = fechaStrDesdeDate(new Date(d.fecha_entrega)); (dias[f] = dias[f] || []).push(d); });
  const bloques = Object.keys(dias).sort().map(f=>{
    const nombreDia = new Date(f + 'T12:00:00').toLocaleDateString('es-MX', { weekday:'long', day:'numeric', month:'long' });
    return `<h3 class="hz-h2 dom-dia">${nombreDia.charAt(0).toUpperCase() + nombreDia.slice(1)} <span class="hint" style="margin:0; font-family:inherit;">· ${dias[f].length} ${dias[f].length === 1 ? 'domicilio' : 'domicilios'}</span></h3>
      <div class="dom-grid">${dias[f].map(tarjetaDomicilio).join('')}</div>`;
  }).join('');
  const quien = esDirDom();
  cont.innerHTML = `
    <div class="res-kpis">
      <div><small>Domicilios</small><b>${L.length}</b><span class="res-cambio">${sinCosto ? sinCosto + ' sin costo capturado' : 'todos con costo'}</span></div>
      <div><small>Total de servicios</small><b>${fmtDinero(total)}</b><span class="res-cambio">lo que costaron los viajes</span></div>
      <div><small>Ya pagado / lo cobró él</small><b>${fmtDinero(pagado + cobrado)}</b><span class="res-cambio">${fmtDinero(pagado)} pagado · ${fmtDinero(cobrado)} del cliente</span></div>
      <div><small>${quien ? 'Le debes' : 'Te deben'}</small><b>${fmtDinero(pendiente)}</b><span class="res-cambio">pendiente de pagar</span></div>
    </div>
    ${quien && pendiente > 0 ? `<div class="hz-card dom-pagar">
      <div><b>Marcar como pagado</b><div class="hint" style="margin:2px 0 0;">Selecciona los servicios (o "todos los pendientes") y a quién se le depositó.</div></div>
      <div class="dom-pagar-form"><input type="text" id="dom-pagado-a" placeholder="¿A quién? (Pedro)" maxlength="60">
        <button type="button" class="btn-secundario" onclick="domSeleccionarPendientes()">Todos los pendientes</button>
        <button type="button" class="primary" id="dom-btn-pagar" onclick="domMarcarPagado()">Marcar pagado (<span id="dom-n-sel">0</span>)</button></div>
      <div class="msg" id="dom-msg"></div></div>` : '<div class="msg" id="dom-msg"></div>'}
    ${bloques}
    <div class="hint" style="margin:12px 0 0;">${quien ? 'El servicio a domicilio no cuenta como venta: es del repartidor.' : 'El pedido lo paga el cliente a Connie; tú solo cobras tu servicio si el cliente te lo da directo. Si te lo pagó, márcalo con "Me lo pagó el cliente".'}</div>
`;
  actualizarSelDom();
}
function tarjetaDomicilio(d){
  const hora = new Date(d.fecha_entrega).toLocaleTimeString('es-MX', { hour:'numeric', minute:'2-digit' });
  const prod = d.categoria === 'pastel' ? `Pastel ${formatNombre(d.tamano_o_sabor).toLowerCase()} ${formatNombre(d.sabor)}` : ({ cupcake:'Cupcakes', individual:'Cuchareables', panque:'Panqués' }[d.categoria] || formatNombre(d.categoria || '')) + (d.sabor ? ': ' + d.sabor : '');
  const tel = t => t ? `<a href="tel:${escHtml(String(t).replace(/\D/g, ''))}">${escHtml(t)}</a>` : '';
  const mapa = d.direccion ? `<a href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(d.direccion + ', Culiacán')}" target="_blank" rel="noopener">Ver mapa</a>` : '';
  const costo = Number(d.domicilio_costo) || 0;
  const quien = esDirDom();
  let accion = '';
  if(quien){
    accion = d.domicilio_estado === 'pendiente'
      ? `<button type="button" class="btn-secundario" onclick="domMarcar([${d.id}], 'cobrado')">Lo cobró del cliente</button>`
      : `<button type="button" class="btn-secundario" onclick="domMarcar([${d.id}], 'pendiente')">Deshacer</button>`;
  } else if(d.domicilio_estado === 'pendiente'){
    accion = `<button type="button" class="primary" onclick="domMarcar([${d.id}], 'cobrado')">Me lo pagó el cliente</button>`;
  } else if(d.domicilio_estado === 'cobrado'){
    accion = `<button type="button" class="btn-secundario" onclick="domMarcar([${d.id}], 'pendiente')">Deshacer</button>`;
  }
  const chk = quien && d.domicilio_estado === 'pendiente' && costo > 0
    ? `<label class="dom-sel"><input type="checkbox" class="dom-chk" data-id="${d.id}" ${domSel.has(d.id) ? 'checked' : ''} onchange="domToggle(${d.id}, this.checked)"> Seleccionar</label>` : '';
  return `<div class="hz-card dom-card">
    <div class="dom-top"><div><b class="dom-hora">${hora}</b>${d.domicilio_quien ? `<span class="hz-mini"> · lleva ${escHtml(d.domicilio_quien)}</span>` : ''}</div>
      <div class="dom-costo">${costo > 0 ? fmtDinero(costo) : '<span class="hz-mini">sin costo</span>'}</div></div>
    <span class="hz-etq ${d.domicilio_estado === 'pendiente' ? 'esp' : 'ok'}">${escHtml(domEstadoTxt(d))}</span>
    <div class="dom-linea"><small>Entregar a</small><b>${escHtml(d.recibe_nombre || d.nombre_cliente || '')}</b> ${tel(d.recibe_telefono || d.telefono)}
      ${d.recibe_nombre ? `<div class="hz-mini">Pidió: ${escHtml(d.nombre_cliente || '')} ${tel(d.telefono)}</div>` : ''}</div>
    <div class="dom-linea"><small>Dirección</small>${escHtml(d.direccion || 'Sin dirección')} ${mapa}</div>
    <div class="dom-linea"><small>Pedido${d.folio ? ' ' + folioPed(d.folio) : ''}</small>${escHtml(prod)}
      <div class="hz-mini">Total ${fmtDinero(d.total_pedido)} · ${Number(d.falta) > 0 ? 'falta ' + fmtDinero(d.falta) : 'pagado'}${d.entregado ? ' · entregado' : ''}</div>
      ${d.notas ? `<div class="hz-mini">${escHtml(d.notas)}</div>` : ''}</div>
    ${chk || accion ? `<div class="dom-acc">${chk}${accion}</div>` : ''}
  </div>`;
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

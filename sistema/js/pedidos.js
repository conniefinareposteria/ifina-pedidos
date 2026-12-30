// Pedidos (directora y producción): lista por día, repartidor, editar, pagos, eliminados y hoja impresa.

function cambiarRangoPedidos(){
  const rango = document.getElementById('filtro-rango').value;
  document.getElementById('filtro-fechas-wrap').style.display = rango === 'personalizado' ? 'flex' : 'none';
  cargarPedidos();
}
function resumenPedidoCorto(p){
  if(p.categoria === 'pastel'){
    const cor = textoCorona(p);
    return `Pastel ${formatNombre(p.tamano_o_sabor)}${p.sabor ? ' de ' + formatNombre(p.sabor) : ''}${cor ? ', ' + cor.toLowerCase() : ''}`;
  }
  const tipo = {cupcake:'Cupcakes', individual:'Cuchareables', panque:'Panqués', rosca:'Roscas'}[p.categoria] || p.categoria;
  return `${tipo}: ${p.sabor || ''}`;
}
function armarTextoRepartidor(fechaTitulo, pedidos){
  const lineas = [];
  lineas.push(`🛵 *Domicilios — ${fechaTitulo}*`);
  lineas.push(`${pedidos.length} ${pedidos.length === 1 ? 'entrega' : 'entregas'}`);
  pedidos.forEach((p, i)=>{
    const hora = p.fecha_entrega ? new Date(p.fecha_entrega).toLocaleTimeString('es-MX',{hour:'2-digit',minute:'2-digit'}) : '';
    const falta = faltaDe(p);
    lineas.push('');
    if(p.recibe_nombre){
      lineas.push(`*${i+1}. Entregar a: ${p.recibe_nombre}*${hora ? ' — ' + hora : ''}`);
      if(p.recibe_telefono) lineas.push(`📞 ${p.recibe_telefono}`);
      lineas.push(`👤 Pidió: ${p.nombre_cliente || 'Sin nombre'}${p.telefono ? ' (' + p.telefono + ')' : ''}${parteGrupo(p) ? ' · ' + parteGrupo(p).toLowerCase() : ''}`);
    } else {
      lineas.push(`*${i+1}. ${p.nombre_cliente || 'Sin nombre'}*${parteGrupo(p) ? ' (' + parteGrupo(p).toLowerCase() + ')' : ''}${hora ? ' — ' + hora : ''}`);
      if(p.telefono) lineas.push(`📞 ${p.telefono}`);
    }
    lineas.push(`📍 ${p.direccion || 'Sin dirección, confirmar con la clienta'}`);
    lineas.push(`🎂 ${resumenPedidoCorto(p)}`);
    lineas.push(falta > 0 ? `💵 Cobrar ${fmtDinero(falta)}` : '✅ Ya está pagado, no cobrar');
    if(p.notas) lineas.push(`📝 ${p.notas}`);
  });
  return lineas.join('\n');
}
async function copiarRepartidor(texto, btn){
  let ok = false;
  try{
    await navigator.clipboard.writeText(texto);
    ok = true;
  } catch(e){
    const ta = document.createElement('textarea');
    ta.value = texto;
    ta.setAttribute('readonly','');
    ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, texto.length);
    try{ ok = document.execCommand('copy'); }catch(e2){}
    document.body.removeChild(ta);
  }
  const original = btn.dataset.original || btn.innerHTML;
  btn.dataset.original = original;
  if(ok){
    btn.classList.add('copiado');
    btn.innerHTML = '✓ Copiado, ya lo puedes pegar en WhatsApp';
  } else {
    btn.innerHTML = 'No se pudo copiar, intenta de nuevo';
  }
  setTimeout(()=>{ btn.classList.remove('copiado'); btn.innerHTML = original; }, 2500);
}
async function cargarPedidos(){
  const cont = document.getElementById('lista-contenido');
  revisarEntregadosViejos();
  document.getElementById('btn-imprimir-semana').style.display = puede('pedidos_imprimir') ? 'inline-block' : 'none';
  cont.className = 'loading';
  cont.textContent = 'Cargando pedidos...';

  let q = sb.from('pedidos').select('*').order('fecha_entrega', {ascending:true});

  const nombre = document.getElementById('filtro-nombre').value.trim();
  // Folio (P-12, p12 o solo 12): se busca en todas las fechas
  const mFolio = nombre.match(/^p?\s*-?\s*(\d+)$/i);
  if(mFolio) q = q.eq('folio', Number(mFolio[1]));
  else if(nombre) q = q.ilike('nombre_cliente', `%${nombre}%`);

  const categoria = document.getElementById('filtro-categoria').value;
  if(categoria) q = q.eq('categoria', categoria);

  const rango = mFolio ? 'todos' : document.getElementById('filtro-rango').value;
  if(rango === 'proximos'){
    const h = new Date();
    q = q.gte('fecha_entrega', new Date(h.getFullYear(), h.getMonth(), h.getDate()).toISOString());
  } else if(rango === 'personalizado'){
    const desde = document.getElementById('filtro-desde').value;
    const hasta = document.getElementById('filtro-hasta').value;
    if(desde) q = q.gte('fecha_entrega', desde + 'T00:00:00');
    if(hasta) q = q.lte('fecha_entrega', hasta + 'T23:59:59');
  }

  const { data, error } = await q;

  if(error){
    cont.className = 'empty';
    cont.textContent = 'No se pudieron cargar los pedidos: ' + error.message;
    return;
  }
  if(!data || data.length===0){
    cont.className = 'empty';
    cont.textContent = 'Todavía no hay pedidos capturados.';
    return;
  }

  pintarPedidosPorDia(data, cont);
}
// Directora: pedidos de días pasados que ya están pagados completos pero nunca se marcaron como entregados
// (domicilio, recoger en casa…). Los que tienen saldo NO se tocan: siguen como pendientes de pago.
let entViejosAt = 0;
async function revisarEntregadosViejos(forzar){
  if(!forzar && Date.now() - entViejosAt < 120000) return;
  entViejosAt = Date.now();
  const box = document.getElementById('entregados-viejos'); if(!box) return;
  if(!puede('pedidos_editar')){ box.style.display = 'none'; return; }
  const h = new Date();
  const hoy0 = new Date(h.getFullYear(), h.getMonth(), h.getDate()).toISOString();
  const { data, error } = await traerTodas(()=> sb.from('pedidos').select('*').or('entregado.is.null,entregado.eq.false').lt('fecha_entrega', hoy0));
  if(error || !data){ box.style.display = 'none'; return; }
  const n = data.filter(p=> faltaDe(p) <= 0.009 && !(Number(p.transf_pendiente) > 0)).length;
  if(!n){ box.style.display = 'none'; return; }
  box.style.display = 'block';
  box.innerHTML = `<div class="hint" style="margin:0 0 12px; padding:10px 12px; border:1px solid var(--borde, #ddd); border-radius:10px;">
    ${n === 1 ? 'Hay <b>1</b> pedido de días pasados ya pagado que no se marcó como entregado.' : `Hay <b>${n}</b> pedidos de días pasados ya pagados que no se marcaron como entregados.`}
    Los que tienen saldo pendiente no se tocan.
    <div style="margin-top:8px;"><button type="button" class="btn-secundario" onclick="marcarEntregadosViejos(this)">Marcar entregados (${n})</button></div></div>`;
}
async function marcarEntregadosViejos(btn){
  if(!confirm('¿Marcar como entregados los pedidos de días pasados que ya están pagados completos?\n\nLos que deben algo se quedan igual, como pendientes de pago.')) return;
  btn.disabled = true; btn.textContent = 'Guardando…';
  const { data, error } = await sb.rpc('pedidos_marcar_entregados_pagados');
  if(error){ btn.disabled = false; btn.textContent = 'No se pudo: ' + error.message; return; }
  alert(`Listo: ${data} ${data === 1 ? 'pedido marcado' : 'pedidos marcados'} como entregados.`);
  revisarEntregadosViejos(true);
  cargarPedidos();
}
function pintarPedidosPorDia(data, cont){
  const grupos = {};
  data.forEach(p=>{
    const d = p.fecha_entrega ? new Date(p.fecha_entrega) : null;
    const key = d ? d.toLocaleDateString('es-MX', {weekday:'long', day:'numeric', month:'long'}) : 'Sin fecha';
    if(!grupos[key]) grupos[key] = [];
    grupos[key].push(p);
  });

  const esc = escHtml;
  const dinero = fmtDinero;

  cont.className = '';
  cont.innerHTML = '';
  // Dentro de cada día, los pedidos van en orden alfabético por nombre del cliente
  Object.values(grupos).forEach(lista=> lista.sort(compararPedidosNombre));
  Object.keys(grupos).forEach(fecha=>{
    const g = document.createElement('div');
    g.className = 'day-group';

    // Totales del día (como en la hoja de seguimiento)
    const cobrado = { efectivo:0, transferencia:0, tarjeta:0 };
    let totalDia = 0, faltaDia = 0;
    grupos[fecha].forEach(p=>{
      const total = totalPagarDe(p);
      const pagado = pagadoDe(p);
      totalDia += total;
      faltaDia += Math.max(0, total - pagado);
      if(p.metodo_pago && mt(p.metodo_pago) in cobrado) cobrado[mt(p.metodo_pago)] += Number(p.anticipo)||0;
      if(p.metodo_entrega && mt(p.metodo_entrega) in cobrado) cobrado[mt(p.metodo_entrega)] += Number(p.pago_entrega)||0;
      pagosDe(p).forEach(x=>{ if(mt(x.metodo) in cobrado) cobrado[mt(x.metodo)] += Number(x.monto)||0; });
    });

    let filas = '';
    grupos[fecha].forEach((p, idx)=>{
      const hora = p.fecha_entrega ? new Date(p.fecha_entrega).toLocaleTimeString('es-MX',{hour:'2-digit',minute:'2-digit'}) : '';
      const producto = {pastel:'Pastel', cupcake:'Cupcakes', individual:'Cuchareables', panque:'Panqués', rosca:'Roscas'}[p.categoria] || p.categoria;
      const tamano = p.categoria === 'pastel' ? formatNombre(p.tamano_o_sabor) : '—';
      const sabor = p.categoria === 'pastel' ? formatNombre(p.sabor) + (textoCorona(p) ? ' · ' + textoCorona(p) : '') + (p.decorado ? ' · Decorado' : '') : (p.sabor || '');
      const entrega = p.entrega === 'domicilio' ? 'Domicilio'
        : p.entrega === 'casa' ? 'Recoger en casa'
        : 'Recoge en local';
      const direccion = p.entrega === 'domicilio' && p.direccion ? `<span class="sub">${esc(p.direccion)}</span>` : '';
      const total = totalPagarDe(p);
      const pagado = pagadoDe(p);
      const falta = Math.max(0, total - pagado);
      const metodos = [Number(p.anticipo) > 0 ? p.metodo_pago : '', Number(p.pago_entrega) > 0 ? p.metodo_entrega : '', ...pagosDe(p).map(x=>x.metodo)].filter(Boolean).map(formatNombre);
      const metodo = metodos.length ? `<span class="sub">${esc([...new Set(metodos)].join(' + '))}</span>` : '';
      // Falta por pagar y paga (o va a pagar) por transferencia: liga directa al chat del cliente pidiendo el comprobante
      const porTransf = falta > 0 && !p.entregado && (!metodos.length || [p.metodo_pago, p.metodo_entrega, ...pagosDe(p).map(x=> x.metodo)].some(m=> /transfer/i.test(m || '')));
      const waCobro = porTransf && puede('pedidos_editar') ? waComprobanteHtml(p, producto, tamano) : '';
      const porConfirmar = Number(p.transf_pendiente) > 0 ? `<span class="sub"><b>Transferencia por confirmar ${dinero(p.transf_pendiente)}</b></span>` : '';
      const faltaHtml = (falta <= 0 ? '<span class="falta-ok">✓ Pagado</span>' : `<span class="falta-pend">${dinero(falta)}</span>`) + porConfirmar + (p.entregado ? '<span class="sub">Entregado</span>' : '') + waCobro;

      pedidosPorId[p.id] = p;
      filas += `
        <tr>
          ${puede('pedidos_editar') ? `<td class="c"><button type="button" class="btn-editar-fila" onclick="event.stopPropagation(); elegirAccionPedido(${Number(p.id)})">Editar</button></td>` : ''}
          <td class="num">${idx+1}</td>
          <td class="nombre">${esc(p.nombre_cliente || 'Sin nombre')}${p.folio ? `<span class="sub">Folio ${folioPed(p.folio)}</span>` : ''}${parteGrupo(p) ? `<span class="sub"><b>${parteGrupo(p)}</b></span>` : ''}${p.recibe_nombre ? `<span class="sub">Recibe: ${esc(p.recibe_nombre)}${p.recibe_telefono ? ' · ' + esc(p.recibe_telefono) : ''}</span>` : ''}</td>
          <td class="nowrap">${esc(p.telefono || '')}</td>
          <td class="nowrap">${producto}</td>
          <td class="nowrap">${esc(tamano)}</td>
          <td class="det">${esc(sabor)}${p.decorado && p.decorado_descripcion ? `<span class="sub">${esc(p.decorado_descripcion)}</span>` : ''}</td>
          <td class="nowrap">${hora}</td>
          <td class="nowrap">${entrega}${direccion}</td>
          <td class="dinero">${dinero(total)}${domicilioDe(p) > 0 ? `<span class="sub">incluye domicilio ${dinero(domicilioDe(p))}</span>` : (p.entrega === 'domicilio' && !Number(p.domicilio_costo) ? '<span class="sub">falta el costo del domicilio</span>' : '')}</td>
          <td class="dinero">${dinero(pagado)}${metodo}</td>
          <td class="dinero">${faltaHtml}</td>
          <td class="coment">${esc(p.notas || '')}</td>
        </tr>`;
    });

    g.innerHTML = `
      <h3>${fecha.charAt(0).toUpperCase() + fecha.slice(1)}</h3>
      ${puede('ver_dinero') ? `<div class="resumen-dia">
        <span>Efectivo <b>${dinero(cobrado.efectivo)}</b></span>
        <span>Transferencia <b>${dinero(cobrado.transferencia)}</b></span>
        <span>Tarjeta <b>${dinero(cobrado.tarjeta)}</b></span>
        <span>Total <b>${dinero(totalDia)}</b></span>
        <span>Falta pago <b>${dinero(faltaDia)}</b></span>
      </div>` : ''}
      <div class="tabla-wrap">
        <table class="tabla-pedidos">
          <thead>
            <tr>
              ${puede('pedidos_editar') ? '<th></th>' : ''}<th>No.</th><th>Nombre</th><th>Teléfono</th><th>Producto</th><th>Tamaño</th><th>Sabor / detalle</th>
              <th>Hora</th><th>Entrega</th><th class="dinero">Total</th><th class="dinero">Pagó</th><th class="dinero">Falta</th><th>Comentarios</th>
            </tr>
          </thead>
          <tbody>${filas}</tbody>
        </table>
      </div>`;

    const domicilios = grupos[fecha].filter(p => p.entrega === 'domicilio');
    if(domicilios.length){
      const tituloDia = fecha.charAt(0).toUpperCase() + fecha.slice(1);
      const textoRep = armarTextoRepartidor(tituloDia, domicilios);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn-repartidor';
      btn.innerHTML = `🛵 Copiar domicilios para el repartidor (${domicilios.length})`;
      btn.onclick = () => copiarRepartidor(textoRep, btn);
      g.appendChild(btn);
    }
    if(puede('pedidos_imprimir')){
      const bi = document.createElement('button');
      bi.type = 'button';
      bi.className = 'btn-repartidor';
      bi.style.marginLeft = '8px';
      bi.textContent = 'Imprimir';
      const lista = grupos[fecha].slice(), tituloImp = fecha.charAt(0).toUpperCase() + fecha.slice(1);
      bi.onclick = () => imprimirPedidosDia(tituloImp, lista);
      g.appendChild(bi);
    }
    cont.appendChild(g);
  });
}
// ---------- Editar pedido: se abre en el mismo formulario de Nuevo pedido (nuevo-pedido.js) ----------
const pedidosPorId = {};
function abrirEditarPedido(id){
  if(!puede('pedidos_editar')) return; // Producción solo puede ver
  const p = pedidosPorId[id];
  if(p) editarPedidoEnFormulario(p);
}
// ---------- Pedidos eliminados (solo directora) ----------
async function abrirEliminados(){
  activarVistaDirectora('tab-lista', 'view-eliminados');
  const cont = document.getElementById('eliminados-contenido');
  cont.className = 'loading'; cont.textContent = 'Cargando...';
  const { data, error } = await sb.from('pedidos_eliminados').select('*').order('eliminado_at', {ascending:false}).limit(200);
  if(error){ cont.className = 'empty'; cont.textContent = 'No se pudieron cargar: ' + error.message + ' (revisa que ya se haya corrido el SQL).'; return; }
  if(!data || !data.length){ cont.className = 'empty'; cont.textContent = 'No hay pedidos eliminados.'; return; }
  cont.className = ''; cont.innerHTML = '';
  data.forEach(e=>{
    const p = e.pedido || {};
    const producto = {pastel:'Pastel', cupcake:'Cupcakes', individual:'Cuchareables', panque:'Panqués', rosca:'Roscas'}[p.categoria] || p.categoria || '';
    const det = p.categoria === 'pastel' ? [formatNombre(p.tamano_o_sabor), formatNombre(p.sabor)].filter(Boolean).join(' · ') : (p.sabor || '');
    const entrega = p.fecha_entrega ? new Date(p.fecha_entrega).toLocaleString('es-MX', {weekday:'short', day:'numeric', month:'short', hour:'2-digit', minute:'2-digit'}) : 'Sin fecha';
    const borrado = new Date(e.eliminado_at).toLocaleString('es-MX', {day:'numeric', month:'short', hour:'2-digit', minute:'2-digit'});
    const card = document.createElement('div');
    card.className = 'elim-card';
    card.innerHTML = `<div class="el-info"><b>${escHtml(p.nombre_cliente || 'Sin nombre')}</b> · ${escHtml(fmtDinero(p.precio))}<br>
      ${escHtml(producto)}${det ? ' — ' + escHtml(det) : ''}<br>
      Entrega: ${escHtml(entrega)}<br>
      <span style="color:var(--muted); font-size:12.5px;">Borrado el ${escHtml(borrado)}</span></div>`;
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'primary'; btn.textContent = 'Recuperar';
    btn.onclick = () => recuperarPedido(e, btn);
    card.appendChild(btn);
    cont.appendChild(card);
  });
}
async function recuperarPedido(e, btn){
  const p = e.pedido || {};
  if(!confirm(`¿Recuperar el pedido de ${p.nombre_cliente || 'este cliente'}?`)) return;
  btn.disabled = true; btn.textContent = 'Recuperando...';
  const { error } = await sb.rpc('recuperar_pedido', { eliminado_id: e.id });
  if(error){ btn.disabled = false; btn.textContent = 'Recuperar'; alert('No se pudo recuperar: ' + error.message); return; }
  abrirEliminados();
}
// ---------- Editar / ingresar pago de un pedido (directora) ----------
let pedidoAccion = null;
let pgMetodo = null;
function elegirAccionPedido(id){
  if(!puede('pedidos_editar')) return;
  const p = pedidosPorId[id]; if(!p) return;
  pedidoAccion = p;
  document.getElementById('acc-titulo').textContent = p.nombre_cliente || 'Pedido';
  const tot = totalPagarDe(p), falta = faltaDe(p);
  document.getElementById('acc-sub').textContent = detallePedidoPOS(p) + ' · Total ' + fmtDinero(tot) + (falta > 0 ? ' · Falta ' + fmtDinero(falta) : ' · Pagado');
  abrirModal('acc');
}
function accionEditarPedido(){ cerrarModal('acc'); if(pedidoAccion) abrirEditarPedido(pedidoAccion.id); }
function accionRegistrarPago(){
  cerrarModal('acc');
  const p = pedidoAccion; if(!p) return;
  const tot = totalPagarDe(p), pag = pagadoDe(p), falta = Math.max(0, tot - pag);
  document.getElementById('pg-titulo').textContent = 'Ingresar pago — ' + (p.nombre_cliente || 'Pedido');
  document.getElementById('pg-sub').textContent = detallePedidoPOS(p) + (p.fecha_entrega ? ' · para el ' + new Date(p.fecha_entrega).toLocaleDateString('es-MX',{weekday:'long', day:'numeric', month:'long'}) : '');
  document.getElementById('pg-total').textContent = fmtDinero(tot);
  document.getElementById('pg-total-nota').textContent = domicilioDe(p) > 0 ? `Pedido ${fmtDinero(Number(p.precio)||0)} + domicilio ${fmtDinero(domicilioDe(p))}` : '';
  document.getElementById('pg-pagado').textContent = fmtDinero(pag);
  document.getElementById('pg-falta').textContent = falta > 0 ? fmtDinero(falta) : '✓ $0';
  const hist = [];
  if(Number(p.anticipo) > 0) hist.push(`Anticipo ${fmtDinero(p.anticipo)}${p.metodo_pago ? ' (' + formatNombre(p.metodo_pago) + ')' : ''}`);
  pagosDe(p).forEach(x=> hist.push(`${fmtDinero(x.monto)} (${formatNombre(x.metodo)}) el ${new Date(x.fecha).toLocaleDateString('es-MX',{day:'numeric', month:'short'})}`));
  if(Number(p.pago_entrega) > 0) hist.push(`${fmtDinero(p.pago_entrega)} al entregar (${formatNombre(p.metodo_entrega || '')})`);
  document.getElementById('pg-historial').textContent = hist.length ? 'Pagos anteriores: ' + hist.join(' · ') : 'Todavía no hay pagos registrados.';
  document.getElementById('pg-monto').value = falta > 0 ? falta : '';
  pgOtros = []; pgOtrosSel = new Set(); pgAbierto = false; pgBusqueda = ''; pintarPgOtros();
  pgMetodo = null;
  document.querySelectorAll('#pg-metodos .chip').forEach(c=>c.classList.remove('selected'));
  compPG.reset(); compPG.mostrar(false);
  document.getElementById('pg-msg').className = 'msg';
  abrirModal('pg');
}
// ---------- Un mismo pago para varios pedidos del mismo cliente (ej. 3 pasteles de días distintos en una transferencia) ----------
let pgOtros = [], pgOtrosSel = new Set();
function pintarPgOtros(){
  const box = document.getElementById('pg-otros'); if(!box) return;
  if(!pgAbierto){
    box.innerHTML = '<a href="#" class="link-accion" style="margin:0;" onclick="cargarPgOtros(); return false;">+ Agregar otros pedidos a este pago</a>';
    pintarPgReparto(); return;
  }
  const fila = o=> `<label style="display:flex; gap:8px; align-items:flex-start; margin:4px 0; font-weight:400;"><input type="checkbox" ${pgOtrosSel.has(o.id) ? 'checked' : ''} onchange="marcarPgOtro(${o.id}, this.checked)" style="width:auto; margin-top:3px;">
        <span>${escHtml(folioPed(o.folio))} · ${escHtml(o.nombre_cliente || '')} · ${escHtml(detallePedidoPOS(o))} · ${o.fecha_entrega ? new Date(o.fecha_entrega).toLocaleDateString('es-MX', { weekday:'short', day:'numeric', month:'short' }) : ''} · falta <b>${fmtDinero(faltaDe(o))}</b></span></label>`;
  box.innerHTML = '<div class="hint" style="margin:0 0 6px;"><b>Pedidos que deben algo.</b> Marca los que entran en este pago:</div>'
    + (pgOtros.length ? pgOtros.map(fila).join('') : '<div class="hint">No encontré otros pedidos de este cliente con saldo. Búscalo abajo.</div>')
    + `<input id="pg-buscar" type="search" placeholder="Buscar otro pedido: nombre, teléfono o folio" style="margin-top:8px;" value="${escHtml(pgBusqueda)}" oninput="buscarPgOtros(this.value)">`
    + '<div id="pg-buscar-res"></div>';
  pintarPgReparto();
}
let pgAbierto = false, pgBusqueda = '', pgTimerBusqueda = null;
const pgDesde = ()=>{ const d = new Date(); d.setDate(d.getDate() - 60); return d.toISOString(); };
// Primero salen los del mismo cliente: mismo cliente, mismo teléfono o mismo nombre (a veces el cliente está repetido)
async function cargarPgOtros(){
  const p = pedidoAccion; if(!p) return;
  pgAbierto = true; pgBusqueda = '';
  const box = document.getElementById('pg-otros'); box.innerHTML = '<div class="hint">Buscando…</div>';
  const tel = String(p.telefono || '').replace(/\D/g, '').slice(-10);
  const nombre = String(p.nombre_cliente || '').trim().replace(/[%,()]/g, ' ');
  const conds = [];
  if(p.cliente_id) conds.push('cliente_id.eq.' + p.cliente_id);
  if(tel.length === 10) conds.push('telefono.ilike.%' + tel.slice(-7) + '%');
  if(nombre.length >= 4) conds.push('nombre_cliente.ilike."' + nombre.replace(/"/g, '') + '"');
  let data = [];
  if(conds.length){
    const r = await sb.from('pedidos').select('*').neq('id', p.id).gte('fecha_entrega', pgDesde()).or(conds.join(',')).order('fecha_entrega');
    if(r.error){ box.innerHTML = '<div class="hint">No se pudo buscar: ' + escHtml(r.error.message) + '</div>'; return; }
    data = r.data || [];
  }
  pgOtros = data.filter(o=> faltaDe(o) > 0.009);
  pintarPgOtros();
}
// Buscador: cualquier pedido con saldo (por si pagó otra persona)
function buscarPgOtros(txt){
  pgBusqueda = txt;
  clearTimeout(pgTimerBusqueda);
  pgTimerBusqueda = setTimeout(async ()=>{
    const res = document.getElementById('pg-buscar-res'); if(!res) return;
    const t = String(txt || '').trim().replace(/[%,()]/g, ' ');
    if(t.length < 3){ res.innerHTML = ''; return; }
    const dig = t.replace(/\D/g, ''), folio = t.replace(/^p-?/i, '');
    const conds = ['nombre_cliente.ilike."%' + t.replace(/"/g, '') + '%"'];
    if(dig.length >= 4) conds.push('telefono.ilike.%' + dig.slice(-7) + '%');
    if(/^\d+$/.test(folio)) conds.push('folio.eq.' + folio);
    const { data, error } = await sb.from('pedidos').select('*').neq('id', pedidoAccion.id).gte('fecha_entrega', pgDesde()).or(conds.join(',')).order('fecha_entrega').limit(30);
    if(error){ res.innerHTML = '<div class="hint">No se pudo buscar: ' + escHtml(error.message) + '</div>'; return; }
    const ya = new Set(pgOtros.map(o=> o.id));
    const nuevos = (data || []).filter(o=> faltaDe(o) > 0.009 && !ya.has(o.id));
    res.innerHTML = nuevos.length ? nuevos.map(o=> `<a href="#" class="link-accion" style="display:block; margin:4px 0;" onclick="agregarPgOtro(${o.id}); return false;">+ ${escHtml(folioPed(o.folio))} · ${escHtml(o.nombre_cliente || '')} · ${escHtml(detallePedidoPOS(o))} · falta ${fmtDinero(faltaDe(o))}</a>`).join('')
      : '<div class="hint">No hay pedidos con saldo que coincidan.</div>';
    pgResultados = Object.fromEntries((data || []).map(o=> [o.id, o]));
  }, 350);
}
let pgResultados = {};
function agregarPgOtro(id){
  const o = pgResultados[id]; if(!o) return;
  if(!pgOtros.some(x=> x.id === id)) pgOtros.push(o);
  pgBusqueda = '';
  marcarPgOtro(id, true);
  pintarPgOtros();
}
function marcarPgOtro(id, on){
  if(on) pgOtrosSel.add(id); else pgOtrosSel.delete(id);
  const total = pgPedidos().reduce((a, x)=> a + faltaDe(x), 0);
  document.getElementById('pg-monto').value = total > 0 ? Math.round(total * 100) / 100 : '';
  document.getElementById('pg-monto').dispatchEvent(new Event('input', { bubbles:true }));
  pintarPgReparto();
}
// El pedido abierto primero; luego los marcados, por fecha de entrega
const pgPedidos = ()=> pedidoAccion ? [pedidoAccion, ...pgOtros.filter(o=> pgOtrosSel.has(o.id))] : [];
// Reparte el monto: completa cada pedido en orden; el último puede quedar a medias
function repartoPago(monto){
  let resto = Math.round((Number(monto) || 0) * 100) / 100;
  return pgPedidos().map(x=>{ const f = faltaDe(x), m = Math.min(resto, f); resto = Math.round((resto - m) * 100) / 100; return { p: x, monto: m, falta: f }; });
}
function pintarPgReparto(){
  const el = document.getElementById('pg-reparto'); if(!el) return;
  if(!pgOtrosSel.size){ el.innerHTML = ''; return; }
  const monto = Number(document.getElementById('pg-monto').value) || 0;
  const total = pgPedidos().reduce((a, x)=> a + faltaDe(x), 0);
  el.innerHTML = `<b>Deben en total ${fmtDinero(total)} (${pgPedidos().length} pedidos).</b> Así se reparte:<br>`
    + repartoPago(monto).map(r=> `${escHtml(r.p.id === pedidoAccion.id ? 'Este pedido' + (r.p.folio ? ' (' + folioPed(r.p.folio) + ')' : '') : folioPed(r.p.folio) || 'Otro pedido')}: ${fmtDinero(r.monto)} — ${r.monto >= r.falta - 0.009 ? 'queda pagado' : r.monto > 0 ? 'queda pendiente ' + fmtDinero(r.falta - r.monto) : 'no le toca nada'}`).join('<br>')
    + (monto > total + 0.009 ? `<br><b>Ojo: el monto es ${fmtDinero(monto - total)} más de lo que deben.</b>` : '');
}
document.getElementById('pg-monto').addEventListener('input', pintarPgReparto);
document.querySelectorAll('#pg-metodos .chip').forEach(c=> c.addEventListener('click', ()=>{
  pgMetodo = c.dataset.m;
  document.querySelectorAll('#pg-metodos .chip').forEach(x=>x.classList.toggle('selected', x === c));
  compPG.mostrar(pgMetodo === 'transferencia');
}));
// Comprobante obligatorio para pagos por transferencia (transferencias.js)
const compPG = crearComprobante('pg-comprobante', ()=> leerNum('pg-monto'), { campoMonto:'pg-monto', alCerrarConFoto: ()=> guardarPagoPedido(), fechaMinima: ()=> pedidoAccion && pedidoAccion.created_at ? fechaStrDesdeDate(new Date(pedidoAccion.created_at)) : '' });
async function guardarPagoPedido(){
  const p = pedidoAccion; if(!p) return;
  const msg = document.getElementById('pg-msg'); msg.className = 'msg';
  const monto = Number(document.getElementById('pg-monto').value);
  if(!(monto > 0)){ msg.className = 'msg err'; msg.textContent = 'Escribe el monto que pagó.'; return; }
  if(!pgMetodo){ msg.className = 'msg err'; msg.textContent = 'Elige el método de pago.'; return; }
  // Un pago para varios pedidos: se reparte y se guarda en cada uno
  if(pgOtrosSel.size){
    const total = pgPedidos().reduce((a, x)=> a + faltaDe(x), 0);
    if(monto > total + 0.009){ msg.className = 'msg err'; msg.textContent = `El monto (${fmtDinero(monto)}) es más de lo que deben los ${pgPedidos().length} pedidos (${fmtDinero(total)}).`; return; }
    if(pgMetodo === 'transferencia' && !(await compPG.revisarAntesDeGuardar())) return;
    const btn = document.getElementById('pg-guardar'); btn.disabled = true; btn.textContent = 'Guardando...';
    const rTr = compPG.registro;
    const errores = [];
    for(const r of repartoPago(monto)){
      if(!(r.monto > 0)) continue;
      const pagos = [...pagosDe(r.p), { monto: r.monto, metodo: pgMetodo, fecha: new Date().toISOString(), origen: 'sistema', por: rolActual,
        ...(pgMetodo === 'transferencia' && rTr && rTr.id ? { transferencia_id: rTr.id } : {}), ...(r.p.id !== p.id && p.folio ? { pago_conjunto: folioPed(p.folio) } : {}) }];
      const { data, error } = await sb.from('pedidos').update({ pagos }).eq('id', r.p.id).select();
      if(error || !data || !data.length) errores.push(folioPed(r.p.folio) + (error ? ': ' + error.message : ''));
    }
    btn.disabled = false; btn.textContent = 'Guardar pago';
    if(errores.length){ msg.className = 'msg err'; msg.textContent = 'No se guardó en: ' + errores.join(', '); return; }
    if(pgMetodo === 'transferencia') await compPG.vincular({ pedido_id: p.id });
    cerrarModal('pg'); refrescarVistaActual(); return;
  }
  // Transferencia sin confirmar (ej. mismo banco): queda como pago PENDIENTE, ligada al pedido con su foto.
  // No cuenta como pagado hasta que se confirme ("Ya llegó" o Banxico); entonces el pago se registra solo.
  if(pgMetodo === 'transferencia' && !compPG.leyendo && compPG.porConfirmar()){
    compPG.conFoto = true;
    if(!(await compPG.revisarAntesDeGuardar())){ compPG.conFoto = false; return; }
    const btn = document.getElementById('pg-guardar');
    if(btn.disabled) return;
    btn.disabled = true; btn.textContent = 'Guardando...';
    const { error } = await sb.rpc('pedido_pago_pendiente', { p_pedidos: [p.id], p_transferencia: compPG.registro.id, p_monto: monto, p_entregar: false });
    btn.disabled = false; btn.textContent = 'Guardar pago';
    if(error){ msg.className = 'msg err'; msg.textContent = 'No se pudo: ' + error.message; return; }
    cerrarModal('pg'); refrescarVistaActual();
    alert('Guardado con su foto. Queda en "Pendientes por verificar" hasta que confirmes que llegó.');
    return;
  }
  if(pgMetodo === 'transferencia' && !(await compPG.revisarAntesDeGuardar())) return;
  const pagos = [...pagosDe(p), { monto, metodo: pgMetodo, fecha: new Date().toISOString(), origen: 'sistema', por: rolActual }];
  const btn = document.getElementById('pg-guardar'); btn.disabled = true; btn.textContent = 'Guardando...';
  const { data, error } = await sb.from('pedidos').update({ pagos }).eq('id', p.id).select();
  btn.disabled = false; btn.textContent = 'Guardar pago';
  if(error){ msg.className = 'msg err'; msg.textContent = 'No se pudo guardar: ' + error.message; return; }
  if(!data || !data.length){ msg.className = 'msg err'; msg.textContent = 'No se guardó. Revisa que ya se haya corrido el SQL de pagos.'; return; }
  if(pgMetodo === 'transferencia') await compPG.vincular({ pedido_id: p.id });
  cerrarModal('pg');
  refrescarVistaActual();
}
// ---------- Imprimir hoja de pedidos del día (carta horizontal) ----------
function imprimirPedidosDia(titulo, pedidos){ imprimirPedidosDias([{ titulo, pedidos }]); }
// Imprimir semana: de hoy al domingo (si hoy es martes, de martes a domingo). Cada día empieza en hoja nueva.
async function imprimirSemana(){
  const btn = document.getElementById('btn-imprimir-semana');
  const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
  const dom = new Date(hoy); dom.setDate(dom.getDate() + ((7 - hoy.getDay()) % 7)); dom.setHours(23, 59, 59, 999);
  btn.disabled = true; btn.textContent = 'Preparando…';
  const { data, error } = await sb.from('pedidos').select('*').gte('fecha_entrega', hoy.toISOString()).lte('fecha_entrega', dom.toISOString()).order('fecha_entrega', { ascending: true });
  btn.disabled = false; btn.textContent = 'Imprimir semana';
  if(error){ alert('No se pudieron cargar los pedidos: ' + error.message); return; }
  if(!data || !data.length){ alert('No hay pedidos de hoy al domingo.'); return; }
  const dias = [];
  data.forEach(p=>{
    const t = new Date(p.fecha_entrega).toLocaleDateString('es-MX', { weekday:'long', day:'numeric', month:'long' });
    const titulo = t.charAt(0).toUpperCase() + t.slice(1);
    let d = dias.find(x=> x.titulo === titulo); if(!d){ d = { titulo, pedidos: [] }; dias.push(d); }
    d.pedidos.push(p);
  });
  imprimirPedidosDias(dias);
}
function imprimirPedidosDias(dias){
  const e = escHtml;
  const tablas = dias.map(({ titulo, pedidos })=> tablaImpresion(titulo, pedidos)).join('');
  return abrirImpresion(dias.length === 1 ? dias[0].titulo : dias[0].titulo + ' a ' + dias[dias.length - 1].titulo, tablas);
}
function tablaImpresion(titulo, pedidos){
  const e = escHtml;
  const lista = pedidos.slice().sort(compararPedidosNombre);
  const filas = lista.map((p, i)=>{
    const prod = {pastel:'Pastel', cupcake:'Cupcakes', individual:'Cuchareables', panque:'Panqués', rosca:'Roscas'}[p.categoria] || p.categoria || '';
    const tam = p.categoria === 'pastel' ? formatNombre(p.tamano_o_sabor) : '';
    const det = p.categoria === 'pastel'
      ? [formatNombre(p.sabor), p.decorado ? 'Decorado' + (p.decorado_descripcion ? ': ' + p.decorado_descripcion : '') : ''].filter(Boolean).join(' · ')
      : (p.sabor || '');
    const hora = p.fecha_entrega ? new Date(p.fecha_entrega).toLocaleTimeString('es-MX',{hour:'2-digit',minute:'2-digit'}) : '';
    const ent = p.entrega === 'domicilio' ? `<b>Domicilio${hora ? ' · ' + hora : ''}</b>` : p.entrega === 'casa' ? 'Recoger en casa' : 'Recoger en local';
    const corona = p.categoria === 'pastel' ? (textoCorona(p) || 'Sin corona') : '';
    const pagado = pagadoDe(p), falta = faltaDe(p);
    const pago = falta <= 0 ? '<b>Pagado</b>'
      : pagado > 0 ? `Anticipo ${fmtDinero(pagado)}<small><b>Falta ${fmtDinero(falta)}</b></small>`
      : `<b>No ha pagado</b><small>Falta ${fmtDinero(falta)}</small>`;
    return `<tr>
      <td class="c">${i+1}</td>
      <td><b>${e(p.nombre_cliente || '')}</b>${parteGrupo(p) ? `<small>${parteGrupo(p)}</small>` : ''}${p.telefono ? `<small class="tel">${e(String(p.telefono).replace(/\s+/g,''))}</small>` : ''}${p.recibe_nombre ? `<small>Recibe: ${e(p.recibe_nombre)}${p.recibe_telefono ? ' · ' + e(p.recibe_telefono) : ''}</small>` : ''}</td>
      <td>${e(prod)}${tam ? `<small>${e(tam)}</small>` : ''}</td>
      <td>${e(det)}</td>
      <td>${e(corona)}</td>
      <td>${ent}${p.entrega === 'domicilio' && p.direccion ? `<small>${e(p.direccion)}</small>` : ''}</td>
      <td>${pago}</td>
      <td>${e(p.notas || '')}</td>
    </tr>`;
  }).join('');
  return `<div class="dia"><table class="tpag">
  <thead>
    <tr class="cab"><td colspan="8"><div class="cab-in">
      <div class="fecha">${e(titulo)}</div>
      <div class="marca"><div class="n">CONNIE</div><div class="s">FINA REPOSTERÍA</div></div>
    </div></td></tr>
    <tr><th style="width:4%" class="c">No</th><th style="width:15%">Nombre</th><th style="width:8%">Producto</th><th style="width:16%">Sabor / detalle</th><th style="width:9%">Corona</th><th style="width:15%">Entrega</th><th style="width:12%">Pago</th><th>Comentarios</th></tr>
  </thead>
  <tbody>${filas}</tbody>
</table></div>`;
}
function abrirImpresion(titulo, tablas){
  const e = escHtml;
  const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Pedidos ${e(titulo)}</title>
<style>
  @page{size:letter landscape; margin:6mm 7mm;}
  *{box-sizing:border-box}
  *{-webkit-print-color-adjust:exact; print-color-adjust:exact;}   /* que al imprimir no se quite el gris del encabezado */
  body{font-family:Arial,Helvetica,sans-serif; color:#000; margin:0; font-size:15px; line-height:1.25;}
  table{width:100%; border-collapse:collapse;}
  thead{display:table-header-group;}
  tr{page-break-inside:avoid;}
  .cab td{border:none; padding:0 0 5px;}
  .cab-in{display:flex; justify-content:space-between; align-items:center;}
  .fecha{font-family:Georgia,'Times New Roman',serif; font-size:26px; font-weight:bold;}
  .marca{text-align:center; line-height:1;}
  .marca .n{font-family:Georgia,serif; font-size:28px; letter-spacing:1px;}
  .marca .s{font-size:9px; letter-spacing:4px; margin-top:2px;}
  th{background:#bdbdbd; border:2px solid #000; padding:6px 5px; font-size:15px; font-weight:bold; text-align:left;}
  td{border:2px solid #000; padding:7px 6px; vertical-align:top;}
  td b{font-size:16px;}
  td small{display:block; font-size:13px; margin-top:3px;}
  td small.tel{font-size:14px; white-space:nowrap;}
  .c{text-align:center}
  /* Las hojas se arman aquí mismo (abajo): cada hoja con su encabezado. El iPhone no repite el encabezado solo. */
  #hojas{width:265mm;}
  .hoja.corte{break-after:page; page-break-after:always;}
</style></head><body>
<div id="hojas">${tablas}</div>
<script>
// Reparte los renglones en hojas carta horizontal: si no caben, pasan completos a la hoja siguiente
// y cada hoja lleva otra vez la fecha y los títulos (No, Nombre, Producto, ... Comentarios).
window.onload = () => {
  try{
    const mm = 96 / 25.4;
    const cabe = (215.9 - 12 - 22) * mm;   // alto de la hoja menos márgenes, menos lo que el iPhone pone arriba y abajo (fecha y "Página 1 de 2")
    const cont = document.getElementById('hojas'), salida = [];
    [...document.querySelectorAll('table.tpag')].forEach(t=>{
      const cab = t.tHead, renglones = [...t.tBodies[0].rows], altoCab = cab.getBoundingClientRect().height;
      const hojas = []; let hoja = [], usado = altoCab;
      renglones.forEach(r=>{
        const h = r.getBoundingClientRect().height;
        if(hoja.length && usado + h > cabe){ hojas.push(hoja); hoja = []; usado = altoCab; }
        hoja.push(r); usado += h;
      });
      if(hoja.length) hojas.push(hoja);
      hojas.forEach(rs=>{
        const tb = t.cloneNode(false);
        tb.appendChild(cab.cloneNode(true));
        const cuerpo = document.createElement('tbody'); rs.forEach(r=> cuerpo.appendChild(r)); tb.appendChild(cuerpo);
        salida.push(tb);
      });
    });
    // Cada hoja con su encabezado; cada día empieza en hoja nueva
    cont.innerHTML = '';
    salida.forEach((tb, k)=>{ const d = document.createElement('div'); d.className = 'hoja' + (k < salida.length - 1 ? ' corte' : ''); d.appendChild(tb); cont.appendChild(d); });
  }catch(_){}
  setTimeout(() => window.print(), 250);
};
<\/script>
</body></html>`;
  const w = window.open('', '_blank');
  if(!w){ alert('Permite las ventanas emergentes para poder imprimir.'); return; }
  w.document.open(); w.document.write(html); w.document.close();
}

// WhatsApp al cliente para pedirle el comprobante (abre su chat directo con el mensaje escrito; se envía desde WhatsApp)
function waComprobanteHtml(p, producto, tamano){
  let tel = String(p.telefono || '').replace(/\D/g, '');
  if(tel.length === 10) tel = '52' + tel;
  if(tel.length < 12) return '';
  const nombre = String(p.nombre_cliente || '').trim().split(/\s+/)[0] || '';
  const que = p.categoria === 'pastel' ? `pastel ${tamano.toLowerCase()} de ${formatNombre(p.sabor)}` : producto.toLowerCase();
  const dia = p.fecha_entrega ? new Date(p.fecha_entrega).toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long' }) : '';
  const texto = `Hola${nombre ? ' ' + nombre : ''}, te hablo de Connie Repostería por tu pedido${p.folio ? ' ' + folioPed(p.folio) : ''} (${que}${dia ? ' para el ' + dia : ''}). ¿Nos puedes mandar el comprobante de la transferencia, por favor? ¡Gracias!`;
  return `<a class="wa-cobro" href="https://wa.me/${tel}?text=${encodeURIComponent(texto)}" target="_blank" rel="noopener" onclick="event.stopPropagation()">WhatsApp: pedir comprobante</a>`;
}

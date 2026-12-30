// Resumen (solo directora): periodo arriba y 4 pestañas.
//  · Resumen: cifras clave vs. periodo anterior, estado de resultados, gráfica de ventas (por día o por mes) y top 5.
//  · Ventas: dónde se vendió, cómo pagaron, ticket promedio y ventas por día de la semana.
//  · Productos: lista completa (buscar, filtrar, ordenar, vs. periodo anterior) y gráfica de cada producto.
//  · Gastos: compras por tienda, costos fijos (de Finanzas) e insumos que más subieron.
// Venta = mostrador del día + pedidos que se ENTREGAN en el periodo (ventaPorDia, igual que el Historial).

let resDatos = null;            // lo último calculado
let resTab = 'resumen';
let resProdOrden = { k:'v', asc:false };

function abrirResumen(){
  document.querySelectorAll('nav button').forEach(b=>b.classList.remove('active'));
  document.getElementById('tab-resumen').classList.add('active');
  document.querySelectorAll('.view').forEach(v=>v.classList.remove('active'));
  document.getElementById('view-resumen').classList.add('active');
  cargarTransferencias();
  if(!document.getElementById('resumen-desde').value) rangoResumenRapido('mes');
}
function rangoResumenRapido(tipo){
  const hoy = new Date();
  let desde = new Date(hoy);
  if(tipo === 'semana') desde.setDate(hoy.getDate() - ((hoy.getDay() + 6) % 7));
  else if(tipo === 'mes') desde = new Date(hoy.getFullYear(), hoy.getMonth(), 1);
  else if(tipo === '3m') desde = new Date(hoy.getFullYear(), hoy.getMonth() - 2, 1);
  document.getElementById('resumen-desde').value = fechaStrDesdeDate(desde);
  document.getElementById('resumen-hasta').value = fechaStrDesdeDate(hoy);
  document.querySelectorAll('#res-rapido button').forEach(b=> b.classList.toggle('sel', b.dataset.p === tipo));
  generarResumen();
}
function ponerTabResumen(t){
  resTab = t;
  document.querySelectorAll('#res-tabs button').forEach(b=> b.classList.toggle('sel', b.dataset.r === t));
  ['resumen','ventas','productos','gastos'].forEach(k=>{ const el = document.getElementById('res-v-' + k); if(el) el.style.display = k === t ? 'block' : 'none'; });
  if(resDatos) requestAnimationFrame(()=> dibujarGraficasResumen());
}
document.querySelectorAll('#res-tabs button').forEach(b=> b.addEventListener('click', ()=> ponerTabResumen(b.dataset.r)));
['resumen-desde','resumen-hasta'].forEach(id=> document.getElementById(id).addEventListener('change', ()=>{
  document.querySelectorAll('#res-rapido button').forEach(b=> b.classList.remove('sel'));
  generarResumen();
}));

// ---------- utilidades ----------
const resF = s => new Date(s + 'T12:00:00');
const resDias = (a, b) => Math.round((resF(b) - resF(a)) / 864e5) + 1;
function resSumarDias(s, n){ const d = resF(s); d.setDate(d.getDate() + n); return fechaStrDesdeDate(d); }
const resPct = (a, b) => b ? Math.round(a / b * 100) + '%' : '';
function resCambio(act, ant){
  if(!ant) return '<span class="res-cambio">sin periodo anterior</span>';
  const c = Math.round((act / ant - 1) * 100);
  return `<span class="res-cambio ${c >= 0 ? 'sube' : 'baja'}">${c >= 0 ? '▲' : '▼'} ${Math.abs(c)}% vs periodo anterior</span>`;
}
const resDin = v => (v < 0 ? '−' : '') + fmtDinero(Math.round(Math.abs(v)));
const resMes = m => ['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'][Number(m.slice(5, 7)) - 1] + ' ' + m.slice(2, 4);

// Productos vendidos: mostrador (items del punto de venta) + pedidos entregados
function resProductos(ventas, pedidos){
  const P = {};
  const llave = n => String(n || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();
  const bonito = n => String(n || '').replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/(^|\s)(\S)/g, (m, a, b)=> a + b.toUpperCase()).replace(/\b(Mini|Chico|Mediano|Grande|Plancha)\b/g, w=> w.toLowerCase()).replace(/^pastel/i, 'Pastel');
  const add = (n, c, q, v, f) => { const k = llave(n); const x = (P[k] = P[k] || { n: bonito(n), c, u:0, v:0, dias:{} }); x.u += q; x.v += v; x.dias[f] = (x.dias[f] || 0) + v; };
  const catLocal = { cupcake:'Cupcakes', individual:'Cuchareables', panque:'Panqués', rosca:'Roscas', vela:'Velas y toppers', pastel:'Pasteles', decoracion:'Decoración navideña' };
  ventas.forEach(v=> (v.items || []).forEach(i=>{
    if(i.tipo !== 'local' || i.merma || i.cortesia) return;
    const q = Number(i.cantidad) || 0;
    add(i.nombre || i.clave, catLocal[i.categoria] || formatNombre(i.categoria || 'Otros'), q, (Number(i.precio) || 0) * q, v.fecha);
  }));
  pedidos.forEach(p=>{
    const c = { pastel:'Pasteles', cupcake:'Cupcakes', individual:'Cuchareables', panque:'Panqués', rosca:'Roscas' }[p.categoria] || 'Otros';
    const n = p.categoria === 'pastel' ? `Pastel ${formatNombre(p.tamano_o_sabor).toLowerCase()} ${formatNombre(p.sabor)}` : `${c} (pedido)${p.sabor ? ': ' + p.sabor : ''}`;
    add(n, c, 1, Math.max(0, (Number(p.precio) || 0) - (Number(p.descuento_entrega) || 0)), fechaStrDesdeDate(new Date(p.fecha_entrega)));
  });
  return P;
}

async function resCargarPeriodo(desde, hasta){
  const ini = new Date(desde + 'T00:00:00').toISOString(), fin = new Date(hasta + 'T23:59:59').toISOString();
  const [dias, rv, rp] = await Promise.all([
    ventaPorDia(desde, hasta),
    traerTodas(()=> sb.from('ventas').select('fecha,items,total,monto_local').gte('fecha', desde).lte('fecha', hasta)),
    traerTodas(()=> sb.from('pedidos').select('id,categoria,tamano_o_sabor,sabor,precio,descuento_entrega,fecha_entrega').gte('fecha_entrega', ini).lte('fecha_entrega', fin))
  ]);
  if(rv.error) throw rv.error; if(rp.error) throw rp.error;
  const t = sumarDias(dias);
  return { desde, hasta, dias, t, ventas: rv.data || [], pedidos: rp.data || [], prods: resProductos(rv.data || [], rp.data || []) };
}

// ---------- generar ----------
async function generarResumen(){
  const desde = document.getElementById('resumen-desde').value, hasta = document.getElementById('resumen-hasta').value;
  const cont = document.getElementById('res-contenido');
  if(!desde || !hasta || hasta < desde){ cont.innerHTML = '<div class="empty">Escoge un rango de fechas.</div>'; return; }
  cont.innerHTML = '<div class="loading">Calculando...</div>';
  const n = resDias(desde, hasta);
  const pHasta = resSumarDias(desde, -1), pDesde = resSumarDias(desde, -n);
  const ini = new Date(desde + 'T00:00:00').toISOString(), fin = new Date(hasta + 'T23:59:59').toISOString();
  const antesIns = resSumarDias(desde, -120);
  let act, ant, tk, fijos, cierres, ins, hist;
  try {
    [act, ant, tk, fijos, cierres, ins, hist] = await Promise.all([
      resCargarPeriodo(desde, hasta), resCargarPeriodo(pDesde, pHasta),
      traerTodas(()=> sb.from('compras_tickets').select('fecha,total,tienda_nombre').gte('fecha', desde).lte('fecha', hasta)),
      sb.from('fin_costos_fijos').select('concepto,detalle,costo_mensual,prestacion').order('orden'),
      traerTodas(()=> sb.from('cierres_dia').select('fecha,corte_caja').gte('fecha', desde).lte('fecha', hasta)),
      sb.from('insumos').select('id,nombre,unidad'),
      traerTodas(()=> sb.from('insumos_historial').select('insumo_id,fecha,cantidad,precio').gte('fecha', new Date(antesIns + 'T00:00:00').toISOString()).lte('fecha', fin).order('fecha'))
    ]);
  } catch(e){ cont.innerHTML = `<div class="empty">No se pudo calcular: ${escHtml(e.message || String(e))}</div>`; return; }
  if(document.getElementById('resumen-desde').value !== desde || document.getElementById('resumen-hasta').value !== hasta) return;
  resDatos = { act, ant, n, compras: tk.data || [], fijos: fijos.data || [], cierres: cierres.data || [], insumos: ins.data || [], hist: hist.data || [], desde, hasta };
  pintarResumen();
}

function pintarResumen(){
  const R = resDatos, A = R.act, B = R.ant, t = A.t;
  const cont = document.getElementById('res-contenido');
  // Estado de resultados
  const ventas = t.total;
  const compras = R.compras.reduce((a, x)=> a + (Number(x.total) || 0), 0);
  // Costos fijos completos del mes (son fijos): en periodos de más de un mes, se cuentan los meses que abarca
  const meses = Math.max(1, Math.round(R.n / 30.4)), factor = meses;
  const fijos = R.fijos.map(f=> ({ c: f.concepto + (f.detalle ? ' · ' + f.detalle : ''), mes: (Number(f.costo_mensual) || 0) * (1 + (Number(f.prestacion) || 0)), m: (Number(f.costo_mensual) || 0) * (1 + (Number(f.prestacion) || 0)) * factor })).filter(f=> f.m > 0);
  const totFijos = fijos.reduce((a, f)=> a + f.m, 0);
  const gastosCaja = R.cierres.reduce((a, c)=> a + (Number((c.corte_caja || {}).gastos) || 0), 0);
  const utilidad = ventas - compras - totFijos - gastosCaja;
  const tickets = t.mostrador.tickets, pedidosN = t.pedidos.n;
  const ticketProm = (tickets + pedidosN) ? ventas / (tickets + pedidosN) : 0;
  const antTicket = (B.t.mostrador.tickets + B.t.pedidos.n) ? B.t.total / (B.t.mostrador.tickets + B.t.pedidos.n) : 0;
  const filaER = (txt, v, cls) => `<div class="res-er-fila${cls ? ' ' + cls : ''}"><span>${txt}</span><span>${v < 0 ? '−' + fmtDinero(Math.round(-v)) : fmtDinero(Math.round(v))}</span><span>${resPct(Math.abs(v), ventas)}</span></div>`;
  const er = [
    filaER('Ventas', ventas, 'res-er-res'),
    filaER('Pedidos entregados', t.pedidos.venta, 'res-er-sub'),
    filaER('Vitrina / mostrador', t.mostrador.total, 'res-er-sub'),
    filaER('− Compras de insumos (tickets)', -compras),
    filaER('Después de compras', ventas - compras, 'res-er-res'),
    ...fijos.map(f=> filaER('− ' + escHtml(f.c), -f.m, 'res-er-sub')),
    filaER('− Costos fijos' + ` <span class="hz-signo">(${meses === 1 ? 'del mes' : meses + ' meses'})</span>`, -totFijos),
    gastosCaja ? filaER('− Gastos pagados en la caja del local', -gastosCaja) : '',
    filaER('Utilidad del periodo', utilidad, 'res-er-final')
  ].join('');
  // Top 5
  const prods = Object.values(A.prods).sort((a, b)=> b.v - a.v);
  const maxV = prods.length ? prods[0].v : 1;
  // Tabla simple: concepto | monto | % (con total abajo si se pide)
  const tabla = (cab, filas, tot, conTotal) => `<div class="hz-scroll"><table class="hz-tabla"><thead><tr><th class="hz-izq">${cab}</th><th>Monto</th><th>%</th></tr></thead><tbody>
    ${filas.map(([txt, v])=> `<tr><td class="hz-izq">${txt}</td><td>${fmtDinero(Math.round(v))}</td><td>${resPct(v, tot) || '—'}</td></tr>`).join('')}
    ${conTotal ? `<tr class="hz-tot"><td class="hz-izq">Total</td><td>${fmtDinero(Math.round(tot))}</td><td>100%</td></tr>` : ''}</tbody></table></div>`;
  const rango = `${resF(R.desde).toLocaleDateString('es-MX', { day:'numeric', month:'long' })} al ${resF(R.hasta).toLocaleDateString('es-MX', { day:'numeric', month:'long', year:'numeric' })}`;
  const porDia = R.n <= 45;

  // Ventas: métodos, canal, día de la semana
  const metodos = [['Transferencia', t.metodos.transferencia], ['Efectivo', t.metodos.efectivo], ['Tarjeta', t.metodos.tarjeta], ...(t.metodos.otro ? [['Sin método', t.metodos.otro]] : []), ...(t.pedidos.porCobrar ? [['Pedidos por cobrar', t.pedidos.porCobrar]] : [])];
  const dsem = [0, 0, 0, 0, 0, 0, 0];
  Object.entries(A.dias).forEach(([f, d])=> dsem[resF(f).getDay()] += d.total);
  const nsem = [0, 0, 0, 0, 0, 0, 0];
  for(let f = R.desde; f <= R.hasta; f = resSumarDias(f, 1)) nsem[resF(f).getDay()]++;
  const nomDia = ['Domingo','Lunes','Martes','Miércoles','Jueves','Viernes','Sábado'];
  const ordenSem = [1, 2, 3, 4, 5, 6, 0];
  const maxSem = Math.max(...dsem, 1);

  // Gastos: tiendas e insumos que subieron
  const tiendas = {};
  R.compras.forEach(x=>{ const k = x.tienda_nombre || 'Sin tienda'; tiendas[k] = (tiendas[k] || 0) + (Number(x.total) || 0); });
  const tiendasArr = Object.entries(tiendas).sort((a, b)=> b[1] - a[1]);
  const nombreIns = Object.fromEntries(R.insumos.map(i=> [i.id, i]));
  const porIns = {};
  R.hist.forEach(h=>{ const pu = (Number(h.precio) || 0) / (Number(h.cantidad) || 1); if(!(pu > 0)) return; (porIns[h.insumo_id] = porIns[h.insumo_id] || []).push({ f: String(h.fecha).slice(0, 10), pu, precio: Number(h.precio) }); });
  const suben = Object.entries(porIns).map(([id, l])=>{
    const ahora = l.filter(x=> x.f >= R.desde).pop(), antes = l.filter(x=> x.f < R.desde).pop();
    return ahora && antes && ahora.pu > antes.pu * 1.001 ? { n: (nombreIns[id] || {}).nombre || 'Insumo', antes: antes.precio, ahora: ahora.precio, c: ahora.pu / antes.pu - 1 } : null;
  }).filter(Boolean).sort((a, b)=> b.c - a.c).slice(0, 10);

  const cats = [...new Set(prods.map(p=> p.c))].sort();
  cont.innerHTML = `
  <section id="res-v-resumen">
    <div class="res-kpis">
      <div><small>Ventas</small><b>${fmtDinero(Math.round(ventas))}</b>${resCambio(ventas, B.t.total)}</div>
      <div><small>Utilidad</small><b>${resDin(utilidad)}</b><span class="res-cambio">${resPct(Math.max(0, utilidad), ventas)} de las ventas</span></div>
      <div><small>Pedidos entregados</small><b>${pedidosN.toLocaleString('es-MX')}</b>${resCambio(pedidosN, B.t.pedidos.n)}</div>
      <div><small>Ticket promedio</small><b>${fmtDinero(Math.round(ticketProm))}</b>${resCambio(ticketProm, antTicket)}</div>
    </div>
    <div class="hz-dos res-arriba">
      <div class="hz-card"><h3 class="hz-h3">Estado de resultados</h3><div class="hint" style="margin:-6px 0 8px;">${rango}</div>
        <div class="res-er-fila res-er-cab"><span></span><span>Monto</span><span>%</span></div>${er}
        <div class="hint" style="margin:10px 0 0;">Compras = tickets subidos en Compras. Costos fijos = los de Finanzas, completos del mes (aunque el periodo sea de menos días). Si la utilidad sale negativa a medio mes, es lo que falta vender para cubrirlos.</div>
        ${t.pedidos.domicilio > 0 ? `<div class="hint" style="margin:6px 0 0;">Aparte se cobraron <b>${fmtDinero(Math.round(t.pedidos.domicilio))}</b> de servicio a domicilio. Es del repartidor: no cuenta como venta ni utilidad (ver Domicilios).</div>` : ''}</div>
      <div class="hz-card"><h3 class="hz-h3">Ventas del periodo</h3><div class="hint" style="margin:-6px 0 8px;">${porDia ? 'Por día' : 'Por mes'} · toca una barra para ${porDia ? 'abrir ese día en el Historial' : 'ver el detalle'}</div>
        <div class="res-fig"><svg id="res-graf"></svg></div>
        <div class="res-leyenda"><span><i class="ped"></i>Pedidos (abajo)</span><span><i class="mos"></i>Vitrina (arriba)</span>${porDia ? '<span><i class="ant"></i>Periodo anterior</span>' : ''}</div>
        <div class="hint" id="res-graf-sel" style="margin:6px 0 0;"></div></div>
    </div>
    <div class="hz-card"><h3 class="hz-h3">Lo más vendido</h3><div class="hint" style="margin:-6px 0 8px;">Top 5 por dinero. La lista completa está en Productos.</div>
      ${prods.length ? `<div class="hz-scroll"><table class="hz-tabla"><thead><tr><th>#</th><th class="hz-izq">Producto</th><th>Piezas</th><th>Ventas</th><th>% del total</th></tr></thead><tbody>
        ${prods.slice(0, 5).map((p, i)=> `<tr><td>${i + 1}</td><td class="hz-izq">${escHtml(p.n)}</td><td>${p.u.toLocaleString('es-MX')}</td><td>${fmtDinero(Math.round(p.v))}</td><td>${resPct(p.v, ventas)}</td></tr>`).join('')}
        </tbody></table></div>` : '<div class="hint">Sin ventas en este periodo.</div>'}</div>
  </section>

  <section id="res-v-ventas">
    <div class="hz-dos">
      <div class="hz-card"><h3 class="hz-h3">¿Dónde se vendió?</h3>${tabla('Canal', [['Pedidos entregados', t.pedidos.venta], ['Vitrina / mostrador', t.mostrador.total]], ventas, true)}</div>
      <div class="hz-card"><h3 class="hz-h3">¿Cómo pagaron?</h3>${tabla('Método', metodos, ventas, true)}</div>
    </div>
    <div class="hz-card"><h3 class="hz-h3">Ticket promedio</h3><div class="hz-scroll"><table class="hz-tabla">
      <thead><tr><th class="hz-izq">Canal</th><th>Ventas</th><th>Tickets / pedidos</th><th>Promedio</th><th>Periodo anterior</th></tr></thead><tbody>
      ${[['General', ventas, tickets + pedidosN, B.t.total, B.t.mostrador.tickets + B.t.pedidos.n], ['Vitrina / mostrador', t.mostrador.total, tickets, B.t.mostrador.total, B.t.mostrador.tickets], ['Pedidos entregados', t.pedidos.venta, pedidosN, B.t.pedidos.venta, B.t.pedidos.n]]
        .map(([c, v, q, va, qa])=> `<tr><td class="hz-izq">${c}</td><td>${fmtDinero(Math.round(v))}</td><td>${q.toLocaleString('es-MX')}</td><td><b>${q ? fmtDinero(Math.round(v / q)) : '—'}</b></td><td>${qa ? fmtDinero(Math.round(va / qa)) : '—'}</td></tr>`).join('')}
    </tbody></table></div></div>
    <div class="hz-card"><h3 class="hz-h3">Ventas por día de la semana</h3><div class="hint" style="margin:-6px 0 8px;">Suma del periodo. Sirve para planear producción y personal.</div>
      <div class="hz-scroll"><table class="hz-tabla"><thead><tr><th class="hz-izq">Día</th><th>Ventas</th><th>Días en el periodo</th><th>Promedio por día</th><th>%</th></tr></thead><tbody>
      ${ordenSem.map(i=> `<tr><td class="hz-izq">${nomDia[i]}</td><td>${fmtDinero(Math.round(dsem[i]))}</td><td>${nsem[i]}</td><td>${nsem[i] ? fmtDinero(Math.round(dsem[i] / nsem[i])) : '—'}</td><td>${resPct(dsem[i], ventas) || '—'}</td></tr>`).join('')}
      </tbody></table></div></div>
  </section>

  <section id="res-v-productos">
    <div class="hz-card"><h3 class="hz-h3">Todos los productos</h3>
      <div class="hint" style="margin:-6px 0 8px;">Toca una columna para ordenar y un producto para ver su gráfica. <b>Para revisar</b> = vende menos del 1% y va a la baja: candidatos a quitar.</div>
      <div class="res-herr"><input type="search" id="res-buscar" placeholder="Buscar producto"><select id="res-cat"><option value="">Todas las categorías</option>${cats.map(c=> `<option>${escHtml(c)}</option>`).join('')}</select></div>
      <div class="hz-scroll"><table class="hz-tabla" id="res-prods"><thead><tr><th class="hz-izq" data-k="n">Producto</th><th class="hz-izq" data-k="c">Categoría</th><th data-k="u">Piezas</th><th data-k="v">Ventas</th><th data-k="p">% del total</th><th data-k="k">vs anterior</th></tr></thead><tbody></tbody></table></div>
    </div>
    <div class="hz-card" id="res-prod-det" style="display:none;"><h3 class="hz-h3" id="res-prod-t"></h3><div class="hint" id="res-prod-n" style="margin:-6px 0 8px;"></div><div class="res-fig"><svg id="res-prod-g"></svg></div></div>
  </section>

  <section id="res-v-gastos">
    <div class="hz-dos">
      <div class="hz-card"><h3 class="hz-h3">Compras por tienda</h3>${tiendasArr.length ? tabla('Tienda', tiendasArr.map(([n, v])=> [escHtml(n), v]), compras, true) : '<div class="hint">No hay tickets de compra en este periodo. Se suben en Compras → Tickets y gastos.</div>'}</div>
      <div class="hz-card"><h3 class="hz-h3">Costos fijos</h3><div class="hint" style="margin:-6px 0 8px;">Mensuales, de Finanzas → Costos fijos. Ahí se cambian.</div>
        ${R.fijos.length ? R.fijos.map(f=> `<div class="hz-fila"><span>${escHtml(f.concepto)}</span><b>${fmtDinero(Math.round((Number(f.costo_mensual) || 0) * (1 + (Number(f.prestacion) || 0))))}</b></div>`).join('') + `<div class="hz-fila hz-total"><span>Total al mes</span><b>${fmtDinero(Math.round(totFijos / factor))}</b></div>` : '<div class="hint">Todavía no hay costos fijos en Finanzas.</div>'}</div>
    </div>
    <div class="hz-card"><h3 class="hz-h3">Insumos que más subieron de precio</h3><div class="hint" style="margin:-6px 0 8px;">Último precio del periodo contra el anterior.</div>
      ${suben.length ? `<div class="hz-scroll"><table class="hz-tabla"><thead><tr><th class="hz-izq">Insumo</th><th>Antes</th><th>Ahora</th><th>Cambio</th></tr></thead><tbody>
        ${suben.map(x=> `<tr><td class="hz-izq">${escHtml(x.n)}</td><td>${fmtDinero(x.antes)}</td><td>${fmtDinero(x.ahora)}</td><td class="res-cambio baja">▲ ${Math.round(x.c * 100)}%</td></tr>`).join('')}</tbody></table></div>` : '<div class="hint">Ningún insumo subió de precio en este periodo.</div>'}</div>
  </section>`;
  // Productos: tabla
  document.getElementById('res-buscar').oninput = pintarProductosResumen;
  document.getElementById('res-cat').onchange = pintarProductosResumen;
  document.querySelectorAll('#res-prods th[data-k]').forEach(th=> th.onclick = ()=>{
    const k = th.dataset.k; resProdOrden = { k, asc: resProdOrden.k === k ? !resProdOrden.asc : (k === 'n' || k === 'c') };
    pintarProductosResumen();
  });
  pintarProductosResumen();
  ponerTabResumen(resTab);
}

function pintarProductosResumen(){
  const R = resDatos, tot = R.act.t.total || 1;
  const q = (document.getElementById('res-buscar').value || '').toLowerCase(), c = document.getElementById('res-cat').value;
  const ant = R.ant.prods;
  const lista = Object.values(R.act.prods).map(p=> ({ ...p, p: p.v / tot * 100, k: ant[p.n] && ant[p.n].v ? (p.v / ant[p.n].v - 1) * 100 : null }))
    .filter(p=> p.n.toLowerCase().includes(q) && (!c || p.c === c));
  const { k, asc } = resProdOrden;
  lista.sort((a, b)=> ((a[k] ?? -1e9) > (b[k] ?? -1e9) ? 1 : (a[k] ?? -1e9) < (b[k] ?? -1e9) ? -1 : 0) * (asc ? 1 : -1));
  const revisar = p => p.p < 1 && p.k != null && p.k < -10;
  const tb = document.querySelector('#res-prods tbody');
  tb.innerHTML = lista.map((p, i)=> `<tr class="click" data-i="${i}"><td class="hz-izq">${escHtml(p.n)}${revisar(p) ? ' <span class="res-revisar">Para revisar</span>' : ''}</td><td class="hz-izq">${escHtml(p.c)}</td><td>${p.u.toLocaleString('es-MX')}</td><td>${fmtDinero(Math.round(p.v))}</td><td>${p.p.toFixed(1)}%</td>
    <td>${p.k == null ? '<span class="hz-signo">nuevo</span>' : `<span class="res-cambio ${p.k >= 0 ? 'sube' : 'baja'}">${p.k >= 0 ? '▲' : '▼'} ${Math.abs(Math.round(p.k))}%</span>`}</td></tr>`).join('')
    || '<tr><td colspan="6" class="hz-izq">No hay productos con esa búsqueda.</td></tr>';
  tb.querySelectorAll('tr[data-i]').forEach(tr=> tr.onclick = ()=> verProductoResumen(lista[Number(tr.dataset.i)]));
}
function verProductoResumen(p){
  const caja = document.getElementById('res-prod-det'); caja.style.display = 'block';
  document.getElementById('res-prod-t').textContent = p.n;
  document.getElementById('res-prod-n').textContent = `${p.u.toLocaleString('es-MX')} piezas · ${fmtDinero(Math.round(p.v))} en el periodo`;
  resProdSel = p;
  dibujarGraficasResumen();
  caja.scrollIntoView({ behavior:'smooth', block:'start' });
}
let resProdSel = null;

// ---------- gráficas (barras en SVG, tamaño real) ----------
function resSerie(dias, desde, hasta, n){
  // [{e:etiqueta, f:fecha o mes, a:vitrina, b:pedidos}]
  const out = [];
  if(n <= 45){
    for(let f = desde; f <= hasta; f = resSumarDias(f, 1)){ const d = dias[f]; out.push({ e: ['Dom','Lun','Mar','Mié','Jue','Vie','Sáb'][resF(f).getDay()] + ' ' + resF(f).getDate(), f, a: d ? d.mostrador.total : 0, b: d ? d.pedidos.venta : 0 }); }
  } else {
    const m = {};
    Object.entries(dias).forEach(([f, d])=>{ const k = f.slice(0, 7); (m[k] = m[k] || { e: resMes(k), f: k, a:0, b:0 }); m[k].a += d.mostrador.total; m[k].b += d.pedidos.venta; });
    for(let f = desde.slice(0, 7); f <= hasta.slice(0, 7);){ out.push(m[f] || { e: resMes(f), f, a:0, b:0 }); const d = new Date(f + '-15T12:00:00'); d.setMonth(d.getMonth() + 1); f = fechaStrDesdeDate(d).slice(0, 7); }
  }
  return out;
}
function resBarras(svg, serie, previo, alTocar){
  const W = svg.clientWidth, H = svg.clientHeight; if(!W || !H) return;
  const pl = 46, pb = 24, pt = 8;
  const max = Math.max(1, ...serie.map(x=> x.a + x.b), ...(previo || [])) * 1.1;
  const bw = (W - pl) / Math.max(1, serie.length), y = v => H - pb - (v / max) * (H - pb - pt);
  let s = [0, .5, 1].map(f=> max * f).map(v=> `<line x1="${pl}" x2="${W}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/><text x="${pl - 6}" y="${y(v) + 4}" text-anchor="end" font-size="11" fill="var(--cocoa-soft)">${v >= 1000 ? Math.round(v / 1000) + 'k' : Math.round(v)}</text>`).join('');
  const cada = Math.max(1, Math.ceil(serie.length / Math.max(1, Math.floor((W - pl) / 54))));   // que no se encimen las etiquetas
  serie.forEach((x, i)=>{
    const bx = pl + i * bw + bw * .15, w = Math.max(2, bw * .7);
    s += `<g data-i="${i}" class="res-bar"><rect x="${bx}" y="${y(x.b)}" width="${w}" height="${Math.max(0, y(0) - y(x.b))}" fill="var(--cocoa)" rx="2"/>`
      + `<rect x="${bx}" y="${y(x.a + x.b)}" width="${w}" height="${Math.max(0, y(x.b) - y(x.a + x.b) - (x.a ? 1 : 0))}" fill="var(--caramel)" rx="2"/>`
      + `<rect x="${pl + i * bw}" y="${pt}" width="${bw}" height="${H - pb - pt}" fill="transparent"/></g>`;
    if(i % cada === 0) s += `<text x="${bx + w / 2}" y="${H - 7}" text-anchor="middle" font-size="11" fill="var(--cocoa-soft)">${x.e}</text>`;
  });
  if(previo) s += `<polyline fill="none" stroke="var(--cocoa)" stroke-width="1.5" stroke-dasharray="5 4" points="${previo.map((v, i)=> `${pl + i * bw + bw / 2},${y(v)}`).join(' ')}"/>`;
  svg.innerHTML = s;
  svg.querySelectorAll('.res-bar').forEach(g=> g.onclick = ()=> alTocar && alTocar(serie[Number(g.dataset.i)]));
}
function dibujarGraficasResumen(){
  const R = resDatos; if(!R) return;
  const g = document.getElementById('res-graf');
  if(g && g.clientWidth){
    const serie = resSerie(R.act.dias, R.desde, R.hasta, R.n);
    const previo = R.n <= 45 ? resSerie(R.ant.dias, R.ant.desde, R.ant.hasta, R.n).map(x=> x.a + x.b).slice(0, serie.length) : null;
    resBarras(g, serie, previo, x=>{
      if(R.n <= 45){ abrirHistorial().then(()=> abrirDetalleDia(x.f)); return; }
      document.getElementById('res-graf-sel').innerHTML = `<b>${x.e}:</b> ${fmtDinero(Math.round(x.a + x.b))} · vitrina ${fmtDinero(Math.round(x.a))} · pedidos ${fmtDinero(Math.round(x.b))}`;
    });
  }
  const pg = document.getElementById('res-prod-g');
  if(pg && pg.clientWidth && resProdSel){
    const serie = resSerie({}, R.desde, R.hasta, R.n).map(x=>{
      const v = R.n <= 45 ? (resProdSel.dias[x.f] || 0) : Object.entries(resProdSel.dias).filter(([f])=> f.startsWith(x.f)).reduce((a, [, v])=> a + v, 0);
      return { ...x, a: 0, b: v };
    });
    resBarras(pg, serie, null, null);
  }
}
window.addEventListener('resize', ()=>{ clearTimeout(window.__resRz); window.__resRz = setTimeout(dibujarGraficasResumen, 150); });

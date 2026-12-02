// Historial (solo directora): lista de días y detalle de cada día.
// · Productos: Existencia + Entradas − Vendidos − Merma − Cortesía = Cierre (el cierre va al final, como total).
// · Corte en dos partes:
//   A. Corte del local: lo que se cobró en la caja del local (punto de venta + anticipos/pagos que capturó el local).
//      Debe cuadrar con el efectivo, la terminal y las transferencias validadas en caja.
//   B. Todo el dinero del día: A + lo que se pagó fuera del local (anticipos capturados por la directora,
//      ligas de pago, pagos ingresados desde la casa).

// ---------- Dinero por día (A y B) ----------
const fechaLocalDe = t => t ? fechaStrDesdeDate(new Date(t)) : null;
const metodosVacios = () => ({ efectivo:0, tarjeta:0, transferencia:0, otro:0 });
function diaDineroVacio(){
  return { A: { metodos: metodosVacios(), mostrador:0, pedidosCaja:0, extra:0, extras:[], total:0, tickets:0, transferencias:[] },
           B: { metodos: metodosVacios(), fuera:[], total:0 } };
}
// Un pago fuera del punto de venta: ¿lo cobró el local? (anticipo o pago capturado por el colaborador; los pedidos
// viejos sin dato de quién lo capturó cuentan como del local, igual que antes)
function esDelLocal(rol){ return rol !== 'director'; }

async function dineroPorDia(desde, hasta){
  const ini = new Date(desde + 'T00:00:00'), fin = new Date(hasta + 'T00:00:00'); fin.setDate(fin.getDate() + 1);
  const desdePed = new Date(ini); desdePed.setDate(desdePed.getDate() - 60);
  const [rv, rp] = await Promise.all([
    sb.from('ventas').select('id,fecha,total,monto_local,monto_pedidos,metodo_pago,pagos').gte('fecha', desde).lte('fecha', hasta),
    sb.from('pedidos').select('*').gte('fecha_entrega', desdePed.toISOString()).lt('created_at', fin.toISOString())
  ]);
  if(rv.error) throw rv.error;
  if(rp.error) throw rp.error;
  const dias = {};
  const dia = f => (dias[f] = dias[f] || diaDineroVacio());
  const ventas = rv.data || [];
  // A: punto de venta
  ventas.forEach(v=>{
    const d = dia(v.fecha), t = Number(v.total) || 0;
    repartoVenta(v, t).forEach(r=>{ d.A.metodos[metodoVenta(r.m)] += r.monto; });
    d.A.mostrador += Number(v.monto_local) || 0;
    d.A.pedidosCaja += Number(v.monto_pedidos) || 0;
    d.A.total += t; d.A.tickets++;
  });
  // Transferencias cobradas en caja (con quién pagó y si Banxico la confirmó)
  const ids = ventas.map(v=> v.id);
  if(ids.length){
    const { data: trs } = await sb.from('transferencias').select('id,venta_id,monto,ordenante,estado,created_at').in('venta_id', ids);
    const fechaVenta = Object.fromEntries(ventas.map(v=> [v.id, v.fecha]));
    (trs || []).forEach(t=>{ const f = fechaVenta[t.venta_id]; if(f) dia(f).A.transferencias.push(t); });
  }
  // Pagos de pedidos fuera del punto de venta: anticipos al capturar y pagos ingresados / por liga
  (rp.data || []).forEach(p=>{
    const entrega = fechaLocalDe(p.fecha_entrega);
    const base = { cliente: p.nombre_cliente || '', folio: p.folio, entrega };
    const poner = (f, monto, metodo, rol, origen, tipo)=>{
      if(!f || f < desde || f > hasta || !(monto > 0)) return;
      const d = dia(f), m = metodoVenta(metodo);
      const x = { ...base, monto, metodo: m, origen, tipo };
      if(esDelLocal(rol) && origen !== 'liga'){ d.A.metodos[m] += monto; d.A.extra += monto; d.A.extras.push(x); d.A.total += monto; }
      else { d.B.fuera.push(x); d.B.metodos[m] += monto; d.B.total += monto; }
    };
    poner(fechaLocalDe(p.created_at), Number(p.anticipo) || 0, p.metodo_pago, p.creado_rol, 'captura', 'Anticipo al agendar');
    pagosDe(p).forEach(x=>{
      if(x.origen === 'punto de venta') return;            // ya está en las ventas del punto de venta
      poner(fechaLocalDe(x.fecha), Number(x.monto) || 0, x.metodo, x.origen === 'liga' ? 'director' : (x.por || 'director'), x.origen || 'sistema',
        x.origen === 'liga' ? 'Liga de pago' : 'Pago ingresado');
    });
  });
  // B = A + lo de fuera
  Object.values(dias).forEach(d=>{
    METODOS_VENTA.forEach(m=> d.B.metodos[m] += d.A.metodos[m]);
    d.B.total += d.A.total;
  });
  return dias;
}

// ---------- Lista de días ----------
async function abrirHistorial(){
  document.querySelectorAll('nav button').forEach(b=>b.classList.remove('active'));
  document.getElementById('tab-historial').classList.add('active');
  document.querySelectorAll('.view').forEach(v=>v.classList.remove('active'));
  document.getElementById('view-historial').classList.add('active');
  const cont = document.getElementById('historial-contenido');
  cont.className = 'loading'; cont.textContent = 'Cargando historial...';

  const { data, error } = await sb.from('cierres_dia').select('fecha,cerrado').order('fecha', { ascending:false }).limit(60);
  if(error){ cont.className = 'empty'; cont.textContent = 'No se pudo cargar: ' + error.message; return; }
  if(!data || !data.length){ cont.className = 'empty'; cont.textContent = 'Todavía no hay días capturados.'; return; }
  const fechas = data.map(d=> d.fecha).sort();
  let dinero = null, err = '';
  try { dinero = await dineroPorDia(fechas[0], fechas[fechas.length - 1]); } catch(e){ err = e.message || String(e); }
  const filas = data.map(d=>{
    const f = new Date(d.fecha + 'T12:00:00').toLocaleDateString('es-MX', { weekday:'long', day:'numeric', month:'long' });
    const tot = dinero ? ((dinero[d.fecha] || diaDineroVacio()).B.total) : null;
    return `<tr class="click" onclick="abrirDetalleDia('${d.fecha}')"><td class="hz-izq">${f.charAt(0).toUpperCase() + f.slice(1)}</td>
      <td><span class="hz-etq ${d.cerrado ? 'ok' : 'esp'}">${d.cerrado ? 'Cerrado' : 'Sin cerrar'}</span></td>
      <td class="hz-fuerte">${tot == null ? '—' : fmtDinero(tot)}</td><td class="hz-flecha">›</td></tr>`;
  }).join('');
  cont.className = '';
  cont.innerHTML = `<div class="hz-card"><table class="hz-tabla">
      <thead><tr><th class="hz-izq">Fecha</th><th>Estado</th><th>Dinero total del día</th><th></th></tr></thead>
      <tbody>${filas}</tbody></table></div>
    ${err ? `<div class="hint">No se pudo calcular el dinero del día: ${escHtml(err)}</div>` : '<div class="hint">Dinero total del día = todo lo que entró ese día, en el local y fuera del local (anticipos, ligas de pago, transferencias).</div>'}`;
}

// ---------- Detalle de un día ----------
// filas: [{nombre, exis, in, merma, cortesia, cierre}]
function hzTablaInventario(titulo, filas, nombreCol){
  if(!filas.length) return `<div class="hz-card"><h3 class="hz-h3">${titulo}</h3><div class="hint" style="margin:0;">Sin captura este día.</div></div>`;
  const t = { exis:0, in:0, vend:0, merma:0, cortesia:0, cierre:0 };
  const cuerpo = filas.map(f=>{
    const v = vendidosDe(f);
    t.exis += f.exis||0; t.in += f.in||0; t.vend += v; t.merma += f.merma||0; t.cortesia += f.cortesia||0; t.cierre += f.cierre||0;
    return `<tr><td class="hz-izq">${escHtml(f.nombre)}</td><td>${f.exis||0}</td><td>${f.in||0}</td><td>${v}</td><td>${f.merma||0}</td><td>${f.cortesia||0}</td><td class="hz-cierre">${f.cierre||0}</td></tr>`;
  }).join('');
  return `<div class="hz-card"><h3 class="hz-h3">${titulo}</h3><div class="hz-scroll"><table class="hz-tabla">
    <thead><tr><th class="hz-izq">${nombreCol || 'Producto'}</th><th>Existencia</th><th><span class="hz-signo">+</span> Entradas</th><th><span class="hz-signo">−</span> Vendidos</th><th><span class="hz-signo">−</span> Merma</th><th><span class="hz-signo">−</span> Cortesía</th><th>= Cierre</th></tr></thead>
    <tbody>${cuerpo}<tr class="hz-tot"><td class="hz-izq">Total</td><td>${t.exis}</td><td>${t.in}</td><td>${t.vend}</td><td>${t.merma}</td><td>${t.cortesia}</td><td class="hz-cierre">${t.cierre}</td></tr></tbody>
  </table></div></div>`;
}
const hzFila = (concepto, monto, clase) => `<div class="hz-fila${clase ? ' ' + clase : ''}"><span>${concepto}</span><b>${fmtDinero(monto)}</b></div>`;
const hzMetodo = { efectivo:'Efectivo', tarjeta:'Tarjeta', transferencia:'Transferencia', otro:'Sin método' };

async function abrirDetalleDia(fecha){
  document.querySelectorAll('.view').forEach(v=>v.classList.remove('active'));
  document.getElementById('view-historial-detalle').classList.add('active');
  const fl = new Date(fecha + 'T12:00:00').toLocaleDateString('es-MX', { weekday:'long', day:'numeric', month:'long', year:'numeric' });
  document.getElementById('historial-detalle-titulo').textContent = fl.charAt(0).toUpperCase() + fl.slice(1);
  const cont = document.getElementById('historial-detalle-contenido');
  cont.innerHTML = '<div class="loading">Cargando...</div>';

  const d0 = new Date(fecha + 'T00:00:00'), d1 = new Date(d0); d1.setDate(d1.getDate() + 1);
  let errDinero = '';
  const [rc, rprev, dinero, rped] = await Promise.all([
    sb.from('cierres_dia').select('*').eq('fecha', fecha).maybeSingle(),
    sb.from('cierres_dia').select('corte_caja').lt('fecha', fecha).order('fecha', { ascending:false }).limit(1).maybeSingle(),
    dineroPorDia(fecha, fecha).then(r=> r[fecha] || diaDineroVacio(), e=>{ errDinero = e.message || String(e); return null; }),
    sb.from('pedidos').select('*').gte('fecha_entrega', d0.toISOString()).lt('fecha_entrega', d1.toISOString()).order('fecha_entrega')
  ]);
  if(rc.error || !rc.data){ cont.innerHTML = '<div class="empty">No se pudo cargar el detalle.</div>'; return; }
  const data = rc.data;
  if(catalogosListos) await catalogosListos;

  const tieneDatos = it => it && (it.in || it.exis || it.cierre || it.merma || it.cortesia);
  const filasDe = (obj, lista) => [...new Set([...(lista || []), ...Object.keys(obj || {})])].map(n=> ({ nombre:n, ...((obj || {})[n] || {}) })).filter(tieneDatos);
  const mini = [], chico = [];
  PASTEL_SABORES.forEach(n=>{
    const it = (data.pasteles || {})[n] || {};
    if(tieneDatos(it.mini)) mini.push({ nombre:n, ...it.mini });
    if(tieneDatos(it.chico)) chico.push({ nombre:n, ...it.chico });
  });

  // ---- Corte de caja ----
  const cc = data.corte_caja || {};
  const fondoAyer = Number(((rprev.data || {}).corte_caja || {}).fondo_caja) || 0;
  const denom = cc.denominaciones || {};
  const contado = DENOMINACIONES.reduce((a, d)=> a + (Number(denom[d]) || 0) * d, 0);
  const gastos = Number(cc.gastos) || 0, fondoDeja = Number(cc.fondo_caja) || 0;
  let corte = '';
  if(dinero){
    const A = dinero.A, B = dinero.B;
    const debe = fondoAyer + A.metodos.efectivo - gastos;
    const dif = contado - debe;
    const trs = A.transferencias.slice().sort((a, b)=> String(a.created_at).localeCompare(String(b.created_at)));
    const hora = t => t ? new Date(t).toLocaleTimeString('es-MX', { hour:'2-digit', minute:'2-digit' }) : '';
    const agrupa = (lista, prueba) => lista.filter(prueba);
    const futuros = agrupa(B.fuera, x=> x.entrega && x.entrega > fecha), otros = agrupa(B.fuera, x=> !(x.entrega && x.entrega > fecha));
    const lineaFuera = x => `<div class="hz-fila hz-sub"><span>${escHtml(x.cliente)}${x.folio ? ' · P-' + escHtml(x.folio) : ''}${x.entrega ? ' · entrega ' + escHtml(new Date(x.entrega + 'T12:00:00').toLocaleDateString('es-MX', { day:'numeric', month:'short' })) : ''} · ${escHtml(x.tipo.toLowerCase())}, ${hzMetodo[x.metodo].toLowerCase()}</span><b>${fmtDinero(x.monto)}</b></div>`;
    corte = `
      <h2 class="hz-h2">Corte de caja</h2>
      <h3 class="hz-h3" style="margin-top:6px;">A. Corte del local <span class="hz-etq ok">lo ve quien atiende</span></h3>
      <div class="hint" style="margin:2px 0 8px;">Lo que se cobró en la caja del local. Debe cuadrar con el efectivo, con el corte de la terminal y con las transferencias validadas en caja.</div>
      <div class="hz-tres">
        <div class="hz-card"><h3 class="hz-h3">Cobrado en el local</h3><div class="hz-grande">${fmtDinero(A.total)}</div>
          ${hzFila('Efectivo', A.metodos.efectivo)}${hzFila('Tarjeta <span class="hz-signo">(debe coincidir con la terminal)</span>', A.metodos.tarjeta)}${hzFila('Transferencia', A.metodos.transferencia)}${A.metodos.otro ? hzFila('Sin método', A.metodos.otro) : ''}
          <div class="hz-fila hz-total"><span>¿Qué se cobró?</span><span></span></div>
          ${hzFila('Vitrina / mostrador', A.mostrador, 'hz-sub')}${hzFila('Pedidos cobrados en caja', A.pedidosCaja, 'hz-sub')}${A.extra ? hzFila('Anticipos y pagos capturados en el local', A.extra, 'hz-sub') : ''}
        </div>
        <div class="hz-card"><h3 class="hz-h3">Transferencias en caja</h3>
          ${trs.length ? trs.map(t=> `<div class="hz-fila"><span>${escHtml(t.ordenante || 'Sin nombre')} · ${hora(t.created_at)}</span><b>${fmtDinero(t.monto)} ${t.estado === 'liquidada' ? '✓' : '<span class="hz-signo">(a mano)</span>'}</b></div>`).join('')
            + hzFila('Total', trs.reduce((a, t)=> a + (Number(t.monto) || 0), 0), 'hz-total') + '<div class="hint" style="margin:6px 0 0;">✓ = Banxico la confirmó.</div>'
            : '<div class="hint" style="margin:0;">No hubo transferencias en caja.</div>'}
        </div>
        <div class="hz-card"><h3 class="hz-h3">Caja (efectivo)</h3>
          ${hzFila('Fondo de ayer', fondoAyer)}${hzFila('<span class="hz-signo">+</span> Efectivo cobrado', A.metodos.efectivo)}${hzFila('<span class="hz-signo">−</span> Gastos pagados en efectivo', gastos)}
          ${hzFila('Debe haber', debe, 'hz-total')}
          ${contado ? hzFila('Se contó', contado) + `<div class="hz-cuadra ${Math.abs(dif) < 1 ? 'ok' : 'mal'}">${Math.abs(dif) < 1 ? 'Cuadra' : dif > 0 ? 'Sobran ' + fmtDinero(dif) : 'Faltan ' + fmtDinero(-dif)}</div>` : '<div class="hint">No se capturó el conteo de efectivo.</div>'}
          ${fondoDeja ? hzFila('Fondo que se deja', fondoDeja) + (contado ? hzFila('Se retira', Math.max(0, contado - fondoDeja)) : '') : ''}
        </div>
      </div>
      <h3 class="hz-h3" style="margin-top:18px;">B. Todo el dinero del día <span class="hz-etq esp">solo directora</span></h3>
      <div class="hint" style="margin:2px 0 8px;">Todo lo que entró ese día, por cualquier lado: el local más lo que pagaron fuera del local.</div>
      <div class="hz-dos">
        <div class="hz-card"><h3 class="hz-h3">Total del día</h3><div class="hz-grande">${fmtDinero(B.total)}</div>
          ${hzFila('Efectivo', B.metodos.efectivo)}${hzFila('Tarjeta', B.metodos.tarjeta)}${hzFila('Transferencia', B.metodos.transferencia)}${B.metodos.otro ? hzFila('Sin método', B.metodos.otro) : ''}</div>
        <div class="hz-card"><h3 class="hz-h3">¿De dónde vino?</h3>
          ${hzFila('Local (cuadro A)', A.total)}
          ${futuros.length ? hzFila('Anticipos y pagos de pedidos por entregar', futuros.reduce((a, x)=> a + x.monto, 0)) + futuros.map(lineaFuera).join('') : ''}
          ${otros.length ? hzFila('Pagos de pedidos ya entregados o de ese día', otros.reduce((a, x)=> a + x.monto, 0)) + otros.map(lineaFuera).join('') : ''}
          ${!B.fuera.length ? '<div class="hint" style="margin:6px 0 0;">No hubo pagos fuera del local.</div>' : ''}
          ${hzFila('Total', B.total, 'hz-total')}
        </div>
      </div>`;
  } else {
    corte = `<h2 class="hz-h2">Corte de caja</h2><div class="empty">No se pudo calcular el dinero del día: ${escHtml(errDinero)}</div>`;
  }

  // ---- Pedidos entregados ----
  const peds = rped.data || [];
  const filasPed = peds.map(p=>{
    const venta = Math.max(0, (Number(p.precio) || 0) - (Number(p.descuento_entrega) || 0));
    let antes = 0, ese = 0;
    if(Number(p.anticipo) > 0){ if(fechaLocalDe(p.created_at) < fecha) antes += Number(p.anticipo); else ese += Number(p.anticipo); }
    pagosDe(p).forEach(x=>{ const m = Number(x.monto) || 0; if(fechaLocalDe(x.fecha) < fecha) antes += m; else ese += m; });
    ese += Number(p.pago_entrega) || 0;
    const prod = p.categoria === 'pastel' ? `Pastel ${formatNombre(p.tamano_o_sabor).toLowerCase()} ${formatNombre(p.sabor)}` : ({ cupcake:'Cupcakes', individual:'Cuchareables', panque:'Panqués' }[p.categoria] || formatNombre(p.categoria)) + (p.sabor ? ': ' + p.sabor : '');
    return { html: `<tr><td class="hz-izq">${escHtml(p.nombre_cliente || '')}<div class="hz-mini">${escHtml(prod)}</div></td><td>${fmtDinero(venta)}</td><td>${fmtDinero(antes)}</td><td>${fmtDinero(ese)}</td><td>${Math.max(0, venta - antes - ese) > 0 ? `<b>${fmtDinero(Math.max(0, venta - antes - ese))}</b>` : '—'}</td></tr>`, venta, antes, ese };
  });
  const sum = k => filasPed.reduce((a, x)=> a + x[k], 0);
  const bloquePed = `<h2 class="hz-h2">Pedidos entregados (${peds.length})</h2>
    ${peds.length ? `<div class="hz-card"><div class="hz-scroll"><table class="hz-tabla"><thead><tr><th class="hz-izq">Cliente</th><th>Total</th><th>Pagado antes</th><th>Cobrado ese día</th><th>Por cobrar</th></tr></thead>
      <tbody>${filasPed.map(x=> x.html).join('')}<tr class="hz-tot"><td class="hz-izq">Total</td><td>${fmtDinero(sum('venta'))}</td><td>${fmtDinero(sum('antes'))}</td><td>${fmtDinero(sum('ese'))}</td><td></td></tr></tbody></table></div></div>`
      : '<div class="hint">No hubo pedidos con entrega este día.</div>'}`;

  cont.innerHTML = `
    <div class="hz-abas"><a href="#hz-cupcakes">Cupcakes</a><a href="#hz-pasteles">Pasteles</a><a href="#hz-cuchareables">Cuchareables</a><a href="#hz-panques">Panqués</a><a href="#hz-corte">Corte de caja</a><a href="#hz-pedidos">Pedidos entregados</a></div>
    <div class="hint" style="margin:6px 0 0;">Existencia + Entradas − Vendidos − Merma − Cortesía = <b>Cierre</b>.</div>
    <div id="hz-cupcakes">${hzTablaInventario('Cupcakes', filasDe(data.cupcakes, CUPCAKE_SABORES), 'Sabor')}</div>
    <div id="hz-pasteles" class="hz-dos">${hzTablaInventario('Pasteles mini', mini, 'Sabor')}${hzTablaInventario('Pasteles chicos', chico, 'Sabor')}</div>
    <div id="hz-cuchareables">${hzTablaInventario('Cuchareables', filasDe(data.individuales, INDIVIDUAL_PRODUCTOS))}</div>
    <div id="hz-panques">${hzTablaInventario('Panqués', filasDe(data.panques, PANQUE_PRODUCTOS))}</div>
    <div id="hz-corte">${corte}</div>
    <div id="hz-pedidos">${bloquePed}</div>`;
  cont.querySelectorAll('.hz-abas a').forEach(a=> a.onclick = e=>{ e.preventDefault(); const el = document.querySelector(a.getAttribute('href')); if(el) el.scrollIntoView({ behavior:'smooth', block:'start' }); });
}

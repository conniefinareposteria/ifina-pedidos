// Pedidos → "Pendientes por verificar" (solo directora).
//  1. Comprobante subido, falta que el sistema lo confirme: transferencias guardadas que Banxico todavía no confirma.
//     Cada una guarda lo que se leyó y sus fotos: "Agregar foto" la vuelve a leer con todas; "Revisar todas" las corre otra vez.
//  2. Pagos por transferencia sin comprobante confirmado: pedidos y ventas cobrados por transferencia sin un comprobante ligado.
// Datos: transferencias, pedidos y ventas; acciones de la Edge Function bright-task (releer, revisar_pendientes) y sql/058.

let verDatos = { trans: [], pagos: [] };
let verRevisando = false;
const VER_DIAS = 30;

function verDesde(){ const d = new Date(); d.setDate(d.getDate() - VER_DIAS); return d; }
const verMonto = n => '$' + Number(n || 0).toLocaleString('es-MX', { maximumFractionDigits:2 });
const verFecha = f => f ? fechaDia(String(f).slice(0, 10)) : '';
// Mismo banco: lo marcó el sistema, o no trae clave de rastreo y el banco de origen es el mismo que el de la cuenta que recibe
// (si no se leyó la cuenta que recibe: el negocio tiene cuenta en el banco de origen, según las transferencias ya registradas).
const bancoDeCuenta = c => c ? (String(c).split('@')[1] || ('40' + String(c).slice(0, 3))) : '';
let verBancosNegocio = new Set();
const esMismoBanco = t => /^Es del mismo banco/.test(t.detalle || '')
  || (!t.clave_rastreo && !!t.banco_emisor && t.estado !== 'otra_cuenta'
      && (t.cuenta_destino ? bancoDeCuenta(t.cuenta_destino) === String(t.banco_emisor) : verBancosNegocio.has(String(t.banco_emisor))));
// Grupos por tipo de problema, para resolver todas las de un mismo tipo juntas
const VER_GRUPOS = [
  { k:'mismo',   tit:'Mismo banco',            ayuda:'Banxico no registra transferencias dentro del mismo banco. Revísalas en la app del banco y toca "Ya llegó".' },
  { k:'datos',   tit:'Faltan datos',           ayuda:'En la foto no se vio algún dato. Toca "Ver foto y datos", complétalo y revisa con Banxico.' },
  { k:'banxico', tit:'Banxico no la encuentra', ayuda:'Se buscó con los datos leídos y no aparece. Revisa en "Ver foto y datos" que sean iguales al comprobante.' },
  { k:'futura',  tit:'Fin de semana',          ayuda:'Hechas en fin de semana o fuera de horario: Banxico las confirma el siguiente día hábil y el sistema las revisa solo.' },
  { k:'otra',    tit:'A otra cuenta',          ayuda:'El comprobante no es a una cuenta del negocio.' },
];
let verGrupo = '';
function grupoVer(t){
  if(t.estado === 'otra_cuenta') return 'otra';
  if(esMismoBanco(t)) return 'mismo';
  if(/Banxico la registra el/.test(t.detalle || '')) return 'futura';
  if(t.estado === 'no_encontrada') return 'banxico';
  return 'datos';
}
function verElegirGrupo(k){ verGrupo = verGrupo === k ? '' : k; pintarVerificar(); }

async function cargarVerificar(soloConteo){
  const cont = document.getElementById('verificar-contenido');
  if(!soloConteo && cont) cont.innerHTML = '<div class="loading">Cargando…</div>';
  const desde = verDesde().toISOString();
  const [tr, ped, ven] = await Promise.all([
    traerTodas(()=> sb.from('transferencias').select('id,created_at,estado,detalle,monto,fecha,banco_emisor,banco_emisor_nombre,ordenante,concepto,clave_rastreo,cuenta_destino,pedido_id,venta_id,archivos').gte('created_at', desde)),
    traerTodas(()=> sb.from('pedidos').select('id,folio,nombre_cliente,anticipo,metodo_pago,pago_entrega,metodo_entrega,pagos,fecha_entrega,created_at').gte('created_at', desde)),
    traerTodas(()=> sb.from('ventas').select('id,fecha,created_at,total,metodo_pago,pagos').gte('created_at', desde))
  ]);
  if(tr.error || ped.error || ven.error){ if(cont && !soloConteo) cont.innerHTML = `<div class="empty">No se pudo cargar: ${escHtml((tr.error || ped.error || ven.error).message)}</div>`; return; }
  const trans = tr.data || [], peds = ped.data || [], vens = ven.data || [];
  verBancosNegocio = new Set(trans.filter(t=> t.cuenta_destino && t.estado !== 'otra_cuenta').map(t=> bancoDeCuenta(t.cuenta_destino)));
  const folioDePedido = {}; peds.forEach(p=> folioDePedido[p.id] = p.folio);
  const nombreDeFolio = {}; peds.forEach(p=> { if(p.folio) nombreDeFolio[p.folio] = nombreDeFolio[p.folio] || p.nombre_cliente; });

  // 1) Comprobantes sin confirmar. Si se subió varias veces la misma (mismo monto, fecha y banco, sin ligar), se muestra una sola.
  const pend = trans.filter(t=> t.estado !== 'liquidada' && t.estado !== 'repetida').sort((a, b)=> String(b.created_at).localeCompare(String(a.created_at)));
  const vistos = {}; const unicas = [];
  pend.forEach(t=>{
    // misma transferencia subida varias veces (aunque la IA leyera la clave distinta o cortada): mismo monto, fecha y banco
    const k = [t.monto, t.fecha, (t.banco_emisor_nombre || '').toLowerCase(), t.monto ? '' : (t.clave_rastreo || t.id)].join('|');
    const ligada = t.pedido_id || t.venta_id;
    if(!ligada && vistos[k]){ vistos[k].veces++; return; }
    const it = { ...t, veces:1, folio: t.pedido_id ? folioDePedido[t.pedido_id] : null };
    it.cliente = it.folio ? nombreDeFolio[it.folio] : '';
    if(!ligada) vistos[k] = it;
    unicas.push(it);
  });
  // Una sin ligar que ya tiene otra igual confirmada no se muestra (ya se resolvió con otra foto)
  const confirmadas = trans.filter(t=> t.estado === 'liquidada');
  verDatos.trans = unicas.filter(t=> t.pedido_id || t.venta_id || !confirmadas.some(c=> Number(c.monto) === Number(t.monto) && c.fecha === t.fecha && (c.banco_emisor_nombre || '').toLowerCase() === (t.banco_emisor_nombre || '').toLowerCase()));

  // 2) Pagos por transferencia sin comprobante ligado
  const ligadoPedido = {}, ligadoVenta = {};
  trans.filter(t=> t.estado !== 'otra_cuenta' && t.estado !== 'repetida').forEach(t=>{   // repetida = otro intento del mismo comprobante: no cuenta dos veces
    if(t.pedido_id){ const f = folioDePedido[t.pedido_id] || ('id' + t.pedido_id); ligadoPedido[f] = (ligadoPedido[f] || 0) + Number(t.monto || 0); }
    if(t.venta_id) ligadoVenta[t.venta_id] = (ligadoVenta[t.venta_id] || 0) + Number(t.monto || 0);
  });
  const esTr = m => String(m || '').toLowerCase() === 'transferencia';
  const porFolio = {};
  peds.forEach(p=>{
    let m = (esTr(p.metodo_pago) ? Number(p.anticipo || 0) : 0) + (esTr(p.metodo_entrega) ? Number(p.pago_entrega || 0) : 0)
      + (Array.isArray(p.pagos) ? p.pagos.filter(x=> esTr(x.metodo)).reduce((a, x)=> a + Number(x.monto || 0), 0) : 0);
    if(m <= 0) return;
    const f = p.folio || ('id' + p.id);
    const o = porFolio[f] = porFolio[f] || { tipo:'pedido', folio:p.folio, pedido_id:p.id, cliente:p.nombre_cliente, fecha:p.created_at, monto:0 };
    o.monto += m;
  });
  const pagos = Object.entries(porFolio).map(([f, o])=> ({ ...o, falta: o.monto - (ligadoPedido[f] || 0) })).filter(o=> o.falta > 0.5);
  vens.forEach(v=>{
    const m = esTr(v.metodo_pago) ? Number(v.total || 0)
      : (Array.isArray(v.pagos) ? v.pagos.filter(x=> esTr(x.metodo)).reduce((a, x)=> a + Number(x.monto || 0), 0) : 0);
    const falta = m - (ligadoVenta[v.id] || 0);
    if(m > 0 && falta > 0.5) pagos.push({ tipo:'venta', venta_id:v.id, fecha:v.created_at || v.fecha, monto:m, falta });
  });
  verDatos.pagos = pagos.sort((a, b)=> String(b.fecha).localeCompare(String(a.fecha)));

  ponerConteoVerificar(verDatos.trans.length + verDatos.pagos.length);
  if(!soloConteo) pintarVerificar();
}
function ponerConteoVerificar(n){
  const chip = document.querySelector('#pedidos-secciones .chip[data-s="verificar"]');
  if(chip) chip.textContent = n ? `Pendientes por verificar (${n})` : 'Pendientes por verificar';
}

function pintarVerificar(){
  const cont = document.getElementById('verificar-contenido'); if(!cont) return;
  const T = verDatos.trans, P = verDatos.pagos;
  const revisables = T.filter(t=> !esMismoBanco(t));
  cont.innerHTML = `
    <div class="ver-barra">
      <button type="button" class="primary" id="ver-todas" ${revisables.length && !verRevisando ? '' : 'disabled'} onclick="revisarTodasVerificar()">Revisar todas otra vez (${revisables.length})</button>
      <div class="hint" id="ver-progreso" style="margin:6px 0 0;">El sistema ya las revisa solo con Banxico cada 10 minutos, aunque nadie tenga la página abierta. Este botón es para forzarlo ahora (no bloquees el celular mientras revisa).</div>
    </div>
    <h3 class="ver-h">Comprobante subido, falta que el sistema lo confirme <span>${T.length}</span></h3>
    ${T.length ? htmlGruposVer(T) : '<div class="empty">No hay comprobantes pendientes.</div>'}
    <h3 class="ver-h">Pagos por transferencia sin comprobante confirmado <span>${P.length}</span></h3>
    ${P.length ? P.map(tarjetaVerPago).join('') : '<div class="empty">Todos los pagos por transferencia tienen comprobante.</div>'}`;
}
// Botones por tipo de problema (con cuántas hay) y, debajo, cada grupo con su explicación
function htmlGruposVer(T){
  const por = {}; T.forEach(t=> (por[grupoVer(t)] = por[grupoVer(t)] || []).push(t));
  const hay = VER_GRUPOS.filter(g=> por[g.k]);
  if(verGrupo && !por[verGrupo]) verGrupo = '';
  const chips = `<div class="ver-grupos">
    <button type="button" class="ver-g ${verGrupo ? '' : 'activo'}" onclick="verElegirGrupo('')">Todas (${T.length})</button>
    ${hay.map(g=> `<button type="button" class="ver-g ${verGrupo === g.k ? 'activo' : ''}" onclick="verElegirGrupo('${g.k}')">${escHtml(g.tit)} (${por[g.k].length})</button>`).join('')}</div>`;
  return chips + hay.filter(g=> !verGrupo || g.k === verGrupo).map(g=> `
    <div class="ver-grupo"><div class="ver-grupo-tit">${escHtml(g.tit)} <span>${por[g.k].length}</span></div>
    <div class="hint" style="margin:0 0 8px;">${escHtml(g.ayuda)}</div>
    ${htmlRecientesYViejasVer(por[g.k])}</div>`).join('');
}
// Las de más de 3 días que no están ligadas a ningún pedido ni venta van al final del grupo, separadas (no se esconden)
function htmlRecientesYViejasVer(L){
  const lim = new Date(); lim.setDate(lim.getDate() - 3);
  const vieja = t=> !t.pedido_id && !t.venta_id && new Date(t.created_at) < lim;
  const rec = L.filter(t=> !vieja(t)), vie = L.filter(vieja);
  return rec.map(tarjetaVerTrans).join('')
    + (vie.length ? `<div class="ver-grupo-tit" style="margin-top:12px; opacity:.8;">Más de 3 días y sin ligar a un pedido o venta <span>${vie.length}</span></div>${vie.map(tarjetaVerTrans).join('')}` : '');
}
function tarjetaVerTrans(t){
  const de = t.folio ? `Pedido P-${t.folio}${t.cliente ? ' · ' + escHtml(t.cliente) : ''}` : t.venta_id ? `Venta L-${t.venta_id}` : 'Sin ligar a un pago';
  const estado = t.estado === 'otra_cuenta' ? 'A otra cuenta' : esMismoBanco(t) ? 'Mismo banco: Banxico no la registra' : t.estado === 'no_encontrada' ? 'Banxico no la encuentra' : 'Faltan datos';
  return `<div class="ver-card" id="ver-t-${t.id}">
    <div class="ver-cab"><div><b>${verMonto(t.monto)}</b> · ${escHtml(t.banco_emisor_nombre || 'Banco sin leer')}${t.ordenante ? ' · ' + escHtml(t.ordenante) : ''}
      <small>${escHtml(de)} · ${t.fecha ? 'Transferencia del ' + escHtml(verFecha(t.fecha)) : 'Sin fecha'} · subida ${escHtml(verFecha(t.created_at))}${t.veces > 1 ? ' · se subió ' + t.veces + ' veces' : ''}</small></div>
      <span class="ver-estado">${estado}</span></div>
    <div class="ver-detalle">${escHtml(t.detalle || '')}</div>
    <div class="ver-acc">
      <label class="ver-btn"><input type="file" accept="image/*,application/pdf" multiple hidden onchange="agregarFotoVerificar(${t.id}, this)">Agregar foto</label>
      ${esMismoBanco(t) ? '' : `<button type="button" onclick="releerVerificar(${t.id}, this)">Volver a revisar</button>`}
      <button type="button" onclick="datosVerificar(${t.id})">Ver foto y datos</button>
      <button type="button" class="ver-mano" onclick="confirmarManoVerificar(${t.id})">Ya llegó (lo vi en la app)</button>
    </div>
    <div id="ver-datos-${t.id}"></div>
    <div class="hint ver-msg" style="margin:6px 0 0;"></div></div>`;
}
function tarjetaVerPago(p){
  const tit = p.tipo === 'pedido' ? `Pedido P-${p.folio ?? p.pedido_id}${p.cliente ? ' · ' + escHtml(p.cliente) : ''}` : `Venta del local L-${p.venta_id}`;
  const k = p.tipo === 'pedido' ? 'p' + p.pedido_id : 'v' + p.venta_id;
  return `<div class="ver-card" id="ver-p-${k}">
    <div class="ver-cab"><div><b>${escHtml(tit)}</b><small>${escHtml(verFecha(p.fecha))} · cobrado por transferencia ${verMonto(p.monto)}${p.falta < p.monto - 0.5 ? ' · sin comprobante ' + verMonto(p.falta) : ''}</small></div>
      <span class="ver-estado">Sin comprobante</span></div>
    <div class="ver-acc"><button type="button" onclick="subirComprobanteVerificar('${k}', ${p.falta})">Subir comprobante</button></div>
    <div id="ver-comp-${k}" style="margin-top:8px;"></div></div>`;
}

async function invocarTransfer(body){
  try{
    const { data, error } = await sb.functions.invoke('bright-task', { body });
    if(error){ let m = error.message || 'Error'; try{ const j = await error.context.json(); if(j && j.error) m = j.error; }catch(_){} return { error: m }; }
    return data || {};
  }catch(e){ return { error: String(e.message || e) }; }
}
function msgVer(id, txt){ const el = document.querySelector(`#ver-t-${id} .ver-msg`); if(el) el.textContent = txt; }
async function releerVerificar(id, btn){
  if(btn) btn.disabled = true; msgVer(id, 'Revisando…');
  const r = await invocarTransfer({ accion:'releer', id });
  msgVer(id, r.error ? 'No se pudo: ' + r.error : r.estado === 'liquidada' ? 'Sí llegó: confirmada.' : r.estado === 'repetida' ? 'Ya estaba confirmada en otro registro: se quita de pendientes.' : (r.detalle || 'Sigue pendiente.'));
  if(btn) btn.disabled = false;
  if(r.estado === 'liquidada' || r.estado === 'repetida') setTimeout(()=> cargarVerificar(), 1200);
}
async function agregarFotoVerificar(id, input){
  const fs = Array.from(input.files || []).slice(0, 10); input.value = '';
  if(!fs.length) return;
  msgVer(id, 'Leyendo con la foto nueva…');
  let archivos;
  try{ archivos = (await Promise.all(fs.map(archivoABase64))).map(a=> ({ archivo:a.base64, tipo:a.tipo })); }
  catch(e){ msgVer(id, String(e.message || e)); return; }
  const r = await invocarTransfer({ accion:'releer', id, archivos });
  msgVer(id, r.error ? 'No se pudo: ' + r.error : r.estado === 'liquidada' ? 'Sí llegó: confirmada.' : r.estado === 'repetida' ? 'Ya estaba confirmada en otro registro: se quita de pendientes.' : (r.detalle || 'Sigue pendiente.'));
  if(r.estado === 'liquidada' || r.estado === 'repetida') setTimeout(()=> cargarVerificar(), 1200);
}
// Ver la foto y los datos que pide Banxico; se pueden corregir o completar y volver a revisar
function datosVerificar(id){
  const box = document.getElementById('ver-datos-' + id); if(!box) return;
  if(box.dataset.abierto){ box.innerHTML = ''; delete box.dataset.abierto; return; }
  const t = verDatos.trans.find(x=> x.id === id); if(!t) return;
  box.dataset.abierto = '1';
  panelDatosTransfer(box, t, r=>{ if(r.estado === 'liquidada' || r.estado === 'repetida') setTimeout(()=> cargarVerificar(), 1500); });
}
async function confirmarManoVerificar(id){
  if(!confirm('¿Ya revisaste en la app del banco que este dinero llegó y está disponible?\nQuedará como confirmada.')) return;
  const { error } = await sb.rpc('transferencia_confirmar_mano', { p_id: id });
  if(error){ msgVer(id, 'No se pudo: ' + error.message); return; }
  cargarVerificar();
}
// Botón "Revisar todas": de 5 en 5 hasta acabar. Si Banxico pide esperar, espera un minuto y sigue solo.
async function revisarTodasVerificar(){
  if(verRevisando) return;
  const ids = verDatos.trans.filter(t=> !esMismoBanco(t)).map(t=> t.id);
  if(!ids.length) return;
  verRevisando = true;
  const btn = document.getElementById('ver-todas'), pr = document.getElementById('ver-progreso');
  if(btn) btn.disabled = true;
  let hechas = 0, confirmadas = 0;
  try{
    // Banxico bloquea si se le pregunta mucho seguido: si pide esperar, se para aquí y se avisa (antes se quedaba esperando sin fin)
    const cola = ids.slice();
    while(cola.length){
      const grupo = cola.splice(0, 5);
      if(pr) pr.textContent = `Revisando ${Math.min(hechas + grupo.length, ids.length)} de ${ids.length}… (${confirmadas} confirmadas hasta ahora)`;
      const r = await invocarTransfer({ accion:'revisar_pendientes', ids: grupo });
      if(r.error){
        if(pr) pr.textContent = /Failed to send|fetch|network|conexi/i.test(r.error)
          ? `Se cortó la conexión (pasa si se bloquea el celular o sales de la página). Revisadas: ${hechas} de ${ids.length}, ${confirmadas} confirmadas. El sistema sigue revisándolas solo.`
          : 'Se detuvo: ' + r.error;
        break;
      }
      const res = r.resultados || [];
      const otraVez = res.filter(x=> x.sin_revisar || /esperar/.test(x.detalle || '')).map(x=> x.id);
      confirmadas += res.filter(x=> x.estado === 'liquidada').length;
      hechas += res.length - otraVez.length;
      if(r.limite && otraVez.length){
        if(pr) pr.textContent = `Banxico está bloqueando consultas por ahora (pasa cuando se le pregunta mucho seguido). Revisadas: ${hechas} de ${ids.length}, ${confirmadas} confirmadas. No tienes que hacer nada: el sistema sigue revisando las demás solo, cada 10 minutos.`;
        break;
      }
    }
    if(pr && !/Se detuvo|Se cortó|Banxico está/.test(pr.textContent)) pr.textContent = `Listo: ${confirmadas} confirmadas de ${ids.length} revisadas.`;
  } finally {
    verRevisando = false;
    const msg = pr ? pr.textContent : '';
    await cargarVerificar();
    const pr2 = document.getElementById('ver-progreso'); if(pr2 && msg) pr2.textContent = msg;
  }
}
// Pago sin comprobante: se sube aquí y se liga a ese pedido o venta
function subirComprobanteVerificar(k, monto){
  const id = 'ver-comp-' + k;
  const box = document.getElementById(id); if(!box || box.dataset.listo) return;
  box.dataset.listo = '1';
  let c = null;
  c = crearComprobante(id, ()=> monto, { alTerminar: async r=>{
    if(!r || r.error || r.duplicada || r.estado === 'otra_cuenta' || !r.id) return;
    const pedido_id = k[0] === 'p' ? Number(k.slice(1)) : null, venta_id = k[0] === 'v' ? Number(k.slice(1)) : null;
    await c.vincular(pedido_id ? { pedido_id } : { venta_id });
    if(r.estado === 'liquidada') setTimeout(()=> cargarVerificar(), 1500);
  }});
}

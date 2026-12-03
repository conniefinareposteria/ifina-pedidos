// Cuentas de clientes ("Mi cuenta" en la página) y tarjeta de sellos.
// - Clientes (directora): configuración de la tarjeta, tarjeta del cliente, mandar acceso, entregar regalo.
// - Caja: identificar al cliente por teléfono para sumar la compra a su historial y su tarjeta.
// Los sellos se calculan en Supabase (tarjeta_cliente); aquí solo se muestran.

const URL_CUENTA = 'https://conniereposteria.com/cuenta.html';

// ---------- Configuración de la tarjeta (vista Clientes) ----------
let fidelidadCfg = null;
async function cargarConfigSellos(){
  const caja = document.getElementById('sellos-config'); if(!caja) return;
  const { data, error } = await sb.from('fidelidad_config').select('*').eq('id', 1).maybeSingle();
  if(error || !data){ caja.innerHTML = `<div class="hint" style="margin:0;">Tarjeta de sellos: no se pudo cargar la configuración${error ? ' (' + escHtml(error.message) + ')' : ''}.</div>`; return; }
  fidelidadCfg = data;
  const desde = new Date(data.desde + 'T12:00:00').toLocaleDateString('es-MX', { day:'numeric', month:'long', year:'numeric' });
  caja.innerHTML = `<div style="display:flex; justify-content:space-between; align-items:flex-start; gap:12px; flex-wrap:wrap;">
      <div><b>Tarjeta de sellos</b> · ${data.activo ? 'activa' : '<b>apagada</b>'}<br>
        <span class="hint" style="margin:0;">Compra de ${fmtDinero(data.monto_minimo)} o más = 1 sello · ${data.sellos_premio} sellos = ${escHtml(data.premio)} · cuentan compras desde el ${desde}</span></div>
      <button type="button" class="btn-secundario" onclick="editarConfigSellos()">Cambiar</button>
    </div>
    <div id="sellos-config-form" style="display:none; margin-top:12px;">
      <div class="cd-grid">
        <div class="field c3"><label>Compra mínima ($)</label><input type="number" id="sc-minimo" inputmode="decimal" value="${Number(data.monto_minimo)}"></div>
        <div class="field c3"><label>Sellos para el regalo</label><input type="number" id="sc-sellos" inputmode="numeric" value="${Number(data.sellos_premio)}"></div>
        <div class="field c6"><label>Regalo</label><input type="text" id="sc-premio" value="${escHtml(data.premio)}"></div>
        <div class="field c4"><label>Cuentan compras desde</label><input type="date" id="sc-desde" value="${escHtml(data.desde)}"></div>
        <div class="field c4"><label>Estado</label><select id="sc-activo"><option value="1"${data.activo ? ' selected' : ''}>Activa</option><option value="0"${data.activo ? '' : ' selected'}>Apagada</option></select></div>
        <div class="field c4" style="display:flex; align-items:flex-end;"><button type="button" class="primary" style="margin:0;" onclick="guardarConfigSellos()">Guardar</button></div>
        <div class="msg c12" id="sc-msg" style="margin:0;"></div>
      </div>
    </div>`;
}
function editarConfigSellos(){
  const f = document.getElementById('sellos-config-form');
  f.style.display = f.style.display === 'none' ? '' : 'none';
}
async function guardarConfigSellos(){
  const msg = document.getElementById('sc-msg'); msg.className = 'msg';
  const cambios = {
    monto_minimo: Number(document.getElementById('sc-minimo').value),
    sellos_premio: Math.round(Number(document.getElementById('sc-sellos').value)),
    premio: document.getElementById('sc-premio').value.trim(),
    desde: document.getElementById('sc-desde').value,
    activo: document.getElementById('sc-activo').value === '1',
  };
  if(!(cambios.monto_minimo >= 0) || !(cambios.sellos_premio >= 1) || !cambios.premio || !cambios.desde){
    msg.className = 'msg err'; msg.textContent = 'Revisa los datos: compra mínima, número de sellos, regalo y fecha.'; return;
  }
  const { data, error } = await sb.from('fidelidad_config').update(cambios).eq('id', 1).select();
  if(error || !data || !data.length){ msg.className = 'msg err'; msg.textContent = 'No se pudo guardar' + (error ? ': ' + error.message : '.'); return; }
  cargarConfigSellos();
}

// ---------- Ficha del cliente: tarjeta y acceso a "Mi cuenta" ----------
async function pintarTarjetaCliente(){
  const c = clienteEditando; const caja = document.getElementById('cd-sellos'); if(!c || !caja) return;
  caja.innerHTML = '<div class="hint" style="margin:0;">Cargando tarjeta de sellos…</div>';
  const { data: t, error } = await sb.rpc('tarjeta_cliente', { p_cliente: c.id });
  if(clienteEditando !== c) return;
  if(error || !t){ caja.innerHTML = `<div class="hint" style="margin:0;">No se pudo cargar la tarjeta${error ? ': ' + escHtml(error.message) : '.'}</div>`; return; }
  const meta = Number(t.meta || 10), llevo = Math.min(Number(t.sellos || 0), meta);
  const puntos = Array.from({ length: meta }, (_, i) => `<span class="sello-mini${i < llevo ? ' lleno' : ''}">${i < llevo ? '✓' : i + 1}</span>`).join('');
  const compras = (t.compras || []).slice(-12).reverse().map(x => `<div class="hint" style="margin:2px 0;">${escHtml(fechaDia(x.fecha))} · ${x.tipo === 'pedido' ? 'Pedido P-' + escHtml(x.referencia) : 'Mostrador, folio ' + escHtml(x.referencia)} · ${fmtDinero(x.monto)}</div>`).join('');
  const tel = telWhats(c.telefono || '');
  caja.innerHTML = `<div style="display:flex; justify-content:space-between; gap:14px; flex-wrap:wrap; align-items:flex-start;">
      <div>
        ${c.numero ? `<div class="hint" style="margin:0 0 4px; font-weight:700;">Cliente número ${numCliente(c.numero)}</div>` : ''}
        <div style="font-family:'Tinos',Georgia,serif; font-size:18px; font-weight:600;">Tarjeta de sellos: ${llevo} de ${meta}</div>
        <div class="sellos-mini" role="img" aria-label="${llevo} de ${meta} sellos">${puntos}</div>
        ${t.activo === false ? '<div class="hint">La tarjeta está apagada.</div>' : t.listo ? `<div class="msg ok" style="display:block; margin:6px 0 0;">Completó su tarjeta: le toca ${escHtml(t.premio)}.</div>` : ''}
        ${Number(t.sellos_usados) ? `<div class="hint" style="margin:4px 0 0;">Regalos entregados: ${Math.round(Number(t.sellos_usados) / meta)}</div>` : ''}
      </div>
      <div style="display:flex; flex-direction:column; gap:8px; min-width:220px;">
        <div class="hint" style="margin:0;">Mi cuenta: <b>${c.user_id ? 'ya tiene cuenta' : 'todavía no tiene cuenta'}</b></div>
        ${tel.length >= 12 ? `<button type="button" class="primary" style="margin:0;" onclick="mandarAccesoCliente()">${c.user_id ? 'Mandar liga para nueva contraseña' : 'Mandar acceso por WhatsApp'}</button>` : '<div class="hint" style="margin:0;">Falta un teléfono válido para mandar el acceso.</div>'}
        ${t.listo ? `<button type="button" class="btn-secundario" onclick="entregarRegaloCliente()">Entregar regalo</button>` : ''}
      </div>
    </div>
    ${compras ? `<details style="margin-top:10px;"><summary class="hint" style="cursor:pointer;">Compras que suman sello (${(t.compras || []).length})</summary>${compras}</details>` : ''}
    <div class="msg" id="cd-sellos-msg" style="margin:8px 0 0;"></div>`;
}
async function mandarAccesoCliente(){
  const c = clienteEditando; if(!c) return;
  const msg = document.getElementById('cd-sellos-msg'); msg.className = 'msg';
  const token = tokenLiga();
  const { error } = await sb.from('clientes_acceso').insert([{ token, cliente_id: c.id }]);
  if(error){ msg.className = 'msg err'; msg.textContent = 'No se pudo crear la liga: ' + error.message; return; }
  const liga = `${URL_CUENTA}?a=${token}`;
  const nombre = String(c.nombre || '').trim().split(/\s+/)[0];
  const texto = (c.user_id
      ? `Hola${nombre ? ' ' + nombre : ''}, aquí está tu liga para crear una contraseña nueva en tu cuenta de Connie Repostería Fina:`
      : `Hola${nombre ? ' ' + nombre : ''}, ya puedes ver tus datos y tus pedidos en tu cuenta de Connie Repostería Fina. Entra aquí y crea tu contraseña:`)
    + `\n${liga}\n\nTu usuario es tu número de teléfono.${c.numero ? ` Tu número de cliente es el ${numCliente(c.numero)}.` : ''} La liga sirve una sola vez durante 7 días.`;
  window.open(`https://wa.me/${telWhats(c.telefono)}?text=${encodeURIComponent(texto)}`, '_blank');
  msg.className = 'msg ok';
  msg.innerHTML = `Liga creada. Si no se abrió WhatsApp, <a href="#" onclick="navigator.clipboard.writeText(${escHtml(JSON.stringify(texto))}); this.textContent='Mensaje copiado'; return false;">copia el mensaje</a>.`;
}
async function entregarRegaloCliente(){
  const c = clienteEditando; if(!c) return;
  if(!confirm(`¿Entregar el regalo a ${nombreCompleto(c)}? Su tarjeta vuelve a empezar.`)) return;
  const msg = document.getElementById('cd-sellos-msg');
  const { error } = await sb.rpc('canjear_premio', { p_cliente: c.id, p_nota: null });
  if(error){ msg.className = 'msg err'; msg.textContent = 'No se pudo: ' + error.message; return; }
  await pintarTarjetaCliente();
  const m = document.getElementById('cd-sellos-msg'); m.className = 'msg ok'; m.textContent = 'Regalo entregado. La tarjeta empieza de nuevo.';
}

// ---------- Caja: cliente por teléfono ----------
let posCliente = null;          // { id, nombre, ... } del cliente identificado
let posClienteTimer = null;
function telDigitos(t){ return String(t || '').replace(/\D/g, '').slice(-10); }
function pintarClientePOS(html){ document.getElementById('pos-cli-info').innerHTML = html || ''; }
async function buscarClientePOS(){
  const tel = telDigitos(document.getElementById('pos-cli-tel').value);
  posCliente = null; guardarBorradorPOS();
  const esNumero = tel.length >= 1 && tel.length <= 6;
  if(!esNumero && tel.length < 10){ pintarClientePOS(tel.length ? '<span class="hint" style="margin:0;">Escribe el teléfono a 10 dígitos o el número de cliente.</span>' : ''); return; }
  pintarClientePOS('<span class="hint" style="margin:0;">Buscando…</span>');
  const { data, error } = await sb.rpc('buscar_cliente_tel', { p_tel: tel });
  if(telDigitos(document.getElementById('pos-cli-tel').value) !== tel) return;
  if(error){ pintarClientePOS(`<span class="hint" style="margin:0;">No se pudo buscar: ${escHtml(error.message)}</span>`); return; }
  if(data && data.length) return elegirClientePOS(data[0]);
  if(esNumero){ pintarClientePOS(`<span class="hint" style="margin:0;">No hay cliente con el número ${escHtml(tel)}.</span>`); return; }
  pintarClientePOS(`<div class="hint" style="margin:0 0 6px;">No está registrado. ¿Lo registramos?</div>
    <div style="display:flex; gap:6px;">
      <input type="text" id="pos-cli-nombre" placeholder="Nombre" style="flex:1; min-width:0;">
      <input type="text" id="pos-cli-apellido" placeholder="Apellido" style="flex:1; min-width:0;">
    </div>
    <button type="button" class="btn-secundario" style="margin-top:6px; width:100%;" onclick="registrarClientePOS()">Registrar</button>`);
}
async function elegirClientePOS(c){
  posCliente = c; guardarBorradorPOS();
  pintarClientePOS(`<div><b>${c.numero ? '#' + numCliente(c.numero) + ' · ' : ''}${escHtml(nombreCompleto(c))}</b> <a href="#" class="hint" onclick="quitarClientePOS(); return false;">Quitar</a></div><div class="hint" id="pos-cli-sellos" style="margin:0;"></div>`);
  const { data: t } = await sb.rpc('tarjeta_cliente', { p_cliente: c.id });
  const el = document.getElementById('pos-cli-sellos');
  if(!t || !el || posCliente !== c || t.activo === false) return;
  el.innerHTML = t.listo ? `<b>Completó su tarjeta:</b> le toca ${escHtml(t.premio)} (entregar desde Clientes).`
    : `Sellos: ${Math.min(t.sellos, t.meta)} de ${t.meta} · esta compra suma si es de ${fmtDinero(t.monto_minimo)} o más.`;
}
async function registrarClientePOS(){
  const nombre = (document.getElementById('pos-cli-nombre').value || '').trim();
  const apellido = (document.getElementById('pos-cli-apellido').value || '').trim();
  const telefono = telDigitos(document.getElementById('pos-cli-tel').value);
  if(!nombre){ alert('Escribe el nombre del cliente.'); return; }
  const { data, error } = await sb.from('clientes').insert([{ nombre, apellido: apellido || null, telefono }]).select();
  if(error || !data || !data.length){ alert('No se pudo registrar' + (error ? ': ' + error.message : '.')); return; }
  elegirClientePOS(data[0]);
}
function quitarClientePOS(){
  posCliente = null;
  const i = document.getElementById('pos-cli-tel'); if(i) i.value = '';
  pintarClientePOS(''); guardarBorradorPOS();
}
// Después de cobrar: liga la venta al cliente (no detiene la venta si falla)
async function asignarClienteVentaPOS(folio){
  if(!posCliente || !folio) return;
  const { error } = await sb.rpc('venta_asignar_cliente', { p_venta: folio, p_cliente: posCliente.id });
  if(error) console.error('No se pudo ligar la venta al cliente:', error.message);
}
document.getElementById('pos-cli-tel').addEventListener('input', ()=>{
  clearTimeout(posClienteTimer);
  posClienteTimer = setTimeout(buscarClientePOS, 500);
});

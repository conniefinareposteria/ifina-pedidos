// Nuevo pedido (agendar): carrito, corona, decorado, cliente, dirección, pago y guardado.
// También se usa para EDITAR un pedido (editarPedidoEnFormulario, al final).

let pedidoEnEdicion = null;
let direccionTextoEdicion = null;   // pedidos viejos que solo guardaban la dirección como texto
let edicionOrigen = 'view-lista';
let productosPedido = [];   // productos ya agregados al pedido (cada uno se guarda como un pedido aparte)

let carritos = {
  'cart-cupcake': { items: [], qtys: {} },
  'cart-individual': { items: [], qtys: {} },
  'cart-panque': { items: [], qtys: {} },
  'cart-rosca': { items: [], qtys: {} }
};
function renderCarrito(containerId){
  const carrito = carritos[containerId];
  const cont = document.getElementById(containerId);
  cont.innerHTML = '';
  carrito.items.forEach(item=>{
    if(!(item.nombre in carrito.qtys)) carrito.qtys[item.nombre] = 0;
    const row = document.createElement('div');
    row.className = 'cart-row';
    row.innerHTML = `
      <div class="cart-row-name">${formatNombre(item.nombre)}</div>
      <div class="qty-stepper">
        <button type="button" onclick="cambiarQty('${containerId}','${item.nombre}',-1)">−</button>
        <span id="qty-${containerId}-${item.nombre}">${carrito.qtys[item.nombre]}</span>
        <button type="button" onclick="cambiarQty('${containerId}','${item.nombre}',1)">+</button>
      </div>`;
    cont.appendChild(row);
  });
  const totalDiv = document.createElement('div');
  totalDiv.className = 'cart-total';
  totalDiv.id = containerId + '-total-line';
  cont.appendChild(totalDiv);
  actualizarTotalCarrito(containerId);
}
function cambiarQty(containerId, nombre, delta){
  const carrito = carritos[containerId];
  carrito.qtys[nombre] = Math.max(0, (carrito.qtys[nombre]||0) + delta);
  document.getElementById(`qty-${containerId}-${nombre}`).textContent = carrito.qtys[nombre];
  actualizarTotalCarrito(containerId);
}
function actualizarTotalCarrito(containerId){
  const carrito = carritos[containerId];
  let piezas = 0, total = 0;
  carrito.items.forEach(item=>{
    const q = carrito.qtys[item.nombre] || 0;
    piezas += q;
    total += q * item.precio;
  });
  const totalLine = document.getElementById(containerId + '-total-line');
  if(totalLine) totalLine.textContent = piezas > 0 ? `${piezas} piezas — $${total}` : 'Agrega cantidades arriba';
  document.getElementById('precio').value = total || '';
}
// ---------- Coronas ----------
let coronaQuiere = null;   // 'si' | 'no'
let coronaTipo = null;     // 'ambar' | 'color'

function coronaTamanoActual(){
  return (document.getElementById('sel-tamano').value || '').toLowerCase() === 'mini' ? 'mini' : 'normal';
}
function saborIncluyeCorona(){
  const sabor = document.getElementById('sel-sabor-pastel').value;
  const s = saboresPastelesData.find(x=>x.nombre === sabor);
  return !!(s && s.incluye_corona);
}
function precioBasePastel(){
  const opt = document.getElementById('sel-tamano').selectedOptions[0];
  if(!(opt && opt.dataset.precio)) return 0;
  return Number(opt.dataset.precio) + extraSaborTam(document.getElementById('sel-sabor-pastel').value, opt.value);
}
let decoradoActual = 'no';
let navidenaQuiere = null;   // 'si' | 'no' (solo en temporada)
function navidenaPrecioActual(){ return navidenaQuiere === 'si' ? precioNavidena(document.getElementById('sel-tamano').value) : 0; }
function recalcularPrecioPastel(){
  if(categoriaActual !== 'pastel') return;
  calcularPrecioPastel();
  actualizarFaltaPago();   // que "Falta por pagar" y el desglose se actualicen al cambiar tamaño, corona, etc.
}
function calcularPrecioPastel(){
  const base = precioBasePastel();
  let extra = 0;
  // Ámbar en un sabor que la incluye no cuesta; la de color siempre se cobra
  if(coronaQuiere === 'si' && coronaTipo && !(saborIncluyeCorona() && coronaTipo === 'ambar')) extra = precioCorona(coronaTipo, coronaTamanoActual());
  const nav = navidenaPrecioActual();
  const hint = document.getElementById('precio-hint');
  if(navidenaQuiere === 'si' && nav === null && decoradoActual !== 'si'){
    // Tamaño sin precio de decoración navideña (cheesecake, plancha…): se escribe a mano
    hint.innerHTML = `<b style="color:var(--rojo);">Decoración navideña en este tamaño: escribe el precio total.</b> Referencia: pastel ${fmtDinero(base)}${extra ? ' + corona ' + fmtDinero(extra) : ''}.`;
    return;
  }
  extra += nav || 0;
  if(decoradoActual === 'si'){
    // El decorado se cotiza: el precio lo escribe quien captura (no se llena solo)
    hint.innerHTML = `<b style="color:var(--rojo);">Pastel decorado: escribe el precio total.</b> Referencia: pastel ${fmtDinero(base)}${extra ? ' + corona ' + fmtDinero(extra) : ''}.`;
    return;
  }
  hint.textContent = 'Puedes editarlo si es un precio especial.';
  document.getElementById('precio').value = base ? base + extra : '';
}
function ponerDecorado(v){
  const antes = decoradoActual;
  decoradoActual = v;
  document.querySelectorAll('#decorado-chips .chip').forEach(c=>c.classList.toggle('selected', c.dataset.dec === v));
  document.getElementById('decorado-desc-wrap').style.display = v === 'si' ? 'block' : 'none';
  if(v === 'si' && antes !== 'si') document.getElementById('precio').value = '';
  if(v !== 'si') document.getElementById('decorado-desc').value = '';
  recalcularPrecioPastel();
}
document.querySelectorAll('#decorado-chips .chip').forEach(chip=> chip.addEventListener('click', ()=> ponerDecorado(chip.dataset.dec)));
function ponerCoronaChips(){
  document.querySelectorAll('#corona-si-no-chips .chip').forEach(c=>c.classList.toggle('selected', c.dataset.corona === coronaQuiere));
  document.querySelectorAll('#corona-tipo-chips .chip').forEach(c=>c.classList.toggle('selected', c.dataset.coronatipo === coronaTipo));
}
function actualizarCoronaUI(){
  const tamano = document.getElementById('sel-tamano').value;
  const sabor = document.getElementById('sel-sabor-pastel').value;
  const wrap = document.getElementById('corona-wrap');
  const decWrap = document.getElementById('decorado-wrap');
  if(categoriaActual === 'pastel' && tamano && sabor && !llevaCorona(sabor, tamano)){
    coronaQuiere = 'no'; coronaTipo = null; wrap.style.display = 'none'; actualizarNavidenaUI();
    decWrap.style.display = puede('pedidos_decorados') ? 'block' : 'none'; recalcularPrecioPastel(); return;
  }
  if(categoriaActual !== 'pastel' || !tamano || !sabor){ wrap.style.display = 'none'; decWrap.style.display = 'none'; actualizarNavidenaUI(); recalcularPrecioPastel(); return; }
  wrap.style.display = 'block';
  decWrap.style.display = puede('pedidos_decorados') ? 'block' : 'none';
  actualizarNavidenaUI();
  const incluida = saborIncluyeCorona();
  // Siempre se pregunta: aunque el sabor la incluya, la pueden quitar o cambiar a color
  document.getElementById('corona-incluida').style.display = incluida ? 'block' : 'none';
  document.getElementById('corona-pregunta').style.display = 'block';
  const tam = coronaTamanoActual();
  document.getElementById('corona-tipo-label').textContent = 'Tipo de corona ' + (tam === 'mini' ? 'mini' : 'normal');
  document.querySelector('#corona-tipo-chips [data-coronatipo="ambar"]').textContent = incluida ? 'Ámbar (incluida)' : `Ámbar (+${fmtDinero(precioCorona('ambar', tam))})`;
  document.querySelector('#corona-tipo-chips [data-coronatipo="color"]').textContent = `De color (+${fmtDinero(precioCorona('color', tam))})`;
  document.getElementById('corona-tipo-wrap').style.display = coronaQuiere === 'si' ? 'block' : 'none';
  document.getElementById('corona-color-wrap').style.display = (coronaQuiere === 'si' && coronaTipo === 'color') ? 'block' : 'none';
  ponerCoronaChips();
  recalcularPrecioPastel();
}
// Decoración navideña: se pregunta en todos los pasteles mientras esté en temporada
function actualizarNavidenaUI(){
  const wrap = document.getElementById('navidena-wrap');
  const tamano = document.getElementById('sel-tamano').value;
  const obligatoria = !pedidoEnEdicion && categoriaActual === 'pastel' && fechaNavidenaObligatoria(document.getElementById('fecha_entrega').value);
  if(obligatoria && tamano) navidenaQuiere = 'si';
  const ver = categoriaActual === 'pastel' && !!tamano && (navidenaActiva() || navidenaQuiere === 'si');
  wrap.style.display = ver ? 'block' : 'none';
  document.querySelector('#navidena-chips [data-nav="no"]').style.display = obligatoria ? 'none' : '';
  document.getElementById('navidena-label').textContent = obligatoria ? 'Decoración navideña (obligatoria del 22 al 24 de diciembre; va en lugar de la corona)' : '¿Lleva decoración navideña?';
  if(!ver){ if(!navidenaActiva()) navidenaQuiere = null; return; }
  const pr = precioNavidena(tamano);
  document.querySelector('#navidena-chips [data-nav="si"]').textContent = pr === null ? 'Sí (precio a mano)' : `Sí (+${fmtDinero(pr)})`;
  document.querySelectorAll('#navidena-chips .chip').forEach(c=> c.classList.toggle('selected', c.dataset.nav === navidenaQuiere));
}
document.querySelectorAll('#navidena-chips .chip').forEach(chip=> chip.addEventListener('click', ()=>{
  const antes = navidenaQuiere; navidenaQuiere = chip.dataset.nav;
  if(navidenaQuiere === 'si' && antes !== 'si' && precioNavidena(document.getElementById('sel-tamano').value) === null) document.getElementById('precio').value = '';
  // Decoración navideña o corona, no las dos (por el tamaño del pastel no caben)
  if(navidenaQuiere === 'si' && coronaQuiere === 'si'){ coronaQuiere = 'no'; coronaTipo = null; document.getElementById('corona-color').value = ''; actualizarCoronaUI(); }
  actualizarNavidenaUI(); recalcularPrecioPastel();
}));
function reiniciarCorona(){
  navidenaQuiere = null; document.getElementById('navidena-wrap').style.display = 'none';
  decoradoActual = 'no';
  document.querySelectorAll('#decorado-chips .chip').forEach(c=>c.classList.toggle('selected', c.dataset.dec === 'no'));
  document.getElementById('decorado-desc').value = '';
  document.getElementById('decorado-desc-wrap').style.display = 'none';
  document.getElementById('decorado-wrap').style.display = 'none';
  coronaQuiere = null;
  coronaTipo = null;
  document.getElementById('corona-color').value = '';
  ponerCoronaChips();
  document.getElementById('corona-wrap').style.display = 'none';
}
document.querySelectorAll('#corona-si-no-chips .chip').forEach(chip=>{
  chip.addEventListener('click', ()=>{
    coronaQuiere = chip.dataset.corona;
    if(coronaQuiere === 'no'){ coronaTipo = null; document.getElementById('corona-color').value = ''; }
    if(coronaQuiere === 'si' && navidenaQuiere === 'si') navidenaQuiere = 'no';   // corona o decoración navideña, no las dos
    actualizarCoronaUI();
  });
});
document.querySelectorAll('#corona-tipo-chips .chip').forEach(chip=>{
  chip.addEventListener('click', ()=>{
    coronaTipo = chip.dataset.coronatipo;
    if(coronaTipo !== 'color') document.getElementById('corona-color').value = '';
    actualizarCoronaUI();
  });
});
// Al elegir sabor: si incluye corona, queda marcada la ámbar incluida; si no, se tiene que contestar
document.getElementById('sel-sabor-pastel').addEventListener('change', ()=>{
  if(navidenaQuiere === 'si'){ coronaQuiere = 'no'; coronaTipo = null; }
  else if(saborIncluyeCorona()){ coronaQuiere = 'si'; coronaTipo = 'ambar'; }
  else { coronaQuiere = null; coronaTipo = null; }
  document.getElementById('corona-color').value = '';
  actualizarCoronaUI();
});
function limpiarCamposCategoria(){
  document.getElementById('sel-tamano').value = '';
  const selSabor = document.getElementById('sel-sabor-pastel');
  selSabor.innerHTML = '<option value="">Selecciona un tamaño primero</option>';
  carritos['cart-cupcake'].qtys = {};
  carritos['cart-individual'].qtys = {};
  carritos['cart-panque'].qtys = {};
  carritos['cart-rosca'].qtys = {};
  document.getElementById('precio').value = '';
  reiniciarCorona();
}
let entregaActual = null;
let metodoPagoActual = null;
// ---------- Clientes y direcciones ----------
const CAMPOS_DIR = [
  {k:'calle', label:'Calle'},
  {k:'numero_exterior', label:'Número exterior'},
  {k:'numero_interior', label:'Número interior (opcional)'},
  {k:'colonia', label:'Colonia o fraccionamiento'},
  {k:'codigo_postal', label:'Código postal'},
  {k:'ciudad', label:'Ciudad'},
  {k:'referencias', label:'Referencias (entre calles, color de fachada, privada, etc.)'}
];
function htmlFormDireccion(pre){
  return `
    <div class="field"><label>Calle</label><input type="text" id="${pre}-calle"></div>
    <div class="row2">
      <div class="field"><label>Número exterior</label><input type="text" id="${pre}-numero_exterior"></div>
      <div class="field"><label>Número interior</label><input type="text" id="${pre}-numero_interior" placeholder="Opcional"></div>
    </div>
    <div class="field"><label>Colonia o fraccionamiento</label><input type="text" id="${pre}-colonia"></div>
    <div class="row2">
      <div class="field"><label>Código postal</label><input type="text" id="${pre}-codigo_postal" inputmode="numeric" maxlength="5"></div>
      <div class="field"><label>Ciudad</label><input type="text" id="${pre}-ciudad" value="Culiacán"></div>
    </div>
    <div class="field"><label>Referencias</label><textarea id="${pre}-referencias" placeholder="Entre calles, color de fachada, privada, etc."></textarea></div>`;
}
function leerDireccion(pre){
  const d = {};
  CAMPOS_DIR.forEach(c=>{ d[c.k] = (document.getElementById(`${pre}-${c.k}`).value || '').trim(); });
  return d;
}
function direccionVacia(d){
  return !d.calle && !d.numero_exterior && !d.numero_interior && !d.colonia && !d.codigo_postal && !d.referencias;
}
function faltaEnDireccion(d){
  const faltan = [];
  if(!d.calle) faltan.push('calle');
  if(!d.numero_exterior) faltan.push('número exterior');
  if(!d.colonia) faltan.push('colonia');
  return faltan;
}
function textoDireccion(d){
  if(!d) return '';
  let t = [d.calle, d.numero_exterior].filter(Boolean).join(' ');
  if(d.numero_interior) t += ` int. ${d.numero_interior}`;
  const partes = [t];
  if(d.colonia) partes.push(`Col. ${d.colonia}`);
  if(d.codigo_postal) partes.push(`C.P. ${d.codigo_postal}`);
  if(d.ciudad) partes.push(d.ciudad);
  let s = partes.filter(Boolean).join(', ');
  if(d.referencias) s += `. Ref: ${d.referencias}`;
  return s;
}
function direccionDeCliente(c){
  if(!c || !c.calle) return null;
  const d = {};
  CAMPOS_DIR.forEach(x=>{ d[x.k] = c[x.k] || ''; });
  return d;
}
function nombreCompleto(c){
  if(!c) return '';
  return [c.nombre, c.apellido].map(x=>(x||'').trim()).filter(Boolean).join(' ');
}
let clienteActual = null;
let dirOpcion = null;
let busquedaTimer = null;
function limpiarResultados(){
  const r = document.getElementById('cliente-resultados');
  r.innerHTML = '';
  r.classList.remove('visible');
}
async function buscarClientes(){
  const texto = document.getElementById('cliente-busqueda').value;
  const q = texto.replace(/[,()"\\%*]/g, ' ').replace(/\s+/g,' ').trim();
  const cont = document.getElementById('cliente-resultados');
  if(q.length < 1){ limpiarResultados(); return; }

  const { data, error } = await sb.from('clientes')
    .select('*')
    // Nombre que empieza con lo escrito, o cualquier palabra del nombre (apellido) que empiece igual,
    // o teléfono que contenga los números escritos
    .or(`nombre.ilike."${q}*",nombre.ilike."* ${q}*",apellido.ilike."${q}*",apellido.ilike."* ${q}*",telefono.ilike."*${q}*"`)
    .order('nombre')
    .limit(12);

  if(document.getElementById('cliente-busqueda').value !== texto) return; // ya escribió otra cosa
  cont.classList.add('visible');
  if(error){
    cont.innerHTML = `<div class="sin-resultados">No se pudo buscar: ${escHtml(error.message)}</div>`;
    return;
  }
  if(!data || data.length === 0){
    cont.innerHTML = '<div class="sin-resultados">No se encontró ningún cliente. Agrégalo con "+ Cliente nuevo".</div>';
    return;
  }
  cont.innerHTML = '';
  data.forEach(c=>{
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'resultado-cliente';
    const dir = direccionDeCliente(c);
    b.innerHTML = `<div class="rc-nombre">${escHtml(nombreCompleto(c))}</div>
      <div class="rc-sub">${escHtml(c.telefono || 'Sin teléfono')}${dir && dir.colonia ? ' · ' + escHtml(dir.colonia) : ''}</div>`;
    b.onclick = () => seleccionarCliente(c);
    cont.appendChild(b);
  });
}
document.getElementById('cliente-busqueda').addEventListener('input', ()=>{
  clearTimeout(busquedaTimer);
  busquedaTimer = setTimeout(buscarClientes, 150);
});
document.getElementById('cliente-busqueda').addEventListener('keydown', e=>{
  if(e.key === 'Enter') e.preventDefault();
});
function seleccionarCliente(c){
  clienteActual = c;
  limpiarResultados();
  document.getElementById('cliente-busqueda').value = '';
  document.getElementById('cliente-buscar-wrap').style.display = 'none';
  document.getElementById('cliente-nuevo-wrap').style.display = 'none';
  const dir = direccionDeCliente(c);
  const card = document.getElementById('cliente-seleccionado');
  card.innerHTML = `
    <div class="cc-nombre">${escHtml(nombreCompleto(c))}</div>
    <div class="cc-linea">${escHtml(c.telefono || 'Sin teléfono')}</div>
    <div class="cc-linea">${dir ? escHtml(textoDireccion(dir)) : 'Sin dirección guardada'}</div>
    <a href="#" onclick="quitarCliente(); return false;">Cambiar cliente</a>`;
  card.style.display = 'block';
  document.getElementById('pedido-resto').style.display = 'block';
  document.getElementById('pedido-sin-cliente').style.display = 'none';
  // Pedido de la página con dirección: se queda la que escribió el cliente (aunque tenga otra guardada)
  dirOpcion = (typeof solicitudEnRevision !== 'undefined' && solicitudEnRevision && solicitudEnRevision.direccion_detalle) ? 'nueva' : null;
  actualizarDireccionUI();
}
function quitarCliente(){
  clienteActual = null;
  dirOpcion = null;
  document.getElementById('cliente-seleccionado').style.display = 'none';
  document.getElementById('cliente-buscar-wrap').style.display = 'block';
  document.getElementById('pedido-resto').style.display = 'none';
  document.getElementById('pedido-sin-cliente').style.display = 'block';
  actualizarDireccionUI();
}
function abrirClienteNuevo(){
  const texto = document.getElementById('cliente-busqueda').value.trim();
  limpiarResultados();
  document.getElementById('cliente-buscar-wrap').style.display = 'none';
  document.getElementById('cliente-nuevo-wrap').style.display = 'block';
  document.getElementById('cn-msg').className = 'msg';
  // Si ya había escrito algo en el buscador, se pasa al campo que corresponda
  if(texto){
    if(/^[\d\s+()-]+$/.test(texto)) document.getElementById('cn-telefono').value = texto;
    else document.getElementById('cn-nombre').value = texto;
  }
  prellenarClienteDeSolicitud();
  document.getElementById('cn-nombre').focus();
}
function limpiarFormCliente(){
  document.getElementById('cn-nombre').value = '';
  document.getElementById('cn-apellido').value = '';
  document.getElementById('cn-telefono').value = '';
  CAMPOS_DIR.forEach(c=>{ document.getElementById(`cn-${c.k}`).value = c.k === 'ciudad' ? 'Culiacán' : ''; });
  document.getElementById('cn-msg').className = 'msg';
}
function cancelarClienteNuevo(){
  limpiarFormCliente();
  document.getElementById('cliente-nuevo-wrap').style.display = 'none';
  document.getElementById('cliente-buscar-wrap').style.display = 'block';
}
async function guardarClienteNuevo(){
  const msg = document.getElementById('cn-msg');
  msg.className = 'msg';
  const nombre = document.getElementById('cn-nombre').value.trim();
  const apellido = document.getElementById('cn-apellido').value.trim();
  const telefono = document.getElementById('cn-telefono').value.trim();
  if(!nombre){ msg.className = 'msg err'; msg.textContent = 'Falta el nombre del cliente.'; return; }
  if(!apellido){ msg.className = 'msg err'; msg.textContent = 'Falta el apellido del cliente.'; return; }
  if(!telefono){ msg.className = 'msg err'; msg.textContent = 'Falta el teléfono.'; return; }

  const dir = leerDireccion('cn');
  const conDireccion = !direccionVacia(dir);
  if(conDireccion){
    const faltan = faltaEnDireccion(dir);
    if(faltan.length){
      msg.className = 'msg err';
      msg.textContent = 'A la dirección le falta: ' + faltan.join(', ') + '. Complétala o déjala vacía.';
      return;
    }
  }

  const nuevo = { nombre, apellido, telefono };
  CAMPOS_DIR.forEach(c=>{ nuevo[c.k] = conDireccion ? (dir[c.k] || null) : null; });

  const btn = document.getElementById('btn-guardar-cliente');
  btn.disabled = true; btn.textContent = 'Guardando...';
  const { data, error } = await sb.from('clientes').insert([nuevo]).select().single();
  btn.disabled = false; btn.textContent = 'Guardar cliente';

  if(error){
    msg.className = 'msg err';
    msg.textContent = 'No se pudo guardar el cliente: ' + error.message;
    return;
  }
  limpiarFormCliente();
  seleccionarCliente(data);
}
function actualizarDireccionUI(){
  const wrap = document.getElementById('direccion-wrap');
  const esDomicilio = entregaActual === 'domicilio';
  wrap.style.display = esDomicilio ? 'block' : 'none';
  if(!esDomicilio) return;

  const guardada = direccionDeCliente(clienteActual);
  const chips = document.getElementById('dir-opcion-chips');
  if(guardada){
    chips.style.display = 'flex';
    if(!dirOpcion) dirOpcion = 'guardada';
  } else {
    chips.style.display = 'none';
    dirOpcion = 'nueva';
  }
  chips.querySelectorAll('.chip').forEach(c=>c.classList.toggle('selected', c.dataset.dir === dirOpcion));

  const txt = document.getElementById('dir-guardada-texto');
  if(dirOpcion === 'guardada'){
    txt.innerHTML = `<div class="cc-linea" style="margin:0;">${escHtml(textoDireccion(guardada))}</div>`;
    txt.style.display = 'block';
  } else {
    txt.style.display = 'none';
  }
  document.getElementById('dir-nueva-form').style.display = dirOpcion === 'nueva' ? 'block' : 'none';
  document.getElementById('dir-nueva-hint').style.display = (dirOpcion === 'nueva' && clienteActual) ? 'block' : 'none';
}
let recibeOpcion = 'cliente';
function ponerRecibe(op){
  recibeOpcion = op;
  document.querySelectorAll('#recibe-chips .chip').forEach(c=>c.classList.toggle('selected', c.dataset.recibe === op));
  document.getElementById('recibe-otra-wrap').style.display = op === 'otra' ? 'block' : 'none';
  if(op !== 'otra'){
    document.getElementById('recibe-nombre').value = '';
    document.getElementById('recibe-telefono').value = '';
  }
}
document.querySelectorAll('#recibe-chips .chip').forEach(chip=>{
  chip.addEventListener('click', ()=> ponerRecibe(chip.dataset.recibe));
});
document.querySelectorAll('#dir-opcion-chips .chip').forEach(chip=>{
  chip.addEventListener('click', ()=>{
    dirOpcion = chip.dataset.dir;
    actualizarDireccionUI();
  });
});
document.getElementById('cn-direccion').innerHTML = htmlFormDireccion('cn');
document.getElementById('dir-nueva-form').innerHTML = htmlFormDireccion('pd');
document.querySelectorAll('#entrega-chips .chip').forEach(chip=>{
  chip.addEventListener('click', ()=>{
    document.querySelectorAll('#entrega-chips .chip').forEach(c=>c.classList.remove('selected'));
    chip.classList.add('selected');
    entregaActual = chip.dataset.entrega;
    actualizarDireccionUI();
    const esDom = entregaActual === 'domicilio';
    document.getElementById('recibe-wrap').style.display = esDom ? 'block' : 'none';
    document.getElementById('domicilio-costo-wrap').style.display = esDom ? 'block' : 'none';
    actualizarFaltaPago();
    if(!esDom) ponerRecibe('cliente');
    document.getElementById('hora-label').textContent = 'Hora';
  });
});
document.querySelectorAll('#metodo-pago-chips .chip').forEach(chip=>{
  chip.addEventListener('click', ()=>{
    document.querySelectorAll('#metodo-pago-chips .chip').forEach(c=>c.classList.remove('selected'));
    chip.classList.add('selected');
    metodoPagoActual = chip.dataset.metodo;
    compNP.mostrar(metodoPagoActual === 'transferencia');
  });
});
// Comprobante obligatorio si el anticipo/pago es por transferencia (transferencias.js)
const compNP = crearComprobante('np-comprobante', ()=> leerNum('anticipo'), { campoMonto:'anticipo', fechaMinima: ()=> fechaHoyStr() });
let pagoDadoActual = null;
document.querySelectorAll('#pago-si-no-chips .chip').forEach(chip=>{
  chip.addEventListener('click', ()=>{
    document.querySelectorAll('#pago-si-no-chips .chip').forEach(c=>c.classList.remove('selected'));
    chip.classList.add('selected');
    pagoDadoActual = chip.dataset.pagosn;
    const esSi = pagoDadoActual === 'si';
    document.getElementById('pago-detalle').style.display = esSi ? 'block' : 'none';
    if(!esSi){
      document.getElementById('anticipo').value = '';
      metodoPagoActual = null;
      document.querySelectorAll('#metodo-pago-chips .chip').forEach(c=>c.classList.remove('selected'));
      compNP.mostrar(false);
    }
    actualizarFaltaPago();
  });
});
// Domicilio: lo que se cobra por el viaje (es del repartidor). Solo cuenta si la entrega es a domicilio.
function domicilioCapturado(){ return entregaActual === 'domicilio' ? (parseFloat(document.getElementById('domicilio_costo').value) || 0) : 0; }
function actualizarFaltaPago(){
  const pedido = (parseFloat(document.getElementById('precio').value) || 0) + productosPedido.reduce((a, x)=> a + (Number(x.precio)||0), 0);
  const dom = domicilioCapturado();
  const total = pedido + dom;
  const desc = Math.min(total, Math.max(0, parseFloat(document.getElementById('descuento-np').value) || 0));
  const pagado = (parseFloat(document.getElementById('anticipo').value) || 0) + desc;
  const falta = Math.max(0, total - pagado);
  document.getElementById('descuento-np-hint').textContent = desc > 0 ? `Total con descuento: ${fmtDinero(total - desc)}.` : 'Pesos que se le descuentan del total del pedido.';
  document.getElementById('falta-pago-display').textContent = '$' + falta;
  // Desglose: total del pedido, servicio a domicilio y total a pagar
  const caja = document.getElementById('np-totales');
  if(entregaActual === 'domicilio'){
    caja.style.display = 'block';
    caja.innerHTML = `<div><span>Total del pedido</span><b>${fmtDinero(pedido)}</b></div>
      <div><span>Servicio a domicilio</span><b>${dom ? fmtDinero(dom) : 'por definir'}</b></div>
      <div class="tot"><span>Total a pagar</span><b>${fmtDinero(total)}</b></div>`;
  } else { caja.style.display = 'none'; caja.innerHTML = ''; }
}
document.getElementById('domicilio_costo').addEventListener('input', actualizarFaltaPago);
document.getElementById('anticipo').addEventListener('input', actualizarFaltaPago);
document.getElementById('precio').addEventListener('input', actualizarFaltaPago);
document.querySelectorAll('#categoria-chips .chip').forEach(chip=>{
  chip.addEventListener('click', ()=>{
    document.querySelectorAll('#categoria-chips .chip').forEach(c=>c.classList.remove('selected'));
    chip.classList.add('selected');
    categoriaActual = chip.dataset.cat;

    limpiarCamposCategoria();

    document.getElementById('detalle-pastel').style.display = categoriaActual==='pastel' ? 'block':'none';
    document.getElementById('detalle-cupcake').style.display = categoriaActual==='cupcake' ? 'block':'none';
    document.getElementById('detalle-individual').style.display = categoriaActual==='individual' ? 'block':'none';
    document.getElementById('detalle-panque').style.display = categoriaActual==='panque' ? 'block':'none';
    document.getElementById('detalle-rosca').style.display = categoriaActual==='rosca' ? 'block':'none';
    document.getElementById('precio-wrap').style.display = 'block';
    document.getElementById('precio-label').textContent = productosPedido.length ? 'Precio de este producto' : 'Total';
    actualizarBotonAgregar();

    if(categoriaActual==='cupcake'){
      renderCarrito('cart-cupcake');
    } else if(categoriaActual==='individual'){
      renderCarrito('cart-individual');
    } else if(categoriaActual==='panque'){
      renderCarrito('cart-panque');
    } else if(categoriaActual==='rosca'){
      renderCarrito('cart-rosca');
    }
  });
});
document.getElementById('sel-tamano').addEventListener('change', (e)=>{
  const tamano = e.target.value;
  const opt = e.target.selectedOptions[0];
  document.getElementById('precio').value = opt && opt.dataset.precio ? opt.dataset.precio : '';

  const selSabor = document.getElementById('sel-sabor-pastel');
  const saborAntes = selSabor.value;   // si cambian de tamaño, el sabor se queda (si existe en el nuevo tamaño)
  selSabor.innerHTML = '<option value="">Selecciona...</option>';
  const esCheese = tamano.toLowerCase().includes('cheesecake');
  const lista = saboresPastelesData.filter(s=>{
    const esCC = s.nombre.startsWith('cc_');
    return esCheese ? esCC : !esCC;
  });
  lista.forEach(s=>{
    const opt = document.createElement('option');
    opt.value = s.nombre;
    opt.textContent = formatNombre(s.nombre);
    selSabor.appendChild(opt);
  });
  if(saborAntes && lista.some(x=> x.nombre === saborAntes)) selSabor.value = saborAntes;
  actualizarCoronaUI();
});
document.getElementById('form-pedido').addEventListener('submit', async (e)=>{
  e.preventDefault();
  const btn = document.getElementById('btn-guardar');
  const msg = document.getElementById('msg');
  msg.className = 'msg';

  if(!clienteActual){
    msg.className = 'msg err';
    msg.textContent = document.getElementById('cliente-nuevo-wrap').style.display === 'block'
      ? 'Primero toca "Guardar cliente" para dar de alta al cliente nuevo.'
      : 'Busca y selecciona al cliente, o agrégalo con "+ Cliente nuevo".';
    return;
  }

  // Productos: los ya agregados con "+ Agregar otro producto" y el que está en pantalla
  const productos = [...productosPedido];
  if(categoriaActual){
    const r = leerProductoActual();
    if(r.err){ msg.className = 'msg err'; msg.textContent = r.err; return; }
    productos.push(r.producto);
  }
  if(!productos.length){
    msg.className = 'msg err';
    msg.textContent = 'Selecciona qué va a llevar el pedido (pastel, cupcake o individual).';
    return;
  }
  // Producto repetido (p. ej. el pastel de la página ya está en la lista y se volvió a llenar abajo): confirmar antes de guardar
  if(categoriaActual && productosPedido.length){
    const k = x=> [x.categoria, x.tamano_o_sabor, x.sabor].join('|');
    const nuevo = productos[productos.length - 1];
    if(productosPedido.some(x=> k(x) === k(nuevo))){
      const txt = nuevo.categoria === 'pastel' ? `pastel ${formatNombre(nuevo.tamano_o_sabor)} de ${formatNombre(nuevo.sabor)}` : formatNombre(nuevo.sabor);
      if(!confirm(`Ojo: el ${txt} ya está en la lista de arriba y también lo llenaste abajo. Se guardarían ${productos.filter(x=> k(x) === k(nuevo)).length} iguales.\n\nAceptar = sí, son varios iguales.\nCancelar = regresar (para no duplicarlo, quita uno).`)) return;
    }
  }

  if(!entregaActual){
    msg.className = 'msg err';
    msg.textContent = 'Indica si recoge en el local o es a domicilio.';
    return;
  }

  let direccionDetalle = null;
  // Editando un pedido viejo que solo tenía la dirección en texto: si no se llenaron los campos, se conserva
  const conservaDirTexto = pedidoEnEdicion && direccionTextoEdicion && entregaActual === 'domicilio' && dirOpcion === 'nueva' && direccionVacia(leerDireccion('pd'));
  if(entregaActual === 'domicilio' && !conservaDirTexto){
    direccionDetalle = dirOpcion === 'guardada' ? direccionDeCliente(clienteActual) : leerDireccion('pd');
    const faltan = direccionDetalle ? faltaEnDireccion(direccionDetalle) : ['calle','número exterior','colonia'];
    if(faltan.length){
      msg.className = 'msg err';
      msg.textContent = 'A la dirección de entrega le falta: ' + faltan.join(', ') + '.';
      return;
    }
  }

  let recibeNombre = '', recibeTelefono = '';
  if(entregaActual === 'domicilio' && recibeOpcion === 'otra'){
    recibeNombre = document.getElementById('recibe-nombre').value.trim();
    recibeTelefono = document.getElementById('recibe-telefono').value.trim();
    if(!recibeNombre || !recibeTelefono){
      msg.className = 'msg err';
      msg.textContent = 'Falta el nombre y el teléfono de la persona que recibe.';
      return;
    }
  }

  const fecha = document.getElementById('fecha_entrega').value;
  if(!fecha){
    msg.className = 'msg err';
    msg.textContent = 'Falta la fecha de entrega.';
    return;
  }

  // En iPhone la rueda de la fecha arranca en el mes actual: si solo se mueve el día, queda en un mes que ya pasó.
  if(!pedidoEnEdicion && fecha < fechaHoyStr()){
    msg.className = 'msg err';
    msg.textContent = `La fecha de entrega quedó en ${fechaEnPalabras(fecha)}, que ya pasó. Revisa el mes y el año.`;
    document.getElementById('fecha_entrega').scrollIntoView({ behavior:'smooth', block:'center' });
    return;
  }

  let hora = document.getElementById('hora_entrega').value;
  if(!hora) hora = '11:00';
  const fecha_entrega = new Date(`${fecha}T${hora}:00`).toISOString();
  // Del 22 al 24 de diciembre: todos los pasteles con decoración navideña (los que se agregaron antes de poner la fecha también)
  if(!pedidoEnEdicion && fechaNavidenaObligatoria(fecha)){
    const sinNav = productos.filter(x=> x.categoria === 'pastel' && !x.deco_navidena);
    if(sinNav.length){
      msg.className = 'msg err';
      msg.textContent = 'Del 22 al 24 de diciembre todos los pasteles llevan decoración navideña. Quita y vuelve a agregar: ' + sinNav.map(x=> 'Pastel ' + formatNombre(x.tamano_o_sabor) + ' ' + formatNombre(x.sabor)).join(', ') + '.';
      return;
    }
  }

  if(!pedidoEnEdicion && !pagoDadoActual){
    msg.className = 'msg err';
    msg.textContent = 'Indica si dio anticipo, ya pagó completo, o sigue pendiente.';
    return;
  }
  if(!pedidoEnEdicion && pagoDadoActual === 'si' && !metodoPagoActual){
    msg.className = 'msg err';
    msg.textContent = 'Selecciona el método de pago.';
    return;
  }
  const conComprobante = !pedidoEnEdicion && pagoDadoActual === 'si' && metodoPagoActual === 'transferencia' && leerNum('anticipo') > 0;
  if(conComprobante && !(await compNP.revisarAntesDeGuardar())) return;

  const base = {
    cliente_id: clienteActual.id,
    nombre_cliente: nombreCompleto(clienteActual),
    telefono: clienteActual.telefono || '',
    fecha_entrega: fecha_entrega,
    entrega: entregaActual,
    direccion: conservaDirTexto ? direccionTextoEdicion : (direccionDetalle ? textoDireccion(direccionDetalle) : ''),
    direccion_detalle: direccionDetalle,
    recibe_nombre: recibeNombre || null,
    recibe_telefono: recibeTelefono || null,
    metodo_pago: metodoPagoActual || '',
    notas: document.getElementById('notas').value,
    domicilio_quien: entregaActual === 'domicilio' ? (document.getElementById('domicilio_quien').value.trim() || 'Pedro') : null
  };
  // Un renglón por producto. El anticipo se reparte proporcional al precio de cada uno.
  const anticipoTotal = Number(document.getElementById('anticipo').value) || 0;
  const partes = repartirAnticipo(anticipoTotal, productos.map(x=> Number(x.precio) || 0));
  // Descuento al agendar: se reparte entre los productos (queda como descuento del pedido; cuenta para "falta por pagar")
  const totalProductos = productos.reduce((a, x)=> a + (Number(x.precio) || 0), 0);
  const descTotal = pedidoEnEdicion ? 0 : Math.min(totalProductos, Math.max(0, Number(document.getElementById('descuento-np').value) || 0));
  const descPartes = descTotal > 0 ? repartirAnticipo(descTotal, productos.map(x=> Number(x.precio) || 0)) : productos.map(()=> 0);
  const grupo = productos.length > 1 ? nuevoIdGrupo() : null;
  // nota_producto: comentario de ese producto (pedidos de la página); se junta con las notas del pedido
  const filas = productos.map(({ nota_producto, ...prod }, k)=> ({
    ...base, ...prod,
    // todas las filas llevan el dato (si a una le falta, Supabase lo manda vacío y no deja guardar)
    deco_navidena: !!prod.deco_navidena, deco_navidena_precio: prod.deco_navidena ? (prod.deco_navidena_precio ?? null) : null,
    notas: [base.notas, nota_producto].filter(Boolean).join('\n'),
    precio: prod.precio || '0',
    anticipo: String(partes[k]),
    ...(descPartes[k] > 0 ? { descuento_entrega: descPartes[k] } : {}),
    ...(grupo ? { grupo, grupo_parte: k + 1, grupo_total: productos.length } : {})
  }));
  // El servicio a domicilio va una sola vez (en el primer producto del folio)
  filas.forEach((f, k)=> f.domicilio_costo = k === 0 ? domicilioCapturado() : 0);
  const pedido = filas[0];

  btn.disabled = true;
  btn.textContent = 'Guardando...';

  if(pedidoEnEdicion){
    // Editar: mismo pedido, sin tocar los pagos (esos se registran con "Ingresar monto pagado")
    const cambios = { ...pedido };
    delete cambios.anticipo; delete cambios.metodo_pago;
    if(!clienteActual.id) delete cambios.cliente_id;
    const { data, error } = await sb.from('pedidos').update(cambios).eq('id', pedidoEnEdicion.id).select();
    btn.disabled = false; btn.textContent = 'Guardar cambios';
    if(error){ msg.className = 'msg err'; msg.textContent = 'No se pudo guardar: ' + error.message; return; }
    if(!data || !data.length){ msg.className = 'msg err'; msg.textContent = 'No se guardó. Revisa que ya se haya corrido el SQL de permisos para editar pedidos.'; return; }
    terminarEdicionPedido();
    return;
  }

  const solicitud = solicitudEnRevision;
  // Folio P-: el del pedido de la página, o uno nuevo. Si no se pudo pedir, Supabase lo pone solo al guardar.
  let folio = solicitud && solicitud.folio ? solicitud.folio : null;
  if(!folio){ const r = await sb.rpc('folio_nuevo_pedido'); if(!r.error && r.data) folio = r.data; }
  if(folio) filas.forEach(f=> f.folio = folio);
  const { error } = await sb.from('pedidos').insert(filas);
  // Pedido de la página: ya aceptado, se quita de "Por confirmar"
  let errSolicitud = null;
  if(!error && solicitud) errSolicitud = await cambiarEstadoSolicitud(solicitud.id, 'aceptada');
  if(!error && conComprobante) await compNP.vincular({ folio });

  btn.disabled = false;
  btn.textContent = 'Guardar pedido';

  if(error){
    msg.className = 'msg err';
    msg.textContent = 'No se pudo guardar: ' + error.message;
  } else {
    limpiarFormularioPedido();

    document.getElementById('form-pedido').style.display = 'none';
    document.getElementById('confirmacion').style.display = 'block';
    document.getElementById('conf-msg').className = 'msg';
    document.getElementById('conf-folio').textContent = folio ? 'Folio ' + folioPed(folio) : '';
    pintarWhatsConfirmacion(pedido, filas, folio, anticipoTotal);
    if(errSolicitud){ document.getElementById('conf-msg').className = 'msg err'; document.getElementById('conf-msg').textContent = 'El pedido sí se guardó, pero sigue en "Por confirmar": ' + errSolicitud + ' Cancélalo ahí para que no se repita.'; }
    // En el local: si dejó anticipo (o pagó completo), ofrecer el comprobante impreso
    if(rolActual === 'colaborador' && anticipoTotal > 0){
      const totalTodo = filas.reduce((a, f)=> a + (Number(f.precio)||0) + (Number(f.domicilio_costo)||0), 0);
      ticketPendiente = { comprobante:true, folio, folioTxt: folioPed(folio), fecha:new Date(), items:filas.map(itemTicketPedido), subtotal:0, cort:0, total:0, metodo:null,
        metodoAnticipo: pedido.metodo_pago || null, recibe:0, msgId:'conf-msg', nota:'El pedido sí quedó guardado.' };
      document.getElementById('tk-sub').textContent = `${pedido.nombre_cliente || 'Pedido'} · pagó ${fmtDinero(anticipoTotal)} de ${fmtDinero(totalTodo)}`;
      abrirModal('tk');
    }
  }
});
// Botón para mandarle al cliente por WhatsApp la confirmación del pedido que se acaba de guardar
function pintarWhatsConfirmacion(pedido, filas, folio, pagado){
  const box = document.getElementById('conf-wa'); if(!box) return;
  const tel = telWhats(pedido.telefono);
  if(!tel){ box.innerHTML = '<div class="hint">El cliente no tiene teléfono guardado para mandarle WhatsApp.</div>'; return; }
  const f = filas[0] && filas[0].fecha_entrega ? new Date(filas[0].fecha_entrega) : null;
  const cuando = f ? f.toLocaleDateString('es-MX', { weekday:'long', day:'numeric', month:'long' }) + ', ' + f.toLocaleTimeString('es-MX', { hour:'numeric', minute:'2-digit' }) : '';
  const total = filas.reduce((a, x)=> a + (Number(x.precio) || 0) + (Number(x.domicilio_costo) || 0), 0);
  const desc = filas.reduce((a, x)=> a + (Number(x.descuento_entrega) || 0), 0);
  const falta = Math.max(0, total - desc - (Number(pagado) || 0));
  const prods = filas.map(x=> '• ' + (x.categoria === 'pastel' ? `Pastel ${formatNombre(x.tamano_o_sabor)} de ${formatNombre(x.sabor)}` : `${formatNombre(x.categoria)}: ${x.sabor || ''}`)).join('\n');
  const nombre = String(pedido.nombre_cliente || '').trim().split(/\s+/)[0] || '';
  const texto = `Hola${nombre ? ' ' + nombre : ''}, tu pedido en Connie Repostería Fina quedó agendado.`
    + (folio ? `\nFolio: ${folioPed(folio)}` : '')
    + (cuando ? `\nEntrega: ${cuando}` + (pedido.entrega === 'domicilio' ? ' (a domicilio)' : '') : '')
    + `\n${prods}`
    + `\nTotal: ${fmtDinero(total - desc)}` + (pagado > 0 ? ` · Pagado: ${fmtDinero(pagado)}` : '') + (falta > 0 ? ` · Falta: ${fmtDinero(falta)}` : ' · Ya está pagado')
    + `\n¡Gracias!`;
  box.innerHTML = `<a class="lp-wa" href="https://wa.me/${tel}?text=${encodeURIComponent(texto)}" target="_blank" rel="noopener">Enviar WhatsApp a ${escHtml(telBonito(tel))}</a>`;
}
// Deja el formulario de Nuevo pedido completamente limpio
function limpiarFormularioPedido(){
  notaProductoForm = '';
  compNP.reset(); compNP.mostrar(false);
  document.getElementById('form-pedido').reset();
  if(typeof pintarFechaPalabras === 'function') pintarFechaPalabras();
  categoriaActual = null;
  document.querySelectorAll('#form-pedido .chip').forEach(c=>c.classList.remove('selected'));
  document.getElementById('detalle-pastel').style.display='none';
  document.getElementById('detalle-cupcake').style.display='none';
  document.getElementById('detalle-individual').style.display='none';
  document.getElementById('detalle-panque').style.display='none';
  document.getElementById('detalle-rosca').style.display='none';
  document.getElementById('precio-wrap').style.display='none';
  carritos['cart-cupcake'].qtys = {};
  carritos['cart-individual'].qtys = {};
  carritos['cart-panque'].qtys = {};
  carritos['cart-rosca'].qtys = {};
  entregaActual = null;
  metodoPagoActual = null;
  pagoDadoActual = null;
  document.getElementById('direccion-wrap').style.display = 'none';
  document.getElementById('pago-detalle').style.display = 'none';
  document.getElementById('recibe-wrap').style.display = 'none';
  document.getElementById('domicilio-costo-wrap').style.display = 'none';
  document.getElementById('np-totales').style.display = 'none';
  reiniciarCorona();
  document.getElementById('falta-pago-display').textContent = '$0';
  document.getElementById('descuento-np').value = '';
  clearTimeout(busquedaTimer);
  document.getElementById('cliente-busqueda').value = '';
  limpiarResultados();
  cancelarClienteNuevo();
  ponerRecibe('cliente');
  quitarCliente();
  document.getElementById('msg').className = 'msg';
  productosPedido = [];
  pintarProductosPedido();
  actualizarBotonAgregar();
  // Sale del modo edición
  pedidoEnEdicion = null;
  direccionTextoEdicion = null;
  document.getElementById('edicion-banner').style.display = 'none';
  document.getElementById('pago-edicion').style.display = 'none';
  document.getElementById('pago-nuevo-wrap').style.display = 'block';
  document.getElementById('dir-edicion-hint').style.display = 'none';
  document.getElementById('btn-guardar').textContent = 'Guardar pedido';
  terminarRevisionSolicitud();
}
function iniciarNuevoPedido(){
  document.getElementById('confirmacion').style.display = 'none';
  document.getElementById('form-pedido').style.display = 'block';
}

// ---------- Varios productos en un mismo pedido ----------
// Lee el producto que está en pantalla. Regresa { producto } o { err }.
function leerProductoActual(){
  let tamano_o_sabor = '';
  let coronaDatos = { corona_tipo:null, corona_tamano:null, corona_color:null, corona_precio:null };
  let sabor = '';
  let precioCalculado = document.getElementById('precio').value || '0';


  if(categoriaActual === 'pastel'){
    tamano_o_sabor = document.getElementById('sel-tamano').value;
    sabor = document.getElementById('sel-sabor-pastel').value;
    if(!tamano_o_sabor) return { err: 'Selecciona el tamaño del pastel.' };
    if(!sabor) return { err: 'Selecciona el sabor del pastel.' };
    if(llevaCorona(sabor, tamano_o_sabor)){
      if(!coronaQuiere) return { err: 'Indica si el pastel lleva corona.' };
      if(coronaQuiere === 'si' && coronaTipo === 'ambar' && saborIncluyeCorona()){
        coronaDatos = { corona_tipo:'incluida', corona_tamano: coronaTamanoActual(), corona_color:null, corona_precio:0 };
      } else if(coronaQuiere === 'si'){
        if(!coronaTipo) return { err: 'Elige si la corona es ámbar o de color.' };
        const color = document.getElementById('corona-color').value.trim();
        if(coronaTipo === 'color' && !color) return { err: 'Escribe el color de la corona.' };
        const tam = coronaTamanoActual();
        coronaDatos = { corona_tipo: coronaTipo, corona_tamano: tam, corona_color: coronaTipo === 'color' ? color : null, corona_precio: precioCorona(coronaTipo, tam) };
      }
    }
    if(navidenaActiva() && !navidenaQuiere && !pedidoEnEdicion) return { err: 'Indica si el pastel lleva decoración navideña.' };
    if(!pedidoEnEdicion && fechaNavidenaObligatoria(document.getElementById('fecha_entrega').value)){
      if(navidenaQuiere !== 'si') return { err: 'Del 22 al 24 de diciembre todos los pasteles llevan decoración navideña.' };
      if(coronaQuiere === 'si') return { err: 'Del 22 al 24 de diciembre llevan decoración navideña en lugar de corona: en corona marca "No".' };
    }
    if(navidenaQuiere === 'si' && precioNavidena(tamano_o_sabor) === null && !(Number(document.getElementById('precio').value) > 0))
      return { err: 'Lleva decoración navideña en un tamaño sin precio: escribe el precio total.' };
    if(decoradoActual === 'si'){
      if(!puede('pedidos_decorados')) return { err: 'Solo la directora puede agendar pasteles decorados.' };
      if(!document.getElementById('decorado-desc').value.trim()) return { err: 'Escribe la descripción del decorado.' };
      if(!(Number(document.getElementById('precio').value) > 0)) return { err: 'Es pastel decorado: escribe el precio total antes de guardar.' };
    }
  } else if(categoriaActual === 'cupcake' || categoriaActual === 'individual' || categoriaActual === 'panque' || categoriaActual === 'rosca'){
    const containerId = {cupcake:'cart-cupcake', individual:'cart-individual', panque:'cart-panque', rosca:'cart-rosca'}[categoriaActual];
    const carrito = carritos[containerId];
    const seleccionados = carrito.items.filter(item => (carrito.qtys[item.nombre]||0) > 0);
    if(seleccionados.length === 0) return { err: 'Agrega al menos una cantidad mayor a 0.' };
    tamano_o_sabor = categoriaActual;
    sabor = seleccionados.map(item => `${carrito.qtys[item.nombre]} ${formatNombre(item.nombre)}`).join(', ');
  }

  const decorado = categoriaActual === 'pastel' && decoradoActual === 'si';
  return { producto: { ...(notaProductoForm ? { nota_producto: notaProductoForm } : {}), categoria: categoriaActual, tamano_o_sabor, sabor, precio: precioCalculado || '0', ...coronaDatos,
    decorado, decorado_descripcion: decorado ? document.getElementById('decorado-desc').value.trim() : null,
    deco_navidena: categoriaActual === 'pastel' && navidenaQuiere === 'si',
    deco_navidena_precio: categoriaActual === 'pastel' && navidenaQuiere === 'si' ? precioNavidena(tamano_o_sabor) : null } };
}
function agregarOtroProducto(){
  const msg = document.getElementById('msg'); msg.className = 'msg';
  if(!categoriaActual){ msg.className = 'msg err'; msg.textContent = 'Primero elige el producto que vas a agregar.'; return; }
  const r = leerProductoActual();
  if(r.err){ msg.className = 'msg err'; msg.textContent = r.err; return; }
  productosPedido.push(r.producto);
  notaProductoForm = '';
  categoriaActual = null;
  document.querySelectorAll('#categoria-chips .chip').forEach(c=> c.classList.remove('selected'));
  limpiarCamposCategoria();
  ['detalle-pastel','detalle-cupcake','detalle-individual','detalle-panque','detalle-rosca','precio-wrap'].forEach(id=> document.getElementById(id).style.display = 'none');
  pintarProductosPedido();
  actualizarBotonAgregar();
  document.getElementById('categoria-chips').scrollIntoView({ behavior:'smooth', block:'center' });
}
// "+ Agregar otro producto" solo aparece con un producto en pantalla y al agendar (no al editar)
function actualizarBotonAgregar(){
  document.getElementById('btn-agregar-producto').style.display = (categoriaActual && !pedidoEnEdicion) ? '' : 'none';
}
function quitarProductoPedido(i){ productosPedido.splice(i, 1); pintarProductosPedido(); }
function textoProducto(x){
  if(x.categoria === 'pastel'){
    const cor = x.corona_tipo === 'incluida' ? 'corona incluida' : x.corona_tipo === 'ambar' ? 'corona ámbar' : x.corona_tipo === 'color' ? 'corona de color' + (x.corona_color ? ' (' + x.corona_color + ')' : '') : '';
    return ['Pastel ' + formatNombre(x.tamano_o_sabor), formatNombre(x.sabor), cor, x.deco_navidena ? 'decoración navideña' : '', x.decorado ? 'decorado' : '', x.nota_producto || ''].filter(Boolean).join(' · ');
  }
  return ({cupcake:'Cupcakes', individual:'Cuchareables', panque:'Panqués', rosca:'Roscas'}[x.categoria] || x.categoria) + ': ' + x.sabor + (x.nota_producto ? ' · ' + x.nota_producto : '');
}
function pintarProductosPedido(){
  const wrap = document.getElementById('productos-agregados-wrap');
  wrap.style.display = productosPedido.length ? 'block' : 'none';
  const total = productosPedido.reduce((a, x)=> a + (Number(x.precio)||0), 0);
  document.getElementById('productos-agregados').innerHTML = productosPedido.map((x, i)=> `<div class="prod-agregado">
      <div><b>Producto ${i + 1}</b><div>${escHtml(textoProducto(x))}</div></div>
      <div class="pa-der"><b>${fmtDinero(x.precio)}</b><a href="#" onclick="quitarProductoPedido(${i}); return false;">Quitar</a></div>
    </div>`).join('') + `<div class="hint" style="margin:6px 0 0;">Llevas ${fmtDinero(total)} en ${productosPedido.length} ${productosPedido.length === 1 ? 'producto' : 'productos'}. Elige abajo el siguiente, o sigue con la entrega si ya es todo. Cada producto se guarda como pedido aparte.</div>`;
  document.getElementById('precio-label').textContent = productosPedido.length ? 'Precio de este producto' : 'Total';
  actualizarFaltaPago();
}
// Reparte el anticipo proporcional al precio de cada producto, en pesos cerrados (el ajuste va al último)
function repartirAnticipo(total, precios){
  const suma = precios.reduce((a, b)=> a + b, 0);
  if(!(total > 0)) return precios.map(()=> 0);
  if(!(suma > 0)) return precios.map((_, k)=> k === 0 ? total : 0);
  const partes = precios.map(p=> Math.round(total * p / suma));
  partes[partes.length - 1] = Math.round((total - partes.slice(0, -1).reduce((a, b)=> a + b, 0)) * 100) / 100;
  return partes;
}
function nuevoIdGrupo(){
  try { if(crypto.randomUUID) return crypto.randomUUID(); } catch(_){}
  return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

// ---------- Pedido de la página: su producto se pone YA LLENO en el formulario (no en la lista) ----------
// Así quien acepta ve el pastel con la configuración del cliente (tamaño, sabor, corona, navideña) y solo cambia lo que haga falta.
let notaProductoForm = '';   // comentario del cliente para el producto que está en pantalla (base blanca, relleno…)
function ponerProductoSolicitudEnFormulario(prod){
  notaProductoForm = prod.nota_producto || '';
  const cat = ['pastel','cupcake','individual','panque','rosca'].includes(prod.categoria) ? prod.categoria : 'pastel';
  elegirChip(`#categoria-chips .chip[data-cat="${cat}"]`);
  let precioCatalogo = null;
  if(cat === 'pastel'){
    const selT = document.getElementById('sel-tamano');
    ponerOpcion(selT, prod.tamano_o_sabor, etiquetaTamano(prod.tamano_o_sabor));
    selT.dispatchEvent(new Event('change'));
    ponerOpcion(document.getElementById('sel-sabor-pastel'), prod.sabor);
    navidenaQuiere = prod.deco_navidena ? 'si' : (navidenaActiva() ? 'no' : null);
    if(prod.corona_tipo === 'incluida' || prod.corona_tipo === 'ambar'){ coronaQuiere = 'si'; coronaTipo = 'ambar'; }
    else if(prod.corona_tipo === 'color'){ coronaQuiere = 'si'; coronaTipo = 'color'; document.getElementById('corona-color').value = prod.corona_color || ''; }
    else { coronaQuiere = 'no'; coronaTipo = null; }
    actualizarCoronaUI();
    if(typeof actualizarNavidenaUI === 'function') actualizarNavidenaUI();
    precioCatalogo = Number(document.getElementById('precio').value) || null;
  } else {
    const id = {cupcake:'cart-cupcake', individual:'cart-individual', panque:'cart-panque', rosca:'cart-rosca'}[cat];
    const carrito = carritos[id];
    const noEncontrados = [];
    String(prod.sabor || '').split(',').map(x=> x.trim()).filter(Boolean).forEach(parte=>{
      const m = parte.match(/^(\d+)\s+(.+)$/);
      const item = m && carrito.items.find(it=> formatNombre(it.nombre).toLowerCase() === m[2].trim().toLowerCase());
      if(item) carrito.qtys[item.nombre] = (carrito.qtys[item.nombre] || 0) + Number(m[1]);
      else noEncontrados.push(parte);
    });
    renderCarrito(id);
    precioCatalogo = Number(document.getElementById('precio').value) || null;
    if(noEncontrados.length){ const msg = document.getElementById('msg'); msg.className = 'msg err'; msg.textContent = 'No encontré en el catálogo: ' + noEncontrados.join(', ') + '. Agrégalo a mano.'; }
  }
  // Precio: el que vio el cliente en la página; si el catálogo da otro, se avisa
  const precioWeb = Number(prod.precio) || 0;
  if(precioWeb) document.getElementById('precio').value = precioWeb;
  const hint = document.getElementById('precio-hint');
  if(hint && precioWeb && precioCatalogo && precioCatalogo !== precioWeb){
    hint.innerHTML = `Precio de la página ${fmtDinero(precioWeb)}. Con lo elegido serían <b>${fmtDinero(precioCatalogo)}</b>. <a href="#" class="link-accion" style="margin:0; font-size:13.5px;" onclick="document.getElementById('precio').value=${precioCatalogo}; actualizarFaltaPago(); this.parentElement.textContent='Puedes editarlo si es un precio especial.'; return false;">Usar ${fmtDinero(precioCatalogo)}</a>`;
  }
  if(typeof actualizarFaltaPago === 'function') actualizarFaltaPago();
  actualizarBotonAgregar();
}

// ---------- Editar un pedido con este mismo formulario (directora) ----------
// Se llena todo con lo del pedido; al guardar se actualiza ese mismo pedido. La corona y el precio
// funcionan igual que al agendar. Los pagos no se tocan aquí.
function elegirChip(selector){ const c = document.querySelector(selector); if(c) c.click(); }
function ponerOpcion(sel, valor, texto){
  if(!valor) return;
  if(![...sel.options].some(o=> o.value === valor)){
    const o = document.createElement('option'); o.value = valor; o.textContent = texto || formatNombre(valor); sel.appendChild(o);
  }
  sel.value = valor;
}
async function editarPedidoEnFormulario(p){
  const activa = document.querySelector('.view.active');
  edicionOrigen = activa ? activa.id : 'view-lista';
  switchView('nuevo');
  window.scrollTo(0, 0);
  // Cliente: el guardado, o uno con el nombre y teléfono del pedido si no está en Clientes
  let cliente = null;
  if(p.cliente_id){
    const { data } = await sb.from('clientes').select('*').eq('id', p.cliente_id).maybeSingle();
    cliente = data || null;
  }
  if(!cliente) cliente = { id:null, nombre: p.nombre_cliente || '', apellido:'', telefono: p.telefono || '' };
  seleccionarCliente(cliente);

  const avisos = [];
  const cat = ['pastel','cupcake','individual','panque','rosca'].includes(p.categoria) ? p.categoria : 'pastel';
  elegirChip(`#categoria-chips .chip[data-cat="${cat}"]`);
  let precioCatalogo = null;
  if(cat === 'pastel'){
    const selT = document.getElementById('sel-tamano');
    ponerOpcion(selT, p.tamano_o_sabor, etiquetaTamano(p.tamano_o_sabor));
    selT.dispatchEvent(new Event('change'));
    const selS = document.getElementById('sel-sabor-pastel');
    ponerOpcion(selS, p.sabor);
    navidenaQuiere = p.deco_navidena ? 'si' : (navidenaActiva() ? 'no' : null);
    if(p.decorado){ ponerDecorado('si'); document.getElementById('decorado-desc').value = p.decorado_descripcion || ''; }
    if(saborIncluyeCorona()){
      if(p.corona_tipo === 'color'){ coronaQuiere = 'si'; coronaTipo = 'color'; document.getElementById('corona-color').value = p.corona_color || ''; }
      else if(p.corona_tipo){ coronaQuiere = 'si'; coronaTipo = 'ambar'; }
      else { coronaQuiere = 'no'; coronaTipo = null; }
    } else {
      if(p.corona_tipo === 'ambar' || p.corona_tipo === 'color'){
        coronaQuiere = 'si'; coronaTipo = p.corona_tipo;
        document.getElementById('corona-color').value = p.corona_color || '';
      } else if(!p.corona_tipo){ coronaQuiere = 'no'; coronaTipo = null; }
      else { coronaQuiere = null; avisos.push('Este sabor ya no incluye corona: indica si lleva.'); }
    }
    actualizarCoronaUI();
    if(!p.decorado) precioCatalogo = Number(document.getElementById('precio').value) || null;
  } else {
    const id = {cupcake:'cart-cupcake', individual:'cart-individual', panque:'cart-panque', rosca:'cart-rosca'}[cat];
    const carrito = carritos[id];
    const noEncontrados = [];
    String(p.sabor || '').split(',').map(x=> x.trim()).filter(Boolean).forEach(parte=>{
      const m = parte.match(/^(\d+)\s+(.+)$/);
      const item = m && carrito.items.find(it=> formatNombre(it.nombre).toLowerCase() === m[2].trim().toLowerCase());
      if(item) carrito.qtys[item.nombre] = (carrito.qtys[item.nombre] || 0) + Number(m[1]);
      else noEncontrados.push(parte);
    });
    renderCarrito(id);
    precioCatalogo = Number(document.getElementById('precio').value) || null;
    if(noEncontrados.length) avisos.push('No encontré en el catálogo: ' + noEncontrados.join(', ') + '. Agrégalo de nuevo o se va a quitar al guardar.');
  }
  // Precio: se respeta el que tenía el pedido; si con lo elegido el catálogo da otro, se avisa
  const precioGuardado = Number(p.precio) || 0;
  document.getElementById('precio').value = precioGuardado || '';
  const hint = document.getElementById('precio-hint');
  if(precioCatalogo && precioCatalogo !== precioGuardado){
    hint.innerHTML = `Precio guardado ${fmtDinero(precioGuardado)}. Con lo elegido serían <b>${fmtDinero(precioCatalogo)}</b>. <a href="#" class="link-accion" style="margin:0; font-size:13.5px;" onclick="document.getElementById('precio').value=${precioCatalogo}; actualizarFaltaPago(); this.parentElement.textContent='Puedes editarlo si es un precio especial.'; return false;">Usar ${fmtDinero(precioCatalogo)}</a>`;
  }

  // Entrega
  const entrega = (!p.entrega || p.entrega === 'local') ? 'recoger' : p.entrega;
  elegirChip(`#entrega-chips .chip[data-entrega="${entrega}"]`);
  if(entrega === 'domicilio'){
    const det = p.direccion_detalle;
    if(det && typeof det === 'object'){
      dirOpcion = 'nueva'; actualizarDireccionUI();
      CAMPOS_DIR.forEach(c=>{ document.getElementById('pd-' + c.k).value = det[c.k] || ''; });
    } else if(p.direccion){
      direccionTextoEdicion = p.direccion;
      dirOpcion = 'nueva'; actualizarDireccionUI();
      const h = document.getElementById('dir-edicion-hint');
      h.textContent = 'Dirección guardada en el pedido: ' + p.direccion + '. Llena los campos solo si la quieres cambiar.';
      h.style.display = 'block';
    }
    document.getElementById('domicilio_costo').value = Number(p.domicilio_costo) || '';
    document.getElementById('domicilio_quien').value = p.domicilio_quien || '';
    actualizarFaltaPago();
    if(p.recibe_nombre){
      ponerRecibe('otra');
      document.getElementById('recibe-nombre').value = p.recibe_nombre || '';
      document.getElementById('recibe-telefono').value = p.recibe_telefono || '';
    }
  }
  const { f, h } = fechaLocalPartes(p.fecha_entrega);
  document.getElementById('fecha_entrega').value = f;
  pintarFechaPalabras();
  document.getElementById('hora_entrega').value = h;
  document.getElementById('notas').value = p.notas || '';

  // Pagos: no se editan aquí
  document.getElementById('pago-nuevo-wrap').style.display = 'none';
  const pago = document.getElementById('pago-edicion');
  pago.textContent = `Pagado hasta ahora: ${fmtDinero(pagadoDe(p))}${domicilioDe(p) > 0 ? ' (el total a pagar incluye ' + fmtDinero(domicilioDe(p)) + ' de domicilio)' : ''}. Los pagos se registran en Pedidos con "Ingresar monto pagado".`;
  pago.style.display = 'block';

  pedidoEnEdicion = p;
  actualizarBotonAgregar();
  document.getElementById('edicion-titulo').textContent = 'Editando pedido de ' + (p.nombre_cliente || 'cliente');
  document.getElementById('edicion-sub').textContent = (p.folio ? 'Folio ' + folioPed(p.folio) : 'Pedido #' + p.id) + (p.created_at ? ' · capturado el ' + new Date(p.created_at).toLocaleDateString('es-MX',{day:'numeric', month:'long'}) : '') + (p.entregado ? ' · ya entregado' : '');
  document.getElementById('edicion-banner').style.display = 'flex';
  document.getElementById('btn-guardar').textContent = 'Guardar cambios';
  const msg = document.getElementById('msg');
  if(avisos.length){ msg.className = 'msg err'; msg.textContent = avisos.join(' '); }
}
function terminarEdicionPedido(){
  const origen = edicionOrigen;
  limpiarFormularioPedido();
  if(origen === 'view-cliente-detalle'){
    activarVistaDirectora('tab-clientes', 'view-cliente-detalle');
    cargarPedidosCliente();
  } else switchView('lista');
}
function cancelarEdicionPedido(){ terminarEdicionPedido(); }
async function borrarPedidoEnEdicion(){
  const p = pedidoEnEdicion; if(!p) return;
  if(!confirm(`¿Borrar el pedido de ${p.nombre_cliente || 'este cliente'}? Podrás recuperarlo en "Ver pedidos eliminados".`)) return;
  const msg = document.getElementById('msg'); msg.className = 'msg';
  const { data, error } = await sb.from('pedidos').delete().eq('id', p.id).select();
  if(error){ msg.className = 'msg err'; msg.textContent = 'No se pudo borrar: ' + error.message; return; }
  if(!data || !data.length){ msg.className = 'msg err'; msg.textContent = 'No se borró. Revisa que ya se haya corrido el SQL de permisos para editar pedidos.'; return; }
  terminarEdicionPedido();
}

// Al cambiar la fecha: del 22 al 24 de diciembre la decoración navideña se pone sola (y se cobra)
// La fecha escogida, en palabras y con el año, debajo del campo: así se nota si quedó en otro mes
function fechaEnPalabras(f){
  if(!f) return '';
  const t = new Date(f + 'T12:00:00').toLocaleDateString('es-MX', { weekday:'long', day:'numeric', month:'long', year:'numeric' });
  return t.charAt(0).toUpperCase() + t.slice(1);
}
function pintarFechaPalabras(){
  const inp = document.getElementById('fecha_entrega');
  let el = document.getElementById('fecha-palabras');
  if(!el){ el = document.createElement('div'); el.id = 'fecha-palabras'; el.className = 'hint'; el.style.margin = '4px 0 0'; inp.insertAdjacentElement('afterend', el); }
  const f = inp.value;
  const pasada = f && !pedidoEnEdicion && f < fechaHoyStr();
  el.innerHTML = f ? (pasada ? `<b style="color:var(--jam-deep,#9E3B2F);">${escHtml(fechaEnPalabras(f))}: ya pasó, revisa el mes y el año</b>` : escHtml(fechaEnPalabras(f))) : '';
}
document.getElementById('fecha_entrega').addEventListener('change', ()=>{ actualizarNavidenaUI(); recalcularPrecioPastel(); pintarFechaPalabras(); });
document.getElementById('fecha_entrega').addEventListener('input', pintarFechaPalabras);

document.getElementById('descuento-np').addEventListener('input', actualizarFaltaPago);

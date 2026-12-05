// Facturas: lo que piden los clientes en conniereposteria.com/factura (directora y contadores).
//  · Por hacer: solicitudes pendientes con cada dato listo para copiar, la constancia (si el cliente la subió)
//    y el lugar para subir el XML y el PDF de la factura. Al subirlos se le manda al cliente por correo.
//  · Enviadas: historial por mes, con el PDF y el XML de cada una.
// Si una factura salió mal, "Cancelar solicitud" libera esos pedidos/tickets para que el cliente la pida de nuevo.
// Datos: tabla facturas_solicitudes (sql/055 y 061), carpeta privada "facturas" y función "facturas" (correo).

let facDatos = [];
let facTab = 'pendiente';
const facArchivos = {};   // archivos escogidos por solicitud: { id: { xml:{file, info}, pdf:{file} } }

const FAC_REGIMENES = { '601':'General de ley personas morales','603':'Personas morales con fines no lucrativos','605':'Sueldos y salarios',
  '606':'Arrendamiento','607':'Enajenación o adquisición de bienes','608':'Demás ingresos','610':'Residentes en el extranjero',
  '611':'Ingresos por dividendos','612':'Actividades empresariales y profesionales','614':'Ingresos por intereses','615':'Ingresos por premios',
  '616':'Sin obligaciones fiscales','620':'Sociedades cooperativas de producción','621':'Incorporación fiscal',
  '622':'Actividades agrícolas, ganaderas, silvícolas y pesqueras','623':'Opcional para grupos de sociedades','624':'Coordinados',
  '625':'Actividades empresariales por plataformas tecnológicas','626':'Régimen Simplificado de Confianza' };
const FAC_USOS = { G01:'Adquisición de mercancías', G03:'Gastos en general', S01:'Sin efectos fiscales' };
// Forma de pago con la clave del SAT (si se pagó con varias, va la del monto mayor)
function facFormaPago(m){
  return ({ efectivo:'01 Efectivo', transferencia:'03 Transferencia electrónica de fondos', tarjeta:'04 Tarjeta de crédito o 28 de débito (confirmar)',
    terminal:'04 Tarjeta de crédito o 28 de débito (confirmar)' })[m] || 'Revisar cómo pagó';
}
const facFolio = c => (c.tipo === 'pedido' ? 'P-' : 'L-') + c.folio;
const facFecha = f => f ? new Date(String(f).length === 10 ? f + 'T12:00:00' : f).toLocaleDateString('es-MX', { day:'numeric', month:'short', year:'numeric' }) : '';
const facMonto = n => '$' + Number(n || 0).toLocaleString('es-MX', { minimumFractionDigits:2, maximumFractionDigits:2 });
const facPorHacer = s => s.estado === 'pendiente' || s.estado === 'hecha';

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
  const sol = await traerTodas(()=> sb.from('facturas_solicitudes').select('*'));
  if(sol.error){ cont.innerHTML = `<div class="empty">No se pudieron cargar: ${escHtml(sol.error.message)}</div>`; return; }
  facDatos = (sol.data || []).filter(s=> s.estado !== 'cancelada');
  ponerBadgeFacturas(facDatos.filter(facPorHacer).length);
  pintarFacturas();
}
function ponerBadgeFacturas(n){
  const b = document.getElementById('fac-badge'); if(!b) return;
  b.style.display = n ? 'inline-block' : 'none'; b.textContent = n;
  document.querySelectorAll('#fac-tabs button[data-f="pendiente"]').forEach(x=> x.textContent = 'Por hacer' + (n ? ` (${n})` : ''));
}

// Texto con todo lo que necesita el contador (para "Copiar todo")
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
Correo del cliente: ${d.correo || ''}

CONCEPTOS (montos con impuestos incluidos)
${conceptos}

TOTAL: ${facMonto(s.total)}
Método de pago: PUE (pagado en una sola exhibición)`;
}

// Un renglón con su botón Copiar
const facDato = (etq, valor, extra) => `<div class="fac-dato"><div><small>${etq}</small><b>${escHtml(valor || '—')}</b>${extra ? `<span class="hz-mini">${escHtml(extra)}</span>` : ''}</div>
  ${valor ? `<button type="button" class="fac-copiar" data-copiar="${escHtml(valor)}">Copiar</button>` : ''}</div>`;

function tarjetaFactura(s){
  const d = s.datos || {};
  const enviada = s.estado === 'enviada', lista = s.estado === 'hecha';
  const formas = [...new Set((s.conceptos || []).map(c=> facFormaPago(c.metodo)))];
  const estado = enviada ? `<span class="hz-etq ok">Enviada a ${escHtml(s.enviada_a || d.correo || '')} · ${escHtml(facFecha(s.enviada_at))}</span>`
    : lista ? `<span class="hz-etq esp">Factura subida · falta mandarla al cliente</span>` : '<span class="hz-etq esp">Por hacer</span>';
  const datos = `
    <div class="fac-cliente"><small>Cliente</small><b>${escHtml(d.cliente || '')}</b>${d.numero ? ` <span class="hz-mini">· cliente ${escHtml(numCliente(d.numero))}</span>` : ''}${d.telefono ? ` <span class="hz-mini">· Tel. ${escHtml(d.telefono)}</span>` : ''}</div>
    <div class="fac-datos">
      ${facDato('RFC', d.rfc)}
      ${facDato('Nombre o razón social', d.razon_social)}
      ${facDato('Código postal fiscal', d.cp)}
      ${facDato('Régimen fiscal', d.regimen, FAC_REGIMENES[d.regimen] || '')}
      ${facDato('Uso CFDI', d.uso_cfdi, FAC_USOS[d.uso_cfdi] || '')}
      ${facDato('Forma de pago', formas.join(' / '))}
      ${facDato('Método de pago', 'PUE', 'Pago en una sola exhibición')}
      ${facDato('Total (impuestos incluidos)', Number(s.total || 0).toFixed(2), facMonto(s.total))}
      ${facDato('Correo del cliente', d.correo)}
    </div>
    <div class="fac-conceptos"><small>Qué se factura</small>
      ${(s.conceptos || []).map(c=> `<div class="fac-concepto"><div><b>${c.tipo === 'pedido' ? 'Pedido' : 'Ticket'} ${escHtml(facFolio(c))}</b> · ${escHtml(facFecha(c.fecha))}<div class="hz-mini">${escHtml(c.descripcion || '')} · ${escHtml(facFormaPago(c.metodo))}</div></div><b>${facMonto(c.monto)}</b></div>`).join('')}
    </div>
    <div class="fac-acc">
      <button type="button" data-a="copiar">Copiar todo</button>
      ${d.constancia ? '<button type="button" data-a="constancia">Ver constancia</button>' : '<span class="hz-mini fac-sin">Sin constancia (es opcional)</span>'}
    </div>`;
  const archivos = s.archivos || {};
  const subir = enviada ? `
    <div class="fac-acc" style="margin-top:12px;">
      ${archivos.pdf ? '<button type="button" data-a="ver-pdf">Ver PDF</button>' : ''}${archivos.xml ? '<button type="button" data-a="ver-xml">Descargar XML</button>' : ''}
      <button type="button" data-a="reenviar">Reenviar al cliente</button>
    </div>${s.uuid_fiscal ? `<div class="hz-mini" style="margin-top:6px;">Folio fiscal: ${escHtml(s.uuid_fiscal)}</div>` : ''}` : htmlSubirFactura(s);
  return `<div class="fac-card${enviada ? ' fac-enviada' : ''}" data-id="${s.id}">
    <div class="fac-cab"><div><b>${escHtml(d.razon_social || d.cliente || 'Sin nombre')}</b>
      <small>Solicitud #${s.id} · ${escHtml(facFecha(s.created_at))}</small>${estado}</div>
      <div class="fac-total">${facMonto(s.total)}</div></div>
    ${enviada ? `<details class="fac-ver"><summary>Ver datos</summary>${datos}</details>` : datos}
    ${subir}
    <div class="hint fac-msg" style="margin:8px 0 0;">${s.envio_error && !enviada ? 'El último envío falló: ' + escHtml(s.envio_error) : ''}</div>
    ${!enviada ? '<div style="margin-top:8px;"><button type="button" class="fac-cancelar" data-a="cancelada">Cancelar solicitud</button></div>' : ''}
  </div>`;
}

// Subir la factura: XML (el archivo "de números") y PDF. Se revisa que el XML sea de este cliente y por este total.
function htmlSubirFactura(s){
  const sel = facArchivos[s.id] || {}, ya = s.archivos || {};
  const info = sel.xml && sel.xml.info;
  const chk = info ? `<div class="fac-chk">
      <div class="${info.rfcOk ? 'ok' : 'mal'}">${info.rfcOk ? '✓' : '✕'} RFC del cliente ${info.rfcOk ? 'coincide' : 'NO coincide: el XML dice ' + escHtml(info.rfc || 'otro')}</div>
      <div class="${info.totalOk ? 'ok' : 'mal'}">${info.totalOk ? '✓' : '✕'} Total ${info.totalOk ? 'coincide' : 'diferente: el XML dice ' + facMonto(info.total)}</div>
      ${info.uuid ? `<div class="hz-mini">Folio fiscal: ${escHtml(info.uuid)}</div>` : '<div class="mal">✕ El XML no trae folio fiscal (¿ya está timbrada?)</div>'}
    </div>` : '';
  const listo = (sel.xml || ya.xml) && (sel.pdf || ya.pdf);
  return `<div class="fac-subir">
    <div class="fac-subir-t">Subir la factura</div>
    <div class="fac-subir-g">
      <label class="fac-arch${sel.xml || ya.xml ? ' lleno' : ''}"><input type="file" accept=".xml,text/xml,application/xml" data-arch="xml">
        <b>XML</b><span>${sel.xml ? escHtml(sel.xml.file.name) : ya.xml ? 'Ya subido · cambiar' : 'El archivo de números'}</span></label>
      <label class="fac-arch${sel.pdf || ya.pdf ? ' lleno' : ''}"><input type="file" accept="application/pdf,.pdf" data-arch="pdf">
        <b>PDF</b><span>${sel.pdf ? escHtml(sel.pdf.file.name) : ya.pdf ? 'Ya subido · cambiar' : 'La factura para imprimir'}</span></label>
    </div>
    ${chk}
    <div class="fac-acc" style="margin-top:10px;">
      <button type="button" class="primary" data-a="subir" ${listo ? '' : 'disabled'}>${sel.xml || sel.pdf ? 'Subir y mandar al cliente' : ya.xml || ya.pdf ? 'Mandar al cliente' : 'Subir y mandar al cliente'}</button>
    </div>
    <div class="hint" style="margin:6px 0 0;">Se le manda a ${escHtml((s.datos || {}).correo || 'su correo')} desde el correo de Connie, con el PDF y el XML.</div>
  </div>`;
}

function pintarFacturas(){
  const cont = document.getElementById('fac-contenido');
  if(facTab === 'pendiente'){
    const L = facDatos.filter(facPorHacer).sort((a, b)=> String(a.created_at).localeCompare(String(b.created_at)));
    const tot = L.reduce((a, s)=> a + Number(s.total || 0), 0);
    cont.innerHTML = L.length
      ? `<div class="hint" style="font-weight:700; margin:0 0 10px;">${L.length} ${L.length === 1 ? 'factura por hacer' : 'facturas por hacer'} · ${facMonto(tot)}</div>${L.map(tarjetaFactura).join('')}`
      : '<div class="empty">No hay facturas por hacer.</div>';
  } else {
    const L = facDatos.filter(s=> s.estado === 'enviada').sort((a, b)=> String(b.enviada_at || b.created_at).localeCompare(String(a.enviada_at || a.created_at)));
    if(!L.length){ cont.innerHTML = '<div class="empty">Todavía no hay facturas enviadas.</div>'; }
    else {
      const meses = {};
      L.forEach(s=>{ const f = new Date(s.enviada_at || s.created_at); const k = f.getFullYear() + '-' + String(f.getMonth() + 1).padStart(2, '0'); (meses[k] = meses[k] || []).push(s); });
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
  cont.querySelectorAll('.fac-copiar').forEach(b=> b.onclick = ()=> facCopiar(b.dataset.copiar, b));
  cont.querySelectorAll('.fac-card input[data-arch]').forEach(inp=> inp.onchange = ()=> escogerArchivoFactura(inp));
}
async function facCopiar(texto, btn){
  try { await navigator.clipboard.writeText(texto); }
  catch(e){ const t = document.createElement('textarea'); t.value = texto; document.body.appendChild(t); t.select(); try { document.execCommand('copy'); } catch(_){} t.remove(); }
  const antes = btn.textContent; btn.textContent = 'Copiado'; btn.classList.add('ok'); setTimeout(()=>{ btn.textContent = antes; btn.classList.remove('ok'); }, 1400);
}

// Lee el XML (CFDI) en el navegador: RFC del receptor, total y folio fiscal
function leerCfdi(texto){
  const doc = new DOMParser().parseFromString(texto, 'application/xml');
  if(doc.getElementsByTagName('parsererror').length) return null;
  const porNombre = n => [...doc.getElementsByTagName('*')].find(el=> el.localName === n);
  const comp = porNombre('Comprobante'), rec = porNombre('Receptor'), tfd = porNombre('TimbreFiscalDigital');
  if(!comp) return null;
  return { rfc: rec ? (rec.getAttribute('Rfc') || '').toUpperCase() : '', total: Number(comp.getAttribute('Total') || 0),
    uuid: tfd ? (tfd.getAttribute('UUID') || '').toUpperCase() : '' };
}
async function escogerArchivoFactura(inp){
  const card = inp.closest('.fac-card'), id = Number(card.dataset.id), s = facDatos.find(x=> x.id === id);
  const f = inp.files && inp.files[0]; if(!f) return;
  const msg = card.querySelector('.fac-msg');
  facArchivos[id] = facArchivos[id] || {};
  if(inp.dataset.arch === 'xml'){
    const info = leerCfdi(await f.text());
    if(!info){ msg.textContent = 'Ese archivo no parece un XML de factura (CFDI). Revisa que sea el .xml.'; return; }
    info.rfcOk = info.rfc === String((s.datos || {}).rfc || '').toUpperCase();
    info.totalOk = Math.abs(info.total - Number(s.total || 0)) < 1;
    facArchivos[id].xml = { file: f, info };
  } else {
    if(!/pdf$/i.test(f.type) && !/\.pdf$/i.test(f.name)){ msg.textContent = 'Escoge el PDF de la factura.'; return; }
    facArchivos[id].pdf = { file: f };
  }
  msg.textContent = '';
  card.querySelector('.fac-subir').outerHTML = htmlSubirFactura(s);
  card.querySelectorAll('input[data-arch]').forEach(i=> i.onchange = ()=> escogerArchivoFactura(i));
  card.querySelectorAll('.fac-subir button[data-a]').forEach(b=> b.onclick = ()=> accionFactura(b));
}
async function abrirArchivoFactura(ruta, msg){
  const { data, error } = await sb.storage.from('facturas').createSignedUrl(ruta, 600);
  if(error){ msg.textContent = 'No se pudo abrir: ' + error.message; return; }
  window.open(data.signedUrl, '_blank');
}

async function accionFactura(btn){
  const card = btn.closest('.fac-card'), s = facDatos.find(x=> String(x.id) === card.dataset.id), msg = card.querySelector('.fac-msg');
  const a = btn.dataset.a;
  if(a === 'copiar'){ facCopiar(textoFactura(s), btn); return; }
  if(a === 'constancia'){
    // La constancia puede ser una o varias fotos/PDF con el mismo inicio de nombre
    const ruta = String((s.datos || {}).constancia || ''), carpeta = ruta.split('/').slice(0, -1).join('/'), inicio = ruta.split('/').pop();
    const { data, error } = await sb.storage.from('facturas').list(carpeta, { limit: 100 });
    if(error){ msg.textContent = 'No se pudo abrir la constancia: ' + error.message; return; }
    const archivos = (data || []).filter(o=> o.name.startsWith(inicio)).sort((x, y)=> x.name.localeCompare(y.name));
    if(!archivos.length){ msg.textContent = 'No se encontró el archivo de la constancia.'; return; }
    for(const o of archivos) await abrirArchivoFactura(carpeta + '/' + o.name, msg);
    return;
  }
  if(a === 'ver-pdf'){ abrirArchivoFactura(s.archivos.pdf, msg); return; }
  if(a === 'ver-xml'){ abrirArchivoFactura(s.archivos.xml, msg); return; }
  if(a === 'subir' || a === 'reenviar'){
    const sel = facArchivos[s.id] || {};
    if(sel.xml && sel.xml.info && (!sel.xml.info.rfcOk || !sel.xml.info.totalOk)
       && !confirm('El XML no coincide con la solicitud (revisa el RFC o el total). ¿Mandarlo de todos modos?')) return;
    if(a === 'reenviar' && !confirm(`¿Mandar otra vez la factura a ${(s.datos || {}).correo}?`)) return;
    btn.disabled = true;
    try {
      if(sel.xml || sel.pdf){
        btn.textContent = 'Subiendo…';
        const archivos = { ...(s.archivos || {}) };
        const sello = Date.now();
        for(const k of ['xml', 'pdf']){
          if(!sel[k]) continue;
          const ruta = `cfdi/${s.id}/${sello}-factura.${k}`;
          const { error } = await sb.storage.from('facturas').upload(ruta, sel[k].file, { contentType: k === 'pdf' ? 'application/pdf' : 'application/xml' });
          if(error) throw new Error('No se pudo subir el ' + k.toUpperCase() + ': ' + error.message);
          archivos[k] = ruta;
        }
        const uuid = sel.xml && sel.xml.info ? sel.xml.info.uuid : s.uuid_fiscal;
        const { error } = await sb.rpc('factura_archivos', { p_id: s.id, p_archivos: archivos, p_uuid: uuid || null });
        if(error) throw new Error(error.message);
        s.archivos = archivos; s.uuid_fiscal = uuid || null; if(s.estado === 'pendiente') s.estado = 'hecha';
        delete facArchivos[s.id];
      }
      btn.textContent = 'Mandando…';
      const { data, error } = await sb.functions.invoke('facturas', { body: { accion: 'enviar', id: s.id } });
      const r = data || {};
      if(error && !r.error) throw new Error('No se pudo mandar el correo. Revisa tu internet e intenta otra vez.');
      if(r.error) throw new Error(r.error);
      s.estado = 'enviada'; s.enviada_at = new Date().toISOString(); s.enviada_a = r.para; s.envio_error = null;
      ponerBadgeFacturas(facDatos.filter(facPorHacer).length);
      pintarFacturas();
      const aviso = document.createElement('div'); aviso.className = 'msg ok'; aviso.textContent = `Listo: factura mandada a ${r.para}.`;
      document.getElementById('fac-contenido').prepend(aviso); setTimeout(()=> aviso.remove(), 5000);
    } catch(e){
      s.envio_error = e.message;
      pintarFacturas();
      const c2 = document.querySelector(`.fac-card[data-id="${s.id}"] .fac-msg`); if(c2) c2.textContent = e.message;
    }
    return;
  }
  if(a === 'cancelada' && !confirm('¿Cancelar esta solicitud? Esos pedidos y tickets quedan libres y el cliente la puede pedir otra vez (por ejemplo, con sus datos corregidos).')) return;
  btn.disabled = true;
  const { error } = await sb.rpc('factura_marcar', { p_id: s.id, p_estado: a, p_nota: null });
  if(error){ btn.disabled = false; msg.textContent = 'No se pudo guardar: ' + error.message; return; }
  if(a === 'cancelada') facDatos = facDatos.filter(x=> x !== s);
  ponerBadgeFacturas(facDatos.filter(facPorHacer).length);
  pintarFacturas();
}

// Aviso en la pestaña: cuántas facturas hay por hacer (se revisa cada 2 minutos)
async function revisarFacturasPendientes(){
  if(typeof rolActual === 'undefined' || !['director','contador'].includes(rolActual) || document.hidden) return;
  const { count, error } = await sb.from('facturas_solicitudes').select('id', { count:'exact', head:true }).in('estado', ['pendiente','hecha']);
  if(!error && typeof count === 'number') ponerBadgeFacturas(count);
}
setTimeout(revisarFacturasPendientes, 4000);
setInterval(revisarFacturasPendientes, 120000);

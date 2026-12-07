// Página web (solo directora): quién entra a conniereposteria.com y qué hace.
// La página guarda eventos anónimos en web_eventos (sql/065); aquí se leen ya resumidos con web_resumen().
let webRango = '7';

function abrirWeb(){
  activarVistaDirectora('tab-web', 'view-web');
  rangoWeb(webRango);
}
function fechasWeb(r){
  const hoy = new Date(), d = new Date(hoy);
  if(r === 'hoy') return [fechaStrDesdeDate(hoy), fechaStrDesdeDate(hoy)];
  if(r === 'mes') return [fechaStrDesdeDate(new Date(hoy.getFullYear(), hoy.getMonth(), 1)), fechaStrDesdeDate(hoy)];
  d.setDate(d.getDate() - (Number(r) - 1));
  return [fechaStrDesdeDate(d), fechaStrDesdeDate(hoy)];
}
async function rangoWeb(r){
  webRango = r;
  document.querySelectorAll('#web-rango button').forEach(b=> b.classList.toggle('sel', b.dataset.r === r));
  const cont = document.getElementById('web-contenido');
  cont.innerHTML = '<div class="loading">Cargando...</div>';
  const [desde, hasta] = fechasWeb(r);
  const { data, error } = await sb.rpc('web_resumen', { desde, hasta });
  if(error){ cont.innerHTML = `<div class="empty">No se pudo cargar: ${escHtml(error.message)}</div>`; return; }
  pintarWeb(data || {});
}

const WEB_ORIGEN = { instagram:'Instagram', facebook:'Facebook', whatsapp:'WhatsApp', google:'Google', tiktok:'TikTok', directo:'Directo o sin dato' };
const WEB_SECCION = { sucursal:'Vieron "Hoy en la sucursal"', factura:'Entraron a facturar', cuenta:'Entraron a "Mi cuenta"' };

function pintarWeb(d){
  const cont = document.getElementById('web-contenido');
  const n = x => Number(x) || 0;
  if(!n(d.visitas)){
    cont.innerHTML = `<div class="empty">Todavía no hay visitas registradas en estas fechas.<br><span class="hint">Se empiezan a contar desde que se publicó esta función en la página.</span></div>`;
    return;
  }
  const pct = (a, b) => b ? Math.round(a / b * 100) + '%' : '—';
  // Embudo: de los que entran, cuántos llegan a enviar un pedido
  const pasos = [['Entraron a la página', n(d.visitas)], ['Vieron un producto', n(d.vieron_producto)], ['Agregaron algo al carrito', n(d.carrito)],
    ['Abrieron el pedido', n(d.abrieron_pedido)], ['Enviaron el pedido', n(d.enviaron_pedido)]];
  const max = pasos[0][1] || 1;
  const barras = (lista, etq, val, tope) => lista.map(x=> `<div class="res-barra"><span>${escHtml(etq(x))}</span><div><i style="width:${Math.max(2, Math.round(val(x) / (tope || 1) * 100))}%"></i></div><b>${val(x)}</b></div>`).join('');
  const lista = (titulo, arr, etq, val, vacio) => `<div class="hz-card"><h3 class="hz-h3">${titulo}</h3>${arr && arr.length
    ? barras(arr, etq, val, Math.max(...arr.map(val))) : `<div class="hint" style="margin:0;">${vacio}</div>`}</div>`;
  const dias = d.por_dia || [];
  const horas = (d.horas || []).filter(h=> n(h.n));
  const horaTxt = h => (h % 12 || 12) + (h < 12 ? ' am' : ' pm');
  const mejorHora = horas.length ? horas.reduce((m, h)=> n(h.n) > n(m.n) ? h : m, horas[0]) : null;
  cont.innerHTML = `
    <div class="res-kpis">
      <div><small>Personas</small><b>${n(d.visitantes)}</b><span class="res-cambio">${n(d.nuevos)} nuevas</span></div>
      <div><small>Visitas</small><b>${n(d.visitas)}</b><span class="res-cambio">veces que entraron</span></div>
      <div><small>Pedidos enviados</small><b>${n(d.enviaron_pedido)}</b><span class="res-cambio">${pct(n(d.enviaron_pedido), n(d.visitas))} de las visitas</span></div>
      <div><small>Empezaron y no enviaron</small><b>${Math.max(0, n(d.abrieron_pedido) - n(d.enviaron_pedido))}</b><span class="res-cambio">abrieron el pedido</span></div>
    </div>
    <div class="hz-card"><h3 class="hz-h3">De entrar a pedir</h3>
      ${pasos.map(([t, v], i)=> `<div class="res-barra"><span>${t}</span><div><i style="width:${Math.max(2, Math.round(v / max * 100))}%"></i></div><b>${v}${i ? ` <span class="res-cambio">(${pct(v, pasos[i - 1][1])})</span>` : ''}</b></div>`).join('')}
      <div class="hint" style="margin:8px 0 0;">Entre paréntesis: cuántos pasaron del paso anterior a este. Donde más baja es donde más gente se va.</div>
    </div>
    ${dias.length > 1 ? lista('Personas por día', dias, x=> new Date(x.dia + 'T12:00:00').toLocaleDateString('es-MX', { weekday:'short', day:'numeric' }), x=> n(x.visitantes), '') : ''}
    ${lista('De dónde llegan', d.origenes, x=> WEB_ORIGEN[x.origen] || x.origen, x=> n(x.n), 'Sin datos.')}
    <div class="hint" style="margin:-4px 0 12px;">Para saber exacto cuánta gente llega de Instagram, pon en la bio el link <b>conniereposteria.com/?ig</b>; y en WhatsApp, <b>conniereposteria.com/?wa</b>.</div>
    ${lista('Lo que más ven', d.productos, x=> x.detalle, x=> n(x.n), 'Nadie ha abierto un producto todavía.')}
    ${lista('Lo que más agregan al carrito', d.agregados, x=> x.detalle, x=> n(x.n), 'Nadie ha agregado nada todavía.')}
    ${horas.length ? lista('A qué hora entran', horas, x=> horaTxt(n(x.h)), x=> n(x.n), '') : ''}
    ${mejorHora ? `<div class="hint" style="margin:-4px 0 12px;">La hora con más visitas es alrededor de las ${horaTxt(n(mejorHora.h))}: buen momento para publicar.</div>` : ''}
    ${lista('Otras secciones', d.secciones, x=> WEB_SECCION[x.tipo] || x.tipo, x=> n(x.n), 'Nadie ha entrado a otras secciones.')}
    ${lista('Desde qué entran', d.dispositivos, x=> x.dispositivo, x=> n(x.n), 'Sin datos.')}
    <div class="hint">Todo es anónimo: no se guarda nombre ni teléfono, solo cuántas personas y qué hacen en la página.</div>`;
}

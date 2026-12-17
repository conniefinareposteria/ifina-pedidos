// Por hacer y metas de producción.

// ---------- Productos por hacer (producción) ----------
const DIAS_METAS = [[2,'Martes'],[3,'Miércoles'],[4,'Jueves'],[5,'Viernes'],[6,'Sábado']];
const METAS_GENERAL = 7;  // fila general (coronas): no depende del día
let metasData = {};       // dia -> {pasteles:{}, cupcakes:{}}
let metasCat = 'pasteles';
let metasDia = 2;
let phSoloHacer = true;   // Por hacer: esconder lo que está en cero
async function cargarMetas(){
  const { data, error } = await sb.from('metas_produccion').select('*');
  if(error) throw error;
  metasData = {};
  (data||[]).forEach(r=> metasData[r.dia] = { pasteles: r.pasteles || {}, cupcakes: r.cupcakes || {}, coronas: r.coronas || {} });
}
function ponerTabPH(t){
  document.querySelectorAll('#ph-tabs button').forEach(b=>b.classList.toggle('sel', b.dataset.ph === t));
  document.getElementById('ph-panel-resumen').style.display = t === 'resumen' ? 'block' : 'none';
  document.getElementById('ph-panel-metas').style.display = t === 'resumen' ? 'none' : 'block';
}
document.querySelectorAll('#ph-tabs button').forEach(b=> b.addEventListener('click', ()=>{
  if(b.dataset.ph === 'resumen') abrirPorHacer(); else abrirMetas(b.dataset.ph);
}));
async function abrirPorHacer(){
  document.querySelectorAll('nav button').forEach(b=>b.classList.remove('active'));
  document.getElementById('tab-porhacer').classList.add('active');
  document.querySelectorAll('.view').forEach(v=>v.classList.remove('active'));
  document.getElementById('view-porhacer').classList.add('active');
  ponerTabPH('resumen');
  const hoy = new Date();
  const f = hoy.toLocaleDateString('es-MX',{weekday:'long', day:'numeric', month:'long'});
  document.getElementById('ph-fecha').textContent = f;
  const cont = document.getElementById('ph-contenido');
  cont.className = 'loading'; cont.textContent = 'Cargando...';
  if(catalogosListos) await catalogosListos;
  let base, vendHoy, cierreHoy, pron = null;
  try {
    let r;
    [base, vendHoy, r] = await Promise.all([existenciaInicial(fechaHoyStr()), movimientosHoy(), sb.from('cierres_dia').select('coronas,pasteles,cupcakes').eq('fecha', fechaHoyStr()).maybeSingle(), cargarMetas()]);
    if(r.error) throw r.error;
    cierreHoy = r.data || {};
  }
  catch(e){ cont.className = 'empty'; cont.textContent = 'No se pudo cargar: ' + e.message + ' (revisa que ya se haya corrido el SQL de producción).'; return; }
  // Coronas: meta general vs. lo que hay en este momento
  const metaCor = (metasData[METAS_GENERAL] || {}).coronas || {};
  // Días sin meta (domingo, lunes o sin capturar): todo sale en 0
  const meta = metasData[hoy.getDay()] && DIAS_METAS.some(d=>d[0] === hoy.getDay()) ? metasData[hoy.getDay()] : { pasteles:{}, cupcakes:{} };
  const hx = (m, hay) => Math.max(0, (Number(m)||0) - hay);
  // Filas de cada tabla: [nombre, debe haber, existencia, hacer]
  // Lo que hay AHORA (se va ajustando conforme se vende): existencia de la mañana + lo que entró hoy − vendido − merma − cortesía
  const hayAhora = (cat, n, tam) => {
    const k = n + '|' + (tam || ''), d = invDato(cierreHoy, cat, n, tam);
    const mv = x => ((vendHoy[x][cat]) || {})[k] || 0;
    return Math.max(0, (base[cat][k] || 0) + (Number(d.in) || 0) - mv('v') - Math.max(Number(d.merma) || 0, mv('m')) - Math.max(Number(d.cortesia) || 0, mv('c')));
  };
  // Pronóstico: sabe lo que ya hay en vitrina y la hora (si ya pasó parte del día, pide solo lo que falta por vender)
  const hayMapa = { pasteles: { mini: {}, chico: {} }, cupcakes: {} };
  PASTEL_SABORES.forEach(n=> ['mini', 'chico'].forEach(t=> hayMapa.pasteles[t][n] = hayAhora('pasteles', n, t)));
  CUPCAKE_SABORES.forEach(n=> hayMapa.cupcakes[n] = hayAhora('cupcakes', n, ''));
  try { pron = await calcularPronostico(fechaHoyStr(), { hay: hayMapa, ahora: new Date() }); } catch(e){ console.error('pronóstico', e); pron = null; }
  // "Debe haber" sale del pronóstico automático; si todavía no hay datos, de las metas que se capturaron a mano
  const usaPron = pron && !pron.pocosDatos && !pron.sinProduccion;
  const debePastel = (n, tam) => usaPron ? (pron.pasteles[tam][n] || 0) : (Number((meta.pasteles[n] || {})[tam]) || 0);
  const debeCup = n => usaPron ? (pron.cupcakes[n] || 0) : (Number(meta.cupcakes[n]) || 0);
  const fMini = PASTEL_SABORES.map(n=>{ const m = debePastel(n, 'mini'), e = hayAhora('pasteles', n, 'mini'); return [n, m, e, hx(m, e)]; });
  const fChico = PASTEL_SABORES.map(n=>{ const m = debePastel(n, 'chico'), e = hayAhora('pasteles', n, 'chico'); return [n, m, e, hx(m, e)]; });
  // Cupcakes de coco = el de especial con coco arriba (el coco se pone en el local): producción hace todos como Especial
  const CUP_COCO = 'Coco', CUP_ESP = 'Especial';
  const fCup = CUPCAKE_SABORES.filter(n=> n !== CUP_COCO).map(n=>{
    let m = debeCup(n), e = hayAhora('cupcakes', n, '');
    if(n === CUP_ESP){ m += debeCup(CUP_COCO); e += hayAhora('cupcakes', CUP_COCO, ''); }
    return [n, m, e, hx(m, e)];
  });
  phCocoSug = Math.max(0, debeCup(CUP_COCO) - hayAhora('cupcakes', CUP_COCO, ''));   // cuántos de esos especiales se vuelven de coco en el local
  const fCor = CORONA_TIPOS.map(t=>{
    const d = ((cierreHoy.coronas)||{})[t] || {};
    const k = t + '|', mv = x => ((vendHoy[x].coronas)||{})[k]||0;
    const hay = Math.max(0, (base.coronas[k]||0) + (Number(d.in)||0) - mv('v') - Math.max(Number(d.merma)||0, mv('m')) - Math.max(Number(d.cortesia)||0, mv('c')));
    const m = Number(metaCor[t]) || 0; return [t, m, hay, hx(m, hay)];
  });
  const suma = f => f.reduce((a, x)=> a + x[3], 0);
  const completo = puede('metas_editar');
  const pill = n => n ? `<span class="ph-pill">${n}</span>` : '<span class="ph-nada">—</span>';
  const tabla = (titulo, filas, col) => {
    const ver = phSoloHacer ? filas.filter(x=> x[3] > 0) : filas;
    if(!ver.length) return `<div class="hz-card"><h3 class="hz-h3">${titulo}</h3><div class="hint" style="margin:0;">Nada por hacer.</div></div>`;
    return `<div class="hz-card"><h3 class="hz-h3">${titulo}</h3><table class="hz-tabla ph-tabla">
      <thead><tr><th class="hz-izq">${col}</th>${completo ? '<th>Debe haber</th><th>Hay ahora</th>' : ''}<th>Hacer</th></tr></thead>
      <tbody>${ver.map(([n, m, e, h])=> `<tr><td class="hz-izq">${escHtml(n)}</td>${completo ? `<td class="ph-dato">${m}</td><td class="ph-dato">${e}</td>` : ''}<td>${pill(h)}</td></tr>`).join('')}
        <tr class="hz-tot"><td class="hz-izq">Total</td>${completo ? '<td></td><td></td>' : ''}<td>${suma(filas)}</td></tr></tbody></table></div>`;
  };
  cont.className = '';
  cont.innerHTML = `
    <div class="ph-totales">${[['Pasteles mini', suma(fMini)], ['Pasteles chicos', suma(fChico)], ['Cupcakes', suma(fCup)], ['Coronas', suma(fCor)]].map(([t, v])=> `<div><small>${t}</small><b>${v}</b></div>`).join('')}</div>
    <label class="ph-solo"><input type="checkbox" id="ph-solo"${phSoloHacer ? ' checked' : ''}> Solo lo que hay que hacer</label>
    <div class="hz-dos ph-pasteles">${tabla('Pasteles mini', fMini, 'Sabor')}${tabla('Pasteles chicos', fChico, 'Sabor')}</div>
    ${tabla('Cupcakes', fCup, 'Sabor')}
    <div class="hint" style="margin:-4px 0 10px;">Especial incluye los de coco (es el mismo cupcake; el coco se pone en el local).${phCocoSug ? ` En el local se van a poner ${phCocoSug} de coco.` : ''}</div>
    <div id="ph-registro"></div>
    <div id="ph-envios"></div>
    <div id="ph-empaques"></div>
    ${tabla('Coronas ámbar', fCor, 'Tipo')}
    ${completo ? htmlPorQue(pron) : ''}`;
  document.getElementById('ph-solo').onchange = e=>{ phSoloHacer = e.target.checked; abrirPorHacer(); };
  // Qué pasteles se llevaron de verdad (la sugerencia del día queda guardada la primera vez que se abre)
  if(usaPron){
    const hacer = { mini: {}, chico: {} };
    fMini.forEach(([n, , , h])=>{ if(h > 0) hacer.mini[n] = h; });
    fChico.forEach(([n, , , h])=>{ if(h > 0) hacer.chico[n] = h; });
    hacer.cupcakes = {}; fCup.forEach(([n, , , h])=>{ if(h > 0) hacer.cupcakes[n] = h; });
    if(!(phReg && phReg.fecha === fechaHoyStr())) try { phReg = await cargarRegistroPH(fechaHoyStr(), hacer); } catch(e){ console.error('registro', e); phReg = null; }
  }
  if(!phReg || phReg.fecha !== fechaHoyStr()) phReg = { fecha: fechaHoyStr(), items: [], cups: [], extras: [] };
  pintarRegistroPH();
  cargarEnviosPH();
  cargarEmpaques();
}
async function abrirMetas(cat){
  metasCat = cat;
  ponerTabPH(cat);
  document.getElementById('metas-titulo').textContent = cat === 'pasteles' ? 'Metas de pasteles' : cat === 'coronas' ? 'Metas de coronas' : 'Metas de cupcakes';
  document.getElementById('metas-sub').textContent = cat === 'coronas' ? 'Cuántas debe haber siempre (aplica todos los días).' : 'Cuántos debe haber cada día. Se capturan una vez y se usan todas las semanas.';
  document.getElementById('metas-msg').className = 'msg';
  try { await cargarMetas(); }
  catch(e){ document.getElementById('metas-contenido').innerHTML = `<div class="empty">No se pudo cargar: ${escHtml(e.message)}</div>`; return; }
  const hoy = new Date().getDay();
  metasDia = cat === 'coronas' ? METAS_GENERAL : (DIAS_METAS.some(d=>d[0] === hoy) ? hoy : 2);
  pintarMetas();
}
function pintarMetas(){
  const dias = document.getElementById('metas-dias');
  dias.innerHTML = '';
  dias.style.display = metasCat === 'coronas' ? 'none' : 'flex';
  if(metasCat !== 'coronas') DIAS_METAS.forEach(([d, nombre])=>{
    const c = document.createElement('div');
    c.className = 'chip' + (d === metasDia ? ' selected' : '');
    c.textContent = nombre;
    c.onclick = ()=>{ leerMetasPantalla(); metasDia = d; pintarMetas(); };
    dias.appendChild(c);
  });
  const m = (metasData[metasDia] || {})[metasCat] || {};
  const v = x => (Number(x) > 0 ? Number(x) : '');
  let filas = '';
  if(metasCat === 'pasteles'){
    PASTEL_SABORES.forEach((n, i)=>{
      const it = m[n] || {};
      filas += `<tr><td class="hz-izq">${escHtml(n)}</td>
        <td class="c"><input type="number" inputmode="numeric" id="mt_${i}_mini" value="${v(it.mini)}"></td>
        <td class="c"><input type="number" inputmode="numeric" id="mt_${i}_chico" value="${v(it.chico)}"></td></tr>`;
    });
    document.getElementById('metas-contenido').innerHTML = `<div class="hz-card metas-tabla" style="max-width:560px;"><table class="hz-tabla">
      <thead><tr><th class="hz-izq">Sabor</th><th>Mini</th><th>Chico</th></tr></thead><tbody>${filas}</tbody></table></div>`;
  } else if(metasCat === 'coronas'){
    CORONA_TIPOS.forEach((n, i)=>{
      filas += `<tr><td class="hz-izq">${n}</td><td class="c"><input type="number" inputmode="numeric" id="mt_${i}_c" value="${v(m[n])}"></td></tr>`;
    });
    document.getElementById('metas-contenido').innerHTML = `<div class="hz-card metas-tabla" style="max-width:420px;"><table class="hz-tabla">
      <thead><tr><th class="hz-izq">Corona</th><th>Debe haber</th></tr></thead><tbody>${filas}</tbody></table></div>`;
  } else {
    CUPCAKE_SABORES.forEach((n, i)=>{
      filas += `<tr><td class="hz-izq">${escHtml(n)}</td><td class="c"><input type="number" inputmode="numeric" id="mt_${i}_c" value="${v(m[n])}"></td></tr>`;
    });
    document.getElementById('metas-contenido').innerHTML = `<div class="hz-card metas-tabla" style="max-width:420px;"><table class="hz-tabla">
      <thead><tr><th class="hz-izq">Sabor</th><th>Debe haber</th></tr></thead><tbody>${filas}</tbody></table></div>`;
  }
}
function leerMetasPantalla(){
  const fila = metasData[metasDia] = metasData[metasDia] || { pasteles:{}, cupcakes:{}, coronas:{} };
  const num = id => { const el = document.getElementById(id); return el ? (parseInt(el.value, 10) || 0) : 0; };
  if(metasCat === 'pasteles'){
    const out = {};
    PASTEL_SABORES.forEach((n, i)=>{ const mi = num(`mt_${i}_mini`), ch = num(`mt_${i}_chico`); if(mi || ch) out[n] = { mini: mi, chico: ch }; });
    fila.pasteles = out;
  } else if(metasCat === 'coronas'){
    const out = {};
    CORONA_TIPOS.forEach((n, i)=>{ const c = num(`mt_${i}_c`); if(c) out[n] = c; });
    fila.coronas = out;
  } else {
    const out = {};
    CUPCAKE_SABORES.forEach((n, i)=>{ const c = num(`mt_${i}_c`); if(c) out[n] = c; });
    fila.cupcakes = out;
  }
}
async function guardarMetas(){
  leerMetasPantalla();
  const msg = document.getElementById('metas-msg'); msg.className = 'msg';
  const btn = document.getElementById('btn-guardar-metas'); btn.disabled = true; btn.textContent = 'Guardando...';
  const filas = [...DIAS_METAS.map(([d])=>d), METAS_GENERAL].filter(d=> metasData[d]).map(d=>({ dia:d, pasteles: metasData[d].pasteles || {}, cupcakes: metasData[d].cupcakes || {}, coronas: metasData[d].coronas || {} }));
  const { data, error } = await sb.from('metas_produccion').upsert(filas, { onConflict: 'dia' }).select();
  btn.disabled = false; btn.textContent = 'Guardar';
  if(error){ msg.className = 'msg err'; msg.textContent = 'No se pudo guardar: ' + error.message; return; }
  if(!data || data.length !== filas.length){ msg.className = 'msg err'; msg.textContent = 'No se guardó. Revisa que ya se haya corrido el SQL de producción.'; return; }
  msg.className = 'msg ok'; msg.textContent = 'Metas guardadas.';
}

// Explicación corta del pronóstico (solo directora)
function htmlPorQue(pron){
  if(!pron) return '<div class="hz-card"><div class="hint" style="margin:0;">No se pudo calcular el pronóstico; se usaron las metas capturadas.</div></div>';
  if(pron.sinProduccion) return '<div class="hz-card"><div class="hint" style="margin:0;">Lunes: el local está cerrado.</div></div>';
  if(pron.pocosDatos) return '<div class="hz-card"><div class="hint" style="margin:0;">Todavía hay pocos días de ventas para pronosticar; se usaron las metas capturadas.</div></div>';
  const hora = h => h == null ? '' : (Math.floor(h) > 12 ? Math.floor(h) - 12 : Math.floor(h)) + ':' + String(Math.round((h % 1) * 60)).padStart(2, '0') + (h >= 12 ? ' pm' : ' am');
  const rapidos = (pron.pastelInfo.chico || []).filter(f=> f.hora != null).slice(0, 5)
    .map(f=> `<tr><td class="hz-izq">${escHtml(f.n)}</td><td>${f.d.toFixed(1)}</td><td>${hora(f.hora)}</td></tr>`).join('');
  return `<div class="hz-card"><h3 class="hz-h3">Cómo se calculó</h3>
    <div class="hint" style="margin:0 0 8px;">Con las ventas del local de las últimas ${pron.semanas} semanas, dándole más peso a lo reciente y a lo que se vende más temprano.
    ${pron.cubreDomingo ? 'Hoy es sábado: incluye lo del domingo.' : new Date().getDay() === 0 ? 'Domingo: solo lo que falte con lo que sobró del sábado.' : ''}
    ${pron.tendencia >= 1.08 ? `Las últimas 2 semanas se está vendiendo ${Math.round((pron.tendencia - 1) * 100)}% más de lo normal, ya va incluido.` : pron.tendencia <= 0.92 ? `Las últimas 2 semanas se está vendiendo ${Math.round((1 - pron.tendencia) * 100)}% menos de lo normal, ya va incluido.` : ''}
    ${pron.fraccion < 1 ? `Ya pasó parte del día: solo cuenta lo que falta por vender de aquí al cierre (más o menos el ${Math.round(pron.fraccion * 100)}% de la venta del día).` : ''}</div>
    <div class="hint" style="margin:0 0 8px;">${['mini', 'chico'].map(t=>{ const m = (pron.pastelMeta || {})[t]; return m ? `Pasteles ${t}: se venden unos ${m.total.toFixed(1)}; deben haber ${m.meta}${m.yaHay ? `, ya hay ${m.yaHay}` : ''}.` : ''; }).join(' ')}
    Cupcakes: se esperan unos ${pron.totalCup}${pron.tendCup > 1.05 ? ` (estos días se está vendiendo ${Math.round((pron.tendCup - 1) * 100)}% más de lo normal)` : pron.tendCup < 0.95 ? ` (estos días se está vendiendo ${Math.round((1 - pron.tendCup) * 100)}% menos de lo normal)` : ""}. Sale de lo que se vendió los últimos días (ayer pesa más; si un sabor se acabó, cuenta como que se pudo vender más), del día de la semana y de la quincena. Cada sabor según lo que vende, mínimo ${PRON_MIN_CUP}. Cada sabor lleva lo que se espera vender + 10%, una reserva según cuánto varía su venta y además ${PRON_SOBRA_CUP} que deben sobrar al cierre, para que hasta el final haya de todos los sabores (mínimo ${PRON_MIN_VITRINA_CUP} por sabor). Los cupcakes aguantan 2 días: lo que sobra se vende mañana y se resta del siguiente pronóstico. El domingo va más justo porque el lunes se cierra; los días que un sabor se acabó cuentan como si se hubiera vendido más. Lo que ya hay se resta.</div>
    <div class="hint" style="margin:0 0 8px;">En mini y en chico siempre va al menos uno de merengue y uno de betún especial.
    ${pron.aprende && pron.aprende.dias >= 3 ? `Ya aprendió de ${pron.aprende.dias} días de lo que se llevó de verdad${['mini', 'chico'].map(t=>{ const a = pron.aprende[t].ajuste; return Math.abs(a - 1) >= 0.05 ? ` (${t}: se lleva ${a > 1 ? Math.round((a - 1) * 100) + '% más' : Math.round((1 - a) * 100) + '% menos'} de lo sugerido)` : ''; }).join('')}.`
      : `Cuando producción marque unos días qué se llevó de verdad (al menos 3), el pronóstico se ajusta solo.`}</div>
    ${pron.probar ? `<div class="ph-probar"><b>Para probar hoy:</b> un pastel chico de ${escHtml(pron.probar)} (casi no se ha llevado al local y se pide en pedidos).</div>` : ''}
    ${rapidos ? `<table class="hz-tabla ph-tabla" style="margin-top:10px;"><thead><tr><th class="hz-izq">Pastel chico</th><th>Se venden al día</th><th>Hora promedio de venta</th></tr></thead><tbody>${rapidos}</tbody></table>` : ''}
  </div>`;
}


// ---------- Mandar al local: lo que de verdad se llevó (el pronóstico aprende y al local le aparece para confirmar) ----------
// Pasteles: un renglón por pastel sugerido ("Sí se llevó" / "No, otro"). Cupcakes: cuántos se llevaron de cada sabor.
// "+ Agregar" para lo demás (cuchareables por tanda, panqués, pasteles de más). Al guardar se manda al local.
let phReg = null;
let phCocoSug = 0;   // { fecha, items:[{tam,sabor,estado,cambio}], cups:[{sabor,sug,llevo}], extras:[{cat,tam,sabor,cant}] }
const PH_CATS = [['pasteles|mini','Pastel mini'],['pasteles|chico','Pastel chico'],['cupcakes|','Cupcakes'],['individuales|','Cuchareables'],['panques|','Panqués']];
const phrLista = cat => cat === 'cupcakes' ? CUPCAKE_SABORES.filter(n=> n !== 'Coco') : cat === 'individuales' ? INDIVIDUAL_PRODUCTOS : cat === 'panques' ? PANQUE_PRODUCTOS : PASTEL_SABORES.filter(n=> !/cheesecake/i.test(n));
const phrContar = lista => { const o = { mini: {}, chico: {} }; lista.forEach(x=>{ if(x.sabor && o[x.tam]) o[x.tam][x.sabor] = (o[x.tam][x.sabor] || 0) + 1; }); return o; };
async function cargarRegistroPH(fecha, hacer){
  const { data, error } = await sb.from('pronostico_registro').select('*').eq('fecha', fecha).maybeSingle();
  if(error) return null;
  const d = (data && data.detalle) || {};
  const extras = (d.extras || []).map(x=> ({ cat: x.cat || 'pasteles', tam: x.tam || '', sabor: x.sabor || '', cant: Number(x.cant) || 1 }));
  if((Array.isArray(d.items) && d.items.length) || (Array.isArray(d.cups) && d.cups.length)){
    // Si todavía no se marca ningún cupcake, la sugerencia se actualiza con el pronóstico de ahora
    let cups = d.cups || [];
    if(!cups.some(x=> x.llevo != null)){ cups = []; Object.entries(hacer.cupcakes || {}).forEach(([n, q])=> cups.push({ sabor: n, sug: q, llevo: null })); }
    return { fecha, items: d.items || [], cups, extras };
  }
  const items = [], cups = [];
  ['mini', 'chico'].forEach(t=> Object.entries(hacer[t] || {}).forEach(([n, q])=>{ for(let i = 0; i < q; i++) items.push({ tam: t, sabor: n, estado: null, cambio: '' }); }));
  Object.entries(hacer.cupcakes || {}).forEach(([n, q])=> cups.push({ sabor: n, sug: q, llevo: null }));
  const reg = { fecha, items, cups, extras };
  if(items.length || cups.length){
    const { data: u } = await sb.auth.getUser();
    await sb.from('pronostico_registro').upsert({ fecha, sugerido: {}, llevado: {}, detalle: { items, cups, extras }, registrado_por: u && u.user ? u.user.id : null }, { onConflict: 'fecha' });
  }
  return reg;
}
// Tres secciones, cada una con su botón: las hacen personas distintas y cada quien manda lo suyo cuando acaba
const PH_SECC = [
  { k: 'pasteles', tit: 'Pasteles', cats: ['pasteles'], tipos: [['pasteles|mini', 'Pastel mini'], ['pasteles|chico', 'Pastel chico']] },
  { k: 'cupcakes', tit: 'Cupcakes', cats: ['cupcakes'], tipos: [['cupcakes|', 'Cupcakes']] },
  { k: 'otros', tit: 'Cuchareables y panqués', cats: ['individuales', 'panques'], tipos: [['individuales|', 'Cuchareables'], ['panques|', 'Panqués']] },
];
const phrSeccDe = cat => (PH_SECC.find(x=> x.cats.includes(cat)) || PH_SECC[2]).k;
function pintarRegistroPH(){
  const box = document.getElementById('ph-registro'); if(!box || !phReg) return;
  const opc = (lista, sel) => lista.map(n=> `<option value="${escHtml(n)}" ${n === sel ? 'selected' : ''}>${escHtml(formatNombre(n))}</option>`).join('');
  const tamTxt = t => t === 'mini' ? 'Mini' : 'Chico';
  const filas = phReg.items.map((x, i)=> `<div class="phr-fila">
      <div class="phr-nom"><b>Pastel ${tamTxt(x.tam)}</b> · ${escHtml(formatNombre(x.sabor))}</div>
      <div class="phr-bots">
        <button type="button" class="phr-b ${x.estado === 'si' ? 'sel' : ''}" onclick="phrMarcar(${i},'si')">${x.estado === 'si' ? 'Sí se llevó (marcado)' : 'Sí se llevó'}</button>
        <button type="button" class="phr-b ${x.estado === 'no' ? 'sel' : ''}" onclick="phrMarcar(${i},'no')">${x.estado === 'no' ? 'No (marcado)' : 'No, otro'}</button>
      </div>
      ${x.estado === 'no' ? `<select class="phr-sel" onchange="phrCambio(${i}, this.value)">
        <option value="">¿Cuál se llevó en su lugar?</option>
        <option value="ninguno" ${x.cambio === 'ninguno' ? 'selected' : ''}>Ninguno (no se llevó)</option>${opc(phrLista('pasteles'), x.cambio)}</select>` : ''}
    </div>`).join('');
  const cups = phReg.cups.map((x, i)=> `<div class="phr-fila">
      <div class="phr-nom"><b>Cupcakes</b> · ${escHtml(formatNombre(x.sabor))} <span class="hint">(sugerido ${x.sug})</span></div>
      <div class="phr-bots">
        <button type="button" class="phr-b ${x.llevo === x.sug ? 'sel' : ''}" onclick="phrCup(${i}, ${x.sug})">${x.llevo === x.sug ? `Se llevaron ${x.sug} (marcado)` : `Sí, ${x.sug}`}</button>
        <button type="button" class="phr-b ${x.llevo === 0 ? 'sel' : ''}" onclick="phrCup(${i}, 0)">${x.llevo === 0 ? 'No se llevó (marcado)' : 'No hay'}</button>
        <label class="phr-cant">Otra cantidad <input type="number" inputmode="numeric" min="0" value="${x.llevo != null && x.llevo !== x.sug && x.llevo !== 0 ? x.llevo : ''}" onchange="phrCup(${i}, this.value === '' ? null : Number(this.value))"></label>
      </div></div>`).join('');
  const extrasDe = sec => phReg.extras.map((x, i)=> phrSeccDe(x.cat) !== sec.k ? '' : `<div class="phr-fila"><div class="phr-extra">
      ${sec.tipos.length > 1 ? `<select onchange="phrExtra(${i},'tipo',this.value)">${sec.tipos.map(([k, t])=> `<option value="${k}" ${k === x.cat + '|' + (x.tam || '') ? 'selected' : ''}>${t}</option>`).join('')}</select>` : ''}
      <select onchange="phrExtra(${i},'sabor',this.value)"><option value="">Producto…</option>${opc(phrLista(x.cat), x.sabor)}</select>
      <input type="number" inputmode="numeric" min="1" class="phr-num" value="${x.cant || 1}" onchange="phrExtra(${i},'cant',this.value)">
      <button type="button" class="phr-b" onclick="phrQuitarExtra(${i})">Quitar</button>
    </div></div>`).join('');
  const faltanDe = sec => sec.k === 'pasteles' ? phReg.items.filter(x=> !x.estado || (x.estado === 'no' && !x.cambio)).length
    : sec.k === 'cupcakes' ? phReg.cups.filter(x=> x.llevo == null).length : 0;
  box.innerHTML = PH_SECC.map((sec, n)=>{
    const lista = sec.k === 'pasteles' ? filas : sec.k === 'cupcakes' ? cups : '';
    const ex = extrasDe(sec), faltan = faltanDe(sec);
    return `<div class="hz-card"><h3 class="hz-h3">Mandar al local · ${sec.tit}</h3>
    ${n === 0 ? '<div class="hint" style="margin:0 0 8px;">Cada sección se manda aparte, cuando quien la hace termina. Marca lo que de verdad se lleva; en el local les aparece para confirmar que llegó y se suma solo a su entrada (IN). Con esto el pronóstico también aprende.</div>' : ''}
    ${lista || (sec.k !== 'otros' ? '<div class="hint" style="margin:0;">Hoy no hay sugerencia; agrega lo que se lleve.</div>' : '')}
    ${ex ? (lista ? '<div class="phr-sub">Además se lleva</div>' : '') + ex : ''}
    <button type="button" class="btn-secundario" style="margin-top:8px;" onclick="phrAgregarExtra('${sec.k}')">+ Agregar ${sec.k === 'pasteles' ? 'otro pastel' : sec.k === 'cupcakes' ? 'otros cupcakes' : 'cuchareables o panqués'}</button>
    <button type="button" class="primary" style="margin-top:10px;" onclick="guardarRegistroPH('${sec.k}')">Mandar ${sec.tit.toLowerCase()} al local</button>
    <div class="hint" id="phr-msg-${sec.k}" style="margin:6px 0 0;">${faltan ? `Faltan ${faltan} por marcar.` : ''}</div></div>`;
  }).join('');
}
function phrMarcar(i, e){ const x = phReg.items[i]; x.estado = x.estado === e ? null : e; if(x.estado !== 'no') x.cambio = ''; pintarRegistroPH(); }
function phrCambio(i, v){ phReg.items[i].cambio = v; pintarRegistroPH(); }
function phrCup(i, v){ const x = phReg.cups[i]; x.llevo = (x.llevo === v && v != null) ? null : (v == null || isNaN(v) ? null : Math.max(0, Math.round(v))); pintarRegistroPH(); }
function phrAgregarExtra(sec){
  const [cat, tam] = (PH_SECC.find(x=> x.k === sec) || PH_SECC[2]).tipos[sec === 'pasteles' ? 1 : 0][0].split('|');
  phReg.extras.push({ cat, tam: tam || '', sabor: '', cant: 1 }); pintarRegistroPH();
}
function phrExtra(i, k, v){
  const x = phReg.extras[i];
  if(k === 'tipo'){ const [c, t] = v.split('|'); x.cat = c; x.tam = t || ''; x.sabor = ''; pintarRegistroPH(); return; }
  if(k === 'cant'){ x.cant = Math.max(1, parseInt(v, 10) || 1); return; }
  x[k] = v;
}
function phrQuitarExtra(i){ phReg.extras.splice(i, 1); pintarRegistroPH(); }
async function guardarRegistroPH(secK){
  const sec = PH_SECC.find(x=> x.k === secK) || PH_SECC[0];
  const msg = document.getElementById('phr-msg-' + sec.k);
  const contestados = phReg.items.filter(x=> x.estado === 'si' || (x.estado === 'no' && x.cambio));
  const pastelesLlevados = contestados.map(x=> ({ tam: x.tam, sabor: x.estado === 'si' ? x.sabor : (x.cambio === 'ninguno' ? '' : x.cambio) }))
    .concat(phReg.extras.filter(x=> x.cat === 'pasteles' && x.sabor).flatMap(x=> Array.from({ length: x.cant }, ()=> ({ tam: x.tam, sabor: x.sabor }))));
  const cupsC = phReg.cups.filter(x=> x.llevo != null);
  const sugerido = phrContar(contestados); sugerido.cupcakes = {}; cupsC.forEach(x=> sugerido.cupcakes[x.sabor] = x.sug);
  const llevado = phrContar(pastelesLlevados); llevado.cupcakes = {}; cupsC.forEach(x=>{ if(x.llevo > 0) llevado.cupcakes[x.sabor] = x.llevo; });
  phReg.extras.filter(x=> x.cat === 'cupcakes' && x.sabor).forEach(x=> llevado.cupcakes[x.sabor] = (llevado.cupcakes[x.sabor] || 0) + x.cant);
  // Lo que se manda al local de ESTA sección: cat|producto|tam -> cantidad
  const mandar = {};
  const sumar = (cat, prod, tam, q)=>{ if(prod && q > 0 && sec.cats.includes(cat)){ const k = cat + '|' + prod + '|' + (tam || ''); mandar[k] = (mandar[k] || 0) + q; } };
  ['mini', 'chico'].forEach(t=> Object.entries(llevado[t]).forEach(([n, q])=> sumar('pasteles', n, t, q)));
  Object.entries(llevado.cupcakes).forEach(([n, q])=> sumar('cupcakes', n, '', q));
  phReg.extras.filter(x=> x.cat !== 'pasteles' && x.cat !== 'cupcakes' && x.sabor).forEach(x=> sumar(x.cat, x.sabor, '', x.cant));
  const { data: u } = await sb.auth.getUser();
  const yo = u && u.user ? u.user.id : null;
  const { error } = await sb.from('pronostico_registro').upsert({ fecha: phReg.fecha, sugerido, llevado,
    detalle: { items: phReg.items, cups: phReg.cups, extras: phReg.extras }, registrado_por: yo, updated_at: new Date().toISOString() }, { onConflict: 'fecha' });
  if(error){ msg.textContent = 'No se pudo guardar: ' + error.message; return; }
  // Envíos del día de esta sección: se agrega lo nuevo y se quita lo que ya no va (solo lo que el local todavía no confirma)
  const { data: envs, error: e2 } = await sb.from('envios_local').select('*').eq('fecha', phReg.fecha).in('cat', sec.cats).in('estado', ['enviado', 'recibido', 'rechazado']).is('nota', null);
  if(e2){ msg.textContent = 'Se guardó, pero no se pudo mandar al local: ' + e2.message; return; }
  const ya = {}; (envs || []).forEach(e=>{ const k = e.cat + '|' + e.producto + '|' + (e.tam || ''); (ya[k] = ya[k] || []).push(e); });
  const ops = [];
  new Set([...Object.keys(mandar), ...Object.keys(ya)]).forEach(k=>{
    const quiero = mandar[k] || 0, lista = ya[k] || [];
    const tengo = lista.reduce((a, e)=> a + Number(e.cantidad), 0);   // lo mandado (aunque en el local hayan recibido menos)
    let dif = quiero - tengo;
    if(dif > 0){ const [cat, producto, tam] = k.split('|');
      const detalle = cat === 'cupcakes' && producto === 'Especial' && phCocoSug ? { coco: Math.min(phCocoSug, dif) } : {};
      ops.push(sb.from('envios_local').insert({ fecha: phReg.fecha, cat, producto, tam, cantidad: dif, enviado_por: yo, detalle })); }
    else if(dif < 0) lista.filter(e=> e.estado === 'enviado').forEach(e=>{
      if(dif >= 0) return;
      const quita = Math.min(Number(e.cantidad), -dif); dif += quita;
      ops.push(quita >= Number(e.cantidad) ? sb.from('envios_local').delete().eq('id', e.id).eq('estado', 'enviado') : sb.from('envios_local').update({ cantidad: Number(e.cantidad) - quita }).eq('id', e.id).eq('estado', 'enviado'));
    });
  });
  const res = await Promise.all(ops);
  const fallo = res.find(r=> r.error);
  const faltan = sec.k === 'pasteles' ? phReg.items.length - contestados.length : sec.k === 'cupcakes' ? phReg.cups.filter(x=> x.llevo == null).length : 0;
  msg.textContent = fallo ? 'Se guardó, pero algo no se pudo mandar al local: ' + fallo.error.message
    : (Object.keys(mandar).length || ops.length ? 'Mandado al local.' : 'Guardado (no hay nada que mandar).') + (faltan ? ` Faltan ${faltan} por marcar; puedes volver a mandar después.` : '');
  cargarEnviosPH();
}
// Estado de lo mandado hoy y pasteles que regresaron a arreglar
async function cargarEnviosPH(){
  const box = document.getElementById('ph-envios'); if(!box) return;
  const hace7 = new Date(); hace7.setDate(hace7.getDate() - 7);
  const { data, error } = await sb.from('envios_local').select('*').or(`fecha.eq.${fechaHoyStr()},estado.eq.regresado`).gte('fecha', fechaStrDesdeDate(hace7)).order('id');
  if(error || !data || !data.length){ box.innerHTML = ''; return; }
  const nom = e => (e.cat === 'pasteles' ? 'Pastel ' + (e.tam === 'mini' ? 'mini' : 'chico') + ' · ' : e.cat === 'cupcakes' ? 'Cupcakes · ' : '') + formatNombre(e.producto);
  const reg = data.filter(e=> e.estado === 'regresado');
  const hoy = data.filter(e=> e.fecha === fechaHoyStr() && ['enviado', 'recibido', 'rechazado'].includes(e.estado));
  const est = e => e.estado === 'enviado' ? 'Falta que el local confirme' : e.estado === 'rechazado' ? 'El local dice que no llegó' : (Number(e.recibido) !== Number(e.cantidad) ? `Llegaron ${e.recibido}` : 'Llegó');
  box.innerHTML = `<div class="hz-card"><h3 class="hz-h3">Mandado hoy al local</h3>
    ${hoy.length ? hoy.map(e=> `<div class="phr-fila"><div class="phr-nom"><b>${e.cantidad}</b> ${escHtml(nom(e))}</div><div class="hint" style="margin:0;">${est(e)}</div></div>`).join('') : '<div class="hint" style="margin:0;">Todavía no se manda nada hoy.</div>'}
    ${reg.length ? `<div class="phr-sub">Regresaron a arreglar</div>${reg.map(e=> `<div class="phr-fila"><div class="phr-nom"><b>${e.cantidad}</b> ${escHtml(nom(e))}${e.nota ? ' · ' + escHtml(e.nota) : ''}</div>
      <button type="button" class="phr-b" onclick="reenviarArreglado(${e.id})">Ya se arregló, mandar otra vez</button></div>`).join('')}` : ''}</div>`;
}
async function reenviarArreglado(id){
  const { data: e } = await sb.from('envios_local').select('*').eq('id', id).maybeSingle();
  if(!e || e.estado !== 'regresado') return cargarEnviosPH();
  const { data: u } = await sb.auth.getUser();
  const r1 = await sb.from('envios_local').insert({ fecha: fechaHoyStr(), cat: e.cat, producto: e.producto, tam: e.tam, cantidad: e.cantidad, enviado_por: u && u.user ? u.user.id : null, nota: 'Arreglado (regresó roto)' });
  if(r1.error){ alert('No se pudo: ' + r1.error.message); return; }
  await sb.from('envios_local').update({ estado: 'arreglado' }).eq('id', id);
  cargarEnviosPH();
}

// ---------- Cajas y bases (10, 12, 14 y 16 pulgadas) ----------
async function cargarEmpaques(){
  const box = document.getElementById('ph-empaques'); if(!box) return;
  const { data, error } = await sb.from('empaques').select('*').order('tipo', { ascending: false }).order('medida');
  if(error || !data || !data.length){ box.innerHTML = ''; return; }
  const fila = tipo => data.filter(r=> r.tipo === tipo).map(r=> `<div class="emp-c"><label>${r.medida}"</label>
      <input type="number" inputmode="numeric" min="0" id="emp_${r.tipo}_${r.medida}" value="${r.cantidad}">
      <small>${r.cantidad <= r.minimo ? `<b>Quedan pocas</b> (aviso en ${r.minimo})` : `aviso en ${r.minimo}`}</small></div>`).join('');
  const ult = data.reduce((m, r)=> r.updated_at > m ? r.updated_at : m, '');
  box.innerHTML = `<div class="hz-card"><h3 class="hz-h3">Cajas y bases</h3>
    <div class="hint" style="margin:0 0 8px;">Cuenta cuántas hay y guarda. Cuando quedan pocas le llega un aviso a la directora para comprar.</div>
    <div class="phr-sub" style="margin-top:0;">Cajas</div><div class="emp-g">${fila('caja')}</div>
    <div class="phr-sub">Bases</div><div class="emp-g">${fila('base')}</div>
    <button type="button" class="primary" style="margin-top:10px;" onclick="guardarEmpaques()">Guardar conteo</button>
    <div class="hint" id="emp-msg" style="margin:6px 0 0;">${ult ? 'Último conteo: ' + new Date(ult).toLocaleString('es-MX', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''}</div></div>`;
}
async function guardarEmpaques(){
  const conteo = {};
  document.querySelectorAll('#ph-empaques input[id^="emp_"]').forEach(el=>{ if(el.value !== '') conteo[el.id.slice(4)] = Math.max(0, parseInt(el.value, 10) || 0); });
  const { error } = await sb.rpc('empaques_guardar', { p_conteo: conteo });
  const msg = document.getElementById('emp-msg');
  if(error){ msg.textContent = 'No se pudo guardar: ' + error.message; return; }
  await cargarEmpaques();
  document.getElementById('emp-msg').textContent = 'Conteo guardado.';
}

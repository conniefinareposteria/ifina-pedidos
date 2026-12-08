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
  const fCup = CUPCAKE_SABORES.map(n=>{ const m = debeCup(n), e = hayAhora('cupcakes', n, ''); return [n, m, e, hx(m, e)]; });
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
    <div id="ph-registro"></div>
    ${tabla('Coronas ámbar', fCor, 'Tipo')}
    ${completo ? htmlPorQue(pron) : ''}`;
  document.getElementById('ph-solo').onchange = e=>{ phSoloHacer = e.target.checked; abrirPorHacer(); };
  // Qué pasteles se llevaron de verdad (la sugerencia del día queda guardada la primera vez que se abre)
  if(usaPron){
    const hacer = { mini: {}, chico: {} };
    fMini.forEach(([n, , , h])=>{ if(h > 0) hacer.mini[n] = h; });
    fChico.forEach(([n, , , h])=>{ if(h > 0) hacer.chico[n] = h; });
    try { phReg = await cargarRegistroPH(fechaHoyStr(), hacer); } catch(e){ console.error('registro', e); phReg = null; }
    pintarRegistroPH();
  }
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
    Cupcakes: se venden unos ${pron.totalCup}; cada sabor según lo que vende, mínimo ${PRON_MIN_CUP}. Siempre un 15% más para no quedarse en ceros; lo que ya hay se resta.</div>
    <div class="hint" style="margin:0 0 8px;">En mini y en chico siempre va al menos uno de merengue y uno de betún especial.
    ${pron.aprende && pron.aprende.dias >= 3 ? `Ya aprendió de ${pron.aprende.dias} días de lo que se llevó de verdad${['mini', 'chico'].map(t=>{ const a = pron.aprende[t].ajuste; return Math.abs(a - 1) >= 0.05 ? ` (${t}: se lleva ${a > 1 ? Math.round((a - 1) * 100) + '% más' : Math.round((1 - a) * 100) + '% menos'} de lo sugerido)` : ''; }).join('')}.`
      : `Cuando producción marque unos días qué se llevó de verdad (al menos 3), el pronóstico se ajusta solo.`}</div>
    ${pron.probar ? `<div class="ph-probar"><b>Para probar hoy:</b> un pastel chico de ${escHtml(pron.probar)} (casi no se ha llevado al local y se pide en pedidos).</div>` : ''}
    ${rapidos ? `<table class="hz-tabla ph-tabla" style="margin-top:10px;"><thead><tr><th class="hz-izq">Pastel chico</th><th>Se venden al día</th><th>Hora promedio de venta</th></tr></thead><tbody>${rapidos}</tbody></table>` : ''}
  </div>`;
}


// ---------- Lo que de verdad se llevó (para que el pronóstico aprenda) ----------
// Cada pastel sugerido sale en un renglón: "Sí se llevó" o "No" y cuál se llevó en su lugar. "Se llevó uno más" para los extra.
let phReg = null;   // { fecha, items:[{tam, sabor, estado:'si'|'no'|null, cambio}], extras:[{tam, sabor}] }
const phrContar = lista => { const o = { mini: {}, chico: {} }; lista.forEach(x=>{ if(x.sabor && o[x.tam]) o[x.tam][x.sabor] = (o[x.tam][x.sabor] || 0) + 1; }); return o; };
async function cargarRegistroPH(fecha, hacer){
  const { data, error } = await sb.from('pronostico_registro').select('*').eq('fecha', fecha).maybeSingle();
  if(error) return null;   // todavía no existe la tabla
  const d = (data && data.detalle) || {};
  if(Array.isArray(d.items) && d.items.length) return { fecha, items: d.items, extras: d.extras || [] };
  const items = [];
  ['mini', 'chico'].forEach(t=> Object.entries(hacer[t]).forEach(([n, q])=>{ for(let i = 0; i < q; i++) items.push({ tam: t, sabor: n, estado: null, cambio: '' }); }));
  const reg = { fecha, items, extras: (d.extras || []) };
  if(items.length){
    const { data: u } = await sb.auth.getUser();
    await sb.from('pronostico_registro').upsert({ fecha, sugerido: {}, llevado: {}, detalle: { items, extras: reg.extras }, registrado_por: u && u.user ? u.user.id : null }, { onConflict: 'fecha' });
  }
  return reg;
}
function pintarRegistroPH(){
  const box = document.getElementById('ph-registro'); if(!box) return;
  if(!phReg || (!phReg.items.length && !phReg.extras.length)){ box.innerHTML = ''; return; }
  const sabores = PASTEL_SABORES.filter(n=> !/cheesecake/i.test(n));
  const opSab = sel => sabores.map(n=> `<option value="${escHtml(n)}" ${n === sel ? 'selected' : ''}>${escHtml(formatNombre(n))}</option>`).join('');
  const tamTxt = t => t === 'mini' ? 'Mini' : 'Chico';
  const filas = phReg.items.map((x, i)=> `<div class="phr-fila">
      <div class="phr-nom"><b>${tamTxt(x.tam)}</b> · ${escHtml(formatNombre(x.sabor))}</div>
      <div class="phr-bots">
        <button type="button" class="phr-b ${x.estado === 'si' ? 'sel' : ''}" onclick="phrMarcar(${i},'si')">${x.estado === 'si' ? 'Sí se llevó (marcado)' : 'Sí se llevó'}</button>
        <button type="button" class="phr-b ${x.estado === 'no' ? 'sel' : ''}" onclick="phrMarcar(${i},'no')">${x.estado === 'no' ? 'No (marcado)' : 'No, otro'}</button>
      </div>
      ${x.estado === 'no' ? `<select class="phr-sel" onchange="phrCambio(${i}, this.value)">
        <option value="">¿Cuál se llevó en su lugar?</option>
        <option value="ninguno" ${x.cambio === 'ninguno' ? 'selected' : ''}>Ninguno (no se llevó)</option>${opSab(x.cambio)}</select>` : ''}
    </div>`).join('');
  const extras = phReg.extras.map((x, i)=> `<div class="phr-fila">
      <div class="phr-extra">
        <select onchange="phrExtra(${i},'tam',this.value)"><option value="mini" ${x.tam === 'mini' ? 'selected' : ''}>Mini</option><option value="chico" ${x.tam === 'chico' ? 'selected' : ''}>Chico</option></select>
        <select onchange="phrExtra(${i},'sabor',this.value)"><option value="">Sabor…</option>${opSab(x.sabor)}</select>
        <button type="button" class="phr-b" onclick="phrQuitarExtra(${i})">Quitar</button>
      </div></div>`).join('');
  const faltan = phReg.items.filter(x=> !x.estado || (x.estado === 'no' && !x.cambio)).length;
  box.innerHTML = `<div class="hz-card"><h3 class="hz-h3">¿Qué pasteles se llevaron hoy?</h3>
    <div class="hint" style="margin:0 0 8px;">Marca cada pastel sugerido. Si se llevó otro, toca "No, otro" y escoge cuál. Si se llevaron de más, agrégalos abajo. Con esto el pronóstico va aprendiendo.</div>
    ${filas}
    ${phReg.extras.length ? '<div class="phr-sub">Se llevaron de más</div>' + extras : ''}
    <button type="button" class="btn-secundario" style="margin-top:8px;" onclick="phrAgregarExtra()">+ Se llevó uno más</button>
    <button type="button" class="primary" style="margin-top:10px;" onclick="guardarRegistroPH()">Guardar lo que se llevó</button>
    <div class="hint" id="phr-msg" style="margin:6px 0 0;">${faltan ? `Faltan ${faltan} por marcar.` : ''}</div></div>`;
}
function phrMarcar(i, e){ const x = phReg.items[i]; x.estado = x.estado === e ? null : e; if(x.estado !== 'no') x.cambio = ''; pintarRegistroPH(); }
function phrCambio(i, v){ phReg.items[i].cambio = v; pintarRegistroPH(); }
function phrAgregarExtra(){ phReg.extras.push({ tam: 'chico', sabor: '' }); pintarRegistroPH(); }
function phrExtra(i, k, v){ phReg.extras[i][k] = v; if(k === 'sabor') pintarRegistroPH(); }
function phrQuitarExtra(i){ phReg.extras.splice(i, 1); pintarRegistroPH(); }
async function guardarRegistroPH(){
  const msg = document.getElementById('phr-msg');
  const contestados = phReg.items.filter(x=> x.estado === 'si' || (x.estado === 'no' && x.cambio));
  const llevados = [
    ...contestados.map(x=> ({ tam: x.tam, sabor: x.estado === 'si' ? x.sabor : (x.cambio === 'ninguno' ? '' : x.cambio) })),
    ...phReg.extras.filter(x=> x.sabor)
  ];
  const { data: u } = await sb.auth.getUser();
  const { error } = await sb.from('pronostico_registro').upsert({ fecha: phReg.fecha,
    sugerido: phrContar(contestados), llevado: phrContar(llevados),
    detalle: { items: phReg.items, extras: phReg.extras }, registrado_por: u && u.user ? u.user.id : null, updated_at: new Date().toISOString() }, { onConflict: 'fecha' });
  if(error){ msg.textContent = 'No se pudo guardar: ' + error.message; return; }
  const faltan = phReg.items.length - contestados.length;
  msg.textContent = 'Guardado.' + (faltan ? ` Faltan ${faltan} por marcar; puedes volver a guardar después.` : '');
}

// ---------- Preparación (solo directora) ----------
// Con los pasteles agendados (y, si se quiere, lo que el pronóstico pide para vitrina) calcula cuánto hay que preparar:
// panes por tipo y tamaño, kilos de cada betún / relleno / merengue, decoración, coronas, cajas, bases e insumos.
// Las cantidades salen de las RECETAS de Finanzas (fin_recetas / fin_receta_partes). Si un pastel no tiene receta, se avisa
// (no se inventa).
let prep = { rango: 'manana', desde: '', hasta: '', tams: null, sabor: '', vitrina: false, recetas: null, partes: null, insumos: null };
const PREP_TAMS = ['mini', 'chico', 'mediano', 'grande', 'extra_grande_50', 'extra_grande_60', 'plancha_50', 'plancha_60', 'tres_leches_grande', 'cheesecake_mini', 'cheesecake'];

async function abrirPreparacion(){
  activarVistaDirectora('tab-preparacion', 'view-preparacion');
  if(!prep.recetas){
    const cont = document.getElementById('prep-res'); cont.innerHTML = '<div class="hint">Cargando recetas…</div>';
    const [r, p, i] = await Promise.all([
      sb.from('fin_recetas').select('*'), sb.from('fin_receta_partes').select('*').order('orden'), sb.from('insumos').select('*')]);
    if(r.error || p.error || i.error){ cont.innerHTML = '<div class="msg err">No se pudieron cargar las recetas: ' + escHtml((r.error || p.error || i.error).message) + '</div>'; return; }
    prep.recetas = r.data || []; prep.partes = p.data || []; prep.insumos = i.data || [];
  }
  rangoPrep(prep.rango);
}
function fechasPrep(r){
  const hoy = new Date(), d = new Date(hoy);
  if(r === 'hoy') return [fechaStrDesdeDate(hoy), fechaStrDesdeDate(hoy)];
  if(r === 'manana'){ d.setDate(d.getDate() + 1); return [fechaStrDesdeDate(d), fechaStrDesdeDate(d)]; }
  if(r === 'semana'){ const f = new Date(hoy); f.setDate(f.getDate() + ((7 - f.getDay()) % 7)); return [fechaStrDesdeDate(hoy), fechaStrDesdeDate(f)]; }
  if(r === '7'){ d.setDate(d.getDate() + 6); return [fechaStrDesdeDate(hoy), fechaStrDesdeDate(d)]; }
  return [document.getElementById('prep-desde').value || fechaStrDesdeDate(hoy), document.getElementById('prep-hasta').value || fechaStrDesdeDate(hoy)];
}
function rangoPrep(r){
  prep.rango = r;
  document.querySelectorAll('#prep-rango button').forEach(b=> b.classList.toggle('sel', b.dataset.r === r));
  document.getElementById('prep-fechas').style.display = r === 'otro' ? 'flex' : 'none';
  const [a, b] = fechasPrep(r);
  if(r !== 'otro'){ document.getElementById('prep-desde').value = a; document.getElementById('prep-hasta').value = b; }
  cargarPrep();
}

// ---- Nombres: sabor del pedido (bi_cajeta, cc_frutos_rojos, "Bi-cajeta") ↔ nombre de la receta ("Bi-Cajeta", "Cheesecake Frutos Rojos")
const prepClave = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/^cc_/, '').replace(/^cheesecakes?\s+/, '').replace(/[^a-z0-9]/g, '');
const prepEsCheese = t => /^cheesecake/.test(String(t || ''));
function recetaDePastel(sabor, tam){
  const k = prepClave(sabor);
  return prep.recetas.find(r=> r.tipo === 'producto' && prepClave(r.nombre) === k && (prepEsCheese(tam)
    ? (r.categoria === 'Cheesecake' && tam === 'cheesecake')
    : (r.categoria === 'Pastel' && String(r.tamano || '') === tam)));
}
const prepSub = id => prep.recetas.find(r=> r.id === id);
const prepIns = id => prep.insumos.find(i=> i.id === id);
const prepPartes = id => prep.partes.filter(p=> p.receta_id === id);
// Cuánto "rinde" una tanda de subreceta, en su unidad (pza o g)
function prepRinde(s){
  if(Number(s.rendimiento) > 0) return Number(s.rendimiento);
  if(s.unidad === 'pza') return 1;
  return prepPartes(s.id).reduce((a, p)=>{
    if(p.insumo_id){ const i = prepIns(p.insumo_id); return a + (i && /^(g|ml|kg|l)$/i.test(i.unidad || '') ? Number(p.cantidad) * (/^(kg|l)$/i.test(i.unidad) ? 1000 : 1) : 0); }
    const s2 = prepSub(p.subreceta_id); return a + (s2 && s2.unidad !== 'pza' ? Number(p.cantidad) : 0);
  }, 0) || 1;
}

// ---- Betún de cada pastel (del catálogo: sabores_pasteles.betun y betun_abajo). Los "bi" llevan mitad y mitad.
const PREP_BETUNES = [
  ['Merengue', /merengue/i], ['Betún especial', /especial/i], ['Brigadeiro de cajeta', /cajeta/i], ['Betún de chocolate', /chocolate/i],
  ['Betún de philadelphia', /philadelphia/i], ['Curd de limón', /curd|lim[oó]n/i], ['Caramelo con coco y nuez', /caramelo|coco/i]];
function familiaBetun(txt){
  let mejor = null, pos = Infinity;
  PREP_BETUNES.forEach(([n, re])=>{ const m = String(txt || '').search(re); if(m >= 0 && m < pos){ pos = m; mejor = n; } });
  return mejor;
}
function betunesDe(sabor){
  const f = (typeof saboresPastelesData !== 'undefined' ? saboresPastelesData : []).find(x=> prepClave(x.nombre) === prepClave(sabor));
  if(!f) return [];
  const arriba = familiaBetun(f.betun), abajo = familiaBetun(f.betun_abajo);
  if(arriba && abajo && abajo !== arriba) return [[arriba, 0.5], [abajo, 0.5]];
  return arriba ? [[arriba, 1]] : (abajo ? [[abajo, 1]] : []);
}

async function cargarPrep(){
  const cont = document.getElementById('prep-res');
  if(!prep.recetas) return;
  const [desde, hasta] = fechasPrep(prep.rango);
  if(hasta < desde){ cont.innerHTML = '<div class="msg err">La fecha "hasta" es antes de "desde".</div>'; return; }
  cont.innerHTML = '<div class="hint">Calculando…</div>';
  const ini = new Date(desde + 'T00:00:00'), fin = new Date(hasta + 'T00:00:00'); fin.setDate(fin.getDate() + 1);
  const { data: peds, error } = await traerTodas(()=> sb.from('pedidos').select('id,folio,nombre_cliente,categoria,tamano_o_sabor,sabor,fecha_entrega,decorado')
    .eq('categoria', 'pastel').gte('fecha_entrega', ini.toISOString()).lt('fecha_entrega', fin.toISOString()));
  if(error){ cont.innerHTML = '<div class="msg err">No se pudieron leer los pedidos: ' + escHtml(error.message) + '</div>'; return; }
  // Lista de pasteles: {sabor, tam, n, fuente}
  const lista = (peds || []).map(p=> ({ sabor: p.sabor, tam: String(p.tamano_o_sabor || ''), n: 1, fuente: 'pedido', decorado: !!p.decorado }));
  // Vitrina: lo que el pronóstico pide por día (máximo 7 días)
  let diasVitrina = 0;
  if(prep.vitrina && typeof calcularPronostico === 'function'){
    for(let d = new Date(desde + 'T12:00:00'); fechaStrDesdeDate(d) <= hasta && diasVitrina < 7; d.setDate(d.getDate() + 1)){
      try{
        const pr = await calcularPronostico(fechaStrDesdeDate(d), {});
        if(pr && pr.pasteles){ diasVitrina++; Object.entries(pr.pasteles).forEach(([tam, porSabor])=> Object.entries(porSabor || {}).forEach(([sab, n])=>{ if(n > 0) lista.push({ sabor: sab, tam, n, fuente: 'vitrina' }); })); }
      }catch(_){}
    }
  }
  // Filtros
  const tams = prep.tams;
  const filtrada = lista.filter(x=> (!tams || tams.has(x.tam)) && (!prep.sabor || prepClave(x.sabor) === prep.sabor));
  pintarFiltrosPrep(lista);
  pintarPrep(filtrada, { desde, hasta, nPed: (peds || []).length, diasVitrina });
}

function pintarFiltrosPrep(lista){
  const tamsPresentes = PREP_TAMS.filter(t=> lista.some(x=> x.tam === t)).concat([...new Set(lista.map(x=> x.tam))].filter(t=> !PREP_TAMS.includes(t)));
  document.getElementById('prep-tams').innerHTML = tamsPresentes.length
    ? tamsPresentes.map(t=> `<button type="button" class="${!prep.tams || prep.tams.has(t) ? 'sel' : ''}" onclick="toggleTamPrep('${t}')">${escHtml(etiquetaTamCorta(t))}</button>`).join('')
    : '<span class="hint" style="margin:0;">Sin pasteles en estas fechas.</span>';
  const sabores = [...new Map(lista.map(x=> [prepClave(x.sabor), x.sabor])).entries()].sort((a, b)=> nombreSaborPrep(a[1]).localeCompare(nombreSaborPrep(b[1])));
  const sel = document.getElementById('prep-sabor');
  sel.innerHTML = '<option value="">Todos los sabores</option>' + sabores.map(([k, s])=> `<option value="${k}" ${prep.sabor === k ? 'selected' : ''}>${escHtml(nombreSaborPrep(s))}</option>`).join('');
}
const etiquetaTamCorta = t => t === 'cheesecake' ? 'Cheesecake chico' : formatNombre(t);
const nombreSaborPrep = s => formatNombre(String(s || '').replace(/^cc_/, 'cheesecake_'));
function toggleTamPrep(t){
  const todos = [...document.querySelectorAll('#prep-tams button')].map(b=> b.getAttribute('onclick').match(/'(.+)'/)[1]);
  if(!prep.tams) prep.tams = new Set(todos);
  if(prep.tams.has(t)) prep.tams.delete(t); else prep.tams.add(t);
  if(prep.tams.size === todos.length) prep.tams = null;
  cargarPrep();
}

// Formato: gramos → kg si es mucho; piezas enteras
function prepCant(v, u){
  u = String(u || 'g').toLowerCase();
  if(u === 'pza' || u === 'pzas') return (Math.round(v * 10) / 10).toLocaleString('es-MX') + ' pza';
  if(u === 'ml' || u === 'l'){ const ml = u === 'l' ? v * 1000 : v; return ml >= 1000 ? (Math.round(ml / 100) / 10).toLocaleString('es-MX') + ' L' : Math.round(ml) + ' ml'; }
  const g = u === 'kg' ? v * 1000 : v;
  return g >= 1000 ? (Math.round(g / 100) / 10).toLocaleString('es-MX') + ' kg' : Math.round(g) + ' g';
}

function pintarPrep(lista, info){
  const cont = document.getElementById('prep-res');
  const total = lista.reduce((a, x)=> a + x.n, 0);
  if(!total){ cont.innerHTML = '<div class="hint">No hay pasteles con estos filtros.</div>'; return; }
  const add = (m, k, v)=> m[k] = (m[k] || 0) + v;
  const porSabor = {}, panes = {}, mezclas = {}, cubiertas = {}, deco = {}, coronas = {}, empaques = {}, otros = {}, crudos = {}, sinReceta = {};
  const unidadDe = {};
  // Expande una subreceta hasta insumos crudos (para la lista de compra) y junta las mezclas de pan
  function expandir(s, necesito){
    if(s.categoria === 'Mezcla') add(mezclas, s.nombre, necesito);
    const tandas = necesito / prepRinde(s);
    prepPartes(s.id).forEach(p=>{
      if(p.insumo_id){ const i = prepIns(p.insumo_id); if(i){ add(crudos, i.nombre, Number(p.cantidad) * tandas); unidadDe['c|' + i.nombre] = i.unidad; } }
      else { const s2 = prepSub(p.subreceta_id); if(s2) expandir(s2, Number(p.cantidad) * tandas); }
    });
  }
  const porBetun = {};   // familia → tam → sabor → { n, mitad }
  lista.forEach(x=>{
    const k = nombreSaborPrep(x.sabor);
    porSabor[k] = porSabor[k] || {}; add(porSabor[k], x.tam, x.n);
    const bets = betunesDe(x.sabor);
    if(!bets.length){ porBetun['Sin betún en catálogo'] = porBetun['Sin betún en catálogo'] || {}; const t = porBetun['Sin betún en catálogo'][x.tam] = porBetun['Sin betún en catálogo'][x.tam] || {}; t[k] = t[k] || { n: 0, mitad: false }; t[k].n += x.n; }
    bets.forEach(([fam, frac])=>{ porBetun[fam] = porBetun[fam] || {}; const t = porBetun[fam][x.tam] = porBetun[fam][x.tam] || {}; t[k] = t[k] || { n: 0, mitad: frac < 1 }; t[k].n += x.n; });
    const r = recetaDePastel(x.sabor, x.tam);
    if(!r || !prepPartes(r.id).length){ add(sinReceta, `${k} · ${prepEsCheese(x.tam) ? (x.tam === 'cheesecake_mini' ? 'mini' : 'chico') : etiquetaTamCorta(x.tam).toLowerCase()}`, x.n); return; }
    prepPartes(r.id).forEach(p=>{
      const cant = Number(p.cantidad) * x.n;
      if(p.insumo_id){
        const i = prepIns(p.insumo_id); if(!i) return;
        if(/^(caja|base)/i.test(i.nombre)) add(empaques, i.nombre, cant);
        else { add(otros, i.nombre, cant); unidadDe['o|' + i.nombre] = i.unidad; }
        add(crudos, i.nombre, cant); unidadDe['c|' + i.nombre] = i.unidad;
        return;
      }
      const s = prepSub(p.subreceta_id); if(!s) return;
      if(s.categoria === 'Pan') add(panes, s.nombre, cant);
      else if(s.categoria === 'Corona') add(coronas, s.nombre, cant);
      else if(s.categoria === 'Decoración'){ add(deco, s.nombre, cant); unidadDe['d|' + s.nombre] = s.unidad; }
      else { add(cubiertas, s.nombre, cant); unidadDe['b|' + s.nombre] = s.unidad; }
      expandir(s, cant);
    });
  });
  const orden = m=> Object.entries(m).sort((a, b)=> b[1] - a[1]);
  const filas = (m, pref, uDef)=> orden(m).map(([n, v])=> `<div class="prep-fila"><span>${escHtml(n)}</span><b>${prepCant(v, unidadDe[pref + '|' + n] || uDef)}</b></div>`).join('');
  const tarjeta = (titulo, cuerpo, nota)=> cuerpo ? `<div class="prep-card"><div class="prep-tit">${titulo}</div>${nota ? `<div class="hint" style="margin:0 0 6px;">${nota}</div>` : ''}${cuerpo}</div>` : '';
  const nPed = lista.filter(x=> x.fuente === 'pedido').reduce((a, x)=> a + x.n, 0), nVit = total - nPed;
  const rangoTxt = info.desde === info.hasta ? new Date(info.desde + 'T12:00:00').toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long' })
    : `${new Date(info.desde + 'T12:00:00').toLocaleDateString('es-MX', { day: 'numeric', month: 'short' })} al ${new Date(info.hasta + 'T12:00:00').toLocaleDateString('es-MX', { day: 'numeric', month: 'short' })}`;
  const totalPanes = Object.values(panes).reduce((a, b)=> a + b, 0);
  const kgCubiertas = Object.entries(cubiertas).reduce((a, [n, v])=> a + (unidadDe['b|' + n] === 'pza' ? 0 : v), 0);
  const cajasN = Object.entries(empaques).filter(([n])=> /^caja/i.test(n)).reduce((a, [, v])=> a + v, 0);
  const basesN = Object.entries(empaques).filter(([n])=> /^base/i.test(n)).reduce((a, [, v])=> a + v, 0);
  const sinN = Object.values(sinReceta).reduce((a, b)=> a + b, 0);

  // ---- Vista sencilla (lo primero que se ve): por betún, cuántos pasteles y cuánto preparar; panes; cajas ----
  const SUBRECETA_DE = { 'Merengue': /merengue/i, 'Brigadeiro de cajeta': /relleno de cajeta/i, 'Betún especial': /brigadeiro de philadelphia/i,
    'Betún de chocolate': /relleno de chocolate/i, 'Betún de philadelphia': /relleno de philadelphia/i, 'Curd de limón': /curd/i, 'Caramelo con coco y nuez': /betún de caramelo/i };
  const kgDe = fam => { const re = SUBRECETA_DE[fam]; if(!re) return 0; return Object.entries(cubiertas).filter(([n])=> re.test(n)).reduce((a, [, v])=> a + v, 0); };
  const plural = (n, t)=> n + ' ' + (n === 1 ? t : (/[aeiou]$/.test(t) ? t + 's' : t + 'es'));
  const tamTxt = t => ({ mini: 'mini', chico: 'chico', mediano: 'mediano', grande: 'grande', cheesecake: 'cheesecake chico', cheesecake_mini: 'cheesecake mini' }[t] || etiquetaTamCorta(t).toLowerCase());
  const filasBetun = Object.entries(porBetun).map(([fam, tamsB])=>{
    const porTam = Object.entries(tamsB).map(([t, sab])=> [t, Object.values(sab).reduce((a, v)=> a + v.n, 0)]);
    const tot = porTam.reduce((a, [, n])=> a + n, 0);
    const mit = Object.values(tamsB).reduce((a, t)=> a + Object.values(t).reduce((b, v)=> b + (v.mitad ? v.n : 0), 0), 0);
    const orden = PREP_TAMS.concat(porTam.map(x=> x[0]).filter(z=> !PREP_TAMS.includes(z)));
    const tamsLinea = porTam.sort((a, b)=> orden.indexOf(a[0]) - orden.indexOf(b[0])).map(([t, n])=> `${n} ${tamTxt(t)}`).join(' · ');
    const kg = kgDe(fam);
    const sabores = Object.entries(tamsB).sort((a, b)=> orden.indexOf(a[0]) - orden.indexOf(b[0])).map(([t, sab])=> `<div style="margin:4px 0;"><b>${escHtml(tamTxt(t))}:</b> ${Object.entries(sab).sort((a, b)=> b[1].n - a[1].n).map(([n, v])=> `${v.n} ${escHtml(n)}${v.mitad ? ' (mitad)' : ''}`).join(', ')}</div>`).join('');
    return { tot, html: `<details class="prep-big"><summary><div class="prep-big-izq"><div class="prep-big-nom">${escHtml(fam)}</div><div class="prep-big-sub">${tamsLinea}${mit ? ` · ${mit} a la mitad` : ''}</div></div>
      <div class="prep-big-der"><div class="prep-big-num">${tot}</div><div class="prep-big-sub">${tot === 1 ? 'pastel' : 'pasteles'}${kg ? '<br>' + prepCant(kg, 'g') : ''}</div></div></summary>
      <div class="prep-big-det">${sabores}</div></details>` };
  }).sort((a, b)=> b.tot - a.tot).map(x=> x.html).join('');
  const panesLinea = orden(panes).map(([n, v])=> `<div class="prep-fila prep-fila-g"><span>${escHtml((x=> x.charAt(0).toUpperCase() + x.slice(1))(n.replace(/^Pan de /, '')))}</span><b>${Math.round(v)}</b></div>`).join('');
  const cajasLinea = ['chica', 'mediana', 'grande'].map(m=>{ const c = Object.entries(empaques).filter(([n])=> new RegExp('^caja ' + m, 'i').test(n)).reduce((a, [, v])=> a + v, 0); return c ? `<div class="prep-fila prep-fila-g"><span>Cajas y bases ${m}s</span><b>${Math.round(c)}</b></div>` : ''; }).join('');
  cont.innerHTML = `
    <div class="prep-total">${escHtml(rangoTxt.charAt(0).toUpperCase() + rangoTxt.slice(1))}: <b>${plural(total, 'pastel')}</b>${nVit ? ` <span class="hint" style="margin:0;">(${nVit} de vitrina)</span>` : ''}</div>
    <div class="prep-sec">Betún <span class="hint" style="margin:0; font-weight:400;">(toca uno para ver los sabores)</span></div>
    ${filasBetun}
    ${panesLinea ? `<div class="prep-sec">Panes a hornear</div><div class="prep-card">${panesLinea}</div>` : ''}
    ${cajasLinea ? `<div class="prep-sec">Cajas y bases</div><div class="prep-card">${cajasLinea}</div>` : ''}
    ${sinN ? `<div class="hint" style="margin:10px 0 0;">${sinN} ${sinN === 1 ? 'pastel no tiene' : 'pasteles no tienen'} receta: no se cuentan en kilos, panes ni cajas (ver detalle).</div>` : ''}
    <details style="margin-top:18px;"><summary style="cursor:pointer; font-weight:700; font-size:16px;">Ver todo el detalle</summary><div style="margin-top:12px;">
    <div class="prep-resumen">
      <div><small>Pasteles</small><b>${total}</b><span>${nPed} de pedidos${nVit ? ' · ' + nVit + ' de vitrina' : ''}</span></div>
      <div><small>Panes</small><b>${Math.round(totalPanes)}</b><span>a hornear</span></div>
      <div><small>Betunes y rellenos</small><b>${prepCant(kgCubiertas, 'g')}</b><span>en total</span></div>
      <div><small>Cajas / bases</small><b>${Math.round(cajasN)} / ${Math.round(basesN)}</b><span>&nbsp;</span></div>
    </div>
    <div class="hint" style="margin:0 0 12px;">${escHtml(rangoTxt)}. ${info.diasVitrina ? `Vitrina: lo que pide el pronóstico (${info.diasVitrina} ${info.diasVitrina === 1 ? 'día' : 'días'}).` : ''}</div>
    ${sinN ? `<div class="prep-card prep-aviso"><div class="prep-tit">Sin receta: no se cuentan (${sinN})</div><div class="hint" style="margin:0 0 6px;">Agrega su receta en Finanzas → Recetas para que se sumen aquí.</div>${orden(sinReceta).map(([n, v])=> `<div class="prep-fila"><span>${escHtml(n)}</span><b>${v}</b></div>`).join('')}</div>` : ''}
    <div class="prep-tit" style="margin:4px 0 8px;">Pasteles por betún</div>
    <div class="hint" style="margin:0 0 8px;">Los "bi" (bi-cajeta, bi-chocolate, bi-especial…) llevan mitad de un betún y mitad de otro: salen en los dos, marcados "(mitad)".</div>
    <div class="prep-grid" style="margin-bottom:14px;">
      ${Object.entries(porBetun).map(([fam, tamsB])=>{
        const tot = Object.values(tamsB).reduce((a, t)=> a + Object.values(t).reduce((b, v)=> b + v.n, 0), 0);
        const mit = Object.values(tamsB).reduce((a, t)=> a + Object.values(t).reduce((b, v)=> b + (v.mitad ? v.n : 0), 0), 0);
        return { fam, tot, mit, html: `<div class="prep-card"><div class="prep-tit">${escHtml(fam)} · ${tot} ${tot === 1 ? 'pastel' : 'pasteles'}</div>${mit ? `<div class="hint" style="margin:0 0 6px;">${mit} de ellos llevan solo la mitad de este betún.</div>` : ''}`
          + PREP_TAMS.concat(Object.keys(tamsB).filter(z=> !PREP_TAMS.includes(z))).filter(z=> tamsB[z]).map(z=>{
              const t = tamsB[z], n = Object.values(t).reduce((a, v)=> a + v.n, 0);
              return `<div class="prep-fila" style="display:block;"><b style="text-align:left;">${n} ${escHtml(etiquetaTamCorta(z).toLowerCase())}</b><div style="font-size:13.5px; color:var(--cocoa-soft);">${Object.entries(t).sort((a, b)=> b[1].n - a[1].n).map(([sab, v])=> `${v.n} ${escHtml(sab)}${v.mitad ? ' (mitad)' : ''}`).join(' · ')}</div></div>`;
            }).join('') + '</div>' };
      }).sort((a, b)=> b.tot - a.tot).map(x=> x.html).join('')}
    </div>
    <div class="prep-grid">
      ${tarjeta('Pasteles por sabor', Object.entries(porSabor).sort((a, b)=> Object.values(b[1]).reduce((x, y)=> x + y, 0) - Object.values(a[1]).reduce((x, y)=> x + y, 0))
        .map(([s, t])=> `<div class="prep-fila"><span>${escHtml(s)}</span><b>${PREP_TAMS.concat(Object.keys(t).filter(z=> !PREP_TAMS.includes(z))).filter(z=> t[z]).map(z=> t[z] + ' ' + etiquetaTamCorta(z).toLowerCase()).join(' · ')}</b></div>`).join(''))}
      ${tarjeta('Panes a hornear', filas(panes, 'p', 'pza'))}
      ${tarjeta('Betunes, rellenos y merengue', filas(cubiertas, 'b', 'g'))}
      ${tarjeta('Mezcla de pan', filas(mezclas, 'm', 'g'), 'Masa que hay que preparar para esos panes.')}
      ${tarjeta('Coronas', filas(coronas, 'co', 'pza'))}
      ${tarjeta('Decoración', filas(deco, 'd', 'g') + filas(otros, 'o', 'g'))}
      ${tarjeta('Cajas y bases', filas(empaques, 'e', 'pza'))}
    </div>
    <details class="prep-card" style="margin-top:12px;"><summary class="prep-tit" style="cursor:pointer;">Insumos en total (lista de compra)</summary>
      <div class="hint" style="margin:6px 0;">Todo desglosado hasta los ingredientes, según las recetas.</div>
      ${filas(crudos, 'c', 'g')}</details></div></details>`;
}

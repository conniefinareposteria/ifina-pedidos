// Pronóstico de producción para "Por hacer" (cupcakes y pasteles del local).
// Se calcula solo, cada vez que se abre Por hacer, con las ventas del punto de venta y los cierres de los últimos 56 días,
// así que se va ajustando conforme se vende.
//
// Reglas de la dueña:
//  · Cupcakes: de cada sabor que se maneja, mínimo 3 en vitrina; los que más se venden, más (según lo que se vende ese día).
//  · Pasteles: siempre mínimo 4 chicos y 4 mini, con VARIEDAD real: se reparte por pan y relleno distintos
//    (marmoleado, white velvet y cajeta son casi lo mismo: vainilla + cajeta + merengue).
//  · Importa la RAPIDEZ: un sabor que se vende temprano pesa más que uno que se vende en la tarde.
//  · Se vende por lo que pasa en el local (white velvet se pide mucho por pedido porque lo decoran, eso no cuenta aquí).
//  · Un pastel chico para probar: un sabor que casi no se lleva (coco, caramelo, etc.), escogido por lo que más se pide en pedidos.
//  · El sábado se lleva para sábado y domingo. El domingo solo sugiere lo que falte (normalmente 2 o 3 pasteles). Los bollitos duran 2 a 3 días.
//  · Objetivo: tener un poquito más de lo que se vende (15%) para no quedarse en ceros, sin llevar de más (merma).
// Cómo se calcula (revisado dic 2026):
//  1. CUÁNTOS en total (cupcakes, dic 2026): el NIVEL de venta de los últimos días (ayer y antier pesan más; los sabores que
//     se acabaron cuentan como venta de más), × cómo es ese día de la semana × quincena (medido con los datos).
//     Así, si en temporada se empieza a vender todo, el pronóstico sube al día siguiente.
//  2. LO QUE YA HAY cuenta: lo que hay en vitrina se resta del total y cuenta para la variedad (no se repite un sabor que ya está).
//  3. HORA: si ya pasó parte del día, solo se pide lo que falta por vender de aquí al cierre (según a qué hora se vende ese día).
//  4. CUÁLES: por lo que más se vende de cada sabor (en días que sí había) y lo rápido que se va.
//  5. SIEMPRE: en mini y en chico siempre hay al menos uno de merengue y uno de betún especial (son los que más gustan).
//  6. APRENDE: producción marca qué se llevó de verdad (pronostico_registro). Si llevan más o menos de lo sugerido,
//     o cambian unos sabores por otros, el pronóstico se va ajustando (con tope, para no irse a los extremos).

const PRON_DIAS = 56;
const PRON_ABRE = 11, PRON_CIERRA = 18;     // horas de venta (de los datos: 95% de las ventas entre 11 y 18 h)
const PRON_ABUNDANCIA_CUP = 1.1;    // 10% más de lo que se espera vender ese día
const PRON_SOBRA_CUP = 2;           // al cerrar deben SOBRAR al menos 2 de cada sabor (variedad hasta el final; aguantan 2 días y se venden mañana)
const PRON_MIN_VITRINA_CUP = 4;     // mínimo por sabor al abrir (menos en domingo)
const PRON_Z_CUP = 0.85;   // reserva = 0.85 × lo que varía la venta del sabor (cubre como 80% de los días sin que se acabe)
const PRON_MIN_CUP = 3, PRON_MIN_PASTEL = 4, PRON_MIN_DOMINGO = 2;
// Siempre tiene que haber (en mini y en chico): se reconocen por el betún del catálogo
const PRON_SIEMPRE = [
  ['de merengue', f=> /^merengue/i.test(String(f.betun || ''))],
  ['de betún especial', f=> /especial/i.test(String(f.betun || ''))],
];

const pronClave = t => claveNombre(t);
function pronFecha(d){ return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
function pronDow(iso){ return new Date(iso + 'T12:00:00').getDay(); }   // 0 domingo … 6 sábado

// opc.hay: lo que hay ahora { pasteles: { mini: {sabor: n}, chico: {...} }, cupcakes: {sabor: n} }
// opc.ahora: Date para saber cuánto del día falta (si es hoy)
async function calcularPronostico(fechaObjetivo, opc = {}){
  const hayP = (tam, n) => Number((((opc.hay || {}).pasteles || {})[tam] || {})[n]) || 0;
  const hayC = n => Number(((opc.hay || {}).cupcakes || {})[n]) || 0;
  const hoy = new Date(fechaObjetivo + 'T12:00:00');
  const dow = hoy.getDay();
  if(dow === 1) return { sinProduccion: true };   // lunes cerrado
  const desde = new Date(hoy); desde.setDate(desde.getDate() - PRON_DIAS);
  const desdeISO = pronFecha(desde);
  const hace90 = new Date(hoy); hace90.setDate(hace90.getDate() - 90);
  const [ven, cie, ped, reg] = await Promise.all([
    traerTodas(()=> sb.from('ventas').select('fecha,created_at,items').gte('fecha', desdeISO).lt('fecha', fechaObjetivo)),
    sb.from('cierres_dia').select('fecha,pasteles,cupcakes').gte('fecha', desdeISO).lt('fecha', fechaObjetivo),
    traerTodas(()=> sb.from('pedidos').select('categoria,sabor,tamano_o_sabor,decorado').eq('categoria', 'pastel').gte('created_at', hace90.toISOString())),
    sb.from('pronostico_registro').select('fecha,sugerido,llevado').gte('fecha', desdeISO).lt('fecha', fechaObjetivo)
  ]);
  // Lo que de verdad se llevó contra lo sugerido (si la tabla no existe o no hay datos, no cambia nada)
  const todosReg = reg && !reg.error ? reg.data || [] : [];
  const registros = todosReg.filter(r=> ['mini', 'chico'].some(t=> Object.keys((r.sugerido || {})[t] || {}).length));
  const regCup = todosReg.filter(r=> Object.keys((r.sugerido || {}).cupcakes || {}).length);
  const sumaObj = o => Object.values(o || {}).reduce((a, x)=> a + (Number(x) || 0), 0);
  const aprende = { mini: { ajuste: 1, sabor: {} }, chico: { ajuste: 1, sabor: {} }, cupcakes: 1, dias: registros.length };
  if(regCup.length >= 3){
    const s0 = regCup.reduce((a, r)=> a + sumaObj(r.sugerido.cupcakes), 0), l0 = regCup.reduce((a, r)=> a + sumaObj((r.llevado || {}).cupcakes), 0);
    if(s0 > 0) aprende.cupcakes = Math.min(1.3, Math.max(0.8, l0 / s0));
  }
  if(registros.length >= 3) ['mini', 'chico'].forEach(t=>{
    let sug = 0, lle = 0; const ps = {}, pl = {};
    registros.forEach(r=>{ const s0 = (r.sugerido || {})[t] || {}, l0 = (r.llevado || {})[t] || {};
      sug += sumaObj(s0); lle += sumaObj(l0);
      Object.entries(s0).forEach(([n, q])=> ps[pronClave(n)] = (ps[pronClave(n)] || 0) + (Number(q) || 0));
      Object.entries(l0).forEach(([n, q])=> pl[pronClave(n)] = (pl[pronClave(n)] || 0) + (Number(q) || 0)); });
    if(sug > 0) aprende[t].ajuste = Math.min(1.4, Math.max(0.8, lle / sug));
    new Set([...Object.keys(ps), ...Object.keys(pl)]).forEach(k=> aprende[t].sabor[k] = Math.min(1.6, Math.max(0.5, ((pl[k] || 0) + 1) / ((ps[k] || 0) + 1))));
  });
  if(ven.error) throw ven.error; if(cie.error) throw cie.error;
  const ventas = ven.data || [], cierres = cie.data || [], pedidos = ped.data || [];
  const cierrePorFecha = {}; cierres.forEach(c=> cierrePorFecha[c.fecha] = c);
  const diasAbiertos = [...new Set(ventas.map(v=> v.fecha))].sort();
  if(diasAbiertos.length < 7) return { pocosDatos: true };

  // Ventas por día, sabor y tamaño (+ horas de venta para la rapidez)
  const vend = {};        // fecha -> 'cat|clave|tam' -> unidades
  const horas = {};       // 'cat|clave|tam' -> [horas]
  ventas.forEach(v=> (v.items || []).forEach(it=>{
    if(it.tipo !== 'local' || it.cortesia || it.merma || (it.cat !== 'cupcakes' && it.cat !== 'pasteles')) return;
    const k = it.cat + '|' + it.clave + '|' + (it.tam || '');
    const q = Number(it.cantidad) || 0;
    (vend[v.fecha] = vend[v.fecha] || {})[k] = (vend[v.fecha][k] || 0) + q;
    const t = v.created_at ? new Date(v.created_at) : null;
    const h = t && !isNaN(t) ? t.getHours() + t.getMinutes() / 60 : null;
    if(h != null) for(let i = 0; i < Math.min(q, 6); i++) (horas[k] = horas[k] || []).push(h);
  }));
  // ¿Había de ese producto ese día? (si no había, ese día no cuenta como "no se vendió")
  const habia = (fecha, cat, n, tam, k)=>{
    const c = cierrePorFecha[fecha];
    if(((vend[fecha] || {})[k] || 0) > 0) return true;
    if(!c) return true;                       // sin cierre: se cuenta
    const d = invDato(c, cat, n, tam);
    return (Number(d.exis) || 0) + (Number(d.in) || 0) > 0;
  };
  // Cupcakes que se acabaron ese día: se vendió todo lo que había, la gente quería más → ese día cuenta 30% más
  const agotado = (fecha, cat, n, tam)=>{
    if(cat !== 'cupcakes') return false;
    const c = cierrePorFecha[fecha]; if(!c) return false;
    const d = invDato(c, cat, n, tam);
    return d.cierre !== '' && d.cierre != null && Number(d.cierre) === 0 && (Number(d.exis) || 0) + (Number(d.in) || 0) > 0;
  };
  const vendAj = (f, k)=>{ const q = (vend[f] || {})[k] || 0; if(!q) return 0; const [cat, n, tam] = k.split('|'); return agotado(f, cat, n, tam) ? q * 1.3 : q; };
  // Promedio por día de la semana (las semanas recientes pesan más); si casi no hay datos de ese día, se usa el promedio general ajustado
  const totalPorDow = {}, diasPorDow = {};
  diasAbiertos.forEach(f=>{ const w = pronDow(f); diasPorDow[w] = (diasPorDow[w] || 0) + 1;
    totalPorDow[w] = (totalPorDow[w] || 0) + Object.values(vend[f] || {}).reduce((a, x)=> a + x, 0); });
  const promGeneral = diasAbiertos.reduce((a, f)=> a + Object.values(vend[f] || {}).reduce((b, x)=> b + x, 0), 0) / diasAbiertos.length || 1;
  const factorDow = w => diasPorDow[w] ? (totalPorDow[w] / diasPorDow[w]) / promGeneral : 1;
  function tasa(cat, n, tam, w){
    const k = cat + '|' + n + '|' + (tam || '');
    let s = 0, p = 0, sg = 0, pg = 0;
    diasAbiertos.forEach(f=>{
      if(!habia(f, cat, n, tam, k)) return;
      const semanas = Math.floor((hoy - new Date(f + 'T12:00:00')) / (7 * 864e5));
      const peso = 1 / (1 + semanas * 0.15), q = vendAj(f, k);
      sg += q * peso; pg += peso;
      if(pronDow(f) === w){ s += q * peso; p += peso; }
    });
    if(p >= 2) return s / p;
    return pg ? (sg / pg) * factorDow(w) : 0;
  }
  const rapidez = k => { const l = horas[k] || []; if(l.length < 2) return 0.5;
    return l.reduce((a, h)=> a + Math.min(1, Math.max(0, (PRON_CIERRA - h) / (PRON_CIERRA - PRON_ABRE))), 0) / l.length; };
  const horaProm = k => { const l = horas[k] || []; return l.length ? l.reduce((a, b)=> a + b, 0) / l.length : null; };
  // Total vendido de una categoría y tamaño en ese día de la semana (promedio, las semanas recientes pesan más)
  function totalDia(cat, tam, w){
    let s = 0, p = 0;
    diasAbiertos.forEach(f=>{
      if(pronDow(f) !== w) return;
      const semanas = Math.floor((hoy - new Date(f + 'T12:00:00')) / (7 * 864e5)), peso = 1 / (1 + semanas * 0.15);
      const q = Object.keys(vend[f] || {}).reduce((a, k)=> a + (k.startsWith(cat + '|') && k.endsWith('|' + tam) ? vendAj(f, k) : 0), 0);
      s += q * peso; p += peso;
    });
    return p ? s / p : 0;
  }
  // Tendencia: las últimas 2 semanas contra las 8 (ej. en diciembre se vende más). Se limita a ±30%.
  const totalDe = f => Object.values(vend[f] || {}).reduce((a, x)=> a + x, 0);
  const recientes = diasAbiertos.filter(f=> (hoy - new Date(f + 'T12:00:00')) <= 14 * 864e5);
  const tendencia = recientes.length >= 5 && promGeneral > 0
    ? Math.min(1.3, Math.max(0.7, (recientes.reduce((a, f)=> a + totalDe(f), 0) / recientes.length) / promGeneral)) : 1;
  // Qué parte del día falta por vender (si se abre a media tarde, ya no se pide lo de todo el día)
  function fraccionQueFalta(cat){
    const ahora = opc.ahora;
    if(!ahora || pronFecha(ahora) !== fechaObjetivo) return 1;
    const h = ahora.getHours() + ahora.getMinutes() / 60;
    if(h <= PRON_ABRE) return 1;
    if(h >= PRON_CIERRA) return 0;
    const l = []; Object.entries(horas).forEach(([k, hs])=>{ if(k.startsWith(cat + '|')) l.push(...hs); });
    if(l.length < 20) return (PRON_CIERRA - h) / (PRON_CIERRA - PRON_ABRE);
    return l.filter(x=> x >= h).length / l.length;
  }
  const dias = dow === 6 ? [6, 0] : [dow];    // sábado cubre el domingo; el domingo, lo que falte con lo que sobró del sábado
  const demanda = (cat, n, tam) => dias.reduce((a, w)=> a + tasa(cat, n, tam, w), 0);

  // ---------- Cupcakes ----------
  const hace28 = new Date(hoy); hace28.setDate(hace28.getDate() - 28);
  const activosCup = CUPCAKE_SABORES.filter(n=> diasAbiertos.some(f=> new Date(f + 'T12:00:00') >= hace28 && ((vend[f] || {})['cupcakes|' + n + '|'] || 0) > 0));
  const cupcakes = {}, cupDetalle = {};
  // Total real del día (todos los sabores) y reparto por sabor según lo que vende cada uno
  const fracCup = fraccionQueFalta('cupcakes');
  // ---- CUÁNTOS cupcakes: modelo por nivel reciente ----
  // 1) Cada día vendido (los sabores que se acabaron cuentan 30% más) se "normaliza" quitándole el efecto del día de la
  //    semana y de la quincena. Eso deja el NIVEL de venta del local ese día.
  // 2) El nivel de AHORA es el promedio de los últimos días abiertos, con mucho más peso a ayer y antier
  //    (si esta semana se está vendiendo todo, el pronóstico sube de inmediato; si baja, también).
  // 3) Pronóstico = nivel de ahora × cómo es ese día de la semana × si es quincena.
  const cupDe = f => Object.keys(vend[f] || {}).reduce((a, k)=> a + (k.startsWith('cupcakes|') ? vendAj(f, k) : 0), 0);
  const pesoSem = f => 1 / (1 + Math.floor((hoy - new Date(f + 'T12:00:00')) / (7 * 864e5)) * 0.15);
  const esQuincena = iso => { const d = Number(iso.slice(8, 10)); return (d >= 14 && d <= 17) || d >= 29 || d <= 2; };
  const diasCup = diasAbiertos.filter(f=> cupDe(f) > 0);
  const promCupG = diasCup.reduce((a, f)=> a + cupDe(f) * pesoSem(f), 0) / (diasCup.reduce((a, f)=> a + pesoSem(f), 0) || 1) || 1;
  // Cómo es cada día de la semana contra el promedio. Martes, miércoles y jueves se miden juntos ("entre semana"):
  // con pocas semanas de datos, la diferencia entre ellos es ruido. Viernes, sábado y domingo, cada uno aparte.
  // (si hay pocos datos, se acerca a 1)
  const grupoDow = w => (w >= 2 && w <= 4) ? [2, 3, 4] : [w];
  const idxDow = {};
  for(let w = 0; w < 7; w++){
    const g = grupoDow(w);
    const l = diasCup.filter(f=> g.includes(pronDow(f)));
    if(!l.length){ idxDow[w] = 1; continue; }
    const r = (l.reduce((a, f)=> a + cupDe(f) * pesoSem(f), 0) / l.reduce((a, f)=> a + pesoSem(f), 0)) / promCupG;
    const conf = Math.min(1, l.length / (4 * g.length));
    idxDow[w] = 1 + (r - 1) * conf;
  }
  // Quincena (14 al 17 y 29 al 2): se mide con los datos, ya sin el efecto del día de la semana; con tope
  const sinDow = f => cupDe(f) / (idxDow[pronDow(f)] || 1);
  const qs = diasCup.filter(esQuincena), nqs = diasCup.filter(f=> !esQuincena(f));
  let fQuin = 1;
  if(qs.length >= 3 && nqs.length >= 3){
    const r = (qs.reduce((a, f)=> a + sinDow(f), 0) / qs.length) / (nqs.reduce((a, f)=> a + sinDow(f), 0) / nqs.length);
    fQuin = Math.min(1.25, Math.max(0.9, 1 + (r - 1) * Math.min(1, qs.length / 8)));
  }
  const nivelDe = f => sinDow(f) / (esQuincena(f) ? fQuin : 1);
  // Nivel de ahora: últimos 7 días abiertos; ayer pesa 1, antier 0.6, luego 0.36…
  // Un día muy fuera de lo normal (ej. alguien se lleva 24 de golpe) cuenta como máximo 1.4 × la mediana de esos días
  const ult = diasCup.slice().sort().slice(-7).reverse();
  const nivs = ult.map(nivelDe), med = nivs.slice().sort((a, b)=> a - b)[Math.floor(nivs.length / 2)] || 0;
  let sN = 0, pN = 0; ult.forEach((f, i)=>{ const w = Math.pow(0.6, i); sN += Math.min(nivs[i], med * 1.4 || nivs[i]) * w; pN += w; });
  const nivelProm = diasCup.reduce((a, f)=> a + nivelDe(f) * pesoSem(f), 0) / (diasCup.reduce((a, f)=> a + pesoSem(f), 0) || 1);
  const nivelAhora = pN ? sN / pN : nivelProm;
  const tendCup = nivelProm > 0 ? nivelAhora / nivelProm : 1;    // solo para mostrar ("esta semana se vende X% más")
  // Fechas que cubre (el sábado también cubre el domingo)
  const fechasCubre = dias.map((w, i)=>{ const d = new Date(hoy); d.setDate(d.getDate() + i); return pronFecha(d); });
  const totalCup = fechasCubre.reduce((a, f)=> a + nivelAhora * (idxDow[pronDow(f)] || 1) * (esQuincena(f) ? fQuin : 1), 0)
    * fracCup * aprende.cupcakes;
  // Cuánto varía la venta diaria de un sabor (desviación, últimas 4 semanas, solo días que había)
  function variacionCup(n){
    const k = 'cupcakes|' + n + '|';
    const xs = diasAbiertos.filter(f=> (hoy - new Date(f + 'T12:00:00')) <= 28 * 864e5 && habia(f, 'cupcakes', n, '', k)).map(f=> vendAj(f, k));
    if(xs.length < 4) return 0;
    const m = xs.reduce((a, x)=> a + x, 0) / xs.length;
    return Math.sqrt(xs.reduce((a, x)=> a + (x - m) * (x - m), 0) / (xs.length - 1));   // de un día (aunque el sábado cubra el domingo)
  }
  const dCup = {}; activosCup.forEach(n=> dCup[n] = demanda('cupcakes', n, ''));
  const sumaCup = Object.values(dCup).reduce((a, x)=> a + x, 0) || 1;
  const escala = totalCup / sumaCup;     // el reparto por sabor se ajusta al total del modelo (sube o baja)
  const minCup = fracCup >= 0.5 ? PRON_MIN_CUP : (fracCup > 0 ? 1 : 0);
  const minimos = {};
  activosCup.forEach(n=>{
    const d = dCup[n] * escala;
    // Reserva con datos: según cuánto VARÍA la venta de ese sabor de un día a otro (si varía mucho, se lleva más para no
    // quedarse sin él; si es parejo, casi nada extra). Así el último cliente todavía encuentra variedad.
    const res = Math.round(PRON_Z_CUP * variacionCup(n) * Math.max(1, escala) * fracCup);
    cupDetalle[n + '|reserva'] = res;
    // Vitrina abundante: los cupcakes aguantan 2 días, lo que sobra se vende mañana. Solo el domingo (mañana se cierra) se lleva justo.
    // La holgura es solo para el día de hoy; lo del domingo (cuando el sábado lo cubre) va justo
    const holgura = dow === 0 ? 1.1 : PRON_ABUNDANCIA_CUP;
    const dHoy = dias.length > 1 ? Math.min(d, tasa('cupcakes', n, '', dias[0]) * escala) : d;
    // Lo que debe sobrar al cierre (no el domingo: el lunes se cierra y el martes ya no sirven)
    const sobra = dow === 0 ? 0 : PRON_SOBRA_CUP;
    minimos[n] = dow === 0 ? minCup : Math.max(minCup, PRON_MIN_VITRINA_CUP * (fracCup >= 0.5 ? 1 : 0.5));
    cupcakes[n] = fracCup > 0 ? Math.max(minimos[n], Math.round(dHoy * holgura + (d - dHoy) + (dow === 0 ? res : sobra + 0.2 * res))) : 0;   // lo que debe sobrar + parte de la reserva (los que más varían, un poco más)
    cupDetalle[n] = d;
  });
  // Tope solo para no irse a lo absurdo: lo que se espera vender + 50% + lo que debe sobrar (el domingo, más justo: 10%)
  const tope = Math.ceil(totalCup * (dow === 0 ? 1.1 : 1.5) + (dow === 0 ? 0 : PRON_SOBRA_CUP * activosCup.length));
  const sumaC = activosCup.reduce((a, n)=> a + (cupcakes[n] || 0), 0);
  const sumaMin = activosCup.reduce((a, n)=> a + Math.min(cupcakes[n] || 0, minimos[n] || 0), 0);
  if(sumaC > tope && sumaC > sumaMin){
    const f = Math.max(0, (tope - sumaMin) / (sumaC - sumaMin));
    activosCup.forEach(n=>{ const mn = Math.min(cupcakes[n] || 0, minimos[n] || 0); cupcakes[n] = mn + Math.round(((cupcakes[n] || 0) - mn) * f); });
  }

  // ---------- Pasteles ----------
  const sabores = PASTEL_SABORES.filter(n=> !/cheesecake/i.test(n));
  const fichaDe = n => (saboresPastelesData || []).find(s=> pronClave(s.nombre) === pronClave(n)) || {};
  const pan = n => pronClave(fichaDe(n).pan) || pronClave(n);
  const familia = n => pan(n) + '|' + (pronClave(fichaDe(n).relleno) || '');
  // Sabor para probar: casi no se ha llevado al local en 3 semanas; gana el que más se pide en pedidos
  const hace21 = new Date(hoy); hace21.setDate(hace21.getDate() - 21);
  const llevado = n => cierres.some(c=> new Date(c.fecha + 'T12:00:00') >= hace21 && ['mini', 'chico'].some(t=> (Number(invDato(c, 'pasteles', n, t).in) || 0) > 0));
  const pedidosDe = n => pedidos.filter(p=> pronClave(p.sabor) === pronClave(n)).length;
  const candidatos = sabores.filter(n=> !llevado(n)).sort((a, b)=> pedidosDe(b) - pedidosDe(a)).slice(0, 5);
  const diaDelAnio = Math.floor((hoy - new Date(hoy.getFullYear(), 0, 0)) / 864e5);
  const probar = candidatos.length ? candidatos[diaDelAnio % candidatos.length] : null;

  const pasteles = { mini: {}, chico: {} }, pastelInfo = { mini: [], chico: [] }, pastelMeta = {};
  ['mini', 'chico'].forEach(tam=>{
    const filas = sabores.map(n=>{
      const k = 'pasteles|' + n + '|' + tam, d = demanda('pasteles', n, tam);
      const ap = aprende[tam].sabor[pronClave(n)] || 1;
      return { n, d, rap: rapidez(k), hora: horaProm(k), score: d * (0.6 + 0.8 * rapidez(k)) * ap };
    });
    // Cuántos en total: lo que de verdad se vende ese día de la semana (todos los sabores juntos), no la suma de cada sabor
    // (sumar sabor por sabor infla el número). Domingo: el sábado ya llevó para el fin de semana, aquí solo 2 o 3.
    const frac = fraccionQueFalta('pasteles');
    const total = dias.reduce((a, w)=> a + totalDia('pasteles', tam, w), 0) * tendencia * frac;
    const minimo = Math.ceil((dow === 0 ? PRON_MIN_DOMINGO : PRON_MIN_PASTEL) * Math.min(1, frac * 1.5));
    const meta = frac > 0 ? Math.max(minimo, Math.ceil(total * 1.15)) : 0;
    // Lo que ya hay cuenta: se resta del total y ya cuenta para la variedad
    const asignado = {};
    sabores.forEach(n=>{ const h = hayP(tam, n); if(h > 0) asignado[n] = h; });
    const yaHay = Object.values(asignado).reduce((a, x)=> a + x, 0);
    let lugares = frac > 0 ? Math.round(Math.max(0, meta - yaHay) * aprende[tam].ajuste) : 0;
    const conProbar = tam === 'chico' && probar && lugares >= 2 && !asignado[probar] && frac >= 0.8;
    if(conProbar){ asignado[probar] = 1; lugares--; }
    const orden = filas.filter(f=> f.score > 0 && f.n !== (conProbar ? probar : '')).sort((a, b)=> b.score - a.score);
    // 0) Siempre uno de merengue y uno de betún especial (los que más le gustan a la gente)
    if(frac > 0) PRON_SIEMPRE.forEach(([, es])=>{
      if(Object.keys(asignado).some(n=> es(fichaDe(n)))) return;
      const del = sabores.filter(n=> es(fichaDe(n)));
      if(!del.length) return;
      const mejor = del.slice().sort((a, b)=> ((filas.find(f=> f.n === b) || {}).score || 0) - ((filas.find(f=> f.n === a) || {}).score || 0))[0];
      asignado[mejor] = 1;
      if(lugares > 0) lugares--;
    });
    // 1) Variedad: primero un pan distinto, luego pan+relleno distinto (lo que ya está en vitrina cuenta)
    const presentes = Object.keys(asignado);
    const panes = new Set(presentes.map(pan)), familias = new Set(presentes.map(familia));
    for(const f of orden){ if(lugares <= 0) break; if(asignado[f.n] || panes.has(pan(f.n))) continue; panes.add(pan(f.n)); familias.add(familia(f.n)); asignado[f.n] = 1; lugares--; }
    for(const f of orden){ if(lugares <= 0) break; if(asignado[f.n] || familias.has(familia(f.n))) continue; familias.add(familia(f.n)); asignado[f.n] = 1; lugares--; }
    // 2) Lo que sobra: al que más se vende (y más rápido), repartido
    while(lugares > 0 && orden.length){
      const mejor = orden.reduce((m, f)=> (f.score / ((asignado[f.n] || 0) + 1)) > (m.score / ((asignado[m.n] || 0) + 1)) ? f : m, orden[0]);
      asignado[mejor.n] = (asignado[mejor.n] || 0) + 1; lugares--;
    }
    // Sin historial suficiente: los más vendidos en general
    if(!orden.length && lugares > 0) sabores.slice(0, lugares).forEach(n=> asignado[n] = (asignado[n] || 0) + 1);
    pasteles[tam] = asignado;      // "debe haber" por sabor (incluye lo que ya hay)
    pastelMeta[tam] = { meta, yaHay, total };
    pastelInfo[tam] = filas.filter(f=> f.d > 0).sort((a, b)=> b.score - a.score);
  });
  return { cupcakes, cupDetalle, tendCup, pasteles, pastelInfo, pastelMeta, probar, cubreDomingo: dow === 6, semanas: Math.round(diasAbiertos.length / 6),
    tendencia, fraccion: fraccionQueFalta('pasteles'), totalCup: Math.round(totalCup), aprende };
}

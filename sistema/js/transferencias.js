const TR_MAX_FOTOS = 10;   // fotos por comprobante (cuando no cabe en una captura)
// Comprobante de transferencia: cuando el pago es por transferencia hay que subir la foto o PDF del comprobante.
// La función de Supabase "validar-transferencia" lo lee con IA y le pregunta a Banxico si de verdad llegó (sql/041).
// Uso: const c = crearComprobante('id-del-contenedor', ()=> montoEsperado, opciones);  c.mostrar(true/false);
//   opciones.estricto (caja): solo transferencias de HOY, que Banxico ya confirme y por el monto EXACTO; sin excepciones.
//   opciones.campoMonto: id del campo donde se escribe el monto — si no coincide con el comprobante NO se deja guardar
//     (botón "Poner $X" para corregirlo, o "El monto es distinto a propósito").
//   opciones.fechaMinima: ()=> 'AAAA-MM-DD' — si la transferencia es de antes (ej. de antes de capturar el pedido), se avisa.
//   opciones.liga: ()=> [{descripcion, precio}] — agrega "Mandar liga al cliente": el cliente paga y sube su comprobante
//     desde su celular (pago.html) y aquí se ve "Sí llegó" solo, sin recargar (sql/045, tipo 'venta').
//   opciones.alCerrarConFoto: ()=> guardar — el botón de la foto sin confirmar guarda de una vez (sin un segundo paso).
//      antes de guardar: const r = await c.revisarAntesDeGuardar(); if(!r) return;   después: c.vincular({ pedido_id | folio | venta_id })

const TR_TEXTO = {
  liquidada:     { icono:'✓', titulo:'Sí llegó', clase:'ok' },
  no_encontrada: { icono:'!', titulo:'Banxico todavía no la encuentra', clase:'aviso' },
  manual:        { icono:'!', titulo:'No se pudo confirmar todavía', clase:'aviso' },
  otra_cuenta:   { icono:'✕', titulo:'No es a la cuenta del negocio', clase:'mal' },
};

function crearComprobante(contId, montoEsperado, opc = {}){
  const cont = document.getElementById(contId);
  const c = { registro:null, leyendo:false, archivos:[], montoAProposito:false, conFoto:false };
  const campo = opc.campoMonto ? document.getElementById(opc.campoMonto) : null;
  if(campo) campo.addEventListener('input', ()=>{ if(c.registro) pintar(); });
  cont.className = 'tr-box';
  cont.innerHTML = `<div class="tr-tit">Comprobante de la transferencia <span>(obligatorio)</span></div>
    ${opc.liga ? '<button type="button" class="tr-liga-btn">Mandar liga al cliente (WhatsApp)</button><div class="tr-liga"></div><div class="tr-o">o sube tú el comprobante:</div>' : ''}
    <label class="tr-subir"><input type="file" accept="image/*,application/pdf" multiple><span>Subir foto o PDF del comprobante</span></label>
    <div class="tr-res"></div>`;
  const input = cont.querySelector('input'), res = cont.querySelector('.tr-res'), etiqueta = cont.querySelector('.tr-subir span');

  function pintar(){
    const r = c.registro;
    etiqueta.textContent = c.leyendo ? 'Revisando… (toca para subir otra vez)' : (r ? (agregaAlMismo() ? 'Agregar otra foto a este comprobante' : 'Cambiar comprobante') : 'Subir foto o PDF del comprobante');
    cont.querySelector('.tr-subir').classList.toggle('ocupado', c.leyendo);
    if(c.leyendo){ res.innerHTML = '<div class="tr-card">Leyendo el comprobante y consultando a Banxico…</div>'; return; }
    if(!r){ res.innerHTML = ''; return; }
    if(r.error){ res.innerHTML = `<div class="tr-card mal"><b>✕ No se pudo revisar</b><div>${escHtml(r.error)}</div></div>`; return; }
    const faltan = Array.isArray(r.faltan) && r.faltan.length ? r.faltan : null;
    const t = r.duplicada ? { icono:'✕', titulo:'Comprobante repetido', clase:'mal' }
      : faltan ? { icono:'!', titulo:'En el comprobante no se ve: ' + faltan.join(', '), clase:'aviso' }
      : /^Es del mismo banco/.test(r.detalle || '') ? { icono:'!', titulo:'Mismo banco: Banxico no la registra', clase:'aviso' }
      : /Banxico la registra el/.test(r.detalle || '') ? { icono:'!', titulo:'Se confirma el siguiente día hábil', clase:'aviso' }
      : (TR_TEXTO[r.estado] || TR_TEXTO.manual);
    const esperado = Number(montoEsperado ? montoEsperado() : 0) || 0;
    const difMonto = r.monto && esperado && Math.abs(Number(r.monto) - esperado) > 0.009;
    const datos = [r.monto ? fmtDinero(r.monto) : '', r.ordenante ? 'de ' + r.ordenante : '', r.banco_emisor_nombre ? '(' + r.banco_emisor_nombre + ')' : ''].filter(Boolean).join(' ');
    res.innerHTML = `<div class="tr-card ${t.clase}">
      <b>${t.icono} ${t.titulo}</b>${datos ? `<div>${escHtml(datos)}</div>` : ''}
      <div class="hint" style="margin:4px 0 0;">${escHtml(r.detalle || '')}${r.clave_rastreo && !String(r.detalle || '').includes(r.clave_rastreo) ? ' · Clave: ' + escHtml(r.clave_rastreo) : ''}</div>
      ${difMonto && !c.montoAProposito ? `<div class="tr-monto-mal"><b>El monto no coincide</b><div>El comprobante es por <b>${fmtDinero(r.monto)}</b> y escribiste <b>${fmtDinero(esperado)}</b>. ${opc.estricto ? 'Tienen que ser iguales.' : 'Así no se puede guardar.'}</div>
        ${campo ? `<button type="button" class="primary tr-poner">Poner ${fmtDinero(r.monto)}</button>` : ''}
        ${campo && !opc.estricto ? '<button type="button" class="tr-aproposito">El monto es distinto a propósito</button>' : ''}</div>` : ''}
      ${difMonto && c.montoAProposito ? `<div class="tr-dif">Se va a registrar ${fmtDinero(esperado)} aunque el comprobante es por ${fmtDinero(r.monto)}.</div>` : ''}
      ${avisoFecha(r) ? `<div class="tr-dif">${escHtml(avisoFecha(r))}</div>` : ''}
      ${r.estado === 'no_encontrada' && !r.duplicada ? '<button type="button" class="btn-secundario tr-re">Volver a revisar</button>' : ''}
      ${porConfirmar(r) ? (c.conFoto
        ? '<div class="tr-dif"><b>Operación cerrada con la foto.</b> Ya puedes guardar: queda con comprobante pero sin confirmar, en "Pendientes por verificar". <a href="#" class="link-accion tr-confoto-no" style="margin:0;">Deshacer</a></div>'
        : `<button type="button" class="primary tr-confoto">${opc.alCerrarConFoto ? 'Guardar pendiente por confirmar' : 'Cerrar operación con la foto'}</button><div class="hint" style="margin:4px 0 0;">${opc.alCerrarConFoto ? 'Guarda de una vez la foto y los datos. Queda en "Pendientes por verificar" hasta que confirmes que llegó.' : 'Guarda el pago con esta foto como comprobante, aunque no esté confirmado.'}</div>`) : ''}
      ${porConfirmar(r) ? (rolActual === 'director'
        ? '<button type="button" class="primary tr-mano">Ya llegó (lo vi en la app del banco)</button><div class="hint tr-mano-msg" style="margin:4px 0 0;"></div><button type="button" class="btn-secundario tr-datos">Ver foto y datos (corregir)</button><div class="tr-datos-box"></div>'
        : '<div class="hint" style="margin:6px 0 0;">Al guardar queda en "Pendientes por verificar" y la directora confirma que llegó.</div>') : ''}
      ${(faltan || r.estado === 'no_encontrada') && c.archivos.length && c.archivos.length < TR_MAX_FOTOS ? '<label class="tr-subir tr-otra" style="margin-top:8px;"><input type="file" accept="image/*,application/pdf" multiple><span>Agregar otra foto del mismo comprobante</span></label>' : ''}
    </div>`;
    const poner = res.querySelector('.tr-poner');
    if(poner) poner.onclick = ()=>{ campo.value = String(Number(r.monto)); campo.dispatchEvent(new Event('input', { bubbles:true })); campo.dispatchEvent(new Event('change', { bubbles:true })); pintar(); };
    const apro = res.querySelector('.tr-aproposito');
    if(apro) apro.onclick = ()=>{ if(confirm(`¿Seguro? Se registrará ${fmtDinero(esperado)} y el comprobante es por ${fmtDinero(r.monto)}.`)){ c.montoAProposito = true; pintar(); } };
    const cf = res.querySelector('.tr-confoto');
    if(cf) cf.onclick = ()=>{ if(opc.alCerrarConFoto) return opc.alCerrarConFoto(); c.conFoto = true; pintar(); if(opc.alCambiar) opc.alCambiar(); };
    const cfNo = res.querySelector('.tr-confoto-no');
    if(cfNo) cfNo.onclick = e=>{ e.preventDefault(); c.conFoto = false; pintar(); };
    const mano = res.querySelector('.tr-mano');
    if(mano) mano.onclick = async ()=>{
      if(!confirm('¿Ya revisaste en la app del banco que este dinero llegó y está disponible?\nQuedará como confirmada.')) return;
      mano.disabled = true;
      const { error } = await sb.rpc('transferencia_confirmar_mano', { p_id: r.id });
      if(error){ mano.disabled = false; res.querySelector('.tr-mano-msg').textContent = 'No se pudo: ' + error.message; return; }
      c.registro = { ...r, estado: 'liquidada', faltan: null, detalle: 'Confirmada a mano (revisada en la app del banco).' };
      pintar();
      if(opc.alTerminar) try{ opc.alTerminar(c.registro); }catch(_){}
    };
    const datosBtn = res.querySelector('.tr-datos');
    if(datosBtn) datosBtn.onclick = ()=>{
      const box = res.querySelector('.tr-datos-box');
      if(box.dataset.abierto){ box.innerHTML = ''; delete box.dataset.abierto; return; }
      box.dataset.abierto = '1';
      panelDatosTransfer(box, r, nuevo=>{
        if(nuevo.estado === 'liquidada' || nuevo.estado === 'repetida'){ c.registro = { ...nuevo, faltan: null, duplicada: nuevo.estado === 'repetida' }; setTimeout(pintar, 1200);
          if(opc.alTerminar) try{ opc.alTerminar(c.registro); }catch(_){} }
      });
    };
    const re = res.querySelector('.tr-re');
    if(re) re.onclick = ()=> llamar({ accion:'reintentar', id: r.id });
    const otra = res.querySelector('.tr-otra input');
    if(otra) otra.addEventListener('change', async ()=>{
      const fs = Array.from(otra.files || []); if(!fs.length) return;
      try{ enviar(c.archivos.concat(await Promise.all(fs.map(archivoABase64)))); }catch(e){ c.registro = { error: String(e.message || e) }; pintar(); }
    });
  }

  // Se guardó pero el sistema no la pudo confirmar (mismo banco, fin de semana, faltan datos, Banxico no la encuentra): se puede confirmar a mano
  function porConfirmar(r){ return !!(r && r.id && !r.duplicada && (r.estado === 'manual' || r.estado === 'no_encontrada')); }

  // La fecha de la transferencia: en caja tiene que ser de hoy; en pedidos, no de antes de capturarlo
  function avisoFecha(r){
    if(!r || !r.fecha || r.duplicada) return '';
    const f = new Date(r.fecha + 'T12:00:00').toLocaleDateString('es-MX', { day:'numeric', month:'long' });
    const min = opc.fechaMinima ? opc.fechaMinima() : '';
    // Caja: de hoy; si se está cobrando un pedido, desde el día en que se capturó
    if(opc.estricto && r.fecha < (min || fechaHoyStr())) return min && min < fechaHoyStr()
      ? `Ojo: la transferencia es del ${f}, de antes de que se capturara el pedido. No se puede usar.`
      : `Ojo: la transferencia es del ${f}, no de hoy. En caja solo se aceptan transferencias de hoy.`;
    if(min && r.fecha < min) return `Ojo: la transferencia es del ${f}, de antes de que se capturara el pedido. Puede ser un comprobante viejo.`;
    return '';
  }
  // Si la revisión se queda colgada (ej. el celular cambió a WhatsApp a medio envío), a los 90 s se suelta el botón
  let nLlamada = 0;
  async function llamar(body){
    const mia = ++nLlamada;
    c.leyendo = true; pintar();
    try{
      const colgada = new Promise((_, no)=> setTimeout(()=> no(new Error('La revisión tardó demasiado. Vuelve a subir la foto.')), 90000));
      const { data, error } = await Promise.race([sb.functions.invoke('bright-task', { body }), colgada]);
      if(mia !== nLlamada) return;   // ya se subió otra foto después: esta respuesta ya no cuenta
      if(error){
        let m = error.message || 'Error';
        try{ const j = await error.context.json(); if(j && j.error) m = j.error; }catch(_){}
        c.registro = { error: m };
      } else c.registro = data && data.error ? { error: data.error } : data;
    }catch(e){ if(mia !== nLlamada) return; c.registro = { error: String(e.message || e) }; }
    c.leyendo = false; pintar();
    if(opc.alTerminar) try{ opc.alTerminar(c.registro); }catch(_){}
  }

  // Manda hasta 10 fotos del mismo comprobante
  function enviar(lista){
    c.montoAProposito = false; c.conFoto = false;
    c.archivos = lista.slice(0, TR_MAX_FOTOS);
    return llamar({ accion:'validar', archivos: c.archivos.map(a=>({ archivo: a.base64, tipo: a.tipo })), monto_esperado: Number(montoEsperado ? montoEsperado() : 0) || 0 });
  }
  // Si ya hay un comprobante pendiente, las fotos nuevas se AGREGAN a ese mismo (se vuelve a leer con todas, sin perder lo que ya se leyó)
  function agregaAlMismo(){ const r = c.registro; return !!(r && r.id && !r.duplicada && r.estado !== 'liquidada' && r.estado !== 'otra_cuenta'); }
  input.addEventListener('change', async ()=>{
    const fs = Array.from(input.files || []).slice(0, TR_MAX_FOTOS); input.value = '';
    if(!fs.length) return;
    try{
      const nuevos = await Promise.all(fs.map(archivoABase64));
      if(agregaAlMismo()){
        const previos = c.archivos.slice();
        await llamar({ accion:'releer', id: c.registro.id, archivos: nuevos.map(a=>({ archivo: a.base64, tipo: a.tipo })) });
        // Si la función en Supabase todavía es la versión anterior (no conoce "releer"), se manda todo junto como antes
        if(c.registro && c.registro.error && /no válida/i.test(c.registro.error)) return await enviar([...previos, ...nuevos]);
        c.archivos = [...previos, ...nuevos].slice(0, TR_MAX_FOTOS);
        return;
      }
      await enviar(nuevos);
    }
    catch(e){ c.registro = { error: String(e.message || e) }; pintar(); }
  });

  // ---------- Liga al cliente (caja) ----------
  const cajaLiga = cont.querySelector('.tr-liga');
  function pintarLiga(){
    if(!cajaLiga) return;
    const L = c.liga;
    if(!L){ cajaLiga.innerHTML = ''; return; }
    if(L.paso === 'tel'){
      cajaLiga.innerHTML = `<div class="tr-liga-form"><label>Celular del cliente</label><input type="tel" inputmode="tel" class="tr-tel" placeholder="10 dígitos" value="${escHtml(L.tel || '')}">
        <div class="tr-liga-bts"><button type="button" class="primary tr-enviar" style="margin:0;">Crear liga por ${fmtDinero(montoEsperado())}</button><button type="button" class="btn-secundario tr-cancelar">Cancelar</button></div></div>`;
      const inp = cajaLiga.querySelector('.tr-tel'); inp.focus();
      inp.oninput = ()=> L.tel = inp.value;
      cajaLiga.querySelector('.tr-enviar').onclick = crearLiga;
      cajaLiga.querySelector('.tr-cancelar').onclick = cancelarLiga;
      return;
    }
    if(c.registro && L.estado === 'pagada'){ cajaLiga.innerHTML = '<div class="tr-espera" style="margin:0 0 8px;">El cliente ya pagó por la liga.</div>'; return; }
    const tel = telWhats(L.tel);
    const cambio = Math.abs((Number(montoEsperado()) || 0) - L.monto) > 0.009 && !c.registro;
    cajaLiga.innerHTML = `<div class="tr-liga-form">
      ${tel ? `<a class="lp-wa" href="https://wa.me/${tel}?text=${encodeURIComponent(L.texto)}" target="_blank" rel="noopener">Abrir WhatsApp de ${escHtml(telBonito(tel))}</a>` : ''}
      <button type="button" class="btn-secundario tr-copiar" style="width:100%; margin-top:8px;">Copiar mensaje</button>
      <div class="tr-espera">${c.registro ? '' : L.estado === 'revisar' ? 'El cliente subió su comprobante: revísalo abajo.' : 'Esperando a que el cliente pague y suba su comprobante… (se actualiza solo)'}</div>
      ${cambio ? `<div class="tr-dif">El monto cambió (la liga es por ${fmtDinero(L.monto)}). Cancela y manda otra liga.</div>` : ''}
      ${c.registro ? '' : '<button type="button" class="btn-secundario tr-cancelar" style="margin-top:8px;">Cancelar liga</button>'}</div>`;
    cajaLiga.querySelector('.tr-copiar').onclick = function(){ copiarRepartidor(L.texto, this); };
    const can = cajaLiga.querySelector('.tr-cancelar'); if(can) can.onclick = cancelarLiga;
  }
  async function crearLiga(){
    const L = c.liga, monto = Number(montoEsperado()) || 0;
    if(!(monto > 0)){ alert('Primero pon el monto de la transferencia.'); return; }
    if(L.tel && !telWhats(L.tel)){ alert('Revisa el número: tiene que ser de 10 dígitos.'); return; }
    const btn = cajaLiga.querySelector('.tr-enviar'); btn.disabled = true; btn.textContent = 'Creando…';
    const { data, error } = await sb.from('pago_ligas').insert([{ token: tokenLiga(), tipo: 'venta', monto, detalle: opc.liga(), telefono: L.tel || null, activa: true, estado: 'pendiente' }]).select().single();
    if(error){ btn.disabled = false; btn.textContent = 'Crear liga'; alert('No se pudo crear la liga: ' + error.message); return; }
    Object.assign(L, { paso: 'esperando', id: data.id, monto, estado: 'pendiente',
      texto: `Hola, aquí puedes pagar tu compra en Connie Repostería Fina por ${fmtDinero(monto)}. Transfiere el monto exacto y sube tu comprobante en esta liga:
${URL_PAGO}${data.token}` });
    pintarLiga();
    clearInterval(c.timer); c.timer = setInterval(revisarLiga, 4000);
    if(opc.alCambiar) opc.alCambiar();
  }
  async function revisarLiga(){
    const L = c.liga; if(!L || !L.id) return;
    const { data } = await sb.from('pago_ligas').select('estado,transferencia_id').eq('id', L.id).maybeSingle();
    if(!data || !c.liga || c.liga.id !== L.id || !data.transferencia_id) return;
    const { data: t } = await sb.from('transferencias').select('*').eq('id', data.transferencia_id).maybeSingle();
    if(!t) return;
    L.estado = data.estado;
    c.registro = t;
    if(data.estado === 'pagada') clearInterval(c.timer);
    pintar(); pintarLiga();
    if(opc.alCambiar) opc.alCambiar();
  }
  async function cancelarLiga(){
    const L = c.liga; clearInterval(c.timer); c.liga = null;
    if(L && L.id && !c.registro) await sb.from('pago_ligas').update({ activa: false }).eq('id', L.id);
    pintarLiga();
    if(opc.alCambiar) opc.alCambiar();
  }
  if(cajaLiga) cont.querySelector('.tr-liga-btn').onclick = ()=>{ if(c.liga) return; c.liga = { paso: 'tel', tel: '' }; pintarLiga(); };

  // Para no perder la liga si la página se recarga (ej. al volver de WhatsApp)
  c.estadoLiga = ()=> c.liga && c.liga.id ? { ...c.liga } : null;
  c.restaurarLiga = L=>{
    if(!cajaLiga || !L || !L.id) return;
    c.liga = { ...L }; pintarLiga();
    clearInterval(c.timer); c.timer = setInterval(revisarLiga, 4000); revisarLiga();
  };
  c.mostrar = on => { cont.style.display = on ? 'block' : 'none'; };
  c.reset = ()=>{ if(c.liga) cancelarLiga(); c.registro = null; c.montoAProposito = false; c.conFoto = false; c.leyendo = false; c.archivos = []; pintar(); };
  // Antes de guardar el pago: true si se puede seguir
  c.revisarAntesDeGuardar = async ()=>{
    const r = c.registro;
    if(c.leyendo){ alert('Espera a que termine de revisar el comprobante.'); return false; }
    if(!r){ alert('Sube el comprobante de la transferencia.'); return false; }
    if(r.duplicada){ alert('Ese comprobante ya se usó en otro pago. No se puede usar dos veces.'); return false; }
    if(r.estado === 'otra_cuenta'){ alert('El comprobante es a otra cuenta, no a la del negocio.'); return false; }
    const esperado = Number(montoEsperado ? montoEsperado() : 0) || 0;
    // "Cerrar operación con la foto": se guarda con el comprobante sin confirmar (queda en Pendientes por verificar). Solo se cuida el monto.
    if(c.conFoto && porConfirmar(r)){
      if(r.monto && esperado && Math.abs(Number(r.monto) - esperado) > 0.009 && !c.montoAProposito){
        alert(`El comprobante es por ${fmtDinero(r.monto)} y el pago es de ${fmtDinero(esperado)}.\nCorrige el monto (botón "Poner ${fmtDinero(r.monto)}")${opc.estricto ? '' : ' o marca que es distinto a propósito'}.`); return false; }
      return true;
    }
    const faltan = Array.isArray(r.faltan) && r.faltan.length ? r.faltan.join(', ') : '';
    const PEND = '\n\nSi lo guardas, queda en Pedidos → "Pendientes por verificar" y se vuelve a revisar con el botón "Revisar todas".';
    if(faltan && opc.estricto){ return confirm('En el comprobante no se ve: ' + faltan + '.\nPuedes agregar otra foto, o revisar en la app del banco que el dinero llegó.\n¿Guardar la venta como pendiente por verificar?' + PEND); }
    if(faltan && !confirm('En el comprobante no se ve: ' + faltan + '. No se pudo confirmar con Banxico.\n¿Guardar el pago de todas formas? Revísalo en la app del banco.')) return false;
    // Caja: sin excepciones (la venta no se guarda hasta que la transferencia esté confirmada)
    if(opc.estricto){
      if(r.error){ alert('No se pudo revisar el comprobante (' + r.error + ').\nIntenta de nuevo o cobra con otro método.'); return false; }
      if(r.estado === 'no_encontrada' && !confirm('Banxico todavía no encuentra esta transferencia.\nRevisa en la app del banco que el dinero llegó.\n¿Guardar la venta como pendiente por verificar?' + PEND)) return false;
      const minCaja = (opc.fechaMinima && opc.fechaMinima()) || fechaHoyStr();
      if(r.fecha && r.fecha < minCaja){ alert(minCaja < fechaHoyStr() ? 'La transferencia es de antes de que se capturara el pedido. No se puede usar.' : 'La transferencia no es de hoy. En caja solo se aceptan transferencias de hoy.'); return false; }
      if(r.monto && esperado && Math.abs(Number(r.monto) - esperado) > 0.009){ alert(`El comprobante es por ${fmtDinero(r.monto)} y la parte de transferencia de la venta es ${fmtDinero(esperado)}.\nTienen que ser iguales: corrige el monto de transferencia.`); return false; }
      if(r.estado === 'manual') return confirm('Esta transferencia no se puede confirmar con Banxico en este momento.\n' + (r.detalle || '') + '\n\n¿Ya revisaste en la app del banco que el dinero está DISPONIBLE (no retenido)?');
      return true;
    }
    if(r.error){ return confirm('No se pudo revisar el comprobante (' + r.error + ').\n¿Guardar el pago de todas formas? Confirma en la app del banco que llegó.'); }
    const min = opc.fechaMinima ? opc.fechaMinima() : '';
    if(r.fecha && min && r.fecha < min && !confirm('Ojo: la transferencia es de antes de que se capturara el pedido.\nPuede ser un comprobante viejo que ya se usó para otra cosa. ¿Seguro que es de este pedido?')) return false;
    if(r.monto && esperado && Math.abs(Number(r.monto) - esperado) > 0.009 && !c.montoAProposito){
      alert(`El comprobante es por ${fmtDinero(r.monto)} y escribiste ${fmtDinero(esperado)}.\nCorrige el monto (botón "Poner ${fmtDinero(r.monto)}").`); return false; }
    if(r.estado === 'no_encontrada') return confirm('Banxico todavía no encuentra esta transferencia.\n¿Guardar el pago de todas formas? Quedará pendiente y se puede volver a revisar.');
    return true;
  };
  c.porConfirmar = ()=> porConfirmar(c.registro);
  c.vincular = async ({ pedido_id = null, venta_id = null, folio = null } = {})=>{
    const r = c.registro;
    if(!r || !r.id || r.duplicada) return;
    const args = { p_id: r.id, p_pedido_id: pedido_id, p_venta_id: venta_id, p_folio: folio };
    let { error } = await sb.rpc('vincular_transferencia', args);
    if(error && !/ya se usó/i.test(error.message || '')) ({ error } = await sb.rpc('vincular_transferencia', args));   // un reintento (ej. se cortó el internet)
    // Antes esto fallaba callado y el comprobante quedaba sin pedido. Ahora se avisa.
    if(error) alert('El pago se guardó, pero el comprobante NO quedó ligado (' + (error.message || 'error') + ').\nAvísale a la directora para ligarlo en "Pendientes por verificar".');
  };
  pintar();
  return c;
}

// Foto → JPEG más ligero (máx. 1600 px); PDF tal cual
function archivoABase64(f){
  return new Promise((resolve, reject)=>{
    const esPdf = /pdf/i.test(f.type) || /\.pdf$/i.test(f.name);
    if(f.size > 15 * 1024 * 1024) return reject(new Error('El archivo es muy pesado (máx. 15 MB).'));
    const lector = new FileReader();
    lector.onerror = ()=> reject(new Error('No se pudo abrir el archivo.'));
    if(esPdf){
      lector.onload = ()=> resolve({ base64: String(lector.result).split(',')[1], tipo:'application/pdf' });
      lector.readAsDataURL(f); return;
    }
    lector.onload = ()=>{
      const img = new Image();
      img.onload = ()=>{
        const k = Math.min(1, 1600 / Math.max(img.width, img.height));
        const cv = document.createElement('canvas');
        cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
        cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
        resolve({ base64: cv.toDataURL('image/jpeg', 0.85).split(',')[1], tipo:'image/jpeg' });
      };
      img.onerror = ()=> reject(new Error('No se pudo leer la imagen.'));
      img.src = lector.result;
    };
    lector.readAsDataURL(f);
  });
}

// ---------- Resumen: revisar las transferencias del último mes otra vez con Banxico (sin gastar en IA) ----------
async function cargarTransferencias(){
  const cont = document.getElementById('tr-lista'); if(!cont) return;
  const desde = new Date(Date.now() - 31 * 864e5).toISOString().slice(0, 10);
  const { data, error } = await sb.from('transferencias').select('*').gte('created_at', desde).order('created_at', { ascending:false }).limit(300);
  if(error){ cont.innerHTML = `<div class="msg err" style="display:block;">No se pudieron cargar: ${escHtml(error.message)}</div>`; return; }
  const filas = data || [];
  const cuenta = e => filas.filter(t=> t.estado === e && !t.duplicada).length;
  const revisar = filas.filter(t=> t.estado !== 'liquidada');
  cont.innerHTML = `<div class="hint" style="margin:0 0 8px;">Último mes: <b>${cuenta('liquidada')}</b> confirmadas · <b>${cuenta('no_encontrada')}</b> sin encontrar · <b>${cuenta('manual')}</b> para revisar a mano · <b>${cuenta('otra_cuenta')}</b> a otra cuenta</div>`
    + (revisar.length ? `<table class="tr-tabla"><thead><tr><th>Fecha</th><th>Monto</th><th>Quién pagó</th><th>Estado</th><th>Pago</th></tr></thead><tbody>${revisar.map(t=>
      `<tr><td style="white-space:nowrap;">${escHtml(fechaDia(t.fecha))}</td><td>${t.monto ? fmtDinero(t.monto) : '—'}</td><td>${escHtml(t.ordenante || '—')}<small>${escHtml(t.banco_emisor_nombre || '')}</small></td>
      <td><b>${escHtml((TR_TEXTO[t.estado] || TR_TEXTO.manual).titulo)}</b><small>${escHtml(t.detalle || '')}</small></td>
      <td>${t.venta_id ? 'Ticket ' + folioLoc(t.venta_id) : t.pedido_id ? 'Pedido' : 'Sin ligar'}</td></tr>`).join('')}</tbody></table>`
      : '<div class="empty">Todas las transferencias del último mes están confirmadas.</div>');
}
async function revisarTransferenciasMes(){
  const btn = document.getElementById('tr-revisar'), msg = document.getElementById('tr-msg');
  btn.disabled = true; btn.textContent = 'Revisando con Banxico…'; msg.className = 'msg';
  const { data, error } = await sb.functions.invoke('bright-task', { body:{ accion:'revisar' } });
  btn.disabled = false; btn.textContent = 'Revisar transferencias del mes';
  if(error){ msg.className = 'msg err'; msg.textContent = 'No se pudo revisar: ' + (error.message || ''); return; }
  const n = (data && data.cambios || []).length;
  msg.className = 'msg ok';
  msg.textContent = `Se revisaron ${data.revisadas || 0}. ` + (n ? `${n} cambiaron de estado (abajo).` : 'Ninguna cambió.');
  cargarTransferencias();
}

// ---------- Datos del comprobante: ver la foto y corregir/completar lo que Banxico pide (solo directora) ----------
// Banxico pide: fecha, clave de rastreo (o número de referencia), banco que envía, cuenta que recibe y monto.
const TR_BANCOS = [['40012','BBVA'],['40072','Banorte'],['40014','Santander'],['40002','Banamex'],['40137','BanCoppel'],['40127','Banco Azteca'],
  ['40638','Nu'],['90722','Mercado Pago'],['90728','Spin by OXXO'],['40021','HSBC'],['40044','Scotiabank'],['40036','Inbursa'],['40058','Banregio'],
  ['40167','Hey Banco'],['90661','Klar'],['40138','Ualá'],['90699','Fondeadora'],['90721','albo'],['40030','BanBajío'],['40062','Afirme'],['90646','STP'],['40166','Bienestar']];
let trCuentas = null;
async function trCargarCuentas(){
  if(trCuentas) return trCuentas;
  const { data, error } = await sb.functions.invoke('bright-task', { body:{ accion:'cuentas' } });
  trCuentas = !error && data && Array.isArray(data.cuentas) ? data.cuentas : [];
  return trCuentas;
}
async function panelDatosTransfer(cont, t, alTerminar){
  cont.innerHTML = '<div class="hint">Cargando datos…</div>';
  const [cuentas, fotos] = await Promise.all([
    trCargarCuentas(),
    Array.isArray(t.archivos) && t.archivos.length
      ? sb.storage.from('comprobantes').createSignedUrls(t.archivos, 1800).then(r=> (r.data || []).map(x=> x.signedUrl).filter(Boolean)).catch(()=> [])
      : Promise.resolve([])
  ]);
  const cd = String(t.cuenta_destino || '').split('@')[0];
  const cuentaSel = cd ? cuentas.findIndex(c=> cd.endsWith(c.ultimos)) : -1;
  const falta = v => v ? '' : ' <span class="trd-falta">Falta</span>';
  const campo = (et, html, v) => `<label class="trd-campo"><span>${et}${falta(v)}</span>${html}</label>`;
  cont.innerHTML = `<div class="trd">
    ${fotos.length ? `<div class="trd-fotos">${fotos.map((u, i)=> `<a href="${escHtml(u)}" target="_blank" rel="noopener"><img src="${escHtml(u)}" alt="Foto ${i + 1} del comprobante"></a>`).join('')}</div><div class="hint" style="margin:2px 0 8px;">Toca la foto para verla grande.</div>`
      : '<div class="hint" style="margin-bottom:8px;">No hay foto guardada de este comprobante.</div>'}
    ${t.ordenante || t.concepto ? `<div class="trd-leido">${t.ordenante ? 'Envía: <b>' + escHtml(t.ordenante) + '</b>' : ''}${t.concepto ? ' · Concepto: ' + escHtml(t.concepto) : ''}</div>` : ''}
    ${campo('Monto', `<input class="trd-monto" inputmode="decimal" value="${t.monto ? escHtml(String(Number(t.monto))) : ''}" placeholder="0.00">`, t.monto)}
    ${campo('Fecha de la transferencia', `<input class="trd-fecha" type="date" value="${escHtml(t.fecha || '')}">`, t.fecha)}
    ${campo('Clave de rastreo o número de referencia', `<input class="trd-clave" autocapitalize="characters" autocorrect="off" spellcheck="false" value="${escHtml(t.clave_rastreo || '')}">`, t.clave_rastreo)}
    ${campo('Banco que envía', `<select class="trd-banco"><option value="">No sé (probar los más comunes)</option>${TR_BANCOS.map(([k, n])=> `<option value="${k}" ${t.banco_emisor === k ? 'selected' : ''}>${escHtml(n)}</option>`).join('')}</select>`, t.banco_emisor)}
    ${campo('Cuenta del negocio que recibe', `<select class="trd-cuenta"><option value="">No sé (probar todas)</option>${cuentas.map(c=> `<option value="${c.i}" ${c.i === (cuentaSel >= 0 ? cuentas[cuentaSel].i : -9) ? 'selected' : ''}>${escHtml(c.texto)}</option>`).join('')}</select>`, cuentaSel >= 0)}
    <button type="button" class="primary trd-revisar">Revisar con Banxico con estos datos</button>
    <div class="hint trd-msg" style="margin:6px 0 0;"></div></div>`;
  const q = s => cont.querySelector(s);
  q('.trd-revisar').onclick = async ()=>{
    const btn = q('.trd-revisar'); btn.disabled = true; q('.trd-msg').textContent = 'Consultando a Banxico…';
    let r;
    try{
      const { data, error } = await sb.functions.invoke('bright-task', { body:{ accion:'corregir', id: t.id,
        monto: q('.trd-monto').value, fecha: q('.trd-fecha').value, clave: q('.trd-clave').value.trim().toUpperCase(),
        banco_emisor: q('.trd-banco').value, cuenta: q('.trd-cuenta').value } });
      if(error){ let m = error.message || 'Error'; try{ const j = await error.context.json(); if(j && j.error) m = j.error; }catch(_){} r = { error: m }; }
      else r = data || {};
    }catch(e){ r = { error: String(e.message || e) }; }
    btn.disabled = false;
    q('.trd-msg').textContent = r.error ? 'No se pudo: ' + r.error
      : r.estado === 'liquidada' ? 'Sí llegó: Banxico la confirmó.'
      : r.estado === 'repetida' ? 'Este comprobante ya estaba confirmado en otro registro. Se quita de pendientes.'
      : (r.detalle || 'Sigue pendiente.');
    if(!r.error && alTerminar) alTerminar(r);
  };
}

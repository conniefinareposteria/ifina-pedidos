// Supabase simulado para las pruebas automáticas (no se publica: Netlify solo sube la carpeta sistema/).
// Reemplaza a supabase-js: guarda todo en memoria y anota cada escritura en window.__log
// para poder comparar el comportamiento del sistema antes y después de un cambio.
(function(){
  const HOY = window.__HOY || '2026-10-28';
  const dia = (n) => { const d = new Date(HOY + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0,10); };
  const ts = (n, hora) => new Date(dia(n) + 'T' + (hora || '11:00') + ':00-07:00').toISOString();
  window.__log = [];
  const log = (tipo, nombre, args) => window.__log.push([tipo, nombre, JSON.parse(JSON.stringify(args === undefined ? null : args))]);

  const tablas = {
    perfiles: [{ user_id:'u1', rol: window.__ROL || 'director' }],
    tamanos_pastel: [{tamano:'mini',precio:450,personas:8},{tamano:'chico',precio:650,personas:15},{tamano:'mediano',precio:1000,personas:25},{tamano:'grande',precio:1400},{tamano:'cheesecake',precio:550}],
    sabores_pasteles: [{nombre:'white_velvet',incluye_corona:true},{nombre:'chocolate',incluye_corona:false,pan:'Chocolate',relleno:'Brigadeiro de cajeta',betun:'Chocolate'},{nombre:'zanahoria',incluye_corona:false},{nombre:'coco',incluye_corona:false},{nombre:'pistache',incluye_corona:true},{nombre:'cc_frutos_rojos',incluye_corona:false}],
    sabores_cupcakes: [{nombre:'limon'},{nombre:'pistache'},{nombre:'chocolate'},{nombre:'coco'}],
    individuales: [{nombre:'cupcake',precio:45},{nombre:'cuchareable_coco',precio:80},{nombre:'galletas_limon',precio:80},{nombre:'carlota_limon',precio:80}],
    panques: [{nombre:'panque_platano',precio:120},{nombre:'panque_naranja',precio:120}],
    roscas: [{nombre:'vainilla',precio:650},{nombre:'zanahoria',precio:650}],
    fotos_catalogo: [
      {id:1,tabla:'sabores_pasteles',producto:'white_velvet',orden:0,ruta:'sabores_pasteles/whitevelvet/a.jpg',url:'https://fotos.prueba/a.jpg',ruta_original:'sabores_pasteles/whitevelvet/a-original.jpg'},
      {id:2,tabla:'sabores_pasteles',producto:'white_velvet',orden:1,ruta:'sabores_pasteles/whitevelvet/b.jpg',url:'https://fotos.prueba/b.jpg',ruta_original:'sabores_pasteles/whitevelvet/b-original.jpg'}],
    decoraciones: [{nombre:'Base blanca',precio:0,orden:1},{nombre:'Corona de color',precio:100,orden:2},{nombre:'Decorado simple',precio:150,orden:3},{nombre:'Decorado de evento',precio:null,orden:4}],
    productos_ocultos: [{tabla:'individuales',producto:'carlota_limon'}],
    solicitudes: [{id:7, folio:41, created_at:'2026-10-27T18:00:00Z', nombre:'Ana López', telefono:'667 123 4567', fecha_deseada:'2026-10-30', entrega:'domicilio', direccion:'Rosales 12, Col. Centro, Culiacán', direccion_detalle:{calle:'Rosales', numero_exterior:'12', numero_interior:'', colonia:'Centro', codigo_postal:'', ciudad:'Culiacán', referencias:'portón café'}, comentarios:'Que diga Feliz cumple', total:1270, estado:'nueva',
      items:[{tipo:'pastel', nombre:'white_velvet', cantidad:1, precio:650, detalle:'Chico · corona incluida · base blanca · Nota: con velitas', tamano:'chico', corona:'incluida', base:'blanca', comentario:'con velitas'},
             {tipo:'cupcake', nombre:'Caja de 4', cantidad:1, precio:180, detalle:'2 Limón · 2 Pistache', caja:4, sabores:{limon:2, pistache:2}},
             {tipo:'cuchareable', nombre:'cuchareable_coco', cantidad:2, precio:80},
             {tipo:'cheesecake', nombre:'cc_frutos_rojos', cantidad:1, precio:280, tamano:'cheesecake', corona:null}]},
      {id:8, created_at:'2026-10-28T09:00:00Z', nombre:'Luis', telefono:'6670000000', fecha_deseada:'2026-11-02', entrega:'recoger', total:450, estado:'nueva', items:[{tipo:'pastel', nombre:'chocolate', cantidad:1, precio:450, tamano:'mini', corona:null, base:'dorada'}]}],
    insumos: (window.__FIN || {}).insumos || [],
    insumos_historial: [], compras_tiendas: [], compras_articulos: [], compras_presentaciones: [], compras_listas: [], compras_lista_items: [], compras_movimientos: [], compras_tickets: [], compras_ticket_items: [], compras_equivalencias: [], pago_ligas: [], transferencias: [], avisos: [{ id: 1, para: 'yo', tipo: 'info', texto: 'Pago recibido por la liga: Ana · P-12 · $500 (Banxico lo confirmó). Falta $150.', folio: 12, visto: false }, { id: 2, para: 'yo', tipo: 'revisar', texto: 'Revisa en la app del banco: Luis · P-14 subió un comprobante de $650.', folio: 14, transferencia_id: 9, visto: false }],
    fin_recetas: (window.__FIN || {}).fin_recetas || [],
    fin_receta_partes: (window.__FIN || {}).fin_receta_partes || [],
    fin_costos_fijos: (window.__FIN || {}).fin_costos_fijos || [],
    fin_config: (window.__FIN || {}).fin_config || [],
    coronas: [{tipo:'ambar',tamano:'mini',precio:30},{tipo:'ambar',tamano:'normal',precio:50},{tipo:'color',tamano:'mini',precio:60},{tipo:'color',tamano:'normal',precio:100}],
    velas: [{id:1,nombre:'Velas twist',precio:100,orden:1},{id:2,nombre:'Velas sencillas',precio:60,orden:2},{id:3,nombre:'Topper acrílico de color',precio:170,orden:6},{id:4,nombre:'Números acrílicos',precio:50,orden:9}],
    extras_temporada: [{id:1,clave:'navidena',nombre:'Decoración navideña',tamano:'mini',precio:50,desde:null,hasta:'2099-12-25'},{id:2,clave:'navidena',nombre:'Decoración navideña',tamano:'chico',precio:75,desde:null,hasta:'2099-12-25'},{id:3,clave:'navidena',nombre:'Decoración navideña',tamano:'mediano',precio:150,desde:null,hasta:'2099-12-25'},{id:4,clave:'navidena',nombre:'Decoración navideña',tamano:'grande',precio:200,desde:null,hasta:'2099-12-25'},{id:9,clave:'navidena_local',nombre:'Decoración navideña (local)',tamano:'mini',precio:75,desde:null,hasta:'2099-12-25'},{id:10,clave:'navidena_local',nombre:'Decoración navideña (local)',tamano:'chico',precio:75,desde:null,hasta:'2099-12-25'}],
    metas_produccion: [
      {dia:3, pasteles:{"White velvet":{mini:4,chico:2},"Coco":{mini:2,chico:1}}, cupcakes:{"Limón":24,"Pistache":12}, coronas:{}},
      {dia:7, pasteles:{}, cupcakes:{}, coronas:{"Mini":10,"Normal":6}}],
    clientes: [
      {id:1,nombre:'Ana',apellido:'López',telefono:'6671000000',calle:'Río Culiacán',numero_exterior:'12',colonia:'Centro'},
      {id:2,nombre:'Beto',apellido:'Ramos',telefono:'6671000008'}],
    pedidos: [
      {id:7,created_at:ts(-3),cliente_id:1,nombre_cliente:'Ana López',telefono:'6671000000',categoria:'pastel',tamano_o_sabor:'chico',sabor:'chocolate',precio:700,anticipo:200,metodo_pago:'transferencia',entrega:'local',fecha_entrega:ts(0,'11:00'),corona_tipo:'ambar',corona_tamano:'normal',corona_precio:50,notas:'Feliz cumpleaños',pagos:[]},
      {id:8,created_at:ts(-2),cliente_id:2,nombre_cliente:'Beto Ramos',telefono:'6671000008',categoria:'pastel',tamano_o_sabor:'mini',sabor:'zanahoria',precio:450,anticipo:450,metodo_pago:'efectivo',entrega:'local',fecha_entrega:ts(0,'12:00'),corona_tipo:null,notas:'',pagos:[]},
      {id:9,created_at:ts(-2),nombre_cliente:'Carmen Díaz',telefono:'6671000010',categoria:'cupcake',tamano_o_sabor:'',sabor:'6 Pistache, 6 Chocolate',precio:540,anticipo:0,metodo_pago:'',entrega:'domicilio',direccion:'Río Culiacán 12, Col. Centro',fecha_entrega:ts(0,'14:00'),notas:'',pagos:[{monto:100,metodo:'tarjeta',fecha:ts(-1)}]},
      {id:10,created_at:ts(-1),nombre_cliente:'Diego Ruiz',telefono:'6671000011',categoria:'pastel',tamano_o_sabor:'mediano',sabor:'white_velvet',precio:1000,anticipo:300,metodo_pago:'efectivo',entrega:'local',fecha_entrega:ts(4,'11:00'),corona_tipo:'incluida',corona_tamano:'normal',corona_precio:0,decorado:true,decorado_descripcion:'Blanco con perlas',notas:'',pagos:[]},
      {id:11,created_at:ts(-5),nombre_cliente:'Elena Soto',telefono:'6671000012',categoria:'pastel',tamano_o_sabor:'mini',sabor:'caramelo',precio:480,anticipo:480,metodo_pago:'efectivo',entrega:'local',fecha_entrega:ts(-1,'12:00'),corona_tipo:'ambar',corona_tamano:'mini',corona_precio:30,entregado:true,entregado_at:ts(-1,'12:10'),pagos:[]}],
    facturas_solicitudes: [
      { id:4, created_at:ts(0,'10:42'), estado:'pendiente', total:920, cliente_id:1,
        datos:{ rfc:'GOMA850312AB1', razon_social:'ANA GÓMEZ MARTÍNEZ', cp:'80000', regimen:'612', uso_cfdi:'G03', correo:'ana@empresa.com', cliente:'Ana López', telefono:'6671000000', numero:7, constancia:'constancias/1/20261205-1' },
        conceptos:[{ tipo:'pedido', folio:1842, fecha:dia(-2), descripcion:'Pastel mediano white velvet', monto:650, metodo:'transferencia' },
                   { tipo:'ticket', folio:5531, fecha:dia(-1), descripcion:'6 Cupcake pistache', monto:270, metodo:'tarjeta' }] },
      { id:3, created_at:ts(-3), estado:'enviada', hecha_at:ts(-2), enviada_at:ts(-2), enviada_a:'ana@empresa.com', archivos:{ xml:'cfdi/3/a.xml', pdf:'cfdi/3/a.pdf' }, uuid_fiscal:'6F1B2C3D-AAAA-BBBB-CCCC-123456789ABC', total:450, cliente_id:1,
        datos:{ rfc:'GOMA850312AB1', razon_social:'ANA GÓMEZ MARTÍNEZ', cp:'80000', regimen:'612', uso_cfdi:'G03', correo:'ana@empresa.com', cliente:'Ana López' },
        conceptos:[{ tipo:'pedido', folio:1755, fecha:dia(-3), descripcion:'Cupcakes: 12 Limón', monto:450, metodo:'efectivo' }] }],
    facturas_config: [{ id:1, correo_contadores:'' }],
    pedidos_eliminados: [{id:1,eliminado_at:ts(-1),pedido:{id:99,nombre_cliente:'Fer Gómez',categoria:'pastel',tamano_o_sabor:'chico',sabor:'coco',precio:650,fecha_entrega:ts(2)}}],
    cierres_dia: [
      {id:1,fecha:dia(-1),cupcakes:{"Limón":{exis:2,in:12,cierre:5},"Pistache":{exis:0,in:12,cierre:4}},individuales:{"Cuchareable Coco":{exis:0,in:6,cierre:2}},pasteles:{"White velvet":{mini:{exis:1,in:2,cierre:1},chico:{exis:0,in:1,cierre:1}},"Coco":{mini:{exis:0,in:2,cierre:1},chico:{exis:0,in:0,cierre:0}}},panques:{"Panque Platano":{exis:0,in:3,cierre:1}},coronas:{"Mini":{exis:5,in:0,cierre:4},"Normal":{exis:3,in:2,cierre:4}},corte_caja:{version:2,fondo_caja:3800},cupcakes_listo:true,individuales_listo:true,pasteles_listo:true,panques_listo:true,coronas_listo:true,caja_listo:true,cerrado:true},
      {id:2,fecha:dia(0),cupcakes:{"Limón":{in:12},"Pistache":{in:6}},individuales:{"Cuchareable Coco":{in:4}},pasteles:{"White velvet":{mini:{in:1},chico:{in:0}},"Zanahoria":{mini:{in:2},chico:{in:1}}},panques:{},coronas:{"Mini":{in:2}},corte_caja:{},cupcakes_listo:false}],
    ventas: [
      {id:61,created_at:ts(-1,'10:30'),fecha:dia(-1),items:[{tipo:'local',cat:'cupcakes',categoria:'cupcake',clave:'Limón',tam:null,nombre:'Cupcake Limón',precio:45,cantidad:3,subtotal:135}],subtotal:135,descuento:0,total:135,monto_local:135,monto_pedidos:0,metodo_pago:'efectivo'},
      {id:62,created_at:ts(0,'09:10'),fecha:dia(0),items:[{tipo:'local',cat:'cupcakes',categoria:'cupcake',clave:'Pistache',tam:null,nombre:'Cupcake Pistache',precio:45,cantidad:2,subtotal:90},{tipo:'local',cortesia:true,cat:'cupcakes',categoria:'cupcake',clave:'Limón',tam:null,nombre:'Cupcake Limón',precio:45,cantidad:1,subtotal:45}],subtotal:135,descuento:45,total:90,monto_local:90,monto_pedidos:0,metodo_pago:'terminal'},
      {id:63,created_at:ts(0,'09:40'),fecha:dia(0),items:[{tipo:'local',merma:true,cat:'individuales',categoria:'individual',clave:'Cuchareable Coco',tam:null,nombre:'Cuchareable Coco',precio:80,cantidad:1,subtotal:80}],subtotal:80,descuento:80,total:0,monto_local:0,monto_pedidos:0,metodo_pago:null},
      {id:64,created_at:ts(0,'10:05'),fecha:dia(0),items:[{tipo:'pedido',pedido_id:9,nombre:'Carmen Díaz',detalle:'Cupcakes · 6 Pistache, 6 Chocolate',falta:440,cobrado:200,anticipo:true,entregar:false},{tipo:'local',cat:'pasteles',categoria:'pastel',clave:'White velvet',tam:'mini',nombre:'Pastel mini White velvet',precio:450,cantidad:1,subtotal:450}],subtotal:650,descuento:0,total:650,monto_local:450,monto_pedidos:200,metodo_pago:'mixto',pagos:[{metodo:'efectivo',monto:400},{metodo:'tarjeta',monto:250}]}]
  };
  window.__tablas = tablas;

  let folioSim = 100;
  const rpcs = {
    web_resumen: () => ({ visitantes: 182, visitas: 240, nuevos: 120, vieron_producto: 150, carrito: 61, abrieron_pedido: 34, enviaron_pedido: 12,
      por_dia: [{dia:'2026-10-22',visitantes:20,pedidos:1},{dia:'2026-10-23',visitantes:31,pedidos:2},{dia:'2026-10-24',visitantes:44,pedidos:3}],
      origenes: [{origen:'instagram',n:150},{origen:'directo',n:50},{origen:'whatsapp',n:30},{origen:'google',n:10}],
      productos: [{detalle:'Bi Cajeta',n:60},{detalle:'Pistache',n:40}], agregados: [{detalle:'Caja de 6 cupcakes',n:20}],
      secciones: [{tipo:'sucursal',n:40}], dispositivos: [{dispositivo:'iPhone',n:120},{dispositivo:'Android',n:60}],
      horas: [{h:12,n:30},{h:19,n:80},{h:21,n:50}] }),
    mi_facturacion: () => ({ fiscal: window.__SIN_FISCAL ? {} : { rfc:'GOMA850312AB1', razon_social:'ANA GÓMEZ MARTÍNEZ', cp:'80000', regimen:'612', uso_cfdi:'G03', correo:'ana@empresa.com' },
      compras: [
        { tipo:'pedido', folio:1842, fecha:dia(-2), descripcion:'Pastel mediano white velvet', monto:650, metodo:'transferencia', listo:true, motivo:null, solicitud:null },
        { tipo:'ticket', folio:5531, fecha:dia(-1), descripcion:'6 Cupcake pistache', monto:270, metodo:'tarjeta', listo:true, motivo:null, solicitud:null },
        { tipo:'pedido', folio:1901, fecha:dia(2), descripcion:'Pastel grande chocolate', monto:800, metodo:'efectivo', listo:false, motivo:'Falta pagar', solicitud:null },
        { tipo:'pedido', folio:1755, fecha:dia(-3), descripcion:'Cupcakes: 12 Limón', monto:450, metodo:'efectivo', listo:true, motivo:null, solicitud:{ id:3, estado:'hecha' } } ],
      solicitudes: [ { id:3, fecha:ts(-3), total:450, estado:'hecha', conceptos:[{ tipo:'pedido', folio:1755 }] } ] }),
    mi_fiscal_guardar: (a) => a.p,
    solicitar_factura: () => 4,
    factura_marcar: () => null,
    domicilios_lista: () => { const h = new Date(); const iso = (d, hh) => { const x = new Date(h); x.setDate(h.getDate() + d); x.setHours(hh, 0, 0, 0); return x.toISOString(); };
      return [
        { id: 901, folio: 320, fecha_entrega: iso(0, 17), nombre_cliente: 'Lucía Bisbardis', telefono: '6671234567', recibe_nombre: null, recibe_telefono: null, direccion: 'San Pablo 120, La Primavera', categoria: 'cupcake', tamano_o_sabor: null, sabor: '30 surtidos', notas: 'Dejar en caseta', total_pedido: 1560, falta: 0, domicilio_costo: 60, domicilio_quien: 'Pedro', domicilio_estado: 'pendiente', domicilio_pagado_at: null, domicilio_pagado_a: null, entregado: false },
        { id: 902, folio: 321, fecha_entrega: iso(0, 12), nombre_cliente: 'Ana López', telefono: '6679876543', recibe_nombre: 'Mariana', recibe_telefono: '6670001122', direccion: 'Blvd. Pedro Infante 2500, Desarrollo Urbano Tres Ríos', categoria: 'pastel', tamano_o_sabor: 'chico', sabor: 'bi cajeta', notas: '', total_pedido: 760, falta: 380, domicilio_costo: 80, domicilio_quien: 'Pedro', domicilio_estado: 'cobrado', domicilio_pagado_at: new Date().toISOString(), domicilio_pagado_a: 'cliente', entregado: true },
        { id: 903, folio: 300, fecha_entrega: iso(-1, 16), nombre_cliente: 'Beto Ramos', telefono: '6675554433', recibe_nombre: null, recibe_telefono: null, direccion: 'Río Culiacán 45, Guadalupe', categoria: 'pastel', tamano_o_sabor: 'mini', sabor: 'white velvet', notas: '', total_pedido: 510, falta: 0, domicilio_costo: 60, domicilio_quien: 'Juan', domicilio_estado: 'pagado', domicilio_pagado_at: new Date().toISOString(), domicilio_pagado_a: 'Pedro', entregado: true },
        { id: 904, folio: 330, fecha_entrega: iso(1, 11), nombre_cliente: 'Carmen Díaz', telefono: '6671112233', recibe_nombre: null, recibe_telefono: null, direccion: 'Av. Obregón 800, Centro', categoria: 'pastel', tamano_o_sabor: 'mediano', sabor: 'chocolate', notas: '', total_pedido: 900, falta: 450, domicilio_costo: 0, domicilio_quien: 'Pedro', domicilio_estado: 'pendiente', domicilio_pagado_at: null, domicilio_pagado_a: null, entregado: false },
      ]; },
    domicilio_marcar: () => 1,
    folio_nuevo_pedido: () => ++folioSim,
    confirmar_aviso_transferencia: (a) => { const x = tablas.avisos.find(v=> v.id === a.p_aviso); if(x) x.visto = true; return 'ok'; },
    crear_solicitud: (a) => { const f = ++folioSim; tablas.solicitudes.push({ ...a.p, id: 50 + tablas.solicitudes.length, estado:'nueva', folio: f }); return f; },
    pedidos_entrega_hoy: () => tablas.pedidos.filter(p=> (p.fecha_entrega||'').slice(0,10) <= dia(0) && p.fecha_entrega >= ts(0,'00:00') && ['local','recoger',null,undefined].includes(p.entrega)),
    buscar_pedidos_pos: (a) => tablas.pedidos.filter(p=> !p.entregado && (p.nombre_cliente||'').toLowerCase().includes(String(a.q||'').toLowerCase())),
    anticipos_del_dia: () => [{metodo:'transferencia',monto:200},{metodo:'efectivo',monto:300}],
    pedidos_pagos_por_entrega: (a) => tablas.pedidos.filter(p=> p.fecha_entrega && new Date(p.fecha_entrega) >= new Date(a.desde) && new Date(p.fecha_entrega) < new Date(a.hasta))
      .map(p=> ({ id:p.id, fecha_entrega:p.fecha_entrega, created_at:p.created_at, precio:p.precio, anticipo:p.anticipo, metodo_pago:p.metodo_pago, pagos:p.pagos || [], pago_entrega:p.pago_entrega, metodo_entrega:p.metodo_entrega, descuento_entrega:p.descuento_entrega, entregado:p.entregado, entregado_at:p.entregado_at })),
    registrar_venta: () => 100 + window.__log.filter(x=>x[1]==='registrar_venta').length,
  };

  function consulta(tabla){
    const filtros = []; let uno = false, soloUno = false, limite = null, rango = null, orden = null, desc = false, accion = 'select', datos = null, conSelect = false;
    const q = {
      select(){ conSelect = true; return q; },
      eq(c,v){ filtros.push(r=> r[c] == v); return q; },
      neq(c,v){ filtros.push(r=> r[c] != v); return q; },
      lt(c,v){ filtros.push(r=> r[c] < v); return q; },
      lte(c,v){ filtros.push(r=> r[c] <= v); return q; },
      gt(c,v){ filtros.push(r=> r[c] > v); return q; },
      gte(c,v){ filtros.push(r=> r[c] >= v); return q; },
      in(c,v){ filtros.push(r=> v.includes(r[c])); return q; },
      ilike(c,v){ const t = String(v).replace(/%/g,'').toLowerCase(); filtros.push(r=> String(r[c]||'').toLowerCase().includes(t)); return q; },
      is(c,v){ filtros.push(r=> (r[c] === undefined ? null : r[c]) === v); return q; },
      or(){ return q; }, match(o){ Object.entries(o).forEach(([c,v])=> filtros.push(r=> r[c] == v)); return q; },
      order(c,o){ if(orden === null){ orden = c; desc = !!(o && o.ascending === false); } return q; },
      limit(n){ limite = n; return q; },
      range(a,b){ rango = [a,b]; return q; },
      single(){ uno = true; soloUno = true; return q; },
      maybeSingle(){ uno = true; return q; },
      insert(x){ accion = 'insert'; datos = x; log('insert', tabla, x); return q; },
      update(x){ accion = 'update'; datos = x; return q; },
      upsert(x, o){ accion = 'upsert'; datos = x; log('upsert', tabla, x); return q; },
      delete(){ accion = 'delete'; return q; },
      then(ok, fail){
        let r = (tablas[tabla] || []).filter(x=> filtros.every(f=> f(x)));
        if(accion === 'update'){ log('update', tabla, { datos, filas: r.map(x=>x.id || x.fecha) }); r.forEach(x=> Object.assign(x, datos)); }
        if(accion === 'delete'){ log('delete', tabla, r.map(x=>x.id)); }
        if(accion === 'insert'){ r = Array.isArray(datos) ? datos : [datos];
          if(tabla === 'fotos_catalogo'){ r = r.map(x=> ({ id: 100 + tablas.fotos_catalogo.length, ...x })); tablas.fotos_catalogo.push(...r); } }
        const generica = tabla === 'insumos' || tabla.startsWith('fin_') || tabla.startsWith('compras_') || tabla === 'pago_ligas' || tabla === 'avisos' || tabla === 'transferencias';
        if(accion === 'insert' && generica){ r = r.map((x, k)=> ({ ...x, id: 1000 + tablas[tabla].length + k })); tablas[tabla].push(...r); }
        if(accion === 'delete' && generica){ tablas[tabla] = tablas[tabla].filter(x=> !r.includes(x)); }
        if(accion === 'upsert' && tabla === 'fin_config'){ (Array.isArray(datos) ? datos : [datos]).forEach(x=>{ const y = tablas.fin_config.find(c=> c.clave === x.clave); if(y) Object.assign(y, x); else tablas.fin_config.push({ ...x }); }); }
        if(accion === 'insert' && tabla === 'productos_ocultos') tablas.productos_ocultos.push(...r);
        if(accion === 'delete' && tabla === 'productos_ocultos'){ tablas.productos_ocultos = tablas.productos_ocultos.filter(x=> !r.includes(x)); }
        if(accion === 'delete' && tabla === 'fotos_catalogo'){ tablas.fotos_catalogo = tablas.fotos_catalogo.filter(x=> !r.includes(x)); }
        // Compras: upsert por su llave (insumo_id, o lista_id + insumo_id)
        if(accion === 'upsert' && (tabla === 'compras_articulos' || tabla === 'compras_lista_items' || tabla === 'compras_equivalencias')){ const llave = x=> tabla === 'compras_articulos' ? String(x.insumo_id) : tabla === 'compras_equivalencias' ? x.clave : x.lista_id + '-' + x.insumo_id;
          r = (Array.isArray(datos) ? datos : [datos]).map(x=>{ const y = tablas[tabla].find(c=> llave(c) === llave(x)); if(y){ Object.assign(y, x); return y; } const n = { id: 2000 + tablas[tabla].length, ...x }; tablas[tabla].push(n); return n; }); }
        else if(accion === 'upsert'){ r = Array.isArray(datos) ? datos : [datos]; }
        if(orden) r = r.slice().sort((a,b)=> (a[orden] > b[orden] ? 1 : a[orden] < b[orden] ? -1 : 0) * (desc ? -1 : 1));
        if(limite) r = r.slice(0, limite);
        if(rango) r = r.slice(rango[0], rango[1] + 1);
        let data = uno ? (r[0] || null) : r;
        if(tabla === 'perfiles') data = soloUno ? { rol: window.__ROL || 'director' } : data;
        if(accion !== 'select' && !conSelect) data = null;
        const resp = { data: JSON.parse(JSON.stringify(data)), error: null };
        // LATENCIA=ms simula la red real (las respuestas llegan después, como en Supabase)
        return (window.__LATENCIA ? new Promise(r=> setTimeout(r, window.__LATENCIA)) : Promise.resolve()).then(()=> resp).then(ok, fail);
      }
    };
    return q;
  }

  window.supabase = { createClient(){ return {
    from: consulta,
    // Función validar-transferencia: respuesta fija según window.__TR (por defecto, "sí llegó")
    functions: { invoke(nombre, o){ const body = (o||{}).body || {}; log('funcion', nombre, { accion: body.accion, tipo: body.tipo, tam: (body.archivo||'').length > 0, fotos: body.archivos ? body.archivos.length : undefined });
      if(body.accion === 'ticket') return new Promise(res=> setTimeout(()=> res({ data: { lectura: JSON.parse(JSON.stringify(window.__TICKET || {})) }, error: null }), 30));
      const r = Object.assign({ id: 77, estado:'liquidada', monto: 450, ordenante:'ANA LOPEZ', banco_emisor_nombre:'BBVA', clave_rastreo:'MBAN01TEST', detalle:'Banxico confirma que sí llegó.' }, window.__TR || {});
      return new Promise(res=> setTimeout(()=> res({ data: r, error: null }), 30)); } },
    rpc(nombre, args){ log('rpc', nombre, args); const f = rpcs[nombre]; let rg = null;
      const res = ()=>{ let d = f ? JSON.parse(JSON.stringify(f(args||{}))) : null; if(rg && Array.isArray(d)) d = d.slice(rg[0], rg[1] + 1); return { data: d, error: null }; };
      const b = { order(){ return b; }, range(x, y){ rg = [x, y]; return b; }, then(ok, fail){ return Promise.resolve(res()).then(ok, fail); } };
      return b; },
    // Almacenamiento de fotos: solo anota lo que se sube o se borra
    storage: { from: (bucket) => ({
      upload(ruta, archivo, o){ log('subir', bucket, { ruta: ruta.replace(/\d{13}-[a-z0-9]+/, 'X'), tipo: o && o.contentType }); return Promise.resolve({ data:{ path: ruta }, error:null }); },
      getPublicUrl(ruta){ return { data:{ publicUrl: 'https://fotos.prueba/' + ruta } }; },
      createSignedUrl(ruta){ return Promise.resolve({ data:{ signedUrl: 'https://fotos.prueba/firmada/' + ruta }, error:null }); },
      remove(rutas){ log('borrar', bucket, rutas); return Promise.resolve({ data:[], error:null }); }
    }) },
    auth: {
      getSession: () => Promise.resolve({ data: { session: { user: { id:'u1' } } } }),
      onAuthStateChange(){}, signOut: () => Promise.resolve({}), signInWithPassword: () => Promise.resolve({ data:{}, error:null }),
      resetPasswordForEmail: () => Promise.resolve({ error:null }), updateUser: () => Promise.resolve({ error:null })
    }
  }; } };
})();

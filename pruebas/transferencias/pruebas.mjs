// ---------- Base de datos simulada ----------
const DB = { clientes:[], clientes_acceso:[], pago_ligas:[], pedidos:[], transferencias:[], avisos:[], perfiles:[{user_id:'u-dir', rol:'director'},{user_id:'u-colab', rol:'colaborador'}] };
let seq=100;
function q(t){ const f=[]; let op='select', payload=null, single=false, maybe=false, lim=null, ord=null;
  const run=()=>{ let r=DB[t].filter(x=>f.every(fn=>fn(x)));
    if(op==='insert'){ const ins=payload.map(x=>({id:++seq,...x})); DB[t].push(...ins); r=ins; }
    if(op==='update'){ r.forEach(x=>Object.assign(x,payload)); }
    if(ord) r=[...r].sort((a,b)=> (a[ord.k]>b[ord.k]?1:-1)*(ord.asc?1:-1));
    if(lim!=null) r=r.slice(0,lim); if(op!=='insert') r=r.map(x=>({...x}));
    if(single) return {data:r[0]||null,error:r[0]?null:{message:'no rows'}}; if(maybe) return {data:r[0]||null,error:null}; return {data:r,error:null}; };
  const b={ select(){return b}, eq(k,v){f.push(x=>x[k]===v);return b}, neq(k,v){f.push(x=>x[k]!==v);return b}, in(k,v){f.push(x=>v.includes(x[k]));return b}, gte(k,v){f.push(x=>x[k]>=v);return b},
    order(k,o){ord={k,asc:!o||o.ascending!==false};return b}, limit(n){lim=n;return b},
    insert(p){op='insert';payload=p;return b}, update(p){op='update';payload=p;return b}, single(){single=true;return b}, maybeSingle(){maybe=true;return b},
    then(res,rej){ return Promise.resolve(run()).then(res,rej);} }; return b; }
const USERS=[], STORAGE={}; globalThis.__ADMIN = { from:q, storage:{ from:(b)=>({ upload: async(ruta, bytes)=>{ STORAGE[b+'/'+ruta]=bytes.length; return {error:null}; }, download: async(ruta)=> STORAGE[b+'/'+ruta] ? {data:new Blob([new Uint8Array([65,65,65])]), error:null} : {data:null, error:{message:'no'}} }) }, auth:{getUser:async(t)=>({data:{user:t?{id: globalThis.__UID || 'u-colab'}:null}}),
    admin:{ createUser: async(o)=>{ if(USERS.some(u=>u.email===o.email)) return {data:null,error:{message:'already registered'}}; const u={id:'user-'+(USERS.length+1), email:o.email, password:o.password}; USERS.push(u); return {data:{user:u},error:null}; },
      updateUserById: async(id,o)=>{ const u=USERS.find(x=>x.id===id); if(!u) return {error:{message:'no user'}}; Object.assign(u,o); return {data:{user:u},error:null}; },
      listUsers: async()=>({data:{users:USERS}}) } },
  rpc: async(fn,a)=>{ if(fn!=='registrar_pago_folio') return {error:{message:'?'}};
    const t=DB.transferencias.find(x=>x.id===a.p_transferencia);
    if(DB.transferencias.some(x=>x!==t&&x.clave_rastreo===t.clave_rastreo&&(x.pedido_id||x.venta_id))) return {error:{message:'transferencias_un_solo_uso'}};
    let resto=a.p_monto; const ps=DB.pedidos.filter(p=>p.folio===a.p_folio);
    for(const p of ps){ const pag=(p.anticipo||0)+p.pagos.reduce((s,x)=>s+x.monto,0); const pone=Math.min(resto,Math.max(0,p.precio-pag)); if(pone>0){p.pagos.push({monto:pone}); resto-=pone;} }
    if(resto>0) ps[ps.length-1].pagos.push({monto:resto});
    t.pedido_id=ps[0].id; return {data:ps[0].id,error:null}; } };

// ---------- Banxico simulado (como el real: 307 + cookies, 5 datos exactos, límite) ----------
let BANXICO = [];            // transferencias reales: {clave, fecha(op, AAAA-MM-DD), emisor, receptor, cuenta, monto, ordenante, modo?}
let LIMITE = Infinity, consultas = 0, log = [];
const sinCep = (x)=>`<html>Informaci&oacute;n del estado del pago Lo sentimos, por el momento no es posible generar el CEP. Con la información proporcionada se identificó el siguiente pago: <table><tr><td>Clave de Rastreo</td><td>${x.clave}</td></tr><tr><td>Estado del pago en Banxico</td><td>${x.modo}</td></tr><tr><td>Fecha y hora de recepción</td><td>x</td></tr><tr><td>Monto</td><td>${x.monto}</td></tr></table></html>`;
// ---------- IA simulada ----------
let IA = {}, IA_FALLA = {};   // IA_FALLA[modelo] = 'vacio' | 'error'
globalThis.fetch = async (url, o={})=>{ url=String(url); const H=new Headers(o.headers||{});
  if(url.includes('anthropic')){ const m=JSON.parse(o.body).model;
    if(IA_FALLA[m]==='error') return { ok:false, status:400, json: async()=>({error:{message:'falla '+m}}) };
    if(IA_FALLA[m]==='vacio') return { ok:true, json: async()=>({content:[], stop_reason:'end_turn'}) };
    return { ok:true, json: async()=>({content:[{text:'```json\n'+JSON.stringify(IA)+'\n```'}]}) }; }
  const cookie = H.get('cookie')||'';
  const resp=(status, body, headers={})=>({ status, ok:status<300, headers:{ get:k=>headers[k.toLowerCase()]||null, getSetCookie:()=>headers['set-cookie']||[] }, text:async()=>body, body:{cancel:async()=>{}} });
  if(url.includes('valida.do')){
    if(!cookie.includes('TS=1')) return resp(307,'',{location:url,'set-cookie':['TS=1; Path=/']});
    consultas++; const p=new URLSearchParams(o.body); log.push(p.get('fecha')+' '+p.get('emisor')+'→'+p.get('receptor')+' '+p.get('cuenta').slice(-4)+' $'+p.get('monto'));
    if(consultas>LIMITE) return resp(200,'<html>Error La imagen de seguridad no fue ingresada correctamente. Favor de validar.</html>');
    const [d,m,a]=p.get('fecha').split('-');
    const x=BANXICO.find(t=>(p.get('tipoCriterio')==='R' ? t.referencia : t.clave)===p.get('criterio')&&t.fecha===`${a}-${m}-${d}`&&t.emisor===p.get('emisor')&&t.receptor===p.get('receptor')&&t.cuenta===p.get('cuenta')&&Math.abs(t.monto-Number(p.get('monto')))<0.001);
    if(!x) return resp(200,'<html>Error [BE] No se encontró ningún pago con la información proporcionada. Verifique e intente nuevamente.</html>');
    if(x.modo) return resp(200, sinCep(x));
    return resp(200,'<div>Descargar CEP</div><a href="descarga.do?formato=XML">XML</a>',{'set-cookie':['JSESSIONID=abc; path=/']});
  }
  if(url.includes('descarga.do')){
    if(!cookie.includes('JSESSIONID=abc')) return resp(200,'<html>sesión expirada</html>');
    const x=BANXICO[BANXICO.length-1]; const u=log[log.length-1];
    const hit=BANXICO.find(t=>u.includes(t.fecha.split('-').reverse().join('-'))&&u.includes('$'+t.monto.toFixed(2)))||x;
    return resp(200,`<?xml version="1.0"?><SPEI_Tercero FechaOperacion="${hit.fecha}" Hora="18:24:42" claveRastreo="${hit.clave}"><Beneficiario BancoReceptor="X" Nombre="Y" TipoCuenta="40" Cuenta="${hit.cuenta}" RFC="NA" Concepto="pago" IVA="0.00" MontoPago="${hit.monto.toFixed(2)}"/><Ordenante BancoEmisor="BANCO" Nombre="${hit.ordenante||'NA'}" TipoCuenta="40" Cuenta="NA" RFC="NA"/></SPEI_Tercero>`);
  }
  if(url.includes('instituciones')) return resp(200,'[]');
  throw new Error('fetch no simulado '+url); };

const env={ CLABE_DEPOSITOS:'072730013832057231', CLABES_EXTRA:'002180001234567891, 012180009876543210, 4189 1234 5678 0001, 5204 1655 1234 7997, 4152 3131 0000 0002', ANTHROPIC_API_KEY:'x' };
let handler; globalThis.Deno={ env:{get:k=>env[k]}, serve:h=>{handler=h} };
await import('./f.mts');
const call = async (b, auth=true)=> { const r=await handler(new Request('http://x',{method:'POST', headers: auth?{Authorization:'Bearer tok'}:{}, body:JSON.stringify(b)})); return r.json(); };
const A=[{archivo:'AAAA',tipo:'image/jpeg'}];
let fallas=0; const ok=(nombre, cond, extra='')=>{ console.log((cond?'  OK   ':'  FALLA')+' '+nombre+(cond?'':'  → '+extra)); if(!cond) fallas++; };
const reset=()=>{ consultas=0; log=[]; LIMITE=Infinity; IA_FALLA={}; };
const hoy=new Date().toLocaleDateString('en-CA',{timeZone:'America/Mazatlan'});
console.log('hoy =', hoy);

// ===== CAJA =====
console.log('\nCAJA (validar)');
reset();
BANXICO=[{clave:'50113310TRANSBPI17631230', fecha:'2026-11-30', emisor:'40137', receptor:'40002', cuenta:'5204165512347997', monto:350, ordenante:'JOSE PABLO FELIX'}];
IA={es_comprobante:true, clave_rastreo:'50113310TRANSBPI17631230', fecha_operacion:'27/11/2026', hora:'18:24', monto:'$350⁰⁰', banco_origen:'BanCoppel', banco_destino:'BANAMEX', cuenta_destino_ultimos:'*7997', nombre_beneficiario:'ALBA JOSEFINA GRIJALVA FOX'};
let r=await call({accion:'validar', archivos:A, monto_esperado:350});
ok('BanCoppel→tarjeta Banamex, viernes 6:24 pm, Banxico la tiene el lunes', r.estado==='liquidada' && r.monto===350 && r.fecha==='2026-11-30' && r.cuenta_destino==='5204165512347997@40002', JSON.stringify(r)+' '+log);
ok('  ...con pocas consultas a Banxico', consultas<=2, consultas+' '+log);

reset(); DB.transferencias.length=0;
BANXICO[0].fecha='2026-11-27';
r=await call({accion:'validar', archivos:A, monto_esperado:350});
ok('misma, registrada el mismo viernes', r.estado==='liquidada' && r.fecha==='2026-11-27' && consultas===1, JSON.stringify(r));

reset(); r=await call({accion:'validar', archivos:A, monto_esperado:350});
ok('subirla otra vez sin haber cobrado: reusa la confirmada, sin consultar', r.estado==='liquidada' && consultas===0, JSON.stringify(r));
DB.transferencias.forEach(t=>{ if(t.clave_rastreo==='50113310TRANSBPI17631230') t.venta_id=9; });
reset(); r=await call({accion:'validar', archivos:A, monto_esperado:350});
ok('ya cobrada: comprobante repetido', r.duplicada===true, JSON.stringify(r));

reset(); DB.transferencias.length=0;
DB.transferencias.push({id:5, clave_rastreo:'50113310TRANSBPI17631230', estado:'manual', detalle:'No se leyó: monto. Revísala a mano.'});
r=await call({accion:'validar', archivos:A, monto_esperado:350});
ok('antes falló (registro viejo): se vuelve a leer y confirma', r.estado==='liquidada' && r.id!==5, JSON.stringify(r));

reset(); DB.transferencias.length=0;
IA={...IA, monto:null}; r=await call({accion:'validar', archivos:A, monto_esperado:350});
ok('no se lee el monto: valida con el esperado', r.estado==='liquidada' && r.monto===350, JSON.stringify(r));
reset(); DB.transferencias.length=0;
r=await call({accion:'validar', archivos:A, monto_esperado:300});
ok('no se lee el monto y el esperado no coincide: pide foto del monto', r.estado==='manual' && (r.faltan||[]).includes('el monto'), JSON.stringify(r));

reset(); DB.transferencias.length=0;
IA={...IA, monto:'$350.00'}; BANXICO[0].monto=150; IA.monto='$150.00';
r=await call({accion:'validar', archivos:A, monto_esperado:350});
ok('depositó menos (150 de 350): llegó, regresa el monto real para que la caja lo marque', r.estado==='liquidada' && r.monto===150, JSON.stringify(r));
BANXICO[0].monto=350; IA.monto='$350.00';

reset(); DB.transferencias.length=0;
IA={...IA, cuenta_destino_ultimos:'1234'}; r=await call({accion:'validar', archivos:A, monto_esperado:350});
ok('a otra cuenta', r.estado==='otra_cuenta', JSON.stringify(r));
IA.cuenta_destino_ultimos='7997';

reset(); DB.transferencias.length=0;
IA={...IA, clave_rastreo:null}; r=await call({accion:'validar', archivos:A, monto_esperado:350});
ok('sin clave de rastreo: dice qué falta', r.estado==='manual' && (r.faltan||[]).join()==='la clave de rastreo (o el número de referencia)', JSON.stringify(r));
IA.clave_rastreo='50113310TRANSBPI17631230';

reset(); DB.transferencias.length=0;
IA={...IA, clave_rastreo:'2026120140044B36L00', banco_origen:'Scotiabank'}; r=await call({accion:'validar', archivos:A, monto_esperado:350});
ok('Scotiabank con la clave cortada en la foto: dice que está cortada, sin gastar consultas a Banxico', r.estado==='manual' && /completa/.test((r.faltan||[]).join()) && /B36L00/.test(r.detalle), JSON.stringify(r));
IA={...IA, clave_rastreo:'2026120140044B36L00...', banco_origen:'BBVA'}; reset(); DB.transferencias.length=0; r=await call({accion:'validar', archivos:A, monto_esperado:350});
ok('clave con "..." al final: también se marca como cortada', r.estado==='manual' && /cortada/.test(r.detalle), JSON.stringify(r));
IA.clave_rastreo='50113310TRANSBPI17631230'; delete IA.banco_origen;

{ const ayer=new Date(Date.now()-864e5).toLocaleDateString('en-CA',{timeZone:'America/Mazatlan'});
  const guardado={...IA};
  BANXICO.push({clave:'085909406324333561', fecha:ayer, emisor:'40002', receptor:'40072', cuenta:'072730013832057231', monto:1460});
  IA={es_comprobante:true, clave_rastreo:'085909406324333561', fecha_operacion:null, monto:'$1,460.00', banco_origen:'Banamex', cuenta_destino_ultimos:'**231'};
  reset(); DB.transferencias.length=0; r=await call({accion:'validar', archivos:A, monto_esperado:1460});
  ok('comprobante SIN fecha (Banamex): la busca con hoy, ayer y antier y la confirma', r.estado==='liquidada', JSON.stringify(r));
  IA={...IA, clave_rastreo:'085909406324339999'}; reset(); DB.transferencias.length=0; r=await call({accion:'validar', archivos:A, monto_esperado:1460});
  ok('sin fecha y no aparece: dice que buscó con hoy, ayer y antier', r.estado==='no_encontrada' && /antier/.test(r.detalle), JSON.stringify(r));
  IA=guardado; }

reset(); DB.transferencias.length=0;
BANXICO.push({clave:'BNET123', fecha:'2026-11-27', emisor:'40072', receptor:'40072', cuenta:'072730013832057231', monto:200});
IA={es_comprobante:true, clave_rastreo:'BNET123', fecha_operacion:'2026-11-27', monto:'200', banco_origen:'Banorte', banco_destino:'Banorte', cuenta_destino_ultimos:'7231'};
r=await call({accion:'validar', archivos:A, monto_esperado:200});
ok('Banorte a Banorte: a mano (no pasa por Banxico)', r.estado==='manual' && /mismo banco/.test(r.detalle) && consultas===0, JSON.stringify(r));

reset(); DB.transferencias.length=0; IA_FALLA={'claude-haiku-5-5':'vacio'};
IA={es_comprobante:true, clave_rastreo:'50113310TRANSBPI17631230', fecha_operacion:'2026-11-27', monto:'$350', banco_origen:'BanCoppel', banco_destino:'Banamex', cuenta_destino_ultimos:'7997'};
r=await call({accion:'validar', archivos:A, monto_esperado:350});
ok('la IA rápida regresa vacío: lee la de respaldo', r.estado==='liquidada', JSON.stringify(r));
reset(); IA_FALLA={'claude-haiku-5-5':'error','claude-sonnet-5-5':'error'};
r=await call({accion:'validar', archivos:A, monto_esperado:350});
ok('fallan las dos IA: se guarda la foto para revisar a mano', r.estado==='manual' && /No se pudo leer/.test(r.detalle) && (r.archivos||[]).length===1, JSON.stringify(r));

reset(); DB.transferencias.length=0; LIMITE=0;
r=await call({accion:'validar', archivos:A, monto_esperado:350});
ok('Banxico pone límite: no dice "no llegó", dice esperar', r.estado==='no_encontrada' && /esperar/.test(r.detalle) && consultas===1, JSON.stringify(r));
reset(); r=await call({accion:'reintentar', id:r.id});
ok('  ..."Volver a revisar" después: confirma', r.estado==='liquidada', JSON.stringify(r));

reset(); DB.transferencias.length=0;
BANXICO[0].modo='Liquidado';
r=await call({accion:'validar', archivos:A, monto_esperado:350});
ok('Banxico identifica el pago (liquidado) sin dar el CEP: cuenta como llegó', r.estado==='liquidada', JSON.stringify(r));
reset(); DB.transferencias.length=0; BANXICO[0].modo='En proceso';
r=await call({accion:'validar', archivos:A, monto_esperado:350});
ok('Banxico: en proceso → no se cobra todavía', r.estado==='no_encontrada' && /EN PROCESO/.test(r.detalle), JSON.stringify(r));
reset(); DB.transferencias.length=0; BANXICO[0].modo='Devuelto';
r=await call({accion:'validar', archivos:A, monto_esperado:350});
ok('Banxico: devuelta → no se cobra', r.estado==='no_encontrada' && /DEVUELTA/.test(r.detalle), JSON.stringify(r));
delete BANXICO[0].modo;

reset(); DB.transferencias.length=0;
BANXICO.push({clave:'NU12345', fecha:'2026-11-26', emisor:'40638', receptor:'40072', cuenta:'072730013832057231', monto:480});
IA={es_comprobante:true, clave_rastreo:'NU12345', fecha_operacion:'2026-11-26', monto:480, banco_origen:'Nu', banco_destino:'Banorte', cuenta_destino_ultimos:'7231'};
r=await call({accion:'validar', archivos:A, monto_esperado:480});
ok('desde Nu (clave 40638)', r.estado==='liquidada' && r.banco_emisor==='40638', JSON.stringify(r)+log);

reset(); DB.transferencias.length=0;
BANXICO.push({clave:'XYZ999', fecha:'2026-11-26', emisor:'40014', receptor:'40072', cuenta:'072730013832057231', monto:90});
IA={es_comprobante:true, clave_rastreo:'XYZ999', fecha_operacion:'2026-11-26', monto:90, banco_origen:null, banco_destino:'Banorte', cuenta_destino_ultimos:'7231'};
r=await call({accion:'validar', archivos:A, monto_esperado:90});
ok('no dice de qué banco salió: lo encuentra probando (Santander)', r.estado==='liquidada' && r.banco_emisor==='40014' && consultas<=10, JSON.stringify(r)+' '+consultas);

reset(); r=await call({accion:'validar', archivos:A}, false);
ok('sin sesión: rechaza', /sesión/.test(r.error||''), JSON.stringify(r));

// ===== LIGA DE CAJA (venta) =====
console.log('\nLIGA DE CAJA (venta)');
reset(); DB.transferencias.length=0;
DB.pago_ligas.push({id:1, token:'tok_ventaventaventaventa1', tipo:'venta', monto:60, detalle:[{descripcion:'Cupcake Limón', precio:60}], intentos:0, activa:true, estado:'pendiente'});
BANXICO.push({clave:'MBAN01002611300058171397', fecha:hoy, emisor:'40012', receptor:'40072', cuenta:'072730013832057231', monto:60, ordenante:'JOSE PABLO'});
IA={es_comprobante:true, clave_rastreo:'MBAN01002611300058171397', fecha_operacion:hoy, hora:'13:25', monto:'$ 60.00', banco_origen:null, banco_destino:'Cuenta Banorte', cuenta_destino_ultimos:'•7231', concepto:'cupcake'};
r=await call({accion:'liga_pagar', token:'tok_ventaventaventaventa1', archivos:A}, false);
ok('BBVA $60 (sin banco escrito, fecha lunes) → pagado', r.resultado?.estado==='ok' && DB.pago_ligas[0].estado==='pagada', JSON.stringify(r.resultado)+' '+log);
r=await call({accion:'liga_ver', token:'tok_ventaventaventaventa1'}, false);
ok('  ...la liga ya aparece pagada', r.falta===0, JSON.stringify(r));

DB.pago_ligas.push({id:2, token:'tok_venta2venta2venta2ve', tipo:'venta', monto:60, detalle:[], intentos:0, activa:true, estado:'pendiente'});
reset(); r=await call({accion:'liga_pagar', token:'tok_venta2venta2venta2ve', archivos:A}, false);
ok('otra liga con el mismo comprobante → ya se usó', r.resultado?.estado==='mal' && /ya se us/.test(r.resultado.texto), JSON.stringify(r.resultado));

DB.pago_ligas.push({id:3, token:'tok_venta3venta3venta3ve', tipo:'venta', monto:350, detalle:[], intentos:0, activa:true, estado:'pendiente'});
BANXICO.push({clave:'MBAN0200', fecha:hoy, emisor:'40012', receptor:'40072', cuenta:'072730013832057231', monto:150});
IA={...IA, clave_rastreo:'MBAN0200', fecha_operacion:hoy, monto:'$150.00'};
reset(); r=await call({accion:'liga_pagar', token:'tok_venta3venta3venta3ve', archivos:A}, false);
ok('depositó 150 de 350 → le dice la diferencia', r.resultado?.estado==='mal' && /\$150/.test(r.resultado.texto) && /\$350/.test(r.resultado.texto), JSON.stringify(r.resultado));

DB.pago_ligas.push({id:4, token:'tok_venta4venta4venta4ve', tipo:'venta', monto:80, detalle:[], intentos:0, activa:true, estado:'pendiente'});
IA={...IA, clave_rastreo:'MBAN0300', fecha_operacion:hoy, monto:'$80.00'};
reset(); r=await call({accion:'liga_pagar', token:'tok_venta4venta4venta4ve', archivos:A}, false);
ok('todavía no aparece en Banxico → espera', r.resultado?.estado==='espera', JSON.stringify(r.resultado));
IA={...IA, clave_rastreo:'MBAN0400', fecha_operacion:'2026-11-01', monto:'$80.00'};
BANXICO.push({clave:'MBAN0400', fecha:'2026-11-02', emisor:'40012', receptor:'40072', cuenta:'072730013832057231', monto:80});
reset(); r=await call({accion:'liga_pagar', token:'tok_venta4venta4venta4ve', archivos:A}, false);
ok('transferencia vieja (1 nov) → no es de hoy', r.resultado?.estado==='mal' && /no es de hoy/.test(r.resultado.texto), JSON.stringify(r.resultado));
IA={...IA, clave_rastreo:null, fecha_operacion:null};
reset(); r=await call({accion:'liga_pagar', token:'tok_venta4venta4venta4ve', archivos:A}, false);
ok('no se ven clave y fecha → le dice al cliente qué falta', r.resultado?.estado==='mal' && /clave de rastreo \(o el número de referencia\) y la fecha/.test(r.resultado.texto), JSON.stringify(r.resultado));

// ===== LIGA DE PEDIDO =====
console.log('\nLIGA DE PEDIDO');
DB.pedidos.push({id:10, folio:77, created_at:'2026-11-26T18:00:00Z', nombre_cliente:'Mariana López', categoria:'pastel', tamano_o_sabor:'mediano', sabor:'chocolate', precio:650, anticipo:0, pagos:[]},
                {id:11, folio:77, created_at:'2026-11-26T18:00:00Z', nombre_cliente:'Mariana López', categoria:'cupcake', sabor:'Vainilla x6', precio:300, anticipo:0, pagos:[]});
DB.pago_ligas.push({id:20, token:'tok_pedidopedidopedido12', tipo:'pedido', folio:77, creada_por:'u-colab', intentos:0, activa:true, estado:'pendiente'});
BANXICO.push({clave:'MBANP1', fecha:'2026-11-27', emisor:'40012', receptor:'40072', cuenta:'072730013832057231', monto:700, ordenante:'MARIANA LOPEZ'});
IA={es_comprobante:true, clave_rastreo:'MBANP1', fecha_operacion:'2026-11-27', monto:700, banco_origen:'BBVA', banco_destino:'Banorte', cuenta_destino_ultimos:'7231'};
reset(); r=await call({accion:'liga_pagar', token:'tok_pedidopedidopedido12', archivos:A}, false);
ok('anticipo $700 de $950 → registrado, faltan $250', r.resultado?.estado==='ok' && /250/.test(r.resultado.texto) && r.falta===250, JSON.stringify(r.resultado));
BANXICO.push({clave:'MBANP2', fecha:'2026-11-28', emisor:'40012', receptor:'40072', cuenta:'072730013832057231', monto:300, ordenante:'MARIANA LOPEZ'});
IA={...IA, clave_rastreo:'MBANP2', fecha_operacion:'2026-11-28', monto:300};
reset(); r=await call({accion:'liga_pagar', token:'tok_pedidopedidopedido12', archivos:A}, false);
ok('segundo pago $300 → pagó $50 de más', r.resultado?.estado==='ok' && /50 de más/.test(r.resultado.texto) && r.falta===0, JSON.stringify(r.resultado));
ok('  ...avisos a quien mandó la liga', DB.avisos.filter(a=>a.para==='u-colab'&&a.tipo==='info').length===2, JSON.stringify(DB.avisos));

DB.pedidos.push({id:12, folio:78, created_at:'2026-11-28T18:00:00Z', nombre_cliente:'Ana Ruiz', categoria:'pastel', tamano_o_sabor:'chico', sabor:'pistache', precio:500, anticipo:0, pagos:[]});
DB.pago_ligas.push({id:21, token:'tok_pedido2pedido2pedido', tipo:'pedido', folio:78, creada_por:'u-colab', intentos:0, activa:true, estado:'pendiente'});
BANXICO.push({clave:'MBANVIEJA', fecha:'2026-11-20', emisor:'40012', receptor:'40072', cuenta:'072730013832057231', monto:500});
IA={...IA, clave_rastreo:'MBANVIEJA', fecha_operacion:'2026-11-20', monto:500};
reset(); r=await call({accion:'liga_pagar', token:'tok_pedido2pedido2pedido', archivos:A}, false);
ok('transferencia anterior al pedido → no se registra sola, aviso a revisar', r.resultado?.estado==='revision' && DB.avisos.some(a=>/ANTERIOR/.test(a.texto)) && r.falta===500, JSON.stringify(r.resultado));
IA={...IA, clave_rastreo:'MBANP1', fecha_operacion:'2026-11-27', monto:700};
reset(); r=await call({accion:'liga_pagar', token:'tok_pedido2pedido2pedido', archivos:A}, false);
ok('comprobante de otro pedido → ya se usó', r.resultado?.estado==='mal' && /ya se us/.test(r.resultado.texto), JSON.stringify(r.resultado));
reset(); r=await call({accion:'liga_pagar', token:'tok_maltokenmaltokenmalt', archivos:A}, false);
ok('liga inválida', /ya no es válida/.test(r.error||''), JSON.stringify(r));

// ===== REVISAR PENDIENTES =====
console.log('\nREVISAR PENDIENTES');
DB.transferencias.push({id:700, clave_rastreo:'PEND1', fecha:'2026-11-27', monto:120, banco_emisor:'40012', cuenta_destino:'072730013832057231', estado:'no_encontrada'});
BANXICO.push({clave:'PEND1', fecha:'2026-11-30', emisor:'40012', receptor:'40072', cuenta:'072730013832057231', monto:120});
reset(); r=await call({accion:'revisar'});
console.log(log, DB.transferencias.filter(t=>t.estado==="no_encontrada").map(t=>[t.id,t.clave_rastreo,t.fecha,t.detalle])); ok('revisar: la pendiente ya aparece (con fecha del lunes)', r.cambios?.some(c=>c.id===700&&c.ahora==='liquidada'), JSON.stringify(r));


// ===== FIN DE SEMANA (fecha de operación todavía no llega) =====
console.log('\nFIN DE SEMANA');
DB.pago_ligas.push({id:30, token:'tok_findefindefindefinde1', tipo:'venta', monto:60, detalle:[], intentos:0, activa:true, estado:'pendiente'});
const manana = new Date(Date.now()+864e5).toLocaleDateString('en-CA',{timeZone:'America/Mazatlan'});
IA={es_comprobante:true, clave_rastreo:'MBANFUT1', fecha_operacion:manana, monto:'$60.00', banco_origen:null, banco_destino:'Banorte', cuenta_destino_ultimos:'7231'};
reset(); r=await call({accion:'liga_pagar', token:'tok_findefindefindefinde1', archivos:A}, false);
const fila = DB.transferencias.find(t=>t.clave_rastreo==='MBANFUT1');
ok('liga caja, fecha de mañana y Banxico aún no la da → a revisar en la app (no "espera")', r.resultado?.estado==='revision' && fila?.estado==='manual' && /registra el/.test(fila.detalle), JSON.stringify(r.resultado)+' '+JSON.stringify(fila));
IA={...IA, clave_rastreo:'MBANFUT2'}; reset(); r=await call({accion:'validar', archivos:A, monto_esperado:60});
ok('caja directa: igual, "Revisar a mano" con el motivo', r.estado==='manual' && /fin de semana/.test(r.detalle), JSON.stringify(r));
// llega el día: se marca la fila como de hoy y Banxico ya la tiene
fila.fecha = hoy; DB.transferencias.filter(t=>t.clave_rastreo==='MBANFUT1').forEach(t=>t.fecha=hoy);
BANXICO.push({clave:'MBANFUT1', fecha:hoy, emisor:'40012', receptor:'40072', cuenta:'072730013832057231', monto:60});
reset(); r=await call({accion:'revisar'});
ok('ese día, "Revisar transferencias" la confirma sola', DB.transferencias.filter(t=>t.clave_rastreo==='MBANFUT1').every(t=>t.estado==='liquidada'), JSON.stringify(r));


// ===== CUENTAS DE CLIENTES =====
console.log('\nCUENTAS DE CLIENTES');
DB.clientes.push({id:1, nombre:'Juanita', apellido:'Pérez', telefono:'667 123 4567', user_id:null}, {id:2, nombre:'Juana', telefono:'+52 6671234567', user_id:null});
const futuro=new Date(Date.now()+864e5).toISOString(), pasado=new Date(Date.now()-864e5).toISOString();
DB.clientes_acceso.push({token:'acc_aaaaaaaaaaaaaaaaaaaaaaaaaaaa', cliente_id:1, expira:futuro, usado_at:null},
  {token:'acc_vencidovencidovencidovencid', cliente_id:1, expira:pasado, usado_at:null},
  {token:'acc_bbbbbbbbbbbbbbbbbbbbbbbbbbbb', cliente_id:2, expira:futuro, usado_at:null});
r=await call({accion:'cuenta_ver', token:'acc_aaaaaaaaaaaaaaaaaaaaaaaaaaaa'}, false);
ok('ver liga: nombre y sin cuenta', r.nombre==='Juanita' && r.tiene_cuenta===false && /4567/.test(r.telefono), JSON.stringify(r));
r=await call({accion:'cuenta_activar', token:'acc_aaaaaaaaaaaaaaaaaaaaaaaaaaaa', password:'123'}, false);
ok('contraseña corta: rechaza', /6 caracteres/.test(r.error||''), JSON.stringify(r));
r=await call({accion:'cuenta_activar', token:'acc_aaaaaaaaaaaaaaaaaaaaaaaaaaaa', password:'secreta1'}, false);
ok('activar: crea usuario y liga al cliente', r.ok && USERS[0].email==='6671234567@clientes.conniereposteria.com' && DB.clientes[0].user_id==='user-1', JSON.stringify(r)+JSON.stringify(USERS));
r=await call({accion:'cuenta_activar', token:'acc_aaaaaaaaaaaaaaaaaaaaaaaaaaaa', password:'otra1234'}, false);
ok('la misma liga no sirve dos veces', /ya no es válida/.test(r.error||''), JSON.stringify(r));
r=await call({accion:'cuenta_ver', token:'acc_vencidovencidovencidovencid'}, false);
ok('liga vencida', /ya no es válida/.test(r.error||''), JSON.stringify(r));
r=await call({accion:'cuenta_ver', token:'acc_bbbbbbbbbbbbbbbbbbbbbbbbbbbb'}, false);
ok('otro registro con el mismo número: ya tiene cuenta', r.tiene_cuenta===true, JSON.stringify(r));
r=await call({accion:'cuenta_activar', token:'acc_bbbbbbbbbbbbbbbbbbbbbbbbbbbb', password:'nueva999'}, false);
ok('olvidó contraseña (liga nueva): cambia la contraseña, no crea otro usuario', r.ok && USERS.length===1 && USERS[0].password==='nueva999', JSON.stringify(USERS));


// ===== COMPROBANTES GUARDADOS Y PAGO DESDE MI CUENTA =====
console.log('\nCOMPROBANTES GUARDADOS / PAGAR DESDE MI CUENTA');
ok('cada comprobante subido queda guardado en la carpeta privada', DB.transferencias.filter(t=>t.id).every(t=>!t.estado || t.estado==='otra_cuenta' || (t.archivos||[]).length>=0) && Object.keys(STORAGE).length >= 10 && Object.keys(STORAGE).every(k=>k.startsWith('comprobantes/')), Object.keys(STORAGE).length+'');
reset(); IA={es_comprobante:true, clave_rastreo:'MBANDOS', fecha_operacion:hoy, monto:'$50', banco_origen:'BBVA', banco_destino:'Banorte', cuenta_destino_ultimos:'7231'};
r=await call({accion:'validar', archivos:[{archivo:'QUJD',tipo:'image/jpeg'},{archivo:'REVG',tipo:'application/pdf'}], monto_esperado:50});
ok('dos fotos → dos archivos guardados', (r.archivos||[]).length===2 && /\.pdf$/.test(r.archivos[1]), JSON.stringify(r.archivos));
DB.pedidos.push({id:40, folio:90, created_at:'2026-11-28T18:00:00Z', nombre_cliente:'Juanita Pérez', telefono:'6671234567', cliente_id:1, categoria:'pastel', tamano_o_sabor:'chico', sabor:'pistache', precio:500, anticipo:0, pagos:[]});
DB.pedidos.push({id:41, folio:91, created_at:'2026-11-28T18:00:00Z', nombre_cliente:'Otra', telefono:'6670000000', cliente_id:99, categoria:'pastel', precio:400, anticipo:0, pagos:[]});
globalThis.__UID='user-1';
r=await call({accion:'cuenta_pagar', folio:90});
const ligaCliente = DB.pago_ligas.find(l=>l.folio===90);
ok('Mi cuenta → pagar su pedido: crea la liga', !!r.token && ligaCliente && ligaCliente.token===r.token, JSON.stringify(r));
const r2=await call({accion:'cuenta_pagar', folio:90});
ok('  ...la segunda vez usa la misma liga', r2.token===r.token && DB.pago_ligas.filter(l=>l.folio===90).length===1, JSON.stringify(r2));
r=await call({accion:'cuenta_pagar', folio:91});
ok('no puede pagar (ni ver) un pedido de otra persona', /no está en tu cuenta/.test(r.error||''), JSON.stringify(r));
globalThis.__UID='user-sin-cuenta'; r=await call({accion:'cuenta_pagar', folio:90});
ok('usuario sin cuenta de cliente', /No encontramos/.test(r.error||''), JSON.stringify(r));
globalThis.__UID=null;
IA={es_comprobante:true, clave_rastreo:'MBANNOAPARECE', fecha_operacion:hoy, monto:'$300', banco_origen:'BBVA', banco_destino:'Banorte', cuenta_destino_ultimos:'7231'};
const avAntes=DB.avisos.length;
reset(); r=await call({accion:'liga_pagar', token:ligaCliente.token, archivos:A}, false);
ok('pedido: Banxico aún no la da → el cliente ve "espera" y les llega aviso para revisar a mano', r.resultado?.estado==='espera' && DB.avisos.length>avAntes && DB.avisos.some(a=>a.tipo==='revisar'&&/todavía no confirma/.test(a.texto)), JSON.stringify(r.resultado));
const avMedio=DB.avisos.length;
reset(); r=await call({accion:'liga_pagar', token:ligaCliente.token, archivos:A}, false);
ok('  ...si lo vuelve a subir, no repite el aviso', DB.avisos.length===avMedio, DB.avisos.length+' vs '+avMedio);


// ===== NUEVO: referencia, mismo banco, volver a leer =====
console.log('\nREFERENCIA / MISMO BANCO / VOLVER A LEER');
globalThis.__UID='u-dir';
reset(); DB.transferencias.length=0;
BANXICO=[{clave:'SANT2026XYZ', referencia:'1234567', fecha:'2026-12-02', emisor:'40014', receptor:'40072', cuenta:'072730013832057231', monto:1600, ordenante:'ANA'}];
IA={es_comprobante:true, clave_rastreo:null, referencia_numerica:'1234567', fecha_operacion:'2026-12-02', monto:'$1,600.00', banco_origen:'Santander', banco_destino:'Banorte', cuenta_destino_ultimos:'7231'};
r=await call({accion:'validar', archivos:A, monto_esperado:1600});
ok('Santander sin clave de rastreo pero con número de referencia: Banxico la confirma', r.estado==='liquidada', JSON.stringify(r)+' '+log);
ok('  ...guarda la clave de rastreo que da Banxico', r.clave_rastreo==='SANT2026XYZ', JSON.stringify(r));
// El mismo comprobante (sin clave, con referencia) se sube otra vez: no se crea otro registro confirmado
{ const id1=r.id, n1=DB.transferencias.length; reset();
  r=await call({accion:'validar', archivos:A, monto_esperado:1600});
  ok('mismo comprobante con referencia subido otra vez: usa el mismo registro', r.id===id1 && DB.transferencias.length===n1 && !r.duplicada, JSON.stringify(r)+' n='+DB.transferencias.length);
  ok('  ...sin volver a preguntar a Banxico', consultas===0, consultas+' '+log);
  DB.transferencias.find(t=>t.id===id1).pedido_id=999; reset();
  r=await call({accion:'validar', archivos:A, monto_esperado:1600});
  ok('  ...y si ya pagó un pedido, sale "comprobante repetido"', r.duplicada===true && DB.transferencias.length===n1, JSON.stringify(r));
  // Registro viejo (antes de este arreglo): confirmado sin clave guardada y con fecha de Banxico (lunes) distinta a la del comprobante
  reset(); DB.transferencias.length=0;
  DB.transferencias.push({ id:++seq, estado:'liquidada', clave_rastreo:null, monto:1600, fecha:'2026-12-03', pedido_id:777, lectura:{ referencia_numerica:'01234567'.slice(1) } });
  r=await call({accion:'validar', archivos:A, monto_esperado:1600});
  ok('  ...también con registros viejos sin clave guardada', r.duplicada===true && DB.transferencias.length===1 && consultas===0, JSON.stringify(r)+' '+log);
  // Otro pago distinto con el mismo monto pero otra referencia: sí se revisa normal
  reset(); DB.transferencias.length=0;
  DB.transferencias.push({ id:++seq, estado:'liquidada', clave_rastreo:null, monto:1600, fecha:'2026-12-02', pedido_id:777, lectura:{ referencia_numerica:'7654321' } });
  r=await call({accion:'validar', archivos:A, monto_esperado:1600});
  ok('  ...otro pago con el mismo monto y otra referencia no se confunde', r.estado==='liquidada' && !r.duplicada && DB.transferencias.length===2, JSON.stringify(r));
}

reset(); DB.transferencias.length=0;
IA={es_comprobante:true, clave_rastreo:null, fecha_operacion:'2026-12-03', monto:'$350.00', banco_origen:'Banorte', banco_destino:'Banorte', cuenta_destino_ultimos:'7231'};
r=await call({accion:'validar', archivos:A, monto_esperado:350});
ok('Banorte → Banorte sin clave: dice "mismo banco", no pide otra foto', r.estado==='manual' && /mismo banco/.test(r.detalle) && !(r.faltan||[]).length && consultas===0, JSON.stringify(r));

reset(); DB.transferencias.length=0;
IA={es_comprobante:true, clave_rastreo:null, fecha_operacion:'2026-12-02', monto:'$1,600.00', banco_origen:'Santander', banco_destino:'Banorte', cuenta_destino_ultimos:'7231'};
r=await call({accion:'validar', archivos:A, monto_esperado:1600});
const idPend=r.id, totalAntes=DB.transferencias.length;
ok('sin clave ni referencia: queda pendiente con su foto guardada', r.estado==='manual' && (r.archivos||[]).length===1, JSON.stringify(r));
IA={...IA, referencia_numerica:'1234567'};
reset(); r=await call({accion:'releer', id:idPend, archivos:[{archivo:'BBBB',tipo:'image/jpeg'}]});
ok('agregar otra foto a la misma: se vuelve a leer con las dos y se confirma', r.estado==='liquidada' && r.id===idPend && (r.archivos||[]).length===2, JSON.stringify(r)+' '+log);
ok('  ...no crea otro registro', DB.transferencias.length===totalAntes, DB.transferencias.length+' vs '+totalAntes);

reset(); DB.transferencias.length=0;
IA={es_comprobante:true, clave_rastreo:null, fecha_operacion:'2026-12-02', monto:'$1,600.00', banco_origen:'Santander', banco_destino:'Banorte', cuenta_destino_ultimos:'7231'};
const p1=await call({accion:'validar', archivos:A, monto_esperado:1600});
const p2=await call({accion:'validar', archivos:A, monto_esperado:1600});
IA={...IA, referencia_numerica:'1234567'};   // "ajuste nuevo": ahora sí se lee la referencia
reset(); r=await call({accion:'revisar_pendientes', ids:[p1.id, p2.id]});
ok('botón revisar todas: vuelve a leer las guardadas sin tomar otra foto', (r.resultados||[]).filter(x=>x.estado==='liquidada').length>=1, JSON.stringify(r));
globalThis.__UID=undefined;

console.log('\n' + (fallas ? fallas+' FALLAS' : 'TODO BIEN'));

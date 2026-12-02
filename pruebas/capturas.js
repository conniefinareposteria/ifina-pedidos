// Capturas de pantallas sueltas con Supabase simulado (para revisar diseño).
// Uso: node pruebas/capturas.js <ancho> <script-a-correr> <salida.png> [rol]
const path = require('path');
const { chromium } = require('playwright');
const [ancho, codigo, salida, rol] = process.argv.slice(2);
(async ()=>{
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport:{ width:Number(ancho)||1280, height:900 }, timezoneId:'America/Mazatlan', locale:'es-MX', deviceScaleFactor: Number(ancho) < 600 ? 2 : 1 });
  const page = await ctx.newPage();
  const errores = []; page.on('pageerror', e => errores.push(e.message)); page.on('console', m => { if(m.type() === 'error') errores.push('console: ' + m.text()); });
  await page.clock.setFixedTime(new Date('2026-10-28T12:30:00-07:00'));
  await page.addInitScript(r => { window.__ROL = r; window.__LATENCIA = 0; window.confirm = () => true; window.alert = () => {}; }, rol || 'director');
  await page.addInitScript({ path: path.join(__dirname, 'finanzas-datos.js') });
  await page.route('https://cdn.jsdelivr.net/**', r => r.fulfill({ status:200, contentType:'application/javascript', path: path.join(__dirname, 'supabase-simulado.js') }));
  await page.route('https://fonts.googleapis.com/**', r => r.fulfill({ status:200, contentType:'text/css', body:'' }));
  await page.route('https://fonts.gstatic.com/**', r => r.fulfill({ status:200, body:'' }));
  await page.goto('file://' + path.resolve(__dirname, '../sistema/index.html'));
  await page.waitForTimeout(800);
  await page.evaluate(codigo); await page.waitForTimeout(900);
  await page.screenshot({ path: salida, fullPage: true });
  console.log('errores:', JSON.stringify(errores));
  await b.close();
})();

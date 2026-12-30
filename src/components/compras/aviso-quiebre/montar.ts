// @ts-nocheck
// Port del artifact "Aviso de quiebre de insumos" (docs/Aviso de quiebre de insumos.html). Render vanilla sobre `root` con lo
// que entrega /api/aviso-quiebre: foto semanal (nivel y fecha de quiebre, del plan de producción) + capa en vivo de Odoo
// (stock de hoy y órdenes de compra pendientes). El estado de gestión va a Supabase vía /api/aviso-quiebre-gestion. No escribe en Odoo.
import { calcularAviso } from '@/lib/aviso-quiebre-calc';
export function montarAvisoQuiebre(root, ESTADO, opts = {}){
  const V = ESTADO.version;
  const VIVO = opts.vivo && opts.vivo.porSku ? opts.vivo.porSku : null;
  const RES = opts.vivo && opts.vivo.resumen ? opts.vivo.resumen : null;
  const MES = ['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
  const pd = s => { const [y,m,d] = s.split('-').map(Number); return new Date(y, m-1, d); };
  const fd = s => { if (!s) return '–'; const d = pd(s); return d.getDate() + ' ' + MES[d.getMonth()]; };
  const days = s => Math.round((pd(s) - pd(V)) / 864e5);
  const nf = (x, dec) => (x == null ? '–' : Number(x).toLocaleString('es-AR', {maximumFractionDigits: dec == null ? (Math.abs(x) < 10 ? 1 : 0) : dec}));
  /* Dos decimales, para que la cuenta del hover cierre a la vista. */
  const n2 = x => Number(x).toLocaleString('es-AR', {maximumFractionDigits: 2});
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  const hoyD = new Date(); const HOY = hoyD.getFullYear() + '-' + String(hoyD.getMonth()+1).padStart(2,'0') + '-' + String(hoyD.getDate()).padStart(2,'0');
  const HORA = opts.vivo && opts.vivo.leidoEn ? new Date(opts.vivo.leidoEn).toLocaleTimeString('es-AR', {timeZone: 'America/Argentina/Buenos_Aires', hour: '2-digit', minute: '2-digit'}) : '';
  const vivoDe = a => (VIVO ? VIVO[a.sku] || null : null);
  /* Nivel y fecha de quiebre recalculados con el stock y las OC de hoy. De la foto solo se usan consumo semanal, lead time y período de aviso.
     Los insumos sin cruce con Odoo quedan con los valores de la foto. a.foto guarda la foto original. */
  const TODOS = ESTADO.alertas.map(f => {
    const v = VIVO ? VIVO[f.sku] || null : null;
    if (!v) return Object.assign({}, f, {foto: f, dyn: false});
    const consOdoo = v.consSem > 0;
    const leadOdoo = v.leadDias !== null && v.leadN >= 3;
    const lead = leadOdoo ? v.leadDias : f.lead_dias;
    const r = calcularAviso({hoy: HOY, stock: v.disp, consSem: consOdoo ? v.consSem : f.cons_sem, leadDias: lead, ventanaDias: (ESTADO.ventanas || {})[f.ori] || 28, ocs: v.ocs});
    return Object.assign({}, f, {foto: f, dyn: true, cons_sem: consOdoo ? v.consSem : f.cons_sem, consOdoo, lead_dias: lead, leadOdoo, nivel: r.nivel || 'ok', quiebre: r.quiebre, repone: r.repone, compra_llega: r.compraLlega, emitir_antes: r.emitirAntes, atrasado: r.atrasadas, proximas: r.proximas});
  });
  const AL = TODOS.filter(a => a.nivel !== 'ok');
  const FUERA = TODOS.filter(a => a.nivel === 'ok');
  const fU = x => Number(x).toLocaleString('es-AR', {maximumFractionDigits: 0});
  const NVIVO = VIVO ? TODOS.filter(a => a.dyn).length : 0;
  const NEQ = RES ? RES.pendientes : 0;
  const LBL = {rojo: 'Va a faltar', naranja: 'Falta si se atrasa una entrega', amarillo: 'Compra a tiempo'};
  const cats = [...new Set(AL.map(a => a.cat))].sort();
  const cuenta = l => AL.filter(a => a.nivel === l).length;

  root.innerHTML =
    '<div class="wrap">' +
    '<div class="bar"><button type="button" class="btn sync" id="avq-sync" title="Vuelve a leer Odoo ahora (stock, órdenes de compra, consumo y lead time), sin esperar la actualización automática"><svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 16h5v5"/></svg> <span id="avq-synctxt">Forzar sincronización</span></button>' +
      '<button type="button" class="btn" id="avq-eqopen"' + (opts.puedeEditar && opts.vivo && opts.vivo.equivalencias ? '' : ' hidden') + '>Equivalencias' + (opts.vivo && opts.vivo.equivalencias ? ' (' + opts.vivo.equivalencias.pendientes.length + ' pendientes)' : '') + '</button>' +
      '<span id="avq-pub"></span>' +
      '<span class="hint barhora" id="avq-synchora">' + (HORA ? 'Última lectura de Odoo: ' + HORA : '') + '</span></div>' +
    '<section class="eqv" id="avq-eq" hidden aria-label="Equivalencias de insumos"></section>' +
    '<div class="levels" role="group" aria-label="Filtrar por nivel">' +
      '<button type="button" class="lv rojo" data-l="rojo" aria-pressed="false"><span class="n">' + cuenta('rojo') + '</span><span class="t">Va a faltar</span><span class="sg" id="avq-sg-rojo"></span><span class="d">Se queda sin stock antes de que pueda llegar una compra nueva. Hay que ajustar la producción o buscar un sustituto.</span></button>' +
      '<button type="button" class="lv naranja" data-l="naranja" aria-pressed="false"><span class="n">' + cuenta('naranja') + '</span><span class="t">Falta si se atrasa una entrega</span><span class="sg" id="avq-sg-naranja"></span><span class="d">Depende de una orden que ya está vencida o sin fecha. Si el proveedor entrega, no falta.</span></button>' +
      '<button type="button" class="lv amarillo" data-l="amarillo" aria-pressed="false"><span class="n">' + cuenta('amarillo') + '</span><span class="t">Compra a tiempo</span><span class="sg" id="avq-sg-amarillo"></span><span class="d">Faltaría dentro del período de aviso, pero todavía se llega comprando. Compras emite la orden antes de la fecha indicada.</span></button>' +
      '<button type="button" class="lv sinplan" data-l="sinplan" aria-pressed="false"><span class="n" id="avq-nsp">–</span><span class="t">Consumo sin planificar</span><span class="d">Faltas que el reabastecimiento no ve: órdenes de fabricación sin planificar (fecha 2100) que dejan al insumo en falta o bajo el mínimo.</span></button>' +
    '</div>' +
    '<div class="filters" id="avq-flt" hidden>' +
      '<label>Categoría <select id="avq-cat"><option value="">Todas</option>' + cats.map(c => '<option>' + esc(c) + '</option>').join('') + '</select></label>' +
      '<label>Buscar <input type="search" id="avq-q" placeholder="Insumo o proveedor"></label>' +
      '<label><input type="checkbox" id="avq-seen"> Ocultar los resueltos</label>' +
      '<span class="count" id="avq-count"></span>' +
    '</div>' +
    '<p class="status" id="avq-status" hidden></p>' +
    '<div id="avq-groups"></div>' +
    '<section class="que" aria-label="Qué estás viendo">' +
      '<h2>Qué estás viendo</h2>' +
      '<div class="dos">' +
        '<div class="col"><span class="tag">Qué entra</span><b>Todo lo que Odoo dice hoy</b>' +
          '<p>La lista son los insumos de <b>Materia Prima activos con consumo en los últimos 180 días</b>. El <b>origen</b> sale del país del proveedor, la <b>clase ABC</b> del consumo en $ y el <b>lead time</b> es el real: percentil 80 de los días entre confirmar la orden y recibirla en el último año. Con menos de 3 recepciones se usa un valor por origen (Local 14 días, Brasil 40, China 90). El <b>período de aviso</b> por origen es un parámetro fijo.</p></div>' +
        '<div class="col"><span class="tag">En vivo</span><b>' + (VIVO ? 'Odoo, leído hoy a las ' + HORA : 'Odoo no respondió') + '</b>' +
          '<p>Lo que se lee de Odoo <b>hoy</b>: stock a mano y reservado, entrante, saliente, pronóstico, costo y órdenes de compra pendientes. Con eso se <b>recalculan el nivel y la fecha de quiebre</b>. Se refresca solo cada 5 minutos, o al momento con el botón <b>Forzar sincronización</b>.</p>' +
          '</div>' +
      '</div>' +
      '<p class="live" id="avq-live"></p>' +
      '<p class="live" id="avq-sig"></p>' +
      '<details class="uso"><summary>Cómo se usa</summary><ol>' +
        '<li><b>Empezá por los rojos</b> ("Va a faltar"): se quedan sin stock antes de que pueda llegar una compra nueva. Después los naranjas y por último los amarillos.</li>' +
        '<li><b>Mirá la cobertura.</b> En cada insumo se ve el stock de hoy de Odoo y cuántos días cubre el stock libre (lo que no está reservado) con el consumo semanal. Si cubre menos que el lead time, la etiqueta "calculado en vivo" lo marca.</li>' +
        '<li><b>Mirá las órdenes de compra.</b> Las marcadas "vencida" son las que conviene reclamar al proveedor; las "ya no figuran pendientes" se recibieron o se cerraron.</li>' +
        '<li><b>Marcá el estado de gestión</b> de cada insumo: <i>En gestión</i> cuando ya hay una compra o un cambio en marcha, <i>Resuelto</i> cuando ya no falta. Dejá una nota corta de qué se hizo. Lo ve todo el equipo, y las tarjetas cuentan cuántos siguen sin gestionar.</li>' +
      '</ol></details>' +
    '</section>' +
    '<section class="how"><h2>Cómo se arma este aviso</h2><ul>' +
      '<li>Fecha de quiebre = día en que el stock libre (a mano menos reservado) llega a cero, descontando el consumo diario (consumo semanal / 7) y sumando las entregas de las órdenes de compra en la fecha prevista. <b>Se recalcula en vivo</b> con el stock y las órdenes de hoy; el consumo semanal es el promedio de los últimos 180 días de consumo real en órdenes de fabricación de Odoo.</li>' +
      '<li>Rojo: aun si llegaran hoy las entregas atrasadas, el stock se termina antes de que pueda llegar una compra nueva (lead time del origen). Se recalcula en vivo.</li>' +
      '<li>Naranja: hay órdenes atrasadas y, sin ellas, faltaría dentro del período de aviso; se evita solo si el proveedor entrega. La fecha mostrada es la del quiebre si no entrega.</li>' +
      '<li>Amarillo: faltaría dentro del período de aviso, pero una compra emitida antes de la fecha indicada llega a tiempo.</li>' +
      '<li>Período de aviso: ' + Object.keys(ESTADO.ventanas || {}).map(k => k + ' ' + Math.round(ESTADO.ventanas[k] / 7) + ' semanas').join(', ') + '. No incluye insumos archivados ni sin consumo en los últimos 180 días.</li>' +
      '<li>Pronóstico = stock hoy + entrante − saliente, el mismo «Pronosticado» de Odoo. Lo reservado no se resta aparte: ya está dentro del saliente.</li>' +
      '<li><b>Odoo</b>: stock de hoy y órdenes de compra confirmadas con unidades pendientes de recibir. La lista se arma sola: un insumo que se archiva o deja de consumirse sale del aviso.</li>' +
      '<li>El estado de gestión es compartido: queda registrado con tu usuario y la fecha, y vale para ese insumo mientras siga en el aviso.</li>' +
    '</ul></section></div>';

  const $ = id => root.querySelector('#avq-' + id);
  const statusEl = $('status');
  const status = msg => { statusEl.hidden = !msg; statusEl.textContent = msg || ''; };
  const liveEl = $('live');
  if (VIVO){
    const hora = new Date(opts.vivo.leidoEn).toLocaleTimeString('es-AR', {timeZone: 'America/Argentina/Buenos_Aires', hour: '2-digit', minute: '2-digit'});
    const det = [];
    if (RES.porNombre) det.push(RES.porNombre + ' por nombre');
    if (RES.porEquivalencia) det.push(RES.porEquivalencia + ' por equivalencia');
    const resto = [];
    if (RES.sinEquivalente) resto.push(RES.sinEquivalente + ' marcados "ya no existe en Odoo"');
    if (RES.pendientes) resto.push(RES.pendientes + ' sin cruzar todavía' + (opts.puedeEditar ? ' (ver Equivalencias)' : ''));
    liveEl.innerHTML = '<span class="dot"></span> <b>En vivo con Odoo: ' + TODOS.length + ' insumos en aviso</b> (leído a las ' + hora + ').';
  } else {
    liveEl.innerHTML = 'No se pudo leer Odoo en este momento: se muestran los últimos valores guardados.';
  }
  const syncBtn = $('sync');
  if (!opts.sincronizar) syncBtn.hidden = true;
  else syncBtn.addEventListener('click', async () => {
    syncBtn.disabled = true; $('synctxt').textContent = 'Sincronizando…';
    try { await opts.sincronizar(); }
    catch (e) { syncBtn.disabled = false; $('synctxt').textContent = 'Forzar sincronización'; status('No se pudo sincronizar con Odoo. Probá de nuevo en un momento.'); }
  });
  const nRep = AL.filter(a => repuesto(a)).length, nSen = AL.filter(a => senal(a)).length;
  if (VIVO) $('sig').innerHTML = '<span class="tag">calculado en vivo</span> <b>' + nSen + '</b> con cobertura menor al lead time.';

  /* ---- gestión: estado compartido por insumo (sin fila = sin gestionar) ---- */
  const habilitado = !!opts.gestionDisponible;
  let GEST = (opts.gestion || []).slice();
  const yo = opts.yo;
  const gDe = sku => GEST.find(x => x.sku === sku) || null;
  const EST = {en_gestion: 'En gestión', resuelto: 'Resuelto'};
  let busy = Promise.resolve();
  function guardar(sku, estado, nota){
    const g = gDe(sku);
    GEST = GEST.filter(x => x.sku !== sku);
    if (estado) GEST.push({sku, estado, nota, usuario: yo, en: new Date().toISOString()});
    status(''); render();
    busy = busy.then(async () => {
      const r = await fetch('/api/aviso-quiebre-gestion', {method: 'POST', credentials: 'same-origin', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({version: V, sku, estado: estado || null, nota})});
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.ok) throw new Error(j.error || 'error');
    }).catch(() => status('No se pudo guardar el estado. Probá de nuevo en un momento.'));
  }

  /* ---- señales calculadas en vivo (no reemplazan el nivel del plan) ---- */
  function cobDias(a, v){ return v && a.cons_sem > 0 ? v.disp / (a.cons_sem / 7) : null; }
  /* Stock repuesto: el stock de hoy supera al de la foto en al menos una semana de consumo (o en 1 u si no hay consumo). */
  function repuesto(a){ const v = vivoDe(a); return !!v && v.disp - a.disp >= Math.max(1, a.cons_sem || 0); }
  /* Cobertura de hoy menor al lead time de una compra nueva. Es una señal simple: no mira el consumo futuro del plan ni las OC. */
  function senal(a){ const v = vivoDe(a), c = cobDias(a, v); return c !== null && a.lead_dias > 0 && c < a.lead_dias; }

  /* ---- textos de cada fila ---- */
  function why(a){
    const out = [];
    const lateTxt = a.atrasado.map(o => '<span class="oc">' + esc(o.orden) + '</span> ' + esc(o.prov || '') + (o.fecha ? ' (debía llegar el ' + fd(o.fecha) + ')' : '') + ': ' + nf(o.u) + ' u').join('; ');
    const next = a.proximas[0];
    const nextTxt = next ? '<span class="oc">' + esc(next.orden) + '</span> ' + esc(next.prov || '') + ', ' + fd(next.fecha) + ': ' + nf(next.u) + ' u' : '';
    if (a.nivel === 'rojo'){
      if (a.repone) out.push('<b>Sin stock hasta el ' + fd(a.repone) + '</b>, cuando llega ' + nextTxt + '.');
      else if (next) out.push('<b>La próxima entrega llega tarde:</b> ' + nextTxt + '.');
      else out.push('<b>No hay entregas pedidas que lleguen antes.</b> Una compra nueva llegaría recién el ' + fd(a.compra_llega) + '.');
      if (a.atrasado.length) out.push('Atrasado: ' + lateTxt + '.');
    } else if (a.nivel === 'naranja'){
      out.push('<b>Depende de:</b> ' + lateTxt + '. Si llega, no falta.');
      if (next) out.push('Después: ' + nextTxt + '.');
    } else {
      out.push('<b>Compras emite la orden antes del ' + fd(a.emitir_antes) + '</b> (' + esc(a.prov || a.ori) + ', lead time ' + a.lead_dias + ' días).');
      if (next) out.push('Ya pedido: ' + nextTxt + ' (no alcanza).');
    }
    return out.join('<br>');
  }
  /* Qué dice Odoo hoy de las órdenes de compra de este insumo, y qué cambió respecto de la foto. */
  function vivoTxt(a, v){
    if (!v) return '<div class="vv off">Sin cruce con Odoo: valores de la foto.</div>';
    const partes = [];
    if (v.como === 'equivalencia') partes.push('Cruzado por equivalencia con <b>' + esc(v.nombre) + '</b>.');
    if (!v.ocs.length) partes.push('Sin órdenes de compra pendientes de recibir.');
    else partes.push('Pendiente de recibir: ' + v.ocs.map(o => {
      const tarde = !o.fecha || o.fecha < HOY;
      return '<span class="oc">' + esc(o.orden) + '</span> ' + esc(o.prov) + ', ' + (o.fecha ? fd(o.fecha) : 'sin fecha') + (tarde ? ' <span class="tarde">(vencida)</span>' : '') + ': ' + nf(o.u) + ' u';
    }).join('; ') + '.');
    const fotoOcs = a.foto.atrasado.concat(a.foto.proximas).filter(o => o.orden);
    const ya = fotoOcs.filter(o => !v.ocs.some(x => x.orden === o.orden));
    if (ya.length) partes.push('<b>Ya no figuran pendientes</b> (se recibieron o se cerraron): ' + ya.map(o => '<span class="oc">' + esc(o.orden) + '</span>').join(', ') + '.');
    const nuevas = v.ocs.filter(x => !fotoOcs.some(o => o.orden === x.orden));
    if (nuevas.length) partes.push('<b>Nuevas desde la foto:</b> ' + nuevas.map(o => '<span class="oc">' + esc(o.orden) + '</span>').join(', ') + '.');
    let sen = '';
    if (a.dyn && a.foto.nivel !== a.nivel) sen += '<div class="sig"><span class="tag">calculado en vivo</span> <b>El nivel cambió desde la foto</b>: era <b>' + LBL[a.foto.nivel] + '</b> y con el stock y las órdenes de hoy es <b>' + LBL[a.nivel] + '</b>.</div>';
    if (repuesto(a)) sen += '<div class="sig ok"><span class="tag">calculado en vivo</span> <b>Stock repuesto desde la foto</b>: de ' + nf(a.disp) + ' a ' + nf(v.disp) + ' u. El nivel de arriba sigue siendo el del plan de la foto.</div>';
    if (senal(a)) sen += '<div class="sig mal"><span class="tag">calculado en vivo</span> <b>Cobertura de ' + nf(cobDias(a, v)) + ' días, menor al lead time de ' + a.lead_dias + ' días</b> (stock libre de hoy / consumo semanal). Señal adicional: no cambia el nivel.</div>';
    return '<div class="vv"><span class="tag">en vivo</span> ' + partes.join(' ') + '</div>' + sen;
  }
  function nums(a, v){
    const cons = ' · consumo ' + nf(a.cons_sem) + '/sem <span class="foto">(' + (a.consOdoo ? 'Odoo, 180 días' : 'foto') + ')</span>' + (v && v.sinPlanificar > 0 ? ' · sin planificar ' + nf(v.sinPlanificar) : '') + ' · lead time ' + a.lead_dias + ' d <span class="foto">(' + (a.leadOdoo ? 'Odoo, ' + v.leadN + ' recepciones' : 'foto') + ')</span>';
    if (!v) return '<div class="nums">stock ' + nf(a.disp) + ' <span class="foto">(foto)</span>' + cons + '</div>';
    const cambio = Math.abs(v.disp - a.disp) > 0.05;
    const c = cobDias(a, v);
    return '<div class="nums">stock hoy <b>' + nf(v.aMano) + '</b> <span class="tag">en vivo</span> · reservado ' + nf(v.aMano - v.disp) + ' · libre <b>' + nf(v.disp) + '</b>' + (cambio ? ' (foto: ' + nf(a.disp) + ')' : '') + cons + (c !== null ? ' · el libre cubre ' + nf(c) + ' días' : '') +
      '<br>entrante ' + nf(v.entrante) + ' · saliente ' + nf(v.saliente) + ' · pronosticado ' + nf(v.pronosticada) + ' · costo $ ' + fU(v.costo) +
      (a.costo && Math.abs(v.costo - a.costo) / a.costo > 0.05 ? ' <span class="foto">(foto: $ ' + fU(a.costo) + ')</span>' : '') + '</div>';
  }
  function when(a){
    let rel;
    if (a.dyn){
      const d = Math.round((pd(a.quiebre) - pd(HOY)) / 864e5);
      rel = (v => v && v.disp <= 0)(vivoDe(a)) ? 'sin stock libre hoy' : (d <= 0 ? 'hoy' : 'en ' + d + (d === 1 ? ' día' : ' días'));
    } else {
      const d = days(a.quiebre);
      rel = a.disp <= 0 ? 'sin stock en la foto' : (d <= 0 ? 'ese día' : 'a ' + d + (d === 1 ? ' día' : ' días') + ' de la foto');
    }
    return '<div class="when"><span class="dt">' + fd(a.quiebre) + '</span><span class="rel">' + rel + (a.nivel === 'naranja' ? ', si no entregan' : '') + '</span></div>';
  }

  if (opts.sinPlanEl) $('groups').after(opts.sinPlanEl);
  let SEL = 'rojo';              // tarjeta abierta: rojo | naranja | amarillo | sinplan | ''
  const ABIERTOS = new Set(); // sku con el detalle desplegado
  function render(){
    for (const l of ['rojo','naranja','amarillo']){ const n = AL.filter(a => a.nivel === l && !gDe(a.sku)).length; const el = $('sg-' + l); if (el) el.textContent = n + ' sin gestionar'; }
    const lin = '', cat = $('cat').value, q = $('q').value.trim().toUpperCase();
    const hideSeen = $('seen').checked;
    const esNivel = LBL[SEL] !== undefined;
    $('flt').hidden = !esNivel;
    if (opts.sinPlanEl) opts.sinPlanEl.hidden = SEL !== 'sinplan';
    const G = $('groups'); G.innerHTML = '';
    if (!esNivel){
      $('count').textContent = '';
      if (!SEL) G.innerHTML = '<p class="empty">Tocá una tarjeta para ver el detalle de esos insumos.</p>';
      return;
    }
    const L = AL.filter(a => a.nivel === SEL && (!cat || a.cat === cat) &&
      (!q || a.sku.toUpperCase().includes(q) || String(a.prov || '').toUpperCase().includes(q)) && (!hideSeen || !(gDe(a.sku) && gDe(a.sku).estado === 'resuelto')));
    $('count').textContent = L.length + ' de ' + cuenta(SEL) + ' insumos';
    if (!L.length){ G.innerHTML = '<p class="empty">No hay insumos con estos filtros.</p>'; return; }
    const s = document.createElement('section'); s.className = 'grp';
    s.innerHTML = '<h2>' + LBL[SEL] + ' <small>' + L.length + ' insumos</small></h2>' +
      '<div class="tw"><table class="tb ' + SEL + '"><thead><tr>' +
      '<th class="l" title="Producto de Odoo, categoría Materia Prima, activo y con consumo en los últimos 180 días.&#10;De Odoo: Inventario > Productos.">Insumo</th>' +
      '<th class="l" title="Fecha en que el stock libre llega a cero.&#10;Fórmula: se parte de stock hoy − reservado, se resta cada día el consumo diario (consumo semanal ÷ 7) y se suma cada orden de compra pendiente en su fecha prevista.&#10;En «Va a faltar» se supone que las órdenes vencidas llegan hoy; en los otros niveles, que no llegan.&#10;De Odoo: stock del producto, órdenes de compra confirmadas sin recibir y consumo de órdenes de fabricación de los últimos 180 días.">Quiebre</th>' +
      '<th title="Todo lo que hay físicamente en el depósito, incluido lo reservado.&#10;De Odoo: campo «A mano» del producto (qty_available).">Stock hoy</th>' +
      '<th title="Parte del stock de hoy ya apartada para órdenes de fabricación o entregas.&#10;Fórmula: a mano (qty_available) − libre (free_qty) del producto en Odoo.&#10;No se resta en el pronóstico porque ya está dentro del saliente.">Reservado</th>' +
      '<th title="Lo que está por entrar: movimientos de stock pendientes hacia el depósito, como las recepciones de compras.&#10;De Odoo: campo «Entrante» del producto (incoming_qty).">Entrante</th>' +
      '<th title="Lo que está por salir: movimientos de stock pendientes desde el depósito, como el consumo de órdenes de fabricación. Incluye lo reservado.&#10;De Odoo: campo «Saliente» del producto (outgoing_qty).">Saliente</th>' +
      '<th title="Lo que va a quedar cuando entre y salga todo lo pendiente.&#10;Fórmula: stock hoy + entrante − saliente.&#10;De Odoo: campo «Pronosticado» del producto (virtual_available).&#10;Puede ser positivo y faltar igual, si lo que entra llega después de la fecha de quiebre.">Pronóstico</th>' +
      '<th title="Días que alcanza el stock libre, sin contar compras en camino.&#10;Fórmula: (stock hoy − reservado) ÷ (consumo semanal ÷ 7).&#10;Consumo semanal: lo consumido en órdenes de fabricación de Odoo en los últimos 180 días ÷ 180 × 7.">Cubre (días)</th>' +
      '<th class="l" title="Qué se está haciendo con este insumo. Lo ve todo el equipo.&#10;Se carga a mano en esta pantalla, abriendo el insumo. No viene de Odoo.">Gestión</th></tr></thead><tbody></tbody></table></div>';
    const tb = s.querySelector('tbody');
    for (const a of L){
      const g = gDe(a.sku), v = vivoDe(a), c = cobDias(a, v), abierto = ABIERTOS.has(a.sku);
      const tr = document.createElement('tr'); tr.className = 'fila' + (g && g.estado === 'resuelto' ? ' seen' : '');
      tr.innerHTML =
        '<th class="l" scope="row"><button type="button" class="exp" aria-expanded="' + abierto + '"><span aria-hidden="true">' + (abierto ? '▾' : '▸') + '</span> ' + esc(a.sku) + '</button>' +
          '<div class="meta">' + esc(a.cat) + '</div></th>' +
        '<td class="l"><b class="dt">' + fd(a.quiebre) + '</b></td>' +
        '<td>' + nf(v ? v.aMano : a.disp) + (v ? '' : ' <span class="foto">(foto)</span>') + '</td>' +
        '<td' + (v ? ' title="A mano ' + n2(v.aMano) + ' − libre ' + n2(v.disp) + ' = ' + n2(v.aMano - v.disp) + ' reservado"' : '') + '>' + (v ? nf(v.aMano - v.disp) : '–') + '</td>' +
        '<td>' + (v ? nf(v.entrante) : '–') + '</td>' +
        '<td>' + (v ? nf(v.saliente) : '–') + '</td>' +
        '<td class="' + (v && v.pronosticada < 0 ? 'neg' : '') + '"' + (v ? ' title="Stock hoy ' + n2(v.aMano) + ' + entrante ' + n2(v.entrante) + ' − saliente ' + n2(v.saliente) + ' = ' + n2(v.pronosticada) + '"' : '') + '>' + (v ? nf(v.pronosticada) : '–') + '</td>' +
        '<td' + (c !== null ? ' title="Libre ' + n2(v.disp) + ' (stock hoy ' + n2(v.aMano) + ' − reservado ' + n2(v.aMano - v.disp) + ') ÷ consumo diario ' + n2(a.cons_sem / 7) + ' (' + n2(a.cons_sem) + ' por semana ÷ 7) = ' + n2(c) + ' días"' : '') + '>' + (c !== null ? nf(c) : '–') + '</td>' +
        '<td class="l"><span class="gst ' + (g ? g.estado : 'sin') + '"' + (g ? ' title="' + esc((g.usuario === yo ? 'Vos' : g.usuario) + (g.nota ? ': ' + g.nota : '')) + '"' : '') + '>' + (g ? EST[g.estado] : 'Sin gestionar') + '</span>' + (g && g.nota ? '<div class="meta">' + esc(g.nota) + '</div>' : '') + '</td>';
      tb.appendChild(tr);
      tr.querySelector('.exp').addEventListener('click', () => { if (abierto) ABIERTOS.delete(a.sku); else ABIERTOS.add(a.sku); render(); });
      if (!abierto) continue;
      const dt = document.createElement('tr'); dt.className = 'det';
      dt.innerHTML = '<td colspan="9"><div class="it ' + SEL + '">' +
        '<div>' + when(a) + nums(a, v) + '<div class="meta">' + esc(a.ori) + (a.abc ? ' · clase ' + esc(a.abc) : '') + '</div></div>' +
        '<div class="fix">' + why(a) + vivoTxt(a, v) + '</div>' +
        '<div class="ack"><label class="hint">Estado de gestión <select class="gsel"' + (habilitado ? '' : ' disabled title="Falta crear la tabla aviso_quiebre_gestion en Supabase"') + '>' +
          ['', 'en_gestion', 'resuelto'].map(k => '<option value="' + k + '"' + ((g ? g.estado : '') === k ? ' selected' : '') + '>' + (k ? EST[k] : 'Sin gestionar') + '</option>').join('') + '</select></label>' +
        '<input class="nt" type="text" maxlength="140" placeholder="Qué se hizo (ej: OC P02420 urgente, se cambió por X)" aria-label="Nota sobre ' + esc(a.sku) + '" value="' + esc(g ? g.nota : '') + '"' + (habilitado ? '' : ' disabled') + '>' +
        (g ? '<div class="note">' + esc(g.usuario === yo ? 'Vos' : g.usuario) + ' · ' + fd(String(g.en).slice(0,10)) + '</div>' : '') + '</div></div></td>';
      tb.appendChild(dt);
      const gs = dt.querySelector('.gsel'), nt = dt.querySelector('.nt');
      gs.addEventListener('change', () => guardar(a.sku, gs.value, nt.value.trim()));
      nt.addEventListener('change', () => { if (gs.value) guardar(a.sku, gs.value, nt.value.trim()); else if (nt.value.trim()) guardar(a.sku, 'en_gestion', nt.value.trim()); });
    }
    G.appendChild(s);
  }

  /* ---- equivalencias SKU del aviso -> producto de Odoo (solo editores) ---- */
  if (opts.puedeEditar && opts.vivo && opts.vivo.equivalencias){
    const EQ = opts.vivo.equivalencias, box = $('eq');
    let cambios = false;
    const guardarEq = async (sku, productId) => {
      const r = await fetch('/api/aviso-quiebre-equivalencias', {method: 'POST', credentials: 'same-origin', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({sku, productId})});
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.ok) throw new Error(j.error || 'No se pudo guardar');
      cambios = true;
    };
    const dibujar = msg => {
      const pend = EQ.pendientes, conf = EQ.confirmadas;
      const op = c => '<option value="' + c.productId + '">' + esc(c.nombre) + ' · stock ' + fU(c.disponible) + ' · $ ' + fU(c.costo) + '</option>';
      box.innerHTML = '<p><b>Equivalencias de insumos</b></p>' +
        '<div class="expl"><p>Estos insumos del aviso <b>no se encuentran en Odoo con el mismo nombre</b> (por ejemplo, porque el producto se renombró, se archivó o se reemplazó). Mientras no se confirmen, se muestran con los valores de la foto y no en vivo.</p>' +
        '<p>Para cada uno, elegí de la lista el producto de Odoo que corresponde y tocá <b>Confirmar</b>. Si ya no existe en Odoo, elegí <b>"Ya no existe / sin equivalente"</b>: deja de figurar como pendiente y sigue con los valores de la foto. Lo confirmado queda guardado y se aplica enseguida a todos.</p>' +
        '<p class="hint">Los candidatos se sugieren por parecido de nombre y pueden estar equivocados: fijate el stock y el costo antes de confirmar.</p></div>' +
        (EQ.disponible ? '' : '<p class="msg-err" role="status">Falta crear la tabla de equivalencias en Supabase (aviso_quiebre_equivalencias): por ahora no se puede guardar.</p>') +
        (msg ? '<p class="' + (msg.err ? 'msg-err' : '') + '" role="status">' + esc(msg.t) + '</p>' : '') +
        '<div class="tw"><table><thead><tr><th class="l">Insumo del aviso</th><th class="l">Categoría</th><th class="l">Producto de Odoo</th><th></th></tr></thead><tbody>' +
        (pend.length ? pend.map((p, i) => '<tr><td class="l" style="white-space:normal;min-width:220px">' + esc(p.sku) + '</td><td class="l">' + esc(p.categoria) + '</td><td class="l"><select data-i="' + i + '" aria-label="Producto de Odoo para ' + esc(p.sku) + '"><option value="">Elegir…</option>' + p.candidatos.map(op).join('') + '<option value="0">Ya no existe / sin equivalente</option></select></td><td><button type="button" class="btn sm" data-ok="' + i + '">Confirmar</button></td></tr>').join('') : '<tr><td colspan="4" class="l">No quedan insumos pendientes.</td></tr>') +
        '</tbody></table></div>' +
        (conf.length ? '<details><summary class="hint">Ya confirmados (' + conf.length + ')</summary><div class="tw"><table><tbody>' + conf.map((c, i) => '<tr><td class="l">' + esc(c.sku) + '</td><td class="l">' + (c.productId === 0 ? 'Ya no existe en Odoo' : esc(c.nombre || ('producto ' + c.productId))) + '</td><td><button type="button" class="btn sm" data-undo="' + i + '">Deshacer</button></td></tr>').join('') + '</tbody></table></div></details>' : '') +
        '<div class="filters"><button type="button" class="btn" id="avq-eqfin">' + (cambios ? 'Cerrar y actualizar el aviso' : 'Cerrar') + '</button></div>';
      box.querySelectorAll('[data-ok]').forEach(b => b.addEventListener('click', async () => {
        const i = +b.dataset.ok, v = box.querySelector('select[data-i="' + i + '"]').value, p = pend[i];
        if (v === '') return dibujar({t: 'Elegí un producto para ' + p.sku + ' (o "Ya no existe").', err: true});
        b.disabled = true; b.textContent = 'Guardando…';
        try { await guardarEq(p.sku, +v); const c = p.candidatos.find(x => x.productId === +v);
          EQ.pendientes = pend.filter((_, k) => k !== i); EQ.confirmadas = conf.concat([{sku: p.sku, productId: +v, nombre: c ? c.nombre : null}]); dibujar({t: 'Guardado: ' + p.sku}); }
        catch (e) { dibujar({t: e.message || 'No se pudo guardar', err: true}); }
      }));
      box.querySelectorAll('[data-undo]').forEach(b => b.addEventListener('click', async () => {
        const c = conf[+b.dataset.undo]; b.disabled = true;
        try { await guardarEq(c.sku, null); location.reload(); }
        catch (e) { dibujar({t: e.message || 'No se pudo deshacer', err: true}); }
      }));
      $('eqfin').addEventListener('click', () => { if (cambios) location.reload(); else box.hidden = true; });
    };
    $('eqopen').addEventListener('click', () => { box.hidden = false; dibujar(); box.scrollIntoView({block: 'nearest'}); });
  }

  ['cat','q','seen'].forEach(id => $(id).addEventListener('input', render));
  root.querySelectorAll('.lv').forEach(b => b.addEventListener('click', () => {
    SEL = SEL === b.dataset.l ? '' : b.dataset.l;
    root.querySelectorAll('.lv').forEach(x => x.setAttribute('aria-pressed', x.dataset.l === SEL ? 'true' : 'false'));
    render();
    if (SEL) $('groups').scrollIntoView({block: 'nearest', behavior: 'smooth'});
  }));
  if (opts.sinPlanN) opts.sinPlanN().then(n => { if (typeof n === 'number') $('nsp').textContent = String(n); }).catch(() => {});
  root.querySelectorAll('.lv').forEach(x => x.setAttribute('aria-pressed', x.dataset.l === SEL ? 'true' : 'false'));
  if (!habilitado) status('El estado de gestión todavía no está habilitado (falta crear la tabla aviso_quiebre_gestion en Supabase).');
  render();
}

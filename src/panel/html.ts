/** Bandeja y mini CRM. Página única servida por el Worker; los datos llegan por /api. */
export const PANEL_HTML = `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Dentisalud · Bandeja</title>
<style>
body{margin:0;font:14px system-ui,sans-serif;display:grid;grid-template-columns:320px 1fr;height:100vh;color:#1a1a1a}
aside{border-right:1px solid #ddd;overflow:auto}main{display:flex;flex-direction:column;height:100vh}
.item{padding:10px 12px;border-bottom:1px solid #eee;cursor:pointer}.item:hover,.item.sel{background:#f3f6fb}
.etapa{font-size:12px;color:#555}.pausa{font-size:11px;color:#b45309}
.espera{background:#fef2f2;border-left:4px solid #b91c1c}.motivo{font-size:12px;color:#991b1b;margin-top:4px}
header{padding:10px 14px;border-bottom:1px solid #ddd;display:flex;gap:8px;align-items:center}
#chat{flex:1;overflow:auto;padding:14px;display:flex;flex-direction:column;gap:6px}
.m{max-width:70%;padding:8px 10px;border-radius:10px;white-space:pre-wrap}
.paciente{background:#eee;align-self:flex-start}.agente{background:#dbeafe;align-self:flex-end}.equipo{background:#dcfce7;align-self:flex-end}
form{display:flex;gap:8px;padding:10px;border-top:1px solid #ddd}textarea{flex:1;height:48px}
</style></head><body>
<aside id="lista"></aside>
<main><header><strong id="titulo">Elegí una conversación</strong>
<select id="etapa"><option>nuevo</option><option>calificado</option><option>turno_ofrecido</option><option>turno_agendado</option><option>atendido</option><option>perdido</option></select>
<button id="reanudar">Reactivar bot</button></header>
<div id="chat"></div>
<form id="f"><textarea id="txt" placeholder="Responder como equipo (pausa el bot en este chat)"></textarea><button>Enviar</button></form></main>
<script>
let actual=null;
const $=s=>document.querySelector(s);
async function api(p,o){const r=await fetch(p,o);if(!r.ok)throw new Error(await r.text());return r.json()}
function el(tag,cls,txt){const e=document.createElement(tag);if(cls)e.className=cls;if(txt!=null)e.textContent=txt;return e}
// Supabase devuelve un objeto, no una lista, cuando la relación es uno a uno.
function uno(x){return (Array.isArray(x)?x[0]:x)||{}}
async function cargarLista(){
  const data=await api('/api/conversaciones');const l=$('#lista');l.replaceChildren();
  for(const c of data){const p=uno(c.prospectos);const est=uno(c.conversaciones_estado);const der=c.derivaciones||[];
    const d=el('div','item'+(der.length?' espera':'')+(c.id===actual?' sel':''));d.append(el('div',null,(c.nombre||c.canal_id)+' · '+c.canal));
    d.append(el('div','etapa',(p.etapa||'nuevo')+(p.tratamiento_interes?' · '+p.tratamiento_interes:'')));
    for(const x of der)d.append(el('div','motivo','Espera a una persona desde '+new Date(x.creado_en).toLocaleString('es-AR',{dateStyle:'short',timeStyle:'short'})+' · '+x.motivo));
    if(est.bot_pausado_hasta&&new Date(est.bot_pausado_hasta)>new Date())d.append(el('div','pausa','Bot pausado'));
    d.onclick=()=>abrir(c,p);l.append(d)}
  const n=data.filter(c=>(c.derivaciones||[]).length).length;document.title=(n?'('+n+') ':'')+'Dentisalud · Bandeja';
}
async function abrir(c,p){actual=c.id;$('#titulo').textContent=(c.nombre||c.canal_id);$('#etapa').value=p.etapa||'nuevo';await cargarChat();cargarLista()}
async function cargarChat(){if(!actual)return;const ms=await api('/api/conversaciones/'+actual);const ch=$('#chat');ch.replaceChildren();
  for(const m of ms)ch.append(el('div','m '+m.rol,m.texto));ch.scrollTop=ch.scrollHeight}
$('#f').onsubmit=async e=>{e.preventDefault();const t=$('#txt').value.trim();if(!t||!actual)return;
  await api('/api/conversaciones/'+actual+'/responder',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({texto:t})});$('#txt').value='';cargarChat()};
$('#etapa').onchange=async()=>{if(actual)await api('/api/conversaciones/'+actual+'/etapa',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({etapa:$('#etapa').value})});cargarLista()};
$('#reanudar').onclick=async()=>{if(actual)await api('/api/conversaciones/'+actual+'/reanudar',{method:'POST'});cargarLista()};
cargarLista();setInterval(()=>{cargarLista();cargarChat()},15000);
</script></body></html>`;

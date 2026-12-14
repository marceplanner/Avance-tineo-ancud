/* Cambios de fundación vs. fundación considerada (control de la inspección de terreno).
   Pestaña «Cambios de fundación» de index.html. Usa la sesión, las estructuras (config «unidades») y los tipos de fundación
   (config «proyecto» → grupos) de la app. Datos propios:
   - tabla public.fund_cambios (un registro por cambio; la revisión de oficina solo la escriben administradores)
   - config «fund_cot»: fundación considerada por estructura {cot:{"<id estructura>":"anc|pila|bz"}} (familias)
   - bucket de Storage «fund-fotos» (privado) para las fotos de terreno */
(function(){
"use strict";
const X=()=>window.FCX;            /* contexto que entrega index.html */
const TIPOS=["amet","ahor","zv","pila"];
const TCORTO={amet:"AM",ahor:"AH",zv:"ZV",pila:"PI",otro:"Otro"};
/* La fundación considerada (listado de Elecnor) viene por familia: anclas helicoidales, pilas o bloque-zapata.
   Los tipos del avance se agrupan en esas familias para comparar (AM y AH son anclas helicoidales). */
const FAMS=["anc","pila","bz"];
const FAMN={anc:"Anclas helicoidales",pila:"Pilas",bz:"Bloque-zapata"};
const FAM={amet:"anc",ahor:"anc",zv:"bz",pila:"pila",anc:"anc",bz:"bz"};
const fam=g=>FAM[g]||(g?"otro":"");
const fnm=f=>FAMN[f]||FAMN[fam(f)]||(f==="otro"?"Otro":f||"");
const MOT=["Roca a menor profundidad","Suelo blando / baja capacidad","Napa freática","Acceso o espacio de faena","Cambio de ingeniería","Propuesta del contratista","Otro"];
const JUS=[["si","Sí, con respaldo técnico"],["parcial","Sí, sin respaldo técnico"],["no","No justificó"]];
const EVA=[["just","Justificado","ok"],["pend","Pendiente de respaldo","warn"],["nojust","No justificado","crit"]];
const REV=[["aprob","Aprobado"],["obs","Observado"],["rech","Rechazado"]];
const JU=Object.fromEntries(JUS),EV=Object.fromEntries(EVA.map(e=>[e[0],e])),RV=Object.fromEntries(REV);
const QKEY="fc_cola_v1";

const F={vista:"resumen",contr:"ELECNOR",rows:new Map(),cot:{},loaded:false,loading:false,err:"",chan:null,
  d:null,fotos:[],editId:null,msg:"",q:"",fe:"",fr:"",open:null,urls:{},pend:false,pasteMsg:""};

const esc=v=>X().esc(v);
const nm=g=>g==="otro"?"Otro":(X().grupoById(g).nombre||g);
const tnm=(g,otro)=>g==="otro"?(otro||"Otro"):nm(g);
const fmt=(n,d=1)=>n==null||isNaN(n)?"–":Number(n).toLocaleString("es-CL",{maximumFractionDigits:d});
const idNum=id=>{const m=String(id).match(/(\d+)/);return m?Number(m[1])+(/[A-Za-z]$/.test(id)?0.5:0):9e9};
const ls={get(k,d){try{const v=localStorage.getItem(k);return v?JSON.parse(v):d}catch(e){return d}},set(k,v){try{localStorage.setItem(k,JSON.stringify(v));return true}catch(e){return false}}};
function blank(){return {est:"",ej:"",ejOtro:"",motivo:[],motOtro:"",just:"",doc:"",desc:"",eval:"",dHor:"",dAn:"",fecha:X().today()};}

function ests(){return X().allEst().filter(e=>!F.contr||String(e.contr||"").toUpperCase()===F.contr).slice().sort((a,b)=>idNum(a.id)-idNum(b.id));}
function contrs(){return [...new Set(X().allEst().map(e=>String(e.contr||"").toUpperCase()).filter(Boolean))].sort();}
function estById(id){return X().allEst().find(e=>String(e.id).toUpperCase()===String(id).toUpperCase());}
function cotOf(id){return fam(F.cot[id]||"");}
/* tipo real: el del último registro de cambio o, si no hay, el del avance */
function realOf(e,L){const r=L&&L[e.id];return r?r.data.ej:(e.fund||"");}
function rows(){return [...F.rows.values()];}
function latest(){const m={};for(const r of rows()){const k=r.data.est;if(!m[k]||(r.data.fecha+r.updated_at)>(m[k].data.fecha+m[k].updated_at))m[k]=r;}return m;}
function canEditRow(r){const S=X().S;return S.canAdmin||r.created_by===S.me;}

/* ---------- datos ---------- */
async function load(){if(F.loading)return;F.loading=true;F.err="";
  try{const sb=X().sb();
    const [a,b]=await Promise.all([sb.from("fund_cambios").select("id,data,created_by,created_at,updated_at"),sb.from("config").select("data").eq("id","fund_cot").maybeSingle()]);
    if(a.error)throw a.error;F.rows=new Map((a.data||[]).map(r=>[r.id,r]));
    F.cot=(b.data&&b.data.data&&b.data.data.cot)||{};F.loaded=true;
    if(!F.chan){F.chan=sb.channel("fund-cambios")
      .on("postgres_changes",{event:"*",schema:"public",table:"fund_cambios"},p=>{if(p.eventType==="DELETE"){if(p.old)F.rows.delete(p.old.id);}else if(p.new)F.rows.set(p.new.id,p.new);soft();})
      .on("postgres_changes",{event:"*",schema:"public",table:"config",filter:"id=eq.fund_cot"},p=>{if(p.new&&p.new.data){F.cot=p.new.data.cot||{};soft();}})
      .subscribe();}
  }catch(e){F.err="No se pudieron leer los registros de fundaciones: "+((e&&e.message)||e);}
  F.loading=false;paint();
  if(ls.get(QKEY,[]).length&&navigator.onLine!==false)sendQueue(true);}

async function shrink(file){const img=await createImageBitmap(file);const k=Math.min(1,1600/Math.max(img.width,img.height));const c=document.createElement("canvas");c.width=Math.round(img.width*k);c.height=Math.round(img.height*k);c.getContext("2d").drawImage(img,0,0,c.width,c.height);return c.toDataURL("image/jpeg",.78);}
async function upload(id,dataUrls){const sb=X().sb(),out=[];let i=0;
  for(const d of dataUrls){const blob=await (await fetch(d)).blob();const path=`${id}/${Date.now().toString(36)}_${i++}.jpg`;
    const {error}=await sb.storage.from("fund-fotos").upload(path,blob,{contentType:"image/jpeg",upsert:false});if(error)throw error;out.push(path);}
  return out;}
async function send(rec){const sb=X().sb();
  const nuevas=await upload(rec.id,rec.fotosPend||[]);
  const data={...rec.data,fotos:[...(rec.data.fotos||[]),...nuevas]};
  const q=F.rows.has(rec.id)?sb.from("fund_cambios").update({data}).eq("id",rec.id):sb.from("fund_cambios").insert({id:rec.id,data});
  const {error}=await q;if(error)throw error;
  const old=F.rows.get(rec.id);F.rows.set(rec.id,{id:rec.id,data,created_by:old?old.created_by:X().S.me,created_at:old?old.created_at:new Date().toISOString(),updated_at:new Date().toISOString()});return true;}
async function sendQueue(silent){const q=ls.get(QKEY,[]);const left=[];for(const r of q){try{await send(r);}catch(e){left.push(r);}}
  ls.set(QKEY,left);if(!silent||!left.length)X().toast(left.length?`Quedan ${left.length} registro(s) sin enviar.`:"Registros pendientes enviados.",!!left.length);paint();}
async function signed(paths){const need=paths.filter(p=>!F.urls[p]);if(!need.length)return;
  const {data}=await X().sb().storage.from("fund-fotos").createSignedUrls(need,3600);for(const x of data||[])if(x.signedUrl)F.urls[x.path]=x.signedUrl;}

/* ---------- vistas ---------- */
const css=`<style>
.fc .chips{display:flex;flex-wrap:wrap;gap:6px}
.fc .chips button{border:1px solid var(--line-2);background:var(--surface);padding:8px 14px;border-radius:999px;min-height:40px;font-size:.9rem;color:var(--ink)}
.fc .chips button[aria-pressed=true]{background:var(--ink);border-color:var(--ink);color:var(--surface)}
.fc .g2{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:18px}
@media(max-width:760px){.fc .g2{grid-template-columns:minmax(0,1fr)}}
.fc .ref{background:var(--surface-2);border-left:4px solid var(--accent);padding:12px 14px;display:grid;grid-template-columns:auto minmax(0,1fr);gap:4px 14px;font-size:.92rem}
.fc .ref span{color:var(--muted)}
.fc .thumbs{display:flex;gap:8px;flex-wrap:wrap}.fc .thumbs img{width:86px;height:86px;object-fit:cover;border:1px solid var(--line);border-radius:4px}
.fc .pill{display:inline-block;padding:2px 9px;border-radius:999px;font-size:.78rem;font-weight:600;color:#fff;background:var(--muted);white-space:nowrap}
.fc .pill.ok{background:var(--lib-ok)}.fc .pill.warn{background:var(--lib-tram)}.fc .pill.crit{background:var(--lib-res)}.fc .pill.det{background:var(--c-cruce)}
.fc .kp{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));border:1px solid var(--line)}
.fc .kp div{padding:12px 14px;box-shadow:-1px -1px 0 var(--line)}.fc .kp b{display:block;font:600 1.9rem/1.1 var(--f-disp)}
.fc .kp .ok b{color:var(--lib-ok)}.fc .kp .warn b{color:var(--lib-tram)}.fc .kp .crit b{color:var(--lib-res)}.fc .kp .det b{color:var(--c-cruce)}
.fc .strip{display:grid;grid-template-columns:repeat(auto-fill,minmax(14px,1fr));gap:2px}
.fc .strip span{aspect-ratio:1;background:var(--surface-3)}.fc .strip .ok{background:var(--lib-ok)}.fc .strip .warn{background:var(--lib-tram)}.fc .strip .crit{background:var(--lib-res)}.fc .strip .det{background:var(--c-cruce)}
.fc .bars div{display:grid;grid-template-columns:minmax(0,11em) minmax(0,1fr) 2.6em;gap:8px;align-items:center;font-size:.88rem;margin:5px 0}
.fc .bars i{display:block;height:12px;background:var(--accent)}.fc .bars i.ok{background:var(--lib-ok)}.fc .bars i.warn{background:var(--lib-tram)}.fc .bars i.crit{background:var(--lib-res)}
.fc .bars b{text-align:right}
.fc .p3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px}@media(max-width:900px){.fc .p3{grid-template-columns:minmax(0,1fr)}}
.fc table{width:100%;border-collapse:collapse;font-size:.88rem}.fc th,.fc td{text-align:left;padding:7px 9px;border-bottom:1px solid var(--line);vertical-align:top}.fc th{color:var(--muted);font-weight:600;font-size:.8rem;background:var(--surface-2);position:sticky;top:0}
.fc tr[data-fcopen]{cursor:pointer}.fc tr[data-fcopen]:hover{background:var(--surface-2)}
.fc .mx td,.fc .mx th{text-align:center}.fc .mx td:first-child,.fc .mx th:first-child{text-align:left}
.fc-ov{position:fixed;inset:0;background:#0009;z-index:60;display:flex;align-items:flex-start;justify-content:center;padding:4vh 10px;overflow:auto}
.fc-ov .panel{width:min(760px,100%)}
.fc-ov dl{display:grid;grid-template-columns:auto minmax(0,1fr);gap:6px 14px;margin:0}.fc-ov dt{color:var(--muted);font-size:.86rem}.fc-ov dd{margin:0}
.fc-ov .thumbs img{width:150px;height:150px}
</style>`;

function chip(name,val,txt,on){return `<button type="button" data-fcchip="${name}" data-v="${esc(val)}" aria-pressed="${!!on}">${esc(txt)}</button>`;}
function view(){
  const S=X().S;if(!F.d)F.d=blank();
  const tabs=[["resumen","Resumen"],["registrar",F.editId?"Editar registro":"Registrar cambio"],["registros","Registros"],["cotizado","Fundación considerada"]];
  const q=ls.get(QKEY,[]);
  let h=css+`<div class="fc stack"><section class="panel stack" style="gap:12px"><div class="spread"><div class="stack" style="gap:2px"><h2>Cambios de fundación vs. considerada</h2><span class="small muted">La inspección registra en terreno cada estructura donde la fundación ejecutada difiere de la considerada, si el contratista lo justificó y con qué respaldo.</span></div>
  <div class="row" style="gap:8px"><label class="field" style="min-width:160px"><span class="lbl">Contratista</span><select id="fc-contr">${contrs().map(c=>`<option ${c===F.contr?"selected":""}>${esc(c)}</option>`).join("")}<option value="" ${!F.contr?"selected":""}>Todos</option></select></label></div></div>
  <div class="tabs2 chips" role="group" aria-label="Vista">${tabs.map(t=>`<button type="button" data-fcvista="${t[0]}" aria-pressed="${F.vista===t[0]}">${t[1]}</button>`).join("")}</div>
  ${q.length?`<div class="banner"><b>${q.length} registro(s) guardado(s) en este equipo sin enviar.</b><button class="btn small" type="button" data-fcqueue="1">Enviar ahora</button></div>`:""}
  ${F.err?`<div class="banner"><b>${esc(F.err)}</b><button class="btn small" type="button" data-fcreload="1">Reintentar</button></div>`:""}</section>`;
  if(!F.loaded&&!F.err)h+=`<section class="panel"><span class="muted">Cargando registros…</span></section>`;
  else h+=({resumen:vResumen,registrar:vForm,registros:vRegistros,cotizado:vCot}[F.vista]||vResumen)();
  return h+`</div>`+(F.open?vDetalle():"");}

function vForm(){const d=F.d;const e=d.est?estById(d.est):null;const cot=e?cotOf(e.id):"";
  const prev=e?rows().filter(r=>r.data.est===e.id&&r.id!==F.editId):[];
  const ref=e?`<div class="ref"><span>Estructura</span><b>${esc(e.id)} · ${esc(e.tipo||"")}${e.torre?" "+esc(e.torre):""}</b><span>Tramo</span><b>${esc(e.tt||"–")}</b><span>Contratista</span><b>${esc(e.contr||"–")}</b><span>Considerada</span><b>${cot?esc(fnm(cot)):"Sin dato"}</b><span>En el avance</span><b>${e.fund?esc(nm(e.fund)):"Sin tipo definido"}</b></div>${prev.length?`<span class="small muted">Ya tiene ${prev.length} registro(s) de cambio.</span>`:""}`:(d.est?`<span class="small" style="color:var(--crit-ink)">No existe la estructura ${esc(d.est)}.</span>`:"");
  return `<section class="panel"><form id="fc-form" class="g2" autocomplete="off">
  <div class="stack" style="gap:12px">
   <label class="field"><span class="lbl">Estructura N°</span><input type="text" id="fc-est" list="fc-ests" inputmode="text" value="${esc(d.est)}" placeholder="Ej. 47"><datalist id="fc-ests">${ests().map(x=>`<option value="${esc(x.id)}">${esc(x.tipo||"")} ${esc(x.torre||"")}</option>`).join("")}</datalist></label>
   <div id="fc-ref" class="stack" style="gap:6px">${ref}</div>
   <div class="field"><span class="lbl">Fundación ejecutada / propuesta en terreno</span><div class="chips">${TIPOS.map(g=>chip("ej",g,nm(g),d.ej===g)).join("")}${chip("ej","otro","Otro",d.ej==="otro")}</div>
   ${d.ej==="otro"?`<input type="text" id="fc-ejotro" value="${esc(d.ejOtro)}" placeholder="Describe la fundación" style="margin-top:6px">`:""}</div>
   <div class="field"><span class="lbl">Motivo del cambio</span><div class="chips">${MOT.map(m=>chip("mot",m,m,d.motivo.includes(m))).join("")}</div>
   ${d.motivo.includes("Otro")?`<input type="text" id="fc-motro" value="${esc(d.motOtro)}" placeholder="Otro motivo" style="margin-top:6px">`:""}</div>
   <div class="row" style="gap:10px;align-items:end"><label class="field" style="flex:1 1 140px"><span class="lbl">Δ hormigón (m³)</span><input type="number" id="fc-dhor" step="0.1" inputmode="decimal" value="${esc(d.dHor)}" placeholder="+/−"></label><label class="field" style="flex:1 1 140px"><span class="lbl">Δ anclas (N°)</span><input type="number" id="fc-dan" step="1" inputmode="numeric" value="${esc(d.dAn)}" placeholder="+/−"></label></div>
   <span class="small muted" style="margin-top:-6px">Opcional: diferencia ejecutado − considerado. Positivo = más obra que lo considerado.</span>
  </div>
  <div class="stack" style="gap:12px">
   <div class="field"><span class="lbl">¿El contratista presentó justificación?</span><div class="chips">${JUS.map(j=>chip("just",j[0],j[1],d.just===j[0])).join("")}</div></div>
   <label class="field"><span class="lbl">Respaldo presentado</span><input type="text" id="fc-doc" value="${esc(d.doc)}" placeholder="RFI, informe geotécnico, ensayo, plano, correo…"></label>
   <label class="field"><span class="lbl">Qué se encontró en terreno</span><textarea id="fc-desc" rows="4" placeholder="Condición observada, profundidad de roca, napa, quién autorizó…">${esc(d.desc)}</textarea></label>
   <div class="field"><span class="lbl">Evaluación de la inspección</span><div class="chips">${EVA.map(v=>chip("eval",v[0],v[1],d.eval===v[0])).join("")}</div></div>
   <div class="field"><span class="lbl">Fotos</span><input type="file" id="fc-fotos" accept="image/*" capture="environment" multiple>
    <div class="thumbs" style="margin-top:6px">${F.fotos.map((p,i)=>`<img alt="Foto ${i+1}" src="${p.path?esc(F.urls[p.path]||""):p.data}">`).join("")}</div></div>
   <div class="row" style="gap:10px;align-items:end"><label class="field" style="flex:1 1 150px"><span class="lbl">Fecha</span><input type="date" id="fc-fecha" value="${esc(d.fecha)}"></label><div class="field" style="flex:1 1 150px"><span class="lbl">Inspector</span><b style="padding:9px 0">${esc(X().S.userName)}</b></div></div>
   <div class="row"><button class="btn primary" type="submit" ${F.saving?"disabled":""}>${F.saving?"Guardando…":F.editId?"Guardar cambios":"Guardar registro"}</button><button class="btn ghost" type="button" data-fcclear="1">${F.editId?"Cancelar edición":"Limpiar"}</button></div>
   ${F.msg?`<b role="status">${esc(F.msg)}</b>`:""}
  </div></form></section>`;}

function bars(list,cls){const mx=Math.max(1,...list.map(r=>r[1]));return `<div class="bars">${list.length?list.map(r=>`<div><span>${esc(r[0])}</span><i class="${r[2]||cls||""}" style="width:${r[1]/mx*100}%"></i><b class="num">${r[1]}</b></div>`).join(""):`<span class="small muted">Sin datos.</span>`}</div>`;}
function detect(L){/* estructuras cuyo tipo en el avance ya difiere del considerado y no tienen registro de cambio */
  return ests().filter(e=>e.fund&&cotOf(e.id)&&fam(e.fund)!==cotOf(e.id)&&!L[e.id]);}
function vResumen(){const E=ests();const ids=new Set(E.map(e=>e.id));const L=latest();const last=Object.values(L).filter(r=>ids.has(r.data.est));
  const by=k=>last.filter(r=>r.data.eval===k).length;const n=last.length,j=by("just"),p=by("pend"),nj=by("nojust");const det=detect(L);
  const nCot=E.filter(e=>cotOf(e.id)).length;
  const cnt=f=>{const m={};for(const r of last)for(const k of [].concat(f(r.data)))if(k)m[k]=(m[k]||0)+1;return m};
  const mot=cnt(d=>(d.motivo||[]).map(x=>x==="Otro"&&d.motOtro?"Otro":x));const ju=cnt(d=>d.just);
  let dH=0,dA=0,nH=0;for(const r of last){if(r.data.dHor!==""&&r.data.dHor!=null){dH+=Number(r.data.dHor)||0;nH++;}if(r.data.dAn!==""&&r.data.dAn!=null)dA+=Number(r.data.dAn)||0;}
  const tx=["",...FAMS,"otro"];const M={};for(const r of last){const a=fam(r.data.cot||""),b=r.data.ej==="otro"?"otro":fam(r.data.ej);M[a+"|"+b]=(M[a+"|"+b]||0)+1;}
  const sg=v=>(v>0?"+":"")+fmt(v);
  const head=n?`${n} de ${E.length} estructuras con cambio de fundación registrado: ${nj} sin justificación válida y ${p} esperando respaldo`:"Sin cambios de fundación registrados";
  const open=last.filter(r=>r.data.eval!=="just").sort((a,b)=>idNum(a.data.est)-idNum(b.data.est));
  return `<section class="panel stack"><div class="stack" style="gap:4px"><h2 style="font-size:1.5rem">${esc(head)}</h2><span class="small muted">${rows().length} registro(s) en total; se cuenta el último registro de cada estructura.${nCot<E.length?` Hay fundación considerada para ${nCot} de ${E.length} estructuras: cárgala en «Fundación considerada».`:""}</span></div>
  <div class="kp"><div><b class="num">${n}</b><span class="small muted">con cambio</span></div><div class="ok"><b class="num">${j}</b><span class="small muted">justificados</span></div><div class="warn"><b class="num">${p}</b><span class="small muted">pendientes de respaldo</span></div><div class="crit"><b class="num">${nj}</b><span class="small muted">no justificados</span></div><div class="det"><b class="num">${det.length}</b><span class="small muted">distinta a la considerada en el avance, sin registro</span></div></div>
  <div class="stack" style="gap:6px"><div class="strip" aria-label="Estado por estructura">${E.map(e=>{const r=L[e.id];const c=r?(EV[r.data.eval]||[])[2]||"":(det.includes(e)?"det":"");return `<span class="${c}" title="${esc(e.id)}${r?" · "+esc(tnm(r.data.ej,r.data.ejOtro)):""}"></span>`}).join("")}</div>
  <div class="row small muted" style="gap:14px"><span><span class="pill ok">&nbsp;</span> Justificado</span><span><span class="pill warn">&nbsp;</span> Pendiente</span><span><span class="pill crit">&nbsp;</span> No justificado</span><span><span class="pill det">&nbsp;</span> Distinta en el avance, sin registro</span></div></div></section>
  <section class="panel stack" style="gap:8px"><h3>Resumen por fundación considerada</h3>${famTable()}</section>
  <div class="p3"><section class="panel"><h3>Evaluación de la inspección</h3>${bars(EVA.map(e=>[e[1],by(e[0]),e[2]]))}<h3 style="margin-top:14px">Justificación del contratista</h3>${bars(JUS.map(x=>[x[1],ju[x[0]]||0]))}</section>
  <section class="panel"><h3>Motivos declarados</h3>${bars(Object.entries(mot).sort((a,b)=>b[1]-a[1]))}</section>
  <section class="panel"><h3>Diferencia de obra declarada</h3><p><b style="font:600 1.6rem var(--f-disp)">${sg(dH)}</b> m³ de hormigón</p><p><b style="font:600 1.6rem var(--f-disp)">${sg(dA)}</b> anclas</p><span class="small muted">Suma de lo que la inspección indicó en ${nH} de ${n} registros.</span></section></div>
  <section class="panel stack" style="gap:8px"><h3>Considerada → ejecutada (cambios registrados)</h3><div class="tbl-wrap"><table class="mx"><thead><tr><th>Considerada \\ Ejecutada</th>${tx.slice(1).map(b=>`<th>${esc(fnm(b))}</th>`).join("")}</tr></thead><tbody>${tx.map(a=>{const tot=tx.slice(1).reduce((s,b)=>s+(M[a+"|"+b]||0),0);if(!tot)return "";return `<tr><th>${a?esc(fnm(a)):"Sin dato"}</th>${tx.slice(1).map(b=>`<td class="num">${M[a+"|"+b]||""}</td>`).join("")}</tr>`}).join("")||`<tr><td colspan="5" class="muted">Sin cambios.</td></tr>`}</tbody></table></div>
  <span class="small muted">Anclas helicoidales incluye cabezal metálico y cabezal de hormigón; bloque-zapata se compara con zapata-vástago.</span></section>
  <section class="panel stack" style="gap:8px"><h3>Por resolver con el contratista</h3><div class="tbl-wrap"><table><thead><tr><th>Estructura</th><th>Cambio</th><th>Justificación</th><th>Evaluación</th><th>Fecha</th></tr></thead><tbody>${open.map(r=>`<tr data-fcopen="${esc(r.id)}"><td><b>${esc(r.data.est)}</b></td><td>${esc(r.data.cot?fnm(r.data.cot):"?")} → <b>${esc(tnm(r.data.ej,r.data.ejOtro))}</b></td><td>${esc(JU[r.data.just]||"")}${r.data.doc?" · "+esc(r.data.doc):""}</td><td><span class="pill ${(EV[r.data.eval]||[])[2]||""}">${esc((EV[r.data.eval]||[])[1]||"")}</span></td><td class="num">${esc(X().fmtD(r.data.fecha))}</td></tr>`).join("")||`<tr><td colspan="5" class="muted">Nada pendiente.</td></tr>`}</tbody></table></div></section>
  ${det.length?`<section class="panel stack" style="gap:8px"><h3>Distinta a la considerada en el avance y sin registro de cambio</h3><span class="small muted">El tipo de fundación con que se registra el avance no coincide con la fundación considerada. Falta que la inspección documente el cambio y la justificación.</span><div class="tbl-wrap"><table><thead><tr><th>Estructura</th><th>Considerada</th><th>En el avance</th><th></th></tr></thead><tbody>${det.map(e=>`<tr><td><b>${esc(e.id)}</b></td><td>${esc(fnm(cotOf(e.id)))}</td><td>${esc(nm(e.fund))}</td><td><button class="btn small" type="button" data-fcnew="${esc(e.id)}">Registrar</button></td></tr>`).join("")}</tbody></table></div></section>`:""}`;}

function filtered(){const ids=new Set(ests().map(e=>e.id));const q=F.q.trim().toLowerCase();
  return rows().filter(r=>(!F.contr||ids.has(r.data.est))&&(!F.fe||r.data.eval===F.fe)&&(!F.fr||(F.fr==="none"?!r.data.rev:r.data.rev===F.fr))&&(!q||JSON.stringify([r.data.est,fnm(r.data.cot||""),tnm(r.data.ej,r.data.ejOtro),r.data.motivo,r.data.desc,r.data.doc,r.data.insp]).toLowerCase().includes(q)))
   .sort((a,b)=>idNum(a.data.est)-idNum(b.data.est)||String(b.data.fecha).localeCompare(a.data.fecha));}
function vRegistros(){const r=filtered();
  return `<section class="panel stack" style="gap:10px"><div class="row" style="align-items:end"><label class="field" style="flex:2 1 200px"><span class="lbl">Buscar</span><input type="search" id="fc-q" value="${esc(F.q)}" placeholder="Estructura, tipo, texto"></label>
  <label class="field" style="flex:1 1 160px"><span class="lbl">Evaluación</span><select id="fc-fe"><option value="">Todas</option>${EVA.map(e=>`<option value="${e[0]}" ${F.fe===e[0]?"selected":""}>${e[1]}</option>`).join("")}</select></label>
  <label class="field" style="flex:1 1 160px"><span class="lbl">Revisión oficina</span><select id="fc-fr"><option value="">Todas</option><option value="none" ${F.fr==="none"?"selected":""}>Sin revisar</option>${REV.map(e=>`<option value="${e[0]}" ${F.fr===e[0]?"selected":""}>${e[1]}</option>`).join("")}</select></label>
  <button class="btn small ghost" type="button" data-fccsv="1">Descargar CSV</button></div>
  <div class="tbl-wrap" style="max-height:70vh" id="fc-tw" data-keep-scroll><table><thead><tr><th>Estructura</th><th>Considerada</th><th>Ejecutada</th><th>Motivo</th><th>Contratista</th><th>Evaluación ITO</th><th>Oficina</th><th>Fecha</th><th>Inspector</th></tr></thead><tbody>${r.map(x=>{const d=x.data;return `<tr data-fcopen="${esc(x.id)}"><td><b>${esc(d.est)}</b></td><td>${d.cot?esc(fnm(d.cot)):"–"}</td><td><b>${esc(tnm(d.ej,d.ejOtro))}</b></td><td>${esc((d.motivo||[]).join("; "))}</td><td>${esc(JU[d.just]||"")}</td><td><span class="pill ${(EV[d.eval]||[])[2]||""}">${esc((EV[d.eval]||[])[1]||"")}</span></td><td>${esc(RV[d.rev]||"Sin revisar")}</td><td class="num">${esc(X().fmtD(d.fecha))}</td><td>${esc(d.insp||"")}</td></tr>`}).join("")||`<tr><td colspan="9" class="muted">Sin registros.</td></tr>`}</tbody></table></div>
  <span class="small muted">${r.length} de ${rows().length} registros. Toca uno para ver el detalle y las fotos${X().S.canAdmin?" o registrar la revisión de oficina":""}.</span></section>`;}

/* Comparación por estructura, como la hoja «Detalle por torre»: considerada vs. real (último cambio registrado o tipo del avance) */
function compara(e,L){const c=cotOf(e.id),r=realOf(e,L),fr=r==="otro"?"otro":fam(r),reg=L[e.id];
  if(!c)return {k:"sin",t:"Sin dato considerado"};
  if(!r)return {k:"pend",t:"Pendiente"};
  if(fr===c)return {k:"ok",t:"Coincide"};
  if(!reg)return {k:"det",t:"Diferente · sin registro"};
  const ev=reg.data.eval;return {k:ev==="just"?"just":ev==="nojust"?"nojust":"rev",t:ev==="just"?"Diferente · justificado":ev==="nojust"?"Diferente · no justificado":"Diferente · pendiente de respaldo"};}
function famTable(){const E=ests(),L=latest();const z=()=>({n:0,reg:0,ok:0,dif:0,pend:0,just:0,nojust:0,rev:0});const T={};const tot=z();
  for(const e of E){const c=cotOf(e.id);if(!c)continue;const x=T[c]||(T[c]=z());const k=compara(e,L).k;
    for(const o of [x,tot]){o.n++;if(k==="pend")o.pend++;else{o.reg++;if(k==="ok")o.ok++;else{o.dif++;if(k==="just")o.just++;else if(k==="nojust")o.nojust++;else o.rev++;}}}}
  const row=(t,o,b)=>`<tr${b?' style="font-weight:600"':""}><td>${esc(t)}</td>${["n","reg","ok","dif","pend","just","nojust","rev"].map(k=>`<td class="num">${o[k]}</td>`).join("")}</tr>`;
  return `<div class="tbl-wrap"><table class="mx"><thead><tr><th>Fundación considerada</th><th>Cantidad</th><th>Con tipo real</th><th>Coinciden</th><th>Diferentes</th><th>Pendientes</th><th>Justificadas</th><th>Sin justificar</th><th>Por revisar</th></tr></thead><tbody>${FAMS.filter(f=>T[f]).map(f=>row(fnm(f),T[f])).join("")}${tot.n?row("Total",tot,1):`<tr><td colspan="9" class="muted">Sin fundación considerada cargada.</td></tr>`}</tbody></table></div>
  <span class="small muted">Tipo real: el del último cambio registrado o, si no hay, el tipo con que se registra el avance. «Por revisar» = diferentes sin registro de cambio o pendientes de respaldo.</span>`;}
function vCot(){const E=ests();const L=latest();const S=X().S;const cls={ok:"ok",pend:"",sin:"",det:"det",just:"ok",nojust:"crit",rev:"warn"};
  return `<section class="panel stack" style="gap:10px"><div class="stack" style="gap:4px"><h3>Fundación considerada por estructura</h3><span class="small muted">Es la referencia contra la que se comparan los cambios. ${E.filter(e=>cotOf(e.id)).length} de ${E.length} estructuras con dato.</span></div>
  ${famTable()}
  ${S.canAdmin?`<details><summary style="cursor:pointer;font-weight:600;padding:6px 0">Cargar o actualizar la fundación considerada (pegar desde Excel)</summary><div class="stack" style="gap:8px;margin-top:8px"><span class="small muted">Dos columnas: torre y fundación considerada (Anclas helicoidales, Pilas o Bloque-zapata; también se aceptan AM, AH, ZV y PI). Solo se reemplazan las torres pegadas.</span><textarea id="fc-paste" rows="6" placeholder="T1&#9;Pilas&#10;T5&#9;Anclas helicoidales"></textarea><div class="row"><button class="btn small" type="button" data-fcpaste="1">Guardar</button>${F.pasteMsg?`<span class="small">${esc(F.pasteMsg)}</span>`:""}</div></div></details>`:`<span class="small muted">Solo un administrador puede cargar la fundación considerada.</span>`}
  <div class="tbl-wrap" style="max-height:70vh"><table><thead><tr><th>Torre</th><th>Tramo</th><th>Estructura</th><th>Considerada</th><th>Real</th><th>Comparación</th></tr></thead><tbody>${E.map(e=>{const c=cotOf(e.id);const r=L[e.id];const re=realOf(e,L);const k=compara(e,L);return `<tr ${r?`data-fcopen="${esc(r.id)}"`:""}><td><b>${esc(e.id)}</b></td><td>${esc(e.tt||"")}</td><td>${esc(e.tipo||"")} ${esc(e.torre||"")}</td><td>${c?esc(fnm(c)):`<span class="muted">Sin dato</span>`}</td><td>${re?esc(tnm(re,r&&r.data.ejOtro)):`<span class="muted">–</span>`}</td><td>${cls[k.k]?`<span class="pill ${cls[k.k]}">${esc(k.t)}</span>`:`<span class="muted">${esc(k.t)}</span>`}${k.k==="det"?` <button class="btn small" type="button" data-fcnew="${esc(e.id)}">Registrar</button>`:""}</td></tr>`}).join("")}</tbody></table></div></section>`;}

function vDetalle(){const r=F.rows.get(F.open);if(!r){F.open=null;return "";}const d=r.data;const S=X().S;
  return `<div class="fc fc-ov" data-fcov="1"><div class="panel stack" role="dialog" aria-modal="true" aria-label="Registro estructura ${esc(d.est)}">
  <div class="spread"><h2 style="font-size:1.5rem">Estructura ${esc(d.est)} <span class="pill ${(EV[d.eval]||[])[2]||""}">${esc((EV[d.eval]||[])[1]||"")}</span></h2><button class="btn small ghost" type="button" data-fcclose="1">Cerrar</button></div>
  <dl><dt>Considerada</dt><dd>${d.cot?esc(fnm(d.cot)):"Sin dato"}</dd><dt>Ejecutada</dt><dd><b>${esc(tnm(d.ej,d.ejOtro))}</b></dd><dt>Motivo</dt><dd>${esc((d.motivo||[]).map(m=>m==="Otro"&&d.motOtro?"Otro: "+d.motOtro:m).join("; "))}</dd>
  <dt>Contratista</dt><dd>${esc(JU[d.just]||"")}${d.doc?`<br>Respaldo: ${esc(d.doc)}`:""}</dd><dt>Terreno</dt><dd>${esc(d.desc)||"–"}</dd>
  <dt>Δ obra</dt><dd>${d.dHor!==""&&d.dHor!=null?fmt(Number(d.dHor))+" m³ hormigón":""}${d.dAn!==""&&d.dAn!=null?" · "+fmt(Number(d.dAn),0)+" anclas":""}</dd><dt>Registró</dt><dd>${esc(d.insp||"")} · ${esc(X().fmtD(d.fecha))}</dd></dl>
  <div class="thumbs">${(d.fotos||[]).map(p=>F.urls[p]?`<a href="${esc(F.urls[p])}" target="_blank" rel="noopener"><img alt="Foto" src="${esc(F.urls[p])}"></a>`:`<span class="small muted">Cargando foto…</span>`).join("")}</div>
  <div class="stack" style="gap:8px;border-top:1px solid var(--line);padding-top:12px"><h3>Revisión de oficina</h3>
  ${S.canAdmin?`<div class="chips">${REV.map(x=>chip("rev",x[0],x[1],(F.revSel??d.rev)===x[0])).join("")}</div><textarea id="fc-revt" rows="3" placeholder="Comentario (p. ej. se solicita informe geotécnico antes de aprobar la mayor obra)">${esc(F.revTxt??d.revCom??"")}</textarea>`
   :`<span>${esc(RV[d.rev]||"Sin revisar")}${d.revCom?" · "+esc(d.revCom):""}</span>`}
  ${d.revFecha?`<span class="small muted">Revisado ${esc(X().fmtD(d.revFecha))}${d.revPor?" por "+esc(d.revPor):""}</span>`:""}
  <div class="row">${S.canAdmin?`<button class="btn primary" type="button" data-fcrev="1">Guardar revisión</button>`:""}${canEditRow(r)?`<button class="btn ghost" type="button" data-fcedit="${esc(r.id)}">Editar registro</button>`:""}${S.canAdmin?`<button class="btn ghost" type="button" data-fcdel="${esc(r.id)}" style="margin-left:auto;color:var(--crit-ink)">${F.delAsk?"Confirmar: eliminar":"Eliminar"}</button>`:""}</div></div>
  </div></div>`;}

/* ---------- pintar ---------- */
let root=null;
function paint(){if(!root||!document.body.contains(root))return;F.pend=false;
  const ae=document.activeElement;const fid=ae&&root.contains(ae)&&ae.id?ae.id:null;const sel=fid&&ae.selectionStart!=null?ae.selectionStart:null;
  const tw=root.querySelector("#fc-tw");const st=tw?tw.scrollTop:0;
  root.innerHTML=view();
  const tw2=root.querySelector("#fc-tw");if(tw2)tw2.scrollTop=st;
  if(fid){const el=document.getElementById(fid);if(el){el.focus({preventScroll:true});if(sel!=null&&el.setSelectionRange)try{el.setSelectionRange(sel,sel)}catch(e){}}}
  if(F.open){const r=F.rows.get(F.open);if(r&&(r.data.fotos||[]).some(p=>!F.urls[p]))signed(r.data.fotos).then(()=>paint()).catch(()=>{});}
  if(F.fotos.some(p=>p.path&&!F.urls[p.path]))signed(F.fotos.filter(p=>p.path).map(p=>p.path)).then(()=>paint()).catch(()=>{});}
function soft(){if(!root)return;const ae=document.activeElement;if(ae&&root.contains(ae)&&/^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName)&&ae.type!=="file"){F.pend=true;return;}paint();}
function mount(el){root=el;if(!F.loaded&&!F.loading)load();paint();}

/* ---------- eventos ---------- */
function readInputs(){const d=F.d;const v=id=>{const el=document.getElementById(id);return el?el.value:undefined};
  for(const [id,k] of [["fc-est","est"],["fc-ejotro","ejOtro"],["fc-motro","motOtro"],["fc-doc","doc"],["fc-desc","desc"],["fc-dhor","dHor"],["fc-dan","dAn"],["fc-fecha","fecha"]]){const x=v(id);if(x!==undefined)d[k]=x;}}
function clearForm(){F.d=blank();F.fotos=[];F.editId=null;F.msg="";}
function startEdit(r){const d=r.data;F.d={est:d.est,ej:d.ej,ejOtro:d.ejOtro||"",motivo:[...(d.motivo||[])],motOtro:d.motOtro||"",just:d.just,doc:d.doc||"",desc:d.desc||"",eval:d.eval,dHor:d.dHor??"",dAn:d.dAn??"",fecha:d.fecha};
  F.fotos=(d.fotos||[]).map(p=>({path:p}));F.editId=r.id;F.open=null;F.vista="registrar";F.msg="";}
async function save(){readInputs();const d=F.d;const S=X().S;
  const e=estById(d.est.trim().replace(/^T0*/i,""));
  const err=!e?"Indica una estructura válida.":!d.ej?"Indica la fundación ejecutada.":d.ej==="otro"&&!d.ejOtro.trim()?"Describe la fundación ejecutada.":!d.motivo.length?"Marca al menos un motivo.":!d.just?"Indica si el contratista justificó.":!d.eval?"Indica la evaluación de la inspección.":"";
  if(err){F.msg=err;paint();return;}
  const id=F.editId||("fc_"+Date.now().toString(36)+Math.random().toString(36).slice(2,6));
  const old=F.rows.get(id);
  const data={est:e.id,sec:e.sec,contr:e.contr||"",tt:e.tt||"",cot:old?old.data.cot:cotOf(e.id),ej:d.ej,ejOtro:d.ej==="otro"?d.ejOtro.trim():"",motivo:d.motivo,motOtro:d.motivo.includes("Otro")?d.motOtro.trim():"",just:d.just,doc:d.doc.trim(),desc:d.desc.trim(),eval:d.eval,
    dHor:d.dHor===""?"":Number(d.dHor),dAn:d.dAn===""?"":Number(d.dAn),fecha:d.fecha||X().today(),insp:old?old.data.insp:S.userName,inspEmail:old?old.data.inspEmail:S.userEmail,fotos:F.fotos.filter(p=>p.path).map(p=>p.path)};
  if(old)for(const k of ["rev","revCom","revFecha","revPor"])if(old.data[k]!=null)data[k]=old.data[k];
  if(old&&old.data.cot===undefined)data.cot=cotOf(e.id);
  const rec={id,data,fotosPend:F.fotos.filter(p=>!p.path).map(p=>p.data)};
  F.saving=true;F.msg="";paint();
  try{await send(rec);F.saving=false;clearForm();F.msg=`Registro de la estructura ${e.id} guardado.`;X().toast(F.msg);}
  catch(ex){F.saving=false;const q=ls.get(QKEY,[]).filter(x=>x.id!==id);q.push(rec);
    if(ls.set(QKEY,q)){clearForm();F.msg="Sin conexión o sin permiso: quedó guardado en este equipo. Envíalo con «Enviar ahora» cuando tengas señal.";}
    else F.msg="No se pudo guardar ni enviar (memoria del equipo llena). Prueba con menos fotos.";
    X().toast(F.msg,true);}
  paint();}
function mapTipo(t){const s=String(t||"").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").trim();
  if(/^(am|ah|amet|ahor)$/.test(s)||/ancla/.test(s))return "anc";
  if(/^(zv|bz)$/.test(s)||/zapata|bloque/.test(s))return "bz";
  if(/^(pi|pila|pilas)$/.test(s)||/pila/.test(s))return "pila";return "";}
async function savePaste(){const t=(document.getElementById("fc-paste")||{}).value||"";const cot={...F.cot};let ok=0;const bad=[],noTipo=[];
  for(const line of t.split(/\r?\n/)){const c=line.split(/\t|;/).map(x=>x.trim());if(!c[0])continue;const e=estById(c[0].replace(/^T0*/i,""));const g=mapTipo(c[1]);
    if(!e){if(!/^estr|^torre|^n/i.test(c[0]))bad.push(c[0]);continue;}if(!g){noTipo.push(c[0]);continue;}cot[e.id]=g;ok++;}
  if(!ok){F.pasteMsg="No se reconoció ninguna fila.";paint();return;}
  const {error}=await X().sb().from("config").upsert({id:"fund_cot",data:{cot,ts:Date.now(),por:X().S.userEmail}});
  if(error){F.pasteMsg="No se pudo guardar: "+error.message;paint();return;}
  F.cot=cot;F.pasteMsg=`${ok} estructuras guardadas.`+(bad.length?` No encontradas: ${bad.slice(0,8).join(", ")}${bad.length>8?"…":""}.`:"")+(noTipo.length?` Sin tipo reconocido: ${noTipo.slice(0,8).join(", ")}${noTipo.length>8?"…":""}.`:"");paint();}
function csv(){const H=["Estructura","Tramo","Contratista","Fundación considerada","Fundación ejecutada","Motivo","Justificación contratista","Respaldo","Descripción terreno","Evaluación ITO","Δ hormigón (m³)","Δ anclas","Revisión oficina","Comentario oficina","Fecha","Inspector","N° fotos"];
  const q=v=>{const s=String(v??"");return /[;"\n\r]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s};
  const L=filtered().map(r=>{const d=r.data;return [d.est,d.tt,d.contr,d.cot?fnm(d.cot):"",tnm(d.ej,d.ejOtro),(d.motivo||[]).map(m=>m==="Otro"&&d.motOtro?"Otro: "+d.motOtro:m).join(" / "),JU[d.just]||"",d.doc,d.desc,(EV[d.eval]||[])[1]||"",d.dHor,d.dAn,RV[d.rev]||"Sin revisar",d.revCom,d.fecha,d.insp,(d.fotos||[]).length].map(q).join(";")});
  const blob=new Blob(["﻿"+[H.join(";"),...L].join("\r\n")],{type:"text/csv;charset=utf-8"});const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download=`Cambios fundaciones ${F.contr||"todos"} ${X().today()}.csv`;document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},500);}

document.addEventListener("click",async ev=>{if(!root||!root.contains(ev.target))return;const t=ev.target;
  const b=t.closest("[data-fcvista],[data-fcchip],[data-fcopen],[data-fcclose],[data-fcclear],[data-fcqueue],[data-fcreload],[data-fccsv],[data-fcpaste],[data-fcnew],[data-fcedit],[data-fcrev],[data-fcdel]");
  if(!b){if(t.dataset&&t.dataset.fcov){F.open=null;F.delAsk=false;paint();}return;}
  ev.stopPropagation();const ds=b.dataset;
  if(ds.fcvista){readInputs();F.vista=ds.fcvista;F.msg="";paint();return;}
  if(ds.fcchip){const n=ds.fcchip,v=ds.v;
    if(n==="rev"){F.revTxt=(document.getElementById("fc-revt")||{}).value;F.revSel=v;paint();return;}
    readInputs();if(n==="mot"){const m=F.d.motivo;const i=m.indexOf(v);i<0?m.push(v):m.splice(i,1);}else F.d[n]=v;paint();return;}
  if(ds.fcopen){F.open=ds.fcopen;F.revSel=undefined;F.revTxt=undefined;F.delAsk=false;paint();return;}
  if(ds.fcclose){F.open=null;F.delAsk=false;paint();return;}
  if(ds.fcclear){clearForm();paint();return;}
  if(ds.fcqueue){sendQueue(false);return;}
  if(ds.fcreload){load();return;}
  if(ds.fccsv){csv();return;}
  if(ds.fcpaste){savePaste();return;}
  if(ds.fcnew){clearForm();F.d.est=ds.fcnew;F.vista="registrar";paint();return;}
  if(ds.fcedit){const r=F.rows.get(ds.fcedit);if(r)startEdit(r);paint();return;}
  if(ds.fcrev){const r=F.rows.get(F.open);if(!r)return;const S=X().S;const data={...r.data,rev:F.revSel??r.data.rev??"",revCom:((document.getElementById("fc-revt")||{}).value||"").trim(),revFecha:X().today(),revPor:S.userName};
    const {error}=await X().sb().from("fund_cambios").update({data}).eq("id",r.id);
    if(error)X().toast("No se pudo guardar la revisión: "+error.message,true);else{F.rows.set(r.id,{...r,data});X().toast("Revisión guardada.");F.revSel=undefined;F.revTxt=undefined;}paint();return;}
  if(ds.fcdel){if(!F.delAsk){F.delAsk=true;paint();return;}const id=ds.fcdel;const r=F.rows.get(id);
    const {error}=await X().sb().from("fund_cambios").delete().eq("id",id);
    if(error){X().toast("No se pudo eliminar: "+error.message,true);}else{if(r&&(r.data.fotos||[]).length)X().sb().storage.from("fund-fotos").remove(r.data.fotos).catch(()=>{});F.rows.delete(id);F.open=null;F.delAsk=false;X().toast("Registro eliminado.");}paint();return;}
},true);
document.addEventListener("submit",ev=>{if(ev.target&&ev.target.id==="fc-form"){ev.preventDefault();ev.stopPropagation();save();}},true);
document.addEventListener("input",ev=>{if(!root||!root.contains(ev.target))return;const t=ev.target;ev.stopPropagation();
  if(t.id==="fc-q"){F.q=t.value;clearTimeout(F.qt);F.qt=setTimeout(()=>{const s=root.querySelector("#fc-tw");if(s)paint();},250);return;}
  if(t.id==="fc-est"){readInputs();const r=root.querySelector("#fc-ref");if(r){const keep=F.d;const tmp=document.createElement("div");tmp.innerHTML=vForm();const nr=tmp.querySelector("#fc-ref");if(nr)r.innerHTML=nr.innerHTML;F.d=keep;}return;}
  if(t.id&&t.id.startsWith("fc-"))readInputs();},true);
document.addEventListener("change",async ev=>{if(!root||!root.contains(ev.target))return;const t=ev.target;ev.stopPropagation();
  if(t.id==="fc-contr"){F.contr=t.value;paint();return;}
  if(t.id==="fc-fe"){F.fe=t.value;paint();return;}
  if(t.id==="fc-fr"){F.fr=t.value;paint();return;}
  if(t.id==="fc-fotos"){readInputs();for(const f of t.files){try{F.fotos.push({data:await shrink(f)});}catch(e){}}paint();return;}},true);
document.addEventListener("focusout",()=>{if(F.pend)setTimeout(()=>{const ae=document.activeElement;if(ae&&root&&root.contains(ae)&&/^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName))return;if(F.pend)paint();},80);});
document.addEventListener("keydown",ev=>{if(ev.key==="Escape"&&F.open){F.open=null;paint();}});
window.addEventListener("online",()=>{if(ls.get(QKEY,[]).length&&F.loaded)sendQueue(true);});

window.FC={mount,reset(){if(F.chan){try{X().sb().removeChannel(F.chan)}catch(e){}}F.chan=null;F.loaded=false;F.rows=new Map();F.cot={};F.urls={};}};
})();

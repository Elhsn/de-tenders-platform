'use strict';
const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const val=v=>(v===null||v===undefined||v==='')?'غير مذكور':v;
const fmtDate=v=>{if(!v)return'غير مذكور';const d=new Date(v);return isNaN(d)?v:d.toLocaleDateString('ar-EG',{year:'numeric',month:'long',day:'numeric'});};
let tenders=[],sources=[],filtered=[];
const LS='de-tenders-tracking-v1';
const loadTracking=()=>{try{return JSON.parse(localStorage.getItem(LS))||{}}catch{return{}}};
const saveTracking=t=>localStorage.setItem(LS,JSON.stringify(t));

function deadlineState(t){
  if(!t.deadlineDate)return'unknown';
  const days=(new Date(t.deadlineDate)-new Date())/864e5;
  if(days<0)return'past'; if(days<=14)return'soon'; return'open';
}
function renderStats(){
  const hot=tenders.filter(t=>t.relevance>=80).length;
  const erpAi=tenders.filter(t=>(t.fields||[]).some(f=>f.includes('ERP')||f.includes('ذكاء اصطناعي'))).length;
  const open=tenders.filter(t=>['open','soon'].includes(deadlineState(t))).length;
  $('stats').innerHTML=[[tenders.length,'مناقصة مرصودة'],[sources.length,'مصدر في السجل'],[erpAi,'ERP وذكاء اصطناعي'],[hot,'صلة 80 فأكثر'],[open,'موعدها لم يمر']]
    .map(([n,l])=>`<div class="stat"><b>${n}</b><span>${l}</span></div>`).join('');
}
function fillFilters(){
  const fields=[...new Set(tenders.flatMap(t=>t.fields||[t.field]).filter(Boolean))].sort();
  $('field').innerHTML='<option value="">كل المجالات</option>'+fields.map(f=>`<option>${esc(f)}</option>`).join('');
  $('source').innerHTML='<option value="">كل المصادر</option>'+sources.map(s=>`<option value="${esc(s.key)}">${esc(s.name)}</option>`).join('');
}
function apply(){
  const q=$('q').value.trim().toLowerCase(),f=$('field').value,src=$('source').value,
        rel=+$('rel').value,dl=$('deadline').value,sort=$('sort').value;
  filtered=tenders.filter(t=>{
    if(f&&!(t.fields||[]).includes(f))return false;
    if(src&&!(t.sources||[]).some(s=>s.sourceKey===src)&&t.primarySource!==src)return false;
    if(t.relevance<rel)return false;
    if(dl&&deadlineState(t)!==dl)return false;
    if(q){const hay=[t.entity,t.description,t.field,(t.fields||[]).join(' '),(t.matchedKeywords||[]).join(' '),t.tenderNumber].join(' ').toLowerCase();
      if(!hay.includes(q))return false;}
    return true;
  });
  filtered.sort((a,b)=>sort==='newest'?new Date(b.publishedAt||0)-new Date(a.publishedAt||0)
    :sort==='deadline'?(a.deadlineDate||'9999').localeCompare(b.deadlineDate||'9999')
    :b.relevance-a.relevance);
  $('count').textContent=`عرض ${filtered.length} من ${tenders.length} مناقصة`;
  $('empty').hidden=filtered.length>0;
  const tracking=loadTracking();
  $('list').innerHTML=filtered.map(t=>{
    const st=deadlineState(t),tr=tracking[t.id];
    return `<article class="card">
      <div><span class="badge ${t.relevance>=80?'hot':''}">صلة ${t.relevance}</span><span class="badge">${esc(val(t.field))}</span>
      ${st==='soon'?'<span class="badge soon">الموعد قريب</span>':''}${tr&&tr.status?`<span class="badge">${esc(tr.status)}</span>`:''}</div>
      <h3>${esc(val(t.description))}</h3>
      <div class="entity">${esc(val(t.entity))}</div>
      <div class="meta">النشر: ${fmtDate(t.publishedAt)} · الموعد النهائي: ${esc(val(t.deadlineRaw||fmtDate(t.deadlineDate)))}<br>
      النوع: ${esc(val(t.tenderType))} · الرقم: ${esc(val(t.tenderNumber))} · المصادر: ${(t.sources||[]).length||1}</div>
      <div class="actions">
        <button class="details" data-id="${esc(t.id)}">التفاصيل</button>
        ${t.sourceUrl?`<a class="src" href="${esc(t.sourceUrl)}" target="_blank" rel="noopener">المصدر</a>`:''}
        ${t.applyUrl?`<a class="apply" href="${esc(t.applyUrl)}" target="_blank" rel="noopener">التقديم</a>`:''}
      </div></article>`;
  }).join('');
  document.querySelectorAll('.details').forEach(b=>b.onclick=()=>openModal(b.dataset.id));
}
function openModal(id){
  const t=tenders.find(x=>x.id===id); if(!t)return;
  const tracking=loadTracking(),tr=tracking[id]||{status:'',notes:''};
  const rows=[['الجهة',t.entity],['الوصف',t.description],['تاريخ النشر',fmtDate(t.publishedAt)],
    ['نوع الطرح',t.tenderType],['رقم الطرح',t.tenderNumber],['المجال الأساسي',t.field],
    ['المجالات',(t.fields||[]).join('، ')||null],['درجة الصلة',t.relevance],['سبب المطابقة',t.matchReason],
    ['الكلمات المفتاحية',(t.matchedKeywords||[]).join('، ')||null],['الجريدة',t.newspaper],
    ['جلسة الاستفسارات',t.inquiryRaw||fmtDate(t.inquiryDate)],['الموعد النهائي',t.deadlineRaw||fmtDate(t.deadlineDate)],
    ['شراء الكراسة',t.bookletDeadlineRaw||fmtDate(t.bookletDeadlineDate)],['سعر الكراسة',t.bookletPriceRaw],
    ['التأمين الابتدائي',t.guaranteeRaw],['بيانات التقديم',t.applyInfo]];
  $('modalBody').innerHTML=`<h2>${esc(val(t.description))}</h2>
    <dl class="kv">${rows.map(([k,v])=>`<dt>${k}</dt><dd>${esc(val(v))}</dd>`).join('')}</dl>
    <h3>ظهرت هذه المناقصة في</h3>
    <ul>${(t.sources||[]).map(s=>`<li>${esc(val(s.sourceName))}: <a href="${esc(s.sourceUrl)}" target="_blank" rel="noopener">رابط المصدر</a>
      ${s.applyUrl?` · <a href="${esc(s.applyUrl)}" target="_blank" rel="noopener">رابط التقديم</a>`:''}</li>`).join('')||'<li>غير مذكور</li>'}</ul>
    ${t.applyUrl?`<p><a class="apply" style="padding:8px 16px;border-radius:9px;text-decoration:none;font-weight:700" href="${esc(t.applyUrl)}" target="_blank" rel="noopener">رابط التقديم الرسمي</a></p>`:''}
    ${t.fullText?`<h3>نص الإعلان</h3><div class="fulltext">${esc(t.fullText)}</div>`:''}
    <div class="tracking"><h3>متابعتي الشخصية</h3>
      <p class="meta">تُحفظ في هذا المتصفح فقط (localStorage) ولا تُنشر أو تُرسل لأي مكان.</p>
      <select id="trStatus">${['','جديد','قيد الدراسة','مهتم','تم التقديم','غير مناسب'].map(s=>`<option ${s===tr.status?'selected':''} value="${s}">${s||'بدون حالة'}</option>`).join('')}</select>
      <textarea id="trNotes" rows="3" placeholder="ملاحظات شخصية…">${esc(tr.notes||'')}</textarea>
      <button id="trSave" type="button">حفظ في المتصفح</button> <span id="trMsg" class="meta"></span></div>`;
  $('modal').hidden=false;
  $('trSave').onclick=()=>{const all=loadTracking();
    all[id]={status:$('trStatus').value,notes:$('trNotes').value};
    saveTracking(all);$('trMsg').textContent='تم الحفظ في هذا المتصفح.';apply();};
}
function renderSources(){
  $('sourcesBody').innerHTML=sources.map(s=>`<tr>
    <td><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.name)}</a><div class="meta">${esc(val(s.coverage))}</div></td>
    <td>${esc(val(s.type))}</td><td>${esc(val(s.accessStatus))}</td><td>${fmtDate(s.lastCheckedAt)}</td>
    <td>${s.scanned??0} / ${s.relevant??0} / ${s.newCount??0}</td>
    <td class="meta">${esc(val(s.lastError))}</td></tr>`).join('');
}
function exportCsv(){
  const head=['الجهة','الوصف','تاريخ النشر','النوع','الرقم','المجال','الصلة','الموعد النهائي','رابط المصدر','رابط التقديم'];
  const cell=v=>'"'+String(v??'').replace(/"/g,'""')+'"';
  const lines=[head.map(cell).join(',')].concat(filtered.map(t=>
    [t.entity,t.description,t.publishedAt,t.tenderType,t.tenderNumber,t.field,t.relevance,t.deadlineDate,t.sourceUrl,t.applyUrl].map(cell).join(',')));
  const blob=new Blob(['\ufeff'+lines.join('\n')],{type:'text/csv;charset=utf-8'});
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='tenders.csv';a.click();
  URL.revokeObjectURL(a.href);
}
async function init(){
  try{
    const [a,b]=await Promise.all([fetch('data/tenders.json'),fetch('data/sources.json')]);
    tenders=(await a.json()).tenders||[]; sources=(await b.json()).sources||[];
  }catch(e){$('count').textContent='تعذر تحميل البيانات. شغّل الموقع عبر خادم محلي أو GitHub Pages.';return;}
  renderStats();fillFilters();renderSources();apply();
  ['q','field','source','rel','deadline','sort'].forEach(id=>$(id).addEventListener('input',apply));
  $('csv').onclick=exportCsv;
  $('closeModal').onclick=()=>$('modal').hidden=true;
  $('modal').addEventListener('click',e=>{if(e.target.id==='modal')$('modal').hidden=true;});
  document.addEventListener('keydown',e=>{if(e.key==='Escape')$('modal').hidden=true;});
}
init();

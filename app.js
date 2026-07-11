// ===== Base de datos en Google Sheets =====
// 1) Despliega google-apps-script/Code.gs como Aplicación web.
// 2) Pega aquí la URL que termina en /exec.
const GOOGLE_SHEETS_API_URL = 'https://script.google.com/macros/s/AKfycbwDhvFUloNAtJdLCz_60rc6TRfH4FRCK1wwM3ha6-SmwJG2K5iu2PhafHtOBXv_A3FlJQ/exec';
// Debe coincidir con API_KEY en Code.gs. Cámbiala antes de publicar.
const GOOGLE_SHEETS_API_KEY = 'Barberia159357';

const SESSION_KEY = 'sensei-session-v1';
const DEFAULT_SETTINGS = {
  barbers: [
    { id: 'akira', name: 'Akira', specialty: 'Fade, barba y cortes clásicos.' },
    { id: 'kenji', name: 'Kenji', specialty: 'Diseño, textura y estilo moderno.' }
  ],
  services: [
    { id: 'corte-clasico', name: 'Corte clásico' },
    { id: 'fade-premium', name: 'Fade premium' },
    { id: 'barba-perfilado', name: 'Barba y perfilado' },
    { id: 'corte-barba', name: 'Corte + barba' }
  ]
};
const OPENING_HOURS = { start: 10, end: 21, interval: 30 };
let barberPage = 0;
const BARBERS_PER_PAGE = 2;

const db = {
  appointments: [],
  absences: [],
  settings: structuredClone(DEFAULT_SETTINGS),
  users: []
};
let databaseReady = false;

function apiConfigured(){
  return GOOGLE_SHEETS_API_URL.startsWith('https://script.google.com/macros/s/') && GOOGLE_SHEETS_API_URL.endsWith('/exec');
}
async function sheetsRequest(payload = null){
  if(!apiConfigured()) throw new Error('Falta configurar GOOGLE_SHEETS_API_URL en app.js.');
  const options = payload ? {
    method: 'POST',
    headers: {'Content-Type':'text/plain;charset=utf-8'},
    body: JSON.stringify({...payload, apiKey: GOOGLE_SHEETS_API_KEY})
  } : {};
  const url = payload ? GOOGLE_SHEETS_API_URL : `${GOOGLE_SHEETS_API_URL}?apiKey=${encodeURIComponent(GOOGLE_SHEETS_API_KEY)}`;
  const response = await fetch(url, options);
  const result = await response.json();
  if(!response.ok || result.ok === false) throw new Error(result.error || 'No se pudo conectar con Google Sheets.');
  return result;
}
async function loadDatabase(){
  const result = await sheetsRequest();
  db.appointments = Array.isArray(result.data?.appointments) ? result.data.appointments : [];
  db.absences = Array.isArray(result.data?.absences) ? result.data.absences : [];
  db.users = Array.isArray(result.data?.users) ? result.data.users : [];
  const settings = result.data?.settings;
  db.settings = settings && Array.isArray(settings.barbers) && Array.isArray(settings.services)
    ? settings : structuredClone(DEFAULT_SETTINGS);
  databaseReady = true;
}
function persistCollection(collection, data){
  sheetsRequest({action:'saveCollection', collection, data}).catch(error=>{
    console.error(error);
    alert(`No se pudo guardar en Google Sheets: ${error.message}`);
  });
}
function getAppointments(){ return db.appointments; }
function saveAppointments(items){ db.appointments = structuredClone(items); persistCollection('appointments', db.appointments); }
function getAbsences(){ return db.absences; }
function saveAbsences(items){ db.absences = structuredClone(items); persistCollection('absences', db.absences); }
function getSettings(){ return db.settings; }
function saveSettings(settings){ db.settings = structuredClone(settings); persistCollection('settings', db.settings); }


const form = document.querySelector('#bookingForm');
const barberSelect = document.querySelector('#barber');
const serviceSelect = document.querySelector('#service');
const dateInput = document.querySelector('#date');
const timeSelect = document.querySelector('#time');
const scheduleDate = document.querySelector('#scheduleDate');
const message = document.querySelector('#formMessage');
const list = document.querySelector('#appointmentsList');
const agendaDialog = document.querySelector('#agendaDialog');
const agendaContent = document.querySelector('#agendaContent');
const absenceBarber = document.querySelector('#absenceBarber');
const absenceDate = document.querySelector('#absenceDate');
const absenceType = document.querySelector('#absenceType');
const absenceStart = document.querySelector('#absenceStart');
const absenceEnd = document.querySelector('#absenceEnd');

function uid(prefix='id') { return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`; }
function escapeHtml(value='') { return String(value).replace(/[&<>'"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c])); }
function slug(value='') { return value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/(^-|-$)/g,'') || uid('item'); }
function localDateString(date=new Date()) { return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`; }
function setDateLimits() {
  const max=new Date(); max.setMonth(max.getMonth()+3);
  dateInput.min=localDateString(); dateInput.max=localDateString(max);
  scheduleDate.value = scheduleDate.value || localDateString();
}
function generateSlots() {
  const slots=[];
  for(let minutes=OPENING_HOURS.start*60; minutes<=OPENING_HOURS.end*60; minutes+=OPENING_HOURS.interval) {
    const h=Math.floor(minutes/60), m=minutes%60;
    slots.push(`${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}`);
  }
  return slots;
}
function sortAppointments(items){ return [...items].sort((a,b)=>`${a.date}T${a.time}`.localeCompare(`${b.date}T${b.time}`)); }
function formatDate(d){ return new Intl.DateTimeFormat('es-ES',{weekday:'short',day:'2-digit',month:'short',year:'numeric'}).format(new Date(`${d}T12:00:00`)); }
function showMessage(text,type=''){ message.textContent=text; message.className=`form-message ${type}`; }
function absenceLabel(type){ return ({comida:'Comida',salida:'Fuera por un rato','no-trabaja':'No trabaja'})[type] || 'No disponible'; }
function absenceForSlot(barber,date,time){ return getAbsences().find(a=>a.barber===barber&&a.date===date&&(a.type==='no-trabaja'||(time>=a.start&&time<a.end))); }
function hasAbsenceConflict(barber,date,time){ return Boolean(absenceForSlot(barber,date,time)); }

function renderSettingsUI() {
  const settings=getSettings();
  barberSelect.innerHTML='<option value="">Selecciona</option>'+settings.barbers.map(b=>`<option value="${escapeHtml(b.name)}">${escapeHtml(b.name)}</option>`).join('');
  serviceSelect.innerHTML='<option value="">Selecciona</option>'+settings.services.map(s=>`<option value="${escapeHtml(s.name)}">${escapeHtml(s.name)}</option>`).join('');
  absenceBarber.innerHTML='<option value="">Selecciona</option>'+settings.barbers.map(b=>`<option value="${escapeHtml(b.name)}">${escapeHtml(b.name)}</option>`).join('');
  document.querySelector('#barberCards').innerHTML=settings.barbers.length ? settings.barbers.map(b=>`<article class="barber-card" data-barber-card="${escapeHtml(b.name)}"><div class="monogram">${escapeHtml(b.name.charAt(0).toUpperCase())}</div><div><h3>${escapeHtml(b.name)}</h3><p>${escapeHtml(b.specialty || 'Barbero profesional.')}</p></div><button type="button" class="select-barber" data-barber="${escapeHtml(b.name)}">Elegir</button></article>`).join('') : '<div class="empty">Agrega un barbero desde Configuración.</div>';
  document.querySelector('#barberConfigList').innerHTML=settings.barbers.length ? settings.barbers.map(b=>configItem('barber',b.id,b.name,b.specialty||'Sin especialidad')).join('') : '<div class="empty">No hay barberos configurados.</div>';
  document.querySelector('#serviceConfigList').innerHTML=settings.services.length ? settings.services.map(s=>configItem('service',s.id,s.name,'Servicio o corte')).join('') : '<div class="empty">No hay servicios configurados.</div>';
  renderAvailabilityList();
  bindBarberButtons(); updateTimeOptions(); renderAppointments();
}
function configItem(type,id,title,subtitle){ return `<article class="config-item"><div><h3>${escapeHtml(title)}</h3><p>${escapeHtml(subtitle)}</p></div><button class="btn btn-ghost small-btn" type="button" data-edit-${type}="${escapeHtml(id)}">Editar</button><button class="btn btn-ghost small-btn danger-btn" type="button" data-delete-${type}="${escapeHtml(id)}">Eliminar</button></article>`; }
function bindBarberButtons(){ document.querySelectorAll('.select-barber').forEach(btn=>btn.addEventListener('click',()=>{ barberSelect.value=btn.dataset.barber; barberSelect.dispatchEvent(new Event('change')); document.querySelector('#reservar').scrollIntoView({behavior:'smooth'}); })); }

function updateTimeOptions(){
  const date=dateInput.value, barber=barberSelect.value;
  if(!date||!barber){ timeSelect.innerHTML='<option value="">Selecciona fecha y barbero</option>'; return; }
  const now=new Date();
  const occupied=new Set(getAppointments().filter(a=>a.date===date&&a.barber===barber).map(a=>a.time));
  const available=generateSlots().filter(t=>!occupied.has(t)&&!hasAbsenceConflict(barber,date,t)&&new Date(`${date}T${t}:00`)>now);
  timeSelect.innerHTML=available.length?'<option value="">Selecciona</option>'+available.map(t=>`<option value="${t}">${t}</option>`).join(''):'<option value="">Sin horarios disponibles</option>';
}
function scheduleSlot(slot, appointment, absence) {
  if (appointment) return `<div class="schedule-slot occupied"><time>${slot}</time><div class="slot-details"><strong>${escapeHtml(appointment.clientName)}</strong><span>${escapeHtml(appointment.service)}</span><small>${escapeHtml(appointment.phone)}${appointment.notes?` · ${escapeHtml(appointment.notes)}`:''}</small></div><div class="slot-actions"><button class="whatsapp-btn" type="button" data-whatsapp="${appointment.id}">Avisar por WhatsApp</button><button class="delete-btn" type="button" data-delete="${appointment.id}">Cancelar</button></div></div>`;
  if (absence) return `<div class="schedule-slot unavailable"><time>${slot}</time><div class="slot-details"><strong>${escapeHtml(absenceLabel(absence.type))}</strong><span>${escapeHtml(absence.note || (absence.type==='no-trabaja'?'Día no laborable':'Horario bloqueado'))}</span></div><button class="delete-btn" type="button" data-delete-absence="${absence.id}">Quitar</button></div>`;
  return `<div class="schedule-slot available"><time>${slot}</time><span>Disponible</span></div>`;
}
function appointmentCard(a){ return `<article class="appointment"><div class="appointment-time">${escapeHtml(formatDate(a.date))}<br>${escapeHtml(a.time)}</div><div><h3>${escapeHtml(a.clientName)} · ${escapeHtml(a.barber)}</h3><p>${escapeHtml(a.service)} · ${escapeHtml(a.phone)}${a.notes?` · ${escapeHtml(a.notes)}`:''}</p></div></article>`; }
function renderAppointments(){
  const settings=getSettings();
  const selectedDate=scheduleDate.value || localDateString();
  const all=getAppointments();
  const totalPages=Math.max(1,Math.ceil(settings.barbers.length/BARBERS_PER_PAGE));
  barberPage=Math.min(barberPage,totalPages-1);
  const visibleBarbers=settings.barbers.slice(barberPage*BARBERS_PER_PAGE,(barberPage+1)*BARBERS_PER_PAGE);
  list.innerHTML=settings.barbers.length ? visibleBarbers.map(barber=>{
    const byTime=new Map(all.filter(a=>a.date===selectedDate&&a.barber===barber.name).map(a=>[a.time,a]));
    return `<section class="barber-schedule"><header><div class="monogram small">${escapeHtml(barber.name.charAt(0).toUpperCase())}</div><div><h3>${escapeHtml(barber.name)}</h3><p>${escapeHtml(formatDate(selectedDate))}</p></div></header><div class="schedule-slots">${generateSlots().map(slot=>scheduleSlot(slot,byTime.get(slot),absenceForSlot(barber.name,selectedDate,slot))).join('')}</div></section>`;
  }).join('') : '<div class="empty">Agrega al menos un barbero desde Configuración.</div>';
  const prev=document.querySelector('#prevBarbers');
  const next=document.querySelector('#nextBarbers');
  const pagination=document.querySelector('#schedulePagination');
  const needsNavigation=settings.barbers.length>BARBERS_PER_PAGE;
  prev.hidden=!needsNavigation; next.hidden=!needsNavigation;
  prev.disabled=barberPage===0; next.disabled=barberPage>=totalPages-1;
  pagination.textContent=needsNavigation ? `Barberos ${barberPage*BARBERS_PER_PAGE+1}–${Math.min((barberPage+1)*BARBERS_PER_PAGE,settings.barbers.length)} de ${settings.barbers.length}` : '';
  const sorted=sortAppointments(all);
  agendaContent.innerHTML=sorted.length?sorted.map(appointmentCard).join(''):'<div class="empty">No hay citas registradas.</div>';
}

form.addEventListener('submit',e=>{
  e.preventDefault(); showMessage('');
  const data=Object.fromEntries(new FormData(form).entries());
  if(['clientName','phone','barber','service','date','time'].some(k=>!String(data[k]||'').trim())) return showMessage('Completa todos los campos obligatorios.','error');
  const settings=getSettings();
  if(!settings.barbers.some(b=>b.name===data.barber)||!settings.services.some(s=>s.name===data.service)) return showMessage('El barbero o servicio ya no existe. Actualiza la selección.','error');
  const items=getAppointments();
  if(items.some(a=>a.barber===data.barber&&a.date===data.date&&a.time===data.time)){ showMessage('Ese horario acaba de ocuparse. Elige otro.','error'); return updateTimeOptions(); }
  if(hasAbsenceConflict(data.barber,data.date,data.time)){ showMessage('Ese barbero no está disponible en ese horario.','error'); return updateTimeOptions(); }
  const a={id:uid('cita'),clientName:data.clientName.trim(),phone:data.phone.trim(),barber:data.barber,service:data.service,date:data.date,time:data.time,notes:data.notes.trim(),createdAt:new Date().toISOString()};
  items.push(a); saveAppointments(items); scheduleDate.value=a.date; renderAppointments(); form.reset(); updateTimeOptions(); showMessage(`Cita guardada con ${a.barber} el ${formatDate(a.date)} a las ${a.time}.`,'success');
});
barberSelect.addEventListener('change',()=>{ document.querySelectorAll('[data-barber-card]').forEach(c=>c.classList.toggle('active',c.dataset.barberCard===barberSelect.value)); updateTimeOptions(); });
dateInput.addEventListener('change',updateTimeOptions);
scheduleDate.addEventListener('change',renderAppointments);
list.addEventListener('click',e=>{
  const id=e.target.dataset.delete;
  const absenceId=e.target.dataset.deleteAbsence;
  const whatsappId=e.target.dataset.whatsapp;

  if(whatsappId){
    const appointment=getAppointments().find(a=>a.id===whatsappId);
    if(!appointment) return alert('No se encontró la cita.');
    const phone=String(appointment.phone||'').replace(/\D/g,'');
    if(!phone) return alert('La cita no tiene un número de teléfono válido.');
    const message=`Hola ${appointment.clientName}, te recordamos que tu cita para ${appointment.service} con ${appointment.barber} es en 10 minutos. ¡Te esperamos!`;
    window.open(`https://wa.me/${phone}?text=${encodeURIComponent(message)}`,'_blank','noopener,noreferrer');
  }

  if(id&&confirm('¿Cancelar esta cita?')){
    saveAppointments(getAppointments().filter(a=>a.id!==id));
    renderAppointments();
    updateTimeOptions();
  }
  if(absenceId&&confirm('¿Quitar este bloqueo?')){
    saveAbsences(getAbsences().filter(a=>a.id!==absenceId));
    renderAvailabilityList();
    renderAppointments();
    updateTimeOptions();
  }
});

document.querySelectorAll('.config-tab').forEach(btn=>btn.addEventListener('click',()=>{ document.querySelectorAll('.config-tab').forEach(b=>b.classList.toggle('active',b===btn)); document.querySelectorAll('.config-pane').forEach(p=>p.classList.toggle('active',p.dataset.configPane===btn.dataset.configTab)); }));
document.querySelector('#barberConfigForm').addEventListener('submit',e=>{ e.preventDefault(); const name=document.querySelector('#barberName').value.trim(); const specialty=document.querySelector('#barberSpecialty').value.trim(); if(!name)return; const settings=getSettings(); if(settings.barbers.some(b=>b.name.toLowerCase()===name.toLowerCase())) return alert('Ya existe un barbero con ese nombre.'); settings.barbers.push({id:uid(slug(name)),name,specialty}); saveSettings(settings); e.target.reset(); renderSettingsUI(); });
document.querySelector('#serviceConfigForm').addEventListener('submit',e=>{ e.preventDefault(); const name=document.querySelector('#serviceName').value.trim(); if(!name)return; const settings=getSettings(); if(settings.services.some(s=>s.name.toLowerCase()===name.toLowerCase())) return alert('Ya existe un servicio con ese nombre.'); settings.services.push({id:uid(slug(name)),name}); saveSettings(settings); e.target.reset(); renderSettingsUI(); });

document.querySelector('#barberConfigList').addEventListener('click',e=>{ const edit=e.target.dataset.editBarber, del=e.target.dataset.deleteBarber; if(!edit&&!del)return; const settings=getSettings(); const item=settings.barbers.find(b=>b.id===(edit||del)); if(!item)return; if(del){ if(getAppointments().some(a=>a.barber===item.name)) return alert('Este barbero tiene citas registradas y no se puede eliminar.'); if(confirm(`¿Eliminar a ${item.name}?`)){ settings.barbers=settings.barbers.filter(b=>b.id!==del); saveSettings(settings); renderSettingsUI(); } } else { const name=prompt('Nombre del barbero:',item.name); if(!name||!name.trim())return; if(settings.barbers.some(b=>b.id!==item.id&&b.name.toLowerCase()===name.trim().toLowerCase())) return alert('Ya existe otro barbero con ese nombre.'); const specialty=prompt('Especialidad:',item.specialty||'') ?? item.specialty; const old=item.name; item.name=name.trim(); item.specialty=specialty.trim(); const appointments=getAppointments(); appointments.forEach(a=>{if(a.barber===old)a.barber=item.name;}); saveAppointments(appointments); saveSettings(settings); renderSettingsUI(); } });
document.querySelector('#serviceConfigList').addEventListener('click',e=>{ const edit=e.target.dataset.editService, del=e.target.dataset.deleteService; if(!edit&&!del)return; const settings=getSettings(); const item=settings.services.find(s=>s.id===(edit||del)); if(!item)return; if(del){ if(getAppointments().some(a=>a.service===item.name)) return alert('Este servicio tiene citas registradas y no se puede eliminar.'); if(confirm(`¿Eliminar ${item.name}?`)){ settings.services=settings.services.filter(s=>s.id!==del); saveSettings(settings); renderSettingsUI(); } } else { const name=prompt('Nombre del servicio o corte:',item.name); if(!name||!name.trim())return; if(settings.services.some(s=>s.id!==item.id&&s.name.toLowerCase()===name.trim().toLowerCase())) return alert('Ya existe otro servicio con ese nombre.'); const old=item.name; item.name=name.trim(); const appointments=getAppointments(); appointments.forEach(a=>{if(a.service===old)a.service=item.name;}); saveAppointments(appointments); saveSettings(settings); renderSettingsUI(); } });


function setAbsenceTimeFields(){
  const disabled=absenceType.value==='no-trabaja';
  document.querySelectorAll('.absence-time').forEach(el=>el.classList.toggle('hidden',disabled));
  absenceStart.required=!disabled; absenceEnd.required=!disabled;
}
function renderAvailabilityList(){
  const target=document.querySelector('#availabilityList');
  const items=[...getAbsences()].sort((a,b)=>`${a.date}-${a.barber}-${a.start||''}`.localeCompare(`${b.date}-${b.barber}-${b.start||''}`));
  target.innerHTML=items.length?items.map(a=>`<article class="config-item"><div><h3>${escapeHtml(a.barber)} · ${escapeHtml(absenceLabel(a.type))}</h3><p>${escapeHtml(formatDate(a.date))}${a.type==='no-trabaja'?' · Todo el día':` · ${escapeHtml(a.start)}–${escapeHtml(a.end)}`}${a.note?` · ${escapeHtml(a.note)}`:''}</p></div><button class="btn btn-ghost small-btn danger-btn" type="button" data-remove-absence="${a.id}">Eliminar</button></article>`).join(''):'<div class="empty">No hay ausencias registradas.</div>';
}
const absenceSlots=generateSlots();
absenceStart.innerHTML=absenceSlots.slice(0,-1).map(t=>`<option value="${t}">${t}</option>`).join('');
absenceEnd.innerHTML=absenceSlots.slice(1).map(t=>`<option value="${t}">${t}</option>`).join('');
absenceDate.min=localDateString(); absenceDate.value=localDateString();
absenceStart.value='13:00'; absenceEnd.value='14:00';
absenceType.addEventListener('change',setAbsenceTimeFields);
document.querySelector('#availabilityForm').addEventListener('submit',e=>{
  e.preventDefault();
  const barber=absenceBarber.value, date=absenceDate.value, type=absenceType.value, start=absenceStart.value, end=absenceEnd.value, note=document.querySelector('#absenceNote').value.trim();
  if(!barber||!date||!type) return alert('Completa los datos del bloqueo.');
  if(type!=='no-trabaja'&&(!start||!end||start>=end)) return alert('La hora final debe ser posterior a la hora inicial.');
  const affected=generateSlots().filter(t=>type==='no-trabaja'||(t>=start&&t<end));
  const conflict=getAppointments().find(a=>a.barber===barber&&a.date===date&&affected.includes(a.time));
  if(conflict) return alert(`No se puede bloquear: hay una cita de ${conflict.clientName} a las ${conflict.time}. Primero mueve o elimina esa cita.`);
  const items=getAbsences();
  const overlaps=items.some(a=>a.barber===barber&&a.date===date&&(a.type==='no-trabaja'||type==='no-trabaja'||(start<a.end&&end>a.start)));
  if(overlaps) return alert('Ese barbero ya tiene un bloqueo que coincide con ese horario.');
  items.push({id:uid('ausencia'),barber,date,type,start:type==='no-trabaja'?'':start,end:type==='no-trabaja'?'':end,note,createdAt:new Date().toISOString()});
  saveAbsences(items); e.target.reset(); absenceDate.value=date; absenceType.value='comida'; absenceStart.value='13:00'; absenceEnd.value='14:00'; setAbsenceTimeFields(); renderAvailabilityList(); renderAppointments(); updateTimeOptions();
});
document.querySelector('#availabilityList').addEventListener('click',e=>{ const id=e.target.dataset.removeAbsence; if(id&&confirm('¿Eliminar esta ausencia?')){ saveAbsences(getAbsences().filter(a=>a.id!==id)); renderAvailabilityList(); renderAppointments(); updateTimeOptions(); }});

document.querySelector('#prevBarbers').addEventListener('click',()=>{ if(barberPage>0){ barberPage--; renderAppointments(); document.querySelector('.upcoming').scrollIntoView({behavior:'smooth',block:'start'}); }});
document.querySelector('#nextBarbers').addEventListener('click',()=>{ const total=Math.ceil(getSettings().barbers.length/BARBERS_PER_PAGE); if(barberPage<total-1){ barberPage++; renderAppointments(); document.querySelector('.upcoming').scrollIntoView({behavior:'smooth',block:'start'}); }});

function escapeExcelXml(value){
  return String(value ?? '')
    .replace(/&/g,'&amp;')
    .replace(/</g,'&lt;')
    .replace(/>/g,'&gt;')
    .replace(/"/g,'&quot;')
    .replace(/'/g,'&apos;');
}
function exportAppointmentsToExcel(){
  const appointments=sortAppointments(getAppointments());
  if(!appointments.length){
    alert('No hay citas registradas para extraer.');
    return;
  }
  const headers=['Cliente','Teléfono','Barbero','Servicio','Fecha','Hora','Notas','Registrada el'];
  const rows=appointments.map(a=>[
    a.clientName,
    a.phone,
    a.barber,
    a.service,
    formatDate(a.date),
    a.time,
    a.notes || '',
    a.createdAt ? new Date(a.createdAt).toLocaleString('es-MX') : ''
  ]);
  const headerXml=headers.map(h=>`<Cell ss:StyleID="Header"><Data ss:Type="String">${escapeExcelXml(h)}</Data></Cell>`).join('');
  const rowsXml=rows.map(row=>`<Row>${row.map(value=>`<Cell><Data ss:Type="String">${escapeExcelXml(value)}</Data></Cell>`).join('')}</Row>`).join('');
  const workbook=`<?xml version="1.0"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:o="urn:schemas-microsoft-com:office:office"
 xmlns:x="urn:schemas-microsoft-com:office:excel"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 <Styles>
  <Style ss:ID="Default" ss:Name="Normal"><Alignment ss:Vertical="Bottom"/><Font ss:FontName="Calibri" ss:Size="11"/></Style>
  <Style ss:ID="Header"><Font ss:Bold="1"/><Interior ss:Color="#D9EAD3" ss:Pattern="Solid"/></Style>
 </Styles>
 <Worksheet ss:Name="Citas registradas">
  <Table>
   <Column ss:Width="150"/><Column ss:Width="95"/><Column ss:Width="120"/><Column ss:Width="140"/>
   <Column ss:Width="100"/><Column ss:Width="65"/><Column ss:Width="220"/><Column ss:Width="140"/>
   <Row>${headerXml}</Row>${rowsXml}
  </Table>
  <WorksheetOptions xmlns="urn:schemas-microsoft-com:office:excel"><FreezePanes/><FrozenNoSplit/><SplitHorizontal>1</SplitHorizontal><TopRowBottomPane>1</TopRowBottomPane><ActivePane>2</ActivePane></WorksheetOptions>
 </Worksheet>
</Workbook>`;
  const blob=new Blob(['\ufeff',workbook],{type:'application/vnd.ms-excel;charset=utf-8'});
  const url=URL.createObjectURL(blob);
  const link=document.createElement('a');
  link.href=url;
  link.download=`citas-registradas-${localDateString()}.xls`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
document.querySelector('#exportAgenda').addEventListener('click',exportAppointmentsToExcel);
const openAgendaButton=document.querySelector('#openAgenda');
if(openAgendaButton) openAgendaButton.addEventListener('click',()=>{renderAppointments();agendaDialog.showModal();});
document.querySelector('#closeAgenda').addEventListener('click',()=>agendaDialog.close());
agendaDialog.addEventListener('click',e=>{if(e.target===agendaDialog)agendaDialog.close();});
document.querySelector('#year').textContent=new Date().getFullYear();
setDateLimits(); setAbsenceTimeFields();

// Navegación lateral: muestra un solo apartado a la vez.
(function setupSidebarNavigation(){
  const links=[...document.querySelectorAll('.side-link')];
  const appPages=[...document.querySelectorAll('.app-page')];
  const configSection=document.querySelector('#configuracion');
  const configTitle=document.querySelector('#configPageTitle');
  const titleMap={barbers:'Barberos',services:'Cortes y servicios',availability:'Ausencias y días sin trabajo',employees:'Empleados y contraseñas'};

  function refreshSidebarCounts(){
    const appointments=getAppointments();
    const settings=getSettings();
    const absences=getAbsences();
    const ap=document.querySelector('#navAppointmentsCount');
    const ba=document.querySelector('#navBarbersCount');
    const se=document.querySelector('#navServicesCount');
    const ab=document.querySelector('#navAbsencesCount');
    const em=document.querySelector('#navEmployeesCount');
    if(ap) ap.textContent=appointments.length;
    if(ba) ba.textContent=settings.barbers.length;
    if(se) se.textContent=settings.services.length;
    if(ab) ab.textContent=absences.length;
    if(em) em.textContent=getUsers().filter(u=>u.role==='employee').length;
  }

  function openPage(target){
    appPages.forEach(p=>p.classList.remove('active'));
    links.forEach(l=>l.classList.toggle('active',l.dataset.pageTarget===target));
    if(target==='employees' && !isBoss()) return;
    if(['barbers','services','availability','employees'].includes(target)){
      configSection.classList.add('active');
      document.querySelectorAll('.config-pane').forEach(p=>p.classList.toggle('active',p.dataset.configPane===target));
      document.querySelectorAll('.config-tab').forEach(b=>b.classList.toggle('active',b.dataset.configTab===target));
      if(configTitle) configTitle.textContent=titleMap[target];
    } else {
      const page=document.querySelector(`[data-page="${target}"]`);
      if(page) page.classList.add('active');
    }
    window.scrollTo({top:0,behavior:'smooth'});
    refreshSidebarCounts();
  }

  links.forEach(link=>link.addEventListener('click',()=>openPage(link.dataset.pageTarget)));
  const sidebarExport=document.querySelector('#sidebarExport');
  if(sidebarExport) sidebarExport.addEventListener('click',()=>document.querySelector('#exportAgenda')?.click());

  // Mantener los contadores al día después de cualquier cambio en formularios o listas.
  document.addEventListener('click',()=>setTimeout(refreshSidebarCounts,0));
  document.addEventListener('submit',()=>setTimeout(refreshSidebarCounts,0));
  refreshSidebarCounts();
  openPage('reservar');
})();


/* ===== Acceso con perfiles de Jefe y Empleado ===== */
function getUsers(){ return db.users; }
function saveUsers(users){ db.users = structuredClone(users); persistCollection('users', db.users); }
function getSession(){
  try { return JSON.parse(sessionStorage.getItem(SESSION_KEY)) || null; }
  catch { return null; }
}
function setSession(user){
  if(user) sessionStorage.setItem(SESSION_KEY,JSON.stringify({id:user.id,name:user.name,role:user.role}));
  else sessionStorage.removeItem(SESSION_KEY);
}
function isBoss(){ return getSession()?.role==='boss'; }
async function hashPassword(value){
  if(window.crypto?.subtle){
    const data=new TextEncoder().encode(value);
    const digest=await crypto.subtle.digest('SHA-256',data);
    return [...new Uint8Array(digest)].map(b=>b.toString(16).padStart(2,'0')).join('');
  }
  return btoa(unescape(encodeURIComponent(value)));
}
function normalizeUserName(value=''){ return value.trim().toLocaleLowerCase('es'); }
function updateAuthUI(){
  const users=getUsers();
  const setup=users.length===0;
  document.querySelector('#loginForm').classList.toggle('hidden',setup);
  document.querySelector('#bossSetupForm').classList.toggle('hidden',!setup);
  document.querySelector('#authTitle').textContent=setup?'Crear perfil principal':'Iniciar sesión';
  document.querySelector('#authDescription').textContent=setup?'Configura el primer perfil de Jefe para proteger la agenda.':'Ingresa con tu perfil de Jefe o Empleado.';
}
function applySessionPermissions(){
  const session=getSession();
  if(!session) return;
  document.body.classList.remove('auth-locked');
  document.querySelector('#authScreen').classList.add('hidden');
  document.querySelector('#sessionName').textContent=session.name;
  document.querySelector('#sessionRole').textContent=session.role==='boss'?'JEFE':'EMPLEADO';
  document.querySelectorAll('.boss-only').forEach(el=>el.classList.toggle('hidden',session.role!=='boss'));
  renderEmployees();
}
function renderEmployees(){
  const target=document.querySelector('#employeeList');
  if(!target) return;
  const employees=getUsers().filter(u=>u.role==='employee');
  target.innerHTML=employees.length?employees.map(u=>`<article class="config-item"><div><h3>${escapeHtml(u.name)}</h3><p>Perfil de empleado</p></div><button class="btn btn-ghost small-btn" type="button" data-reset-employee="${u.id}">Cambiar contraseña</button><button class="btn btn-ghost small-btn danger-btn" type="button" data-delete-employee="${u.id}">Eliminar</button></article>`).join(''):'<div class="empty">No hay empleados registrados.</div>';
  const badge=document.querySelector('#navEmployeesCount'); if(badge) badge.textContent=employees.length;
}

document.querySelector('#bossSetupForm').addEventListener('submit',async e=>{
  e.preventDefault();
  const name=document.querySelector('#setupBossName').value.trim();
  const pass=document.querySelector('#setupBossPassword').value;
  const confirmPass=document.querySelector('#setupBossConfirm').value;
  const out=document.querySelector('#setupMessage');
  if(pass.length<4){ out.textContent='La contraseña debe tener al menos 4 caracteres.'; out.className='form-message error'; return; }
  if(pass!==confirmPass){ out.textContent='Las contraseñas no coinciden.'; out.className='form-message error'; return; }
  const boss={id:uid('jefe'),name,username:normalizeUserName(name),passwordHash:await hashPassword(pass),role:'boss',createdAt:new Date().toISOString()};
  saveUsers([boss]); setSession(boss); applySessionPermissions(); e.target.reset();
});

document.querySelector('#loginForm').addEventListener('submit',async e=>{
  e.preventDefault();
  const username=normalizeUserName(document.querySelector('#loginUser').value);
  const passwordHash=await hashPassword(document.querySelector('#loginPassword').value);
  const user=getUsers().find(u=>u.username===username && u.passwordHash===passwordHash);
  const out=document.querySelector('#loginMessage');
  if(!user){ out.textContent='Usuario o contraseña incorrectos.'; out.className='form-message error'; return; }
  out.textContent=''; setSession(user); applySessionPermissions(); e.target.reset();
});

document.querySelector('#employeeForm').addEventListener('submit',async e=>{
  e.preventDefault(); if(!isBoss()) return;
  const name=document.querySelector('#employeeName').value.trim();
  const password=document.querySelector('#employeePassword').value;
  const username=normalizeUserName(name); const users=getUsers();
  if(users.some(u=>u.username===username)) return alert('Ya existe un usuario con ese nombre.');
  if(password.length<4) return alert('La contraseña debe tener al menos 4 caracteres.');
  users.push({id:uid('empleado'),name,username,passwordHash:await hashPassword(password),role:'employee',createdAt:new Date().toISOString()});
  saveUsers(users); e.target.reset(); renderEmployees();
});

document.querySelector('#employeeList').addEventListener('click',async e=>{
  if(!isBoss()) return;
  const del=e.target.dataset.deleteEmployee;
  const reset=e.target.dataset.resetEmployee;
  if(del){
    const user=getUsers().find(u=>u.id===del); if(!user) return;
    if(confirm(`¿Eliminar el acceso de ${user.name}?`)){ saveUsers(getUsers().filter(u=>u.id!==del)); renderEmployees(); }
  }
  if(reset){
    const user=getUsers().find(u=>u.id===reset); if(!user) return;
    const pass=prompt(`Nueva contraseña para ${user.name}:`); if(pass===null) return;
    if(pass.length<4) return alert('La contraseña debe tener al menos 4 caracteres.');
    user.passwordHash=await hashPassword(pass); saveUsers(getUsers().map(u=>u.id===user.id?user:u)); alert('Contraseña actualizada.');
  }
});

document.querySelector('#logoutButton').addEventListener('click',()=>{
  setSession(null); document.body.classList.add('auth-locked'); document.querySelector('#authScreen').classList.remove('hidden');
  document.querySelectorAll('.boss-only').forEach(el=>el.classList.add('hidden')); updateAuthUI();
});




async function initializeApplication(){
  document.body.classList.add('auth-locked');
  const authDescription=document.querySelector('#authDescription');
  if(authDescription) authDescription.textContent='Conectando con Google Sheets…';
  try{
    await loadDatabase();
    renderSettingsUI();
    renderAppointments();
    renderAvailabilityList();
    updateAuthUI();
    const session=getSession();
    if(session && getUsers().some(u=>u.id===session.id)) applySessionPermissions();
  }catch(error){
    console.error(error);
    if(authDescription) authDescription.textContent=error.message;
    const loginMessage=document.querySelector('#loginMessage');
    if(loginMessage){ loginMessage.textContent='Configura la URL del backend de Google Sheets en app.js y vuelve a cargar.'; loginMessage.className='form-message error'; }
  }
}
initializeApplication();

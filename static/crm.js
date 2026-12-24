(() => {
  const root = document.querySelector('#crm');
  if (!root) return;
  const $ = s => root.querySelector(s);
  const filters = $('#crm-filters'), editor = $('#crm-editor'), message = $('#crm-message');
  const family = window.mercatorFamilyView;
  const english = family?.language === 'en';
  const local = (spanish, englishText) => english ? englishText : spanish;
  const labels = english
    ? {lead:'Lead',qualified:'Qualified',proposal:'Proposal',negotiation:'Negotiation',won:'Won',lost:'Lost',archived:'Archived'}
    : {lead:'Contacto inicial',qualified:'Cualificada',proposal:'Propuesta',negotiation:'Negociación',won:'Ganada',lost:'Perdida',archived:'Archivada'};
  let offset = 0, total = 0, busy = false, currentKind = '', current = null, activityAttempt = null;
  let loadVersion = 0;
  let fieldId = 0;
  let formBaseline = {};
  const values = form => {
    const fields = Object.fromEntries(new FormData(form));
    if (currentKind === 'deal') {
      fields.probability = Number(fields.probability);
      fields.document_refs = fields.document_refs.split('\n').map(v => v.trim()).filter(Boolean);
    }
    return fields;
  };
  window.mercatorCopilot?.register('crm', {
    async context() {
      if (location.hash !== '#crm') return null;
      const kind = currentKind, id = current?.id;
      const form = editor.hidden ? null : editor.querySelector('form');
      const fields = form ? window.mercatorCopilot.changed(values(form), formBaseline) : {};
      const activity = editor.querySelectorAll('form')[1];
      const activityFields = activity ? Object.fromEntries(new FormData(activity)) : null;
      const filterFields = Object.fromEntries(new FormData(filters));
      let row = null;
      if (form && id) {
        try { row = await request('/api/crm/get?' + new URLSearchParams({kind, id})); }
        catch { /* A removed row is no longer an active object. Keep its local draft. */ }
      }
      return { active_objects: row ? [{ kind: 'crm-' + kind,
        object_id: row.id, title: row.name || row.title }] : [],
        view: { editor: form ? { kind: 'crm-' + kind, object_id: row?.id || null,
          missing: Boolean(id && !row),
          dirty: Object.keys(fields).length > 0, fields,
          activity: activityFields } : null, filters: filterFields } };
    },
    refresh() { void work(load); },
  });
  const node = (tag, text) => { const el = document.createElement(tag); if (text !== undefined) el.textContent = text; return el; };
  const option = (value, text) => {const el = node('option',text); el.value=value; return el;};
  for (const [id, label] of Object.entries(labels)) filters.elements.stage.append(option(id,label));
  const query = () => new URLSearchParams([...new FormData(filters)].filter(([,v]) => v !== ''));
  async function request(url, body) {
    const response = await fetch(url, body === undefined ? {} : {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    const data = await response.json(); if (!response.ok || data.ok === false) throw new Error(data.error || 'No se pudo completar la operación. Reintenta.'); return data;
  }
  function lock(value) {busy=value; for(const button of root.querySelectorAll('button')) button.disabled=value; if(!value){$('#crm-prev').disabled=offset===0;$('#crm-next').disabled=offset+50>=total;}}
  async function work(fn) {
    if(busy) return; lock(true); message.textContent='Cargando…';
    try {if(await fn()!==false)message.textContent='Operación completada.';} catch(e){message.textContent=e.message;}
    finally {lock(false);}
  }
  async function load() {
    const version=++loadVersion, scope=query().toString(), page=offset, qs=new URLSearchParams(scope); qs.set('offset',page);qs.set('limit',50);
    clearListing('Leyendo oportunidades con los filtros actuales…');
    let listing,stats;
    try { [listing,stats]=await Promise.all([request('/api/crm?'+qs),request('/api/crm/summary?'+scope)]); }
    catch(error) {if(version!==loadVersion || scope!==query().toString() || page!==offset)return false;clearListing('No se pudieron leer las oportunidades. Pulsa Filtrar para reintentar.');throw error;}
    if(version!==loadVersion || scope!==query().toString() || page!==offset)return false;
    total=Math.max(listing.deal_total,listing.company_total);$('#crm-count').textContent=`${listing.deal_total} ${listing.deal_total===1?'oportunidad':'oportunidades'} · ${listing.company_total} ${listing.company_total===1?'empresa':'empresas'} en este filtro`;
    $('#crm-page').textContent=total ? `Página ${Math.floor(offset/50)+1} de ${Math.ceil(total/50)}` : 'Sin registros';
    const table=$('#crm-deals');table.replaceChildren();
    if(!listing.deals.length){const tr=node('tr'),td=node('td',filters.elements.company_id.value?'No hay oportunidades de esta empresa con los filtros actuales.':total?'No hay más resultados en esta página.':'Añade una empresa y su primera oportunidad, o cambia los filtros.');td.colSpan=5;tr.append(td);table.append(tr);}
    for(const row of listing.deals){const tr=node('tr');if(row.ref)Object.assign(tr.dataset,{hoardThing:row.ref,hoardType:'contact',hoardTitle:row.title});const first=node('td'),button=node('button',row.title);button.type='button';button.onclick=()=>void work(()=>edit('deal',row.id));first.append(button,node('small',row.company_name));tr.append(first,node('td',row.project||'Sin proyecto'),node('td',labels[row.stage]),node('td',`${row.amount} ${row.currency}`));const next=node('td',row.next_action||'Sin próxima acción');next.append(node('small',row.due_on||'Sin fecha'));tr.append(next);table.append(tr);}
    const companies=$('#crm-companies');companies.replaceChildren();
    for(const row of listing.companies){const button=node('button',row.name);button.type='button';button.onclick=()=>void work(()=>edit('company',row.id));companies.append(button);}
    if(listing.company_total>listing.companies.length)companies.append(node('p',`Se muestran ${listing.companies.length} de ${listing.company_total} empresas. Usa los filtros o la paginación.`));
    const summary=$('#crm-summary');summary.replaceChildren(node('p',stats.note));
    if (stats.followups) showFollowups(stats.followups);
    for(const [currency, values] of Object.entries(stats.currencies)){const line=node('p');line.append(node('strong',currency+' · '),node('span',`Abierto ${values.open} · Ponderado ${values.weighted} · Ganado ${values.won}`));summary.append(line);}
    lock(busy);
  }
  function clearListing(text) {
    total=0;$('#crm-count').textContent=text;$('#crm-page').textContent='';
    $('#crm-deals').replaceChildren();$('#crm-summary').replaceChildren();$('#crm-companies').replaceChildren();
    $('#crm-followup-groups').replaceChildren();
    $('#crm-prev').disabled=true;$('#crm-next').disabled=true;
  }
  function showFollowups(followups) {
    const words = english
      ? {title: 'Follow-ups', overdue: 'Overdue', today: 'Today', upcoming: 'Next seven days', undated: 'No date',
        empty: 'No open follow-ups for these filters.', more: 'Showing the first 10. Filter to see the rest.'}
      : {title: 'Seguimientos', overdue: 'Vencidos', today: 'Hoy', upcoming: 'Próximos siete días', undated: 'Sin fecha',
        empty: 'No hay seguimientos abiertos con estos filtros.', more: 'Se muestran los 10 primeros. Filtra para ver el resto.'};
    $('#crm-followups').lang = english ? 'en' : 'es';
    $('#crm-followups-title').textContent = words.title;
    const target = $('#crm-followup-groups');
    target.replaceChildren();
    for (const key of ['overdue', 'today', 'upcoming', 'undated']) {
      const {count, items} = followups[key];
      if (!count) continue;
      const group = node('details'), list = node('ul');
      group.open = key === 'overdue' || key === 'today';
      group.append(node('summary', words[key] + ' (' + count + ')'));
      for (const row of items) {
        const item = node('li'), open = node('button', row.title);
        if (row.ref) Object.assign(item.dataset, {hoardThing: row.ref, hoardType: 'contact', hoardTitle: row.title});
        open.type = 'button';
        open.onclick = () => void work(async () => {
          await edit('deal', row.id);
          editor.querySelector('[name="due_on"]').focus();
        });
        const details = [row.company_name, row.next_action, row.due_on].filter(Boolean).join(' · ');
        item.append(open, node('small', details));
        list.append(item);
      }
      group.append(list);
      if (count > items.length) group.append(node('p', words.more));
      target.append(group);
    }
    if (!target.childElementCount) target.append(node('p', words.empty));
  }
  // What a recorded change says, field by field, in words.
  function changeLines(note, row) {
    const names = {title:local('Título','Title'),company_id:local('Empresa','Company'),stage:local('Etapa','Stage'),amount:local('Importe','Value'),currency:local('Moneda','Currency'),
      probability:local('Probabilidad','Probability'),next_action:local('Próxima acción','Next action'),due_on:local('Seguimiento','Follow-up'),project:local('Proyecto','Project'),
      owner:local('Responsable','Owner'),notes:local('Notas','Notes'),people_ref:local('Contacto','Contact'),source_ref:local('Fuente','Source'),document_refs:local('Documentos','Documents')};
    const said = (key, value) => value === null || value === undefined || value === '' || (Array.isArray(value) && !value.length) ? local('vacío','empty')
      : key === 'company_id' ? (value === row.company_id && row.company_name) || value : key === 'stage' ? labels[value] || value : Array.isArray(value) ? value.join(', ') : String(value);
    const data = JSON.parse(note), changes = data.changes || data;
    return Object.entries(changes).filter(([key, value]) => names[key] && !(value && typeof value === 'object' && !Array.isArray(value) && said(key, value.before) === said(key, value.after))).map(([key, value]) => {
      const pair = value && typeof value === 'object' && !Array.isArray(value) ? [value.before, value.after] : null;
      return node('p', pair ? `${names[key]}: ${said(key, pair[0])} → ${said(key, pair[1])}` : `${names[key]}: ${said(key, value)}`);
    });
  }
  function companyScope(company) {
    filters.elements.company_id.value=company?.id||'';
    $('#crm-company-scope').hidden=!company;
    $('#crm-company-name').textContent=company?.name||'';
    $('#crm-company-id').textContent=company?'ID: '+company.id:'';
    offset=0;void work(load);
  }
  function field(form,key,label,value,type='text',options=null,required=false) {
    const wrap=node('div'),caption=node('label',label),input=node(options?'select':type==='textarea'?'textarea':'input');
    wrap.className='crm-field'; input.id='crm-field-'+(++fieldId); caption.htmlFor=input.id;
    input.name=key;input.required=required;
    if(options){for(const [id,text] of options)input.append(option(id,text));}else if(type!=='textarea'){input.type=type;input.maxLength=key==='notes'?8000:key==='document_refs'?16000:1000;}
    input.value=value??'';if(type==='number'){input.min=0;input.max=100;input.step=1;}
    if(type==='textarea')wrap.classList.add('crm-wide');wrap.append(caption,input);form.append(wrap);return input;
  }
  async function edit(kind,id=null,previous=null,arrived=false) {
    const [row, {companies}] = await Promise.all([
      id ? request('/api/crm/get?' + new URLSearchParams({kind, id})) : {},
      kind === 'deal' ? request('/api/crm/companies') : {companies: []},
    ]);
    if (kind === 'deal' && !companies.length) throw new Error(local('Añade una empresa antes de crear una oportunidad.', 'Add a company before creating a deal.'));
    if(previous && !previous.form.isConnected) return;
    const pending = previous ? window.mercatorCopilot.changed(values(previous.form), previous.sent) : {};
    const active = document.activeElement;
    const oldActivity = previous ? editor.querySelectorAll('form')[1] : null;
    const activityFields = oldActivity ? Object.fromEntries(new FormData(oldActivity)) : null;
    if (activityFields && previous.activitySent) {
      for (const [key,value] of Object.entries(previous.activitySent)) {
        if (activityFields[key] === value) activityFields[key] = '';
      }
    }
    const focus = previous && (previous.form.contains(active) || oldActivity?.contains(active))
      ? {index: oldActivity?.contains(active) ? 1 : 0, name: active.name,
          start: active.selectionStart, end: active.selectionEnd} : null;
    currentKind=kind;current=row;if(!previous)activityAttempt=null;editor.replaceChildren();editor.hidden=false;
    editor.lang = english ? 'en' : 'es';
    const heading = node('h3', row.name || row.title ||
      (kind === 'company' ? local('Añadir empresa', 'Add company') : local('Añadir oportunidad', 'Add deal')));
    editor.append(heading);
    if (row.source_ref && family) {
      const source = node('p'), link = node('a', local('Abrir el origen', 'Open source'));
      link.href = row.source_ref;
      link.dataset.hoardUri = row.source_ref;
      source.append(link);
      source.className = 'crm-help';
      editor.append(source);
      family.enhance(source, {describe: false});
    }
    const form=node('form'),grid=node('div');grid.className='crm-fields';form.append(grid);
    if(kind==='company'){field(grid,'name',local('Empresa','Company'),row.name,'text',null,true);field(grid,'segment',local('Segmento','Segment'),row.segment);}
    else {field(grid,'company_id',local('Empresa','Company'),row.company_id||companies[0].id,'text',companies.map(c=>[c.id,c.name]),true);field(grid,'title',local('Oportunidad','Deal'),row.title,'text',null,true);}
    field(grid,'project',local('Proyecto','Project'),row.project||filters.elements.project.value);field(grid,'owner',local('Responsable','Owner'),row.owner);
    if(kind==='deal'){
      field(grid,'stage',local('Etapa','Stage'),row.stage||'lead','text',Object.entries(labels));
      const money=field(grid,'amount',local('Importe estimado','Estimated value'),row.amount||'0.00');money.inputMode='decimal';money.pattern='[0-9]{1,12}(\\.[0-9]{1,2})?';money.required=true;
      const currency=field(grid,'currency',local('Moneda','Currency'),row.currency||'EUR');currency.pattern='[A-Z]{3}';currency.maxLength=3;currency.required=true;
      field(grid,'probability',local('Probabilidad estimada por ti (%)','Your probability estimate (%)'),row.probability??0,'number',null,true);
      field(grid,'next_action',local('Próxima acción','Next action'),row.next_action);field(grid,'due_on',local('Fecha de seguimiento','Follow-up date'),row.due_on,'date');
      field(grid,'document_refs',local('Documentos (una referencia Atlas, Kafka o Plato por línea)','Documents (one Atlas, Kafka or Plato address per line)'),(row.document_refs||[]).join('\n'),'textarea');
    }
    field(grid,'people_ref',local('Contacto en People (hoard://people/…)','Contact in People (hoard://people/…)'),row.people_ref);
    field(grid,'source_ref',local('Fuente (referencia Hoard)','Source (family address)'),row.source_ref);field(grid,'notes',local('Notas','Notes'),row.notes,'textarea');
    const actions=node('div');actions.className='crm-actions';const save=node('button',local('Guardar','Save')),cancel=node('button',local('Cerrar editor','Close editor'));save.type='submit';save.className='primary';cancel.type='button';cancel.onclick=()=>{editor.hidden=true;editor.replaceChildren();};actions.append(save,cancel);
    if(kind==='company'&&id){const related=node('button',local('Ver sus oportunidades','View company deals'));related.type='button';related.onclick=()=>companyScope({id:row.id,name:row.name});actions.append(related);}
    if(kind==='deal'&&id){const company=node('button',local('Ver la empresa','View the company'));company.type='button';company.onclick=()=>void work(()=>edit('company',row.company_id));actions.append(company);}
    if (id && row.ref && family) actions.append(family.copyButton(row.ref));
    if (kind === 'deal' && id && row.next_action && family) {
      const button = node('button', english ? 'Record saved action as a commitment' : 'Anotar la acción guardada como compromiso');
      const status = node('p');
      status.lang = button.lang = family.language;
      status.setAttribute('role', 'status');
      button.type = 'button';
      button.onclick = async () => {
        button.disabled = true;
        status.textContent = english ? 'Recording commitment…' : 'Anotando compromiso…';
        try {
          const result = await request('/api/crm/share-followup', {id});
          const link = node('a', english ? 'Open commitment in People' : 'Abrir compromiso en People');
          link.href = result.ref;
          link.dataset.hoardUri = result.ref;
          status.replaceChildren(link);
          family.enhance(status, {describe: false});
        } catch {
          status.textContent = english ? 'Could not record the commitment. Try again.' : 'No se ha podido anotar el compromiso. Reintenta.';
        } finally {
          button.disabled = false;
        }
      };
      actions.append(button, status);
    }
    form.append(actions);
    formBaseline = values(form);
    for (const [key,value] of Object.entries(pending)) {
      const input = form.elements.namedItem(key);
      if(input) input.value = Array.isArray(value) ? value.join('\n') : value;
    }
    form.onkeydown=e=>{if((e.ctrlKey||e.metaKey)&&!e.altKey&&!e.shiftKey&&e.key.toLowerCase()==='s'){e.preventDefault();form.requestSubmit();}};
    form.onsubmit=e=>{e.preventDefault();void work(async()=>{
      const payload=values(form);
      const savedKind=currentKind;
      const result=current.id
        ? await request('/api/crm/patch', {kind:currentKind,id:current.id,
            fields:window.mercatorCopilot.changed(payload,formBaseline)})
        : await request('/api/crm/'+currentKind,payload);
      await load();await edit(savedKind,result[savedKind].id,{form,sent:payload});
    });};editor.append(form);
    if(kind==='deal'&&id){
      editor.append(node('h3',local('Interacciones e historial','Interactions and history')));
      const noteForm=node('form'),note=field(noteForm,'note',local('Anotar una interacción real','Record an interaction'),'', 'textarea',null,true);
      field(noteForm,'source_ref',local('Fuente de la interacción (referencia Hoard)','Interaction source (family address)'),'');
      const observed=field(noteForm,'observed_at',local('Fecha real de la interacción (ISO con zona, opcional)','When it happened (ISO with timezone, optional)'),'');
      observed.placeholder='2026-10-01T09:30:00-03:00';
      const dateHelp=node('p',local('Si dejas el campo vacío, se usa la hora de guardado. Para indicar otra fecha, incluye la hora y la zona.',
        'Leave blank to use the time saved. To enter a different date, include the time and timezone.'));
      dateHelp.className='crm-help';dateHelp.id=observed.id+'-help';observed.setAttribute('aria-describedby',dateHelp.id);noteForm.append(dateHelp);
      const add=node('button',local('Guardar interacción','Save interaction'));add.type='submit';noteForm.append(add);
      if(activityFields) for(const [key,value] of Object.entries(activityFields)) {
        const input=noteForm.elements.namedItem(key);if(input) input.value=value;
      }
      noteForm.onsubmit=e=>{e.preventDefault();void work(async()=>{
        const sent=Object.fromEntries(new FormData(noteForm)), fields={...sent};
        if(!fields.observed_at)delete fields.observed_at;
        const fingerprint=JSON.stringify({deal_id:id,...fields});
        if(activityAttempt?.fingerprint!==fingerprint)activityAttempt={fingerprint,id:crypto.randomUUID()};
        const baseline={...formBaseline};
        await request('/api/crm/activity',{deal_id:id,...fields,request_id:activityAttempt.id});
        await edit('deal',id,{form,sent:baseline,activitySent:sent});
        activityAttempt=null;
      });};editor.append(noteForm);
      const orderHelp=node('p',local('Hasta 200 actividades, ordenadas por fecha de registro. La exportación JSON incluye el historial completo.',
        'Up to 200 activities, ordered by when they were recorded. JSON export includes the full history.'));orderHelp.className='crm-help';editor.append(orderHelp);
      const history=node('ul');history.className='crm-history';
      for(const activity of row.activities||[]){
        const li=node('li'),dates=node('dl');dates.className='crm-activity-dates';
        for(const [label,value] of [[local('Ocurrió','Occurred'),activity.observed_at],[local('Registrado','Recorded'),activity.recorded_at]]){
          const group=node('div'),definition=node('dd'),time=node('time',new Date(value).toLocaleString(local('es-ES','en-GB'),{timeZoneName:'short'}));
          time.dateTime=value;definition.append(time,node('code',value));group.append(node('dt',label),definition);dates.append(group);
        }
        li.append(dates);
        if(activity.kind==='change'){li.append(...changeLines(activity.note,row));const details=node('details');details.append(node('summary',local('Registro completo','Full record')),node('pre',JSON.stringify(JSON.parse(activity.note),null,2)));li.append(details);}else li.append(node('p',activity.note),node('small',activity.source_ref));history.append(li);
      }editor.append(history);
      // «Family links»: the source references of the activity open in the app that owns them.
      family?.enhance(history, {describe: false});
    }
    if(focus) {
      const input=editor.querySelectorAll('form')[focus.index]?.elements.namedItem(focus.name);
      input?.focus();
      if(input && typeof focus.start==='number') input.setSelectionRange(focus.start,focus.end);
    } else if (arrived && family) family.arrive(heading, row.name || row.title);
    else if (!previous) grid.querySelector('input,select')?.focus();
    lock(busy);
  }
  filters.onsubmit=e=>{e.preventDefault();offset=0;void work(load);};
  filters.addEventListener('input',()=>{loadVersion++;clearListing('Filtros pendientes de aplicar');message.textContent='Pulsa Filtrar para aplicar los cambios.';});
  $('#crm-all-companies').onclick=()=>companyScope(null);
  $('#crm-new-company').onclick=()=>void work(()=>edit('company'));
  $('#crm-new-deal').onclick=()=>void work(()=>edit('deal'));
  $('#crm-prev').onclick=()=>{offset=Math.max(0,offset-50);void work(load);};
  $('#crm-next').onclick=()=>{offset+=50;void work(load);};
  for(const format of ['json','csv'])$('#crm-export-'+format).onclick=()=>void work(async()=>{const data=await request('/api/crm/export?'+query());const payload=format==='csv'?'\ufeff'+data.csv:JSON.stringify(data,null,2),url=URL.createObjectURL(new Blob([payload],{type:format==='csv'?'text/csv;charset=utf-8':'application/json'})),a=node('a');a.href=url;a.download='mercator-crm.'+format;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);});
  const linked = new URLSearchParams(location.search || '').get('crm')?.match(/^(company|deal)-([a-f0-9]{32})$/);
  if (!linked) void work(load);
  else void work(async () => {
    try {
      await edit(linked[1], linked[2], null, true);
    } catch (error) {
      if (error.message !== 'Registro CRM no encontrado' || !family) throw error;
      editor.hidden = false;
      const heading = node('h3', family.words('missing')), list = node('button', family.words('list'));
      heading.lang = list.lang = family.language;
      heading.tabIndex = -1;
      list.type = 'button';
      list.onclick = () => {
        editor.hidden = true;
        history.replaceState(null, '', '#crm');
        $('#crm-new-company').focus();
      };
      editor.replaceChildren(heading, list);
      heading.focus();
    }
    await load();
  });
})();

const $=(selector,root=document)=>root.querySelector(selector);
const main=$('#main'),dialog=$('#dialog'),modalBody=$('#dialog-body');
const icons={
 home:'<path d="M3 11 12 4l9 7M6 10v10h12V10m-8 10v-6h4v6"/>',
 sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19m0-14-1.5 1.5m-11 11L5 19"/>',
 moon:'<path d="M20.6 15A8.7 8.7 0 0 1 9 3.4 8.8 8.8 0 1 0 20.6 15Z"/>',
 calendar:'<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18"/>',
 filter:'<path d="M4 6h16M7 12h10m-7 6h4"/>',
 search:'<circle cx="10.5" cy="10.5" r="5.5"/><path d="m15 15 4 4"/>'
};
const svg=name=>'<svg viewBox="0 0 24 24" aria-hidden="true">'+icons[name]+'</svg>';
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=value=>new Intl.NumberFormat('ru-RU',{maximumFractionDigits:0}).format(value)+' ₽';
const types={studio:'Студия',flat:'Квартира',house:'Дом'},roles={guest:'Гость',owner:'Владелец',moderator:'Модератор',manager:'Менеджер'};
const bookingStatuses={pending:'Ожидает ответа владельца',confirmed:'Подтверждена, ожидает оплаты',rejected:'Отклонена',paid:'Оплачена',cancelled:'Отменена',completed:'Проживание завершено'};
const listingStatuses={pending:'На модерации',published:'Опубликовано',hidden:'Скрыто модератором',archived:'Снято с публикации'};
const presetAccounts={
 guest:['guest@pecan.example','PecanGuest123!'],owner:['owner@pecan.example','PecanOwner123!'],
 moderator:['moderator@pecan.example','PecanMod123!'],manager:['manager@pecan.example','PecanManager123!']
};
let user=null,unread=0,renderId=0,toastId,resultsId=0;
let authMode='login',filtersOpen=false,page=1;
let ownerProperties=[];
const filters={q:'',from:'',to:'',guests:'',city:'',type:'',amenity:'',min:'',max:'',sort:''};
const current=()=>location.hash.slice(1)||'catalog';
const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
let visibleSection=current(),sectionAnimation;
reducedMotion.addEventListener('change',()=>{if(reducedMotion.matches)sectionAnimation?.cancel()});
const day=()=>new Date().toISOString().slice(0,10);
const btn=(label,action,style='')=>'<button type="button" class="button '+style+'" data-action="'+action+'">'+label+'</button>';
const input=(label,name,value='',attributes='')=>'<label class="field">'+label+'<input name="'+name+'" value="'+esc(value)+'" '+attributes+'></label>';
const area=(label,name,value='',attributes='')=>'<label class="field">'+label+'<textarea name="'+name+'" rows="3" '+attributes+'>'+esc(value)+'</textarea></label>';
const select=(label,name,options,value='')=>'<label class="field">'+label+'<select name="'+name+'">'+options.map(([k,v])=>'<option value="'+esc(k)+'"'+(String(k)===String(value)?' selected':'')+'>'+esc(v)+'</option>').join('')+'</select></label>';
const title=(name,action='')=>'<div class="page-head"><h1>'+name+'</h1>'+action+'</div>';
const empty=message=>'<div class="empty">'+esc(message)+'</div>';
const combine=(...values)=>values.filter(Boolean).map(esc).join(' · ');
const time=value=>new Date(value).toLocaleString('ru-RU',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'});
const owner=()=>['owner','manager'].includes(user?.role);
const fields=form=>Object.fromEntries(new FormData(form));
const formatDate=value=>value?value.split('-').reverse().join('.'):'дд.мм.гггг';
const formatPeriod=(from,to)=>formatDate(from)+' — '+formatDate(to);
const dayMs=86400000;
const monthFormat=new Intl.DateTimeFormat('ru-RU',{month:'long',timeZone:'UTC'});
const nightPlural=new Intl.PluralRules('ru-RU');
const datesDialog=$('#dates-dialog');
const mobileCalendar=matchMedia('(max-width: 650px)');
let picker;

function dateFields({from='',to='',required=true,max=30,busy=[]}={}){
 return '<div class="date-fields" data-required="'+required+'" data-max="'+max+'" data-busy="'+esc(JSON.stringify(busy))+'">'+
 [['from','Заезд',from],['to','Выезд',to]].map(([key,label,date])=>
 '<input type="hidden" name="'+key+'" value="'+esc(date)+'"><button type="button" class="date-trigger" data-date-field="'+key+'" aria-haspopup="dialog"><span>'+label+'</span><strong>'+esc(formatDate(date))+'</strong>'+svg('calendar')+'</button>').join('')+'</div>';
}
function requireDates(form){
 const range=$('.date-fields[data-required=true]',form);
 if(range&&(!form.elements.from.value||!form.elements.to.value)){
  openDates($('[data-date-field=from]',range));
  throw Error('Выберите даты заезда и выезда.');
 }
}
const isoDate=date=>date.toISOString().slice(0,10);
const shiftDay=(date,step)=>isoDate(new Date(Date.parse(date)+step*dayMs));
function shiftMonth(month,step){
 const date=new Date(month);
 date.setUTCMonth(date.getUTCMonth()+step);
 return isoDate(date);
}
const dateMonth=date=>date.slice(0,7)+'-01';
const isBusy=date=>picker.busy.some(({starts,ends})=>starts<=date&&date<ends);
const validRange=(from,to)=>Boolean(from&&to&&to>from&&(Date.parse(to)-Date.parse(from))/dayMs<=picker.max&&
 !picker.busy.some(({starts,ends})=>starts<to&&ends>from));
function canPick(date){
 if(date<picker.today)return false;
 if(picker.phase==='to'&&picker.from&&date>picker.from)return validRange(picker.from,date);
 return !isBusy(date);
}
function monthCells(month){
 const first=new Date(month),monthName=monthFormat.format(first);
 const offset=(first.getUTCDay()+6)%7;
 const count=Math.round((Date.parse(shiftMonth(month,1))-Date.parse(month))/dayMs);
 const weekdays=['Пн','Вт','Ср','Чт','Пт','Сб','Вс'];
 let cells=weekdays.map(label=>'<span class="calendar-weekday" aria-hidden="true">'+label+'</span>').join('');
 cells+='<span aria-hidden="true"></span>'.repeat(offset);
 for(let i=0;i<count;i++){
  const date=shiftDay(month,i);
  const selected=date===picker.from||date===picker.to;
  const between=picker.from&&picker.to&&date>picker.from&&date<picker.to;
  const classes=['calendar-day',selected?'is-selected':'',between?'is-between':'',isBusy(date)?'is-busy':'',date===picker.today?'is-today':''].filter(Boolean).join(' ');
  cells+='<button type="button" class="'+classes+'" data-calendar-day="'+date+'" aria-label="'+formatDate(date)+(isBusy(date)?', занято для заезда':'')+'" aria-pressed="'+selected+'" tabindex="-1"'+(canPick(date)?'':' disabled')+'>'+(i+1)+'</button>';
 }
 return '<section class="calendar-month"><h3>'+monthName[0].toUpperCase()+monthName.slice(1)+' '+first.getUTCFullYear()+'</h3><div class="calendar-grid">'+cells+'</div></section>';
}
function paintCalendar(focusDate){
 const months=$('.calendar-months',datesDialog);
 months.innerHTML=monthCells(picker.month)+(mobileCalendar.matches?'':monthCells(shiftMonth(picker.month,1)));
 const focusDay=(focusDate&&$('[data-calendar-day="'+focusDate+'"]:not(:disabled)',months))
  ||$('[data-calendar-day].is-selected:not(:disabled)',months)||$('.is-today:not(:disabled)',months)||$('button:not(:disabled)',months);
 if(focusDay){
  focusDay.tabIndex=0;
  if(focusDate)focusDay.focus();
 }
 for(const key of ['from','to']){
  const button=$('[data-calendar='+key+']',datesDialog);
  $('strong',button).textContent=formatDate(picker[key]);
  button.setAttribute('aria-pressed',String(picker.phase===key));
 }
 $('[data-calendar=prev]',datesDialog).disabled=picker.month<=dateMonth(picker.today);
 const complete=validRange(picker.from,picker.to);
 $('[data-calendar=apply]',datesDialog).disabled=!complete;
 const nights=complete?(Date.parse(picker.to)-Date.parse(picker.from))/dayMs:0;
 $('.calendar-message',datesDialog).textContent=complete?'Выбрано '+nights+' '+({one:'ночь',few:'ночи',many:'ночей'}[nightPlural.select(nights)]||'ночей'):
  (picker.phase==='to'?'Выберите дату выезда':'Выберите дату заезда');
}
function openDates(trigger){
 if(datesDialog.open)return;
 const range=trigger.closest('.date-fields');
 $('#dates-title').textContent=['search','request-form'].includes(range.closest('form').id)?'Даты поездки':'Выберите период';
 const from=$('input[name=from]',range).value,to=$('input[name=to]',range).value;
 const phase=trigger.dataset.dateField==='to'&&from?'to':'from';
 const today=day(),anchor=(phase==='to'?to||from:from)||today;
 picker={range,from,to,phase,today,max:Number(range.dataset.max),busy:JSON.parse(range.dataset.busy),
  month:dateMonth(anchor<today?today:anchor)};
 paintCalendar();
 datesDialog.showModal();
 $('.calendar-months [tabindex="0"]',datesDialog)?.focus();
}
function saveDates(from,to){
 const range=picker.range;
 if(range.isConnected){
  for(const [key,value] of [['from',from],['to',to]]){
   $('input[name='+key+']',range).value=value;
   $('[data-date-field='+key+'] strong',range).textContent=formatDate(value);
  }
  range.dispatchEvent(new Event('input',{bubbles:true}));
 }
 dismiss(datesDialog);
}
datesDialog.addEventListener('click',event=>{
 const button=event.target.closest('button');
 if(!button||button.disabled||datesDialog.classList.contains('is-closing'))return;
 const action=button.dataset.calendar;
 if(action==='close'){dismiss(datesDialog);return}
 if(action==='apply'){saveDates(picker.from,picker.to);return}
 if(action==='clear'){saveDates('','');return}
 if(action==='prev'||action==='next')picker.month=shiftMonth(picker.month,action==='prev'?-1:1);
 if(action==='from'||action==='to'){
  picker.phase=action==='to'&&picker.from?'to':'from';
  const selected=picker[picker.phase];
  if(selected&&selected>=picker.today)picker.month=dateMonth(selected);
 }
 const date=button.dataset.calendarDay;
 if(date){
  if(picker.phase==='to'&&picker.from&&date>picker.from){
   picker.to=date;
  }else{
   picker.from=date;picker.to='';picker.phase='to';
  }
 }
 paintCalendar(date);
});
datesDialog.addEventListener('keydown',event=>{
 if(datesDialog.classList.contains('is-closing'))return;
 const date=event.target.dataset.calendarDay;
 const step={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7}[event.key];
 if(!date||!step)return;
 event.preventDefault();
 let next=shiftDay(date,step);
 while(next>=picker.today&&!canPick(next)&&Math.abs(Date.parse(next)-Date.parse(date))<31*dayMs)next=shiftDay(next,step);
 if(!canPick(next))return;
 const month=dateMonth(next);
 if(month<picker.month||month>shiftMonth(picker.month,mobileCalendar.matches?0:1))picker.month=month;
 paintCalendar(next);
});
mobileCalendar.addEventListener('change',()=>{if(datesDialog.open)paintCalendar()});
function toast(message){
 const el=$('#toast');el.textContent=message;el.hidden=false;clearTimeout(toastId);
 toastId=setTimeout(()=>el.hidden=true,3200);
}
async function api(path,method='GET',body){
 const res=await fetch('/api'+path,{method,headers:body!==undefined?{'Content-Type':'application/json'}:undefined,body:body!==undefined?JSON.stringify(body):undefined});
 const payload=await res.json();
 if(!res.ok)throw Error(payload.error||'Запрос не выполнен.');
 return payload;
}
function formHandler(id,handler,root=document){
 const form=$('#'+id,root);
 form.addEventListener('submit',async e=>{
  e.preventDefault();
  const submit=$('button[type=submit]',form),error=$('.error',form);
  if(error)error.textContent='';
  if(submit)submit.disabled=true;
  try{requireDates(form);await handler(fields(form),form)}
  catch(e){if(error)error.textContent=e.message;else toast(e.message)}
  finally{if(submit)submit.disabled=false}
 });
 return form;
}
function showModal(label,content){
 $('#dialog-title').textContent=label;
 modalBody.innerHTML='<div class="dialog-body">'+content+'</div>';
 dialog.classList.remove('is-closing');
 if(!dialog.open)dialog.showModal();
}
function dismiss(panel){
 if(!panel.open||panel.classList.contains('is-closing'))return;
 if(reducedMotion.matches){panel.close();return}
 panel.classList.add('is-closing');
 function finish(){
  if(panel.classList.contains('is-closing')){
   panel.classList.remove('is-closing');
   panel.close();
  }
 }
 const exit=panel.getAnimations?.().find(animation=>animation.animationName==='dialog-close');
 if(exit)exit.finished.then(finish,finish);
 else finish();
}
for(const panel of [dialog,datesDialog]){
 panel.addEventListener('cancel',event=>{
  event.preventDefault();
  dismiss(panel);
 });
}
const close=()=>{dismiss(datesDialog);dismiss(dialog)};
const go=target=>{if(current()===target)void render();else location.hash=target;window.scrollTo(0,0)};
function renderNav(){
 const items=[['catalog','Каталог']];
 if(user){
  items.push(['trips','Мои брони']);
  if(owner())items.push(['host','Мои объявления'],['requests','Входящие заявки']);
  if(user?.role==='manager')items.push(['portfolio','Тарифы']);
  if(user?.role==='moderator')items.push(['moderation','Модерация']);
  items.push(['notices','Уведомления'+(unread?'<span class="badge">'+unread+'</span>':'')],['account','Кабинет']);
 }else items.push(['account','Войти']);
 $('#nav').innerHTML=items.map(([id,label])=>'<a class="nav-link" href="#'+id+'"'+(current()===id?' aria-current="page"':'')+'>'+label+'</a>').join('');
}
function updateTheme(){
 const dark=document.documentElement.dataset.theme==='dark';
 $('#theme').innerHTML=svg(dark?'sun':'moon');
 $('#theme').setAttribute('aria-label',dark?'Светлая тема':'Тёмная тема');
}
function photo(url,alt){return '<div class="photo">'+(url?'<img loading="lazy" src="'+esc(url)+'" alt="'+esc(alt)+'">':svg('home'))+'</div>'}
function card(p){
 return '<article class="listing">'+photo(p.photo,p.title)+'<div><h3>'+esc(p.title)+'</h3><div class="meta">'+combine(p.city,p.district)+'</div><div class="tags"><span class="tag">'+types[p.type]+'</span><span class="tag">'+p.guests+' гостей</span></div></div><div class="listing-end"><div class="rate">'+money(p.price)+' <small>/ ночь</small></div>'+btn('Подробнее','property:'+p.id)+'</div></article>';
}
function applyCatalogForm(){
 const search=fields($('#search')),sidebar=fields($('#filter-form'));
 for(const key of ['q','from','to','guests'])filters[key]=search[key];
 for(const key of ['city','type','amenity','min','max'])filters[key]=sidebar[key];
 filters.sort=$('#sort').value;page=1;
}
function drawRange(){
 const track=$('.range-track'),low=$('#price-low'),high=$('#price-high');
 const lower=Number(low.value),upper=Number(high.value),limit=Number(high.max);
 track.style.setProperty('--low',100*lower/limit+'%');
 track.style.setProperty('--high',100*upper/limit+'%');
 track.classList.toggle('at-limit',lower===limit);
 $('#price-caption').textContent=lower||upper!==limit?money(lower)+' – '+money(upper):'Любая цена';
 low.setAttribute('aria-valuetext',money(lower));
 high.setAttribute('aria-valuetext',money(upper));
}
async function catalogResults(){
 const request=++resultsId;
 const params=new URLSearchParams(Object.entries({...filters,page:String(page)}).filter(([,v])=>v!==''));
 const payload=await api('/properties?'+params);
 if(request!==resultsId||current()!=='catalog')return;
 page=payload.page;
 $('#result-count').textContent='Найдено: '+payload.total;
 const city=$('#filter-form [name=city]');
 city.replaceChildren(new Option('Все города',''),...payload.cities.map(c=>new Option(c,c)));
 city.value=filters.city;
 $('#results').innerHTML=payload.items.length?payload.items.map(card).join(''):empty('Пока нет вариантов по выбранным условиям.');
 const pages=[...new Set([1,page-1,page,page+1,payload.pages])].filter(n=>n>0&&n<=payload.pages).sort((a,b)=>a-b);
 $('#pages').innerHTML=payload.pages>1?pages.map(n=>'<button class="button small" type="button" data-action="page:'+n+'"'+(n===page?' aria-current="page"':'')+'>'+n+'</button>').join(''):'';
}
function catalog(){
 const limit=Math.max(20000,Number(filters.max)||0,Number(filters.min)||0);
 main.innerHTML=
 '<section class="hero"><div class="hero-copy"><div class="label">Посуточная аренда</div><h1>Найдите место<br>для поездки</h1><p>Квартиры, студии и дома на нужные даты.</p></div><div class="hero-img"><img src="https://images.unsplash.com/photo-1600210492486-724fe5c67fb0?w=1050" alt=""></div></section>'+
 '<form class="search surface" id="search">'+input('Куда','q',filters.q,'placeholder="Город, район или название"')+dateFields({from:filters.from,to:filters.to,required:false})+input('Гости','guests',filters.guests,'type="number" min="1" max="30" placeholder="Любое число"')+'<button type="submit" class="button primary">'+svg('search')+'Найти</button></form>'+
 '<section class="catalog'+(filtersOpen?' filters-open':'')+'" id="catalog">'+btn(svg('filter')+'Фильтры','toggle-filters','filters-toggle')+
 '<form class="filters" id="filter-form"><h2>Фильтры</h2>'+select('Город','city',[['','Все города']])+select('Тип жилья','type',[['','Любой'],...Object.entries(types)],filters.type)+select('Удобства','amenity',[['','Любые'],...['Wi-Fi','Кухня','Парковка','Рабочий стол','Стиральная машина'].map(v=>[v,v])],filters.amenity)+
 '<div class="range-panel"><div class="field">Цена за ночь</div><div class="range-track"><label class="field"><input id="price-low" type="range" min="0" max="'+limit+'" step="100" value="'+(Math.round((Number(filters.min)||0)/100)*100)+'" aria-label="Минимальная цена"></label><label class="field"><input id="price-high" type="range" min="0" max="'+limit+'" step="100" value="'+(filters.max===''?limit:Math.round(Number(filters.max)/100)*100)+'" aria-label="Максимальная цена"></label></div><div class="range-caption" id="price-caption"></div><div class="grid-2">'+input('От, ₽','min',filters.min,'type="number" min="0" max="1000000"')+input('До, ₽','max',filters.max,'type="number" min="0" max="1000000"')+'</div></div>'+btn('Сбросить','reset-filters','small')+
 '</form><div><div class="catalog-head"><div><h2>Варианты жилья</h2><p class="count" id="result-count" aria-live="polite"></p></div><select class="sort" id="sort" aria-label="Сортировка"><option value="">Сначала новые</option><option value="cheap">Сначала дешевле</option><option value="expensive">Сначала дороже</option></select></div><p class="error" id="filter-error" role="alert"></p><div class="list" id="results"></div><nav id="pages" class="pagination" aria-label="Страницы каталога"></nav></div></section>';
 $('#sort').value=filters.sort;
 const refresh=async()=>{
  $('#filter-error').textContent='';
  applyCatalogForm();
  if(filters.min!==''&&filters.max!==''&&Number(filters.min)>Number(filters.max)){
   $('#filter-error').textContent='Нижняя цена должна быть не выше верхней.';return;
  }
  try{await catalogResults()}catch(e){if(current()==='catalog')$('#filter-error').textContent=e.message}
 };
 for(const selector of ['#search','#filter-form'])$(selector).addEventListener('submit',event=>{event.preventDefault();void refresh()});
 $('#sort').addEventListener('change',refresh);
 $('#filter-form').addEventListener('change',e=>{if(e.target.type!=='range')void refresh()});
 let timer;
 $('.range-track').addEventListener('input',e=>{
  const low=$('#price-low'),high=$('#price-high');
  if(Number(low.value)>Number(high.value)){
   if(e.target===low)low.value=high.value;else high.value=low.value;
  }
  $('#filter-form [name=min]').value=Number(low.value)||'';
  $('#filter-form [name=max]').value=high.value===high.max?'':high.value;
  drawRange();clearTimeout(timer);timer=setTimeout(refresh,100);
 });
 $('#filter-form').addEventListener('change',e=>{
  if(!['min','max'].includes(e.target.name))return;
  const min=$('#filter-form [name=min]').value,max=$('#filter-form [name=max]').value;
  const low=$('#price-low'),high=$('#price-high'),limit=Math.ceil(Math.max(20000,Number(min),Number(max))/100)*100;
  low.max=high.max=String(limit);
  low.value=String(Number(min)||0);high.value=max===''?high.max:max;drawRange();
 });
 drawRange();return catalogResults();
}
function account(){
 if(user){
  main.innerHTML=title('Личный кабинет')+'<section class="surface panel narrow"><h2>'+esc(user.name)+'</h2><p class="muted">'+esc(user.email)+'</p><p class="status">'+roles[user.role]+'</p><div class="toolbar">'+btn('Создать код восстановления','recovery-code')+btn('Выйти','logout')+'</div></section>';
  return;
 }
 if(authMode==='reset'){
  main.innerHTML=title('Восстановление пароля')+'<form class="surface panel narrow" id="reset"><p class="muted">Введите код, который вы сохранили заранее в личном кабинете.</p>'+input('Электронная почта','email','','type="email" required autocomplete="username"')+input('Код восстановления','code','','required minlength="32" maxlength="32" autocomplete="off"')+input('Новый пароль','password','','type="password" required minlength="8" maxlength="128" autocomplete="new-password"')+'<p class="error" role="alert"></p><div class="toolbar"><button class="button primary" type="submit">Сменить пароль</button>'+btn('Назад ко входу','login-mode')+'</div></form>';
  formHandler('reset',async data=>{await api('/reset-password','POST',data);authMode='login';account();toast('Пароль изменён. Войдите с новым паролем.');});
  return;
 }
 const register=authMode==='register';
 main.innerHTML=title('Личный кабинет')+'<form class="surface panel narrow" id="auth"><h2>'+(register?'Создать аккаунт':'Войти')+'</h2>'+
 (register?input('Имя','name','','required maxlength="160" autocomplete="name"'):'')+
 input('Электронная почта','email','','type="email" required autocomplete="username"')+input('Пароль','password','','type="password" required minlength="'+(register?8:1)+'" maxlength="128" autocomplete="'+(register?'new-password':'current-password')+'"')+
 (register?select('Роль','role',[['guest','Гость'],['owner','Владелец']],'guest'):'')+
 '<p class="error" role="alert"></p><div class="toolbar"><button class="button primary" type="submit">'+(register?'Зарегистрироваться':'Войти')+'</button>'+btn(register?'У меня есть аккаунт':'Создать аккаунт','auth-mode')+'</div>'+
 (register?'':btn('Забыли пароль?','reset-mode')+'<details class="details"><summary>Быстрый вход</summary><div class="toolbar">'+Object.keys(presetAccounts).map(k=>btn(roles[k],'preset-login:'+k,'small')).join('')+'</div></details>')+'</form>';
 formHandler('auth',async data=>{
  const payload=await api(register?'/register':'/login','POST',data);
  user=payload.user;authMode='login';await refreshSession();go(user.role==='moderator'?'moderation':'catalog');toast('Вы вошли в аккаунт.');
 });
}
async function property(id){
 const p=await api('/properties/'+id);
 const photos=(p.photos.length?p.photos:['']).map(url=>photo(url,p.title)).join('');
 const blocks=p.busy.map(b=>'<li>'+esc(formatPeriod(b.starts,b.ends))+'</li>').join('');
 const reviews=p.reviews.map(r=>'<p class="notice"><b>'+esc(r.name)+' · '+r.rating+'/5</b><br>'+esc(r.comment)+'</p>').join('');
 showModal(p.title,'<div class="dialog-photos">'+photos+'</div><p class="muted">'+esc(p.address)+' · '+p.guests+' гостей</p><p>'+esc(p.description)+'</p><div class="tags">'+p.amenities.split('|').filter(Boolean).map(x=>'<span class="tag">'+esc(x)+'</span>').join('')+'</div><div><b>Правила проживания</b><p class="muted">'+esc(p.rules)+'</p></div>'+
 '<details class="details"><summary>Недоступные даты</summary>'+(blocks?'<ul>'+blocks+'</ul>':'<p>Занятых периодов пока нет.</p>')+'</details>'+
 '<form id="request-form" class="section-stack"><div class="booking-fields">'+dateFields({from:filters.from,to:filters.to,busy:p.busy})+input('Гости','guests',Math.min(Number(filters.guests)||1,p.guests),'type="number" required min="1" max="'+p.guests+'"')+'</div><div class="bill" id="quote">От '+money(p.price)+' за ночь</div><p class="error" role="alert"></p><div class="toolbar">'+btn('Проверить даты и цену','quote:'+id)+'<button type="submit" class="button primary" disabled>Отправить заявку</button></div><p class="banner-note">Бесплатная отмена — за 7 дней до заезда или раньше. При более поздней отмене после оплаты удерживается 20%.</p></form>'+
 (reviews?'<details class="details"><summary>Отзывы</summary>'+reviews+'</details>':''));
 const form=formHandler('request-form',async values=>{
  if(!user){close();go('account');toast('Войдите, чтобы отправить заявку.');return}
  await api('/bookings','POST',{...values,propertyId:id});
  close();await refreshSession();go('trips');toast('Заявка отправлена владельцу.');
 },modalBody);
 form.addEventListener('input',()=>{$('[type=submit]',form).disabled=true;$('#quote').textContent='Обновите расчёт после изменения дат или числа гостей.'});
}
async function quote(id){
 const form=$('#request-form',modalBody);
 if(!form.reportValidity())return;
 requireDates(form);
 const query=new URLSearchParams(fields(form));
 const stamp=query.toString();
 const data=await api('/properties/'+id+'/quote?'+query);
 if(!form.isConnected||new URLSearchParams(fields(form)).toString()!==stamp)return;
 $('#quote').textContent=data.available?data.nights+' ноч. · '+money(data.subtotal)+' + сборы '+money(data.fee)+' − скидка '+money(data.discount)+' · Итого '+money(data.total):'На эти даты жильё недоступно.';
 $('[type=submit]',form).disabled=!data.available;
}
function bookingCard(b,host=false){
 const available=host&&b.status==='pending'?btn('Подтвердить','decision:'+b.id+':confirm','primary')+btn('Отклонить','decision:'+b.id+':reject','danger'):'';
 const pay=!host&&b.status==='confirmed'?btn('Оплатить','pay:'+b.id,'primary'):'';
 const cancel=!host&&['pending','confirmed','paid'].includes(b.status)&&b.check_in>=day()?btn('Отменить','cancel:'+b.id,'danger'):'';
 const review=!host&&b.status==='completed'&&!b.review?btn('Оставить отзыв','review:'+b.id):'';
 const log=b.events?.length?'<details class="details"><summary>История статусов</summary><ul>'+b.events.map(e=>'<li>'+esc(bookingStatuses[e.new_status])+' · '+esc(time(e.created_at))+'</li>').join('')+'</ul></details>':'';
 return '<article class="surface panel booking" data-booking-id="'+b.id+'"><span class="status">'+bookingStatuses[b.status]+'</span><h3>'+esc(b.title)+'</h3><p class="muted">'+combine('Заявка №'+b.id,b.city,formatPeriod(b.check_in,b.check_out),b.guests+' гостей',host?b.guest_name:'')+'</p><b>'+money(b.total)+'</b>'+
 (b.retained?'<p class="muted">Удержание '+money(b.retained)+'</p>':'')+
 (b.instructions?'<div class="bill checkin-instructions"><b>Инструкции по заселению</b><p>'+esc(b.address)+'</p><p>'+esc(b.instructions)+'</p></div>':'')+(b.review?'<p class="muted">Ваш отзыв: '+b.review.rating+'/5 · '+esc(b.review.comment)+'</p>':'')+
 '<div class="toolbar">'+available+pay+cancel+review+'</div>'+log+'</article>';
}
async function bookings(host=false,stamp){
 const items=await api(host?'/owner/bookings':'/bookings');
 if(stamp!==renderId)return;
 main.innerHTML=title(host?'Входящие заявки':'Мои брони')+'<div class="list">'+(items.length?items.map(b=>bookingCard(b,host)).join(''):empty(host?'Входящих заявок пока нет.':'У вас пока нет броней.'))+'</div>';
}
async function ownerPanel(stamp){
 const items=await api('/owner/properties');
 if(stamp!==renderId)return;
 ownerProperties=items;
 main.innerHTML=title('Мои объявления',btn('Сдать жильё','new-listing','primary'))+'<div class="list">'+(items.length?items.map(p=>
 '<article class="surface panel"><span class="status">'+listingStatuses[p.status]+'</span><h3>'+esc(p.title)+'</h3><p class="muted">'+combine(p.city,p.district,money(p.price)+' / ночь')+'</p><div class="toolbar">'+btn('Редактировать','edit-listing:'+p.id)+btn('Доступные даты','calendar:'+p.id)+btn('Подобрать цену','price:'+p.id)+(p.status==='archived'?btn('На модерацию','listing-status:'+p.id+':pending'):p.status==='hidden'?'':btn('Снять с публикации','listing-status:'+p.id+':archived'))+'</div></article>'
 ).join(''):empty('У вас пока нет объявлений.'))+'</div>';
}
function listingForm(p={}){
 showModal(p.id?'Редактировать объявление':'Сдать жильё','<form id="listing-form" class="section-stack"><div class="grid-2">'+
 input('Название','title',p.title,'required maxlength="200"')+select('Тип жилья','type',Object.entries(types),p.type||'flat')+
 input('Город','city',p.city,'required maxlength="120"')+input('Район','district',p.district,'maxlength="120"')+input('Адрес','address',p.address,'required maxlength="300"')+
 input('Гости','guests',p.guests??2,'type="number" required min="1" max="30"')+input('Цена за ночь, ₽','price',p.price,'type="number" required min="1" max="1000000"')+
 input('Обязательные сборы, ₽','fee',p.fee??0,'type="number" required min="0" max="100000"')+input('Скидка, %','discount',p.discount??0,'type="number" required min="0" max="90"')+
 input('Удобства через |','amenities',p.amenities,'placeholder="Wi-Fi|Кухня" maxlength="500"')+
 '<label class="field span-2">Фотографии (до пяти)<input type="file" name="photos" accept="image/jpeg,image/png,image/webp" multiple></label></div>'+
 area('Описание','description',p.description,'required maxlength="3000"')+area('Правила проживания','rules',p.rules,'required maxlength="1500"')+area('Инструкции по заселению','instructions',p.instructions,'maxlength="1800"')+
 '<p class="error" role="alert"></p><button class="button primary" type="submit">Отправить на модерацию</button></form>');
 formHandler('listing-form',async(values,form)=>{
  delete values.photos;
  const files=[...$('[name=photos]',form).files];
  if(files.length){
   if(files.length>5||files.some(f=>f.size>1048576))throw Error('Выберите до пяти фото, каждое не больше 1 МБ.');
   values.photos=await Promise.all(files.map(file=>new Promise((resolve,reject)=>{
    const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(Error('Не удалось прочитать фото.'));reader.readAsDataURL(file);
   })));
  }
  await api(p.id?'/owner/properties/'+p.id:'/owner/properties',p.id?'PUT':'POST',values);
  close();go('host');toast('Объявление отправлено на модерацию.');
 });
}
function calendar(p){
 const blocks=p.blocks.map(b=>'<div class="notice toolbar"><span>'+esc(formatPeriod(b.starts,b.ends))+'</span>'+btn('Открыть даты','unblock:'+b.id,'small push')+'</div>').join('');
 const reservations=p.reserved.map(b=>'<div class="notice">'+esc(formatPeriod(b.starts,b.ends))+' <small>Занято по подтверждённой броне</small></div>').join('');
 showModal('Доступность · '+p.title,(reservations+blocks||empty('Закрытых дат и подтверждённых броней пока нет.'))+'<form id="block-form" class="section-stack">'+dateFields({max:365,busy:[...p.reserved,...p.blocks]})+'<p class="error" role="alert"></p><button class="button primary" type="submit">Закрыть даты</button></form>');
 formHandler('block-form',async values=>{await api('/owner/properties/'+p.id+'/block','POST',values);close();await render();toast('Даты закрыты.');});
}
function recommendation(p){
 showModal('Подбор цены · '+p.title,'<form id="quote-rates" class="section-stack">'+dateFields()+'<p class="error" role="alert"></p><button class="button primary" type="submit">Найти похожие объявления</button></form><section id="price-result" class="section-stack"></section>');
 formHandler('quote-rates',async values=>{
  const r=await api('/owner/properties/'+p.id+'/recommendation?'+new URLSearchParams(values));
  $('#price-result').innerHTML=(r.available?'<div class="bill">Ориентир <b>'+money(r.suggested)+'</b> · Диапазон '+money(r.min)+' – '+money(r.max)+'</div><div class="list">'+r.comparables.map(c=>'<div class="notice"><b>'+esc(c.title)+'</b> · '+money(c.price)+'<small>'+combine(c.city,c.district,c.guests+' гостей')+'</small></div>').join('')+'</div>':empty('Похожих объявлений пока нет. Можно выбрать ставку самостоятельно.'))+
  '<form id="rates-form" class="section-stack">'+input('Ваша цена за ночь, ₽','price',r.suggested||p.price,'type="number" required min="1" max="1000000"')+'<p class="error" role="alert"></p><button class="button primary" type="submit">Сохранить цену на эти даты</button></form>';
  formHandler('rates-form',async rate=>{await api('/owner/properties/'+p.id+'/rates','POST',{...values,...rate});close();toast('Цена на выбранные даты сохранена.');});
 });
}
async function notices(stamp){
 const list=await api('/notifications');
 if(stamp!==renderId)return;
 main.innerHTML=title('Уведомления',list.some(n=>!n.seen)?btn('Отметить прочитанными','read-notices'):'')+(list.length?'<div class="surface panel">'+list.map(n=>'<div class="notice">'+(!n.seen?'<span class="status">Новое</span> ':'')+esc(n.message)+'<small>'+esc(time(n.created_at))+'</small></div>').join('')+'</div>':empty('Уведомлений пока нет.'));
}
async function moderation(stamp){
 const model=await api('/moderator');
 if(stamp!==renderId)return;
 main.innerHTML=title('Модерация')+'<div class="section-stack"><h2 class="section-heading">Объявления</h2><div class="list">'+
 model.properties.map(p=>'<article class="surface panel"><span class="status">'+listingStatuses[p.status]+'</span><h3>'+esc(p.title)+'</h3><p class="muted">'+combine(p.city,p.address,money(p.price),p.guests+' гостей')+'</p><p>'+esc(p.description)+'</p><p class="muted">'+esc(p.rules)+'</p><div class="toolbar">'+
 (['pending','hidden'].includes(p.status)?btn('Опубликовать','moderate:'+p.id+':published','primary'):'')+(p.status==='hidden'?'':btn('Скрыть','moderate:'+p.id+':hidden','danger'))+'</div></article>').join('')+
 '</div><h2 class="section-heading">Пользователи</h2><div class="surface panel">'+model.users.map(u=>'<div class="notice toolbar"><div><b>'+esc(u.name)+'</b><small>'+combine(u.email,roles[u.role],u.blocked?'Заблокирован':'')+'</small></div>'+
 (u.id===user.id?'':btn(u.blocked?'Разблокировать':'Заблокировать','block-user:'+u.id+':'+(u.blocked?0:1),'small push'))+'</div>').join('')+'</div></div>';
}
function csvCell(value){
 let text=String(value??'');
 if(/^[=+\-@\t\r]/.test(text))text="'"+text;
 return '"'+text.replaceAll('"','""')+'"';
}
function downloadCsv(rows,name){
 const url=URL.createObjectURL(new Blob(['\uFEFF'+rows.map(row=>row.map(csvCell).join(';')).join('\r\n')],{type:'text/csv;charset=utf-8'}));
 const link=document.createElement('a');link.href=url;link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
}
function parseCsv(text){
 const raw=text.replace(/^\uFEFF/,'').trim(), separator=raw.split(/\r?\n/,1)[0].includes(';')?';':',';
 const rows=[];let row=[],value='',quoted=false;
 for(let i=0;i<raw.length;i++){
  const c=raw[i];
  if(c==='"'&&(quoted||value==='')){
   if(quoted&&raw[i+1]==='"'){value+='"';i++}else quoted=!quoted;
  }else if(!quoted&&(c===separator||c==='\n'||c==='\r')){
   row.push(value.trim());value='';
   if(c!==separator){if(row.some(Boolean))rows.push(row);row=[];if(c==='\r'&&raw[i+1]==='\n')i++}
  }else value+=c;
 }
 if(quoted)throw Error('В таблице есть незакрытая кавычка.');
 row.push(value.trim());if(row.some(Boolean))rows.push(row);
 const header=rows.shift()||[];
 const required=['title','city','type','address','price','guests','description','rules'];
 if(required.some(key=>!header.includes(key)))throw Error('Таблица не содержит все обязательные столбцы.');
 return rows.map(row=>Object.fromEntries(header.map((key,i)=>[key,row[i]??''])));
}
async function portfolio(stamp){
 const properties=await api('/owner/properties');
 if(stamp!==renderId)return;
 main.innerHTML=title('Тарифы портфеля')+'<div class="section-stack"><form class="surface panel" id="import-form"><h2>Импорт объектов</h2><p class="banner-note">CSV на основе шаблона. После загрузки объявления попадут на модерацию.</p><label class="field">Файл CSV<input type="file" name="file" accept=".csv,text/csv" required></label><p class="error" role="alert"></p><div class="toolbar"><button class="button primary" type="submit">Загрузить объекты</button>'+btn('Скачать шаблон','template-csv')+'</div><div id="import-result"></div></form><form class="surface panel" id="portfolio-form"><h2>Рекомендации на период</h2>'+dateFields()+
 (properties.length?properties.map(p=>'<label class="toolbar"><input type="checkbox" name="ids" value="'+p.id+'" checked>'+esc(p.title)+'</label>').join(''):empty('Сначала добавьте объекты.'))+
 '<p class="error" role="alert"></p><button type="submit" class="button primary" '+(properties.length?'':'disabled')+'>Подобрать ставки</button></form><div id="portfolio-result"></div></div>';
 formHandler('import-form',async(data)=>{
  if(data.file.size>1024*1024)throw Error('Выберите CSV до 1 МБ.');
  const result=await api('/manager/import','POST',{rows:parseCsv(await data.file.text())});
  await render();
  $('#import-result').innerHTML='<p>Добавлено: '+result.imported+'</p>'+result.errors.map(e=>'<p class="error">Строка '+e.row+' · '+esc(e.message)+'</p>').join('');
 });
 formHandler('portfolio-form',async(values,form)=>{
  const ids=new FormData(form).getAll('ids');
  const prices=await api('/manager/recommendations','POST',{from:values.from,to:values.to,ids});
  const body=prices.map(p=>'<tr><td>'+esc(p.title)+'</td><td>'+money(p.current)+'</td><td>'+(p.available?money(p.suggested):'Нет аналогов')+'</td><td><input aria-label="Ставка для '+esc(p.title)+'" name="rate-'+p.id+'" type="number" required min="1" max="1000000" value="'+(p.suggested||p.current)+'"></td></tr>').join('');
  $('#portfolio-result').innerHTML='<form class="surface panel" id="portfolio-rates"><h2>Ставки</h2><div class="table-wrap"><table><thead><tr><th>Объект</th><th>Текущая</th><th>Ориентир</th><th>Новая ставка, ₽</th></tr></thead><tbody>'+body+'</tbody></table></div><p class="error" role="alert"></p><div class="toolbar"><button type="submit" class="button primary">Утвердить ставки</button><button type="button" class="button" id="export-rates" disabled>Скачать CSV</button></div></form>';
  formHandler('portfolio-rates',async rates=>{
   const rows=prices.map(p=>({id:p.id,price:rates['rate-'+p.id]}));
   await api('/manager/rates','POST',{from:values.from,to:values.to,rows});
   $('#export-rates').disabled=false;
   $('#export-rates').onclick=()=>downloadCsv([['Объект','Заезд','Выезд','Цена за ночь, ₽'],...prices.map((p,i)=>[p.title,formatDate(values.from),formatDate(values.to),rows[i].price])],'pecan-rates.csv');
   toast('Ставки утверждены.');
  });
  $('#portfolio-rates').addEventListener('input',()=>{$('#export-rates').disabled=true});
 });
}
async function refreshSession(){
 const s=await api('/session');
 user=s.user;unread=s.unread;renderNav();
}
async function render(){
 const stamp=++renderId;
 const target=current();
 renderNav();
 try{
  if(target==='catalog')await catalog();
  else if(target==='account')account();
  else if(!user)go('account');
  else if(target==='trips')await bookings(false,stamp);
  else if(target==='host'&&owner())await ownerPanel(stamp);
  else if(target==='requests'&&owner())await bookings(true,stamp);
  else if(target==='notices')await notices(stamp);
  else if(target==='portfolio'&&user.role==='manager')await portfolio(stamp);
  else if(target==='moderation'&&user.role==='moderator')await moderation(stamp);
  else go('catalog');
 }catch(e){if(stamp===renderId)main.innerHTML=empty(e.message)}
 if(stamp!==renderId||target!==current()||target===visibleSection)return;
 visibleSection=target;
 sectionAnimation?.cancel();
 if(!reducedMotion.matches&&main.animate){
  sectionAnimation=main.animate([{opacity:.55,transform:'translateY(4px)'},{opacity:1,transform:'translateY(0)'}],{
   id:'section-enter',duration:180,easing:'ease-out'
  });
 }
}
document.addEventListener('error',e=>{
 if(e.target.tagName==='IMG'){
  const wrap=e.target.parentElement;
  e.target.remove();wrap.classList.add('no-image');wrap.insertAdjacentHTML('beforeend',svg('home'));
 }
},true);
document.addEventListener('click',async e=>{
 const button=e.target.closest('button');
 if(!button||button.closest('dialog.is-closing'))return;
 if(button.hasAttribute('data-date-field')){openDates(button);return}
 if(button.matches('[data-close]')){close();return}
 if(button.id==='theme'){
  document.documentElement.dataset.theme=document.documentElement.dataset.theme==='dark'?'light':'dark';
  localStorage.setItem('pecan-local-theme',document.documentElement.dataset.theme);updateTheme();return;
 }
 if(!button.dataset.action)return;
 const [action,id,option]=button.dataset.action.split(':');
 let bookingChanged=false;
 try{
  if(action==='toggle-filters'){filtersOpen=!filtersOpen;$('#catalog').classList.toggle('filters-open',filtersOpen);button.setAttribute('aria-expanded',String(filtersOpen));return}
  if(action==='reset-filters'){Object.keys(filters).forEach(key=>filters[key]='');page=1;await render();return}
  if(action==='page'){page=Number(id);await catalogResults();$('#result-count').scrollIntoView({block:'nearest'});return}
  if(action==='property'){await property(id);return}
  if(action==='quote'){await quote(id);return}
  if(action==='auth-mode'){authMode=authMode==='login'?'register':'login';account();return}
  if(action==='reset-mode'||action==='login-mode'){authMode=action==='reset-mode'?'reset':'login';account();return}
  if(action==='recovery-code'){
   const {code}=await api('/account/recovery-code','POST',{});
   showModal('Код восстановления','<p>Сохраните этот код. Он позволит один раз сменить пароль. Новый код отменяет предыдущий.</p><div class="bill"><code>'+esc(code)+'</code></div>');return;
  }
  if(action==='preset-login'){
   const [email,password]=presetAccounts[id];await api('/login','POST',{email,password});
   await refreshSession();go(user.role==='moderator'?'moderation':'catalog');return;
  }
  if(action==='logout'){await api('/logout','POST',{});await refreshSession();go('catalog');return}
  if(action==='new-listing'){listingForm();return}
  if(['edit-listing','calendar','price'].includes(action)){
   const p=ownerProperties.find(p=>p.id===Number(id));if(!p)return;
   if(action==='edit-listing')listingForm(p);
   if(action==='calendar')calendar(p);
   if(action==='price')recommendation(p);
   return;
  }
  if(action==='listing-status')await api('/owner/properties/'+id+'/status','POST',{status:option});
  if(action==='unblock'){await api('/owner/blocks/'+id,'DELETE');close()}
  if(action==='decision'){
   await api('/bookings/'+id+'/decision','POST',{action:option});
   bookingChanged=true;toast('Решение сохранено.');
  }
  if(action==='pay'){
   showModal('Оплата брони','<p class="muted">Деньги не списываются.</p><div class="toolbar">'+btn('Подтвердить оплату','payment:'+id+':success','primary')+btn('Отклонить платёж','payment:'+id+':failure')+'</div><p class="error" id="payment-error"></p>');return;
  }
  if(action==='payment'){
   const result=await api('/bookings/'+id+'/pay','POST',{outcome:option});
   if(!result.ok){$('#payment-error').textContent='Платёж отклонён. Можно повторить попытку.';return}
   bookingChanged=true;close();toast('Оплата прошла.');
  }
  if(action==='cancel'){
   const preview=await api('/bookings/'+id+'/cancel');
   showModal('Отменить бронь?','<div class="bill">Удержание '+money(preview.retained)+' · Возврат '+money(preview.refund)+'</div><div class="toolbar">'+btn('Подтвердить отмену','confirm-cancel:'+id,'danger')+'</div>');return;
  }
  if(action==='confirm-cancel'){
   await api('/bookings/'+id+'/cancel','POST',{});
   bookingChanged=true;close();toast('Бронь отменена.');
  }
  if(action==='review'){
   showModal('Отзыв о проживании','<form id="review-form" class="section-stack">'+select('Оценка','rating',[[5,'5'],[4,'4'],[3,'3'],[2,'2'],[1,'1']],5)+area('Комментарий','comment','','maxlength="1800"')+'<p class="error"></p><button type="submit" class="button primary">Опубликовать отзыв</button></form>');
   formHandler('review-form',async data=>{await api('/bookings/'+id+'/review','POST',data);close();await render();toast('Отзыв опубликован.');});return;
  }
  if(action==='read-notices')await api('/notifications/read','POST',{});
  if(action==='moderate')await api('/moderator/properties/'+id,'POST',{status:option});
  if(action==='block-user')await api('/moderator/users/'+id,'POST',{blocked:option==='1'});
  if(action==='template-csv'){downloadCsv([['title','city','type','address','price','guests','description','rules'],['Квартира для поездки','Казань','flat','ул. Кленовая, 14','4200','3','Светлая квартира','Заезд с 15:00']],'pecan-import.csv');return}
  await refreshSession();await render();
  if(bookingChanged)$('[data-booking-id="'+id+'"]',main)?.classList.add('booking-updated');
 }catch(e){toast(e.message)}
});
window.addEventListener('hashchange',()=>{close();void render()});
document.documentElement.dataset.theme=localStorage.getItem('pecan-local-theme')==='light'?'light':'dark';
updateTheme();
refreshSession().then(render).catch(e=>{main.innerHTML=empty(e.message)});
setInterval(()=>{if(user)refreshSession().catch(()=>{})},15000);

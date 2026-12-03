import {createServer} from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {randomBytes,scryptSync,timingSafeEqual,createHash} from 'node:crypto';
import {mkdirSync,readFileSync,writeFileSync,createReadStream,existsSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('.',import.meta.url));
const port=Number(process.env.PORT||8080);
const data=resolve(process.env.PECAN_DATA_DIR||join(root,'data'));
mkdirSync(join(data,'photos'),{recursive:true});
const db=new DatabaseSync(join(data,'pecan.sqlite'));
db.exec(readFileSync(join(root,'schema.sql'),'utf8'));
const get=(q,...p)=>db.prepare(q).get(...p), all=(q,...p)=>db.prepare(q).all(...p), run=(q,...p)=>db.prepare(q).run(...p);
const DAY=86400000;
const now=()=>new Date().toISOString();
const today=()=>now().slice(0,10);
const token=()=>randomBytes(32).toString('hex');
const digest=value=>createHash('sha256').update(value).digest('hex');
const pass=(password,salt)=>scryptSync(password,salt,64);
const fail=(msg,status=400)=>{throw Object.assign(new Error(msg),{status})};
const transaction=fn=>{
 db.exec('BEGIN IMMEDIATE');
 try{const value=fn();db.exec('COMMIT');return value}
 catch(e){db.exec('ROLLBACK');throw e}
};
function userRecord(email,name,password,role){
 const salt=randomBytes(16).toString('hex');
 return Number(run('INSERT INTO users(email,name,salt,password_hash,role) VALUES(?,?,?,?,?)',email,name,salt,pass(password,salt).toString('hex'),role).lastInsertRowid);
}
const presetRoles=['owner','guest','moderator','manager'];
const presetEmail=role=>role+'@pecan.example';
const legacyEmail=role=>role+'@pecan.demo';
const updatedEmail=email=>presetRoles.some(role=>legacyEmail(role)===email)?presetEmail(email.split('@')[0]):email;
const starterAddresses=['ул. Липовая, 12','ул. Сосновая, 8','ул. Кленовая, 14','Лесной переулок, 3','ул. Цветочная, 17','ул. Берёзовая, 21'];
const arrivalInstructions='Заезд с 15:00. Код мини-сейфа: 1234.';
function seed(){
 if(get('SELECT id FROM users LIMIT 1'))return;
 transaction(()=>{
  const owner=userRecord(presetEmail('owner'),'Мария, владелец','PecanOwner123!','owner');
  userRecord(presetEmail('guest'),'Анна, гость','PecanGuest123!','guest');
  userRecord(presetEmail('moderator'),'Модератор','PecanMod123!','moderator');
  userRecord(presetEmail('manager'),'Менеджер','PecanManager123!','manager');
  const items=[
   ['Светлая студия у канала','Санкт-Петербург','Коломна','studio',3900,2,'Wi-Fi|Кухня|Рабочий стол','https://images.trvl-media.com/lodging/101000000/100020000/100017500/100017411/b8840055_z.jpg'],
   ['Квартира с видом на город','Санкт-Петербург','Петроградская сторона','flat',5600,4,'Wi-Fi|Кухня|Стиральная машина','https://photos.zillowstatic.com/fp/896e3a6928d39f375d761c4260d240c4-full.webp'],
   ['Тихая квартира у парка','Казань','Вахитовский район','flat',4200,3,'Wi-Fi|Рабочий стол','https://images.unsplash.com/photo-1600566753086-00f18fb6b3ea?w=640'],
   ['Дом за городом','Санкт-Петербург','Курортный район','house',8900,6,'Wi-Fi|Парковка|Кухня','https://images.unsplash.com/photo-1449844908441-8829872d2607?w=640'],
   ['Студия рядом с метро','Москва','Басманный район','studio',4700,2,'Wi-Fi|Кухня','https://livn.greystar.cn/assets/sildes4-B0rRFhpc.jpg'],
   ['Квартира в центре','Казань','Центр','flat',6500,5,'Wi-Fi|Кухня|Парковка','https://images.unsplash.com/photo-1600607687939-ce8a6c25118c?w=640']
  ];
  items.forEach(([title,city,district,type,price,guests,amenities,photo],i)=>{
   const id=run('INSERT INTO properties(owner_id,title,city,district,type,address,price,guests,amenities,description,rules,instructions,status) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',owner,title,city,district,type,starterAddresses[i],price,guests,amenities,'Уютное жильё для коротких поездок. '+district+'.','Заезд с 15:00, выезд до 12:00. Курение запрещено.',arrivalInstructions,'published').lastInsertRowid;
   run('INSERT INTO photos(property_id,url) VALUES(?,?)',id,photo);
  });
 });
}
function updateStoredCopy(){
 transaction(()=>{
  const oldOwner=get('SELECT id FROM users WHERE email=? AND role=?',legacyEmail('owner'),'owner');
  if(oldOwner){
   starterAddresses.forEach((address,i)=>run('UPDATE properties SET address=? WHERE owner_id=? AND address=?',address,oldOwner.id,'Учебный адрес '+(i+1)));
   run('UPDATE properties SET instructions=? WHERE owner_id=? AND instructions=?',arrivalInstructions,oldOwner.id,'Демо: заезд с 15:00. Код учебного мини-сейфа: 1234.');
  }
  for(const role of presetRoles){
   const email=presetEmail(role);
   run('UPDATE users SET email=? WHERE email=? AND role=? AND NOT EXISTS (SELECT 1 FROM users WHERE email=?)',email,legacyEmail(role),role,email);
  }
  const notificationText=[
   ['Заявка №% подтверждена. Доступна демооплата.','Доступна демооплата.','Можно оплатить бронь.'],
   ['По брони №% прошла демооплата.','прошла демооплата.','прошла оплата.'],
   ['Демооплата принята. Инструкции доступны в брони №%.','Демооплата принята.','Оплата прошла.']
  ];
  for(const [pattern,previous,revised] of notificationText){
   run('UPDATE notifications SET message=replace(message,?,?) WHERE message LIKE ?',previous,revised,pattern);
  }
 });
}
seed();
updateStoredCopy();

const propertySql='SELECT p.*, (SELECT url FROM photos WHERE property_id=p.id ORDER BY id LIMIT 1) AS photo FROM properties p';
const bookingSql='SELECT b.*, p.title,p.city,p.owner_id,p.instructions,p.address,u.name AS guest_name FROM bookings b JOIN properties p ON p.id=b.property_id JOIN users u ON u.id=b.guest_id';
function identity(req){
 const raw=req.headers.cookie?.match(/(?:^|;\s*)pecan=([a-f0-9]{64})(?:;|$)/)?.[1];
 return raw&&get('SELECT u.id,u.name,u.email,u.role FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.hash=? AND s.expires>? AND u.blocked=0',digest(raw),now());
}
function auth(user,...roles){
 if(!user)fail('Сначала войдите в аккаунт.',401);
 if(roles.length&&!roles.includes(user.role))fail('Для этого действия у вашей роли нет доступа.',403);
 return user;
}
function session(res,userId){
 const raw=token();
 run('INSERT INTO sessions(hash,user_id,expires) VALUES(?,?,?)',digest(raw),userId,new Date(Date.now()+7*DAY).toISOString());
 res.setHeader('Set-Cookie','pecan='+raw+'; Path=/; HttpOnly; SameSite=Strict; Max-Age=604800');
}
function clearSession(req,res){
 const raw=req.headers.cookie?.match(/(?:^|;\s*)pecan=([a-f0-9]{64})(?:;|$)/)?.[1];
 if(raw)run('DELETE FROM sessions WHERE hash=?',digest(raw));
 res.setHeader('Set-Cookie','pecan=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0');
}
function notify(id,message){run('INSERT INTO notifications(user_id,message,created_at) VALUES(?,?,?)',id,message,now())}
function log(id,actor,from,to){run('INSERT INTO booking_status_log(booking_id,actor_id,old_status,new_status,created_at) VALUES(?,?,?,?,?)',id,actor,from,to,now())}
function status(b,next,actor,hold=0){
 run('UPDATE bookings SET status=?,retained=? WHERE id=?',next,hold,b.id);
 log(b.id,actor,b.status,next);
}
const asText=(v,max=200)=>String(v??'').trim().slice(0,max);
function number(v,min,max,label){
 const n=Number(v);
 if(v===''||v==null||!Number.isInteger(n)||n<min||n>max)fail(label+' — от '+min+' до '+max+'.');
 return n;
}
function dates(a,b,{future=true,max=30}={}){
 const valid=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x;
 if(!valid(a)||!valid(b)||b<=a||(future&&a<today()))fail('Укажите корректные даты заезда и выезда.');
 const n=(Date.parse(b)-Date.parse(a))/DAY;
 if(n>max)fail('Период не может быть длиннее '+max+' ночей.');
 return n;
}
function available(id,a,b){
 return !get("SELECT 1 FROM bookings WHERE property_id=? AND status IN ('confirmed','paid','completed') AND check_in<? AND check_out>? LIMIT 1",id,b,a)
  &&!get('SELECT 1 FROM availability_blocks WHERE property_id=? AND starts<? AND ends>? LIMIT 1',id,b,a);
}
function getProperty(id){return get(propertySql+' WHERE p.id=?',id)||fail('Объявление не найдено.',404)}
function getBooking(id){return get(bookingSql+' WHERE b.id=?',id)||fail('Заявка не найдена.',404)}
function owned(user,id){
 auth(user,'owner','manager');
 const item=getProperty(id);
 if(item.owner_id!==user.id)fail('Это объявление другого владельца.',403);
 return item;
}
const publicProperty=({instructions,address,...p})=>({...p,address:p.city+(p.district?' · '+p.district:'')});
const viewBooking=(b,user)=>({...b,instructions:(b.guest_id===user.id&&['paid','completed'].includes(b.status))?b.instructions:undefined,address:(b.guest_id===user.id&&['paid','completed'].includes(b.status))||b.owner_id===user.id?b.address:undefined});
function quote(p,a,b,guests){
 const nights=dates(a,b);
 number(guests,1,p.guests,'Количество гостей');
 let subtotal=0;
 const overrides=new Map(all('SELECT day,price FROM nightly_rates WHERE property_id=? AND day>=? AND day<?',p.id,a,b).map(r=>[r.day,r.price]));
 for(let d=Date.parse(a);d<Date.parse(b);d+=DAY)subtotal+=overrides.get(new Date(d).toISOString().slice(0,10))??p.price;
 const discount=Math.floor(subtotal*p.discount/100);
 return {nights,subtotal,fee:p.fee,discount,total:subtotal+p.fee-discount,available:available(p.id,a,b)};
}
function evaluateDraft(body){
 const title=asText(body.title),city=asText(body.city,120),address=asText(body.address,300),description=asText(body.description,3000),rules=asText(body.rules,1500);
 if(!title||!city||!address||!description||!rules)fail('Заполните название, город, адрес, описание и правила.');
 if(!['flat','studio','house'].includes(body.type))fail('Выберите тип жилья.');
 return [title,city,asText(body.district,120),body.type,address,number(body.price,1,1000000,'Цена за ночь'),number(body.guests,1,30,'Количество гостей'),number(body.fee??0,0,100000,'Сборы'),number(body.discount??0,0,90,'Скидка'),asText(body.amenities,500),description,rules,asText(body.instructions,1800)];
}
function listingPhotos(payload){
 if(payload===undefined)return null;
 if(!Array.isArray(payload)||payload.length>5)fail('Можно добавить не более пяти фото.');
 const files=[];
 for(const raw of payload){
  const m=String(raw).match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
  if(!m||m[2].length>1500000)fail('Используйте JPEG, PNG или WebP до 1 МБ после сжатия.');
  const bytes=Buffer.from(m[2],'base64'), type=m[1];
  const valid=type==='jpeg'?bytes[0]===255&&bytes[1]===216:type==='png'?bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')):bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP';
  if(!valid)fail('Не удалось прочитать фото.');
  files.push({bytes,name:token()+'.'+type});
 }
 return files.map(({bytes,name})=>{writeFileSync(join(data,'photos',name),bytes,{flag:'wx'});return '/photos/'+name});
}
function recommendation(p,a,b){
 const nights=dates(a,b);
 const comps=all("SELECT id,title,price,guests,city,district FROM properties WHERE status='published' AND city=? COLLATE NOCASE AND type=? AND id<>? AND ABS(guests-?)<=2 ORDER BY (district=? COLLATE NOCASE) DESC, ABS(guests-?), price LIMIT 8",p.city,p.type,p.id,p.guests,p.district,p.guests);
 if(!comps.length)return {available:false,comparables:[]};
 const adjusted=comps.map(c=>({...c,price:Math.round(quote({...c,fee:0,discount:0},a,b,1).subtotal/nights)}));
 const price=adjusted.map(c=>c.price).sort((a,b)=>a-b),mid=Math.floor(price.length/2);
 const suggested=price.length%2?price[mid]:Math.round((price[mid-1]+price[mid])/2);
 return {available:true,suggested,min:price[0],max:price.at(-1),comparables:adjusted};
}
function housekeep(){
 transaction(()=>{
  const cutoff=new Date(Date.now()-DAY).toISOString();
  for(const b of all("SELECT b.id,p.owner_id,p.title FROM bookings b JOIN properties p ON p.id=b.property_id WHERE b.status='pending' AND b.reminded=0 AND b.created_at<=?",cutoff)){
   notify(b.owner_id,'Напоминание: заявка на «'+b.title+'» ждёт ответа больше суток.');
   run('UPDATE bookings SET reminded=1 WHERE id=?',b.id);
  }
  for(const b of all("SELECT * FROM bookings WHERE status='paid' AND check_out<=?",today()))status(b,'completed',null);
  run('DELETE FROM sessions WHERE expires<=?',now());
 });
}
const ticker=setInterval(housekeep,60000);ticker.unref();housekeep();

const routes=[];
const route=(method,re,fn)=>routes.push({method,re,fn});
route('GET',/^\/api\/session$/,({user})=>({user:user||null,unread:user?get('SELECT COUNT(*) AS n FROM notifications WHERE user_id=? AND seen=0',user.id).n:0}));
route('POST',/^\/api\/register$/,({body,res})=>{
 const email=asText(body.email,254).toLowerCase(),name=asText(body.name,160),password=String(body.password??'');
 if(!name||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||password.length<8||password.length>128)fail('Укажите имя, действительный email и пароль от 8 до 128 символов.');
 if(body.role!=='guest'&&body.role!=='owner')fail('Выберите роль гостя или владельца.');
 if(get('SELECT id FROM users WHERE email=?',email))fail('Аккаунт с таким email уже существует.',409);
 const id=userRecord(email,name,password,body.role);
 session(res,id);
 return {user:{id,email,name,role:body.role}};
});
route('POST',/^\/api\/login$/,({body,res})=>{
 const email=asText(body.email,254).toLowerCase(),password=String(body.password??'');
 const u=get('SELECT * FROM users WHERE email IN (?,?) ORDER BY (email=?) DESC LIMIT 1',email,updatedEmail(email),email);
 if(!u||u.blocked||password.length>128||!timingSafeEqual(pass(password,u.salt),Buffer.from(u.password_hash,'hex')))fail('Неверные данные входа или аккаунт заблокирован.',401);
 session(res,u.id);
 return {user:{id:u.id,name:u.name,email:u.email,role:u.role}};
});
route('POST',/^\/api\/logout$/,({req,res})=>{clearSession(req,res);return {ok:true}});
route('POST',/^\/api\/account\/recovery-code$/,({user})=>{
 auth(user);
 const code=randomBytes(16).toString('hex');
 run('INSERT INTO recovery_codes(user_id,hash) VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET hash=excluded.hash',user.id,digest(code));
 return {code};
});
route('POST',/^\/api\/reset-password$/,({body})=>{
 const email=asText(body.email,254).toLowerCase(),code=String(body.code??'').trim().toLowerCase(),password=String(body.password??'');
 if(!/^[a-f0-9]{32}$/.test(code)||password.length<8||password.length>128)fail('Введите код из 32 символов и новый пароль от 8 до 128 символов.');
 return transaction(()=>{
  const u=get('SELECT u.id,r.hash FROM users u JOIN recovery_codes r ON r.user_id=u.id WHERE u.email IN (?,?) AND u.blocked=0 ORDER BY (u.email=?) DESC LIMIT 1',email,updatedEmail(email),email);
  if(!u||!timingSafeEqual(Buffer.from(u.hash,'hex'),Buffer.from(digest(code),'hex')))fail('Неверные данные для восстановления.',401);
  const salt=randomBytes(16).toString('hex');
  run('UPDATE users SET salt=?,password_hash=? WHERE id=?',salt,pass(password,salt).toString('hex'),u.id);
  run('DELETE FROM recovery_codes WHERE user_id=?',u.id);
  run('DELETE FROM sessions WHERE user_id=?',u.id);
  return {ok:true};
 });
});
route('GET',/^\/api\/properties$/,({query})=>{
 const q=asText(query.get('q')).toLocaleLowerCase(),city=query.get('city'),type=query.get('type'),amenity=query.get('amenity');
 const start=query.get('from'),end=query.get('to');
 if(start||end)dates(start,end);
 const guests=Number(query.get('guests')||0),min=Number(query.get('min')||0),max=Number(query.get('max')||Infinity);
 const rows=all(propertySql+" WHERE p.status='published' ORDER BY p.id DESC").filter(p=>
  (!q||[p.title,p.city,p.district].some(v=>v.toLocaleLowerCase().includes(q)))&&(!city||p.city===city)&&(!type||p.type===type)&&(!amenity||p.amenities.split('|').map(v=>v.trim()).includes(amenity))&&p.guests>=guests&&p.price>=min&&p.price<=max&&(!start||available(p.id,start,end)));
 if(query.get('sort')==='cheap')rows.sort((a,b)=>a.price-b.price);
 if(query.get('sort')==='expensive')rows.sort((a,b)=>b.price-a.price);
 const size=8,pages=Math.max(1,Math.ceil(rows.length/size)),page=Math.min(pages,Math.max(1,Math.trunc(Number(query.get('page'))||1)));
 return {items:rows.slice((page-1)*size,page*size).map(publicProperty),total:rows.length,pages,page,cities:all("SELECT DISTINCT city FROM properties WHERE status='published' ORDER BY city").map(r=>r.city)};
});
route('GET',/^\/api\/properties\/(\d+)$/,({id})=>{
 const p=getProperty(id);if(p.status!=='published')fail('Объявление не опубликовано.',404);
 return {...publicProperty(p),photos:all('SELECT url FROM photos WHERE property_id=? ORDER BY id',id).map(x=>x.url),
  busy:[...all("SELECT check_in AS starts,check_out AS ends FROM bookings WHERE property_id=? AND status IN ('confirmed','paid','completed') AND check_out>?",id,today()),...all('SELECT starts,ends FROM availability_blocks WHERE property_id=? AND ends>?',id,today())],
  reviews:all('SELECT r.rating,r.comment,u.name FROM reviews r JOIN bookings b ON b.id=r.booking_id JOIN users u ON u.id=b.guest_id WHERE b.property_id=? ORDER BY r.id DESC',id)};
});
route('GET',/^\/api\/properties\/(\d+)\/quote$/,({id,query})=>{
 const p=getProperty(id);if(p.status!=='published')fail('Объявление не опубликовано.',404);
 return quote(p,query.get('from'),query.get('to'),query.get('guests'));
});
route('GET',/^\/api\/owner\/properties$/,({user})=>all(propertySql+' WHERE p.owner_id=? ORDER BY p.id DESC',auth(user,'owner','manager').id).map(p=>({
 ...p,
 blocks:all('SELECT id,starts,ends FROM availability_blocks WHERE property_id=? ORDER BY starts',p.id),
 reserved:all("SELECT check_in AS starts,check_out AS ends FROM bookings WHERE property_id=? AND status IN ('confirmed','paid') AND check_out>? ORDER BY check_in",p.id,today())
})));
route('POST',/^\/api\/owner\/properties$/,({user,body})=>{
 auth(user,'owner','manager');
 const values=evaluateDraft(body),photos=listingPhotos(body.photos)||[];
 return transaction(()=>{
  const id=Number(run("INSERT INTO properties(owner_id,title,city,district,type,address,price,guests,fee,discount,amenities,description,rules,instructions,status) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,'pending')",user.id,...values).lastInsertRowid);
  for(const url of photos)run('INSERT INTO photos(property_id,url) VALUES(?,?)',id,url);
  return {id,status:'pending'};
 });
});
route('PUT',/^\/api\/owner\/properties\/(\d+)$/,({user,id,body})=>{
 const p=owned(user,id);
 const values=evaluateDraft(body),photos=listingPhotos(body.photos);
 transaction(()=>{
  run("UPDATE properties SET title=?,city=?,district=?,type=?,address=?,price=?,guests=?,fee=?,discount=?,amenities=?,description=?,rules=?,instructions=?,status='pending' WHERE id=?",...values,p.id);
  if(photos!==null){
   run('DELETE FROM photos WHERE property_id=?',p.id);
   for(const url of photos)run('INSERT INTO photos(property_id,url) VALUES(?,?)',p.id,url);
  }
 });
 return {ok:true,status:'pending'};
});
route('POST',/^\/api\/owner\/properties\/(\d+)\/status$/,({user,id,body})=>{
 const p=owned(user,id);
 if(!['archived','pending'].includes(body.status))fail('Неизвестный статус.');
 if(body.status==='pending'&&p.status==='hidden')fail('Сначала внесите исправления в объявление.');
 run('UPDATE properties SET status=? WHERE id=?',body.status,p.id);
 return {ok:true};
});
route('POST',/^\/api\/owner\/properties\/(\d+)\/block$/,({user,id,body})=>{
 const p=owned(user,id);dates(body.from,body.to,{max:365});
 return transaction(()=>{
  if(!available(p.id,body.from,body.to))fail('Период пересекается с бронью или другим закрытым периодом.',409);
  run('INSERT INTO availability_blocks(property_id,starts,ends) VALUES(?,?,?)',p.id,body.from,body.to);return {ok:true};
 });
});
route('DELETE',/^\/api\/owner\/blocks\/(\d+)$/,({user,id})=>{
 const b=get('SELECT * FROM availability_blocks WHERE id=?',id)||fail('Период не найден.',404);owned(user,b.property_id);
 run('DELETE FROM availability_blocks WHERE id=?',id);return {ok:true};
});
route('GET',/^\/api\/owner\/properties\/(\d+)\/recommendation$/,({user,id,query})=>recommendation(owned(user,id),query.get('from'),query.get('to')));
function setRates(p,from,to,price){
 dates(from,to);number(price,1,1000000,'Цена за ночь');
 for(let d=Date.parse(from);d<Date.parse(to);d+=DAY)run('INSERT INTO nightly_rates(property_id,day,price) VALUES(?,?,?) ON CONFLICT(property_id,day) DO UPDATE SET price=excluded.price',p.id,new Date(d).toISOString().slice(0,10),price);
}
route('POST',/^\/api\/owner\/properties\/(\d+)\/rates$/,({user,id,body})=>{
 const p=owned(user,id);transaction(()=>setRates(p,body.from,body.to,Number(body.price)));return {ok:true};
});
route('POST',/^\/api\/bookings$/,({user,body})=>{
 auth(user,'guest','owner','manager');
 return transaction(()=>{
  const p=getProperty(number(body.propertyId,1,Number.MAX_SAFE_INTEGER,'Объявление'));
  if(p.status!=='published')fail('Объявление не опубликовано.',409);
  if(p.owner_id===user.id)fail('Нельзя забронировать своё жильё.');
  const q=quote(p,body.from,body.to,body.guests);
  if(!q.available)fail('Жильё уже недоступно на выбранные даты.',409);
  if(get("SELECT id FROM bookings WHERE guest_id=? AND property_id=? AND check_in=? AND check_out=? AND status IN ('pending','confirmed','paid')",user.id,p.id,body.from,body.to))fail('На этот период у вас уже есть активная заявка.',409);
  const id=Number(run("INSERT INTO bookings(property_id,guest_id,check_in,check_out,guests,total,status,created_at) VALUES(?,?,?,?,?,?,'pending',?)",p.id,user.id,body.from,body.to,Number(body.guests),q.total,now()).lastInsertRowid);
  log(id,user.id,null,'pending');
  notify(p.owner_id,'Новая заявка №'+id+' на «'+p.title+'».');
  return {id,status:'pending'};
 });
});
route('GET',/^\/api\/bookings$/,({user})=>{
 auth(user);
 return all(bookingSql+' WHERE b.guest_id=? ORDER BY b.id DESC',user.id).map(b=>({...viewBooking(b,user),review:get('SELECT rating,comment FROM reviews WHERE booking_id=?',b.id),events:all('SELECT old_status,new_status,created_at FROM booking_status_log WHERE booking_id=? ORDER BY id',b.id)}));
});
route('GET',/^\/api\/owner\/bookings$/,({user})=>all(bookingSql+' WHERE p.owner_id=? ORDER BY b.id DESC',auth(user,'owner','manager').id).map(b=>viewBooking(b,user)));
route('POST',/^\/api\/bookings\/(\d+)\/decision$/,({user,id,body})=>{
 auth(user,'owner','manager');
 return transaction(()=>{
  const b=getBooking(id);
  if(b.owner_id!==user.id)fail('Это заявка на чужое объявление.',403);
  if(b.status!=='pending')fail('Решение по заявке уже принято.',409);
  if(body.action==='confirm'){
   if(b.check_in<today()||!available(b.property_id,b.check_in,b.check_out))fail('Даты больше недоступны.',409);
   status(b,'confirmed',user.id);notify(b.guest_id,'Заявка №'+b.id+' подтверждена. Можно оплатить бронь.');
  }else if(body.action==='reject'){status(b,'rejected',user.id);notify(b.guest_id,'Владелец отклонил заявку №'+b.id+'.')}
  else fail('Выберите «Подтвердить» или «Отклонить».');
  return {ok:true};
 });
});
route('POST',/^\/api\/bookings\/(\d+)\/pay$/,({user,id,body})=>{
 auth(user);
 return transaction(()=>{
  const b=getBooking(id);
  if(b.guest_id!==user.id)fail('Эта бронь оформлена другим гостем.',403);
  if(b.status!=='confirmed')fail('Бронь должна ожидать оплаты.',409);
  if(!['success','failure'].includes(body.outcome))fail('Укажите результат оплаты.');
  const success=body.outcome==='success';
  run('INSERT INTO payments(booking_id,amount,status,created_at) VALUES(?,?,?,?)',b.id,b.total,success?'paid':'failed',now());
  if(success){
   status(b,'paid',user.id);
   notify(b.owner_id,'По брони №'+b.id+' прошла оплата.');
   notify(b.guest_id,'Оплата прошла. Инструкции доступны в брони №'+b.id+'.');
  }
  return {ok:success,status:success?'paid':'confirmed'};
 });
});
function cancellation(user,id){
 const b=getBooking(id);
 if(b.guest_id!==user.id)fail('Эта бронь оформлена другим гостем.',403);
 if(!['pending','confirmed','paid'].includes(b.status)||b.check_in<today())fail('Эту бронь уже нельзя отменить.',409);
 const days=(Date.parse(b.check_in)-Date.parse(today()))/DAY;
 const retained=b.status==='paid'&&days<7?Math.round(b.total*.2):0;
 return {b,days,retained,refund:b.status==='paid'?b.total-retained:0};
}
route('GET',/^\/api\/bookings\/(\d+)\/cancel$/,({user,id})=>{auth(user);const {b,...quote}=cancellation(user,id);return quote});
route('POST',/^\/api\/bookings\/(\d+)\/cancel$/,({user,id})=>{
 auth(user);
 return transaction(()=>{
  const {b,retained,refund}=cancellation(user,id);
  status(b,'cancelled',user.id,retained);
  if(b.status==='paid')run("UPDATE payments SET status='refunded',refund_amount=? WHERE booking_id=? AND status='paid'",refund,b.id);
  notify(b.owner_id,'Гость отменил заявку №'+b.id+'.');
  return {retained,refund};
 });
});
route('POST',/^\/api\/bookings\/(\d+)\/review$/,({user,id,body})=>{
 auth(user);const b=getBooking(id);
 if(b.guest_id!==user.id||b.status!=='completed')fail('Отзыв доступен гостю после завершения проживания.',403);
 if(get('SELECT id FROM reviews WHERE booking_id=?',id))fail('Отзыв уже опубликован.',409);
 run('INSERT INTO reviews(booking_id,rating,comment) VALUES(?,?,?)',id,number(body.rating,1,5,'Оценка'),asText(body.comment,1800));return {ok:true};
});
route('GET',/^\/api\/notifications$/,({user})=>all('SELECT * FROM notifications WHERE user_id=? ORDER BY id DESC LIMIT 100',auth(user).id));
route('POST',/^\/api\/notifications\/read$/,({user})=>{run('UPDATE notifications SET seen=1 WHERE user_id=?',auth(user).id);return {ok:true}});
route('GET',/^\/api\/moderator$/,({user})=>{
 auth(user,'moderator');
 return {properties:all(propertySql+' ORDER BY CASE p.status WHEN \'pending\' THEN 0 ELSE 1 END,p.id DESC'),users:all('SELECT id,name,email,role,blocked FROM users ORDER BY id')};
});
route('POST',/^\/api\/moderator\/properties\/(\d+)$/,({user,id,body})=>{
 auth(user,'moderator');const p=getProperty(id);
 if(!['published','hidden'].includes(body.status))fail('Неизвестный статус.');
 if(body.status==='published'&&!['pending','hidden'].includes(p.status))fail('Объявление не ожидает модерации.',409);
 run('UPDATE properties SET status=? WHERE id=?',body.status,p.id);
 notify(p.owner_id,'Объявление «'+p.title+'» '+(body.status==='published'?'опубликовано.':'скрыто модератором.'));
 return {ok:true};
});
route('POST',/^\/api\/moderator\/users\/(\d+)$/,({user,id,body})=>{
 auth(user,'moderator');if(id===user.id)fail('Нельзя заблокировать свой аккаунт.');
 transaction(()=>{
  run('UPDATE users SET blocked=? WHERE id=?',body.blocked?1:0,id);
  if(body.blocked)run('DELETE FROM sessions WHERE user_id=?',id);
 });
 return {ok:true};
});
route('POST',/^\/api\/manager\/recommendations$/,({user,body})=>{
 auth(user,'manager');dates(body.from,body.to);
 if(!Array.isArray(body.ids)||!body.ids.length||body.ids.length>100)fail('Выберите от 1 до 100 объектов.');
 return body.ids.map(id=>{const p=owned(user,number(id,1,Number.MAX_SAFE_INTEGER,'Объект'));return {id:p.id,title:p.title,city:p.city,current:p.price,...recommendation(p,body.from,body.to)}});
});
route('POST',/^\/api\/manager\/rates$/,({user,body})=>{
 auth(user,'manager');dates(body.from,body.to);
 if(!Array.isArray(body.rows)||!body.rows.length||body.rows.length>100)fail('Укажите тарифы для 1–100 объектов.');
 return transaction(()=>{
  for(const row of body.rows)setRates(owned(user,number(row.id,1,Number.MAX_SAFE_INTEGER,'Объект')),body.from,body.to,Number(row.price));
  return {saved:body.rows.length};
 });
});
route('POST',/^\/api\/manager\/import$/,({user,body})=>{
 auth(user,'manager');
 if(!Array.isArray(body.rows)||!body.rows.length||body.rows.length>100)fail('Импорт поддерживает от 1 до 100 строк.');
 return transaction(()=>{
  const errors=[];let imported=0;
  body.rows.forEach((row,i)=>{
   try{
    const values=evaluateDraft(row);
    run("INSERT INTO properties(owner_id,title,city,district,type,address,price,guests,fee,discount,amenities,description,rules,instructions,status) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,'pending')",user.id,...values);
    imported++;
   }catch(e){if(!e.status)throw e;errors.push({row:i+2,message:e.message})}
  });
  return {imported,errors};
 });
});

const staticFiles={'/':['index.html','text/html; charset=utf-8'],'/app.js':['app.js','text/javascript; charset=utf-8'],'/style.css':['style.css','text/css; charset=utf-8'],'/Inter.woff2':['Inter.woff2','font/woff2']};
function send(res,status,value){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(value))}
async function readJson(req){
 let size=0;const chunks=[];
 for await(const chunk of req){
  size+=chunk.length;if(size>8*1024*1024)fail('Слишком большой запрос.',413);chunks.push(chunk);
 }
 try{const value=JSON.parse(Buffer.concat(chunks).toString('utf8')||'{}');if(!value||typeof value!=='object'||Array.isArray(value))throw new Error();return value}
 catch{fail('Некорректные данные запроса.')}
}
createServer(async(req,res)=>{
 res.setHeader('X-Content-Type-Options','nosniff');
 res.setHeader('Referrer-Policy','no-referrer');
 res.setHeader('Content-Security-Policy',"default-src 'self'; img-src 'self' https: data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
 try{
  if(!['localhost:'+port,'127.0.0.1:'+port].includes(req.headers.host))fail('Локальный адрес недоступен.',403);
  const url=new URL(req.url,'http://localhost:'+port),pathname=url.pathname;
  if(req.method==='GET'){
   const asset=staticFiles[pathname];
   if(asset){res.setHeader('Content-Type',asset[1]);res.end(readFileSync(join(root,'public',asset[0])));return}
   const photo=pathname.match(/^\/photos\/([a-f0-9]{64}\.(jpeg|png|webp))$/);
   if(photo&&existsSync(join(data,'photos',photo[1]))){res.setHeader('Content-Type','image/'+photo[2]);createReadStream(join(data,'photos',photo[1])).pipe(res);return}
  }
  const route=routes.find(r=>r.method===req.method&&r.re.test(pathname));
  if(!route)fail('Страница не найдена.',404);
  if(req.method!=='GET'){
   if(req.headers.origin&&req.headers.origin!==url.origin&&req.headers.origin!=='http://127.0.0.1:'+port)fail('Недопустимый источник запроса.',403);
   if(req.headers['sec-fetch-site']==='cross-site')fail('Недопустимый источник запроса.',403);
  }
  const body=['POST','PUT'].includes(req.method)?await readJson(req):{};
  const user=identity(req), id=Number(pathname.match(route.re)[1]);
  send(res,200,route.fn({req,res,query:url.searchParams,body,user,id}));
 }catch(e){
  if(!e.status)console.error(e);
  if(!res.headersSent)send(res,e.status||500,{error:e.status?e.message:'Сервер не смог обработать запрос.'});
 }
}).listen(port,'127.0.0.1',()=>console.log('Pekan is ready: http://localhost:'+port));

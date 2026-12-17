
(()=>{
'use strict';

const $=id=>document.getElementById(id);
const MAP=500;
const STORAGE_KEY='star-miners-clean-v2';

const catalog=[
 {id:'scout',name:'Искатель',icon:'🛰️',price:50,power:10,reserve:55,desc:'Стартовый разведчик'},
 {id:'pulse',name:'Импульсный',icon:'🤖',price:180,power:35,reserve:198,desc:'Стабильная мощность'},
 {id:'crystal',name:'Кристальный',icon:'💎',price:450,power:100,reserve:495,desc:'Энергия кристаллов'},
 {id:'nova',name:'Нова',icon:'🚀',price:1000,power:280,reserve:1100,desc:'Усиленный двигатель'},
 {id:'quantum',name:'Квантовый',icon:'👾',price:2500,power:800,reserve:2750,desc:'Передовая технология'}
];

const fresh=()=>({
 balance:0,pool:0,plots:[],miners:[],
 selectedPlot:null,nextTick:Date.now()+60000
});

let state;
try{
 state=JSON.parse(localStorage.getItem(STORAGE_KEY))||fresh();
}catch{
 state=fresh();
}

function normalizeState(data){
 if(!data||typeof data!=='object'||Array.isArray(data))return fresh();

 const result={
  balance:Number(data.balance)||0,
  pool:Number(data.pool)||0,
  plots:Array.isArray(data.plots)?data.plots:[],
  miners:Array.isArray(data.miners)?data.miners:[],
  selectedPlot:data.selectedPlot??null,
  nextTick:Number(data.nextTick)
 };

 result.plots=result.plots.filter(p=>
  p&&Number.isInteger(Number(p.id))&&Number(p.id)>=1&&Number(p.id)<=MAP*MAP
 );

 result.miners=result.miners.filter(m=>m&&typeof m==='object');

 if(!Number.isFinite(result.nextTick)||result.nextTick<Date.now()){
  result.nextTick=Date.now()+60000;
 }

 return result;
}

state=normalizeState(state);

let invTab='storage';
let toastTimer=0,zoom=1,offsetX=0,offsetY=0,drag=null;
let canvas=$('map-canvas');
let ctx=canvas.getContext('2d');
let currentPlayer=null,cloudReady=false,cloudTimer=null;
let cloudSaving=false,cloudSaveAgain=false;
let lastServerSync=0,serverSyncBusy=false;
let globalTotalPower=0;
let globalMap=new Map();

function toast(message){
 const element=$('toast');
 if(!element)return;
 element.textContent=message;
 element.classList.add('show');
 clearTimeout(toastTimer);
 toastTimer=setTimeout(()=>element.classList.remove('show'),2500);
}

const fmt=(n,d=2)=>Number(n||0).toLocaleString('ru-RU',{
 minimumFractionDigits:d,
 maximumFractionDigits:d
});

const owned=id=>state.plots.find(p=>Number(p.id)===Number(id));
const active=()=>state.miners.filter(m=>m.plotId!==null&&m.plotId!==undefined);
const power=()=>active().reduce((s,m)=>s+Number(m.power||0),0);
const slots=p=>Number(p?.level)||1;

function applyGlobalMap(rows){
 globalMap=new Map(
  (Array.isArray(rows)?rows:[]).map(p=>[
   Number(p.id),{
    id:Number(p.id),
    ownerId:p.ownerId,
    level:Number(p.level)||1,
    forSale:Boolean(p.forSale),
    price:p.price===null?null:Number(p.price)
   }
  ])
 );

 if(currentPlayer){
  state.plots=[...globalMap.values()]
   .filter(p=>String(p.ownerId)===String(currentPlayer.id))
   .map(p=>({
    id:p.id,
    level:p.level,
    forSale:p.forSale
   }));
 }
}

function save(){
 try{
  localStorage.setItem(STORAGE_KEY,JSON.stringify(state));
 }catch(e){
  console.error(e);
 }
 scheduleCloudSave();
}

async function cloudRequest(data){
 const tg=window.Telegram?.WebApp;
 if(!tg?.initData)throw new Error('Нет данных Telegram');

 if(typeof SUPABASE_URL==='undefined'||typeof SUPABASE_KEY==='undefined'){
  throw new Error('Не найдены настройки Supabase');
 }

 const response=await fetch(
  SUPABASE_URL.replace(/\/+$/,'')+'/functions/v1/telegram-auth',
  {
   method:'POST',
   headers:{
    'Content-Type':'application/json',
    'apikey':SUPABASE_KEY
   },
   body:JSON.stringify({initData:tg.initData,...data})
  }
 );

 const result=await response.json();

 if(!response.ok||!result.success){
  throw new Error(result.error||'Ошибка сервера');
 }

 return result;
}

async function cloudPurchase(cost,nextState){
 const result=await cloudRequest({
  action:'purchase',
  cost,
  state:nextState
 });

 if(result.state)state=normalizeState(result.state);

 if(result.pool){
  state.pool=Number(result.pool.balance)||0;
  if(result.pool.next_distribution){
   state.nextTick=Date.parse(result.pool.next_distribution);
  }
 }

 localStorage.setItem(STORAGE_KEY,JSON.stringify(state));
 renderAll();
 return result;
}

async function syncServer(force=false){
 if(!cloudReady||serverSyncBusy)return;
 if(!force&&Date.now()-lastServerSync<5000)return;

 serverSyncBusy=true;

 try{
  const result=await cloudRequest({action:'sync'});
  lastServerSync=Date.now();

  if(result.state)state=normalizeState(result.state);
  if(result.map)applyGlobalMap(result.map);

  if(Number.isFinite(Number(result.totalPower))){
   globalTotalPower=Number(result.totalPower);
  }

  if(result.pool){
   state.pool=Number(result.pool.balance)||0;
   if(result.pool.next_distribution){
    state.nextTick=Date.parse(result.pool.next_distribution);
   }
  }

  localStorage.setItem(STORAGE_KEY,JSON.stringify(state));
  renderAll();

 }catch(error){
  console.error('Ошибка синхронизации:',error);
 }finally{
  serverSyncBusy=false;
 }
}

async function cloudSave(){
 if(!cloudReady||!currentPlayer)return;

 if(cloudSaving){
  cloudSaveAgain=true;
  return;
 }

 cloudSaving=true;

 try{
  await cloudRequest({action:'save',state});
 }catch(error){
  console.error('Ошибка сохранения:',error);
 }finally{
  cloudSaving=false;
  if(cloudSaveAgain){
   cloudSaveAgain=false;
   cloudSave();
  }
 }
}

function scheduleCloudSave(){
 if(!cloudReady)return;
 clearTimeout(cloudTimer);
 cloudTimer=setTimeout(()=>cloudSave(),800);
}

async function authenticateTelegram(){
 const tg=window.Telegram?.WebApp;
 if(!tg)return;

 tg.ready();

 if(!tg.initData){
  toast('Не удалось получить данные Telegram');
  return;
 }

 try{
  const auth=await cloudRequest({});
  currentPlayer=auth.player;

  const loaded=await cloudRequest({action:'load'});

  if(loaded.state)state=normalizeState(loaded.state);
  if(loaded.map)applyGlobalMap(loaded.map);

  if(loaded.pool){
   state.pool=Number(loaded.pool.balance)||0;
   if(loaded.pool.next_distribution){
    state.nextTick=Date.parse(loaded.pool.next_distribution);
   }
  }

  localStorage.setItem(STORAGE_KEY,JSON.stringify(state));
  cloudReady=true;

  renderAll();
  await syncServer(true);
  toast('Вход через Telegram выполнен!');

 }catch(error){
  cloudReady=false;
  console.error(error);
  toast('Ошибка входа: '+error.message);
 }
}

async function plotAction(action,extra={}){
 const id=Number(state.selectedPlot);

 if(!Number.isInteger(id)||id<1||id>250000){
  throw new Error('Сначала выбери участок');
 }

 const result=await cloudRequest({
  action,
  plotId:id,
  ...extra
 });

 if(result.state)state=normalizeState(result.state);
 if(result.map)applyGlobalMap(result.map);

 if(result.pool){
  state.pool=Number(result.pool.balance)||0;
  if(result.pool.next_distribution){
   state.nextTick=Date.parse(result.pool.next_distribution);
  }
 }

 lastServerSync=Date.now();
 localStorage.setItem(STORAGE_KEY,JSON.stringify(state));
 renderAll();

 return result;
}

function go(tab){
 document.querySelectorAll('.page').forEach(p=>
  p.classList.toggle('active',p.id==='page-'+tab)
 );

 document.querySelectorAll('.tab').forEach(b=>
  b.classList.toggle('active',b.dataset.tab===tab)
 );

 if(tab==='map'){
  requestAnimationFrame(()=>{
   resize();
   drawMap();
   syncServer(true);
  });
 }

 if(tab==='shop')renderShop();
 if(tab==='inventory')renderInventory();
}

document.querySelectorAll('.tab').forEach(b=>
 b.addEventListener('click',()=>go(b.dataset.tab))
);

document.querySelectorAll('[data-go]').forEach(b=>
 b.addEventListener('click',()=>go(b.dataset.go))
);

function stats(){
 const p=power();
 const dist=state.pool*.0002;
 const share=globalTotalPower>0?p/globalTotalPower*100:0;

 $('balance').textContent=fmt(state.balance,1);
 $('home-balance').textContent=fmt(state.balance,6);
 $('home-pool').textContent=fmt(state.pool,2)+' ⭐';
 $('pool-total').textContent=fmt(state.pool,6)+' ⭐';
 $('home-power').textContent=fmt(p,0)+' MH';
 $('pool-power').textContent=fmt(p,0)+' MH';
 $('home-plots').textContent=state.plots.length;
 $('home-miners').textContent=active().length;
 $('share').textContent=fmt(
  p&&globalTotalPower>0?dist*p/globalTotalPower:0,6
 )+' ⭐';
 $('pool-distribution').textContent=fmt(dist,6)+' ⭐';
 $('pool-your-share').textContent=fmt(share,2)+'%';
 $('storage-count').textContent=state.miners.filter(m=>m.plotId==null).length;
 $('active-count').textContent=active().length;
}

function resize(){
 const r=canvas.getBoundingClientRect();
 const dpr=Math.max(1,window.devicePixelRatio||1);
 canvas.width=Math.round(r.width*dpr);
 canvas.height=Math.round(r.height*dpr);
 ctx.setTransform(dpr,0,0,dpr,0,0);
 drawMap();
}

function cellSize(){return 8*zoom;}

function drawMap(){
 if(!ctx)return;

 const w=canvas.clientWidth,h=canvas.clientHeight;
 if(!w||!h)return;

 ctx.clearRect(0,0,w,h);
 ctx.fillStyle='#080f20';
 ctx.fillRect(0,0,w,h);

 const s=cellSize();
 const cols=Math.ceil(w/s)+2;
 const rows=Math.ceil(h/s)+2;
 const startX=Math.floor(-offsetX/s);
 const startY=Math.floor(-offsetY/s);

 for(let ry=0;ry<rows;ry++){
  const y=startY+ry;
  if(y<0||y>=MAP)continue;

  for(let rx=0;rx<cols;rx++){
   const x=startX+rx;
   if(x<0||x>=MAP)continue;

   const px=offsetX+x*s;
   const py=offsetY+y*s;
   const id=y*MAP+x+1;
   const p=globalMap.get(id);

   if(!p)ctx.fillStyle='#080808';
   else if(p.forSale)ctx.fillStyle='#187b50';
   else if(String(p.ownerId)===String(currentPlayer?.id)){
    ctx.fillStyle='#176a9b';
   }else ctx.fillStyle='#b83232';

   ctx.fillRect(px+.5,py+.5,Math.max(1,s-1),Math.max(1,s-1));

   if(Number(state.selectedPlot)===id){
    ctx.strokeStyle='#fff';
    ctx.lineWidth=2;
    ctx.strokeRect(px+1,py+1,s-2,s-2);
   }
  }
 }
}

function centerMap(){
 const w=canvas.clientWidth,h=canvas.clientHeight;
 zoom=1;
 offsetX=(w-MAP*cellSize())/2;
 offsetY=(h-MAP*cellSize())/2;
 drawMap();
}

function point(e){
 const r=canvas.getBoundingClientRect();
 return{x:e.clientX-r.left,y:e.clientY-r.top};
}

canvas.addEventListener('pointerdown',e=>{
 drag={...point(e),ox:offsetX,oy:offsetY,moved:false};
 canvas.setPointerCapture(e.pointerId);
 canvas.classList.add('dragging');
});

canvas.addEventListener('pointermove',e=>{
 if(!drag)return;
 const q=point(e);
 const dx=q.x-drag.x,dy=q.y-drag.y;

 if(Math.abs(dx)+Math.abs(dy)>4)drag.moved=true;

 if(drag.moved){
  offsetX=drag.ox+dx;
  offsetY=drag.oy+dy;
  drawMap();
 }
});

canvas.addEventListener('pointerup',e=>{
 if(!drag)return;
 const q=point(e);

 if(!drag.moved){
  const s=cellSize();
  const x=Math.floor((q.x-offsetX)/s);
  const y=Math.floor((q.y-offsetY)/s);

  if(x>=0&&x<MAP&&y>=0&&y<MAP){
   state.selectedPlot=y*MAP+x+1;
   renderPlotInfo();
   drawMap();
  }
 }

 drag=null;
 canvas.classList.remove('dragging');
});

canvas.addEventListener('pointercancel',()=>{
 drag=null;
 canvas.classList.remove('dragging');
});

canvas.addEventListener('wheel',e=>{
 e.preventDefault();
 const q=point(e);
 const old=cellSize();
 const factor=e.deltaY<0?1.18:1/1.18;
 const newZoom=Math.max(.35,Math.min(7,zoom*factor));
 const ns=8*newZoom;

 offsetX=q.x-(q.x-offsetX)*ns/old;
 offsetY=q.y-(q.y-offsetY)*ns/old;
 zoom=newZoom;
 drawMap();
},{passive:false});

$('zoom-in').onclick=()=>{
 zoom=Math.min(7,zoom*1.25);
 drawMap();
};

$('zoom-out').onclick=()=>{
 zoom=Math.max(.35,zoom/1.25);
 drawMap();
};

$('map-center').onclick=centerMap;

// Кнопка покупки чужого участка создаётся автоматически
function ensureMarketButton(){
 if($('buy-listed-plot'))return;

 const buy=$('buy-plot');
 if(!buy)return;

 const button=document.createElement('button');
 button.id='buy-listed-plot';
 button.className=buy.className||'primary';
 button.hidden=true;
 button.textContent='Купить участок';

 buy.insertAdjacentElement('afterend',button);

 button.onclick=async()=>{
  const id=Number(state.selectedPlot);
  const plot=globalMap.get(id);

  if(!plot||!plot.forSale){
   return toast('Участок больше не продаётся');
  }

  if(String(plot.ownerId)===String(currentPlayer?.id)){
   return toast('Нельзя купить собственный участок');
  }

  if(state.balance<plot.price){
   return toast('Недостаточно ⭐');
  }

  if(!confirm(
   `Купить участок #${id} за ${fmt(plot.price,2)} ⭐?`
  ))return;

  button.disabled=true;

  try{
   await plotAction('plot_buy_listed');
   toast('Участок успешно куплен!');
  }catch(error){
   toast(error.message||'Ошибка покупки');
   await syncServer(true);
  }finally{
   button.disabled=false;
  }
 };
}

function renderPlotInfo(){
 ensureMarketButton();

 const id=Number(state.selectedPlot);
 const globalPlot=id?globalMap.get(id):null;
 const p=id?owned(id):null;

 const isFree=!globalPlot;
 const isMine=!!globalPlot&&
  String(globalPlot.ownerId)===String(currentPlayer?.id);
 const isForSale=!!globalPlot&&globalPlot.forSale;

 $('plot-title').textContent=id?'Участок #'+id:'Участок не выбран';

 if(isFree){
  $('plot-status').textContent='Свободный участок';
 }else if(isMine){
  $('plot-status').textContent=isForSale
   ?'Твой участок · продаётся за '+fmt(globalPlot.price,2)+' ⭐'
   :'Твой участок · уровень '+globalPlot.level;
 }else{
  $('plot-status').textContent=isForSale
   ?'Продаётся за '+fmt(globalPlot.price,2)+' ⭐'
   :'Занят другим игроком';
 }

 $('plot-level').textContent=globalPlot?globalPlot.level:'—';

 const count=p?state.miners.filter(m=>Number(m.plotId)===id).length:0;
 $('plot-slots').textContent=isMine?
  `${count} / ${slots(p||globalPlot)}`:'—';

 $('buy-plot').hidden=!isFree;
 $('buy-plot').disabled=!isFree||state.balance<1;

 $('upgrade-plot').hidden=!isMine||!globalPlot||globalPlot.level>=20||globalPlot.forSale;
 $('upgrade-plot').textContent=globalPlot&&isMine&&globalPlot.level<20
  ?'Улучшить за '+Math.pow(2,globalPlot.level)+' ⭐'
  :'Улучшить';

 $('list-plot').hidden=!isMine;
 $('list-plot').textContent=isForSale
  ?'Изменить цену / снять с продажи'
  :'Выставить на продажу';

 const buyButton=$('buy-listed-plot');
 if(buyButton){
  buyButton.hidden=isMine||!isForSale;
  buyButton.disabled=isMine||!isForSale;
  buyButton.textContent=isForSale
   ?'Купить за '+fmt(globalPlot.price,2)+' ⭐'
   :'Купить участок';
 }

 $('plot-hint').textContent=isFree
  ?'Свободный участок стоит 1 ⭐.'
  :isMine
   ?'Это твой участок.'
   :isForSale
    ?'Участок выставлен на продажу.'
    :'Этот участок принадлежит другому игроку.';
}

// Первичная покупка свободного участка
$('buy-plot').onclick=async()=>{
 const id=Number(state.selectedPlot);

 if(!id||globalMap.has(id))return;
 if(state.balance<1)return toast('Недостаточно ⭐');

 $('buy-plot').disabled=true;

 try{
  await plotAction('plot_buy');
  toast('Участок куплен!');
 }catch(error){
  toast(error.message||'Не удалось купить участок');
  await syncServer(true);
 }
};

// Выставление, изменение цены или снятие с продажи
$('list-plot').onclick=async()=>{
 const id=Number(state.selectedPlot);
 const plot=globalMap.get(id);

 if(!plot||String(plot.ownerId)!==String(currentPlayer?.id)){
  return toast('Это не твой участок');
 }

 if(plot.forSale){
  const remove=confirm(
   'Снять участок с продажи?\n\nНажми «Отмена», чтобы изменить цену.'
  );

  if(remove){
   try{
    await plotAction('plot_cancel');
    toast('Участок снят с продажи');
   }catch(error){
    toast(error.message||'Не удалось снять участок');
   }
   return;
  }
 }

 const entered=prompt(
  'Укажи цену участка в ⭐:',
  plot.forSale?String(plot.price):'10'
 );

 if(entered===null)return;

 const price=Number(entered.replace(',','.').trim());

 if(!Number.isFinite(price)||price<=0||price>1000000000){
  return toast('Введи корректную цену');
 }

 try{
  await plotAction('plot_list',{price});
  toast('Участок выставлен за '+fmt(price,2)+' ⭐');
 }catch(error){
  toast(error.message||'Не удалось выставить участок');
 }
};

// Улучшение участка
$('upgrade-plot').onclick=async()=>{
 const id=Number(state.selectedPlot);
 const plot=globalMap.get(id);

 if(!plot||String(plot.ownerId)!==String(currentPlayer?.id)){
  return toast('Это не твой участок');
 }

 if(plot.forSale){
  return toast('Сначала сними участок с продажи');
 }

 if(plot.level>=20){
  return toast('Достигнут максимальный уровень');
 }

 const cost=Math.pow(2,plot.level);

 if(state.balance<cost){
  return toast('Недостаточно ⭐');
 }

 if(!confirm(
  `Улучшить участок до ${plot.level+1} уровня за ${cost} ⭐?`
 ))return;

 const button=$('upgrade-plot');
 button.disabled=true;

 try{
  await plotAction('plot_upgrade');
  toast('Участок улучшен!');
 }catch(error){
  toast(error.message||'Ошибка улучшения');
  await syncServer(true);
 }finally{
  button.disabled=false;
 }
};

function renderShop(){
 $('shop-list').innerHTML='';

 catalog.forEach(m=>{
  const c=document.createElement('article');
  c.className='miner-card';

  c.innerHTML=`
   <div class="miner-icon">${m.icon}</div>
   <h3>${m.name}</h3>
   <p>${m.desc}</p>
   <div class="miner-data"><span>Мощность</span><b>${m.power} MH</b></div>
   <div class="miner-data"><span>Запас добычи</span><b>${m.reserve} ⭐</b></div>
   <div class="miner-data"><span>Цена</span><b>${m.price} ⭐</b></div>
   <button class="primary">Купить майнера</button>`;

  c.querySelector('button').onclick=async()=>{
   if(state.balance<m.price)return toast('Недостаточно ⭐');

   const next=JSON.parse(JSON.stringify(state));

   next.miners.push({
    uid:Date.now()+Math.random(),
    type:m.id,
    name:m.name,
    icon:m.icon,
    price:m.price,
    power:m.power,
    reserve:m.reserve,
    plotId:null
   });

   try{
    await cloudPurchase(m.price,next);
    toast('Майнер добавлен в хранилище!');
   }catch(error){
    toast(error.message||'Не удалось купить майнера');
   }
  };

  $('shop-list').appendChild(c);
 });
}

function renderInventory(){
 document.querySelectorAll('[data-inv]').forEach(b=>
  b.classList.toggle('active',b.dataset.inv===invTab)
 );

 const list=$('inventory-list');
 list.innerHTML='';

 const items=state.miners.filter(m=>
  invTab==='storage'?m.plotId==null:m.plotId!=null
 );

 if(!items.length){
  list.innerHTML=
   '<div class="panel"><p class="muted">Здесь пока пусто. Купи майнера в магазине.</p></div>';
  return;
 }

 items.forEach(m=>{
  const c=document.createElement('article');
  c.className='miner-card';

  c.innerHTML=`
   <div class="miner-icon">${m.icon}</div>
   <h3>${m.name}</h3>
   <p>${m.plotId==null?'В хранилище':'Участок #'+m.plotId}</p>
   <div class="miner-data"><span>Мощность</span><b>${m.power} MH</b></div>
   <div class="miner-data"><span>Остаток</span><b>${fmt(m.reserve,2)} ⭐</b></div>
   <button class="${m.plotId==null?'primary':'secondary'}">
    ${m.plotId==null?'Установить':'Вернуть в хранилище'}
   </button>`;

  c.querySelector('button').onclick=()=>{
   if(m.plotId==null){
    const choices=state.plots.filter(p=>
     !p.forSale&&
     state.miners.filter(x=>Number(x.plotId)===Number(p.id)).length<slots(p)
    );

    if(!choices.length)return toast('Нет участка со свободным местом');

    const raw=prompt(
     'Введи номер участка:\n'+choices.map(p=>'#'+p.id).join('\n'),
     String(choices[0].id)
    );

    if(raw===null)return;

    const id=Number(raw.replace('#','').trim());
    const p=choices.find(x=>Number(x.id)===id);

    if(!p)return toast('Неверный номер участка');

    m.plotId=id;
    toast('Майнер установлен!');
   }else{
    m.plotId=null;
    toast('Майнер возвращён в хранилище');
   }

   save();
   renderAll();
  };

  list.appendChild(c);
 });
}

document.querySelectorAll('[data-inv]').forEach(b=>{
 b.onclick=()=>{
  invTab=b.dataset.inv;
  renderInventory();
 };
});

function tick(){
 syncServer();

 const left=Math.max(0,state.nextTick-Date.now());

 $('countdown').textContent=
  String(Math.floor(left/60000)).padStart(2,'0')+':'+
  String(Math.floor(left%60000/1000)).padStart(2,'0');
}

function renderAll(){
 stats();
 renderPlotInfo();
 drawMap();
 renderShop();
 renderInventory();
}

window.addEventListener('resize',resize);

renderAll();

requestAnimationFrame(()=>{
 resize();
 centerMap();
});

tick();
setInterval(tick,1000);

authenticateTelegram();

})();

(()=>{'use strict';
const $=id=>document.getElementById(id), MAP=500, catalog=[
{id:'scout',name:'Искатель',icon:'🛰️',price:50,power:10,reserve:55,desc:'Стартовый разведчик'},
{id:'pulse',name:'Импульсный',icon:'🤖',price:180,power:35,reserve:198,desc:'Стабильная мощность'},
{id:'crystal',name:'Кристальный',icon:'💎',price:450,power:100,reserve:495,desc:'Энергия кристаллов'},
{id:'nova',name:'Нова',icon:'🚀',price:1000,power:280,reserve:1100,desc:'Усиленный двигатель'},
{id:'quantum',name:'Квантовый',icon:'👾',price:2500,power:800,reserve:2750,desc:'Передовая технология'}];

const interval=()=>((1+Math.floor(Math.random()*10))*60000);
const fresh=()=>({balance:0,pool:0,plots:[],miners:[],selectedPlot:null,nextTick:Date.now()+interval()});
let state;

try{
 state=JSON.parse(localStorage.getItem('star-miners-clean-v2'))||fresh();
}catch{
 state=fresh();
}

if(!state||!Array.isArray(state.plots)||!Array.isArray(state.miners))state=fresh();

state.balance=Number(state.balance)||0;
state.pool=Number(state.pool)||0;
state.plots=state.plots.filter(p=>p&&Number.isInteger(p.id)&&p.id>=1&&p.id<=MAP*MAP);
state.miners=state.miners.filter(m=>m&&typeof m==='object');
state.selectedPlot=state.plots.some(p=>p.id===state.selectedPlot)?state.selectedPlot:null;

if(!Number.isFinite(state.nextTick)||state.nextTick<Date.now())state.nextTick=Date.now()+interval();

let invTab='storage',toastTimer=0,zoom=1,offsetX=0,offsetY=0,drag=null;
let canvas=$('map-canvas'),ctx=canvas.getContext('2d');
let currentPlayer=null;

const save=()=>{
 try{localStorage.setItem('star-miners-clean-v2',JSON.stringify(state))}
 catch(e){console.error('Ошибка сохранения:',e)}
};

const fmt=(n,d=2)=>Number(n||0).toLocaleString('ru-RU',{minimumFractionDigits:d,maximumFractionDigits:d});
const owned=id=>state.plots.find(p=>p.id===id);
const active=()=>state.miners.filter(m=>m.plotId!==null&&m.plotId!==undefined);
const power=()=>active().reduce((s,m)=>s+Number(m.power||0),0);
const slots=p=>p.level||1;

function toast(s){
 let t=$('toast');
 t.textContent=s;
 t.classList.add('show');
 clearTimeout(toastTimer);
 toastTimer=setTimeout(()=>t.classList.remove('show'),2200);
}

/* АВТОРИЗАЦИЯ TELEGRAM */
async function authenticateTelegram(){
 const tg=window.Telegram&&window.Telegram.WebApp;

 // При запуске через обычный браузер игра продолжает работать локально.
 if(!tg)return;

 tg.ready();

 if(!tg.initData){
  toast('Не удалось получить данные Telegram');
  return;
 }

 try{
  if(typeof SUPABASE_URL==='undefined'||typeof SUPABASE_KEY==='undefined'){
   throw new Error('Не найдены настройки Supabase');
  }

  const response=await fetch(SUPABASE_URL+'/functions/v1/telegram-auth',{
   method:'POST',
   headers:{
    'Content-Type':'application/json',
    'apikey':SUPABASE_KEY
   },
   body:JSON.stringify({initData:tg.initData})
  });

  const result=await response.json();

  if(!response.ok||!result.success){
   throw new Error(result.error||'Ошибка авторизации');
  }

  currentPlayer=result.player;

  console.log('STAR MINERS: игрок авторизован',currentPlayer);
  toast('Вход через Telegram выполнен!');

 }catch(error){
  console.error('Ошибка авторизации Telegram:',error);
  toast('Ошибка входа: '+(error.message||'неизвестная ошибка'));
 }
}

function go(tab){
 document.querySelectorAll('.page').forEach(p=>p.classList.toggle('active',p.id==='page-'+tab));
 document.querySelectorAll('.tab').forEach(b=>b.classList.toggle('active',b.dataset.tab===tab));
 if(tab==='map')requestAnimationFrame(()=>{resize();centerMap()});
 if(tab==='shop')renderShop();
 if(tab==='inventory')renderInventory();
}

document.querySelectorAll('.tab').forEach(b=>b.addEventListener('click',()=>go(b.dataset.tab)));
document.querySelectorAll('[data-go]').forEach(b=>b.addEventListener('click',()=>go(b.dataset.go)));

function stats(){
 let p=power(),dist=state.pool*.0002;
 $('balance').textContent=fmt(state.balance,1);
 $('home-balance').textContent=fmt(state.balance,6);
 $('home-pool').textContent=fmt(state.pool,2)+' ⭐';
 $('pool-total').textContent=fmt(state.pool,6)+' ⭐';
 $('home-power').textContent=fmt(p,0)+' MH';
 $('pool-power').textContent=fmt(p,0)+' MH';
 $('home-plots').textContent=state.plots.length;
 $('home-miners').textContent=active().length;
 $('share').textContent=fmt(p?dist:0,6)+' ⭐';
 $('pool-distribution').textContent=fmt(dist,6)+' ⭐';
 $('pool-your-share').textContent=p?'100,00%':'0,00%';
 $('storage-count').textContent=state.miners.filter(m=>m.plotId==null).length;
 $('active-count').textContent=active().length;
}

function resize(){
 let r=canvas.getBoundingClientRect(),dpr=Math.max(1,window.devicePixelRatio||1);
 canvas.width=Math.round(r.width*dpr);
 canvas.height=Math.round(r.height*dpr);
 ctx.setTransform(dpr,0,0,dpr,0,0);
 drawMap();
}

function cellSize(){return 8*zoom}

function drawMap(){
 if(!ctx)return;
 let w=canvas.clientWidth,h=canvas.clientHeight;
 if(!w||!h)return;
 ctx.clearRect(0,0,w,h);
 ctx.fillStyle='#080f20';
 ctx.fillRect(0,0,w,h);

 let s=cellSize(),cols=Math.ceil(w/s)+2,rows=Math.ceil(h/s)+2;
 let startX=Math.floor(-offsetX/s),startY=Math.floor(-offsetY/s);

 ctx.strokeStyle='#1b2942';
 ctx.lineWidth=.7;

 for(let ry=0;ry<rows;ry++){
  let y=startY+ry;
  if(y<0||y>=MAP)continue;

  for(let rx=0;rx<cols;rx++){
   let x=startX+rx;
   if(x<0||x>=MAP)continue;

   let px=offsetX+x*s,py=offsetY+y*s,id=y*MAP+x+1,p=owned(id);

   ctx.fillStyle=p?(p.forSale?'#187b50':'#176a9b'):'#26344c';
   ctx.fillRect(px+.5,py+.5,Math.max(1,s-1),Math.max(1,s-1));

   if(state.selectedPlot===id){
    ctx.strokeStyle='#fff';
    ctx.lineWidth=2;
    ctx.strokeRect(px+1,py+1,s-2,s-2);
   }
  }
 }

 if(s>=22){
  ctx.fillStyle='#9aabc7';
  ctx.font='10px Manrope';
  ctx.fillText('500 × 500',12,18);
 }
}

function centerMap(){
 let w=canvas.clientWidth,h=canvas.clientHeight;
 zoom=1;
 offsetX=(w-MAP*cellSize())/2;
 offsetY=(h-MAP*cellSize())/2;
 drawMap();
}

function point(e){
 let r=canvas.getBoundingClientRect();
 return{x:e.clientX-r.left,y:e.clientY-r.top};
}

canvas.addEventListener('pointerdown',e=>{
 drag={...point(e),ox:offsetX,oy:offsetY,moved:false};
 canvas.setPointerCapture(e.pointerId);
 canvas.classList.add('dragging');
});

canvas.addEventListener('pointermove',e=>{
 if(!drag)return;
 let q=point(e),dx=q.x-drag.x,dy=q.y-drag.y;
 if(Math.abs(dx)+Math.abs(dy)>4)drag.moved=true;
 if(drag.moved){
  offsetX=drag.ox+dx;
  offsetY=drag.oy+dy;
  drawMap();
 }
});

canvas.addEventListener('pointerup',e=>{
 if(!drag)return;
 let q=point(e);

 if(!drag.moved){
  let s=cellSize(),x=Math.floor((q.x-offsetX)/s),y=Math.floor((q.y-offsetY)/s);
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
 let q=point(e),old=cellSize(),factor=e.deltaY<0?1.18:1/1.18;
 let newZoom=Math.max(.35,Math.min(7,zoom*factor)),ns=8*newZoom;
 offsetX=q.x-(q.x-offsetX)*ns/old;
 offsetY=q.y-(q.y-offsetY)*ns/old;
 zoom=newZoom;
 drawMap();
},{passive:false});

$('zoom-in').onclick=()=>{zoom=Math.min(7,zoom*1.25);drawMap()};
$('zoom-out').onclick=()=>{zoom=Math.max(.35,zoom/1.25);drawMap()};
$('map-center').onclick=centerMap;

function renderPlotInfo(){
 let id=state.selectedPlot,p=id?owned(id):null;

 $('plot-title').textContent=id?'Участок #'+id:'Участок не выбран';
 $('plot-status').textContent=p?(p.forSale?'Твой участок · выставлен на продажу':'Твой участок')+' · уровень '+p.level:'Свободный участок';
 $('plot-level').textContent=p?p.level:'—';

 let count=p?state.miners.filter(m=>m.plotId===id).length:0;
 $('plot-slots').textContent=p?`${count} / ${slots(p)}`:'—';

 $('buy-plot').hidden=!!p;
 $('buy-plot').disabled=!!p||state.balance<1;
 $('upgrade-plot').hidden=!p||p.level>=20;
 $('list-plot').hidden=!p;

 $('upgrade-plot').textContent=p?`Улучшить · ${fmt(Math.pow(2,p.level),0)} ⭐`:'Улучшить';
 $('list-plot').textContent=p?.forSale?'Снять с продажи':'Выставить на продажу';

 $('plot-hint').textContent=p?'При выставлении участка на продажу установленные майнеры вернутся в хранилище.':'Свободный участок стоит 1 ⭐. Для покупки нужен игровой баланс.';
}

$('buy-plot').onclick=()=>{
 let id=state.selectedPlot;
 if(!id||owned(id))return;
 if(state.balance<1)return toast('Недостаточно ⭐');

 state.balance-=1;
 state.pool+=.99;
 state.plots.push({id,level:1,forSale:false});

 save();
 renderAll();
 toast('Участок куплен!');
};

$('upgrade-plot').onclick=()=>{
 let p=owned(state.selectedPlot);
 if(!p||p.level>=20)return;

 let cost=Math.pow(2,p.level);
 if(state.balance<cost)return toast('Недостаточно ⭐');

 state.balance-=cost;
 state.pool+=cost*.99;
 p.level++;

 save();
 renderAll();
 toast('Уровень повышен!');
};

$('list-plot').onclick=()=>{
 let p=owned(state.selectedPlot);
 if(!p)return;

 if(!p.forSale){
  p.forSale=true;
  state.miners.forEach(m=>{if(m.plotId===p.id)m.plotId=null});
  toast('Участок отмечен как выставленный на продажу.');
 }else{
  p.forSale=false;
  toast('Участок снят с продажи.');
 }

 save();
 renderAll();
};

function renderShop(){
 $('shop-list').innerHTML='';

 catalog.forEach(m=>{
  let c=document.createElement('article');
  c.className='miner-card';

  c.innerHTML=`
   <div class="miner-icon">${m.icon}</div>
   <h3>${m.name}</h3>
   <p>${m.desc}</p>
   <div class="miner-data"><span>Мощность</span><b>${m.power} MH</b></div>
   <div class="miner-data"><span>Запас добычи</span><b>${m.reserve} ⭐</b></div>
   <div class="miner-data"><span>Цена</span><b>${m.price} ⭐</b></div>
   <button class="primary">Купить майнера</button>`;

  c.querySelector('button').onclick=()=>{
   if(state.balance<m.price)return toast('Недостаточно ⭐');

   state.balance-=m.price;
   state.pool+=m.price*.99;

   state.miners.push({
    uid:Date.now()+Math.random(),
    type:m.id,
    name:m.name,
    icon:m.icon,
    price:m.price,
    power:m.power,
    reserve:m.reserve,
    plotId:null
   });

   save();
   renderAll();
   toast('Майнер добавлен в хранилище!');
  };

  $('shop-list').appendChild(c);
 });
}

function renderInventory(){
 document.querySelectorAll('[data-inv]').forEach(b=>b.classList.toggle('active',b.dataset.inv===invTab));

 let list=$('inventory-list');
 list.innerHTML='';

 let items=state.miners.filter(m=>invTab==='storage'?m.plotId==null:m.plotId!=null);

 if(!items.length){
  list.innerHTML='<div class="panel"><p class="muted">Здесь пока пусто. Купи майнера в магазине.</p></div>';
  return;
 }

 items.forEach(m=>{
  let c=document.createElement('article');
  c.className='miner-card';

  c.innerHTML=`
   <div class="miner-icon">${m.icon}</div>
   <h3>${m.name}</h3>
   <p>${m.plotId==null?'В хранилище':'Участок #'+m.plotId}</p>
   <div class="miner-data"><span>Мощность</span><b>${m.power} MH</b></div>
   <div class="miner-data"><span>Остаток</span><b>${fmt(m.reserve,2)} ⭐</b></div>
   <button class="${m.plotId==null?'primary':'secondary'}">${m.plotId==null?'Установить':'Вернуть в хранилище'}</button>`;

  c.querySelector('button').onclick=()=>{
   if(m.plotId==null){
    let choices=state.plots.filter(p=>!p.forSale&&state.miners.filter(x=>x.plotId===p.id).length<slots(p));

    if(!choices.length)return toast('Нет своего участка со свободным местом. Купи участок или улучши его.');

    let promptText='Куда установить майнера? Введи номер своего участка:\n'+
     choices.map(p=>`#${p.id} (свободно ${slots(p)-state.miners.filter(x=>x.plotId===p.id).length} мест)`).join('\n');

    let raw=window.prompt(promptText,String(choices[0].id));
    if(raw===null)return;

    let id=Number(raw.replace('#','').trim()),p=choices.find(x=>x.id===id);
    if(!p)return toast('Укажи номер своего участка из списка.');

    m.plotId=id;
    toast('Майнер установлен!');
   }else{
    m.plotId=null;
    toast('Майнер возвращён в хранилище.');
   }

   save();
   renderAll();
  };

  list.appendChild(c);
 });
}

document.querySelectorAll('[data-inv]').forEach(b=>b.onclick=()=>{
 invTab=b.dataset.inv;
 renderInventory();
});

function tick(){
 let now=Date.now();

 if(now>=state.nextTick){
  let p=power(),amount=state.pool*.0002,share=p?amount:0;

  state.pool=Math.max(0,state.pool-amount);
  state.balance+=share;

  active().forEach(m=>{
   m.reserve=Math.max(0,m.reserve-share*(m.power/(p||1)));
  });

  state.miners=state.miners.filter(m=>m.reserve>0);
  state.nextTick=now+interval();

  save();
  renderAll();

  if(share)toast('Распределено: +'+fmt(share,6)+' ⭐');
 }

 let left=Math.max(0,state.nextTick-Date.now());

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
requestAnimationFrame(()=>{resize();centerMap()});
tick();
setInterval(tick,1000);

// Вход в Telegram после запуска интерфейса
authenticateTelegram();

})();

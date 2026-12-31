/* Metas locales: días civiles, recompensas idempotentes y tiempo activo. */
window.StrataGoals=(()=>{
  const ui=()=>StrataV8.ui, ranks=[['Bronce',0],['Plata',1000],['Oro',3000],['Diamante',7000],['Erudito',14000]];
  const highs=new Map();let debounce,lastTick=performance.now(),lastInteraction=performance.now(),started=false;
  const dateKey=(d=new Date())=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  const previous=(d,n=1)=>{const copy=new Date(d);copy.setDate(copy.getDate()-n);return copy;};
  const tiers=[{id:'casual',name:'Casual',words:250,minutes:15,xp:100,bonus:'Base'},{id:'regular',name:'Regular',words:500,minutes:30,xp:250,bonus:'1.5× bono'},{id:'serio',name:'Serio',words:1000,minutes:45,xp:600,bonus:'2× bono'},{id:'obsesivo',name:'Obsesivo / Pro',words:2000,minutes:90,xp:1500,bonus:'3× bono'}];
  let lastSavedAt=0;
  function config(){
    const c=state.config.dashboard ||= {};
    c.activity ||= {};
    c.goal_type ||= 'words';
    if(c.goal_level==='custom'&&Number(c.custom_goal_words)>=50){
      const cw=Math.max(50,Math.min(20000,Math.round(Number(c.custom_goal_words))));
      c.custom_goal_words=cw;
      c.goal=cw;
      c.goal_minutes=Math.max(5,Math.min(180,Math.round(Number(c.custom_goal_minutes||c.goal_minutes||15))));
    }else{
      c.goal_level ||= 'casual';
      const tier=tiers.find(t=>t.id===c.goal_level)||tiers[0];
      c.goal_level=tier.id;
      c.goal=tier.words;
      c.goal_minutes=tier.minutes;
    }
    if(!c.official_goals){const day=c.activity[dateKey()];if(day){const legacySmall=(day.goal_type==='minutes'?(day.goal_target||0)<5:(day.goal_target||0)<50);if(legacySmall){day.goal_type=c.goal_type;day.goal_target=c.goal_type==='minutes'?c.goal_minutes:c.goal;day.level=c.goal_level;day.completed=c.goal_type==='minutes'?(day.seconds||0)>=c.goal_minutes*60:(day.words||0)>=c.goal;day.xp=day.completed?100:0;day.celebrated=!!day.completed;}}c.official_goals=1;}
    c.gamification ||= {freezes:0,earned:[]};
    return c;
  }
  const target=c=>c.goal_type==='minutes'?c.goal_minutes:c.goal;
  function flushConfigImmediate(force=false){
    const nowMs=Date.now();
    if(force||nowMs-lastSavedAt>=1800){
      lastSavedAt=nowMs;
      if(typeof apiPost==='function'){
        apiPost('/api/config',state.config).catch(()=>{});
        return;
      }
    }
    if(typeof scheduleConfigSave==='function')scheduleConfigSave();
  }
  function completed(day,c=config()){if(!day)return false;if(day.completed===true)return true;return(day.goal_type||c.goal_type)==='minutes'?(day.seconds||0)>=60*(day.goal_target||c.goal_minutes):(day.words||0)>=(day.goal_target||c.goal);}
  function streak(now=new Date(),includeFrozen=true){const c=config();let count=0,d=now;if(!completed(c.activity[dateKey(d)],c)&&!c.activity[dateKey(d)]?.frozen)d=previous(d);for(let i=0;i<3660;i++,d=previous(d)){const day=c.activity[dateKey(d)];if(completed(day,c))count++;else if(!(includeFrozen&&day?.frozen))break;}return count;}
  function reconcile(now=new Date()){
    const c=config(),g=c.gamification,today=dateKey(now),day=c.activity[today];
    if(day&&completed(day,c)&&!day.completed){day.completed=true;day.goal_type ||= c.goal_type;day.goal_target ||= target(c);}
    if(day?.completed){const consecutive=streak(now,false);if(consecutive>0&&consecutive%3===0&&!g.earned.includes(today)){g.earned.push(today);g.freezes=Math.min(2,(g.freezes||0)+1);}}
    const missing=[];let cursor=previous(now);
    while(missing.length<=(g.freezes||0)&&!completed(c.activity[dateKey(cursor)],c)&&!c.activity[dateKey(cursor)]?.frozen){missing.push(dateKey(cursor));cursor=previous(cursor);}
    if(missing.length&&missing.length<=(g.freezes||0)&&streak(cursor)>0){missing.forEach(key=>{c.activity[key] ||= {words:0,seconds:0};c.activity[key].frozen=true;});g.freezes-=missing.length;}
    return c;
  }
  function weekly(now=new Date()){const c=config(),monday=previous(now,(now.getDay()+6)%7);return Array.from({length:7},(_,i)=>{const d=previous(monday,-i);return{date:d,day:c.activity[dateKey(d)]||{}};});}
  function rank(now=new Date()){const days=weekly(now),words=days.reduce((n,x)=>n+(x.day.words||0),0),xp=days.reduce((n,x)=>n+(x.day.xp||0)+(x.day.sprint_xp||0)+(x.day.overdrive_xp||0),0);return {words,xp,current:[...ranks].reverse().find(r=>xp>=r[1]),next:ranks.find(r=>xp<r[1])};}
  function celebrate(){if(matchMedia('(prefers-reduced-motion: reduce)').matches)return;const burst=ui().el('div','goal-celebration');burst.setAttribute('aria-hidden','true');for(let i=0;i<24;i++){const p=ui().el('i');p.style.setProperty('--i',i);burst.append(p);}document.body.append(burst);burst.addEventListener('animationend',()=>burst.remove(),{once:true});setTimeout(()=>burst.remove(),2200);}
  function record(words=0,seconds=0,now=new Date()){
    const c=config(),key=dateKey(now),day=c.activity[key] ||= {words:0,seconds:0};
    const wasCompleted=completed(day,c);
    day.goal_type ||= c.goal_type;day.goal_target ||= target(c);day.level ||= c.goal_level;
    day.words=(day.words||0)+Math.max(0,words);
    day.seconds=(day.seconds||0)+Math.max(0,seconds);
    reconcile(now);
    const tierObj=tiers.find(t=>t.id===day.level)||tiers[0];
    if(day.completed&&!day.xp){day.xp=tierObj.xp;}
    if(words>0||seconds>0){day.projects ||= [];const id=state.meta.filePath||state.project.document.id||'active';let project=day.projects.find(p=>p.id===id);if(!project){project={id,title:state.project.document.title||'Manuscrito',words:0,seconds:0};day.projects.push(project);}project.title=state.project.document.title||project.title;project.words+=Math.max(0,words);project.seconds+=Math.max(0,seconds);}
    window.StrataHome125?.awardOverdrive?.(day,c);
    if(words>0)document.dispatchEvent(new CustomEvent('strata:words',{detail:{words}}));
    const newlyCompleted=Boolean(day.completed&&!wasCompleted);
    if(day.completed&&!day.celebrated){day.celebrated=true;celebrate();showToast('¡Meta diaria cumplida! Tu racha sigue creciendo.');}
    flushConfigImmediate(newlyCompleted);
    document.dispatchEvent(new CustomEvent('strata:goals-updated',{detail:{day,streak:streak(now)}}));
    if(state.ui.homeOpen)window.StrataBeta2?.dashboard?.();
    return day;
  }
  function validWords(text){const frequency=new Map();return(text.match(/[\p{L}\p{M}\p{N}]+/gu)||[]).filter(w=>{const key=w.toLocaleLowerCase('es');if(key.length>=5&&new Set(key).size<2)return false;const n=(frequency.get(key)||0)+1;frequency.set(key,n);return n<=40;}).length;}
  function count(){return [...document.querySelectorAll('.page-editor, #parallel-editor')].reduce((n,e)=>n+validWords(e.innerText||''),0);}
  const editorKey=()=>`${state.meta.filePath||''}|${state.project?.document?.title||''}|${getActiveSheet()?.id||'sheet_1'}`;
  function resetBaseline(){highs.clear();const key=editorKey();highs.set(key,count());}
  function beginInput(){const key=editorKey();if(!highs.has(key))highs.set(key,count());}
  function recordEditorChange(){clearTimeout(debounce);const key=editorKey();if(pasted.has(key)){highs.set(key,Math.max(highs.get(key)||0,count()));pasted.delete(key);return;}debounce=setTimeout(()=>{if(editorKey()!==key)return;const words=count(),before=highs.get(key)??words;if(words>before)record(words-before);highs.set(key,Math.max(before,words));},260);}
  const pasted=new Set();
  function configure(){const c=config(),{dialog,select,button,el}=ui();dialog('Nivel oficial de meta diaria',(body,modal)=>{let level=c.goal_level;const type=select('Cómo completar tu meta',[['words','Palabras escritas'],['minutes','Estudio activo']],c.goal_type),grid=el('div','official-tiers');
    tiers.forEach(t=>{const b=button('',()=>{level=t.id;grid.querySelectorAll('button').forEach(n=>n.setAttribute('aria-pressed',String(n===b)));},'official-tier');b.dataset.tier=t.id;b.setAttribute('aria-pressed',String(level===t.id));b.append(el('strong','',t.name),el('small','',`${t.words.toLocaleString('es')} palabras o ${t.minutes} min`),el('small','',`${t.xp} XP · ${t.bonus}`));grid.append(b);});
    body.append(type.wrap,grid,el('p','v8-muted','La meta se fija al comenzar la actividad de cada día. Cambiar de nivel se aplica al siguiente día si ya has comenzado. No se acreditan pegados masivos ni cadenas de letras repetidas. El nivel Obsesivo no requiere una cuenta de pago.'),button('Guardar nivel',()=>{c.goal_level=level;c.goal_type=type.input.value;config();scheduleConfigSave();modal.close();StrataBeta2.dashboard();},'btn primary'));});}
  function render(host,c=config()){
    reconcile();const {el,button}=ui(),widgets=c.widgets||{},today=c.activity[dateKey()]||{},active=completed(today,c),r=rank();
    if(widgets.streak!==false){const box=el('section','dashboard-widget streak-widget'),flame=el('div','streak-flame '+(active?'burning':'cold'));flame.innerHTML='<svg viewBox="0 0 80 96" role="img" aria-label="Llama de la racha"><path class="flame-outer" d="M42 3C52 29 25 29 31 48C20 45 18 36 19 29C-13 68 10 93 40 93C74 93 93 57 63 33C66 50 56 55 54 49C48 39 58 24 42 3Z"/><path class="flame-inner" d="M43 48C49 61 38 66 42 74C32 72 30 65 30 61C17 80 28 90 41 90C56 90 63 72 54 65C54 74 47 71 49 64Z"/></svg>';box.append(el('h3','','Racha de escritura'),flame,el('strong','streak-count',`${streak()} ${streak()===1?'día':'días'}`),el('p','',active?'Meta de hoy completada':'Enciende tu llama completando la meta de hoy'),el('span','freeze-balance',`❄ ${c.gamification.freezes||0} protectores · gana uno cada 3 días seguidos`));const league=button(`${r.current[0]} · ${r.xp.toLocaleString('es')} XP esta semana`,()=>{ui().dialog('Rangos de autor · metas personales',body=>{body.append(el('p','v8-muted','Tu progreso personal de lunes a domingo. No es una clasificación entre cuentas.'));const table=el('table','rank-table');ranks.forEach(([name,min])=>{const row=table.insertRow();row.insertCell().textContent=name;row.insertCell().textContent=min.toLocaleString('es')+' XP';row.classList.toggle('current',name===r.current[0]);});body.append(table);});},'league-button');box.append(league);host.append(box);}
    if(widgets.goals!==false){const box=el('section','dashboard-widget goals-widget'),value=(today.goal_type||c.goal_type)==='minutes'?Math.floor((today.seconds||0)/60):today.words||0,goal=today.goal_target||target(c),percentage=Math.min(100,Math.round(value/goal*100)),unit=(today.goal_type||c.goal_type)==='minutes'?'minutos':'palabras';box.append(el('h3','','Calendario de metas'),el('strong','dashboard-metric',`${value} / ${goal} ${unit}`));const progress=el('div','goal-progress');progress.role='progressbar';progress.setAttribute('aria-valuenow',percentage);progress.setAttribute('aria-valuemin','0');progress.setAttribute('aria-valuemax','100');progress.setAttribute('aria-label','Progreso de la meta diaria');progress.style.setProperty('--progress',percentage+'%');progress.append(el('span'));box.append(progress,el('small','goal-percent',percentage+'% de la meta de hoy'));const week=el('div','goal-calendar');weekly().forEach(({date,day},i)=>{const tile=el('div','goal-day');tile.classList.toggle('achieved',completed(day,c));tile.classList.toggle('today',dateKey(date)===dateKey());tile.title=`${dateKey(date)}: ${day.words||0} palabras · ${Math.floor((day.seconds||0)/60)} min${day.frozen?' · Día protegido':''}`;tile.append(el('span','',['Lun','Mar','Mié','Jue','Vie','Sáb','Dom'][i]),el('strong','',completed(day,c)?'✓':day.frozen?'❄':'·'),el('small','',date.getDate()));week.append(tile);});box.append(week,button('⚙ Configurar meta',configure,'configure-goal'));host.append(box);}
  }
  function init(){if(started)return;started=true;config();beginInput();if(typeof applyProjectObject==='function'){const origApply=applyProjectObject;applyProjectObject=function(...args){const r=origApply.apply(this,args);resetBaseline();return r;};}document.addEventListener('beforeinput',e=>{if(e.target.closest('.page-editor,.rich-editor,#parallel-editor')){beginInput();if(['insertFromPaste','insertFromDrop','historyRedo','historyUndo'].includes(e.inputType))pasted.add(editorKey());}},true);document.addEventListener('input',e=>{if(e.target?.closest?.('.page-editor,.rich-editor,#parallel-editor'))recordEditorChange();},true);for(const type of ['pointerdown','keydown','wheel'])document.addEventListener(type,()=>lastInteraction=performance.now(),{passive:true});window.addEventListener('focus',()=>{lastInteraction=performance.now();lastTick=performance.now();});const flushOnHide=()=>{try{const words=count(),key=editorKey(),before=highs.get(key)??words;if(words>before){record(words-before);highs.set(key,words);}flushConfigImmediate(true);}catch(_){}};document.addEventListener('visibilitychange',()=>{if(document.hidden)flushOnHide();});window.addEventListener('pagehide',flushOnHide);window.addEventListener('blur',flushOnHide);setInterval(()=>{const now=performance.now(),seconds=Math.min(10,(now-lastTick)/1000);lastTick=now;if(!document.hidden&&document.hasFocus()&&!state.ui.homeOpen&&now-lastInteraction<90000&&!document.querySelector('dialog[open],.modal-backdrop.open'))record(0,seconds);},5000);}
  return{init,render,configure,record,tiers,validWords,count,beginInput,resetBaseline,recordEditorChange,dateKey,completed,streak,reconcile,weekly,rank};
})();

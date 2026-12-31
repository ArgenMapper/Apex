window.StrataFriends=(()=>{
  const stubSnapshot={ok:true,mode:'disabled',friends:[],notifications:[],requests:[]};
  async function request(){return stubSnapshot;}
  function open(){if(typeof showToast==='function')showToast('Los amigos y funciones sociales ahora viven en tu Perfil general de AEGIS.');}
  function mount(host){if(host)host.replaceChildren();}
  function init(){document.getElementById('friends-widget')?.remove();document.querySelectorAll('.friends-profile').forEach(n=>n.remove());}
  return{init,open,mount,request,get snapshot(){return stubSnapshot;}};
})();

window.StrataSprint=(()=>{
  let timer=null,minutes=25,remaining=1500,deadline=0,running=false,words=0,trigger,modalTimer,runId=null,finished=false;
  const format=s=>`${String(Math.floor(s/60)).padStart(2,'0')}:${String(s%60).padStart(2,'0')}`;
  function paint(){if(running){remaining=Math.max(0,Math.ceil((deadline-performance.now())/1000));if(!remaining)complete();}if(trigger)trigger.textContent=running?'◷ '+format(remaining):'◷ Sprint';document.querySelectorAll('.sprint-clock').forEach(n=>n.textContent=format(remaining));document.querySelectorAll('.sprint-stats').forEach(n=>n.textContent=`${words} palabras · ${Math.round(words/Math.max(1,(minutes*60-remaining)/60))} PPM`);}
  function start(){if(finished){words=0;remaining=minutes*60;finished=false;}runId ||= uid('sprint');deadline=performance.now()+remaining*1000;running=true;clearInterval(timer);timer=setInterval(paint,500);paint();}
  function pause(){paint();running=false;clearInterval(timer);paint();}
  function reset(value=minutes){value=Number(value);if(!Number.isFinite(value)||Math.round(value*60)<1||!Number.isSafeInteger(Math.round(value*60))){showToast('Escribe una duración positiva en minutos.');return false;}running=false;clearInterval(timer);minutes=value;remaining=Math.round(value*60);words=0;finished=false;runId=null;paint();return true;}
  function complete(){if(finished)return;running=false;finished=true;remaining=0;clearInterval(timer);const day=StrataGoals.record(0),d=state.config.dashboard;d.sprints ||= [];if(!d.sprints.some(s=>s.id===runId)){const bonus=words>=25?Math.min(150,Math.floor(words/5)):0;d.sprints.push({id:runId,time:new Date().toISOString(),project_id:state.meta.filePath,project_title:state.project.document.title,minutes,words,ppm:Math.round(words/minutes),xp:bonus});day.sprint_xp=(day.sprint_xp||0)+bonus;scheduleConfigSave();showToast(`Sprint completado · ${words} palabras · +${bonus} XP`);}if(state.ui.homeOpen)StrataBeta2.dashboard();window.Strata12?.sprintComplete(words);}
  function open(){const{dialog,el,button,field}=StrataV8.ui;dialog('Sprints de escritura / Pomodoro',(body,modal)=>{const duration=field('Duración en minutos',minutes,'number');duration.input.min='0.001';duration.input.step='any';duration.input.disabled=running;duration.input.onchange=()=>{if(!reset(duration.input.value))duration.input.value=minutes;};const quick=el('div','sprint-controls');[1,10,25,45,60,120].forEach(n=>quick.append(button(n+' min',()=>{if(running)return;reset(n);duration.input.value=n;})));const clock=el('div','sprint-clock',format(remaining)),stats=el('p','sprint-stats'),controls=el('div','sprint-controls');controls.append(button('▶ Iniciar / Continuar',()=>{start();duration.input.disabled=true;}),button('Ⅱ Pausar',()=>{pause();duration.input.disabled=false;}),button('Reiniciar',()=>{reset();duration.input.disabled=false;}));body.append(duration.wrap,quick,clock,stats,controls,el('p','s-help','Solo cuentan las palabras nuevas acreditadas durante el sprint. Bono de hasta 150 XP al completar el tiempo con al menos 25 palabras. Pausar detiene el reloj. Cerrar este panel lo mantiene en la barra superior.'));paint();});}
  function init(){trigger=StrataV8.ui.button('◷ Sprint',open,'sprint-trigger editor-only');trigger.id='sprint-widget';trigger.title='Sprint / Pomodoro';document.querySelector('.tb-left').append(trigger);document.addEventListener('strata:words',e=>{if(running)words+=e.detail.words;});}
  return{init,open,start,pause,reset,get state(){return{minutes,remaining,running,words,finished};}};
})();

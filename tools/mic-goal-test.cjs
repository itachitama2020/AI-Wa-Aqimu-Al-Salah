'use strict';
module.exports=async page=>{
 const snapshot=await page.evaluate(async()=>{
   const check=(ok,msg)=>{if(!ok)throw Error(msg)};
   const plan={id:'reading',name:'قراءة',kind:'قراءة',from:1,to:7,daily:2,done:[],archived:false,browse:false,ranges:'p1-7',unit:'p'};
   state.activity={plans:[plan],active:plan.id,history:[],totals:{}};
   state.hide=false;
   jump(1);
   get('mic').click();
   check(listener==='active','mic did not start');
   const emit=(ayah,n,first=n)=>{
     const start={surah:1,ayah,word:first},word={...start,word:n};
     window.nativeWord(listenerOwner,JSON.stringify({type:'position',state:'locked',observed:[{word,span:{start,end:word},per:0}]}));
   };
   const speak=ayah=>{
     for(let n=1;n<=wordCount('1:'+ayah);n++)emit(ayah,n);
   };
   speak(1);
   showMenu();
   const visibleMeter=body.querySelector('.goal-open progress'),first=visibleMeter.value;
   // A single lock at the end of an entire four-word verse is too far.
   emit(2,4,1);
   check(current.ayah===1 && !practiceWords.evidence.has('1:2:4'),'remote lock received credit');
   speak(2);
   await new Promise(resolve=>setTimeout(resolve,450));
   check(first>0 && visibleMeter.isConnected && visibleMeter.value>first,'live visible goal did not advance');
   closeScreen();
   for(let v=3;v<=7;v++)speak(v);
   check(visited.has(1),'first page missing');
   const meter=()=>body.querySelector('.goal-open progress')?.value;
   showMenu();
   check(meter()===1,'live mic credit missing '+meter());
   check(!state.activity.history.length,'preview committed a session');
   closeScreen();
   const finish=Host.finishListening;
   Host.finishListening=()=>listenState('stopping');
   get('endRecitation').click();
   showMenu();
   window.nativeListening(listenerOwner,'idle',false);
   Host.finishListening=finish;
   check(meter()===1 && state.activity.plans[0].done.join()==='1','goal stale after stop');
   check(state.activity.history.length===1,'duplicate mic session');
   closeScreen();
   const saved=latest;
   const shared=(s)=>({...plan,id:"s"+s,from:597,to:597,ranges:"s"+s+"-"+s});
   state.activity={plans:[shared(95),shared(96)],active:"s95",history:[],totals:{}};
   jump(597);get("mic").click();
   const word={surah:96,ayah:1,word:wordCount("96:1")};
   window.nativeWord(listenerOwner,JSON.stringify({type:"position",state:"locked",observed:[{word,span:{start:{...word,word:1},end:word},per:0}]}));
   get("endRecitation").click();
   check(state.activity.history[0]?.plan==="s96","wrong shared-page goal");
   return saved;
 });
 await page.reload();
 await page.waitForSelector('[data-token]',{state:'attached'});
 await page.evaluate(saved=>{
   applyBackup(JSON.stringify(saved));showMenu();
   if(body.querySelector('.goal-open progress')?.value!==1)throw Error('mic goal did not survive reload');
   closeScreen();
 },snapshot);
 console.log('Live, late stop and persisted microphone reading goal passed');
};

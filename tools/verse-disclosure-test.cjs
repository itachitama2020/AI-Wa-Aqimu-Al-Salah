'use strict';
module.exports=async page=>page.evaluate(async()=>{
 const check=(v,m)=>{if(!v)throw Error(state.edition+' '+m)};
 const say=(ayah,n)=>{
   const word={surah:1,ayah,word:n};
   nativeWord(listenerOwner,JSON.stringify({type:'position',state:'locked',observed:[{word,per:0}]}));
 };
 for(const edition of ['color','mono','classic','classic-color','print']){
   state.edition=edition;state.hide=true;state.hideVerseMarks=true;state.page=1;
   resetWords('1:1');await render();
   const marks=[...reader.querySelectorAll('.medallion,.ayah-mark')];
   check(marks.length===7,'missing markers');
   const visible=i=>getComputedStyle(marks[i].querySelector('path')).visibility==='visible';
   check(!marks.some((_,i)=>visible(i)),'premature reveal');
   get('mic').click();
   const n=wordCount('1:1');
   for(let j=1;j<n;j++)say(1,j);
   check(!visible(0),'early end mark');
   say(1,n);
   check(visible(0) && !visible(1),'completed verse number missing');
   get('pauseRecitation').click();check(visible(0) && !visible(1),'pause');
   get('mic').click();say(2,1);
   check(visible(0) && !visible(1),'next verse');
   get('hide').click();check(marks.every((_,i)=>visible(i)),'unmasked marks');
   get('hide').click();check(visible(0) && !visible(1),'remask lost progress');
   get('endRecitation').click();
   check(!visible(0),'new session retained old disclosure');
 }
 state.page=3;resetWords('2:6');await render();
 const top=[...reader.querySelectorAll('.ayah-mark')].sort((a,b)=>a.getBoundingClientRect().y-b.getBoundingClientRect().y)[0];
 check(paintRows[0].mark===top,'Hafs verse order');
 check(paintRows[0].key==='2:6','wrong ayah');

});

// Eased mouse-wheel scrolling. Touch and trackpads keep their native momentum.
(function(){
  if(matchMedia('(prefers-reduced-motion: reduce)').matches)return;
  let target=0,pos=0,raf=0;
  const max=()=>document.documentElement.scrollHeight-innerHeight;
  const inner=el=>{for(;el&&el!==document.body;el=el.parentElement){if(el.scrollHeight>el.clientHeight+1&&/auto|scroll/.test(getComputedStyle(el).overflowY))return true}return false};
  const stop=()=>{cancelAnimationFrame(raf);raf=0};
  function step(){
    pos+=(target-pos)*.14;
    const done=Math.abs(target-pos)<.5;
    scrollTo({top:done?target:pos,behavior:'instant'});
    raf=done?0:requestAnimationFrame(step);
  }
  addEventListener('wheel',e=>{
    const d=e.deltaMode===1?e.deltaY*40:e.deltaY;
    if(e.ctrlKey||e.shiftKey||Math.abs(d)<50||e.target.closest('.modal-backdrop')||inner(e.target))return stop();
    e.preventDefault();
    if(!raf){pos=target=scrollY}
    target=Math.max(0,Math.min(max(),target+d));
    if(!raf)raf=requestAnimationFrame(step);
  },{passive:false});
  ['mousedown','keydown','touchstart'].forEach(t=>addEventListener(t,stop,{passive:true}));
})();

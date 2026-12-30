'use strict';
(()=>{const root=document.documentElement,buttons=[...document.querySelectorAll('[data-guide-mode]')],panels=[...document.querySelectorAll('[data-guide-panel]')],valid=v=>v==='desktop'||v==='phone';
 const url=new URL(location.href),requested=url.searchParams.get('version'),hashMode=location.hash.startsWith('#desktop-')?'desktop':location.hash.startsWith('#phone-')?'phone':null;
 const mobile=navigator.userAgentData?.mobile===true||/Android|iPhone|iPad|iPod/i.test(navigator.userAgent)||(matchMedia('(pointer: coarse)').matches&&matchMedia('(max-width: 900px)').matches);
 const apply=(mode,explicit=false)=>{if(!valid(mode))return;root.dataset.guideMode=mode;for(const panel of panels)panel.hidden=panel.dataset.guidePanel!==mode;for(const b of buttons)b.setAttribute('aria-pressed',String(b.dataset.guideMode===mode));
 if(explicit){const u=new URL(location.href);u.searchParams.set('version',mode);if(u.hash&&!u.hash.startsWith('#'+mode+'-'))u.hash='';try{history.replaceState(null,'',u.href);}catch{}document.querySelector('[data-guide-panel="'+mode+'"]')?.scrollIntoView({block:'start'});}
 };
 apply(valid(requested)?requested:hashMode??(mobile?'phone':'desktop'));
 for(const b of buttons)b.addEventListener('click',()=>apply(b.dataset.guideMode,true));
})();

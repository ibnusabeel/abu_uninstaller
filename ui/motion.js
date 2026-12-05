/* Abu Uninstaller motion orchestration. Defensive: never owns app state. */
(function(){"use strict";
  var KEY="abu.motion", root=document.documentElement;
  function safeGet(){try{return localStorage.getItem(KEY)!=="off";}catch(_){return true;}}
  function safeSet(v){try{localStorage.setItem(KEY,v?"on":"off");}catch(_){} }
  var reduced=!!(window.matchMedia&&window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  var enabled=safeGet()&&!reduced, ambient=null, canvas=null, gs=window.gsap;
  function q(s,c){try{return (c||document).querySelector(s);}catch(_){return null;}}
  function setMode(mode){try{if(ambient&&ambient.setMode) ambient.setMode(mode);}catch(_) {}}
  function animate(nodes){if(!enabled||!gs||!nodes||!nodes.length)return; try{gs.fromTo(nodes,{autoAlpha:0,y:8},{autoAlpha:1,y:0,duration:.34,ease:"power2.out",stagger:.035,overwrite:"auto"});}catch(_) {}}
  function mount(){var stage=q(".stage");if(!stage)return;if(!canvas){canvas=document.createElement("canvas");canvas.className="stage-ambient-canvas";canvas.setAttribute("aria-hidden","true");stage.insertBefore(canvas,stage.firstChild);}try{ambient=window.AbuFX&&window.AbuFX.ambient;if(ambient&&ambient.mount)ambient.mount(canvas,{reducedMotion:!enabled});setMode(enabled?"idle":"hidden");}catch(_){}root.classList.add("motion-ready");animate(Array.from(stage.querySelectorAll(".app-head,.stats,.panel-head,[data-motion]")));}
  function toggle(){enabled=!enabled&&!reduced;safeSet(enabled);root.classList.toggle("motion-off",!enabled);var b=q(".motion-toggle");if(b){b.setAttribute("aria-pressed",String(enabled));b.textContent=enabled?"MOTION ON":"MOTION OFF";}setMode(enabled?"idle":"hidden");}
  function addToggle(){var host=q(".appearance-controls")||q(".titlebar");if(!host||q(".motion-toggle"))return;var b=document.createElement("button");b.type="button";b.className="motion-toggle";b.setAttribute("aria-label","Toggle interface motion");b.setAttribute("aria-pressed",String(enabled));b.textContent=enabled?"MOTION ON":"MOTION OFF";b.addEventListener("click",toggle);host.appendChild(b);}
  function observe(){if(typeof MutationObserver!=="function")return;var mo=new MutationObserver(function(m){if(!enabled)return;var added=[];m.forEach(function(x){x.addedNodes&&x.addedNodes.forEach(function(n){if(n.nodeType===1)added.push(n);});});if(added.length)animate(added);});mo.observe(document.body,{childList:true,subtree:true});}
  function start(){addToggle();mount();observe();}
  window.addEventListener("abu:fx",function(){mount();});
  document.addEventListener("visibilitychange",function(){setMode(document.visibilityState==="visible"&&enabled?"idle":"hidden");});
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",start,{once:true});else start();
})();

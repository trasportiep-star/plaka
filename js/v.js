/* Giornex: conteggio visite senza cookie di profilazione.
   Si salva solo un numero casuale per la durata della visita (sessionStorage, si cancella chiudendo la scheda).
   Il server ricava dall'indirizzo IP la citta approssimativa e non salva l'IP. */
(function(){try{
  if(navigator.webdriver)return;
  try{if(localStorage.getItem("gx-noconta")==="1")return}catch(e){}
  var U="https://lfifvxxnvohzcfuwkroe.supabase.co/functions/v1/smooth-responder?hit=1";
  var mk=function(){return Math.random().toString(36).slice(2,12)+Date.now().toString(36)},v;
  try{v=sessionStorage.getItem("gx-v");if(!v||!/^[a-z0-9]{8,32}$/.test(v)){v=mk();sessionStorage.setItem("gx-v",v)}}catch(e){v=mk()}
  var q=new URLSearchParams(location.search),r="";
  try{if(document.referrer){var h=new URL(document.referrer).hostname;if(h&&h!==location.hostname)r=h}}catch(e){}
  var send=function(k){try{fetch(U,{method:"POST",mode:"cors",keepalive:true,headers:{"Content-Type":"text/plain"},body:JSON.stringify({v:v,k:k,p:location.pathname,r:r,ref:(q.get("ref")||q.get("utm_source")||"").slice(0,40)})}).catch(function(){})}catch(e){}};
  send("p");
  setInterval(function(){if(!document.hidden)send("hb")},30000);
  document.addEventListener("visibilitychange",function(){if(!document.hidden)send("hb")});
}catch(e){}})();

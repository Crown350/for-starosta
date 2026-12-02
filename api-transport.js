/* One transport for journal RPC and schedule reads. No credentials are stored here. */
(()=>{
 window.starostaSupabaseFetch=async(path,options={})=>{
  if(!path.startsWith('/')||path.startsWith('//'))throw new Error('Некорректный путь API');
  const base=(window.STAROSTA_SUPABASE_URL||'').replace(/\/$/,'');
  if(!base)throw new Error('Адрес облачного хранилища не настроен.');
  const fallback=(window.STAROSTA_SUPABASE_FALLBACK_URL||'').replace(/\/$/,'');
  const throughProxy=!!fallback&&base!==fallback;
  function makeTimeoutSignal(callerSignal,ms){
   const ac=typeof AbortController==='function'?new AbortController():null;
   if(!ac){
    const sig=typeof AbortSignal!=='undefined'&&AbortSignal.timeout?AbortSignal.timeout(ms):undefined;
    return {signal:callerSignal&&sig&&AbortSignal.any?AbortSignal.any([callerSignal,sig]):(callerSignal||sig),cleanup(){}};
   }
   const timer=setTimeout(()=>{try{ac.abort(new DOMException('Timed out','TimeoutError'));}catch{ac.abort();}},ms);
   const onCallerAbort=()=>{try{ac.abort(callerSignal.reason);}catch{ac.abort();}};
   if(callerSignal){
    if(callerSignal.aborted)onCallerAbort();
    else callerSignal.addEventListener('abort',onCallerAbort,{once:true});
   }
   return {
    signal:ac.signal,
    cleanup(){
     clearTimeout(timer);
     if(callerSignal)callerSignal.removeEventListener('abort',onCallerAbort);
    }
   };
  }
  async function attempt(root,proxy){
   const headers=new Headers(options.headers||{});
   if(proxy&&headers.has('Authorization')){headers.set('X-Supabase-Authorization',headers.get('Authorization'));headers.delete('Authorization');}
   const ts=makeTimeoutSignal(options.signal,6000);
   const url=proxy?root+'?path='+encodeURIComponent(path):root+path;
   try{return await fetch(url,{...options,headers,signal:ts.signal,cache:'no-store'});}
   finally{ts.cleanup();}
  }
  try{return await attempt(base,throughProxy);}
  catch(error){
   if(options.signal?.aborted)throw error;
   if(throughProxy){
    try{return await attempt(fallback,false);}
    catch(fallbackError){if(options.signal?.aborted)throw fallbackError;}
   }
   throw new Error('Нет соединения с журналом. Попробуйте VPN и повторите запрос.');
  }
 };
})();

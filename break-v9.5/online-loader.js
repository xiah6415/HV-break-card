/* Retry failed module downloads with a fresh URL; share successful imports. */
(function(root){'use strict';
function createLoader({importModule=url=>import(url),resolve=path=>new URL(path,document.baseURI).href,pause=()=>new Promise(r=>setTimeout(r,250)),nonce=()=>Date.now()+'-'+Math.random().toString(36).slice(2)}={}){
 const cache=new Map();
 function load(path,label='連線服務'){
  const url=resolve(path);if(cache.has(url))return cache.get(url);
  const pending=(async()=>{let last;for(let attempt=0;attempt<2;attempt++){try{if(attempt)await pause();return await importModule(attempt?url+(url.includes('?')?'&':'?')+'loadRetry='+nonce():url);}catch(error){last=error;}}
   const error=new Error('連線檔案載入失敗（'+label+'），請稍後再試。');error.code='ONLINE_MODULE_LOAD_FAILED';error.cause=last;throw error;
  })();cache.set(url,pending);pending.catch(()=>{if(cache.get(url)===pending)cache.delete(url);});return pending;
 }
 return {load};
}
if(typeof module!=='undefined'&&module.exports)module.exports={createLoader};else root.BreakOnlineLoader=createLoader();
})(globalThis);

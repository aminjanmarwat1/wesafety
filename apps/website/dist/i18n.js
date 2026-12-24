/* Path-driven VI / EN. Switch in place without changing entered form data. */
let siteLanguage=location.pathname.startsWith('/en/')||location.pathname==='/en'?'en':'vi';
const i18nOriginal=new WeakMap(),i18nAttrs=new WeakMap();
const i18nReverse=new Map(Object.entries(SITE_VI).map(([en,vi])=>[vi,en]));
function applySiteLanguage(root=document.body){
 const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);let node;
 while(node=walker.nextNode()){
  if(node.parentElement.closest('script,style,textarea,[data-no-translate],.nr-file-list,#nr-review dd'))continue;
  const current=node.nodeValue,trim=current.trim();if(!trim)continue;
  let saved=i18nOriginal.get(node);if(!saved||saved.last!==current)saved={en:i18nReverse.get(trim)||trim,prefix:current.match(/^\s*/)[0],suffix:current.match(/\s*$/)[0]};
  const value=saved.prefix+(siteLanguage==='vi'?i18nText(saved.en):saved.en)+saved.suffix;
  if(value!==current)node.nodeValue=value;saved.last=value;i18nOriginal.set(node,saved);
 }
 root.querySelectorAll('[placeholder],[aria-label],[alt],[title]').forEach(el=>{
  if(el.closest('[data-no-translate]'))return;let attrs=i18nAttrs.get(el)||{};
  for(const key of ['placeholder','aria-label','alt','title']){if(!el.hasAttribute(key))continue;const current=el.getAttribute(key);if(!attrs[key]||attrs[key].last!==current)attrs[key]={en:i18nReverse.get(current)||current};const value=siteLanguage==='vi'?i18nText(attrs[key].en):attrs[key].en;if(current!==value)el.setAttribute(key,value);attrs[key].last=value;}
  i18nAttrs.set(el,attrs);
 });
 document.documentElement.lang=siteLanguage;
 document.querySelectorAll('[data-site-language]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.siteLanguage===siteLanguage)));
}
function localePath(path,lang=siteLanguage){const clean=path.replace(/^\/en(?=\/|$)/,'')||'/';return lang==='en'?'/en'+(clean.startsWith('/')?clean:'/'+clean):clean;}
function syncLanguageLinks(){document.querySelectorAll('[data-course-brochure]').forEach(a=>a.setAttribute('href','/brochures/'+encodeURIComponent(a.dataset.courseBrochure)+'-'+siteLanguage+'.html'));document.querySelectorAll('a[href]').forEach(a=>{const href=a.getAttribute('href');if(href.startsWith('/')&&!href.startsWith('//')&&!href.startsWith('/assets/')&&!/\.[a-z0-9]+(?:$|[?#])/i.test(href))a.setAttribute('href',localePath(href));});}
function syncLanguageMetadata(){const path=location.pathname.replace(/^\/en(?=\/|$)/,'')||'/';const entry=SEO_ROUTES.find(e=>e.path===path);if(!entry)return;document.title=(siteLanguage==='vi'?i18nText(entry.title):entry.title)+' | TST Education';const canonical=document.querySelector('link[rel="canonical"]');if(canonical)canonical.href=location.origin+localePath(entry.path);const desc=document.querySelector('meta[name="description"]');if(desc)desc.content=siteLanguage==='vi'?(entry.descriptionVi||i18nText(entry.description)):entry.description;for(const [lang,prefix] of [['vi',''],['en','/en'],['x-default','']]){const link=document.querySelector('link[hreflang="'+lang+'"]');if(link)link.href=location.origin+prefix+entry.path;}}
function refreshLanguage(){i18nObserver.disconnect();document.querySelectorAll('option:not([value])').forEach(o=>o.setAttribute('value',i18nReverse.get(o.textContent.trim())||o.textContent.trim()));applySiteLanguage();syncLanguageLinks();syncLanguageMetadata();i18nObserver.observe(document.body,{childList:true,subtree:true,characterData:true});}
let i18nQueued=false;const i18nObserver=new MutationObserver(()=>{if(!i18nQueued){i18nQueued=true;queueMicrotask(()=>{i18nQueued=false;refreshLanguage();});}});
document.addEventListener('click',e=>{const b=e.target.closest('[data-site-language]');if(!b)return;siteLanguage=b.dataset.siteLanguage;history.replaceState(null,'',localePath(location.pathname)+location.search+location.hash);refreshLanguage();});
window.addEventListener('hashchange',()=>queueMicrotask(refreshLanguage));window.addEventListener('popstate',()=>{siteLanguage=location.pathname.startsWith('/en/')?'en':'vi';refreshLanguage();});refreshLanguage();

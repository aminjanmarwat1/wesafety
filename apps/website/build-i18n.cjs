const fs=require('node:fs'),vm=require('node:vm');
const dict={};for(const line of fs.readFileSync('content/vi.tsv','utf8').split('\n')){const i=line.indexOf('\t');if(i>0)dict[line.slice(0,i).replace(/\s+/g,' ').trim()]=line.slice(i+1).trim();}
fs.writeFileSync('dist/i18n-data.js','const SITE_VI='+JSON.stringify(dict)+';\n');
const c={SITE_VI:dict};vm.createContext(c);vm.runInContext(fs.readFileSync('dist/i18n-core.js','utf8'),c);
const decode=s=>s.replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&nbsp;/g,' '),escape=s=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
function text(s){return c.i18nText(s);}
function html(source,lang){
 let out=source.replace(/<html lang="en">/,'<html lang="'+lang+'">');
 /* Make option values independent of their translated display labels. */
 out=out.replace(/<option(?![^>]*\bvalue=)([^>]*)>([^<]*)<\/option>/g,(_,attrs,label)=>'<option value="'+escape(decode(label))+'"'+attrs+'>'+label+'</option>');
 const preserved=[];
 out=out.replace(/<([a-z][\w:-]*)\b[^>]*\bdata-no-translate[^>]*>[\s\S]*?<\/\1>/gi,part=>{const id=preserved.push(part)-1;return '<!--NO_TRANSLATE_'+id+'-->';});
 if(lang==='vi')out=out.replace(/<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>|<[^>]+>|[^<]+/g,part=>{
  if(/^<(script|style)\b/i.test(part))return part;
  if(part.startsWith('<'))return part.replace(/\b(placeholder|aria-label|alt|title)="([^"]*)"/g,(_,k,v)=>k+'="'+escape(text(decode(v)))+'"');
  const t=decode(part).trim();if(!t)return part;return part.replace(part.trim(),escape(text(t)));
 });
 out=out.replace(/(data-site-language="vi" aria-pressed=")true"/,'$1'+(lang==='vi')+'"').replace(/(data-site-language="en" aria-pressed=")false"/,'$1'+(lang==='en')+'"');
 out=out.replace(/<!--NO_TRANSLATE_(\d+)-->/g,(_,id)=>preserved[Number(id)]);
 return out;
}
module.exports={text,html};

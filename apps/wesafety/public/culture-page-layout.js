/* One page frame for all CultureSAFE phases and Diagnose work areas.
   Layout only: keep records, approval gates, controls and chart semantics intact. */
document.head.insertAdjacentHTML('beforeend',`<style id="culture-page-layout">
body.culture-navy-mint #main{--culture-page-width:1440px;--culture-page-gap:20px}
body.culture-navy-mint #main :is(.oe-culture,.cx-shell,.eo-shell){box-sizing:border-box;min-width:0}
body.culture-navy-mint #main>.oe-culture,
body.culture-navy-mint #main>.cx-shell,
body.culture-navy-mint #main>.eo-shell{width:100%;max-width:var(--culture-page-width);margin:0 auto;padding:0}
body.culture-navy-mint #main .oe-culture{width:100%;max-width:var(--culture-page-width);margin:0 auto}
body.culture-navy-mint #main .oe-culture>[data-oe-content]{width:100%;min-width:0;display:flow-root}
body.culture-navy-mint #main .oe-culture>[data-oe-content]>:is(.cx-shell,.eo-shell,.gov-workspace,.pr-shell),
body.culture-navy-mint #main .cx-shell :is(.cx-shell,.eo-shell,.gov-workspace.pr-shell){width:100%;max-width:none;margin-left:0;margin-right:0;padding-left:0;padding-right:0;box-sizing:border-box}
body.culture-navy-mint #main .oe-culture>.oe-tools{width:100%;margin:0 0 var(--culture-page-gap);padding:16px;box-sizing:border-box;border-radius:8px}
body.culture-navy-mint #main .oe-tool-row{background:transparent!important;align-items:end;grid-template-columns:minmax(240px,2fr) repeat(3,minmax(150px,1.25fr)) minmax(135px,.85fr);gap:12px}
body.culture-navy-mint #main .oe-tool-row>label{min-width:0;margin:0;font-size:12px;line-height:1.5;gap:6px}
body.culture-navy-mint #main .oe-tool-row :is(input,select){width:100%;height:42px;min-height:42px;font-size:14px;padding:8px 10px}
body.culture-navy-mint #main .oe-culture .cx-header{margin:0 0 24px;gap:20px;display:flex;align-items:flex-start;justify-content:space-between}
body.culture-navy-mint #main :is(.cx-header,.eo-header,.gov-heading)>div{min-width:0}
body.culture-navy-mint #main :is(.cx-header,.eo-header,.gov-heading)>:is(a,button){flex-shrink:0}
body.culture-navy-mint #main :is(.cx-shell,.eo-shell,.gov-workspace) h1{font-size:24px;line-height:1.35;margin:8px 0 10px;overflow-wrap:break-word}
body.culture-navy-mint #main .cx-header p{margin:0;line-height:1.5;overflow-wrap:anywhere}
body.culture-navy-mint #main .cx-shell>.ux-example-note{width:100%;box-sizing:border-box;margin:0 0 var(--culture-page-gap);padding:12px 16px}
body.culture-navy-mint #main .cx-shell>.cx-nav{width:100%;box-sizing:border-box;margin:20px 0;align-items:stretch;gap:10px;grid-template-columns:repeat(5,minmax(0,1fr))}
body.culture-navy-mint #main :is(.cx-nav,.ux-culture-tabs,.eo-stages)>a{min-width:0;height:100%;box-sizing:border-box;overflow-wrap:break-word}
body.culture-navy-mint #main .cx-shell>main{padding:0;margin:20px 0 0;width:100%;max-width:none;min-width:0;box-sizing:border-box}
body.culture-navy-mint #main .cx-shell>main>:is(.cx-shell,.eo-shell){margin:0;padding:0;width:100%;max-width:none}
body.culture-navy-mint #main :is(.cx-shell,.eo-shell,.gov-workspace) :is(.panel,.card,.cx-card,fieldset){box-sizing:border-box;min-width:0;max-width:100%}
body.culture-navy-mint #main :is(.cx-shell,.eo-shell,.gov-workspace) :is(form,label,.field,.raci-picker){min-width:0;box-sizing:border-box}
body.culture-navy-mint #main :is(.cx-shell,.eo-shell,.gov-workspace) :is(input:not([type=checkbox]):not([type=radio]):not([type=hidden]),select,textarea){box-sizing:border-box;max-width:100%;min-width:0}
body.culture-navy-mint #main :is(.cx-grid,.gov-grid,.pr-grid,.eo-filters,.ux-culture-tabs,.pr-filters,.work-selectors)>*{min-width:0}
body.culture-navy-mint #main :is(.tbl,.gov-table,.pr-table,.cs-table,.compact-table,.work-task-table){max-width:100%;min-width:0;overflow-x:auto;box-sizing:border-box}
body.culture-navy-mint #main :is(.cx-shell,.eo-shell,.gov-workspace) table :is(th,td){vertical-align:top;line-height:1.5}
body.culture-navy-mint #main :is(.cx-shell,.eo-shell,.gov-workspace) :is(img,canvas){max-width:100%}
@media(max-width:1200px){
 body.culture-navy-mint #main .oe-tool-row{grid-template-columns:repeat(3,minmax(0,1fr))}
 body.culture-navy-mint #main .oe-tool-row .oe-find{grid-column:span 2}
}
@media(max-width:900px){
 body.culture-navy-mint #main .cx-shell>.cx-nav{grid-template-columns:repeat(3,minmax(0,1fr))}
 body.culture-navy-mint #main .oe-culture .cx-header{flex-wrap:wrap}
}
@media(max-width:650px){
 body.culture-navy-mint #main{--culture-page-gap:16px}
 body.culture-navy-mint #main .oe-tool-row{grid-template-columns:repeat(2,minmax(0,1fr))}
 body.culture-navy-mint #main .oe-culture>.oe-tools{padding:12px}
 body.culture-navy-mint #main .cx-shell>.cx-nav{grid-template-columns:repeat(2,minmax(0,1fr))}
 body.culture-navy-mint #main :is(.gov-grid,.pr-grid,.eo-filters,.pr-filters,.work-selectors){grid-template-columns:minmax(0,1fr)}
 body.culture-navy-mint #main :is(.cx-header,.eo-header,.gov-heading){flex-wrap:wrap;gap:12px}
}
@media(max-width:380px){
 body.culture-navy-mint #main .oe-tool-row{grid-template-columns:minmax(0,1fr)}
 body.culture-navy-mint #main .oe-tool-row .oe-find{grid-column:auto}
}
@media print{
 body.culture-navy-mint #main :is(.oe-culture,.cx-shell,.eo-shell){max-width:none;width:100%;padding:0}
}
</style>`);

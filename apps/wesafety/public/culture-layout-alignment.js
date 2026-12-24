/* Keep nested CultureSAFE content aligned with its own navigation, not the global main padding. */
document.head.insertAdjacentHTML('beforeend',`<style>
.cx-shell>main{padding:0;margin:20px 0 0;width:100%;max-width:none;box-sizing:border-box;min-width:0}
.cx-shell>main>.cx-shell,.cx-shell .cx-shell{width:100%;max-width:none;margin-left:0;margin-right:0;box-sizing:border-box}
.cx-shell>main>.panel,.cx-shell>main>.card,.cx-shell>main>.cx-card{width:100%;box-sizing:border-box;margin-left:0;margin-right:0}
.cx-shell .culture-workflow-next{margin-bottom:20px}.cx-shell>.cx-nav{width:100%;box-sizing:border-box}
@media(max-width:760px){.cx-shell>main{padding:0;margin-top:16px}}
</style>`);

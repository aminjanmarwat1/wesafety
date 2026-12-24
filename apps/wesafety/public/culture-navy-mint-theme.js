/* Shared CultureSAFE palette: black text, light surfaces, navy structure, navy-tinted headers; RACI retains its role palette. */
function cultureThemeRoute(){document.body.classList.toggle('culture-navy-mint',/^#\/safety-culture(?:\/|$)/.test(location.hash));}
cultureThemeRoute();window.addEventListener('hashchange',cultureThemeRoute);
document.head.insertAdjacentHTML('beforeend',`<style id="culture-navy-mint-theme">
body.culture-navy-mint{--culture-ink:#111827;--culture-navy:#163a5f;--culture-mint:#e6edf5;--culture-line:#cbd9df;--culture-surface:#f5f8fa;--primary:#163a5f;--text:#111827;--muted:#111827;--border:#cbd9df;background:#f5f8fa}
body.culture-navy-mint #main{color:#111827;background:#f5f8fa}
body.culture-navy-mint #main :is(h1,h2,h3,h4,h5,h6,p,small,label,legend,summary,th,td,dt,dd,li,b,strong,a,button,input,select,textarea,span){color:#111827!important}
body.culture-navy-mint #main :is(input,select,textarea){background-color:#fff!important;border-color:#b8cbd4!important;accent-color:#163a5f}
body.culture-navy-mint #main ::placeholder{color:#59636d;opacity:1}
body.culture-navy-mint #main :is(h1,h2){background:transparent!important}
body.culture-navy-mint #main :is(.card,.ra-panel,.eo-chart,.ud-chart,.ls-donut-card,.gov-workspace,.uc-dialog,.rc-drawer,.oe-tools){background-color:#fff!important;border-color:#cbd9df!important}
body.culture-navy-mint #main :is(.ra-panel,.eo-chart,.ud-chart,.ls-donut-card){border-top:3px solid #163a5f!important}
body.culture-navy-mint #main :is(th,thead,.uc-section-head,.uc-detail-head,.uc-dialog-bar,.ls-section-heading,.eo-chart-head,.gov-table thead,.rc-drawer-head){background:#e6edf5!important;color:#111827!important;border-color:#b9cadd!important}
body.culture-navy-mint #main :is(.gov-heading,.eo-header,.pf-title){background:#fff!important;border-bottom-color:#cbd9df!important}
body.culture-navy-mint #main :is(.ra-stats>span,.rc-demo,.oe-tool-row,.wc-toolbar,.ub-toolbar,.uc-toolbar,.ls-calendar-toolbar){background:#f0f4f8!important;border-color:#cbd9df!important}
body.culture-navy-mint #main :is(.btn,button){color:#111827!important}
body.culture-navy-mint #main :is(.btn.primary,button.primary,[aria-pressed="true"],.cs-tabs .active,.ls-tabs .active){background:#e6edf5!important;border-color:#163a5f!important;box-shadow:inset 0 -2px 0 #163a5f}
body.culture-navy-mint #main :is(.btn.secondary,.btn.ghost){background:#fff!important;border-color:#cbd9df!important}
body.culture-navy-mint #main :is(.btn:hover,button:hover){background-color:#dce6f0!important}
body.culture-navy-mint #main :is(a,button,input,select,textarea,summary):focus-visible{outline:2px solid #163a5f!important;outline-offset:3px}
body.culture-navy-mint #main :is(.ra-R,.ra-C,.ra-I,.ra-A){color:#111827!important;border:1px solid #cbd9df}
body.culture-navy-mint #main .ra-R{background:#dce9f5!important;border-left:3px solid #163a5f}
body.culture-navy-mint #main .ra-A{background:#cdece5!important;border-left:3px solid #269b82}
body.culture-navy-mint #main .ra-C{background:#fff1c2!important;border-left:3px solid #d4a900}
body.culture-navy-mint #main .ra-I{background:#edf0f3!important;border-left:3px solid #8a939c}
body.culture-navy-mint #main :is(.pf-cell.good,.ls-cell.done,.ls-status.done,.badge.success,.tag.success){background:#d6f2df!important;color:#111827!important;border-color:#27a55d!important}
body.culture-navy-mint #main :is(.pf-cell.low,.ls-cell.missed,.ls-status.missed,.badge.danger,.tag.danger){background:#ffe1df!important;color:#111827!important;border-color:#db4f48!important}
body.culture-navy-mint #main :is(.pf-cell.draft,.ls-cell.late,.badge.warning,.tag.warning){background:#fff0bc!important;color:#111827!important;border-color:#d9a516!important}
body.culture-navy-mint #main :is(.pf-cell.empty,.ls-off,.rc-status){background:#edf0f3!important;color:#111827!important}
body.culture-navy-mint #main :is(.gov-error,.ra-error){background:#fff1ef!important;color:#111827!important;border-left:3px solid #d64545;padding-left:8px}
body.culture-navy-mint #main :is(.gov-error:empty,.ra-error:empty){background:transparent!important;border:0;padding:0}
body.culture-navy-mint #main svg text{fill:#111827!important;paint-order:stroke;stroke:#fff;stroke-width:2px;stroke-linejoin:round}
body.culture-navy-mint #main :is(.eo-bar,.ud-bar-track,.ls-track-bar){background-color:#e8edf1!important}
body.culture-navy-mint #main :is(.rc-drawer,.uc-dialog){color:#111827!important;background:#fff!important}
/* RACI surfaces follow the app; only role chips retain semantic colours. */
body.culture-navy-mint #main .rc-panel :is(th,thead,.rc-drawer-head){background:#e6edf5!important;border-color:#cbd9df!important}
body.culture-navy-mint #main .rc-panel :is(.ra-stats>span,.rc-demo){background:#f5f8fa!important}
body.culture-navy-mint #main .rc-panel :is(.btn.primary,button.primary,[aria-pressed="true"]){background:#e6edf5!important}
body.culture-navy-mint #main .rc-panel :is(.btn:hover,button:hover){background-color:#dce6f0!important}
/* Flat controls: no raised edge or movement on hover/press. */
body.culture-navy-mint #main :is(.btn,button,[role="tab"]),
body.culture-navy-mint #main :is(.btn,button,[role="tab"]):is(:hover,:active,:focus){box-shadow:none!important;transform:none!important;text-shadow:none!important}
body.culture-navy-mint #main .btn{border-width:1px!important;border-radius:5px!important}
@media print{body.culture-navy-mint #main{background:#fff}body.culture-navy-mint #main th{print-color-adjust:exact;-webkit-print-color-adjust:exact}}
</style>`);
